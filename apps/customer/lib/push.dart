import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'api/api_client.dart';

/// Push notifications (Firebase Cloud Messaging). Needs android/app/google-services.json from the Cyan Bay Firebase project;
/// without it the app still works and alerts are shown in the Notifications tab.
class Push {
  static bool _ready = false;

  static Future<void> init() async {
    try {
      await Firebase.initializeApp();
      _ready = true;
    } catch (_) {
      _ready = false;
    }
  }

  /// Asks for permission and sends this phone's token to the API (after sign-in).
  static Future<void> register() async {
    if (!_ready) return;
    try {
      final m = FirebaseMessaging.instance;
      await m.requestPermission();
      final token = await m.getToken();
      if (token != null) await Api.i.post('/me/devices', {'token': token, 'platform': 'android'});
      m.onTokenRefresh.listen((t) => Api.i.post('/me/devices', {'token': t, 'platform': 'android'}).catchError((_) => null));
    } catch (_) {/* push is optional */}
  }
}
