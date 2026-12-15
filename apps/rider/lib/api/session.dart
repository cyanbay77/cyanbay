import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Sign-in tokens, kept in the phone's secure storage.
class Session {
  static const _s = FlutterSecureStorage();
  static String? accessToken;
  static String? refreshToken;
  static String? userName;
  static String? userId;

  static Future<void> load() async {
    accessToken = await _s.read(key: 'access');
    refreshToken = await _s.read(key: 'refresh');
    userName = await _s.read(key: 'name');
    userId = await _s.read(key: 'uid');
  }

  static Future<void> save({required String access, required String refresh, String? name, String? id}) async {
    accessToken = access;
    refreshToken = refresh;
    await _s.write(key: 'access', value: access);
    await _s.write(key: 'refresh', value: refresh);
    if (name != null) { userName = name; await _s.write(key: 'name', value: name); }
    if (id != null) { userId = id; await _s.write(key: 'uid', value: id); }
  }

  static Future<void> clear() async {
    accessToken = null; refreshToken = null; userName = null; userId = null;
    await _s.deleteAll();
  }

  static bool get signedIn => refreshToken != null;
}
