import 'package:flutter/material.dart';
import '../config.dart';
import '../theme.dart';

Future<bool> confirm(BuildContext context, String title, String text, {String ok = 'Confirm', bool danger = false}) async {
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));
  final r = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (c) => SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 22, 20, 26),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(title, style: heading(20)),
          const SizedBox(height: 12),
          Text(text, style: const TextStyle(color: Color(CB.slate), height: 1.45)),
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(shape: shape), onPressed: () => Navigator.pop(c, false), child: const Text('Back'))),
            const SizedBox(width: 10),
            Expanded(child: FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size(48, 48), shape: shape, backgroundColor: danger ? const Color(CB.red) : null, textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 15, fontWeight: FontWeight.w600)),
              onPressed: () => Navigator.pop(c, true),
              child: Text(ok, textAlign: TextAlign.center),
            )),
          ]),
        ]),
      ),
    ),
  );
  return r == true;
}

/// The result of an entry: an icon, a title and the details, closed with OK.
Future<void> showResult(BuildContext context, String title, String text, {IconData icon = Icons.check_circle_outline, Color color = const Color(CB.green)}) => showDialog<void>(
      context: context,
      builder: (d) => AlertDialog(
        icon: Icon(icon, size: 48, color: color),
        title: Text(title, textAlign: TextAlign.center),
        content: Text(text, textAlign: TextAlign.center),
        actions: [SizedBox(width: double.infinity, child: FilledButton(onPressed: () => Navigator.pop(d), child: const Text('OK')))],
      ),
    );

void toast(BuildContext context, String msg) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));

/// Page padding that keeps the last item clear of the phone's navigation bar.
EdgeInsets pagePadding(BuildContext context) => EdgeInsets.fromLTRB(16, 16, 16, 16 + MediaQuery.paddingOf(context).bottom);

class Pill extends StatelessWidget {
  final String text;
  final Color color;
  const Pill(this.text, this.color, {super.key});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.08), border: Border.all(color: color.withValues(alpha: 0.22)), borderRadius: BorderRadius.circular(999)),
        child: Text(text, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w600)),
      );
}

/// White rounded card with a thin border.
class Panel extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final Color color, border;
  final VoidCallback? onTap;
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(14), this.color = Colors.white, this.border = const Color(CB.line), this.onTap});
  @override
  Widget build(BuildContext context) => Material(
        color: color,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: border)),
        child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
      );
}

/// Coloured message box: red for errors, amber for things to know, green for all good.
class Notice extends StatelessWidget {
  final String text;
  final Color color, background, border;
  const Notice.error(this.text, {super.key}) : color = const Color(CB.redInk), background = const Color(CB.redBg), border = const Color(CB.redLine);
  const Notice.warn(this.text, {super.key}) : color = const Color(CB.amberInk), background = const Color(CB.amberBg), border = const Color(CB.amberLine);
  const Notice.good(this.text, {super.key}) : color = const Color(0xFF1C5E33), background = const Color(0xFFE8F6EC), border = const Color(0xFFD5E9DB);
  @override
  Widget build(BuildContext context) => Semantics(
        liveRegion: true,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(color: background, border: Border.all(color: border), borderRadius: BorderRadius.circular(10)),
          child: Text(text, style: TextStyle(color: color, fontSize: 13, fontWeight: FontWeight.w600, height: 1.45)),
        ),
      );
}

/// A field with its label above it.
class Labeled extends StatelessWidget {
  final String label;
  final Widget child;
  final Color color;
  const Labeled(this.label, {super.key, required this.child, this.color = const Color(CB.slate)});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: color)),
        const SizedBox(height: 6),
        child,
      ]);
}

/// Label on the left, amount on the right.
class InfoRow extends StatelessWidget {
  final String label, value;
  final Color? color;
  final bool bold;
  final double size;
  const InfoRow(this.label, this.value, {super.key, this.color, this.bold = false, this.size = 13});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(label, style: TextStyle(fontSize: size, fontWeight: bold ? FontWeight.w600 : FontWeight.w400))),
          const SizedBox(width: 8),
          Text(value, style: TextStyle(fontSize: size, fontWeight: bold ? FontWeight.w700 : FontWeight.w600, color: color)),
        ]),
      );
}
