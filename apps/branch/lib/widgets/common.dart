import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../theme.dart';

const s11 = TextStyle(fontSize: 11, color: Color(CB.muted));
const s12 = TextStyle(fontSize: 12, color: Color(CB.muted));
const s13 = TextStyle(fontSize: 13, color: Color(CB.muted));
const t13b = TextStyle(fontSize: 13, fontWeight: FontWeight.w600);
const t14b = TextStyle(fontSize: 14, fontWeight: FontWeight.w600);
const other = TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(CB.tealInk));
const green = Color(CB.green), red = Color(CB.red), teal = Color(CB.teal);

/// A line icon drawn from an SVG path (24 × 24), the same drawings as the web app.
class PathIcon extends StatelessWidget {
  final String d;
  final double size, stroke;
  final Color color;
  const PathIcon(this.d, {super.key, this.size = 22, this.stroke = 1.8, required this.color});
  @override
  Widget build(BuildContext context) => SvgPicture.string(
        '<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="$stroke" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg"><path d="$d"/></svg>',
        width: size, height: size, colorFilter: ColorFilter.mode(color, BlendMode.srcIn), excludeFromSemantics: true,
      );
}

void toast(BuildContext context, String msg) => ScaffoldMessenger.of(context)
  ..clearSnackBars()
  ..showSnackBar(SnackBar(content: Text(msg)));

/// The "are you sure" box. Null when he goes back; otherwise the reason typed (empty when none is asked).
Future<String?> ask(BuildContext context, {required String title, required String text, required String ok, String? reason}) =>
    showDialog<String>(context: context, builder: (_) => _Ask(title, text, ok, reason));

class _Ask extends StatefulWidget {
  final String title, text, ok;
  final String? reason;
  const _Ask(this.title, this.text, this.ok, this.reason);
  @override
  State<_Ask> createState() => _AskState();
}

class _AskState extends State<_Ask> {
  final why = TextEditingController();
  @override
  void dispose() { why.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => AlertDialog(
        scrollable: true,
        title: Text(widget.title),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(widget.text),
          if (widget.reason != null) ...[const SizedBox(height: 12), Labeled(widget.reason!, child: TextField(controller: why, autofocus: true, onChanged: (_) => setState(() {})))],
        ]),
        actions: [
          OutlinedButton(onPressed: () => Navigator.pop(context), child: const Text('Go back')),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(48, 48), backgroundColor: red),
            onPressed: widget.reason != null && why.text.trim().length < 5 ? null : () => Navigator.pop(context, why.text.trim()),
            child: Text(widget.ok),
          ),
        ],
      );
}

/// Children one below the other with the same space between them.
class Gap extends StatelessWidget {
  final double gap;
  final List<Widget> children;
  const Gap(this.gap, this.children, {super.key});
  @override
  Widget build(BuildContext context) => Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, spacing: gap, children: children);
}

/// White rounded card with a thin border.
class Panel extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final Color color, border;
  final double radius;
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(12), this.color = Colors.white, this.border = const Color(CB.line), this.radius = 14});
  @override
  Widget build(BuildContext context) => Container(padding: padding, decoration: BoxDecoration(color: color, border: Border.all(color: border), borderRadius: BorderRadius.circular(radius)), child: Material(type: MaterialType.transparency, child: child));
}

/// Coloured message box: red for errors, amber for things to know, teal for hints.
class Notice extends StatelessWidget {
  final String text;
  final Color color, background, border;
  const Notice.error(this.text, {super.key}) : color = const Color(CB.redInk), background = const Color(CB.redBg), border = const Color(CB.redLine);
  const Notice.warn(this.text, {super.key}) : color = const Color(CB.amber), background = const Color(CB.amberBg), border = const Color(CB.amberLine);
  const Notice.hint(this.text, {super.key}) : color = const Color(CB.tealInk), background = const Color(CB.tealBg), border = const Color(CB.tealBg);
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

/// Why something did not load; nothing when it did.
List<Widget> loadError(Object? e) => [if (e != null) Notice.error(errText(e))];

/// A field with its label above it.
class Labeled extends StatelessWidget {
  final String label;
  final Widget child;

  /// Read out together with its label; off when there is a button inside, which must stay on its own.
  final bool merge;
  const Labeled(this.label, {super.key, required this.child, this.merge = true});
  @override
  Widget build(BuildContext context) {
    final both = Gap(6, [Text(label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(CB.slate))), child]);
    return merge ? MergeSemantics(child: both) : both;
  }
}

/// Whole numbers only.
class NumberField extends StatelessWidget {
  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final String? hint, label;
  final bool enabled;
  final TextAlign align;
  final TextStyle? style;
  final Color? line;

  /// Tapping the box selects what is in it, so typing replaces it.
  final bool selectAll;
  const NumberField({super.key, required this.controller, required this.onChanged, this.hint, this.label, this.enabled = true, this.align = TextAlign.start, this.style, this.line, this.selectAll = false});
  @override
  Widget build(BuildContext context) => Semantics(
        label: label,
        child: TextField(
          controller: controller, enabled: enabled, onChanged: onChanged, textAlign: align, style: style,
          onTap: selectAll ? () => controller.selection = TextSelection(baseOffset: 0, extentOffset: controller.text.length) : null,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(9)],
          decoration: InputDecoration(
            hintText: hint, isDense: true, contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
            enabledBorder: line == null ? null : OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: line!, width: 1.5)),
          ),
        ),
      );
}

/// Two or more buttons where one is chosen: chips that wrap, or halves of the row; dark is the look of a tab.
class Choice<T> extends StatelessWidget {
  final List<(T, String)> options;
  final T? value;
  final ValueChanged<T> onPick;
  final bool chips, dark;
  const Choice({super.key, required this.options, required this.value, required this.onPick, this.chips = false, this.dark = false});

  Widget _button(T v, String label) {
    final on = v == value;
    return Semantics(
      selected: on,
      child: OutlinedButton(
        style: OutlinedButton.styleFrom(
          minimumSize: Size(48, chips ? 40 : 44),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(chips ? 10 : 12)),
          backgroundColor: !on ? Colors.white : dark ? const Color(CB.ink) : const Color(CB.tealBg),
          foregroundColor: !on ? const Color(CB.ink) : dark ? Colors.white : teal,
          side: BorderSide(color: !on ? const Color(CB.fieldLine) : dark ? const Color(CB.ink) : teal, width: on ? 2 : 1),
          textStyle: TextStyle(fontFamily: 'Inter', fontSize: chips ? 13 : 14, fontWeight: on ? FontWeight.w600 : FontWeight.w400),
        ),
        onPressed: () => onPick(v),
        child: Text(label, textAlign: TextAlign.center),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (chips) return Wrap(spacing: 6, runSpacing: 2, children: [for (final (v, l) in options) _button(v, l)]);
    return Gap(8, [
      for (var i = 0; i < options.length; i += 2)
        Row(spacing: 8, children: [Expanded(child: _button(options[i].$1, options[i].$2)), Expanded(child: i + 1 < options.length ? _button(options[i + 1].$1, options[i + 1].$2) : const SizedBox())]),
    ]);
  }
}

/// Red Cancel on the left, the green button that saves on the right.
class TwoButtons extends StatelessWidget {
  final VoidCallback onCancel;
  final VoidCallback? onPost;
  final String label;
  const TwoButtons({super.key, required this.onCancel, required this.onPost, required this.label});
  @override
  Widget build(BuildContext context) {
    ButtonStyle look(Color c) => FilledButton.styleFrom(minimumSize: const Size(48, 54), padding: const EdgeInsets.symmetric(horizontal: 8), backgroundColor: c, textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 15, fontWeight: FontWeight.w600));
    return Row(spacing: 10, children: [
      Expanded(flex: 10, child: FilledButton(style: look(red), onPressed: onCancel, child: const Text('Cancel'))),
      Expanded(flex: 16, child: FilledButton(style: look(green), onPressed: onPost, child: Text(label, textAlign: TextAlign.center))),
    ]);
  }
}

/// A small button inside a list row.
class SmallButton extends StatelessWidget {
  final String label;
  final Color color;
  final bool outlined;
  final VoidCallback onPressed;
  const SmallButton(this.label, {super.key, required this.color, this.outlined = false, required this.onPressed});
  @override
  Widget build(BuildContext context) => FilledButton(
        style: FilledButton.styleFrom(
          minimumSize: const Size(44, 34), padding: const EdgeInsets.symmetric(horizontal: 12), visualDensity: VisualDensity.standard,
          backgroundColor: outlined ? Colors.white : color, foregroundColor: outlined ? color : Colors.white,
          side: outlined ? BorderSide(color: color) : null,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 12, fontWeight: FontWeight.w600),
        ),
        onPressed: onPressed, child: Text(label),
      );
}

/// What happened on the left; amounts on the right.
class EntryRow extends StatelessWidget {
  final List<Widget> left, right;
  final bool locked, center;
  const EntryRow({super.key, required this.left, required this.right, this.locked = false, this.center = false});
  @override
  Widget build(BuildContext context) => Panel(
        radius: 12, color: locked ? const Color(0xFFEEF2F3) : Colors.white,
        child: Row(crossAxisAlignment: center ? CrossAxisAlignment.center : CrossAxisAlignment.start, spacing: 10, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 2, children: left)),
          Column(crossAxisAlignment: CrossAxisAlignment.end, spacing: 2, children: right),
        ]),
      );
}

/// Label on the left, value on the right, with a line below.
class ItemRow extends StatelessWidget {
  final Widget left, right;
  final bool last;
  const ItemRow({super.key, required this.left, required this.right, this.last = false});
  ItemRow.text(String label, String value, {super.key}) : left = Text(label, style: s13), right = Text(value, style: t14b), last = false;
  ItemRow.total(String label, String value, {super.key})
      : left = Text(label, style: const TextStyle(fontSize: 15)), right = Text(value, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)), last = true;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: last ? null : const BoxDecoration(border: Border(bottom: BorderSide(color: Color(CB.divider)))),
        child: Row(spacing: 8, children: [Expanded(child: left), right]),
      );
}

/// Password box with an eye button that shows or hides what was typed. Starts hidden.
class PasswordField extends StatefulWidget {
  final String label, hint;
  final TextEditingController controller;
  final VoidCallback onSubmitted;
  final bool isNew;
  const PasswordField({super.key, required this.label, required this.hint, required this.controller, required this.onSubmitted, this.isNew = false});
  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool _visible = false;
  @override
  Widget build(BuildContext context) => Labeled(widget.label, merge: false, child: TextField(
        controller: widget.controller, obscureText: !_visible, autocorrect: false, enableSuggestions: false,
        autofillHints: [widget.isNew ? AutofillHints.newPassword : AutofillHints.password],
        onSubmitted: (_) => widget.onSubmitted(),
        decoration: InputDecoration(
          hintText: widget.hint,
          suffixIcon: IconButton(
            onPressed: () => setState(() => _visible = !_visible),
            icon: Icon(_visible ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 22, color: const Color(CB.muted)),
            tooltip: _visible ? 'Hide password' : 'Show password',
          ),
        ),
      ));
}

/// A whole screen with one message and a button.
class FullMessage extends StatelessWidget {
  final String title, text, button;
  final VoidCallback onPressed;
  final Widget? extra;
  const FullMessage({super.key, required this.title, required this.text, required this.button, required this.onPressed, this.extra});
  @override
  Widget build(BuildContext context) => Material(
        color: Colors.white,
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 28),
              child: Gap(14, [
                Text(title, style: heading(22)),
                Text(text, style: const TextStyle(color: Color(CB.slate), height: 1.45)),
                FilledButton(style: FilledButton.styleFrom(backgroundColor: green), onPressed: onPressed, child: Text(button)),
                if (extra != null) extra!,
              ]),
            ),
          ),
        ),
      );
}
