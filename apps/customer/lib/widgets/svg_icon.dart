import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// One of the icons exported from Figma (assets/icons/<name>.svg), drawn in [color].
class SvgIcon extends StatelessWidget {
  final String name;
  final double size;
  final Color color;
  final String? label;
  const SvgIcon(this.name, {super.key, this.size = 20, required this.color, this.label});
  @override
  Widget build(BuildContext context) => SvgPicture.asset(
        'assets/icons/$name.svg',
        width: size,
        height: size,
        colorFilter: ColorFilter.mode(color, BlendMode.srcIn),
        semanticsLabel: label,
        excludeFromSemantics: label == null,
      );
}
