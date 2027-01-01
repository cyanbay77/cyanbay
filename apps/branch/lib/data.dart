import 'dart:math';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'api/api_client.dart';
import 'format.dart';
import 'forms.dart';

typedef Json = Map<String, dynamic>;
int _int(Object? v) => (v as num?)?.round() ?? 0;
List<Json> rowsOf(Object? v) => [for (final x in (v as List? ?? const [])) Json.from(x as Map)];

class Product {
  final String id, name, group;
  final int? price, stock;
  const Product({required this.id, required this.name, required this.group, this.price, this.stock});
  Product.of(Json j) : this(id: j['id'], name: j['name'], group: j['group'], price: (j['price'] as num?)?.round(), stock: (j['stock'] as num?)?.round());
}

/// Cash, today's sales, counter prices and stock: the header and most screens use it.
class HomeData {
  final bool closed;
  final int inHand, inTransit, salesToday;
  final List<Product> products;
  const HomeData({this.closed = false, this.inHand = 0, this.inTransit = 0, this.salesToday = 0, this.products = const []});
  HomeData.of(Json j)
      : this(closed: j['closed'] == true, inHand: _int(j['cash']['inHand']), inTransit: _int(j['cash']['inTransit']), salesToday: _int(j['salesToday']), products: [for (final p in rowsOf(j['products'])) Product.of(p)]);
}

/// One entry with what it did to the rep's cash. [edit] is set while the rep may still correct it.
class Entry {
  final String id, ref, type, other, date, createdAt;
  final String? note;
  final int? amount, paid;
  final int move, balance;
  final bool locked;
  final EntryEdit? edit;
  const Entry({this.id = '', this.ref = '', required this.type, this.other = '', this.date = '', this.createdAt = '', this.note, this.amount, this.paid, this.move = 0, this.balance = 0, this.locked = false, this.edit});
  Entry.of(Json j)
      : this(
          id: j['id'] ?? '', ref: j['ref'], type: j['type'], other: j['other'] ?? '', date: j['date'], createdAt: j['createdAt'], note: j['note'],
          amount: (j['amount'] as num?)?.round(), paid: (j['paid'] as num?)?.round(), move: _int(j['move']), balance: _int(j['balance']), locked: j['locked'] == true,
          edit: j['edit'] == null ? null : EntryEdit.of(Json.from(j['edit'])),
        );

  /// The form this entry was made with.
  FormKey get form => switch (type) { 'counterSale' => FormKey.refill, 'bottleSale' => FormKey.sell, 'payment' => FormKey.payment, _ => FormKey.expense };
}

class EntryEdit {
  final String? customer, category, note;
  final Map<String, int> items;
  final int cash;
  final int? amount;

  /// What a sale was charged; open litres may differ a little from litres × price.
  final int? bill;
  const EntryEdit({this.customer, this.category, this.note, this.items = const {}, this.cash = 0, this.amount, this.bill});
  EntryEdit.of(Json j)
      : this(customer: j['customer'], category: j['category'], note: j['note'], items: {for (final i in rowsOf(j['items'])) i['productId']: _int(i['qty'])}, cash: _int(j['cash']), amount: (j['amount'] as num?)?.round(), bill: (j['bill'] as num?)?.round());
}

class Customer {
  final String id, number, name, status;
  final String? idn, blocked;
  final int creditLimit, overpayLimit, waterBalance, bottles, depositDue, depositRate, returnsWaiting;
  final Map<String, int> rates;
  const Customer({this.id = '', required this.number, required this.name, this.status = 'ACTIVE', this.idn, this.blocked, this.creditLimit = 0, this.overpayLimit = 0, this.waterBalance = 0, this.bottles = 0, this.depositDue = 0, this.depositRate = 0, this.returnsWaiting = 0, this.rates = const {}});
  Customer.of(Json j)
      : this(
          id: j['id'], number: j['number'], name: j['name'], status: j['status'], idn: j['idn'], blocked: j['blocked'], creditLimit: _int(j['creditLimit']), overpayLimit: _int(j['overpayLimit']), waterBalance: _int(j['waterBalance']),
          bottles: _int(j['bottles']), depositDue: _int(j['depositDue']), depositRate: _int(j['depositRate']), returnsWaiting: _int(j['returnsWaiting']),
          rates: {for (final e in (j['rates'] as Map? ?? {}).entries) if (e.value != null) e.key as String: _int(e.value)},
        );
}

/// A customer chosen in a form, before his balance has loaded.
typedef Picked = ({String number, String name, String status});

final homeProvider = FutureProvider.autoDispose<HomeData>((ref) async => HomeData.of(Json.from(await Api.i.get('/branch/home'))));
final customerProvider = FutureProvider.autoDispose.family<Customer, String>((ref, number) async => Customer.of(Json.from(await Api.i.get('/branch/customers/${Uri.encodeComponent(number)}'))));
final entriesProvider = FutureProvider.autoDispose<Json>((ref) async => Json.from(await Api.i.get('/branch/entries')));
final cashLedgerProvider = FutureProvider.autoDispose.family<Json, (String, String)>((ref, d) async => Json.from(await Api.i.get('/branch/ledger', {'from': d.$1, 'to': d.$2})));
final stockLedgerProvider = FutureProvider.autoDispose.family<Json, (String, String)>((ref, d) async => Json.from(await Api.i.get('/branch/stock-ledger', {'from': d.$1, 'to': d.$2})));
final handoversProvider = FutureProvider.autoDispose<List<Json>>((ref) async => rowsOf(await Api.i.get('/handovers')));
final partiesProvider = FutureProvider.autoDispose<Json>((ref) async => Json.from(await Api.i.get('/handovers/parties')));
final closeProvider = FutureProvider.autoDispose<Json>((ref) async => Json.from(await Api.i.get('/branch/close')));
final storeProvider = FutureProvider.autoDispose<Json>((ref) async => Json.from(await Api.i.get('/branch/store')));

/// Shown in the prototype's order.
const _order = ['exp:fuel', 'exp:meals', 'exp:repairs', 'exp:utilities', 'exp:filters'];
int _place(String code) => _order.contains(code) ? _order.indexOf(code) : 99;
final categoriesProvider = FutureProvider.autoDispose<List<(String, String)>>((ref) async {
  final rows = [for (final r in rowsOf(await Api.i.get('/expense-categories'))) (r['code'] as String, r['name'] as String)];
  return rows.indexed.toList().also((l) => l.sort((a, b) { final d = _place(a.$2.$1) - _place(b.$2.$1); return d != 0 ? d : a.$1 - b.$1; })).map((x) => x.$2).toList();
});

extension<T> on T { T also(void Function(T) f) { f(this); return this; } }

/// After anything is saved, everything shown is loaded again.
void refreshAll(WidgetRef ref) {
  for (final p in <ProviderOrFamily>[homeProvider, customerProvider, entriesProvider, cashLedgerProvider, stockLedgerProvider, handoversProvider, closeProvider, storeProvider]) {
    ref.invalidate(p);
  }
}

final _rnd = Random.secure();

/// Sent with every new entry, so pressing Post again after a lost connection never records it twice.
String newId() => 'branch-${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}-${List.generate(10, (_) => _rnd.nextInt(36).toRadixString(36)).join()}';

const _label = {
  'counterSale': 'Counter sale', 'bottleSale': 'Counter sale', 'payment': 'Payment received', 'rental': 'Rental deposit', 'bottlesBack': 'Bottles received back', 'refund': 'Cash given', 'expense': 'Expense', 'handover': 'Cash handover',
  'stockHandover': 'Stock handover', 'shortage': 'Ledger adjustment', 'stockAdjust': 'Stock correction', 'stockPurchase': 'Stock purchase',
};
String typeLabel(String t) => _label[t] ?? 'Entry';

const _product = {'R19': '19L refill', 'R13': '13L refill', 'OPEN': 'Open water (litres)'};
String _parts(List<String?> x) => x.where((s) => s != null && s.isNotEmpty).join(' · ');

/// One line saying what an entry was.
String describe(Entry t, [String? category]) {
  final note = (t.note ?? '').replaceAllMapped(RegExp(r'× (R19|R13|OPEN)\b'), (m) => '× ${_product[m[1]]}');
  return switch (t.type) {
    'counterSale' || 'bottleSale' => _parts(['Counter sale', note, (t.paid ?? 0) != 0 ? 'paid ${fmt(t.paid)} cash' : null]),
    'payment' => 'Payment by cash',
    'expense' => _parts(['Expense', category, note]),
    'rental' => _parts(['Rental deposit', note]),
    'bottlesBack' => _parts(['Bottles received back', RegExp(r'^\d+ × 19L').stringMatch(note)]),
    'refund' => 'Cash given from wallet',
    'handover' => _parts([note.replaceFirst(RegExp(r' accepted$'), ''), 'PKR ${fmt(t.amount)} cash', t.move < 0 ? 'sent' : 'received']),
    _ => _parts([typeLabel(t.type), note]),
  };
}
