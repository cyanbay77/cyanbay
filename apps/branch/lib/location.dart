import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'api/api_client.dart';
import 'api/session.dart';

enum LocState { checking, ask, waiting, on, off, unavailable }

/// Shares the rep's location with the owner and admin while he is signed in and the app is open.
/// While he blocks it, nothing can be recorded (the API refuses too). Without a signal it is "not available" and work goes on.
class BranchLocation extends ChangeNotifier {
  BranchLocation._();
  static final i = BranchLocation._();

  static const sendEvery = Duration(seconds: 60), giveUpAfter = Duration(seconds: 20);

  LocState state = LocState.checking;

  /// Entries can be posted.
  bool get canRecord => state == LocState.on || state == LocState.waiting || state == LocState.unavailable;

  StreamSubscription<Position>? _fixes;
  StreamSubscription<ServiceStatus>? _service;
  Timer? _noFix;
  Position? _sent;
  DateTime? _sentAt;
  String? _unsent; // a status the server has not heard about yet
  bool _asking = false;
  int _run = 0;

  void _set(LocState s) {
    state = s;
    notifyListeners();
  }

  /// Signed in, or back in the app: shares when already allowed, otherwise asks first.
  Future<void> start() async {
    if (_asking || !Session.signedIn) return;
    final run = ++_run;
    final p = await Geolocator.checkPermission();
    if (run != _run) return;
    if (_allowed(p)) {
      if (state != LocState.on && state != LocState.waiting || _fixes == null) await _share();
    } else if (state == LocState.checking || canRecord) {
      _cancel();
      _set(LocState.ask);
    }
  }

  static bool _allowed(LocationPermission p) => p == LocationPermission.always || p == LocationPermission.whileInUse;

  /// "Allow location" was pressed: Android asks.
  Future<void> allow() async {
    if (_asking) return;
    _asking = true;
    try {
      final p = await Geolocator.requestPermission();
      if (!Session.signedIn) return;
      if (_allowed(p)) { await _share(); } else { block(); }
    } finally {
      _asking = false;
    }
  }

  void block() {
    _cancel();
    _set(LocState.off);
    _report('BLOCKED');
  }

  void askAgain() => _set(LocState.ask);

  /// Android stops asking after two refusals; then only the phone's settings can allow it.
  Future<bool> needsSettings() async => await Geolocator.checkPermission() == LocationPermission.deniedForever;
  Future<void> openSettings() => Geolocator.openAppSettings();

  Future<void> _share() async {
    _cancel();
    final run = ++_run;
    _set(LocState.waiting);
    _service = Geolocator.getServiceStatusStream().listen((s) {
      if (s == ServiceStatus.enabled && state == LocState.unavailable) _share();
      if (s == ServiceStatus.disabled) _unavailable();
    }, onError: (_) {});
    final on = await Geolocator.isLocationServiceEnabled();
    if (run != _run) return;
    if (!on) return _unavailable();
    _noFix = Timer(giveUpAfter, () { if (state == LocState.waiting) _unavailable(); });
    _fixes = Geolocator.getPositionStream(locationSettings: AndroidSettings(accuracy: LocationAccuracy.high, intervalDuration: const Duration(seconds: 15))).listen(_onFix, onError: (_) => _unavailable());
  }

  void _unavailable() {
    _sent = null;
    if (state == LocState.unavailable) return;
    _set(LocState.unavailable);
    _report('UNAVAILABLE');
  }

  Future<void> _onFix(Position p) async {
    final last = _sent;
    if (last != null && DateTime.now().difference(_sentAt!) < sendEvery && Geolocator.distanceBetween(last.latitude, last.longitude, p.latitude, p.longitude) < 50) return;
    _sent = p;
    _sentAt = DateTime.now();
    final run = _run;
    final ok = await _report('ON', p);
    if (run != _run) return;
    if (!ok) { _sent = null; return; } // the next fix is sent instead
    if (state != LocState.on) _set(LocState.on);
  }

  /// Called every half minute: tells the server what it could not hear before.
  void retry() {
    final s = _unsent;
    if (s != null) _report(s);
  }

  Future<bool> _report(String status, [Position? p]) async {
    try {
      await Api.i.post('/branch/location', {'status': status, if (p != null) ...{'lat': p.latitude, 'lng': p.longitude, 'accuracy': p.accuracy}});
      _unsent = null;
      return true;
    } on ApiError {
      _unsent = p == null ? status : null;
      return false;
    }
  }

  void _cancel() {
    _run++;
    _fixes?.cancel();
    _service?.cancel();
    _noFix?.cancel();
    _fixes = null;
    _service = null;
    _noFix = null;
    _sent = null;
  }

  Future<void> stop({bool reportOff = false}) async {
    _cancel();
    if (reportOff && Session.signedIn) await _report('OFF');
    _unsent = null;
    _set(LocState.checking);
  }
}
