import 'package:flutter/material.dart';
import '../config.dart';
import '../format.dart';
import 'counter.dart';

/// The bottles part of an entry: 19L filled and empties side by side, then 13L.
class BottleEntry extends StatelessWidget {
  final int r19, r13, empties;
  final ValueChanged<int> on19, on13, onEmpties;
  final num? price19, price13;

  /// False for a deactivated customer: only empties can be taken back.
  final bool canDeliver;
  const BottleEntry({super.key, required this.r19, required this.r13, required this.empties, required this.on19, required this.on13, required this.onEmpties, this.price19, this.price13, this.canDeliver = true});

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(width: 8);
    Widget title(String t, num? price) => Text(price == null ? t : '$t · ${pkr(price)}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600));
    final emptiesBox = Counter(label: 'Empties received', empties: true, value: empties, onChanged: onEmpties);
    final note = empties > r19
        ? '${empties - r19} more empties than filled: these wait for owner or admin approval.'
        : empties < r19
            ? '${r19 - empties} ${r19 - empties == 1 ? 'empty' : 'empties'} not returned'
            : 'Empties match';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SizedBox(height: 12),
      title('19L refill', canDeliver ? price19 : null),
      const SizedBox(height: 8),
      if (canDeliver)
        Row(children: [Expanded(child: Counter(label: 'Filled delivered', value: r19, onChanged: on19)), gap, Expanded(child: emptiesBox)])
      else
        emptiesBox,
      if (canDeliver || empties > r19) ...[
        const SizedBox(height: 8),
        Text(note, style: TextStyle(fontSize: 12, color: Color(empties == r19 ? CB.green : 0xFF8A4B08))),
      ],
      const SizedBox(height: 12),
      const Divider(height: 1, color: Color(CB.divider)),
      if (canDeliver) ...[
        const SizedBox(height: 12),
        title('13L refill', price13),
        const SizedBox(height: 8),
        IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Expanded(child: Counter(label: 'Filled delivered', value: r13, onChanged: on13)),
            gap,
            Expanded(
              child: Container(
                alignment: Alignment.center,
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
                decoration: BoxDecoration(color: const Color(0xFFF6FAFB), border: Border.all(color: const Color(CB.fieldLine)), borderRadius: BorderRadius.circular(12)),
                child: const Text('Empties taken back = filled delivered', textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: Color(CB.muted))),
              ),
            ),
          ]),
        ),
        const SizedBox(height: 12),
        const Divider(height: 1, color: Color(CB.divider)),
      ],
    ]);
  }
}

/// "Cash collected (PKR)" with a green box for the amount.
class CashField extends StatelessWidget {
  final TextEditingController controller;
  final VoidCallback onSubmitted;
  const CashField({super.key, required this.controller, required this.onSubmitted});

  @override
  Widget build(BuildContext context) {
    OutlineInputBorder border(double w) => OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: const Color(CB.green), width: w));
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(children: [
        const Expanded(child: Text('Cash collected (PKR)', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600))),
        const SizedBox(width: 10),
        SizedBox(
          width: 150,
          child: TextField(
            controller: controller,
            keyboardType: TextInputType.number,
            textAlign: TextAlign.right,
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
            decoration: InputDecoration(hintText: '0', isDense: true, contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12), enabledBorder: border(1.5), focusedBorder: border(2)),
            onSubmitted: (_) => onSubmitted(),
          ),
        ),
      ]),
    );
  }
}
