import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/app_header.dart';
import '../widgets/banners.dart';
import '../widgets/common.dart';
import '../widgets/counter.dart';
import '../widgets/svg_icon.dart';
import 'profile_screen.dart';
import 'statement_screen.dart';

const _days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/// Home (Figma "Home - v1"): teal header (with the QR and off-day buttons), banners, wallet card, next delivery,
/// booked off-day deliveries and the latest statement lines.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final home = ref.watch(homeProvider);
    final name = home.valueOrNull == null ? '' : (home.value!['customer'] as Map)['name'] as String;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      // Figma uses the fonts' normal line height; Material's body text default (1.43) would make every card taller.
      child: DefaultTextStyle.merge(
        style: const TextStyle(height: 1.21),
        child: Column(children: [
          AppHeader(name: name, onQr: () => showQr(ref), onOffDay: () => orderOffDay(context, ref)),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async => refreshAll(ref),
              child: home.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (e, _) => ListView(padding: const EdgeInsets.all(24), children: [LoadError(e, busy: home.isLoading, onRetry: () => refreshAll(ref))]),
                data: (h) => _body(context, ref, h),
              ),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _body(BuildContext context, WidgetRef ref, Map<String, dynamic> h) {
    final c = Map<String, dynamic>.from(h['customer']);
    final water = (h['water'] as num).toInt(), dep = (h['deposit'] as num).toInt(), total = (h['totalToPay'] as num).toInt();
    final pending = c['status'] == 'PENDING';
    final banners = List<Map<String, dynamic>>.from((h['banners'] as List).map((x) => Map<String, dynamic>.from(x)));
    final offDay = List<Map<String, dynamic>>.from((h['offDay'] as List).map((x) => Map<String, dynamic>.from(x)));
    void goStatement(String kind) {
      ref.read(statementKindProvider.notifier).state = kind;
      ref.read(tabProvider.notifier).state = 1;
    }

    const gap = SizedBox(height: 25);
    return ListView(padding: const EdgeInsets.all(16), children: [
      if (h['blocked'] != null) ...[
        _Card(
            color: const Color(0xFFFDECEC),
            border: const Color(0xFFF5C2C0),
            child: Text(h['blocked'], style: const TextStyle(fontFamily: _inter, fontSize: 14, fontWeight: FontWeight.w600, color: Color(CB.red)))),
        gap,
      ],
      if (pending) ...[
        const _Card(
            color: Color(0xFFE3F3F5),
            border: Color(0xFFE3F3F5),
            child: Text('Your account is waiting for approval. Cyan Bay will set your delivery days and prices, and we will let you know.',
                style: TextStyle(fontFamily: _inter, fontSize: 14, height: 1.4, color: Color(0xFF2F5560)))),
        gap,
      ],
      if (banners.isNotEmpty) ...[
        BannerCarousel(
            banners: banners,
            onButton: (b) {
              if (b == 'store') ref.read(tabProvider.notifier).state = 2;
              if (b == 'prices') ref.read(tabProvider.notifier).state = 4;
            }),
        const SizedBox(height: 15), // dots row carries 10 of the 25 gap
      ],
      if (!pending) ...[
        _WalletCard(total: total, limit: h['creditLimit'] ?? 0, water: water, deposit: dep, onTopUp: () => reportPayment(context), onStatement: goStatement),
        gap,
        _NextDelivery(next: h['nextDelivery'], days: List<int>.from(h['deliveryDays'] ?? const [])),
        if (offDay.isNotEmpty) ...[
          gap,
          const _SectionTitle('Off-day deliveries'),
          const SizedBox(height: 8),
          _Card(
              padding: EdgeInsets.zero,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (var i = 0; i < offDay.length; i++) _OffDayTile(b: offDay[i], first: i == 0),
              ])),
        ],
        gap,
        _SectionTitle('Recent Statement', action: 'See all', onAction: () => goStatement('all')),
        const SizedBox(height: 8),
        const _RecentStatement(),
      ],
      const SizedBox(height: 8),
    ]);
  }
}

/// Books an off-day delivery (a day that isn't the customer's usual delivery day). Opened from the
/// Off-day order button on Home and the header button on every tab. Only active accounts can book.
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
  await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (c) => StatefulBuilder(
          builder: (c, set) => Padding(
                padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.of(c).viewInsets.bottom + 16),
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
                                      ref.invalidate(homeProvider);
                                      if (context.mounted) toast(context, 'Booked: $qty × 19L on ${dayLabel(day!.toIso8601String().substring(0, 10))} · ${pkr(each * qty)}');
                                    } on ApiError catch (e) {
                                      set(() => err = e.message);
                                    }
                                  },
                            child: const Text('Order delivery'))),
                    const SizedBox(width: 8),
                    OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 52)), onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
                  ]),
                ]),
              )));
}

const _inter = 'Inter';
const _border = Color(0xFFDCE7EA);
const _divider = Color(0xFFEEF3F4);
const _slate = Color(0xFF2F5560);

/// White card with a soft border and 16 radius.
class _Card extends StatelessWidget {
  final Widget child;
  final Color color, border;
  final EdgeInsetsGeometry padding;
  const _Card({required this.child, this.color = Colors.white, this.border = _border, this.padding = const EdgeInsets.all(16)});
  @override
  Widget build(BuildContext context) => Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(16), border: Border.all(color: border)),
        padding: padding,
        child: child,
      );
}

/// "Wallet balance" with Top up, then Water Bill and Deposit (tap to open that statement).
class _WalletCard extends StatelessWidget {
  final int total, water, deposit;
  final num limit;
  final VoidCallback onTopUp;
  final void Function(String kind) onStatement;
  const _WalletCard({required this.total, required this.limit, required this.water, required this.deposit, required this.onTopUp, required this.onStatement});

  @override
  Widget build(BuildContext context) => _Card(
        padding: const EdgeInsets.fromLTRB(18, 15, 18, 6),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Wallet balance', style: TextStyle(fontFamily: _inter, fontSize: 12, color: Color(CB.muted))),
              const SizedBox(height: 2),
              Text(amount(total), style: const TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 26, color: Color(CB.teal))),
              const SizedBox(height: 2),
              Text(total > 0 ? 'Top up to clear due · limit ${amount(limit)}' : 'Credit limit ${amount(limit)}', style: const TextStyle(fontFamily: _inter, fontSize: 11, color: Color(CB.muted))),
            ])),
            const SizedBox(width: 12),
            FilledButton(
              onPressed: onTopUp,
              style: FilledButton.styleFrom(
                minimumSize: const Size(0, 44),
                padding: const EdgeInsets.symmetric(horizontal: 14),
                backgroundColor: const Color(CB.teal),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              child: const Row(mainAxisSize: MainAxisSize.min, children: [
                SvgIcon('wallet', size: 20, color: Colors.white),
                SizedBox(width: 8),
                Text('Top up', style: TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 15)),
              ]),
            ),
          ]),
          const SizedBox(height: 10),
          Container(
            decoration: const BoxDecoration(border: Border(top: BorderSide(color: _divider))),
            child: Row(children: [
              Expanded(child: _Breakdown('Water Bill', water, () => onStatement('all'))),
              const SizedBox(width: 28),
              Expanded(child: _Breakdown('Deposit', deposit, () => onStatement('all'))),
            ]),
          ),
          if (water < 0 || deposit < 0)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                  [if (water < 0) 'Your water advance of ${pkr(water)} pays for your next deliveries.', if (deposit < 0) 'Cyan Bay owes you ${pkr(deposit)} of deposit for bottles you returned.']
                      .join(' '),
                  style: const TextStyle(fontFamily: _inter, fontSize: 12, color: Color(CB.green))),
            ),
        ]),
      );
}

class _Breakdown extends StatelessWidget {
  final String label;
  final int value;
  final VoidCallback onTap;
  const _Breakdown(this.label, this.value, this.onTap);
  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Row(children: [
            Expanded(child: Text(label, style: const TextStyle(fontFamily: _inter, fontSize: 14, color: Color(CB.ink)))),
            Text(amount(value), style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 14, color: Color(CB.teal))),
          ]),
        ),
      );
}

/// Light-teal card: truck, "Next delivery · in 3 days", the date and the usual days.
class _NextDelivery extends StatelessWidget {
  final String? next;
  final List<int> days;
  const _NextDelivery({required this.next, required this.days});

  String get _when {
    if (next == null) return 'Next delivery';
    final n = DateTime.parse(next!.substring(0, 10)).difference(DateTime.parse(todayPk())).inDays;
    return 'Next delivery · ${n <= 0 ? 'today' : n == 1 ? 'tomorrow' : 'in $n days'}';
  }

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: const Color(0xFFE3F3F5), borderRadius: BorderRadius.circular(16)),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(children: [
          Container(
            width: 44,
            height: 44,
            decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
            alignment: Alignment.center,
            child: const SvgIcon('truck_bottle', size: 22, color: Color(CB.teal), label: 'Water delivery truck'),
          ),
          const SizedBox(width: 12),
          Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_when, style: const TextStyle(fontFamily: _inter, fontSize: 12, color: _slate)),
            const SizedBox(height: 2),
            Text(next == null ? 'Not scheduled' : dayComma(next!), style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 16, color: Color(CB.ink))),
            if (days.isNotEmpty) ...[
              const SizedBox(height: 2),
              Text('Every ${days.map((d) => _days[d]).join(' and ')}', style: const TextStyle(fontFamily: _inter, fontSize: 12, color: _slate)),
            ],
          ])),
        ]),
      );
}

class _SectionTitle extends StatelessWidget {
  final String text;
  final String? action;
  final VoidCallback? onAction;
  const _SectionTitle(this.text, {this.action, this.onAction});
  @override
  Widget build(BuildContext context) => Row(children: [
        Expanded(child: Text(text, style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 16, color: Color(CB.ink)))),
        if (action != null)
          InkWell(
            onTap: onAction,
            borderRadius: BorderRadius.circular(6),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                Text(action!, style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 13, color: Color(CB.teal))),
                const SizedBox(width: 2),
                const SvgIcon('chevron_right', size: 16, color: Color(CB.teal)),
              ]),
            ),
          ),
      ]);
}

/// The 3 newest lines of the cash statement, as in Figma: icon, what, date, amount (red charge, green payment), balance.
class _RecentStatement extends ConsumerWidget {
  const _RecentStatement();
  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(statementProvider(null)).when(
        loading: () => const _Card(child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4)))),
        error: (e, _) => _Card(child: Text('$e', style: const TextStyle(fontFamily: _inter, fontSize: 13, color: Color(CB.muted)))),
        data: (s) {
          final rows = List<Map>.from(s['rows']).take(3).toList();
          return _Card(
            padding: EdgeInsets.zero,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (rows.isEmpty)
                const Padding(
                    padding: EdgeInsets.all(14), child: Text('Nothing yet. Your deliveries and payments will show here.', style: TextStyle(fontFamily: _inter, fontSize: 13, color: Color(CB.muted)))),
              for (var i = 0; i < rows.length; i++) _StatementLine(r: rows[i], first: i == 0),
            ]),
          );
        },
      );
}

class _StatementLine extends StatelessWidget {
  final Map r;
  final bool first;
  const _StatementLine({required this.r, required this.first});
  @override
  Widget build(BuildContext context) {
    final charge = (r['debit'] as num) > 0;
    final bal = r['balance'] as num;
    return Container(
      decoration: BoxDecoration(border: first ? null : const Border(top: BorderSide(color: _divider))),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      child: Row(children: [
        Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(color: Color(charge ? 0xFFE8F1FB : 0xFFE8F6EC), shape: BoxShape.circle),
          alignment: Alignment.center,
          child: SvgIcon(charge ? 'truck' : 'wallet', size: 18, color: Color(charge ? 0xFF1D5F99 : CB.green)),
        ),
        const SizedBox(width: 12),
        Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(statementTitle(r), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 13, color: Color(CB.ink))),
          const SizedBox(height: 2),
          Text(shortDate(r['postingDate']), style: const TextStyle(fontFamily: _inter, fontSize: 12, color: Color(CB.muted))),
        ])),
        const SizedBox(width: 12),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text(amount(charge ? r['debit'] : r['credit']), style: TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 13, color: Color(charge ? CB.red : CB.green))),
          const SizedBox(height: 2),
          Text(bal < 0 ? 'Advance ${amount(bal)}' : 'Bal ${amount(bal)}', style: const TextStyle(fontFamily: _inter, fontSize: 11, color: Color(CB.muted))),
        ]),
      ]),
    );
  }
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
      decoration: BoxDecoration(color: delivered ? const Color(0xFFF6FBF7) : null, border: first ? null : const Border(top: BorderSide(color: _divider))),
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
              style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 13, color: Color(CB.ink))),
          const SizedBox(height: 2),
          Text('${pkr(b['amount'])} · booked ${shortDate(b['createdAt'])}', style: const TextStyle(fontFamily: _inter, fontSize: 12, color: Color(CB.muted))),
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
            style: TextButton.styleFrom(foregroundColor: const Color(CB.red), textStyle: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 13)),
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
