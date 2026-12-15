import 'package:flutter/material.dart';

/// − value + with big buttons (used for bottles).
class Counter extends StatelessWidget {
  final String label;
  final int value;
  final ValueChanged<int> onChanged;
  final int max;
  const Counter({super.key, required this.label, required this.value, required this.onChanged, this.max = 99});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        Expanded(child: Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
        IconButton.outlined(onPressed: value > 0 ? () => onChanged(value - 1) : null, icon: const Icon(Icons.remove), tooltip: 'One less'),
        SizedBox(width: 48, child: Text('$value', textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700))),
        IconButton.filled(onPressed: value < max ? () => onChanged(value + 1) : null, icon: const Icon(Icons.add), tooltip: 'One more'),
      ]),
    );
  }
}
