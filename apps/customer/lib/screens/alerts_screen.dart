import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/app_header.dart';
import '../widgets/common.dart';
import 'profile_screen.dart';
import 'home_screen.dart';

/// Label, text colour and row tint for each kind of alert (Figma "Alerts" legend).
const _kinds = <String, (String, Color, Color)>{
  'delivery': ('Delivery', Color(0xFF1D5F99), Color(0xFFE8F1FB)),
  'offday': ('Off-day', Color(CB.purple), Color(0xFFF0EDFF)),
  'payment': ('Payment', Color(CB.green), Color(0xFFE8F6EC)),
  'rental': ('Rental', Color(CB.amber), Color(0xFFFFF4E5)),
  'alert': ('Alert', Color(CB.red), Color(0xFFFDECEC)),
  'adjust': ('Adjustment', Color(0xFF0E4F59), Color(0xFFE3F3F5)),
  'store': ('Shop', Color(CB.teal), Color(0xFFE3F3F5)),
  'points': ('Points', Color(CB.teal), Color(0xFFE3F3F5)),
};
const _other = ('Update', Color(CB.muted), Color(0xFFF6FAFB));

/// The Figma legend always shows these six; Shop and Points are added when such alerts are in the list.
const _legend = ['delivery', 'offday', 'payment', 'rental', 'alert', 'adjust'];

class AlertsScreen extends ConsumerWidget {
  const AlertsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final alerts = ref.watch(alertsProvider);
    final home = ref.watch(homeProvider).valueOrNull;
    final name = home == null ? '' : (home['customer'] as Map)['name'] as String;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: DefaultTextStyle.merge(
        style: const TextStyle(fontFamily: 'Inter', height: 1.21),
        child: Column(children: [
          AppHeader(name: name, onQr: () => showQr(ref), onOffDay: () => orderOffDay(context, ref)),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async {
                await Api.i.post('/me/alerts/read').catchError((_) => null);
                ref.invalidate(alertsProvider);
              },
              child: alerts.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (e, _) => ListView(padding: const EdgeInsets.all(16), children: [LoadError(e, busy: alerts.isLoading, onRetry: () => ref.invalidate(alertsProvider))]),
                data: (list) {
                  if (list.any((a) => a['read'] != true)) Api.i.post('/me/alerts/read').catchError((_) => null);
                  final legend = [..._legend, for (final k in const ['store', 'points']) if (list.any((a) => a['kind'] == k)) k];
                  return ListView(padding: const EdgeInsets.all(16), children: [
                    const Text('Notifications', style: TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 20, color: Color(CB.ink))),
                    const SizedBox(height: 14),
                    Text(list.isEmpty ? 'Deliveries, payments and other updates will show here.' : 'Your last ${list.length} updates, newest first.',
                        style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
                    const SizedBox(height: 14),
                    Wrap(spacing: 6, runSpacing: 6, children: [for (final k in legend) _LegendPill(_kinds[k]!)]),
                    if (list.isNotEmpty) ...[
                      const SizedBox(height: 14),
                      Container(
                        clipBehavior: Clip.antiAlias,
                        decoration: BoxDecoration(borderRadius: BorderRadius.circular(14)),
                        foregroundDecoration: BoxDecoration(borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFFDCE7EA))),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          for (var i = 0; i < list.length; i++) _AlertRow(a: list[i], first: i == 0),
                        ]),
                      ),
                    ],
                  ]);
                },
              ),
            ),
          ),
        ]),
      ),
    );
  }
}

class _LegendPill extends StatelessWidget {
  final (String, Color, Color) kind;
  const _LegendPill(this.kind);
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
        decoration: BoxDecoration(color: kind.$3, borderRadius: BorderRadius.circular(999)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: kind.$2, shape: BoxShape.circle)),
          const SizedBox(width: 5),
          Text(kind.$1, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: kind.$2)),
        ]),
      );
}

/// One alert: tinted by kind, date on the left (coloured like the kind), the text with amounts in bold.
/// Unread alerts (new since the last visit) have their text in semi-bold.
class _AlertRow extends StatelessWidget {
  final Map a;
  final bool first;
  const _AlertRow({required this.a, required this.first});
  static final _date = DateFormat('dd MMM');
  @override
  Widget build(BuildContext context) {
    final k = _kinds[a['kind']] ?? _other;
    final at = DateTime.parse(a['at']).toUtc().add(const Duration(hours: 5)); // Pakistan time, as in format.dart
    final unread = a['read'] != true;
    return Semantics(
      label: '${k.$1}, ${shortDate(a['at'])}${unread ? ', new' : ''}',
      child: Container(
        decoration: BoxDecoration(color: k.$3, border: first ? null : const Border(top: BorderSide(color: Color(0xFFE2E8EA)))),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 52, child: Text(_date.format(at), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, height: 1.35, color: k.$2))),
          const SizedBox(width: 10),
          Expanded(
            child: Text.rich(boldAmounts('${a['text']}', TextStyle(fontSize: 13, height: 1.35, fontWeight: unread ? FontWeight.w600 : FontWeight.w400, color: const Color(CB.ink)))),
          ),
        ]),
      ),
    );
  }
}
