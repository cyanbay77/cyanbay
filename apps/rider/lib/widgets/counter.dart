import 'package:flutter/material.dart';
import '../config.dart';

/// − value + in a coloured box (used for bottles): teal for filled, amber for empties.
class Counter extends StatelessWidget {
  final String label;
  final int value;
  final ValueChanged<int> onChanged;
  final int max;
  final bool empties;
  const Counter({super.key, required this.label, required this.value, required this.onChanged, this.max = 99, this.empties = false});

  @override
  Widget build(BuildContext context) {
    final ink = Color(empties ? 0xFF8A4B08 : CB.teal), line = Color(empties ? 0xFFE5B26B : 0xFF9FCFD6);
    Widget button(IconData icon, String tip, VoidCallback? onPressed) => IconButton(
          onPressed: onPressed,
          tooltip: tip,
          icon: Icon(icon, size: 20),
          style: IconButton.styleFrom(
            fixedSize: const Size(40, 40),
            minimumSize: const Size(40, 40),
            padding: EdgeInsets.zero,
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            foregroundColor: ink,
            backgroundColor: Colors.white,
            disabledBackgroundColor: Colors.white,
            disabledForegroundColor: ink.withValues(alpha: 0.35),
            side: BorderSide(color: line),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          ),
        );
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
      decoration: BoxDecoration(color: Color(empties ? 0xFFFFF1DC : 0xFFE3F3F5), border: Border.all(color: line), borderRadius: BorderRadius.circular(12)),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        FittedBox(fit: BoxFit.scaleDown, child: Text(label.toUpperCase(), semanticsLabel: label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.44, color: ink))),
        const SizedBox(height: 6),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          button(Icons.remove, 'One less', value > 0 ? () => onChanged(value - 1) : null),
          Flexible(child: SizedBox(width: 44, child: FittedBox(fit: BoxFit.scaleDown, child: Text('$value', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: ink))))),
          button(Icons.add, 'One more', value < max ? () => onChanged(value + 1) : null),
        ]),
      ]),
    );
  }
}
