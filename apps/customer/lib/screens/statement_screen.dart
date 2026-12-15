import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';

/// Cash (water bill), Bottles, Deposit, Points. Newest first.
class StatementScreen extends ConsumerStatefulWidget {
  const StatementScreen({super.key});
  @override
  ConsumerState<StatementScreen> createState() => _StatementScreenState();
}

class _StatementScreenState extends ConsumerState<StatementScreen> {
  String period = 'month';

  String? get from {
    final t = DateTime.parse(todayPk());
    if (period == 'month') return '${t.year}-${t.month.toString().padLeft(2, '0')}-01';
    if (period == 'last') return t.subtract(const Duration(days: 30)).toIso8601String().substring(0, 10);
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final kind = ref.watch(statementKindProvider);
    return RefreshIndicator(
      onRefresh: () async => refreshAll(ref),
      child: ListView(padding: const EdgeInsets.all(14), children: [
        SegmentedButton<String>(
          segments: const [ButtonSegment(value: 'cash', label: Text('Cash')), ButtonSegment(value: 'bottles', label: Text('Bottles')), ButtonSegment(value: 'deposit', label: Text('Deposit')), ButtonSegment(value: 'points', label: Text('Points'))],
          selected: {kind}, showSelectedIcon: false,
          onSelectionChanged: (s) => ref.read(statementKindProvider.notifier).state = s.first,
        ),
        const SizedBox(height: 10),
        if (kind != 'deposit') Wrap(spacing: 8, children: [
          for (final p in const [('month', 'This month'), ('last', 'Last 30 days'), ('all', 'Since account opened')]) ChoiceChip(label: Text(p.$2), selected: period == p.$1, onSelected: (_) => setState(() => period = p.$1)),
        ]),
        const SizedBox(height: 10),
        if (kind == 'cash') _Cash(from: from),
        if (kind == 'bottles') _Bottles(from: from),
        if (kind == 'deposit') const _Deposit(),
        if (kind == 'points') _Points(from: from),
      ]),
    );
  }
}

Widget _row(String title, String sub, String amount, int color, String right) => Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: const BoxDecoration(border: Border(top: BorderSide(color: Color(0xFFEEF3F4)))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)), Text(sub, style: const TextStyle(fontSize: 11, color: Color(CB.muted)))])),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [Text(amount, style: TextStyle(fontWeight: FontWeight.w700, color: Color(color))), Text(right, style: const TextStyle(fontSize: 11, color: Color(CB.muted)))]),
      ]),
    );

String _what(Map r) {
  final t = r['type'], note = (r['note'] ?? '') as String;
  switch (t) {
    case 'sale': return r['debit'] > 0 ? 'Delivery · $note' : 'Paid on delivery (cash)';
    case 'counterSale': return r['debit'] > 0 ? 'Branch refill · $note' : 'Paid at the branch (cash)';
    case 'payment': return 'Payment${note.isNotEmpty ? ' · $note' : ''}';
    case 'storeSale': return note;
    case 'balMove': return r['credit'] > 0 ? 'Moved from your deposit' : 'Moved to your deposit';
    case 'noqrAllocation': return 'Delivery';
    default: return note.isNotEmpty ? note : 'Adjustment';
  }
}

class _Cash extends ConsumerWidget {
  final String? from;
  const _Cash({this.from});
  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(statementProvider(from)).when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Text('$e'),
        data: (s) {
          final rows = List<Map>.from(s['rows']);
          return Card(clipBehavior: Clip.antiAlias, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Container(color: const Color(0xFFF6FAFB), padding: const EdgeInsets.all(14), child: Row(children: [const Expanded(child: Text('Closing balance', style: TextStyle(fontWeight: FontWeight.w700))), Text(_bal(s['closing']), style: const TextStyle(fontWeight: FontWeight.w700))])),
            for (final r in rows) _row(_what(r), '${dateLabel(r['postingDate'])} · ${r['ref']}', r['debit'] > 0 ? '+ ${pkr(r['debit'])}' : '− ${pkr(r['credit'])}', r['debit'] > 0 ? CB.red : CB.green, 'Balance ${_bal(r['balance'])}'),
            if (rows.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Text('Nothing in this period.', style: TextStyle(color: Color(CB.muted)))),
            Container(color: const Color(0xFFF6FAFB), padding: const EdgeInsets.all(12), child: Row(children: [const Expanded(child: Text('Opening balance', style: TextStyle(fontSize: 12, color: Color(CB.muted)))), Text(_bal(s['opening']), style: const TextStyle(fontSize: 12))])),
          ]));
        },
      );
  static String _bal(num b) => b > 0 ? 'You owe ${pkr(b)}' : b < 0 ? 'Advance ${pkr(b)}' : 'Settled';
}

class _Bottles extends ConsumerWidget {
  final String? from;
  const _Bottles({this.from});
  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(bottlesProvider).when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Text('$e'),
        data: (s) {
          final rows = List<Map>.from(s['rows']).where((r) => r['kind'] != 'deposit-money' && (r['bottlesChange'] ?? 0) != 0 && (from == null || (r['date'] as String).compareTo(from!) >= 0)).toList();
          const names = {'delivery': 'Delivery', 'empties': 'Empties taken back', 'rental': 'Bottles rented', 'return': 'Bottles returned at the branch', 'opening': 'Bottles when your account opened', 'adjust': 'Adjustment'};
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('19L bottles with you: ${s['bottles']}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const Text('Only visits that changed the count are listed: a swap of full for empty is not.', style: TextStyle(fontSize: 12, color: Color(CB.muted))),
            const SizedBox(height: 8),
            Card(clipBehavior: Clip.antiAlias, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (final r in rows) _row(names[r['kind']] ?? r['kind'], dateLabel(r['date']), '${r['bottlesChange'] > 0 ? '+' : '−'}${(r['bottlesChange'] as num).abs()}', r['bottlesChange'] > 0 ? CB.red : CB.green, 'With you ${r['bottles']}'),
              if (rows.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Text('No change in your bottles in this period.', style: TextStyle(color: Color(CB.muted)))),
            ])),
          ]);
        },
      );
}

class _Deposit extends ConsumerWidget {
  const _Deposit();
  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(bottlesProvider).when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Text('$e'),
        data: (s) {
          final needed = (s['needed'] as num).toInt(), paid = (s['paid'] as num).toInt(), due = (s['due'] as num).toInt();
          final rows = List<Map>.from(s['rows']).where((r) => (r['depositNeededChange'] ?? 0) != 0 || (r['depositPaidChange'] ?? 0) != 0).toList();
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(children: [
              _kv('19L bottles with you', '${s['bottles']}'),
              _kv('Deposit needed', pkr(needed)),
              _kv('You have paid', pkr(paid)),
              const SizedBox(height: 8),
              ClipRRect(borderRadius: BorderRadius.circular(99), child: LinearProgressIndicator(value: needed > 0 ? (paid / needed).clamp(0, 1).toDouble() : 1, minHeight: 10, color: const Color(CB.green), backgroundColor: const Color(0xFFF3D3D0))),
              const Divider(height: 24),
              Row(children: [Expanded(child: Text(due > 0 ? 'Still to pay' : due < 0 ? 'Cyan Bay owes you' : 'All settled', style: const TextStyle(fontWeight: FontWeight.w700))), Text(pkr(due), style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: Color(due > 0 ? CB.red : due < 0 ? CB.green : CB.muted)))]),
              Align(alignment: Alignment.centerLeft, child: Text(due > 0 ? 'Your payments clear the water bill first, then this deposit.' : due < 0 ? 'You returned bottles you had paid a deposit for.' : 'Your deposit matches the bottles with you.', style: const TextStyle(fontSize: 12, color: Color(CB.muted)))),
            ]))),
            const SizedBox(height: 10),
            Card(clipBehavior: Clip.antiAlias, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (final r in rows) _row(
                r['kind'] == 'deposit-money' ? (r['type'] == 'balMove' ? ((r['depositPaidChange'] as num) > 0 ? 'Moved from your water bill' : 'Moved to your water bill') : (r['depositPaidChange'] as num) > 0 ? 'Paid to deposit' : 'Deposit refunded') : ((r['bottlesChange'] as num) > 0 ? '${r['bottlesChange']} more bottle(s) with you' : '${(r['bottlesChange'] as num).abs()} bottle(s) returned'),
                dateLabel(r['date']),
                r['kind'] == 'deposit-money' ? '${(r['depositPaidChange'] as num) > 0 ? 'Paid' : 'Out'} ${pkr(r['depositPaidChange'])}' : 'Needed ${(r['depositNeededChange'] as num) > 0 ? '+' : '−'} ${pkr(r['depositNeededChange'])}',
                r['kind'] == 'deposit-money' ? CB.green : ((r['depositNeededChange'] as num) > 0 ? CB.red : CB.green), ''),
              if (rows.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Text('No deposit changes yet.', style: TextStyle(color: Color(CB.muted)))),
            ])),
          ]);
        },
      );
  static Widget _kv(String k, String v) => Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Row(children: [Expanded(child: Text(k)), Text(v, style: const TextStyle(fontWeight: FontWeight.w600))]));
}

class _Points extends ConsumerWidget {
  final String? from;
  const _Points({this.from});
  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(pointsProvider).when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Text('$e'),
        data: (p) {
          final lines = List<Map>.from(p['lines']).where((l) => from == null || (l['date'] as String).compareTo(from!) >= 0).toList();
          const names = {'earn': 'Earned', 'hold': 'Held for a store order', 'release': 'Back from a cancelled order', 'redeem': 'Used in the store', 'expire': 'Expired', 'adjust': 'Adjustment'};
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${p['available']} points available', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            if ((p['expiringSoon'] ?? 0) > 0) Text('${p['expiringSoon']} points expire on ${dateLabel(p['expiringOn'])}. Use them in the Store before then.', style: const TextStyle(color: Color(CB.amber))),
            const Text('Points last 12 months. They can be used only in the Store.', style: TextStyle(fontSize: 12, color: Color(CB.muted))),
            const SizedBox(height: 8),
            Card(clipBehavior: Clip.antiAlias, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (final l in lines) _row('${names[l['kind']] ?? l['kind']}${l['note'] != null ? ' · ${l['note']}' : ''}', dateLabel(l['date']), '${(l['pts'] as num) > 0 ? '+' : '−'}${(l['pts'] as num).abs()}', (l['pts'] as num) > 0 ? CB.green : CB.red, 'Balance ${l['balance']}'),
              if (lines.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Text('No points in this period.', style: TextStyle(color: Color(CB.muted)))),
            ])),
          ]);
        },
      );
}
