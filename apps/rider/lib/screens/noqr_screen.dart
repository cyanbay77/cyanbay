import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data/outbox.dart';
import '../format.dart';
import '../widgets/common.dart';
import '../widgets/bottle_entry.dart';
import 'stop_screen.dart';

/// Sale without the customer's QR. Name and mobile are optional; the admin allocates it to the customer later.
class NoQrScreen extends StatefulWidget {
  const NoQrScreen({super.key});
  @override
  State<NoQrScreen> createState() => _NoQrScreenState();
}

class _NoQrScreenState extends State<NoQrScreen> {
  int r19 = 0, r13 = 0, empties = 0;
  final cash = TextEditingController(), name = TextEditingController(), phone = TextEditingController();
  bool busy = false;

  Future<void> save() async {
    final cashN = int.tryParse(cash.text.replaceAll(',', '').trim()) ?? 0;
    if (r19 + r13 == 0 && cashN == 0) { toast(context, 'Enter the bottles delivered or the cash received.'); return; }
    final parts = [if (r19 > 0) '$r19 × 19L', if (r13 > 0) '$r13 × 13L', if (empties > 0) '$empties empties back', if (cashN > 0) 'cash ${pkr(cashN)}'];
    if (!await confirm(context, 'Save no-QR sale?', '${parts.join(' · ')}\nThe admin will allocate it to the customer.', ok: 'Save')) return;
    setState(() => busy = true);
    final pin = await currentPin();
    try {
      await Outbox.i.submit('/deliveries', {
        'items': [if (r19 > 0) {'productId': 'R19', 'qty': r19}, if (r13 > 0) {'productId': 'R13', 'qty': r13}],
        'empties19': empties, 'cash': cashN,
        'noqr': {if (name.text.trim().isNotEmpty) 'name': name.text.trim(), if (phone.text.trim().isNotEmpty) 'phone': phone.text.trim()},
        if (pin != null) 'pin': pin,
      }, 'No QR · ${parts.join(' · ')}');
      if (mounted) { toast(context, 'Saved. The admin will allocate it.'); Navigator.pop(context); }
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 12), amber = Color(CB.amberInk);
    return Scaffold(
      appBar: AppBar(title: const Text('No QR sale')),
      body: ListView(padding: pagePadding(context), children: [
        Panel(
          color: const Color(CB.amberBg),
          border: const Color(CB.amberLine),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Text('No QR delivery', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: amber)),
            const SizedBox(height: 4),
            const Text('The admin allocates it to the right customer.', style: TextStyle(fontSize: 12, color: amber)),
            gap,
            Labeled('Customer name (optional)', color: amber, child: TextField(controller: name, textInputAction: TextInputAction.next, decoration: const InputDecoration(hintText: 'e.g. Mrs. Khan, House 14'))),
            gap,
            Labeled('Mobile (optional)', color: amber, child: TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(hintText: '03xx xxxxxxx'))),
          ]),
        ),
        gap,
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            BottleEntry(
              r19: r19, r13: r13, empties: empties,
              on19: (v) => setState(() => r19 = v),
              on13: (v) => setState(() => r13 = v),
              onEmpties: (v) => setState(() => empties = v),
            ),
            CashField(controller: cash, onSubmitted: save),
          ]),
        ),
        gap,
        FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(48, 54)), onPressed: busy ? null : save, child: Text(busy ? 'Saving…' : 'Save')),
      ]),
    );
  }
}
