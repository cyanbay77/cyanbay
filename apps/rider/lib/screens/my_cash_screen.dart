import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../data/outbox.dart';
import '../format.dart';
import '../widgets/common.dart';

/// The rider's own cash account: every amount taken and handed over, newest first, with the balance after it.
/// Only to look at. Needs signal.
class MyCashScreen extends StatefulWidget {
  const MyCashScreen({super.key});
  @override
  State<MyCashScreen> createState() => _MyCashScreenState();
}

class _MyCashScreenState extends State<MyCashScreen> {
  static const _periods = [(0, 'Today'), (6, 'Last 7 days'), (29, 'Last 30 days')];
  int back = 0; // days before today
  int asked = 0;
  Map<String, dynamic>? data;
  String? error;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    final mine = ++asked;
    try {
      final r = Map<String, dynamic>.from(await Api.i.get('/ledger/accounts/cash:${Session.userId}', {'from': dayPk(-back), 'to': dayPk()}));
      if (mounted && mine == asked) setState(() { data = r; error = null; });
    } on ApiError catch (e) {
      if (mounted && mine == asked) setState(() => error = e.offline ? 'No signal. Your cash list needs the internet.' : e.message);
    }
  }

  static String _title(Map r) => switch (r['type']) {
        'sale' => 'Delivery',
        'payment' => 'Payment',
        'noqrSale' => 'Sale without QR code',
        'handover' => 'Handed over',
        'adjust' => 'Adjustment',
        _ => '${r['note'] ?? ''}'.isNotEmpty ? '${r['note']}' : 'Other entry',
      };

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 12), small = TextStyle(fontSize: 12, color: Color(CB.muted)), onDark = TextStyle(fontSize: 12, color: Color(CB.headerMuted));
    final d = data;
    final rows = d == null ? const <Map>[] : List<Map>.from(d['rows']);
    final closing = (d?['closing'] ?? 0) as num, transit = (d?['transit'] ?? 0) as num;
    String signed(num v) => '${v < 0 ? '− ' : ''}${pkr(v)}';
    return Scaffold(
      appBar: AppBar(title: const Text('My cash')),
      body: RefreshIndicator(
        onRefresh: load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: pagePadding(context), children: [
          if (error != null) ...[Notice.error(error!), gap],
          ListenableBuilder(
            listenable: Outbox.i,
            builder: (_, __) => Outbox.i.items.isEmpty
                ? const SizedBox.shrink()
                : const Padding(padding: EdgeInsets.only(bottom: 12), child: Notice.warn('Some entries on this phone are not sent yet, so they are not in this list.')),
          ),
          if (d != null) ...[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(color: const Color(CB.headerPanel), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Cash with me', style: onDark),
                const SizedBox(height: 2),
                Text(signed(closing), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600, color: Colors.white)),
                if (transit > 0) Text('${pkr(transit)} handed over, waiting to be accepted', style: const TextStyle(fontSize: 12, color: Color(0xFFF3D3A6))),
              ]),
            ),
            gap,
          ],
          Wrap(spacing: 8, runSpacing: 4, children: [
            for (final p in _periods)
              ChoiceChip(
                label: Text(p.$2),
                selected: back == p.$1,
                showCheckmark: false,
                onSelected: (_) {
                  setState(() { back = p.$1; data = null; error = null; });
                  load();
                },
              ),
          ]),
          gap,
          if (d == null && error == null) const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
          if (d != null)
            Panel(
              padding: EdgeInsets.zero,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (rows.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Text('No cash taken or handed over in this period.', style: TextStyle(color: Color(CB.slate)))),
                for (final r in rows)
                  Container(
                    decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Color(CB.divider)))),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Expanded(flex: 5, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(_title(r), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                        if ('${r['counterparty'] ?? ''}'.isNotEmpty) Text('${r['counterparty']}', style: const TextStyle(fontSize: 12, color: Color(CB.slate))),
                        Text('${dayLabel('${r['postingDate']}')} · ${timePk(r['createdAt'])} · ${r['ref']}', style: small),
                      ])),
                      const SizedBox(width: 12),
                      Expanded(flex: 4, child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                        Text('${(r['debit'] as num) > 0 ? '+' : '−'} ${pkr((r['debit'] as num) > 0 ? r['debit'] : r['credit'])}',
                            textAlign: TextAlign.end, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Color((r['debit'] as num) > 0 ? CB.green : CB.red))),
                        Text('Balance ${signed(r['balance'] as num)}', textAlign: TextAlign.end, style: small),
                      ])),
                    ]),
                  ),
                Container(
                  color: const Color(CB.bg),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  child: InfoRow('At the start', signed((d['opening'] ?? 0) as num), bold: true),
                ),
              ]),
            ),
        ]),
      ),
    );
  }
}
