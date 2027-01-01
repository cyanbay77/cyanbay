import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data.dart';
import '../widgets/common.dart';

/// Reads the customer number (CB-000123) from the QR and gives back the customer.
class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key});
  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  String? problem;
  bool busy = false;

  Future<void> _seen(BarcodeCapture capture) async {
    if (busy) return;
    final codes = [for (final b in capture.barcodes) if (b.rawValue != null) b.rawValue!.trim().toUpperCase()];
    if (codes.isEmpty) return;
    final code = codes.where(RegExp(r'^CB-\d{6}$').hasMatch).firstOrNull;
    if (code == null) return setState(() => problem = 'This is not a Cyan Bay customer QR.');
    busy = true;
    try {
      final c = Customer.of(Json.from(await Api.i.get('/branch/customers/$code')));
      if (mounted) Navigator.pop(context, c);
    } catch (e) {
      if (!mounted) return;
      setState(() => problem = errText(e));
      await Future<void>.delayed(const Duration(seconds: 2));
      busy = false;
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: const Color(0xFF0B1E24),
        appBar: AppBar(title: const Text('Scan customer QR'), backgroundColor: const Color(0xFF0B1E24)),
        body: Stack(fit: StackFit.expand, children: [
          MobileScanner(
            onDetect: _seen,
            errorBuilder: (_, _, _) => const Center(child: Padding(padding: EdgeInsets.all(24), child: Text('The camera did not open. Allow it for this app in the phone’s settings, or go back and search for the customer instead.', textAlign: TextAlign.center, style: TextStyle(color: Color(CB.wait))))),
          ),
          // a guide only: a code anywhere in the picture is read
          IgnorePointer(child: Center(child: Container(width: 240, height: 240, decoration: BoxDecoration(border: Border.all(color: const Color(0xFF4FD1C5), width: 4), borderRadius: BorderRadius.circular(22))))),
          Align(
            alignment: Alignment.bottomCenter,
            child: Container(
              width: double.infinity,
              padding: EdgeInsets.fromLTRB(16, 14, 16, 18 + MediaQuery.paddingOf(context).bottom),
              decoration: const BoxDecoration(color: Colors.white, borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
              child: Gap(12, [
                if (problem != null) Notice.error(problem!) else const Text("Point the camera at the QR code on the customer's card or app.", textAlign: TextAlign.center, style: s13),
                FilledButton(style: FilledButton.styleFrom(backgroundColor: red), onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
              ]),
            ),
          ),
        ]),
      );
}
