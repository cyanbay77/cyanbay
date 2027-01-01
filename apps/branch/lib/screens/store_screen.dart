import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config.dart';
import '../data.dart';
import '../format.dart';
import '../widgets/common.dart';

/// Items customers can order in their app, and the orders waiting for delivery.
class StoreScreen extends ConsumerWidget {
  const StoreScreen({super.key});

  static String _price(Json p) => p['pay'] == 'points' ? '${p['points']} points only' : p['pay'] == 'cash' ? 'PKR ${fmt(p['cashPrice'])} only (cash)' : 'PKR ${fmt(p['cashPrice'])} or ${p['points']} points';

  static Widget _photo(String? src) {
    final none = Container(width: 56, height: 56, color: const Color(CB.tealBg), alignment: Alignment.center, child: const Icon(Icons.image_outlined, size: 24, color: teal));
    return ClipRRect(borderRadius: BorderRadius.circular(10), child: src == null ? none : Image.network(src, width: 56, height: 56, cacheWidth: 200, fit: BoxFit.cover, errorBuilder: (_, _, _) => none));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final q = ref.watch(storeProvider), d = q.valueOrNull, orders = rowsOf(d?['orders']);
    return Gap(12, [
      const Text('Store items customers can order in the app. Prices are set by the owner.', style: s13),
      ...loadError(q.error),
      if (d == null && !q.hasError) const Text('Loading…', style: s13),
      for (final p in rowsOf(d?['items']))
        Panel(radius: 12, padding: const EdgeInsets.all(10), child: Row(spacing: 12, children: [_photo(p['photoUrl']), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 3, children: [Text(p['name'], style: t14b), Text(_price(p), style: s13)]))])),
      if (d != null) Text('Orders waiting for delivery (${orders.length})', style: t13b),
      for (final o in orders)
        Panel(radius: 12, color: const Color(0xFFFFF8EE), border: const Color(CB.amberLine), child: Gap(2, [Text(o['customer'], style: t14b), Text('${o['ref']} · ${o['item']} · ${o['pay'] == 'points' ? '${o['points']} points' : 'PKR ${fmt(o['cash'])}'}', style: const TextStyle(fontSize: 12, color: Color(CB.amberInk)))])),
    ]);
  }
}
