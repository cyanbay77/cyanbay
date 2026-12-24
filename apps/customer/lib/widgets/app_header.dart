import 'package:flutter/material.dart';
import '../config.dart';
import 'svg_icon.dart';

/// Teal bar with the customer's name, an Off-day order button and a My QR code button (Figma "App Header").
/// Draws under the status bar.
/// Sign out lives on the Profile tab.
class AppHeader extends StatelessWidget {
  final String name;
  final VoidCallback onQr;
  final VoidCallback onOffDay;
  const AppHeader({super.key, required this.name, required this.onQr, required this.onOffDay});
  @override
  Widget build(BuildContext context) => Container(
        color: const Color(CB.teal),
        padding: EdgeInsets.fromLTRB(20, MediaQuery.paddingOf(context).top + 20, 20, 16),
        child: Row(children: [
          Expanded(child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 22, height: 1.21, color: Colors.white))),
          const SizedBox(width: 12),
          _RoundIcon(icon: 'calendar_plus', label: 'Off-day order', onTap: onOffDay),
          const SizedBox(width: 8),
          _RoundIcon(icon: 'qr', label: 'My QR code', onTap: onQr),
        ]),
      );
}

/// 30 round icon button with a light outline.
class _RoundIcon extends StatelessWidget {
  final String icon, label;
  final VoidCallback onTap;
  const _RoundIcon({required this.icon, required this.label, required this.onTap});
  @override
  Widget build(BuildContext context) => Tooltip(
        message: label,
        child: Semantics(
          button: true,
          label: label,
          excludeSemantics: true,
          child: Material(
            color: Colors.transparent,
            shape: const CircleBorder(side: BorderSide(color: Color(0xFF9ED3DA))),
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: onTap,
              child: SizedBox(width: 30, height: 30, child: Center(child: SvgIcon(icon, size: 16, color: Colors.white))),
            ),
          ),
        ),
      );
}
