import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';

const _kinds = {
  'delivery': ('Delivery', Color(0xFF1D5F99)), 'offday': ('Off-day', Color(CB.purple)), 'payment': ('Payment', Color(CB.green)),
  'rental': ('Bottles', Color(CB.amber)), 'alert': ('Alert', Color(CB.red)), 'adjust': ('Adjustment', Color(0xFF0E4F59)), 'store': ('Store', Color(CB.teal)), 'points': ('Points', Color(CB.teal)),
};

class AlertsScreen extends ConsumerWidget {
  const AlertsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final alerts = ref.watch(alertsProvider);
    return RefreshIndicator(
      onRefresh: () async { await Api.i.post('/me/alerts/read').catchError((_) => null); ref.invalidate(alertsProvider); },
      child: alerts.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => ListView(children: [Text('$e')]),
        data: (list) {
          if (list.any((a) => a['read'] != true)) Api.i.post('/me/alerts/read').catchError((_) => null);
          return ListView(padding: const EdgeInsets.all(14), children: [
            const Text('Alerts', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            if (list.isEmpty) const Text('No alerts yet.', style: TextStyle(color: Color(CB.muted))),
            for (final a in list) Padding(padding: const EdgeInsets.only(bottom: 8), child: Card(color: a['read'] == true ? null : const Color(0xFFF6F3FF), child: Padding(padding: const EdgeInsets.all(12), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 86, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text((_kinds[a['kind']] ?? ('Alert', const Color(CB.muted))).$1, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: (_kinds[a['kind']] ?? ('', const Color(CB.muted))).$2)),
                Text('${shortDate(a['at'])} ${timeLabel(a['at'])}', style: const TextStyle(fontSize: 11, color: Color(CB.muted))),
              ])),
              Expanded(child: Text.rich(boldAmounts(a['text'], const TextStyle(fontSize: 14, color: Color(CB.ink))))),
            ])))),
          ]);
        },
      ),
    );
  }
}
