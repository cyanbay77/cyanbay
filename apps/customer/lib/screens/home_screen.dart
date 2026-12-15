import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/banners.dart';
import '../widgets/common.dart';
import '../widgets/counter.dart';
import 'profile_screen.dart';

const _days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final home = ref.watch(homeProvider);
    return RefreshIndicator(
      onRefresh: () async => refreshAll(ref),
      child: home.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => ListView(padding: const EdgeInsets.all(24), children: [Text('$e')]),
        data: (h) {
          final c = Map<String, dynamic>.from(h['customer']);
          final water = (h['water'] as num).toInt(), dep = (h['deposit'] as num).toInt(), total = (h['totalToPay'] as num).toInt();
          final pending = c['status'] == 'PENDING';
          final banners = List<Map<String, dynamic>>.from((h['banners'] as List).map((x) => Map<String, dynamic>.from(x)));
          final offDay = List<Map<String, dynamic>>.from((h['offDay'] as List).map((x) => Map<String, dynamic>.from(x)));
          final alerts = List<Map<String, dynamic>>.from((h['alerts'] as List).map((x) => Map<String, dynamic>.from(x)));
          void goStatement(String kind) { ref.read(statementKindProvider.notifier).state = kind; ref.read(tabProvider.notifier).state = 1; }
          return ListView(padding: const EdgeInsets.all(14), children: [
            Text('Hello, ${c['name']}', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
            Text(c['number'], style: const TextStyle(color: Color(CB.muted))),
            const SizedBox(height: 12),
            if (h['blocked'] != null) Card(color: const Color(0xFFFDECEC), child: Padding(padding: const EdgeInsets.all(14), child: Text(h['blocked'], style: const TextStyle(color: Color(CB.red), fontWeight: FontWeight.w600)))),
            if (h['blocked'] != null) const SizedBox(height: 12),
            if (banners.isNotEmpty) ...[
              BannerCarousel(banners: banners, onButton: (b) {
                if (b == 'store') ref.read(tabProvider.notifier).state = 2;
                if (b == 'prices') ref.read(tabProvider.notifier).state = 4;
              }),
              const SizedBox(height: 8),
            ],
            if (!pending) ...[
              Card(child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(total > 0 ? 'Total to pay' : 'Nothing to pay', style: const TextStyle(color: Color(CB.muted))),
                Wrap(crossAxisAlignment: WrapCrossAlignment.end, spacing: 8, children: [
                  Text(pkr(total), style: TextStyle(fontSize: 34, fontWeight: FontWeight.w700, color: Color(total > 0 ? CB.red : CB.green))),
                  Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('(credit limit ${pkr(h['creditLimit'])})', style: const TextStyle(fontSize: 12, color: Color(CB.muted)))),
                ]),
                const Divider(),
                _Line('Water bill', water > 0 ? pkr(water) : water < 0 ? 'Advance ${pkr(water)}' : 'Settled', water > 0 ? CB.red : water < 0 ? CB.green : CB.muted, () => goStatement('cash')),
                const Divider(height: 1),
                _Line('Bottle deposit', dep > 0 ? pkr(dep) : dep < 0 ? 'Refundable ${pkr(dep)}' : 'Settled', dep > 0 ? CB.red : dep < 0 ? CB.green : CB.muted, () => goStatement('deposit')),
                if (water < 0 || dep < 0) Padding(padding: const EdgeInsets.only(top: 6), child: Text([if (water < 0) 'Your water advance of ${pkr(water)} pays for your next deliveries.', if (dep < 0) 'Cyan Bay owes you ${pkr(dep)} of deposit for bottles you returned.'].join(' '), style: const TextStyle(fontSize: 12, color: Color(CB.green)))),
              ]))),
              const SizedBox(height: 12),
              Card(color: const Color(0xFFE3F3F5), child: Padding(padding: const EdgeInsets.all(16), child: Row(children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text('Next delivery', style: TextStyle(fontSize: 12, color: Color(0xFF2F5560))),
                  Text(h['nextDelivery'] == null ? 'Not scheduled' : dayLabel(h['nextDelivery']), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                  Text('Delivery days: ${(h['deliveryDays'] as List).map((d) => _days[d as int]).join(' and ')}', style: const TextStyle(fontSize: 12, color: Color(0xFF2F5560))),
                ])),
                const Icon(Icons.local_shipping, size: 56, color: Color(CB.teal), semanticLabel: 'Water delivery truck'),
              ]))),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: SizedBox(height: 84, child: FilledButton(onPressed: () => showQr(context, c), child: const Text('My QR code')))),
                const SizedBox(width: 10),
                Expanded(child: SizedBox(height: 84, child: OutlinedButton(onPressed: c['status'] == 'ACTIVE' ? () => _orderOffDay(context, ref, h) : null, child: const Text('Order off-day delivery', textAlign: TextAlign.center)))),
              ]),
              const SizedBox(height: 12),
              if (offDay.isNotEmpty) Card(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                const Padding(padding: EdgeInsets.fromLTRB(14, 12, 14, 4), child: Text('Off-day deliveries', style: TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF2F5560)))),
                for (final b in offDay) _OffDayTile(b: b),
              ])),
              if (offDay.isNotEmpty) const SizedBox(height: 12),
            ],
            Card(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Padding(padding: const EdgeInsets.fromLTRB(14, 8, 6, 0), child: Row(children: [
                const Expanded(child: Text('Latest alerts', style: TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF2F5560)))),
                TextButton(onPressed: () => ref.read(tabProvider.notifier).state = 3, child: const Text('See all')),
              ])),
              if (alerts.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Text('No alerts yet.', style: TextStyle(color: Color(CB.muted)))),
              for (final a in alerts.take(3)) Padding(
                padding: const EdgeInsets.fromLTRB(14, 6, 14, 10),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SizedBox(width: 52, child: Text(shortDate(a['at']), style: const TextStyle(fontSize: 12, color: Color(CB.muted)))),
                  Expanded(child: Text.rich(boldAmounts(a['text'], const TextStyle(fontSize: 13, color: Color(CB.ink))))),
                ]),
              ),
            ])),
          ]);
        },
      ),
    );
  }

  Future<void> _orderOffDay(BuildContext context, WidgetRef ref, Map<String, dynamic> h) async {
    final acc = await ref.read(accountProvider.future);
    if (!context.mounted) return;
    final prices = Map<String, dynamic>.from(acc['prices']);
    final each = ((prices['R19'] ?? 0) as num) + ((prices['OFF'] ?? 0) as num);
    final days = List<int>.from(h['deliveryDays']);
    final today = DateTime.parse(todayPk());
    final options = [for (var i = 0; i < 14; i++) today.add(Duration(days: i))].where((d) => !days.contains(d.weekday % 7)).take(8).toList();
    var day = options.isEmpty ? null : options.first;
    var qty = 1;
    String? err;
    await showModalBottomSheet(context: context, isScrollControlled: true, showDragHandle: true, builder: (c) => StatefulBuilder(builder: (c, set) => Padding(
      padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.of(c).viewInsets.bottom + 16),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Text('Off-day delivery', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        const Text("For a day that isn't your usual delivery day.", style: TextStyle(color: Color(CB.muted))),
        const SizedBox(height: 8),
        Container(padding: const EdgeInsets.all(10), decoration: BoxDecoration(color: const Color(0xFFFFF4E5), borderRadius: BorderRadius.circular(10)), child: Text('Extra charge ${pkr(prices['OFF'] ?? 0)} per bottle on top of your 19L price of ${pkr(prices['R19'] ?? 0)}, so ${pkr(each)} per bottle. Usually delivered within about 4 hours. For the same day, book before 5:00 pm.', style: const TextStyle(fontSize: 12))),
        const SizedBox(height: 10),
        Wrap(spacing: 8, runSpacing: 8, children: [for (final d in options) ChoiceChip(label: Text(dayLabel(d.toIso8601String().substring(0, 10))), selected: d == day, onSelected: (_) => set(() => day = d))]),
        Counter(label: '19L bottles', value: qty, max: 50, onChanged: (v) => set(() => qty = v < 1 ? 1 : v)),
        Text('Total ${pkr(each * qty)}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
        if (err != null) Text(err!, style: const TextStyle(color: Color(CB.red))),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: FilledButton(onPressed: day == null ? null : () async {
            try {
              await Api.i.post('/me/offday', {'forDate': day!.toIso8601String().substring(0, 10), 'qty': qty});
              if (c.mounted) Navigator.pop(c);
              ref.invalidate(homeProvider);
              if (context.mounted) toast(context, 'Booked: $qty × 19L on ${dayLabel(day!.toIso8601String().substring(0, 10))} · ${pkr(each * qty)}');
            } on ApiError catch (e) { set(() => err = e.message); }
          }, child: const Text('Order delivery'))),
          const SizedBox(width: 8),
          OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 52)), onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        ]),
      ]),
    )));
  }
}

class _Line extends StatelessWidget {
  final String label, value;
  final int color;
  final VoidCallback onTap;
  const _Line(this.label, this.value, this.color, this.onTap);
  @override
  Widget build(BuildContext context) => InkWell(onTap: onTap, child: Padding(padding: const EdgeInsets.symmetric(vertical: 10), child: Row(children: [
        Expanded(child: Text(label, style: const TextStyle(fontSize: 15))),
        Text('$value ›', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Color(color))),
      ])));
}

class _OffDayTile extends ConsumerWidget {
  final Map<String, dynamic> b;
  const _OffDayTile({required this.b});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final delivered = b['status'] == 'DELIVERED';
    final isToday = b['forDate'] == todayPk();
    return Container(
      color: delivered ? const Color(0xFFF6FBF7) : null,
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
      child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${isToday ? 'Today · ' : ''}${dayLabel(b['forDate'])}', style: const TextStyle(fontWeight: FontWeight.w600)),
          Text('${b['qty']} × 19L · ${pkr(b['amount'])} · booked ${shortDate(b['createdAt'])}', style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
          const SizedBox(height: 4),
          Pill(delivered ? 'Delivered' : isToday ? 'Booked · coming today' : 'Booked', Color(delivered ? CB.green : CB.purple)),
        ])),
        if (b['canCancel'] == true)
          OutlinedButton(
            style: OutlinedButton.styleFrom(foregroundColor: const Color(CB.red), side: const BorderSide(color: Color(CB.red))),
            onPressed: () async {
              if (!await confirm(context, 'Cancel this off-day delivery?', '${b['qty']} × 19L on ${dayLabel(b['forDate'])} · ${pkr(b['amount'])}. The rider will not come for it. Nothing has been charged.', ok: 'Yes, cancel it', danger: true)) return;
              try { await Api.i.post('/me/offday/${b['id']}/cancel'); ref.invalidate(homeProvider); if (context.mounted) toast(context, 'Off-day delivery cancelled.'); }
              on ApiError catch (e) { if (context.mounted) toast(context, e.message); }
            },
            child: const Text('Cancel'),
          ),
      ]),
    );
  }
}
