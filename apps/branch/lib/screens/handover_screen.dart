import 'dart:math';
import 'package:flutter/material.dart' hide Page;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../auth.dart';
import '../config.dart';
import '../data.dart';
import '../format.dart';
import '../nav.dart';
import '../widgets/common.dart';

/// Someone who can receive: [id] is sent to the API, [who] is the short name used in sentences.
typedef Party = ({String id, String label, String who, bool account});
typedef PartyGroup = (String, List<Party>);

List<PartyGroup> partyGroups(Json? p, {required bool cash}) {
  if (p == null) return const [];
  final people = rowsOf(p['cash']), stock = rowsOf(p['stock']);
  List<Party> role(String r) => [for (final x in people) if (x['role'] == r) (id: x['id'], label: '${x['name']}${x['branch'] != null ? ' · ${x['branch']}' : ''}', who: x['name'], account: false)];
  Party place(Json x, [String? tail]) => (id: x['holder'], label: '${x['person'] ?? 'No rep'} · ${tail ?? x['name']}', who: x['person'] ?? x['name'], account: false);
  final all = <PartyGroup>[
    if (cash) ...[
      ('Owner', role('OWNER')), ('Admin', role('ADMIN')), ('Branch reps', role('BRANCH_REP')),
      ('Accounts', [for (final x in rowsOf(p['accounts'])) (id: x['id'], label: x['name'], who: x['name'], account: true)]),
    ] else ...[
      ('Owner', [for (final x in stock) if (x['master'] == true) place(x)]),
      ('Branch reps', [for (final x in stock) if (x['master'] != true && x['holder'] != 'ADM') place(x)]),
      ('Admin', [for (final x in stock) if (x['holder'] == 'ADM') place(x, 'admin and riders')]),
    ],
  ];
  return all.where((g) => g.$2.isNotEmpty).toList();
}

const _status = {'OPEN': ('In transit', Color(CB.amber), Color(CB.amberBg)), 'ACCEPTED': ('Accepted', Color(0xFF1C5E33), Color(0xFFE8F6EC)), 'REJECTED': ('Rejected', Color(CB.redInk), Color(CB.redBg)), 'CANCELLED': ('Cancelled', Color(CB.redInk), Color(CB.redBg))};

/// Hands over cash or stock, and accepts what others sent.
class HandoverScreen extends ConsumerStatefulWidget {
  const HandoverScreen({super.key});
  @override
  ConsumerState<HandoverScreen> createState() => _HandoverScreenState();
}

class _HandoverScreenState extends ConsumerState<HandoverScreen> {
  bool cash = true, busy = false;
  Party? to;
  final amount = TextEditingController(), tid = TextEditingController(), note = TextEditingController();
  final Map<String, TextEditingController> qty = {};
  String? error;
  String clientId = newId();
  final settling = <String>{};

  @override
  void dispose() {
    for (final c in [amount, tid, note, ...qty.values]) { c.dispose(); }
    super.dispose();
  }

  void _clear() {
    to = null;
    error = null;
    for (final c in [amount, tid, note, ...qty.values]) { c.clear(); }
    clientId = newId();
  }

  void _ok(_) => setState(() => error = null);

  Future<void> _choose(List<PartyGroup> groups) async {
    FocusScope.of(context).unfocus();
    final p = await showModalBottomSheet<Party>(
      context: context, isScrollControlled: true, useSafeArea: true, showDragHandle: true,
      builder: (c) => ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.7),
        child: ListView(shrinkWrap: true, padding: EdgeInsets.only(bottom: 12 + MediaQuery.paddingOf(c).bottom), children: [
          for (final (name, items) in groups) ...[
            Padding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 4), child: Text(name.toUpperCase(), style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.4, color: Color(CB.muted)))),
            for (final i in items) ListTile(title: Text(i.label), selected: i.id == to?.id, selectedColor: teal, selectedTileColor: const Color(CB.tealBg), onTap: () => Navigator.pop(c, i)),
          ],
        ]),
      ),
    );
    if (p != null && mounted) setState(() { to = p; error = null; });
  }

  Future<void> _send(int free, List<Product> stock) async {
    if (busy) return;
    final amt = toNum(amount.text), t = to, me = Auth.i.me!.name;
    final items = [for (final p in stock) if (toNum(qty[p.id]?.text ?? '') > 0) (p: p, n: toNum(qty[p.id]!.text))];
    final over = items.where((i) => i.n > max(0, i.p.stock!)).firstOrNull;
    final wrong = t == null ? 'Select who receives.'
        : cash ? (amt == 0 ? 'Enter an amount above 0.' : amt > free ? 'Only PKR ${fmt(free)} is free to hand over.' : t.account && tid.text.trim().length < 3 ? (t.id == 'bank' ? 'Enter the bank deposit reference.' : 'Enter the JazzCash transaction ID (TID).') : null)
        : items.isEmpty ? 'Enter the quantity of at least one item.' : over != null ? 'Only ${max(0, over.p.stock!)} × ${over.p.name} free to hand over.' : null;
    if (wrong != null) return setState(() => error = wrong);
    setState(() { busy = true; error = null; });
    try {
      final r = await Api.i.post('/handovers', {
        'kind': cash ? 'CASH' : 'STOCK', if (note.text.trim().isNotEmpty) 'note': note.text.trim(), 'clientId': clientId,
        if (cash) ...{'amount': amt, if (t!.account) ...{'toAccount': t.id, 'tid': tid.text.trim()} else 'toUserId': t.id},
        if (!cash) ...{'toHolder': t!.id, 'items': [for (final i in items) {'productId': i.p.id, 'qty': i.n}]},
      });
      if (!mounted) return;
      toast(context, '${r['ref']}: ${cash ? 'PKR ${fmt(r['amount'])}' : items.map((i) => '${i.n} × ${i.p.name}').join(', ')} from $me to ${t!.who}, in transit until accepted.');
      setState(_clear);
    } catch (e) {
      if (mounted) setState(() => error = errText(e));
    }
    if (!mounted) return;
    setState(() => busy = false);
    refreshAll(ref);
  }

  Future<void> _settle(Json x, String action, Json body, String done) async {
    if (!settling.add(x['id'])) return;
    setState(() {});
    String msg;
    try { await Api.i.post('/handovers/${x['id']}/$action', body); msg = '${x['ref']} $done'; } catch (e) { msg = errText(e); }
    settling.remove(x['id']);
    if (!mounted) return;
    setState(() {});
    toast(context, msg);
    refreshAll(ref);
  }

  Future<void> _cancel(Json x) async {
    if (await ask(context, title: 'Cancel this handover?', text: '${x['ref']}. The cash or stock stays with you.', ok: 'Cancel handover') == null) return;
    await _settle(x, 'cancel', {}, 'cancelled. The ${x['kind'] == 'CASH' ? 'cash' : 'stock'} is back with you.');
  }

  Future<void> _reject(Json x) async {
    final reason = await ask(context, title: 'Reject this handover?', text: '${x['ref']} · ${x['what']}. It stays with ${x['from']}.', reason: 'Reason (a few words)', ok: 'Reject handover');
    if (reason != null) await _settle(x, 'reject', {'reason': reason}, 'rejected.');
  }

  @override
  Widget build(BuildContext context) {
    final h = ref.watch(homeProvider).valueOrNull, parties = ref.watch(partiesProvider), list = ref.watch(handoversProvider), me = Auth.i.me;
    final free = max(0, h?.inHand ?? 0), stock = [...?h?.products.where((p) => p.stock != null)], t = to;
    return Gap(12, [
      Panel(
        padding: const EdgeInsets.all(14),
        child: Gap(12, [
          Choice<bool>(options: const [(true, 'Cash'), (false, 'Inventory')], value: cash, onPick: (v) => setState(() { cash = v; _clear(); })),
          Text.rich(TextSpan(children: [const TextSpan(text: 'From  ', style: s13), TextSpan(text: '${me?.name} · ${me?.branch}${cash ? ' · PKR ${h == null ? '…' : money(h.inHand)}' : ''}', style: t14b)])),
          Labeled('To', child: OutlinedButton(
            style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft, foregroundColor: Color(t == null ? CB.muted : CB.ink), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 15)),
            onPressed: parties.hasValue ? () => _choose(partyGroups(parties.value, cash: cash)) : null,
            child: Row(children: [Expanded(child: Text(t?.label ?? 'Select who receives')), const Icon(Icons.arrow_drop_down, color: teal)]),
          )),
          ...loadError(parties.error),
          if (cash) Labeled('Amount (PKR) · PKR ${fmt(free)} free', child: NumberField(controller: amount, onChanged: _ok)),
          if (cash && t != null && t.account) ...[
            const Notice.hint('Deposit the cash into the account first, then record it here with the reference. It stays in transit until the accountant confirms it.'),
            Labeled(t.id == 'bank' ? 'Bank deposit reference' : 'JazzCash transaction ID (TID)', child: TextField(controller: tid, onChanged: _ok)),
          ],
          if (!cash) for (final p in stock) Labeled('${p.name} · ${max(0, p.stock!)} free', child: NumberField(controller: qty.putIfAbsent(p.id, TextEditingController.new), onChanged: _ok)),
          Labeled('Note (optional)', child: TextField(controller: note, textCapitalization: TextCapitalization.sentences)),
          if (t != null) Notice.hint('It leaves ${me?.name}${cash ? '’s cash' : '’s stock'} now and stays in transit until ${t.account ? 'the accountant or owner confirms it arrived' : '${t.who} accepts it'}. It can be cancelled until then.'),
          if (error != null) Notice.error(error!),
          TwoButtons(onCancel: () => ref.read(navProvider.notifier).state = const Dest(Page.home), onPost: busy || h == null ? null : () => _send(free, stock), label: busy ? 'Saving…' : 'Post handover'),
        ]),
      ),
      ...loadError(list.error),
      for (final x in (list.valueOrNull ?? const <Json>[]).take(20)) _row(x),
    ]);
  }

  Widget _row(Json x) {
    final (status, color, bg) = _status[x['status']] ?? _status['OPEN']!;
    final how = x['kind'] == 'STOCK' ? '' : x['toAccount'] != null ? ' by ${x['toAccount'] == 'bank' ? 'bank' : 'JazzCash'}${x['tid'] != null ? ' · ${x['tid']}' : ''}' : ' cash';
    final free = !settling.contains(x['id']);
    return EntryRow(
      center: true,
      left: [
        Text(x['ref'], style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: teal)),
        Text('${x['what']}$how', style: t14b),
        Text('${x['canAccept'] == true || x['mine'] != true ? 'From ${x['from']}' : 'To ${x['to']}'} · ${dateLabel(x['createdAt'])} ${time12(x['createdAt'])}', style: s12),
        if (x['reason'] != null) Text(x['reason'], style: s12),
        if (x['overdue'] == true) Text('Overdue · waiting ${(x['ageHours'] as num).floor()} h', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(CB.redInk))),
      ],
      right: [
        Container(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4), decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)), child: Text(status, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color))),
        if (free && x['canCancel'] == true) SmallButton('Cancel', color: red, onPressed: () => _cancel(x)),
        if (free && x['canAccept'] == true) Row(spacing: 6, children: [SmallButton('Reject', color: red, onPressed: () => _reject(x)), SmallButton('Accept', color: green, onPressed: () => _settle(x, 'accept', {}, 'accepted.'))]),
      ],
    );
  }
}
