import 'dart:math';
import 'data.dart';
import 'format.dart';
import 'forms.dart';

/// Bottles rented out or received back, in the quantities map.
const depId = 'DEP';

typedef Line = ({String id, String name, int? price, int? stock, int qty});

/// Everything an entry form works out from what was typed: totals, limits, and why it cannot be posted.
/// The same rules as the branch web app (branch-web-app/src/screens/TxForm.tsx); the API makes every final check.
class Tx {
  final FormKey form;
  final HomeData? home;
  final Picked? who;
  final Customer? c;
  final Map<String, int> qty;
  final String cash, charge, note, search;
  final Entry? entry;

  /// "Full cash received" of a refill: the cash is the whole charge. Unticked, it is what was typed.
  final bool fullCash;
  Tx({required this.form, this.home, this.who, this.c, this.qty = const {}, this.cash = '', this.charge = '', this.note = '', this.search = '', this.entry, this.fullCash = true});

  EntryEdit? get old => entry?.edit;
  bool get sale => form.isSale;
  bool get isDep => form.isDeposit;
  bool get givesCash => form.givesCash;

  // correcting an entry: what it sold goes back to stock first
  late final List<Line> items = !sale ? [] : [
    for (final p in home?.products ?? const <Product>[])
      if (p.group == form.name)
        (id: p.id, name: p.name, price: c != null ? c!.rates[p.id] : p.price, stock: p.stock == null ? null : max(0, p.stock!) + (old?.items[p.id] ?? 0), qty: qty[p.id] ?? 0),
  ];
  late final int bottles = qty[depId] ?? 0;
  late final int total = isDep ? bottles * (c?.depositRate ?? 0) : items.fold(0, (s, i) => s + i.qty * (i.price ?? 0));

  /// Open litres may be charged PKR 10 more or less than the total (the API's OPEN_SLACK); other refills are charged the total.
  static const openSlack = 10;
  late final bool flex = form == FormKey.refill && (qty['OPEN'] ?? 0) > 0;
  late final int minCharge = max(1, total - openSlack), maxCharge = total + openSlack;

  /// What the customer is charged: the total, or the charge typed for open litres.
  late final int due = flex && charge.isNotEmpty ? toNum(charge) : total;

  /// The balance shown by the API still includes the entry being corrected, so the API alone checks limits for that customer.
  late final bool sameCust = old != null && c != null && old!.customer == c!.number;
  late final int bal = c?.waterBalance ?? 0;
  late final int cashNum = form == FormKey.refill ? (fullCash ? due : toNum(cash)) : cash.isNotEmpty ? toNum(cash) : form == FormKey.expense || form == FormKey.payment || c != null || isDep || form == FormKey.give ? 0 : total;
  late final int inHand = home?.inHand ?? 0;
  late final int depDue = max(0, c?.depositDue ?? 0);

  /// Refundable only once a return is approved.
  late final int refundable = max(0, -(c?.depositDue ?? 0));
  late final int water = max(0, bal);
  late final int payable = water + depDue;
  late final int advance = max(0, -bal);

  /// What may be given back in cash: the approved deposit, then the water advance.
  late final int wallet = refundable + advance;
  late final int most = c == null ? 0 : max(0, bal + due) + (form == FormKey.payment ? depDue : 0) + c!.overpayLimit;
  late final int rentMost = max(0, (c?.depositDue ?? 0) + total);
  late final int withCust = c == null ? 0 : c!.bottles - c!.returnsWaiting;
  bool get pending => who?.status == 'PENDING';

  /// The sale is refused: over the credit limit, or deactivated.
  late final bool refused = c != null && !sameCust && c!.blocked != null && ((sale && due > 0) || (form == FormKey.rent && c!.status == 'DEACTIVATED'));

  static const pickFirst = 'Pick the customer first.';

  /// Why it cannot be posted; empty when nothing is wrong.
  late final String block = _block();
  String _block() {
    final c = this.c;
    if (pending) return '${who!.name} is waiting for owner approval.';
    if (form.cust == Cust.required && who == null) return pickFirst;
    if (who == null && sale && search.trim().isNotEmpty && total > 0) return 'Tap the customer in the list above, or clear the search box for a walk-in.';
    // until the customer's prices have loaded there is no total to compare with
    if (flex && (who == null || c != null) && (due < minCharge || due > maxCharge)) return 'The refill amount can be PKR ${fmt(minCharge)} to PKR ${fmt(maxCharge)}.';
    if (who == null && sale && cash.isNotEmpty && cashNum > due) return 'Walk-in customers pay exactly PKR ${fmt(due)}. They can’t pay more than what is due.';
    if (who == null && sale && due > 0 && cashNum < due) return 'Walk-in sales are cash only. Collect PKR ${fmt(due)}.';
    if (form == FormKey.expense && home != null && cashNum > inHand + (old?.amount ?? 0)) return 'You hold only PKR ${fmt(inHand)}. An expense can’t be more than the cash with you.';
    if (c != null && !sameCust && (form == FormKey.payment || sale) && cashNum > most) {
      return 'At most PKR ${fmt(most)} can be taken: ${form == FormKey.payment && depDue > 0 ? 'the water bill and bottle deposit' : 'the bill'} plus PKR ${fmt(c.overpayLimit)} allowed over and above it. Anything above the bill is kept as the customer’s advance.';
    }
    for (final i in items) {
      if (i.stock != null && i.qty > i.stock!) return 'Only ${i.stock} × ${i.name} in stock.';
    }
    if (refused) return c!.blocked! + (c.status == 'DEACTIVATED' ? ' The owner has been notified.' : ' The customer was sent a notification: "Due to your overdue balance, we are sorry that we are not able to make the sale."');
    if (form == FormKey.giveBack && c != null && bottles > withCust) return '${c.name} has only $withCust × 19L bottles.${c.returnsWaiting > 0 ? ' ${c.returnsWaiting} more wait for approval.' : ''}';
    if (form == FormKey.rent && c != null && bottles > 0 && cashNum > rentMost) return 'At most PKR ${fmt(rentMost)} can be taken: the bottle deposit due.';
    if (form == FormKey.give && c != null && cashNum > wallet) {
      return wallet > 0 ? 'Only PKR ${fmt(wallet)} can be given. ${c.name}\'s wallet cannot go below PKR 0.' : '${c.name} has no wallet balance to give back.${c.returnsWaiting > 0 ? ' Cash can be given once the owner or admin approves the bottle return.' : ''}';
    }
    if (form == FormKey.giveBack && c != null && cashNum > refundable) return refundable > 0 ? 'Only PKR ${fmt(refundable)} of the deposit can be given back.' : '${c.name} has no approved deposit to give back. Cash can be given once the owner or admin approves the bottle return.';
    if (givesCash && home != null && cashNum > inHand) return 'You hold only PKR ${fmt(inHand)}. You can’t give more than the cash with you.';
    if (form == FormKey.expense && cashNum > 0 && note.trim().length < 3) return 'Write what it was for.';
    return '';
  }

  late final bool ready = home != null && (who == null || c != null) && (form == FormKey.expense || form == FormKey.payment || form == FormKey.give ? cashNum > 0 : isDep ? bottles > 0 : due > 0);
  late final bool canPost = ready && block.isEmpty && !home!.closed;

  /// The line under the cash box.
  String get after {
    final c = this.c;
    if (form == FormKey.expense) return 'Paid from your cash. You hold PKR ${fmt(inHand)}.';
    if (form == FormKey.rent) return c != null && bottles > 0 && cashNum < rentMost ? 'PKR ${fmt(rentMost - cashNum)} bottle deposit stays due from the customer.' : 'Collected into your cash.';
    if (form == FormKey.give) {
      return c == null ? 'Paid from your cash.' : wallet > 0 ? 'Paid from your cash. Wallet after: PKR ${fmt(max(0, wallet - cashNum))}.' : c.returnsWaiting > 0 ? 'Nothing to give yet: the deposit is refundable once the owner or admin approves the return.' : 'Nothing to give: the wallet is PKR 0.';
    }
    if (form == FormKey.giveBack) return c == null ? 'Paid from your cash.' : refundable > 0 ? 'Paid from your cash. PKR ${fmt(max(0, refundable - cashNum))} stays refundable.' : 'Nothing to give yet: the deposit is refundable once the owner or admin approves the return.';
    if (c != null) return sameCust ? 'The customer’s balance is worked out again when you save.' : _balanceAfter(c);
    if (form == FormKey.payment) return 'Balance after: PKR 0';
    if (due == 0) return 'Add the bottles or litres first.';
    return cashNum < due ? 'Walk-in sales are cash only.' : 'Change to give: PKR ${fmt(cashNum - due)}';
  }

  /// Cash pays the water bill first, then any deposit due, and the rest is an advance: the same split as the API.
  String _balanceAfter(Customer c) {
    final owed = c.waterBalance + due, toWater = min(cashNum, max(0, owed)), deposit = min(cashNum - toWater, max(0, c.depositDue));
    return 'Balance after: PKR ${money(owed - (cashNum - deposit))}${deposit > 0 ? ' · PKR ${fmt(deposit)} goes to the deposit due' : ''}';
  }

  String get button => entry != null ? 'Save changes' : switch (form) {
        FormKey.payment => 'Post payment · PKR ${fmt(cashNum)}',
        FormKey.expense => 'Post expense · PKR ${fmt(cashNum)}',
        FormKey.rent => 'Rent out bottle · cash PKR ${fmt(cashNum)}',
        FormKey.giveBack => 'Receive bottle back · $bottles × 19L',
        FormKey.give => 'Give cash · PKR ${fmt(cashNum)}',
        _ => 'Post ${form.label.toLowerCase()} · PKR ${fmt(due)}',
      };
}
