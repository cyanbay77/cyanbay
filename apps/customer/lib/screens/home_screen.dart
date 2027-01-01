import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/app_header.dart';
import '../widgets/banners.dart';
import '../widgets/common.dart';
import '../widgets/svg_icon.dart';
import '../widgets/wallet_panel.dart';
import 'offday_screen.dart';
import 'profile_screen.dart';
import 'statement_screen.dart';

const _days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/// Home: dark header like the branch app's (with the wallet), quick actions, next delivery
/// and banners.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  /// The latest statement lines are hidden for now; true shows them again.
  static const _showRecentStatement = false;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final home = ref.watch(homeProvider);
    final h = home.valueOrNull;
    final c = h?['customer'] as Map?;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      // Figma uses the fonts' normal line height; Material's body text default (1.43) would make every card taller.
      child: DefaultTextStyle.merge(
        style: const TextStyle(height: 1.21),
        child: Column(children: [
          AppHeader(
            name: c?['name'] ?? '',
            home: h,
            child: h == null || c!['status'] == 'PENDING'
                ? null
                : WalletPanel(limit: h['creditLimit'] ?? 0, water: (h['water'] as num).toInt(), deposit: (h['deposit'] as num).toInt(), onTap: () => _goStatement(ref, 'all')),
          ),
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

  void _goStatement(WidgetRef ref, String kind) {
    ref.read(statementKindProvider.notifier).state = kind;
    ref.read(tabProvider.notifier).state = 1;
  }

  Widget _body(BuildContext context, WidgetRef ref, Map<String, dynamic> h) {
    final c = Map<String, dynamic>.from(h['customer']);
    final pending = c['status'] == 'PENDING';
    final banners = List<Map<String, dynamic>>.from((h['banners'] as List).map((x) => Map<String, dynamic>.from(x)));
    final offDay = List<Map<String, dynamic>>.from((h['offDay'] as List).map((x) => Map<String, dynamic>.from(x)));
    void goStatement(String kind) => _goStatement(ref, kind);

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
      if (!pending) ...[
        _QuickActions(
          onTab: (i) => ref.read(tabProvider.notifier).state = i,
          onStatement: goStatement,
          onPayment: () => toast(context, 'Payment is coming soon.'),
          onOffDay: () => ref.read(offDayOpenProvider.notifier).state = true,
          onQr: () => showQr(ref),
        ),
        gap,
        _NextDeliveries(
          next: h['nextDelivery'],
          days: List<int>.from(h['deliveryDays'] ?? const []),
          offDay: nextOffDay(offDay), // the same list as Your bookings on the off-day page
          canOrder: c['status'] == 'ACTIVE',
          onOffDay: () => ref.read(offDayOpenProvider.notifier).state = true,
        ),
        if (offDay.isNotEmpty) ...[
          const SizedBox(height: 10), // as between the tiles
          _Booking(nextOffDay(offDay) ?? offDay.last, onTap: () => ref.read(offDayOpenProvider.notifier).state = true),
        ],
        if (_showRecentStatement) ...[
          gap,
          _SectionTitle('Recent Statement', action: 'See all', onAction: () => goStatement('all')),
          const SizedBox(height: 8),
          const RecentStatement(),
        ],
      ],
      if (banners.isNotEmpty) ...[
        if (!pending) gap, // the approval card above already ends with one
        BannerCarousel(
            banners: banners,
            onButton: (b) {
              if (b == 'store') ref.read(tabProvider.notifier).state = 2;
              if (b == 'prices') ref.read(tabProvider.notifier).state = 4;
            }),
      ],
      const SizedBox(height: 8),
    ]);
  }
}

const _inter = 'Inter';
const _border = Color(0xFFDCE7EA);
const _divider = Color(0xFFEEF3F4);
const _slate = Color(0xFF2F5560);

/// White card with a soft border and 16 radius.
class _Card extends StatelessWidget {
  final Widget child;
  final Color color, border;
  const _Card({required this.child, this.color = Colors.white, this.border = _border});
  @override
  Widget build(BuildContext context) => Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(16), border: Border.all(color: border)),
        padding: const EdgeInsets.all(16),
        child: child,
      );
}

/// Shortcuts to the other tabs, the Bottles and Points statements, the off-day deliveries page and the QR code: three in a row, styled like the
/// branch app's "New transaction" tiles.
class _QuickActions extends StatelessWidget {
  final void Function(int tab) onTab;
  final void Function(String kind) onStatement;
  final VoidCallback onPayment, onOffDay, onQr;
  const _QuickActions({required this.onTab, required this.onStatement, required this.onPayment, required this.onOffDay, required this.onQr});

  /// Statement, Notifications and Payment are hidden for now (the first two are in the bottom bar); true shows them again.
  static const _showStatementAlertsPayment = false;

  @override
  Widget build(BuildContext context) {
    final tiles = [
      if (_showStatementAlertsPayment) _ActionTile('statement', 'Statement', 'Bills and payments', const Color(0xFFDCEFFB), const Color(0xFF1D5F99), () => onStatement('all')),
      _ActionTile('shop', 'Store', 'Pay cash or points', const Color(0xFFE3F3F5), const Color(CB.teal), () => onTab(2)),
      if (_showStatementAlertsPayment) _ActionTile('alerts', 'Notifications', 'Your messages', const Color(0xFFFDECEC), const Color(CB.red), () => onTab(3)),
      _ActionTile('profile', 'Profile', 'Your account', const Color(0xFFE8F6EC), const Color(CB.green), () => onTab(4)),
      _ActionTile('bottle', 'Bottles', '19L with you', const Color(0xFFFFF1DC), const Color(CB.amber), () => onStatement('bottles')),
      _ActionTile('points', 'Loyalty points', 'Earned and used', const Color(0xFFEFEDFF), const Color(CB.purple), () => onStatement('points')),
      if (_showStatementAlertsPayment) _ActionTile('wallet', 'Payment', 'Coming soon', _divider, const Color(CB.muted), onPayment),
      _ActionTile('calendar_plus', 'Off-Day', 'Order an extra day', const Color(0xFFDCEFFB), const Color(0xFF1D5F99), onOffDay),
      _ActionTile('qr', 'QR Code', 'Show to the rider', const Color(0xFFE3F3F5), const Color(CB.teal), onQr),
    ];
    Widget row(List<Widget> three) => IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            for (var i = 0; i < three.length; i++) ...[if (i > 0) const SizedBox(width: 10), Expanded(child: three[i])],
          ]),
        );
    return Column(children: [
      for (var i = 0; i < tiles.length; i += 3) ...[if (i > 0) const SizedBox(height: 10), row(tiles.sublist(i, i + 3))],
    ]);
  }
}

class _ActionTile extends StatelessWidget {
  final String icon, label, hint;
  final Color background, color;
  final VoidCallback onTap;
  const _ActionTile(this.icon, this.label, this.hint, this.background, this.color, this.onTap);
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        child: Material(
          color: Colors.white,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: _border)),
          child: InkWell(
            onTap: onTap,
            child: Container(
              constraints: const BoxConstraints(minHeight: 104),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(12)),
                  alignment: Alignment.center,
                  child: SvgIcon(icon, size: 22, color: color),
                ),
                const SizedBox(height: 6),
                FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(label, maxLines: 1, softWrap: false, style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 13, color: Color(CB.ink)))),
                const SizedBox(height: 4),
                Text(hint, textAlign: TextAlign.center, style: const TextStyle(fontFamily: _inter, fontSize: 10, color: Color(CB.muted))),
              ]),
            ),
          ),
        ),
      );
}

/// The next regular delivery. Figma: "01 · Aligned dates".
class _NextDeliveries extends ConsumerWidget {
  /// The off-day line below it (the next booking, or the price and "Order now") is hidden for now, as [_Booking]
  /// shows the same one; true shows it again.
  static const _showOffDay = false;

  final String? next;
  final List<int> days;
  final Map<String, dynamic>? offDay;
  final bool canOrder;
  final VoidCallback onOffDay;
  const _NextDeliveries({required this.next, required this.days, required this.offDay, required this.canOrder, required this.onOffDay});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final b = offDay;
    final prices = _showOffDay && b == null ? (ref.watch(accountProvider).valueOrNull?['prices'] as Map?) : null;
    final water = prices?['R19'] as num?, extra = prices?['OFF'] as num?;
    return ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _DeliveryRow(
        icon: const SvgIcon('truck_bottle', size: 22, color: Color(CB.teal), label: 'Water delivery truck'),
        color: const Color(0xFFE3F3F5),
        title: 'Next Regular delivery',
        info: days.isEmpty ? null : 'Every ${days.map((d) => _days[d]).join(' and ')}',
        date: next == null ? 'Not scheduled' : dayComma(next!),
      ),
      if (_showOffDay && (b != null || canOrder)) ...[
        const SizedBox(height: 6),
        _DeliveryRow(
          icon: const SvgIcon('calendar_plus', size: 20, color: Color(CB.purple)),
          color: const Color(0xFFF0EDFF),
          title: b == null ? 'Off-Day delivery' : 'Next Off-Day delivery',
          info: b != null
              ? _bookingInfo(b)
              : water == null || extra == null
                  ? 'Order an extra day'
                  : '${pkr(water + extra)} per bottle',
          date: b == null ? 'Order now' : _bookingDay(b),
          dateColor: b == null ? const Color(CB.purple) : const Color(CB.ink),
          onTap: onOffDay,
        ),
      ],
    ]));
  }
}

String _bookingInfo(Map b) => '${b['qty']} × 19L · ${pkr(b['amount'])}';
String _bookingDay(Map b) => b['forDate'] == todayPk() ? 'Today' : dayComma(b['forDate']);

/// From "Your bookings" of the off-day page: only the one nearest to today, in a line like [_NextDeliveries]. That is the next one to come (purple)
/// or, with none left, the one delivered today (green). It opens the off-day page, which lists them all.
class _Booking extends StatelessWidget {
  final Map<String, dynamic> b;
  final VoidCallback onTap;
  const _Booking(this.b, {required this.onTap});

  @override
  Widget build(BuildContext context) {
    final delivered = b['status'] == 'DELIVERED';
    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: _DeliveryRow(
        icon: SvgIcon('calendar_plus', size: 20, color: Color(delivered ? CB.green : CB.purple)),
        color: Color(delivered ? 0xFFE8F6EC : 0xFFF0EDFF),
        title: delivered ? 'Delivered' : 'Next Off-Day Delivery',
        info: _bookingInfo(b),
        date: _bookingDay(b),
        onTap: onTap,
      ),
    );
  }
}

/// One line of [_NextDeliveries] and [_Booking]. The room for the arrow is kept on both lines, so the dates end at the same place.
class _DeliveryRow extends StatelessWidget {
  final Widget icon;
  final Color color, dateColor;
  final String title, date;
  final String? info;
  final VoidCallback? onTap;
  const _DeliveryRow({required this.icon, required this.color, required this.title, required this.info, required this.date, this.dateColor = const Color(CB.ink), this.onTap});

  @override
  Widget build(BuildContext context) {
    const small = TextStyle(fontFamily: _inter, fontSize: 12, height: 16 / 12, color: _slate);
    final when = Text(date, style: TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 15, height: 20 / 15, color: dateColor));
    return Material(
      color: color,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: LayoutBuilder(builder: (context, box) {
            // Large text on a small phone: no room for the date beside the title, so it goes below.
            final below = box.maxWidth < 76 + MediaQuery.textScalerOf(context).scale(222);
            return Row(children: [
            Container(width: 36, height: 36, decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle), alignment: Alignment.center, child: icon),
            const SizedBox(width: 8),
            Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: small),
              if (info != null) ...[const SizedBox(height: 2), Text(info!, style: small)],
              if (below) ...[const SizedBox(height: 2), when],
            ])),
            if (!below) ...[const SizedBox(width: 8), when],
            const SizedBox(width: 8),
            SizedBox(width: 16, child: onTap == null ? null : const SvgIcon('chevron_right', size: 16, color: Color(CB.purple))),
          ]);
          }),
        ),
      ),
    );
  }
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
