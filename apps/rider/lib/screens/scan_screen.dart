import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../config.dart';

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
      backgroundColor: const Color(CB.ink),
      body: Stack(fit: StackFit.expand, children: [
        MobileScanner(onDetect: (capture) {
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
        // a guide only: a code anywhere in the picture is read
        IgnorePointer(
          child: Center(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 230, height: 230, decoration: BoxDecoration(border: Border.all(color: const Color(0xFF5FD0DE), width: 3), borderRadius: BorderRadius.circular(18))),
              const SizedBox(height: 16),
              Container(
                margin: const EdgeInsets.symmetric(horizontal: 24),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                decoration: BoxDecoration(color: const Color(0xCC0F2A33), borderRadius: BorderRadius.circular(999)),
                child: const Text("Point the camera at the customer's QR code", textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: Colors.white)),
              ),
            ]),
          ),
        ),
      ]),
    );
  }
}
