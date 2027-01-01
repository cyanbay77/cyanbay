import 'package:flutter/material.dart' hide Page;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data.dart';
import '../format.dart';
import '../forms.dart';
import '../location.dart';
import '../nav.dart';
import '../theme.dart';
import '../tx_rules.dart';
import '../widgets/common.dart';
import '../widgets/customer_box.dart';
import 'home_screen.dart';

/// Records or corrects one entry: refill, sale, payment, rental, return, cash give or expense.
class TxScreen extends ConsumerStatefulWidget {
  final FormKey form;
  final Entry? entry;
  const TxScreen({super.key, required this.form, this.entry});
  @override
  ConsumerState<TxScreen> createState() => _TxScreenState();
}

class _TxScreenState extends ConsumerState<TxScreen> {
  late final F = widget.form;
  late final old = widget.entry?.edit;
  late Picked? who = old?.customer == null ? null : (number: old!.customer!, name: widget.entry!.other, status: 'ACTIVE');
  late final qty = <String, int>{...?old?.items};
  late final cash = TextEditingController(text: old == null ? '' : F == FormKey.payment || F == FormKey.expense ? '${old!.amount ?? ''}' : old!.customer != null || F == FormKey.refill ? '${old!.cash}' : '');
  late final _oldBill = old?.bill ?? widget.entry?.amount;
  late bool fullCash = F != FormKey.refill || old == null || old!.cash == (_oldBill ?? 0);

  /// The charge for open litres; empty means the total.
  late final charge = TextEditingController(text: old != null && F == FormKey.refill ? '${_oldBill ?? ''}' : '');
  late final note = TextEditingController(text: F == FormKey.expense ? old?.note : null);
  late final litres = TextEditingController(text: (qty['OPEN'] ?? 0) > 0 ? '${qty['OPEN']}' : '');
  late String cat = old?.category ?? 'exp:fuel';
  String search = '', _told = '';
  String? error;
  bool busy = false;
  final clientId = newId();

  @override
  void dispose() { cash.dispose(); charge.dispose(); note.dispose(); litres.dispose(); super.dispose(); }

  void change([VoidCallback? f]) => setState(() { f?.call(); error = null; });
  void _pick(Picked? p) => change(() { who = p; charge.clear(); if (old == null) { cash.clear(); fullCash = true; } });

  /// Other quantities have another total, so a charge typed before no longer counts.
  void _setQty(String id, int n) => change(() { qty[id] = n < 0 ? 0 : n; charge.clear(); });
  void _back() {
    FocusManager.instance.primaryFocus?.unfocus();
    ref.read(navProvider.notifier).state = const Dest(Page.home);
  }

  /// A refused sale is reported once, so the customer and the owner hear about it.
  void _tell(String id) {
    if (_told == id) return;
    _told = id;
    Api.i.post('/branch/blocked-sales', {'customerId': id}).catchError((_) { _told = ''; return null; });
  }

  Future<void> _save(Tx t) async {
    if (busy || !t.canPost || !BranchLocation.i.canRecord) return;
    final c = t.c, entry = widget.entry;
    if (t.sale && c == null && t.cashNum < t.due) return setState(() => error = 'Walk-in sales are cash only. Collect PKR ${fmt(t.due)}.');
    setState(() { busy = true; error = null; });
    Future<dynamic> add(String path, Json body, {bool once = true}) => entry != null ? Api.i.patch('/branch/entries/${entry.id}', body) : Api.i.post(path, {...body, if (once) 'clientId': clientId});
    final messenger = ScaffoldMessenger.of(context);
    try {
      final paid = 'PKR ${fmt(t.cashNum)}';
      final (r, msg) = switch (F) {
        FormKey.refill || FormKey.sell => (
            await add('/branch/counter-sales', {if (c != null || entry != null) 'customerId': c?.id, 'items': [for (final i in t.items) if (i.qty > 0) {'productId': i.id, 'qty': i.qty}], 'cash': t.cashNum, if (F == FormKey.refill) 'bill': t.due}),
            'PKR ${fmt(t.due)} ${F.label.toLowerCase()}${c != null ? ' for ${c.name}' : ''}.',
          ),
        FormKey.payment => (await add('/branch/payments', {'customerId': c!.id, 'amount': t.cashNum}), '$paid collected from ${c.name}.'),
        FormKey.expense => (await add('/branch/expenses', {'amount': t.cashNum, 'category': cat, 'note': note.text.trim()}), 'Expense $paid recorded.'),
        FormKey.rent => (await add('/branch/rentals', {'customerId': c!.id, 'qty': t.bottles, 'cash': t.cashNum}, once: false), '${t.bottles} × 19L rented to ${c.name}, cash received $paid.'),
        FormKey.give => (await add('/branch/refunds', {'customerId': c!.id, 'amount': t.cashNum}), '$paid given to ${c.name}.'),
        FormKey.giveBack => (
            await add('/branch/rental-returns', {'customerId': c!.id, 'qty': t.bottles, 'cash': t.cashNum}),
            '${t.bottles} × 19L received back from ${c.name}${t.cashNum > 0 ? ', $paid given (@refund)' : ''}. Sent to the owner or admin to approve; the customer’s bottles and deposit change once approved.',
          ),
      };
      if (!mounted) return;
      // the first try did reach the server: say so, because what he typed since then was not saved
      messenger..clearSnackBars()..showSnackBar(SnackBar(content: Text(r['duplicate'] == true ? "${r['ref']} was already saved. Check it in Today's entries." : '${r['ref']}${entry != null ? ' edited: ' : ' posted: '}${msg.replaceFirst('@refund', '${r['refundRef']}')}')));
      refreshAll(ref);
      _back();
    } catch (e) {
      if (!mounted) return;
      // a rental can't be sent twice safely
      final unsure = F == FormKey.rent && e is ApiError && (e.offline || (e.status ?? 0) >= 500);
      setState(() { busy = false; error = errText(e) + (unsure ? " Look in Today's entries first: it may already be saved." : ''); });
      refreshAll(ref);
    }
  }

  @override
  Widget build(BuildContext context) {
    final home = ref.watch(homeProvider), entry = widget.entry;
    final cq = who != null && who!.status != 'PENDING' ? ref.watch(customerProvider(who!.number)) : null;
    final cats = F == FormKey.expense ? ref.watch(categoriesProvider) : null;
    final t = Tx(form: F, home: home.valueOrNull, who: who, c: cq?.valueOrNull, qty: qty, cash: cash.text, charge: charge.text, note: note.text, search: search, entry: entry, fullCash: fullCash);
    final c = t.c;
    if (t.refused) { final id = c!.id; WidgetsBinding.instance.addPostFrameCallback((_) => _tell(id)); } else { _told = ''; }

    Widget stepper(String name, String id, {bool enabled = true}) {
      Widget b(String sign, String label, int d) => Semantics(
            label: label, excludeSemantics: true, button: true, enabled: enabled, onTap: enabled ? () => _setQty(id, (qty[id] ?? 0) + d) : null,
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(minimumSize: const Size(44, 44), padding: EdgeInsets.zero, foregroundColor: teal, side: const BorderSide(color: Color(CB.tealLine)), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 20)),
              onPressed: enabled ? () => _setQty(id, (qty[id] ?? 0) + d) : null,
              child: Text(sign),
            ),
          );
      return Row(mainAxisSize: MainAxisSize.min, spacing: 6, children: [
        b('−', 'Less $name', -1),
        ConstrainedBox(constraints: const BoxConstraints(minWidth: 32), child: Text('${qty[id] ?? 0}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: teal))),
        b('+', 'More $name', 1),
      ]);
    }

    Widget named(String name, String sub) => Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 2, children: [Text(name, style: t14b), Text(sub, style: s12)]);
    Widget card(List<Widget> children) => Panel(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4), child: Gap(0, children));

    return Gap(12, [
      ...loadError(home.error),
      if (home.valueOrNull?.closed == true) locked,
      Row(spacing: 10, children: [
        IconButton.outlined(tooltip: 'Back to Home', style: IconButton.styleFrom(backgroundColor: Colors.white, side: const BorderSide(color: Color(CB.fieldLine)), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)), minimumSize: const Size(44, 44)), onPressed: _back, icon: const PathIcon('M15 18l-6-6 6-6', size: 20, stroke: 2, color: Color(CB.ink))),
        Container(width: 40, height: 40, alignment: Alignment.center, decoration: BoxDecoration(color: F.bg, borderRadius: BorderRadius.circular(10)), child: PathIcon(F.icon, color: F.fg)),
        Expanded(child: Text(F.label, style: heading(19))),
      ]),
      if (entry != null) Notice.warn('Editing ${entry.ref} · ${time12(entry.createdAt)} · change it and press Save changes'),
      if (F.cust != Cust.none) CustomerBox(required: F.cust == Cust.required, who: who, customer: c, error: cq?.error, onPick: _pick, onType: (v) => change(() => search = v)),

      if (F == FormKey.payment && c != null && !t.sameCust)
        card([
          ItemRow.text(t.bal < 0 ? 'Water bill (advance held)' : 'Water bill', money(t.bal)),
          ItemRow.text(t.refundable > 0 ? 'Bottle deposit (refundable)' : 'Bottle deposit due', t.refundable > 0 ? '−${fmt(t.refundable)}' : fmt(t.depDue)),
          ItemRow.total('Total payable', 'PKR ${fmt(t.payable)}'),
        ]),
      if (F == FormKey.give && c != null)
        card([
          if (c.returnsWaiting > 0) ItemRow.text('Bottles waiting for approval', '${c.returnsWaiting} × 19L'),
          ItemRow.text(t.advance > 0 ? 'Water advance' : 'Water bill', 'PKR ${fmt(t.advance > 0 ? t.advance : t.water)}'),
          ItemRow.text(t.refundable > 0 ? 'Bottle deposit (refundable)' : 'Bottle deposit due', 'PKR ${fmt(t.refundable > 0 ? t.refundable : t.depDue)}'),
          ItemRow.total('Wallet to give back', 'PKR ${fmt(t.wallet)}'),
          if (t.wallet > 0) Padding(padding: const EdgeInsets.only(bottom: 8), child: Choice<int>(chips: true, options: [(t.wallet, 'Give all ${fmt(t.wallet)}')], value: t.cashNum, onPick: (v) => change(() => cash.text = '$v'))),
        ]),

      if (t.sale || t.isDep)
        card([
          for (final i in t.items)
            ItemRow(
              left: named(i.name, '${i.price == null ? 'No price set' : 'PKR ${fmt(i.price)}'}${i.id == 'OPEN' && i.price != null ? ' per litre · type the litres' : ''}${i.stock != null ? ' · ${i.stock} in stock' : ''}'),
              right: i.id == 'OPEN'
                  ? Row(mainAxisSize: MainAxisSize.min, spacing: 6, children: [
                      SizedBox(width: 96, child: NumberField(controller: litres, label: 'Litres of open water', hint: '0', enabled: i.price != null, align: TextAlign.end, line: const Color(CB.tealLine), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: teal), onChanged: (v) => _setQty('OPEN', toNum(v)))),
                      const Text('litres', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: teal)),
                    ])
                  : stepper(i.name, i.id, enabled: i.price != null),
            ),
          if (t.isDep) ItemRow(left: named('19L bottles', c != null ? 'Deposit PKR ${fmt(c.depositRate)} each' : 'Deposit as per the customer’s prices'), right: stepper('19L bottles', depId)),
          ItemRow.total(F == FormKey.rent ? 'Bottle deposit' : F == FormKey.giveBack ? 'Deposit value of bottles (refundable after approval)' : 'Total', 'PKR ${fmt(t.total)}'),
          if (t.flex) ...[
            Row(spacing: 10, children: [
              const Expanded(child: Text('Charge (PKR)', style: t14b)),
              SizedBox(width: 140, child: NumberField(controller: charge, label: 'Charge', selectAll: true, hint: '${t.total}', align: TextAlign.end, line: teal, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600), onChanged: (_) => change())),
            ]),
            Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text('Open litres can be charged PKR ${Tx.openSlack} more or less, from PKR ${fmt(t.minCharge)} to PKR ${fmt(t.maxCharge)}.', style: s12)),
          ],
        ]),

      if (F == FormKey.expense)
        Panel(
          child: Gap(8, [
            const Text('Category', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(CB.slate))),
            ...loadError(cats?.error),
            Choice<String>(chips: true, options: cats?.valueOrNull ?? const [], value: cat, onPick: (v) => change(() => cat = v)),
            Labeled('What was it for', child: TextField(controller: note, onChanged: (_) => change(), textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(hintText: 'e.g. Generator diesel'))),
          ]),
        ),

      Panel(
        child: Gap(8, [
          if (F == FormKey.refill)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero, dense: true, visualDensity: VisualDensity.compact, activeColor: green, controlAffinity: ListTileControlAffinity.leading,
              title: const Text('Full cash received', style: t14b),
              value: fullCash, onChanged: (v) => change(() { fullCash = v!; if (!fullCash) cash.clear(); }),
            ),
          if (F != FormKey.refill || !fullCash)
            Row(spacing: 10, children: [
            Expanded(child: Text(F == FormKey.refill ? 'Amount (PKR)' : F == FormKey.expense ? 'Amount paid (PKR)' : t.givesCash ? 'Cash given (PKR)' : 'Cash received (PKR)', style: t14b)),
            SizedBox(width: 140, child: NumberField(controller: cash, label: 'Cash', selectAll: true, hint: F == FormKey.payment || F == FormKey.refill ? null : '${t.cashNum}', align: TextAlign.end, line: green, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600), onChanged: (_) => change())),
          ]),
          Text(t.after, style: const TextStyle(fontSize: 13, color: Color(CB.slate))),
        ]),
      ),
      if (t.block.isNotEmpty && t.block != Tx.pickFirst) Notice.error(t.block),
      if (error != null) Notice.error(error!),
      ListenableBuilder(listenable: BranchLocation.i, builder: (_, _) => TwoButtons(onCancel: _back, onPost: t.canPost && !busy && BranchLocation.i.canRecord ? () => _save(t) : null, label: busy ? 'Saving…' : t.button)),
    ]);
  }
}
