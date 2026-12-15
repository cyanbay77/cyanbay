import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Sign-in tokens in the phone's secure storage.
class Session {
  static const _s = FlutterSecureStorage();
  static String? accessToken;
  static String? refreshToken;

  static Future<void> load() async {
    accessToken = await _s.read(key: 'access');
    refreshToken = await _s.read(key: 'refresh');
  }

  static Future<void> save({required String access, required String refresh, String? name, String? id}) async {
    accessToken = access;
    refreshToken = refresh;
    await _s.write(key: 'access', value: access);
    await _s.write(key: 'refresh', value: refresh);
  }

  static Future<void> clear() async {
    accessToken = null;
    refreshToken = null;
    await _s.deleteAll();
  }

  static bool get signedIn => refreshToken != null;
}
