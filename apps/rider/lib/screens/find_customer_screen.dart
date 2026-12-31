import 'dart:async';
import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../widgets/common.dart';

/// Finds one of the rider's own customers (his areas) by name, mobile or number. Closes with the customer number, like
/// the QR scan. Needs signal.
class FindCustomerScreen extends StatefulWidget {
  const FindCustomerScreen({super.key});
  @override
  State<FindCustomerScreen> createState() => _FindCustomerScreenState();
}

class _FindCustomerScreenState extends State<FindCustomerScreen> {
  final text = TextEditingController();
  Timer? wait;
  int asked = 0; // only the answer to the latest search is shown
  bool busy = false;
  String? error;
  List<Map<String, dynamic>>? found; // null: nothing searched yet
  int total = 0;

  @override
  void dispose() {
    wait?.cancel();
    text.dispose();
    super.dispose();
  }

  void changed(String _) {
    wait?.cancel();
    asked++;
    if (text.text.trim().length < 2) {
      setState(() { found = null; error = null; busy = false; });
      return;
    }
    wait = Timer(const Duration(milliseconds: 400), search);
  }

  Future<void> search() async {
    wait?.cancel();
    final q = text.text.trim();
    if (q.length < 2) return;
    final mine = ++asked;
    setState(() { busy = true; error = null; });
    try {
      final r = await Api.i.get('/customers', {'q': q});
      if (!mounted || mine != asked) return;
      setState(() {
        busy = false;
        total = (r['total'] as num).toInt();
        // the others cannot be opened: they are not approved
        found = [for (final c in r['rows'] as List) if (c['status'] == 'ACTIVE' || c['status'] == 'DEACTIVATED') Map<String, dynamic>.from(c)];
      });
    } on ApiError catch (e) {
      if (!mounted || mine != asked) return;
      setState(() { busy = false; found = null; error = e.offline ? 'No signal. Searching needs the internet.' : e.message; });
    }
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 12), small = TextStyle(fontSize: 12, color: Color(CB.muted));
    final list = found;
    return Scaffold(
      appBar: AppBar(title: const Text('Find customer')),
      body: ListView(padding: pagePadding(context), children: [
        TextField(
          controller: text,
          autofocus: true,
          textInputAction: TextInputAction.search,
          decoration: const InputDecoration(hintText: 'Name, mobile or CB number', prefixIcon: Icon(Icons.search, color: Color(CB.muted))),
          onChanged: changed,
          onSubmitted: (_) => search(),
        ),
        if (busy) const Padding(padding: EdgeInsets.only(top: 12), child: LinearProgressIndicator()),
        if (error != null) ...[gap, Notice.error(error!)],
        if (list == null && error == null && !busy) ...[gap, const Text('Type at least 2 letters or digits. Customers in your areas are searched.', style: small)],
        if (list != null && list.isEmpty && !busy) ...[gap, const Panel(child: Text('No customer found in your areas.', style: TextStyle(color: Color(CB.slate))))],
        if (list != null)
          for (final c in list)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Panel(
                onTap: () => Navigator.pop(context, c['number'] as String),
                child: Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${c['name']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 3),
                    Text([c['number'], c['phone'], c['area']?['name']].where((x) => x != null && '$x'.isNotEmpty).join(' · '), style: small),
                    if ('${c['address'] ?? ''}'.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Text('${c['address']}', style: small)),
                    if (c['status'] == 'DEACTIVATED') const Padding(padding: EdgeInsets.only(top: 7), child: Pill('Deactivated', Color(CB.redInk))),
                  ])),
                  const SizedBox(width: 12),
                  const Icon(Icons.chevron_right, color: Color(CB.muted)),
                ]),
              ),
            ),
        if (list != null && total > 50) ...[gap, Text('Showing the first 50 of $total. Type more to narrow it down.', style: small)],
      ]),
    );
  }
}
