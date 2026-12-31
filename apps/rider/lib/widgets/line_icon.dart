import 'package:flutter/material.dart';

/// Line icons in the prototype's style (24 × 24 drawing).
enum LineIconKind { qr, pen, number, cash, search, list, calendar }

class LineIcon extends StatelessWidget {
  final LineIconKind kind;
  final double size;
  final Color color;
  const LineIcon(this.kind, {super.key, this.size = 56, required this.color});
  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(size), painter: _LinePainter(kind, color));
}

class _LinePainter extends CustomPainter {
  final LineIconKind kind;
  final Color color;
  const _LinePainter(this.kind, this.color);

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    final p = Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = 1.8..strokeCap = StrokeCap.round..strokeJoin = StrokeJoin.round;
    switch (kind) {
      case LineIconKind.qr:
        for (final o in const [Offset(3, 3), Offset(14, 3), Offset(3, 14)]) {
          canvas.drawRRect(RRect.fromRectAndRadius(o & const Size(7, 7), const Radius.circular(1)), p);
        }
        canvas.drawRect(const Rect.fromLTWH(14, 14, 3, 3), p);
        canvas.drawRect(const Rect.fromLTWH(18, 18, 3, 3), p);
      case LineIconKind.pen:
        canvas.drawLine(const Offset(12, 20), const Offset(21, 20), p);
        canvas.drawPath(Path()..moveTo(16.5, 3.5)..arcToPoint(const Offset(19.5, 6.5), radius: const Radius.circular(2.1))..lineTo(7, 19)..lineTo(3, 20)..lineTo(4, 16)..close(), p);
      case LineIconKind.number:
        canvas.drawLine(const Offset(4, 9), const Offset(20, 9), p);
        canvas.drawLine(const Offset(4, 15), const Offset(20, 15), p);
        canvas.drawLine(const Offset(10, 3), const Offset(8, 21), p);
        canvas.drawLine(const Offset(16, 3), const Offset(14, 21), p);
      case LineIconKind.cash:
        canvas.drawRect(const Rect.fromLTWH(3, 6, 18, 12), p);
        canvas.drawCircle(const Offset(12, 12), 3, p);
      case LineIconKind.search:
        canvas.drawCircle(const Offset(11, 11), 7, p);
        canvas.drawLine(const Offset(16, 16), const Offset(21, 21), p);
      case LineIconKind.list:
        canvas.drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(4, 3, 16, 18), const Radius.circular(2)), p);
        canvas.drawLine(const Offset(8, 8), const Offset(16, 8), p);
        canvas.drawLine(const Offset(8, 12), const Offset(16, 12), p);
        canvas.drawLine(const Offset(8, 16), const Offset(13, 16), p);
      case LineIconKind.calendar:
        canvas.drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(3, 5, 18, 16), const Radius.circular(2)), p);
        canvas.drawLine(const Offset(3, 10), const Offset(21, 10), p);
        canvas.drawLine(const Offset(8, 3), const Offset(8, 7), p);
        canvas.drawLine(const Offset(16, 3), const Offset(16, 7), p);
    }
  }

  @override
  bool shouldRepaint(_LinePainter old) => old.kind != kind || old.color != color;
}
