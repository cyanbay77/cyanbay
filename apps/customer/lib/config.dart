/// API address, set at build time: --dart-define=API_URL=https://api.example.com
const String apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3000');
const String helpline = '03-111-128-128';

class CB {
  static const teal = 0xFF0E6E7C;
  static const ink = 0xFF0F2A33;
  static const muted = 0xFF4A6670;
  static const red = 0xFFB42318;
  static const green = 0xFF1C7A3E;
  static const purple = 0xFF5B3FD1;
  static const amber = 0xFFB45309;
  static const bg = 0xFFF4F8F9;
  // The dark header, the same as the branch app's header
  static const headerPanel = 0xFF1C3E49;
  static const headerMuted = 0xFFA9C3CA;
  static const headerLine = 0xFF5B7C86;
  static const headerRed = 0xFFFFB4AB; // owed, readable on the dark panel
  static const headerGreen = 0xFF9FE0B4; // advance or refund
  static const headerAmber = 0xFFF5C27A; // needs attention
  static const splashTop = 0xFF0B5F66;
  static const splashBottom = 0xFF279A97;
}
