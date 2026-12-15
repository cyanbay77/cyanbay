-- Bookkeeping rules enforced by PostgreSQL itself, so no app or script can break them.

-- 1. A line is either a debit or a credit, never negative, never both.
ALTER TABLE "transaction_lines"
  ADD CONSTRAINT "transaction_lines_amount_check"
  CHECK (debit >= 0 AND credit >= 0 AND (debit = 0 OR credit = 0) AND (debit + credit) > 0);

-- 2. Lines carry the posting date of their transaction.
CREATE OR REPLACE FUNCTION cb_line_posting_date() RETURNS trigger AS $$
BEGIN
  SELECT posting_date INTO NEW.posting_date FROM transactions WHERE id = NEW.transaction_id;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER transaction_lines_posting_date
  BEFORE INSERT OR UPDATE ON "transaction_lines"
  FOR EACH ROW EXECUTE FUNCTION cb_line_posting_date();

-- 3. Every transaction balances: total debits = total credits.
--    Checked at COMMIT (deferred), so all lines of an entry can be written first.
CREATE OR REPLACE FUNCTION cb_check_balanced() RETURNS trigger AS $$
DECLARE
  tx UUID := COALESCE(NEW.transaction_id, OLD.transaction_id);
  dr BIGINT; cr BIGINT;
BEGIN
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0) INTO dr, cr FROM transaction_lines WHERE transaction_id = tx;
  IF dr <> cr THEN
    RAISE EXCEPTION 'UNBALANCED: transaction % has debits % and credits %', tx, dr, cr USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER transaction_lines_balanced
  AFTER INSERT OR UPDATE OR DELETE ON "transaction_lines"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION cb_check_balanced();

-- 4. Closed days are locked. A day is closed for a lock role while a close exists that the owner has not reopened.
CREATE OR REPLACE FUNCTION cb_is_closed(p_role TEXT, p_date DATE) RETURNS BOOLEAN AS $$
  SELECT EXISTS (SELECT 1 FROM day_closes WHERE role = p_role AND date = p_date AND reopened_at IS NULL);
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION cb_guard_transaction() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND cb_is_closed(OLD.lock_role, OLD.posting_date) THEN
    RAISE EXCEPTION 'DAY_CLOSED: % is closed for %; reopen it first', OLD.posting_date, OLD.lock_role USING ERRCODE = 'raise_exception';
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND cb_is_closed(NEW.lock_role, NEW.posting_date) THEN
    RAISE EXCEPTION 'DAY_CLOSED: % is closed for %; reopen it first', NEW.posting_date, NEW.lock_role USING ERRCODE = 'raise_exception';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER transactions_day_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION cb_guard_transaction();

CREATE OR REPLACE FUNCTION cb_guard_line() RETURNS trigger AS $$
DECLARE r TEXT; d DATE;
BEGIN
  SELECT lock_role, posting_date INTO r, d FROM transactions WHERE id = COALESCE(NEW.transaction_id, OLD.transaction_id);
  IF r IS NOT NULL AND cb_is_closed(r, d) THEN
    RAISE EXCEPTION 'DAY_CLOSED: % is closed for %; reopen it first', d, r USING ERRCODE = 'raise_exception';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER transaction_lines_day_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "transaction_lines"
  FOR EACH ROW EXECUTE FUNCTION cb_guard_line();

-- 5. The audit log can only be added to.
CREATE OR REPLACE FUNCTION cb_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_APPEND_ONLY: the audit log cannot be changed or deleted' USING ERRCODE = 'raise_exception';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION cb_audit_append_only();

-- 6. Account balances (debit-positive) as a view for reports.
CREATE OR REPLACE VIEW account_balances AS
  SELECT a.id AS account_id, a.code, a.name, a.type,
         COALESCE(SUM(l.debit), 0)::BIGINT AS debits,
         COALESCE(SUM(l.credit), 0)::BIGINT AS credits,
         (COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0))::BIGINT AS balance
  FROM accounts a LEFT JOIN transaction_lines l ON l.account_id = a.id
  GROUP BY a.id;
