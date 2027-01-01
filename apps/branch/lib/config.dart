/// API address. Set at build time:
///   flutter run --dart-define=API_URL=http://10.0.2.2:3000      (Android emulator → your computer)
///   flutter build apk --dart-define=API_URL=https://api.cyanbay.pk
const String apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3000');

/// Brand colours (match the prototype).
class CB {
  static const teal = 0xFF0E6E7C;
  static const ink = 0xFF0F2A33;
  static const muted = 0xFF4A6670;
  static const red = 0xFFB42318;
  static const green = 0xFF1C7A3E;
  static const purple = 0xFF5B3FD1;
  static const amber = 0xFF7A3E06;
  static const bg = 0xFFF3F7F8;
  static const slate = 0xFF2F5560; // secondary text and field labels
  static const line = 0xFFDCE7EA; // card border
  static const divider = 0xFFEEF3F4;
  static const fieldLine = 0xFFC6D7DB;
  static const redInk = 0xFF8A1C1C;
  static const redBg = 0xFFFDECEC;
  static const redLine = 0xFFF3C4C4;
  static const amberInk = 0xFF6B3A06;
  static const amberBg = 0xFFFFF4E5;
  static const amberLine = 0xFFF3D3A6;
  static const headerPanel = 0xFF1C3E49; // panel on the dark header
  static const headerMuted = 0xFFA9C3CA;
  static const tealInk = 0xFF0E4F59;
  static const tealBg = 0xFFE3F3F5;
  static const tealLine = 0xFF9FCFD6;
  static const soft = 0xFFF6FAFB; // panel inside a white card
  static const disabled = 0xFF9AB0B6;
  static const wait = 0xFFF5C27A;
}
