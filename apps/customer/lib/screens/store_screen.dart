import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/app_header.dart';
import '../widgets/common.dart';
import '../widgets/svg_icon.dart';
import 'profile_screen.dart';
import 'home_screen.dart';

/// Shop: two tabs that are always shown. Shop lists the items (points or cash); My orders lists the orders waiting
/// for delivery, then the delivered and cancelled ones. Nothing is charged until delivery; an order can be cancelled within 5 days.
class StoreScreen extends ConsumerWidget {
  const StoreScreen({super.key});

  Future<void> _order(BuildContext context, WidgetRef ref, Map it, String pay) async {
    final price = pay == 'points' ? '${it['points']} points' : pkr(it['cashPrice']);
    if (!await confirm(context, pay == 'points' ? 'Order with $price?' : 'Order for $price?',
        pay == 'points' ? 'The points are held now and used when the item is delivered.' : '$price is added to your water bill when it is delivered. You can cancel within 5 days.',
        ok: 'Confirm order')) {
      return;
    }
    try {
      final r = await Api.i.post('/me/store/orders', {'itemId': it['id'], 'pay': pay});
      ref.invalidate(myOrdersProvider);
      ref.invalidate(pointsProvider);
      ref.invalidate(homeProvider);
      if (context.mounted) toast(context, '${it['name']} ordered (${r['ref']}). You can cancel until ${dateLabel(r['cancelBy'])}.');
    } on ApiError catch (e) {
      if (context.mounted) toast(context, e.message);
    }
  }

  Future<void> _cancel(BuildContext context, WidgetRef ref, Map o) async {
    if (!await confirm(context, 'Cancel ${o['ref']}?', '${o['item']}${o['pay'] == 'points' ? '. Your points come back.' : '.'}', ok: 'Cancel order', danger: true)) return;
    try {
      await Api.i.post('/me/store/orders/${o['id']}/cancel');
      ref.invalidate(myOrdersProvider);
      ref.invalidate(pointsProvider);
    } on ApiError catch (e) {
      if (context.mounted) toast(context, e.message);
    }
  }

  /// The My orders tab: orders not delivered yet on top, then the delivered and cancelled ones.
  List<Widget> _orders(BuildContext context, WidgetRef ref, AsyncValue<List<Map<String, dynamic>>> result) => result.when(
        loading: () => [const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))],
        error: (e, _) => [
          Padding(padding: const EdgeInsets.only(top: 14), child: Text('$e', style: const TextStyle(color: Color(CB.muted)))),
          Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => ref.invalidate(myOrdersProvider), child: const Text('Try again'))),
        ],
        data: (orders) {
          if (orders.isEmpty) {
            return [
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 40),
                child: Text('No orders yet. Items you order from the shop show here.', textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: Color(CB.muted))),
              ),
            ];
          }
          final open = orders.where((o) => o['status'] == 'OPEN').toList();
          final past = orders.where((o) => o['status'] != 'OPEN').toList();
          const heading = TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF2F5560));
          return [
            const SizedBox(height: 18),
            const Text('Waiting for delivery', style: heading),
            if (open.isEmpty)
              const Padding(padding: EdgeInsets.only(top: 8), child: Text('No orders waiting for delivery.', style: TextStyle(fontSize: 12, color: Color(CB.muted)))),
            for (final o in open) Padding(padding: const EdgeInsets.only(top: 8), child: _OpenOrder(o: o, onCancel: () => _cancel(context, ref, o))),
            if (past.isNotEmpty) ...[
              const SizedBox(height: 22),
              const Text('Past orders', style: heading),
              for (final o in past) Padding(padding: const EdgeInsets.only(top: 8), child: _PastOrder(o: o)),
            ],
          ];
        },
      );

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final pts = (ref.watch(pointsProvider).valueOrNull?['available'] ?? 0) as num;
    final home = ref.watch(homeProvider).valueOrNull;
    final name = home == null ? '' : (home['customer'] as Map)['name'] as String;
    final tab = ref.watch(shopTabProvider);
    final ordersAsync = ref.watch(myOrdersProvider);
    final openCount = (ordersAsync.valueOrNull ?? const []).where((o) => o['status'] == 'OPEN').length;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: DefaultTextStyle.merge(
        style: const TextStyle(fontFamily: 'Inter', height: 1.21),
        child: Column(children: [
          AppHeader(name: name, onQr: () => showQr(ref), onOffDay: () => orderOffDay(context, ref)),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(storeItemsProvider);
                ref.invalidate(myOrdersProvider);
                ref.invalidate(pointsProvider);
              },
              child: ListView(key: ValueKey(tab), physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.all(16), children: [
                Row(children: [
                  const Expanded(child: Text('Shop', style: TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 20, color: Color(CB.ink)))),
                  Text('$pts points', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(CB.teal))),
                ]),
                const SizedBox(height: 14),
                _ShopTabs(value: tab, openCount: openCount, onChanged: (v) => ref.read(shopTabProvider.notifier).state = v),
                if (tab == 'orders')
                  ..._orders(context, ref, ordersAsync)
                else ...[
                  ...ref.watch(storeItemsProvider).when(
                        loading: () => [const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))],
                        error: (e, _) => [Padding(padding: const EdgeInsets.only(top: 14), child: Text('$e', style: const TextStyle(color: Color(CB.muted))))],
                        data: (items) => items.isEmpty
                            ? [const Padding(padding: EdgeInsets.only(top: 14), child: Text('No items in the shop yet.', style: TextStyle(color: Color(CB.muted))))]
                            : [
                                for (final it in items)
                                  Padding(
                                    padding: const EdgeInsets.only(top: 14),
                                    child: _Product(it: it, points: pts, onOrder: (pay) => _order(context, ref, it, pay)),
                                  ),
                              ],
                      ),
                  const SizedBox(height: 14),
                  const Text('Orders wait as pending delivery. Points or cash are taken only when Cyan Bay marks the order delivered.',
                      style: TextStyle(fontSize: 12, height: 1.35, color: Color(CB.muted))),
                ],
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

String _price(Map o) => o['pay'] == 'points' ? '${o['points']} points' : pkr(o['cash']);

/// Shop · My orders, in the same style as the Statement tabs. My orders shows how many are waiting for delivery.
class _ShopTabs extends StatelessWidget {
  final String value;
  final int openCount;
  final ValueChanged<String> onChanged;
  const _ShopTabs({required this.value, required this.openCount, required this.onChanged});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: const Color(0xFFE6EEF0), borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          _tab('shop', 'Shop'),
          const SizedBox(width: 4),
          _tab('orders', openCount > 0 ? 'My orders ($openCount)' : 'My orders'),
        ]),
      );

  Widget _tab(String id, String label) {
    final on = id == value;
    return Expanded(
      child: Semantics(
        selected: on,
        button: true,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () => onChanged(id),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            height: 36,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: on ? Colors.white : Colors.transparent,
              borderRadius: BorderRadius.circular(9),
              boxShadow: on ? const [BoxShadow(color: Color(0x260F2A33), offset: Offset(0, 1), blurRadius: 1.5)] : null,
            ),
            child: Text(label, style: TextStyle(fontSize: 12, fontWeight: on ? FontWeight.w700 : FontWeight.w600, color: Color(on ? CB.teal : CB.muted))),
          ),
        ),
      ),
    );
  }
}

/// An order waiting for delivery: amber outline, the price and state on the right, Cancel while allowed.
class _OpenOrder extends StatelessWidget {
  final Map o;
  final VoidCallback onCancel;
  const _OpenOrder({required this.o, required this.onCancel});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFF3D3A6))),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text('${o['item']}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(CB.ink)))),
            const SizedBox(width: 12),
            Text('${_price(o)} · ${o['label']}', textAlign: TextAlign.right, style: const TextStyle(fontSize: 12, color: Color(0xFF6B3A06))),
          ]),
          if (o['canCancel'] == true) ...[
            const SizedBox(height: 6),
            Row(children: [
              Expanded(child: Text('${o['ref']} · cancel by ${dateLabel(o['cancelBy'])}', style: const TextStyle(fontSize: 11, color: Color(CB.muted)))),
              InkWell(
                onTap: onCancel,
                borderRadius: BorderRadius.circular(6),
                child: const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 2, vertical: 2),
                  child: Text('Cancel order', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(CB.red))),
                ),
              ),
            ]),
          ] else ...[
            const SizedBox(height: 4),
            Text('${o['ref']} · ordered ${dateLabel(o['orderedOn'])}', style: const TextStyle(fontSize: 11, color: Color(CB.muted))),
          ],
        ]),
      );
}

/// A delivered or cancelled order.
class _PastOrder extends StatelessWidget {
  final Map o;
  const _PastOrder({required this.o});
  @override
  Widget build(BuildContext context) {
    final delivered = o['state'] == 'delivered';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFDCE7EA))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text('${o['item']}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(CB.ink)))),
          const SizedBox(width: 12),
          Text('${_price(o)} · ${o['label']}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, color: Color(delivered ? CB.green : CB.muted))),
        ]),
        const SizedBox(height: 4),
        Text('${o['ref']} · ordered ${dateLabel(o['orderedOn'])}', style: const TextStyle(fontSize: 11, color: Color(CB.muted))),
        if (o['cancelReason'] != null) ...[
          const SizedBox(height: 4),
          Text('${o['cancelReason']}', style: const TextStyle(fontSize: 12, color: Color(CB.red))),
        ],
      ]),
    );
  }
}

/// Item card: photo (or a placeholder), name, price, and Use points / Pay cash.
class _Product extends StatelessWidget {
  final Map it;
  final num points;
  final void Function(String pay) onOrder;
  const _Product({required this.it, required this.points, required this.onOrder});

  @override
  Widget build(BuildContext context) {
    final cash = it['pay'] != 'points', usePoints = it['pay'] != 'cash';
    final enough = (it['points'] as num? ?? 0) <= points;
    final price = [if (cash) pkr(it['cashPrice']), if (usePoints) '${it['points']} points'].join(' or ');
    final description = (it['description'] ?? '').toString();
    final placeholder = Container(
      color: const Color(0xFFE3F3F5),
      alignment: Alignment.center,
      child: const SvgIcon('image', size: 30, color: Color(CB.teal)),
    );
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFDCE7EA))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: SizedBox(
            width: 84,
            height: 84,
            child: it['photoUrl'] == null ? placeholder : Image.network(it['photoUrl'], fit: BoxFit.cover, errorBuilder: (_, __, ___) => placeholder),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${it['name']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Color(CB.ink))),
            const SizedBox(height: 4),
            Text(price, style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
            if (description.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(description, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
            ],
            const SizedBox(height: 10),
            Row(children: [
              if (usePoints)
                Expanded(
                  child: FilledButton(
                    onPressed: enough ? () => onOrder('points') : null,
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(44),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      backgroundColor: const Color(CB.teal),
                      disabledBackgroundColor: const Color(0xFF9AB0B6),
                      disabledForegroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                    child: const Text('Use points'),
                  ),
                ),
              if (usePoints && cash) const SizedBox(width: 8),
              if (cash)
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => onOrder('cash'),
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(44),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      foregroundColor: const Color(CB.teal),
                      side: const BorderSide(color: Color(CB.teal)),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                    child: const Text('Pay cash'),
                  ),
                ),
            ]),
          ]),
        ),
      ]),
    );
  }
}
