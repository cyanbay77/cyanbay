import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// Hand cash to the admin or the owner. It stays with you until they accept it. Needs signal.
class HandoverScreen extends StatefulWidget {
  const HandoverScreen({super.key});
  @override
  State<HandoverScreen> createState() => _HandoverScreenState();
}

class _HandoverScreenState extends State<HandoverScreen> {
  List receivers = [], mine = [];
  Map summary = {};
  String? to;
  final amount = TextEditingController(), note = TextEditingController();
  bool busy = false;
  String? error;

  @override
  void initState() { super.initState(); load(); }

  Future<void> load() async {
    try {
      final r = await Future.wait([Api.i.get('/handovers/receivers'), Api.i.get('/handovers'), Api.i.get('/rider/summary')]);
      setState(() { receivers = r[0]; mine = r[1]; summary = r[2]; to ??= receivers.isNotEmpty ? receivers.first['id'] : null; error = null; });
    } on ApiError catch (e) { setState(() => error = e.message); }
  }

  Future<void> send() async {
    final n = int.tryParse(amount.text.replaceAll(',', '').trim()) ?? 0;
    if (to == null || n <= 0) { toast(context, 'Pick who receives it and enter the amount.'); return; }
    final who = receivers.firstWhere((r) => r['id'] == to)['name'];
    if (!await confirm(context, 'Hand over ${pkr(n)} to $who?', 'It stays with you until $who accepts it.', ok: 'Hand over')) return;
    setState(() => busy = true);
    try {
      await Api.i.post('/handovers', {'toUserId': to, 'amount': n, if (note.text.trim().isNotEmpty) 'note': note.text.trim()});
      amount.clear(); note.clear();
      if (mounted) toast(context, 'Sent to $who. Waiting for acceptance.');
      await load();
    } on ApiError catch (e) { if (mounted) toast(context, e.message); }
    finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> cancel(Map h) async {
    if (!await confirm(context, 'Cancel this handover?', '${h['ref']} · ${pkr(h['amount'])}. The cash stays with you.', ok: 'Cancel handover', danger: true)) return;
    try { await Api.i.post('/handovers/${h['id']}/cancel'); await load(); } on ApiError catch (e) { if (mounted) toast(context, e.message); }
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 12);
    return Scaffold(
      appBar: AppBar(title: const Text('Hand over cash')),
      body: RefreshIndicator(
        onRefresh: load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: pagePadding(context), children: [
          if (error != null) ...[Notice.error(error!), gap],
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(color: const Color(CB.headerPanel), borderRadius: BorderRadius.circular(14)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Free to hand over', style: TextStyle(fontSize: 12, color: Color(CB.headerMuted))),
              const SizedBox(height: 2),
              Text(pkr(summary['cashFree'] ?? 0), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600, color: Colors.white)),
            ]),
          ),
          gap,
          Panel(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Labeled('To', child: DropdownButtonFormField<String>(
                key: ValueKey(receivers.length),
                initialValue: to,
                isExpanded: true,
                items: [for (final r in receivers) DropdownMenuItem(value: r['id'] as String, child: Text('${r['name']} (${r['role'] == 'OWNER' ? 'Owner' : 'Admin'})', overflow: TextOverflow.ellipsis))],
                onChanged: (v) => setState(() => to = v),
              )),
              gap,
              Labeled('Amount (PKR)', child: TextField(controller: amount, keyboardType: TextInputType.number, decoration: const InputDecoration(hintText: '0'))),
              gap,
              Labeled('Note (optional)', child: TextField(controller: note, onSubmitted: (_) => send())),
            ]),
          ),
          gap,
          FilledButton(onPressed: busy ? null : send, child: const Text('Hand over')),
          const SizedBox(height: 20),
          Text('My handovers', style: heading(19)),
          for (final h in mine)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Panel(
                child: Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${pkr(h['amount'])} to ${h['to']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 3),
                    Text('${h['ref']}', style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
                    const SizedBox(height: 6),
                    Pill({'OPEN': 'Waiting · ${h['ageHours']} h', 'ACCEPTED': 'Accepted', 'REJECTED': 'Rejected: ${h['reason'] ?? ''}', 'CANCELLED': 'Cancelled'}[h['status']] ?? h['status'], Color({'OPEN': CB.amber, 'ACCEPTED': CB.green, 'REJECTED': CB.red}[h['status']] ?? CB.muted)),
                  ])),
                  if (h['canCancel'] == true) TextButton(style: TextButton.styleFrom(foregroundColor: const Color(CB.red)), onPressed: () => cancel(h), child: const Text('Cancel')),
                ]),
              ),
            ),
        ]),
      ),
    );
  }
}
