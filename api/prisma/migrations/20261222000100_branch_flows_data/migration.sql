-- Starting data for the branch flows (its own migration: a new enum value cannot be used in the one that adds it).
-- Adds only what is missing; nothing the owner has set is changed.

INSERT INTO "accounts" ("id", "code", "name", "type") VALUES
  (gen_random_uuid(), 'rev:goods', 'Bottle and cap sales', 'REVENUE'),
  (gen_random_uuid(), 'exp:meals', 'Staff meals', 'EXPENSE'),
  (gen_random_uuid(), 'exp:filters', 'Filters and chemicals', 'EXPENSE'),
  (gen_random_uuid(), 'exp:stock', 'Stock purchases', 'EXPENSE')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "products" ("id", "name", "kind", "litres", "revenue_account_code", "track_stock", "count_at_close", "sort_order") VALUES
  ('B19', '19L bottle', 'GOODS', NULL, 'rev:goods', true, true, 6),
  ('B13', '13L bottle', 'GOODS', NULL, 'rev:goods', true, true, 7),
  ('CAP', 'Bottle cap', 'GOODS', NULL, 'rev:goods', false, false, 8)
ON CONFLICT ("id") DO NOTHING;

-- Starting prices from the prototype for every service area; the owner changes them in Setup.
INSERT INTO "area_prices" ("id", "area_id", "product_id", "price", "effective_from")
SELECT gen_random_uuid(), a."id", p."id", p."price", (now() AT TIME ZONE 'Asia/Karachi')::date
FROM "service_areas" a CROSS JOIN (VALUES ('B19', 1200), ('B13', 900), ('CAP', 10)) AS p("id", "price")
WHERE NOT EXISTS (SELECT 1 FROM "area_prices" x WHERE x."area_id" = a."id" AND x."product_id" = p."id");

-- The limit was stored but never used until now, so 0 only ever meant "not set".
UPDATE "customers" SET "overpay_limit" = 5000 WHERE "overpay_limit" = 0;
