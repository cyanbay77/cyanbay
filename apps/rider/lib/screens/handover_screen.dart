import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../format.dart';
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
    return Scaffold(
      appBar: AppBar(title: const Text('Hand over cash')),
      body: RefreshIndicator(
        onRefresh: load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          if (error != null) Text(error!, style: const TextStyle(color: Color(CB.red))),
          Text('Free to hand over: ${pkr(summary['cashFree'] ?? 0)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            key: ValueKey(receivers.length),
            initialValue: to,
            decoration: const InputDecoration(labelText: 'To'),
            items: [for (final r in receivers) DropdownMenuItem(value: r['id'] as String, child: Text('${r['name']} (${r['role'] == 'OWNER' ? 'Owner' : 'Admin'})'))],
            onChanged: (v) => setState(() => to = v),
          ),
          const SizedBox(height: 12),
          TextField(controller: amount, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Amount (PKR)')),
          const SizedBox(height: 12),
          TextField(controller: note, decoration: const InputDecoration(labelText: 'Note (optional)'), onSubmitted: (_) => send()),
          const SizedBox(height: 16),
          FilledButton(onPressed: busy ? null : send, child: const Text('Hand over')),
          const Divider(height: 32),
          const Text('My handovers', style: TextStyle(fontWeight: FontWeight.w700)),
          for (final h in mine)
            ListTile(
              title: Text('${h['ref']} · ${pkr(h['amount'])} to ${h['to']}'),
              subtitle: Text({'OPEN': 'Waiting · ${h['ageHours']} h', 'ACCEPTED': 'Accepted', 'REJECTED': 'Rejected: ${h['reason'] ?? ''}', 'CANCELLED': 'Cancelled'}[h['status']] ?? h['status']),
              trailing: h['canCancel'] == true ? TextButton(onPressed: () => cancel(h), child: const Text('Cancel')) : null,
            ),
        ]),
      ),
    );
  }
}
