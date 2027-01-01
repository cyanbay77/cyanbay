import 'package:flutter/material.dart' hide Page;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data.dart';
import '../format.dart';
import '../nav.dart';
import '../widgets/common.dart';

/// Counts cash, stock and the water meter, then locks the rep's day. Only the owner reopens it.
class CloseScreen extends ConsumerStatefulWidget {
  const CloseScreen({super.key});
  @override
  ConsumerState<CloseScreen> createState() => _CloseScreenState();
}

typedef _Count = ({String key, String label, int expected, int value});

class _CloseScreenState extends ConsumerState<CloseScreen> {
  // a box holds only what he typed himself; until then the expected number is shown and counted
  final typed = <String, TextEditingController>{};
  final why = TextEditingController();
  String? error;
  bool busy = false;

  @override
  void dispose() {
    for (final c in [why, ...typed.values]) { c.dispose(); }
    super.dispose();
  }

  TextEditingController _box(String key) => typed.putIfAbsent(key, TextEditingController.new);
  int _value(String key, int expected) => _box(key).text.isEmpty ? expected : toNum(_box(key).text);
  static int _n(Object? v) => (v as num?)?.round() ?? 0;

  Future<void> _close(Json d, List<_Count> rows, int? reading, bool over) async {
    if (busy) return;
    if (await ask(context, title: 'Close your day?', text: "Today's entries are locked. Only the owner can reopen the day.", ok: 'Close day and lock') == null || !mounted) return;
    setState(() { busy = true; error = null; });
    try {
      final r = await Api.i.post('/day-close', {
        'date': d['date'],
        'counts': {'cash': rows.first.value, 'stock': {for (final x in rows.skip(1)) x.key: x.value}, if (reading != null) 'meter': reading, if (reading != null && over) 'meterReason': why.text.trim()},
      });
      if (!mounted) return;
      final short = _n(r['shortage']);
      toast(context, 'Day closed for ${dateLabel(d['date'])}. Your entries are locked.${short != 0 ? ' Cash difference PKR ${signed(short)} posted.' : ''}');
      for (final c in [why, ...typed.values]) { c.clear(); }
    } catch (e) {
      if (mounted) setState(() => error = errText(e));
    }
    if (!mounted) return;
    refreshAll(ref);
    try { await ref.read(closeProvider.future); } catch (_) { /* shown on the screen */ }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final q = ref.watch(closeProvider), d = q.valueOrNull;
    if (d == null) return Gap(12, q.hasError ? loadError(q.error) : const [Text('Loading…', style: s13)]);
    final closed = d['closed'] == true, last = d['lastClosed'] as Map?;
    // once closed, the screen shows what was counted
    final done = closed ? (d['counts'] as Map? ?? {}) : null;
    _Count row(String key, String label, int expected, Object? counted) => (key: key, label: label, expected: expected, value: done != null ? (counted == null ? expected : _n(counted)) : _value(key, expected));
    final rows = <_Count>[
      row('cash', 'Cash in the drawer (PKR)', _n(done?['cashExpected'] ?? d['cash']['inHand']), done?['cash']),
      for (final s in rowsOf(d['stock'])) row(s['productId'], '${s['name']} in stock', _n(done?['stock']?[s['productId']]?['expected'] ?? s['expected']), done?['stock']?[s['productId']]?['counted']),
    ];

    final m = d['meter'] == null ? null : {...d['meter'] as Map, ...?done?['meter'] as Map?};
    final open = _n(m?['open']), sold = _n(m?['sold']), lowest = _n(m?['lowest']), allowed = _n(m?['allowed']);
    final meterExpected = m?['saved'] != null ? _n(m!['saved']) : open + sold;
    final reading = done != null ? _n(m?['reading'] ?? meterExpected) : _value('meter', meterExpected);
    final diff = m == null ? 0 : reading - open - sold, low = m != null && !closed && reading < lowest, over = m != null && diff.abs() > allowed, flag = over || low;
    final blocked = busy || low || (over && why.text.trim().length < 5);

    return Gap(12, [
      ...loadError(q.error),
      Panel(
        child: Gap(2, [
          const Text('Last day closed', style: s12),
          Text(last == null ? 'Never' : '${dayLabel(last['date'])} · ${time12(last['at'])}', style: const TextStyle(fontFamily: 'SpaceGrotesk', fontSize: 18, fontWeight: FontWeight.w700)),
          Text(closed ? 'Today: closed and locked' : d['reopenReason'] != null ? 'Today: reopened by owner · ${d['reopenReason']}' : 'Today: still open', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: closed ? green : const Color(0xFFB45309))),
        ]),
      ),
      Panel(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        child: Gap(0, [
          for (final c in rows)
            Container(
              padding: const EdgeInsets.symmetric(vertical: 10),
              decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Color(CB.divider)))),
              child: Gap(6, [
                Text(c.label, style: t14b),
                Row(spacing: 8, children: [
                  Expanded(child: Text('Expected ${money(c.expected)}', style: const TextStyle(fontSize: 13, color: Color(CB.slate)))),
                  Expanded(child: closed ? Text(fmt(c.value), textAlign: TextAlign.center, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)) : NumberField(controller: _box(c.key), label: c.label, hint: '${c.expected}', align: TextAlign.center, onChanged: (_) => setState(() => error = null))),
                  Expanded(child: Text(signed(c.value - c.expected), textAlign: TextAlign.end, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: c.value != c.expected ? red : green))),
                ]),
              ]),
            ),
          if (m != null)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: Gap(6, [
                const Text('Closing meter reading (litres)', style: t14b),
                if (closed) Text(fmt(reading), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)) else NumberField(controller: _box('meter'), label: 'Closing meter reading (litres)', hint: '$meterExpected', onChanged: (_) => setState(() => error = null)),
                Text('Opening ${fmt(open)} · pumped ${money(reading - open)} · sold as per entries ${fmt(sold)}', style: s12),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  decoration: BoxDecoration(color: flag ? const Color(CB.redBg) : const Color(0xFFE8F6EC), borderRadius: BorderRadius.circular(10)),
                  child: Row(spacing: 8, children: [
                    Expanded(child: Text.rich(TextSpan(style: const TextStyle(fontSize: 13), children: [const TextSpan(text: 'Difference '), TextSpan(text: '${signed(diff)} L', style: TextStyle(fontWeight: FontWeight.w700, color: flag ? red : green)), TextSpan(text: ' · accepted ±${fmt(allowed)} L (${m['pct']}%)')]))),
                    Text(flag ? 'Over limit' : 'Within limit', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: flag ? red : green)),
                  ]),
                ),
                if (low) Notice.error('The reading cannot be lower than the previous one (${fmt(lowest)} L).'),
                if (over && !low && !closed) Labeled('Reason for the difference (required to close)', child: TextField(controller: why, minLines: 2, maxLines: 4, onChanged: (_) => setState(() {}), decoration: const InputDecoration(hintText: 'e.g. pipe leak at the filling point'))),
                if (done?['meter']?['reason'] != null) Text('Reason: ${done!['meter']['reason']}', style: s12),
              ]),
            ),
        ]),
      ),
      if (error != null) Notice.error(error!),
      if (!closed) TwoButtons(onCancel: () => ref.read(navProvider.notifier).state = const Dest(Page.home), onPost: blocked ? null : () => _close(d, rows, m == null ? null : reading, over), label: busy ? 'Closing…' : 'Close day and lock'),
      const Text('Closing locks your entries for today. A cash count difference is posted as an adjustment for the owner to see.', style: s12),
    ]);
  }
}
