import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/back_circle.dart';
import '../widgets/common.dart';
import '../widgets/counter.dart';
import '../widgets/svg_icon.dart';

/// Off-day deliveries: a button to order one, and the customer's bookings for today and later (from /me/home).
/// Opened from the Off-Day tile on Home. Shown inside the shell, so the tab bar stays.
class OffDayScreen extends ConsumerWidget {
  final VoidCallback onBack;
  const OffDayScreen({super.key, required this.onBack});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final home = ref.watch(homeProvider);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: Material(
        color: const Color(CB.bg),
        child: DefaultTextStyle.merge(
          style: const TextStyle(fontFamily: 'Inter', height: 1.21),
          child: Column(children: [
            Container(
              color: const Color(CB.ink),
              padding: EdgeInsets.fromLTRB(14, MediaQuery.paddingOf(context).top + 12, 18, 12),
              child: Row(children: [
                BackCircle(onTap: onBack),
                const SizedBox(width: 12),
                const Expanded(
                    child: Text('Off-day deliveries',
                        maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 20, color: Colors.white))),
              ]),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: () async => refreshAll(ref),
                child: home.when(
                  loading: () => const Center(child: CircularProgressIndicator()),
                  error: (e, _) => ListView(padding: const EdgeInsets.all(24), children: [LoadError(e, busy: home.isLoading, onRetry: () => refreshAll(ref))]),
                  data: (h) {
                    final bookings = List<Map<String, dynamic>>.from((h['offDay'] as List).map((x) => Map<String, dynamic>.from(x)));
                    return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.all(16), children: [
                      const Text("Need water on a day that isn't your usual delivery day? Order it here.", style: TextStyle(fontSize: 13, height: 1.4, color: Color(CB.muted))),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: () => orderOffDay(context, ref),
                        style: FilledButton.styleFrom(backgroundColor: const Color(CB.teal), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                        child: const Row(mainAxisSize: MainAxisSize.min, children: [
                          SvgIcon('calendar_plus', size: 20, color: Colors.white),
                          SizedBox(width: 8),
                          Flexible(child: Text('Off-Day Delivery', style: TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 15))),
                        ]),
                      ),
                      const _Rate(),
                      const SizedBox(height: 24),
                      const Text('Your bookings', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 16, color: Color(CB.ink))),
                      const SizedBox(height: 8),
                      if (bookings.isEmpty)
                        const _Box(
                            padding: EdgeInsets.all(14),
                            child: Text('No off-day deliveries booked. The ones you order will show here.', style: TextStyle(fontSize: 13, height: 1.4, color: Color(CB.muted))))
                      else
                        OffDayList(bookings),
                    ]);
                  },
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

/// The customer's own price for an off-day bottle, as in the order form: the 19L price plus the extra charge.
/// Nothing is shown until both prices are known.
class _Rate extends ConsumerWidget {
  const _Rate();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prices = ref.watch(accountProvider).valueOrNull?['prices'] as Map?;
    final water = prices?['R19'] as num?, extra = prices?['OFF'] as num?;
    if (water == null || extra == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Column(children: [
        Text('Off-day delivery rate: ${pkr(water + extra)} per bottle', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: Color(CB.ink))),
        const SizedBox(height: 3),
        Text('19L bottle ${pkr(water)} + off-day charge ${pkr(extra)}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, height: 1.4, color: Color(CB.muted))),
      ]),
    );
  }
}

/// White card with a soft border and 16 radius.
class _Box extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  const _Box({required this.child, this.padding = EdgeInsets.zero});
  @override
  Widget build(BuildContext context) => Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFDCE7EA))),
        padding: padding,
        child: child,
      );
}

/// The next booking still to come out of "Your bookings" (`offDay` of /me/home), for Home: not one already delivered or of a past day.
Map<String, dynamic>? nextOffDay(List<Map<String, dynamic>> bookings) {
  final coming = [for (final b in bookings) if (b['status'] != 'DELIVERED' && (b['forDate'] as String).compareTo(todayPk()) >= 0) b]
    ..sort((a, b) => (a['forDate'] as String).compareTo(b['forDate'] as String));
  return coming.firstOrNull;
}

/// The bookings in one card.
class OffDayList extends StatelessWidget {
  final List<Map<String, dynamic>> bookings;
  const OffDayList(this.bookings, {super.key});
  @override
  Widget build(BuildContext context) => _Box(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (var i = 0; i < bookings.length; i++) _OffDayTile(b: bookings[i], first: i == 0),
      ]));
}

/// Books an off-day delivery (a day that isn't the customer's usual delivery day). Opened from the
/// button on the Off-day deliveries page, above the tab bar (see Shell). Only active accounts can book.
Future<void> orderOffDay(BuildContext context, WidgetRef ref) async {
  final Map<String, dynamic> h;
  try {
    h = await ref.read(homeProvider.future);
  } catch (_) {
    if (context.mounted) toast(context, "Couldn't load your account. Check your connection and try again.");
    return;
  }
  if (!context.mounted) return;
  final status = (h['customer'] as Map)['status'];
  if (status != 'ACTIVE') {
    toast(context, status == 'PENDING' ? 'You can order off-day deliveries once your account is approved.' : 'Off-day orders are not available on your account right now.');
    return;
  }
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
  // The tab bar works while the form is open: the page may be gone when the server answers.
  final app = Navigator.of(context, rootNavigator: true).context;
  final providers = ProviderScope.containerOf(context, listen: false);
  await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true, // not under the status bar
      showDragHandle: true,
      builder: (c) => StatefulBuilder(
          builder: (c, set) => SingleChildScrollView(
                // the page ends above the tab bar and the keyboard; the padding is for a phone's buttons if there is no bar
                padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.viewInsetsOf(c).bottom + MediaQuery.paddingOf(c).bottom + 16),
                child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  const Text('Off-day delivery', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                  const Text("For a day that isn't your usual delivery day.", style: TextStyle(color: Color(CB.muted))),
                  const SizedBox(height: 8),
                  Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFFFF4E5), borderRadius: BorderRadius.circular(10)),
                      child: Text(
                          'Extra charge ${pkr(prices['OFF'] ?? 0)} per bottle on top of your 19L price of ${pkr(prices['R19'] ?? 0)}, so ${pkr(each)} per bottle. Usually delivered within about 4 hours. For the same day, book before 5:00 pm.',
                          style: const TextStyle(fontSize: 12))),
                  const SizedBox(height: 10),
                  Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [for (final d in options) ChoiceChip(label: Text(dayLabel(d.toIso8601String().substring(0, 10))), selected: d == day, onSelected: (_) => set(() => day = d))]),
                  Counter(label: '19L bottles', value: qty, max: 50, onChanged: (v) => set(() => qty = v < 1 ? 1 : v)),
                  Text('Total ${pkr(each * qty)}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  if (err != null) Text(err!, style: const TextStyle(color: Color(CB.red))),
                  const SizedBox(height: 10),
                  Row(children: [
                    Expanded(
                        child: FilledButton(
                            onPressed: day == null
                                ? null
                                : () async {
                                    try {
                                      await Api.i.post('/me/offday', {'forDate': day!.toIso8601String().substring(0, 10), 'qty': qty});
                                      if (c.mounted) Navigator.pop(c);
                                      providers.invalidate(homeProvider);
                                      if (app.mounted) toast(app, 'Booked: $qty × 19L on ${dayLabel(day!.toIso8601String().substring(0, 10))} · ${pkr(each * qty)}');
                                    } on ApiError catch (e) {
                                      if (c.mounted) {
                                        set(() => err = e.message);
                                      } else if (app.mounted) {
                                        toast(app, 'Off-day delivery not booked: ${e.message}');
                                      }
                                    }
                                  },
                            child: const Text('Order delivery'))),
                    const SizedBox(width: 8),
                    OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 52)), onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
                  ]),
                ]),
              )));
}

/// A booked off-day delivery, with Cancel while it is still allowed.
class _OffDayTile extends ConsumerWidget {
  final Map<String, dynamic> b;
  final bool first;
  const _OffDayTile({required this.b, required this.first});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final delivered = b['status'] == 'DELIVERED';
    final isToday = b['forDate'] == todayPk();
    return Container(
      decoration: BoxDecoration(color: delivered ? const Color(0xFFF6FBF7) : null, border: first ? null : const Border(top: BorderSide(color: Color(0xFFEEF3F4)))),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      child: Row(children: [
        Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(color: Color(delivered ? 0xFFE8F6EC : 0xFFE3F3F5), shape: BoxShape.circle),
          alignment: Alignment.center,
          child: SvgIcon('calendar_plus', size: 18, color: Color(delivered ? CB.green : CB.teal)),
        ),
        const SizedBox(width: 12),
        Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${isToday ? 'Today · ' : ''}${dayComma(b['forDate'])} · ${b['qty']} × 19L',
              style: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 13, color: Color(CB.ink))),
          const SizedBox(height: 2),
          Text('${pkr(b['amount'])} · booked ${shortDate(b['createdAt'])}', style: const TextStyle(fontFamily: 'Inter', fontSize: 12, color: Color(CB.muted))),
          const SizedBox(height: 4),
          Pill(
              delivered
                  ? 'Delivered'
                  : isToday
                      ? 'Booked · coming today'
                      : 'Booked',
              Color(delivered ? CB.green : CB.purple)),
        ])),
        if (b['canCancel'] == true)
          TextButton(
            style: TextButton.styleFrom(foregroundColor: const Color(CB.red), textStyle: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 13)),
            onPressed: () async {
              final sure = await confirm(context, 'Cancel this off-day delivery?',
                  '${b['qty']} × 19L on ${dayLabel(b['forDate'])} · ${pkr(b['amount'])}. The rider will not come for it. Nothing has been charged.',
                  ok: 'Yes, cancel it', danger: true);
              if (!sure || !context.mounted) return;
              try {
                await Api.i.post('/me/offday/${b['id']}/cancel');
                ref.invalidate(homeProvider);
                if (context.mounted) toast(context, 'Off-day delivery cancelled.');
              } on ApiError catch (e) {
                if (context.mounted) toast(context, e.message);
              }
            },
            child: const Text('Cancel'),
          ),
      ]),
    );
  }
}
