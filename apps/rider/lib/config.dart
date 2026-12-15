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
}
