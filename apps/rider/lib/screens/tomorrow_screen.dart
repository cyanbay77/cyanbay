import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../widgets/common.dart';

/// Tomorrow's customers and off-day orders, to plan the load. Only to look at: deliveries are recorded on their own day.
/// Needs signal.
class TomorrowScreen extends StatefulWidget {
  const TomorrowScreen({super.key});
  @override
  State<TomorrowScreen> createState() => _TomorrowScreenState();
}

class _TomorrowScreenState extends State<TomorrowScreen> {
  late String day;
  List<Map<String, dynamic>>? stops;
  String? error;

  @override
  void initState() {
    super.initState();
    day = dayPk(1);
    load();
  }

  Future<void> load() async {
    final d = dayPk(1);
    try {
      final r = await Api.i.get('/rider/route', {'date': d});
      if (mounted) setState(() { day = d; stops = [for (final s in r['stops'] as List) Map<String, dynamic>.from(s)]; error = null; });
    } on ApiError catch (e) {
      if (mounted) setState(() => error = e.offline ? "No signal. Tomorrow's route needs the internet." : e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 12), small = TextStyle(fontSize: 12, color: Color(CB.muted)), onDark = TextStyle(fontSize: 12, color: Color(CB.headerMuted));
    final list = stops;
    num sum(num Function(Map<String, dynamic>) f) => (list ?? const []).fold<num>(0, (a, s) => a + f(s));
    final booked = sum((s) => (s['offDay']?['qty'] ?? 0) as num), held = sum((s) => (s['bottles'] ?? 0) as num);
    return Scaffold(
      appBar: AppBar(title: const Text("Tomorrow's route")),
      body: RefreshIndicator(
        onRefresh: load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: pagePadding(context), children: [
          if (error != null) ...[Notice.error(error!), gap],
          if (list == null && error == null) const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
          if (list != null) ...[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(color: const Color(CB.headerPanel), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(dayLabel(day), style: onDark),
                const SizedBox(height: 2),
                Text('${list.length} customer${list.length == 1 ? '' : 's'}', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600, color: Colors.white)),
                const SizedBox(height: 2),
                Text('$held × 19L bottles with them · $booked × 19L booked off-day', style: onDark),
              ]),
            ),
            if (list.isEmpty) ...[gap, const Panel(child: Text('No deliveries planned for tomorrow.', style: TextStyle(color: Color(CB.slate))))],
            for (final s in list)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Panel(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Text('${s['customer']['name']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                    if ('${s['customer']['address'] ?? ''}'.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Text('${s['customer']['address']}', style: small)),
                    const SizedBox(height: 3),
                    Text([s['customer']['number'], s['customer']['area'], '${s['bottles'] ?? 0} bottles'].where((x) => x != null).join(' · '), style: small),
                    const SizedBox(height: 3),
                    Text(waterText((s['waterBalance'] ?? 0) as num), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                    if (s['offDay'] != null)
                      Padding(padding: const EdgeInsets.only(top: 7), child: Align(alignment: Alignment.centerLeft, child: Pill('Off-day booking: ${s['offDay']['qty']} × 19L', const Color(CB.purple)))),
                  ]),
                ),
              ),
          ],
        ]),
      ),
    );
  }
}
