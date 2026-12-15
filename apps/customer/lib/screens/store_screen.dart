import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/common.dart';

/// Store: items (cash or points) and my orders. Nothing is charged until delivery; cancel within 5 days.
class StoreScreen extends ConsumerStatefulWidget {
  const StoreScreen({super.key});
  @override
  ConsumerState<StoreScreen> createState() => _StoreScreenState();
}

class _StoreScreenState extends ConsumerState<StoreScreen> {
  String tab = 'items';

  Future<void> order(Map it, String pay) async {
    final price = pay == 'points' ? '${it['points']} points' : pkr(it['cashPrice']);
    if (!await confirm(context, pay == 'points' ? 'Order with $price?' : 'Order for $price?', pay == 'points' ? 'The points are held now and used when the item is delivered.' : '$price is added to your water bill when it is delivered. You can cancel within 5 days.', ok: 'Confirm order')) return;
    try {
      final r = await Api.i.post('/me/store/orders', {'itemId': it['id'], 'pay': pay});
      ref.invalidate(myOrdersProvider); ref.invalidate(pointsProvider); ref.invalidate(homeProvider);
      setState(() => tab = 'orders');
      if (mounted) toast(context, '${it['name']} ordered (${r['ref']}). You can cancel until ${dateLabel(r['cancelBy'])}.');
    } on ApiError catch (e) { if (mounted) toast(context, e.message); }
  }

  @override
  Widget build(BuildContext context) {
    final pts = ref.watch(pointsProvider).valueOrNull?['available'] ?? 0;
    return RefreshIndicator(
      onRefresh: () async { ref.invalidate(storeItemsProvider); ref.invalidate(myOrdersProvider); ref.invalidate(pointsProvider); },
      child: ListView(padding: const EdgeInsets.all(14), children: [
        Row(children: [const Expanded(child: Text('Store', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700))), Pill('$pts points', const Color(CB.teal))]),
        const SizedBox(height: 10),
        SegmentedButton<String>(segments: const [ButtonSegment(value: 'items', label: Text('Items')), ButtonSegment(value: 'orders', label: Text('My orders'))], selected: {tab}, showSelectedIcon: false, onSelectionChanged: (s) => setState(() => tab = s.first)),
        const SizedBox(height: 10),
        if (tab == 'items') ...ref.watch(storeItemsProvider).when(
              loading: () => [const Center(child: CircularProgressIndicator())],
              error: (e, _) => [Text('$e')],
              data: (items) => items.isEmpty ? [const Text('No items in the store yet.')] : [
                for (final it in items) Padding(padding: const EdgeInsets.only(bottom: 10), child: Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (it['photoUrl'] != null) ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.network(it['photoUrl'], height: 140, width: double.infinity, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const SizedBox.shrink())),
                  Text(it['name'], style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  if ((it['description'] ?? '').toString().isNotEmpty) Text(it['description'], style: const TextStyle(color: Color(CB.muted))),
                  const SizedBox(height: 8),
                  Wrap(spacing: 8, children: [
                    if (it['pay'] != 'points') FilledButton(onPressed: () => order(it, 'cash'), child: Text('Buy · ${pkr(it['cashPrice'])}')),
                    if (it['pay'] != 'cash') OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 52)), onPressed: (it['points'] as num) > pts ? null : () => order(it, 'points'), child: Text('Use ${it['points']} points')),
                  ]),
                ])))),
              ],
            ),
        if (tab == 'orders') ...ref.watch(myOrdersProvider).when(
              loading: () => [const Center(child: CircularProgressIndicator())],
              error: (e, _) => [Text('$e')],
              data: (orders) => orders.isEmpty ? [const Text('No store orders yet.')] : [
                for (final o in orders) Padding(padding: const EdgeInsets.only(bottom: 10), child: Card(child: Padding(padding: const EdgeInsets.all(14), child: Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${o['item']} · ${o['ref']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text('${o['pay'] == 'points' ? '${o['points']} points' : pkr(o['cash'])} · ordered ${dateLabel(o['orderedOn'])}${o['state'] == 'pending' ? ' · cancel by ${dateLabel(o['cancelBy'])}' : ''}', style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
                    if (o['cancelReason'] != null) Text(o['cancelReason'], style: const TextStyle(fontSize: 12, color: Color(CB.red))),
                    const SizedBox(height: 4),
                    Pill(o['label'], Color(o['state'] == 'delivered' ? CB.green : o['state'] == 'cancelled' ? CB.red : CB.amber)),
                  ])),
                  if (o['canCancel'] == true) TextButton(onPressed: () async {
                    if (!await confirm(context, 'Cancel ${o['ref']}?', '${o['item']}${o['pay'] == 'points' ? '. Your points come back.' : '.'}', ok: 'Cancel order', danger: true)) return;
                    try { await Api.i.post('/me/store/orders/${o['id']}/cancel'); ref.invalidate(myOrdersProvider); ref.invalidate(pointsProvider); } on ApiError catch (e) { if (context.mounted) toast(context, e.message); }
                  }, child: const Text('Cancel', style: TextStyle(color: Color(CB.red)))),
                ])))),
              ],
            ),
      ]),
    );
  }
}
