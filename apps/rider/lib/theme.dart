import 'package:flutter/material.dart';
import 'config.dart';

/// Headings (Space Grotesk), as in the prototype.
TextStyle heading(double size, {Color color = const Color(CB.ink)}) => TextStyle(fontFamily: 'SpaceGrotesk', fontSize: size, fontWeight: FontWeight.w700, color: color, letterSpacing: 0, height: 1.25);

RoundedRectangleBorder _round(double r) => RoundedRectangleBorder(borderRadius: BorderRadius.circular(r));

OutlineInputBorder _field(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: c, width: w));

/// The look of the whole app (prototype: Rider app).
ThemeData riderTheme() {
  const teal = Color(CB.teal), ink = Color(CB.ink);
  const button = TextStyle(fontFamily: 'Inter', fontSize: 16, fontWeight: FontWeight.w600);
  final base = ThemeData(
    useMaterial3: true,
    fontFamily: 'Inter',
    colorScheme: ColorScheme.fromSeed(seedColor: teal, primary: teal, surface: Colors.white, onSurface: ink, error: const Color(CB.red)),
    scaffoldBackgroundColor: const Color(CB.bg),
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: ink, displayColor: ink).copyWith(
          bodyLarge: const TextStyle(fontFamily: 'Inter', fontSize: 16, letterSpacing: 0, color: ink),
          bodyMedium: const TextStyle(fontFamily: 'Inter', fontSize: 14, letterSpacing: 0, height: 1.35, color: ink),
        ),
    appBarTheme: AppBarTheme(
      backgroundColor: ink,
      foregroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: heading(20, color: Colors.white),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
      hintStyle: const TextStyle(color: Color(0xFF75878D), fontWeight: FontWeight.w400),
      border: _field(const Color(CB.fieldLine)),
      enabledBorder: _field(const Color(CB.fieldLine)),
      focusedBorder: _field(teal, 1.5),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 52),
        padding: const EdgeInsets.symmetric(horizontal: 16),
        backgroundColor: teal,
        foregroundColor: Colors.white,
        disabledBackgroundColor: const Color(0xFF9AB0B6),
        disabledForegroundColor: Colors.white,
        shape: _round(14),
        textStyle: button,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(48, 48),
        padding: const EdgeInsets.symmetric(horizontal: 12),
        backgroundColor: Colors.white,
        foregroundColor: const Color(CB.slate),
        side: const BorderSide(color: Color(CB.fieldLine)),
        shape: _round(14),
        textStyle: button.copyWith(fontSize: 15),
      ),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(minimumSize: const Size(48, 44), foregroundColor: teal, textStyle: button.copyWith(fontSize: 14))),
    dialogTheme: DialogThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      shape: _round(20),
      titleTextStyle: heading(20),
      contentTextStyle: const TextStyle(fontFamily: 'Inter', fontSize: 14, height: 1.45, color: Color(CB.slate)),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      dragHandleColor: Color(CB.fieldLine),
      modalBarrierColor: Color(0x8C0F2A33),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      elevation: 2,
      backgroundColor: const Color(0xFFE3F3F5),
      contentTextStyle: const TextStyle(fontFamily: 'Inter', fontSize: 13, fontWeight: FontWeight.w600, height: 1.4, color: Color(0xFF0E4F59)),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: Color(0xFF9FCFD6))),
    ),
  );
}
