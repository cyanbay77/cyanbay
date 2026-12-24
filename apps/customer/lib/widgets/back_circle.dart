import 'package:flutter/material.dart';

/// Round translucent back button for teal backgrounds (Figma "Back": 40 circle, white 18%, white chevron).
class BackCircle extends StatelessWidget {
  final VoidCallback? onTap;
  const BackCircle({super.key, this.onTap});
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: 'Back',
        child: Material(
          color: Colors.white.withValues(alpha: 0.18),
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: const SizedBox(width: 40, height: 40, child: CustomPaint(painter: _ChevronPainter())),
          ),
        ),
      );
}

/// The back chevron from Figma: M23 13 L16 20 L23 27 in a 40 × 40 box, 2.2 white stroke, round caps.
class _ChevronPainter extends CustomPainter {
  const _ChevronPainter();
  @override
  void paint(Canvas canvas, Size size) {
    final k = size.width / 40;
    final p = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.2 * k
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(
        Path()
          ..moveTo(23 * k, 13 * k)
          ..lineTo(16 * k, 20 * k)
          ..lineTo(23 * k, 27 * k),
        p);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
