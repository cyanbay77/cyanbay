import 'package:flutter/material.dart';
import '../config.dart';

Future<bool> confirm(BuildContext context, String title, String text, {String ok = 'Confirm', bool danger = false}) async {
  final r = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(title),
      content: Text(text),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Back')),
        FilledButton(style: danger ? FilledButton.styleFrom(backgroundColor: const Color(0xFFB42318)) : null, onPressed: () => Navigator.pop(c, true), child: Text(ok)),
      ],
    ),
  );
  return r == true;
}

void toast(BuildContext context, String msg) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));

class Pill extends StatelessWidget {
  final String text;
  final Color color;
  const Pill(this.text, this.color, {super.key});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(999)),
        child: Text(text, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700)),
      );
}

/// Shown when a page could not be loaded: the reason and a way to try again.
class LoadError extends StatelessWidget {
  final Object error;
  final bool busy;
  final VoidCallback onRetry;
  const LoadError(this.error, {super.key, required this.onRetry, this.busy = false});
  @override
  Widget build(BuildContext context) => Column(children: [
        Text('$error', textAlign: TextAlign.center, style: const TextStyle(color: Color(CB.muted))),
        const SizedBox(height: 12),
        OutlinedButton(onPressed: busy ? null : onRetry, child: Text(busy ? 'Trying…' : 'Try again')),
      ]);
}
