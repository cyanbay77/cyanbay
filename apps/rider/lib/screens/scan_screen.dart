import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

/// Scans the customer's QR code (it holds the customer number, e.g. CB-000101).
class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key});
  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  bool done = false;
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan customer QR')),
      body: MobileScanner(onDetect: (capture) {
        if (done) return;
        for (final b in capture.barcodes) {
          final v = b.rawValue?.trim();
          if (v != null && RegExp(r'^CB-\d{6}$', caseSensitive: false).hasMatch(v)) {
            done = true;
            Navigator.pop(context, v.toUpperCase());
            return;
          }
        }
      }),
    );
  }
}
