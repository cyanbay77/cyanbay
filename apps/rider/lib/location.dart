import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'api/api_client.dart';
import 'api/session.dart';

/// Shares the rider's live location with the owner and admin while he is signed in.
/// Deliveries still work if location is blocked or unavailable.
class RiderLocation extends ChangeNotifier {
  RiderLocation._();
  static final i = RiderLocation._();

  /// checking | on | blocked | unavailable | off
  String state = 'off';
  StreamSubscription<Position>? _sub;
  DateTime? _sentAt;
  Position? _sent;

  Future<void> start() async {
    if (!Session.signedIn) return;
    await stop(reportOff: false);
    state = 'checking';
    notifyListeners();
    final on = await Geolocator.isLocationServiceEnabled();
    if (!on) {
      state = 'unavailable';
      notifyListeners();
      await _report('UNAVAILABLE');
      return;
    }
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    if (p == LocationPermission.denied || p == LocationPermission.deniedForever) {
      state = 'blocked';
      notifyListeners();
      await _report('BLOCKED');
      return;
    }
    _sub = Geolocator.getPositionStream(locationSettings: _settings()).listen(_onFix, onError: (_) async {
      if (state == 'on') return;
      state = 'unavailable';
      notifyListeners();
      await _report('UNAVAILABLE');
    });
  }

  Future<void> stop({bool reportOff = true}) async {
    await _sub?.cancel();
    _sub = null;
    _sentAt = null;
    _sent = null;
    if (reportOff && Session.signedIn) await _report('OFF');
    state = 'off';
    notifyListeners();
  }

  LocationSettings _settings() {
    if (defaultTargetPlatform == TargetPlatform.android) {
      return AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 20,
        intervalDuration: const Duration(seconds: 15),
        foregroundNotificationConfig: const ForegroundNotificationConfig(
          notificationTitle: 'Cyan Bay rider',
          notificationText: 'Sharing your live location with the office',
          enableWakeLock: true,
        ),
      );
    }
    return const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 20);
  }

  Future<void> _onFix(Position p) async {
    final last = _sent;
    if (last != null && _sentAt != null && DateTime.now().difference(_sentAt!) < const Duration(seconds: 15) && Geolocator.distanceBetween(last.latitude, last.longitude, p.latitude, p.longitude) < 20) return;
    _sent = p;
    _sentAt = DateTime.now();
    try {
      await _report('ON', p);
      state = 'on';
      notifyListeners();
    } catch (_) {
      _sent = null;
      _sentAt = null;
    }
  }

  Future<void> _report(String status, [Position? p]) => Api.i.post('/rider/location', {
        'status': status,
        if (p != null) 'lat': p.latitude,
        if (p != null) 'lng': p.longitude,
        if (p != null) 'accuracy': p.accuracy,
      });
}
