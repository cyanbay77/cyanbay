import 'package:cyanbay_branch/data.dart';
import 'package:cyanbay_branch/format.dart';
import 'package:cyanbay_branch/forms.dart';
import 'package:cyanbay_branch/tx_rules.dart';
import 'package:flutter_test/flutter_test.dart';

const home = HomeData(inHand: 1000, products: [Product(id: 'R19', name: '19L refill', group: 'refill', price: 100), Product(id: 'OPEN', name: 'Open water', group: 'refill', price: 4), Product(id: 'B19', name: '19L bottle', group: 'sell', price: 1500, stock: 3)]);
Customer cust({int water = 300, int due = 200, int bottles = 2, int waiting = 0, String? blocked, String status = 'ACTIVE'}) =>
    Customer(id: 'c', number: 'CB-000101', name: 'Ayesha', waterBalance: water, depositDue: due, overpayLimit: 500, bottles: bottles, returnsWaiting: waiting, depositRate: 1000, blocked: blocked, status: status, rates: const {'R19': 90, 'OPEN': 4});
Tx tx(FormKey f, {Customer? c, Map<String, int> qty = const {}, String cash = '', String charge = '', String note = '', String search = '', Entry? entry, HomeData? h = home, bool full = true}) =>
    Tx(form: f, home: h, who: c == null ? null : (number: c.number, name: c.name, status: c.status), c: c, qty: qty, cash: cash, charge: charge, note: note, search: search, entry: entry, fullCash: full);

void main() {
  test('refill: full cash, or what was typed', () {
    expect(tx(FormKey.refill, qty: {'R19': 2}, full: false).block, 'Walk-in sales are cash only. Collect PKR 200.');
    expect(tx(FormKey.refill, qty: {'R19': 2}, cash: '150', full: false).canPost, false);
    expect(tx(FormKey.refill, qty: {'R19': 2}, cash: '200', full: false).canPost, true);
    final t = tx(FormKey.refill, c: cust(), qty: {'R19': 2}, full: false);
    expect((t.cashNum, t.canPost), (0, true));
    expect(tx(FormKey.refill, c: cust(), qty: {'R19': 2}).cashNum, 180);
    expect(tx(FormKey.refill).after, 'Add the bottles or litres first.');
  });

  test('open litres: charged PKR 10 more or less than the total', () {
    final t = tx(FormKey.refill, qty: {'OPEN': 24}, charge: '100');
    expect((t.total, t.due, t.cashNum, t.canPost, t.button), (96, 100, 100, true, 'Post water refill · PKR 100'));
    expect(tx(FormKey.refill, qty: {'OPEN': 24}).due, 96);
    for (final ok in ['86', '106']) { expect(tx(FormKey.refill, qty: {'OPEN': 24}, charge: ok).canPost, true, reason: ok); }
    for (final no in ['85', '107', '0']) { expect(tx(FormKey.refill, qty: {'OPEN': 24}, charge: no).block, 'The refill amount can be PKR 86 to PKR 106.', reason: no); }
    expect(tx(FormKey.refill, qty: {'OPEN': 1}, charge: '1').canPost, true);
    expect(tx(FormKey.refill, qty: {'OPEN': 1}, charge: '0').block, 'The refill amount can be PKR 1 to PKR 14.');
    // bottles sold with open litres share the one charge; bottles alone are always the total
    expect(tx(FormKey.refill, qty: {'R19': 1, 'OPEN': 24}, charge: '200').due, 200);
    expect(tx(FormKey.refill, qty: {'R19': 2}, charge: '205').due, 200);
    // the charge, not the total, decides the cash and the balance
    expect(tx(FormKey.refill, qty: {'OPEN': 24}, charge: '100', cash: '96', full: false).block, 'Walk-in sales are cash only. Collect PKR 100.');
    final c = tx(FormKey.refill, c: cust(due: 0), qty: {'OPEN': 24}, charge: '100', cash: '50', full: false);
    expect((c.most, c.after), (900, 'Balance after: PKR 350'));
  });

  test('a walk-in pays a bottle sale in full', () {
    expect(tx(FormKey.sell, qty: {'B19': 1}, cash: '1000').block, 'Walk-in sales are cash only. Collect PKR 1,500.');
    expect(tx(FormKey.sell, qty: {'B19': 1}).canPost, true);
  });

  test('walk-in: cash is the total by default, never more', () {
    final t = tx(FormKey.refill, qty: {'R19': 2});
    expect((t.total, t.cashNum, t.canPost), (200, 200, true));
    expect(tx(FormKey.refill, qty: {'R19': 2}, cash: '250', full: false).block, startsWith('Walk-in customers pay exactly PKR 200'));
    expect(tx(FormKey.refill, qty: {'R19': 2}, search: 'aye').block, startsWith('Tap the customer'));
    expect(tx(FormKey.refill).canPost, false);
  });

  test("customer: his own price, bill first, then the deposit", () {
    final t = tx(FormKey.refill, c: cust(), qty: {'R19': 2}, cash: '600', full: false);
    expect((t.total, t.block), (180, ''));
    expect(t.after, 'Balance after: PKR 0 · PKR 120 goes to the deposit due');
    expect(tx(FormKey.refill, c: cust(), qty: {'R19': 2}, cash: '981', full: false).block, startsWith('At most PKR 980'));
    expect(tx(FormKey.payment, c: cust(due: 0), cash: '400').after, 'Balance after: PKR −100');
  });

  test('stock, and what the corrected entry goes back to stock', () {
    expect(tx(FormKey.sell, qty: {'B19': 4}).block, 'Only 3 × 19L bottle in stock.');
    const e = Entry(type: 'bottleSale', edit: EntryEdit(items: {'B19': 1}));
    final t = tx(FormKey.sell, qty: {'B19': 4}, entry: e);
    expect((t.block, t.button), ('', 'Save changes'));
  });

  test('collect cash: nothing by default, up to everything due plus the extra allowed', () {
    final t = tx(FormKey.payment, c: cust());
    expect((t.cashNum, t.payable, t.canPost), (0, 500, false));
    expect(tx(FormKey.payment, c: cust(), cash: '1000').block, '');
    expect(tx(FormKey.payment, c: cust(), cash: '1001').block, startsWith('At most PKR 1,000'));
    expect(tx(FormKey.payment).block, Tx.pickFirst);
  });

  test('refused sales, but payments still work', () {
    final c = cust(blocked: 'Over the limit.');
    expect(tx(FormKey.refill, c: c, qty: {'R19': 1}).refused, true);
    expect(tx(FormKey.refill, c: c).refused, false);
    expect(tx(FormKey.payment, c: c, cash: '100').canPost, true);
    expect(tx(FormKey.rent, c: c, qty: {depId: 1}).refused, false);
    expect(tx(FormKey.rent, c: cust(blocked: 'Deactivated.', status: 'DEACTIVATED'), qty: {depId: 1}).refused, true);
    expect(tx(FormKey.refill, c: cust(status: 'PENDING'), qty: {'R19': 1}).block, contains('waiting for owner approval'));
  });

  test('rentals, returns and cash given back', () {
    expect(tx(FormKey.rent, c: cust(), qty: {depId: 1}, cash: '1201').block, startsWith('At most PKR 1,200'));
    expect(tx(FormKey.giveBack, c: cust(waiting: 1), qty: {depId: 2}).block, 'Ayesha has only 1 × 19L bottles. 1 more wait for approval.');
    expect(tx(FormKey.giveBack, c: cust(), qty: {depId: 1}).canPost, true);
    expect(tx(FormKey.giveBack, c: cust(), qty: {depId: 1}, cash: '10').block, contains('no approved deposit'));
    expect(tx(FormKey.give, c: cust(), cash: '10').block, 'Ayesha has no wallet balance to give back.');
    expect(tx(FormKey.give, c: cust(waiting: 1), cash: '10').block, contains('approves the bottle return'));
    // the wallet: approved deposit and water advance together
    expect(tx(FormKey.give, c: cust(water: -300, due: -500), cash: '801').block, "Only PKR 800 can be given. Ayesha's wallet cannot go below PKR 0.");
    final g = tx(FormKey.give, c: cust(water: -300), cash: '200');
    expect((g.canPost, g.after), (true, 'Paid from your cash. Wallet after: PKR 100.'));
    expect(tx(FormKey.give, c: cust(due: -5000), cash: '1001').block, startsWith('You hold only PKR 1,000'));
  });

  test('expense: within the cash held, with a note', () {
    expect(tx(FormKey.expense, cash: '1001', note: 'Diesel').block, startsWith('You hold only'));
    expect(tx(FormKey.expense, cash: '100').block, 'Write what it was for.');
    expect(tx(FormKey.expense, cash: '100', note: 'Diesel').canPost, true);
  });

  test('nothing is posted on a closed day or before the numbers have loaded', () {
    expect(tx(FormKey.refill, qty: {'R19': 1}, h: HomeData(closed: true, products: home.products)).canPost, false);
    expect(tx(FormKey.expense, cash: '100', note: 'Diesel', h: null).canPost, false);
  });

  test('money, Pakistan time and entry text', () {
    expect((money(-1250), signed(0), signed(-5), signed(1500)), ('−1,250', '0', '−5', '+1,500'));
    expect((time12('2026-12-30T20:05:00Z'), dateLabel('2026-12-30T20:05:00Z'), dayLabel('2026-12-31')), ('01:05 am', '31 Dec 2026', 'Thu, 31 Dec'));
    expect(describe(const Entry(type: 'counterSale', note: '2 × R19', paid: 100)), 'Counter sale · 2 × 19L refill · paid 100 cash');
    expect(describe(const Entry(type: 'handover', note: 'HO-1 accepted', amount: 500, move: -500)), 'HO-1 · PKR 500 cash · sent');
  });
}
