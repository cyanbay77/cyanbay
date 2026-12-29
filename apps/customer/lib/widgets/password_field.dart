import 'package:flutter/material.dart';
import '../config.dart';

/// Password field with an eye button that shows or hides what was typed. Starts hidden.
class PasswordField extends StatefulWidget {
  final TextEditingController controller;
  final InputDecoration decoration;
  final TextStyle? style;
  final ValueChanged<String>? onSubmitted;
  const PasswordField({super.key, required this.controller, required this.decoration, this.style, this.onSubmitted});

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool shown = false;

  @override
  void didUpdateWidget(PasswordField old) {
    super.didUpdateWidget(old);
    if (old.controller != widget.controller) shown = false; // another field took this place
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: widget.controller,
        obscureText: !shown,
        autocorrect: false,
        enableSuggestions: false,
        textCapitalization: TextCapitalization.none,
        keyboardType: TextInputType.visiblePassword,
        onSubmitted: widget.onSubmitted,
        style: widget.style,
        decoration: widget.decoration.copyWith(
          suffixIconConstraints: const BoxConstraints(minWidth: 44, minHeight: 44),
          suffixIcon: IconButton(
            tooltip: shown ? 'Hide password' : 'Show password',
            color: const Color(CB.muted),
            iconSize: 20,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
            style: IconButton.styleFrom(tapTargetSize: MaterialTapTargetSize.shrinkWrap),
            icon: Icon(shown ? Icons.visibility_off_outlined : Icons.visibility_outlined),
            onPressed: () => setState(() => shown = !shown),
          ),
        ),
      );
}
