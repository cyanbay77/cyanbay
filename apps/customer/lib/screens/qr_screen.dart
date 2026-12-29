import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../config.dart';
import '../providers.dart';
import '../widgets/back_circle.dart';

/// "My QR code" (Figma "My QR code" on the App UI Integration page): a customer pass on the teal background.
/// The QR holds the customer number, for the rider or branch to scan. Shown inside the shell, so the tab bar stays.
class QrScreen extends ConsumerWidget {
  final VoidCallback onBack;
  const QrScreen({super.key, required this.onBack});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Name, number and phone come from the account; the status from Home (it is already loaded when this opens).
    final accAsync = ref.watch(accountProvider), homeAsync = ref.watch(homeProvider);
    final acc = accAsync.valueOrNull;
    final home = homeAsync.valueOrNull;
    final failed = accAsync.hasError && !homeAsync.hasValue;
    final customer = home == null ? null : Map<String, dynamic>.from(home['customer'] as Map);
    final name = (acc?['name'] ?? customer?['name'] ?? '') as String;
    final number = (acc?['number'] ?? customer?['number'] ?? '') as String;
    final phone = (acc?['phone'] ?? '') as String;
    final status = (customer?['status'] ?? acc?['status']) as String?;
    final top = MediaQuery.paddingOf(context).top;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(CB.splashTop), Color(CB.splashBottom)]),
        ),
        child: DefaultTextStyle.merge(
          style: const TextStyle(height: 1.21, fontFamily: 'Inter'),
          child: LayoutBuilder(builder: (context, box) {
            final w = box.maxWidth;
            return Stack(children: [
              Positioned(left: w - 110, top: -60, child: _Circle(170, Colors.white.withValues(alpha: 0.08))),
              Positioned(left: -60, top: 560, child: _Circle(160, Colors.white.withValues(alpha: 0.07))),
              Positioned(left: w - 70, top: 470, child: _Circle(50, Colors.white.withValues(alpha: 0.12))),
              SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(24, top + 5, 24, 24),
                child: Column(children: [
                  SizedBox(
                    height: 40,
                    width: double.infinity,
                    // not clipped: the back button starts 4 left of the row, in line with the one on sign-in
                    child: Stack(alignment: Alignment.center, clipBehavior: Clip.none, children: [
                      Positioned(left: -4, child: BackCircle(onTap: onBack)),
                      const Text('My QR code', style: TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 20, color: Colors.white)),
                    ]),
                  ),
                  const SizedBox(height: 20),
                  Center(child: _Pass(name: name, number: number, phone: phone, status: status, failed: failed)),
                ]),
              ),
            ]);
          }),
        ),
      ),
    );
  }
}

/// The white ticket: header, QR with the logo in the middle, a torn-off line, then the customer's details.
class _Pass extends StatelessWidget {
  final String name, number, phone;
  final String? status;
  final bool failed; // the account and home both failed to load, so there is no number to show
  const _Pass({required this.name, required this.number, required this.phone, required this.status, this.failed = false});

  static const _notchY = 402.0; // where the dashed line and the side notches sit, from the top of the pass

  @override
  Widget build(BuildContext context) {
    final (statusText, statusColor) = switch (status) {
      'ACTIVE' => ('Active', const Color(0xFF21996B)),
      'PENDING' => ('Waiting for approval', const Color(CB.amber)),
      null => ('—', const Color(CB.muted)),
      final s => (s[0] + s.substring(1).toLowerCase(), const Color(CB.red)),
    };
    return Container(
      width: 342,
      decoration: const ShapeDecoration(
        color: Colors.white,
        shape: _PassBorder(radius: 24, notchRadius: 14, notchY: _notchY),
        shadows: [BoxShadow(color: Color(0x33053338), offset: Offset(0, 16), blurRadius: 40)],
      ),
      padding: const EdgeInsets.fromLTRB(24, 24, 24, 50),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Image.asset('assets/images/logo.png', width: 44, height: 44, semanticLabel: 'Cyan Bay'),
          const SizedBox(width: 12),
          const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Cyan Bay Water', style: TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 16, color: Color(CB.ink))),
            SizedBox(height: 2),
            Text('CUSTOMER PASS', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 11, letterSpacing: 1.32, color: Color(CB.teal))),
          ]),
        ]),
        const SizedBox(height: 24),
        Center(
          child: SizedBox(
            width: 232,
            height: 232,
            child: Stack(alignment: Alignment.center, children: [
              if (number.isEmpty && failed)
                const Text("Couldn't load your QR code.\nCheck your connection and open it again.",
                    textAlign: TextAlign.center, style: TextStyle(fontSize: 13, height: 1.4, color: Color(CB.muted)))
              else if (number.isEmpty)
                const SizedBox(width: 32, height: 32, child: CircularProgressIndicator(strokeWidth: 3, color: Color(CB.teal)))
              else
                QrImageView(
                  data: number,
                  size: 232,
                  padding: EdgeInsets.zero,
                  // Same density as the Figma pass (version 4, 33 × 33). It holds up to 34 characters at this
                  // error level, far more than a customer number; anything longer picks its own size.
                  version: number.length <= 34 ? 4 : QrVersions.auto,
                  // High error correction so the logo in the middle doesn't stop it scanning.
                  errorCorrectionLevel: QrErrorCorrectLevel.H,
                  eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: Color(CB.ink)),
                  dataModuleStyle: const QrDataModuleStyle(dataModuleShape: QrDataModuleShape.square, color: Color(CB.ink)),
                  semanticsLabel: 'QR code for customer $number',
                ),
              if (number.isNotEmpty)
                Container(
                  width: 60,
                  height: 60,
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16.8)),
                  alignment: Alignment.center,
                  child: Image.asset('assets/images/logo.png', width: 52, height: 52, excludeFromSemantics: true),
                ),
            ]),
          ),
        ),
        const SizedBox(height: 16),
        const Text('Show this to the rider or at the branch', textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: Color(CB.muted))),
        // 340 → 402: the dashed line lines up with the notches.
        const SizedBox(height: 45),
        const SizedBox(height: 2, child: CustomPaint(painter: _DashPainter())),
        const SizedBox(height: 24),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: _Detail('NAME', name)),
          const SizedBox(width: 12),
          _Detail('CUSTOMER ID', number, end: true),
        ]),
        const SizedBox(height: 16),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: _Detail('MOBILE', _phone(phone))),
          const SizedBox(width: 12),
          _Detail('STATUS', statusText, end: true, color: statusColor),
        ]),
      ]),
    );
  }

  /// 03001234567 → 0300 1234567
  static String _phone(String p) => p.length == 11 && !p.contains(' ') ? '${p.substring(0, 4)} ${p.substring(4)}' : p;
}

class _Detail extends StatelessWidget {
  final String label, value;
  final bool end;
  final Color color;
  const _Detail(this.label, this.value, {this.end = false, this.color = const Color(CB.ink)});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: end ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
        Text(label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 11, letterSpacing: 0.88, color: Color(CB.muted))),
        const SizedBox(height: 2),
        Text(value.isEmpty ? '—' : value, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: end ? TextAlign.end : TextAlign.start,
            style: TextStyle(fontWeight: FontWeight.w600, fontSize: 15, color: color)),
      ]);
}

/// Rounded card with a half-circle bitten out of each side at [notchY], like a ticket.
class _PassBorder extends ShapeBorder {
  final double radius, notchRadius, notchY;
  const _PassBorder({required this.radius, required this.notchRadius, required this.notchY});

  @override
  EdgeInsetsGeometry get dimensions => EdgeInsets.zero;

  @override
  Path getOuterPath(Rect rect, {TextDirection? textDirection}) {
    final card = Path()..addRRect(RRect.fromRectAndRadius(rect, Radius.circular(radius)));
    final y = rect.top + notchY;
    final notches = Path()
      ..addOval(Rect.fromCircle(center: Offset(rect.left, y), radius: notchRadius))
      ..addOval(Rect.fromCircle(center: Offset(rect.right, y), radius: notchRadius));
    return Path.combine(PathOperation.difference, card, notches);
  }

  @override
  Path getInnerPath(Rect rect, {TextDirection? textDirection}) => getOuterPath(rect, textDirection: textDirection);

  @override
  void paint(Canvas canvas, Rect rect, {TextDirection? textDirection}) {}

  @override
  ShapeBorder scale(double t) => _PassBorder(radius: radius * t, notchRadius: notchRadius * t, notchY: notchY * t);
}

/// Dashed divider: 6 on, 6 off, 2 thick, #DCE7EA.
class _DashPainter extends CustomPainter {
  const _DashPainter();
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = const Color(0xFFDCE7EA)
      ..strokeWidth = 2;
    for (double x = 0; x < size.width; x += 12) {
      canvas.drawLine(Offset(x, size.height / 2), Offset((x + 6).clamp(0, size.width), size.height / 2), p);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _Circle extends StatelessWidget {
  final double size;
  final Color color;
  const _Circle(this.size, this.color);
  @override
  Widget build(BuildContext context) => Container(width: size, height: size, decoration: BoxDecoration(color: color, shape: BoxShape.circle));
}
