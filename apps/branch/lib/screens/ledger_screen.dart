import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../auth.dart';
import '../config.dart';
import '../data.dart';
import '../format.dart';
import '../widgets/common.dart';
import 'entries_screen.dart';

/// The rep's cash and the branch's stock, day by day.
class LedgerScreen extends ConsumerStatefulWidget {
  const LedgerScreen({super.key});
  @override
  ConsumerState<LedgerScreen> createState() => _LedgerScreenState();
}

class _LedgerScreenState extends ConsumerState<LedgerScreen> {
  bool cash = true;
  String to = todayPk(), prod = '';
  late String from = '${to.substring(0, 8)}01';

  Future<void> _date(bool isFrom) async {
    final today = DateTime.parse(todayPk()), first = DateTime(today.year, today.month, today.day - 90), now = DateTime.parse(isFrom ? from : to);
    final d = await showDatePicker(context: context, initialDate: now.isBefore(first) ? first : now, firstDate: first, lastDate: today);
    if (d != null && mounted) setState(() { if (isFrom) { from = isoDay(d); } else { to = isoDay(d); } });
  }

  Widget _dateField(String label, String value, bool isFrom) => Expanded(
        child: Labeled(label, child: OutlinedButton(
          style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft, foregroundColor: const Color(CB.ink), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 14)),
          onPressed: () => _date(isFrom),
          child: Row(children: [Expanded(child: Text(dateLabel(value))), const Icon(Icons.calendar_today_outlined, size: 16, color: teal)]),
        )),
      );

  @override
  Widget build(BuildContext context) {
    final bad = from.compareTo(to) > 0;
    final q = bad ? null : ref.watch(cash ? cashLedgerProvider((from, to)) : stockLedgerProvider((from, to)));
    final d = q?.valueOrNull;
    return Gap(12, [
      Choice<bool>(dark: true, options: const [(true, 'Cash ledger'), (false, 'Inventory ledger')], value: cash, onPick: (v) => setState(() => cash = v)),
      Row(spacing: 8, children: [_dateField('From', from, true), _dateField('To', to, false)]),
      const Text('Up to 90 days back. Grey entries are locked (day closed); white ones are still open.', style: s11),
      if (bad) const Notice.error('The start date is after the end date.'),
      ...loadError(q?.error),
      if (q != null && d == null && !q.hasError) const Text('Loading…', style: s13),
      if (d != null) ...(cash ? _cash(d) : _stock(d)),
    ]);
  }

  Widget _edge(String left, String right, {bool closing = false}) => Panel(
        radius: 12, color: Color(closing ? CB.tealBg : CB.soft), border: Color(closing ? CB.tealBg : CB.line), padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        child: Row(spacing: 8, children: [Expanded(child: Text(left, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700))), Text(right, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700))]),
      );

  List<Widget> _left(Entry e) => [Text(describe(e), style: t13b), if (e.other.isNotEmpty) Text(e.other, style: other), Text('${dateLabel(e.date)} ${time12(e.createdAt)} · ${e.ref}', style: s11)];

  List<Widget> _cash(Json d) => [
        Text('Your cash · ${dateLabel(d['from'])} to ${dateLabel(d['to'])}, oldest first.', style: s12),
        _edge('Opening balance · ${dateLabel(d['from'])}', 'PKR ${money(d['opening'])}'),
        for (final e in rowsOf(d['rows']).map(Entry.of))
          EntryRow(locked: e.locked, left: _left(e), right: [
            Text('${e.move >= 0 ? '+' : '−'} ${fmt(e.move.abs())}', style: t13b.copyWith(color: e.move >= 0 ? green : red)),
            Text('Balance ${money(e.balance)}', style: s11),
            Text(e.locked ? 'Locked' : 'Open', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: e.locked ? const Color(0xFF6B7C82) : green)),
            EditButton(e),
          ]),
        _edge('Closing balance · ${dateLabel(d['to'])}', 'PKR ${money(d['closing'])}', closing: true),
      ];

  List<Widget> _stock(Json d) {
    final products = rowsOf(d['products']);
    if (products.isEmpty) return const [Text('No stock is kept at this branch.', style: s13)];
    final p = products.firstWhere((x) => x['id'] == prod, orElse: () => products.first), id = p['id'] as String;
    final rows = rowsOf(d['rows']).where((r) => ((r['change'] as Map)[id] ?? 0) != 0).toList();
    return [
      Choice<String>(options: [for (final x in products) (x['id'] as String, (x['name'] as String).replaceFirst(RegExp(r' bottle$'), ''))], value: id, onPick: (v) => setState(() => prod = v)),
      Text('${p['name']} stock at ${Auth.i.me?.branch} · ${dateLabel(d['from'])} to ${dateLabel(d['to'])}, oldest first.', style: s12),
      _edge('Opening · ${dateLabel(d['from'])}', '${(d['opening'] as Map)[id] ?? 0} bottles'),
      for (final r in rows)
        () {
          final n = (r['change'] as Map)[id] as num, e = Entry(type: r['type'], ref: r['ref'], note: r['note'], other: r['other'] ?? '', date: r['date'], createdAt: r['createdAt']);
          return EntryRow(locked: r['locked'] == true, left: _left(e), right: [
            Text('${n > 0 ? '+' : '−'}${n.abs()}', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: n >= 0 ? green : red)),
            Text('Balance ${(r['balance'] as Map)[id] ?? 0}', style: s11),
          ]);
        }(),
      if (rows.isEmpty) const Text('No stock movements between these dates.', style: s13),
      _edge('Closing · ${dateLabel(d['to'])}', '${(d['closing'] as Map)[id] ?? 0} bottles', closing: true),
    ];
  }
}
