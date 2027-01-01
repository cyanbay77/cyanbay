import 'dart:convert';
import 'dart:typed_data';
import 'package:cyanbay_branch/api/api_client.dart';
import 'package:cyanbay_branch/api/session.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:geolocator_platform_interface/geolocator_platform_interface.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';

/// A small server: one valid access token, refresh tokens that work once, and an answer for each path.
class FakeServer implements HttpClientAdapter {
  String access = 'a0', refresh = 'r0';
  int renewals = 0;
  bool offline = false, refuse = false;
  final Map<String, (int, Object)> answers = {};
  final List<(String, String, Map)> sent = []; // method, path, body

  Map lastTo(String path) => sent.lastWhere((s) => s.$2 == path).$3;

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    ResponseBody json(int s, Object d) => ResponseBody.fromString(jsonEncode(d), s, headers: {'content-type': ['application/json']});
    if (offline) throw DioException.connectionError(requestOptions: o, reason: 'no signal');
    if (o.path == '/auth/refresh') {
      if (refuse || o.data['refreshToken'] != refresh) return json(401, {'message': 'Sign in again.'});
      renewals++;
      access = 'a$renewals';
      refresh = 'r$renewals';
      return json(200, {'accessToken': access, 'refreshToken': refresh});
    }
    final open = o.path.startsWith('/auth/') && o.path != '/auth/me';
    if (!open && o.headers['Authorization'] != 'Bearer $access') return json(401, {'message': 'Your session has expired. Sign in again.'});
    if (o.method != 'GET') sent.add((o.method, o.path, o.data is Map ? o.data as Map : {}));
    final (s, d) = answers[o.path] ?? (200, {'ok': true});
    return json(s, d);
  }

  @override
  void close({bool force = false}) {}

  static Future<FakeServer> start({bool signedIn = true}) async {
    FlutterSecureStorage.setMockInitialValues({});
    await Session.clear();
    final s = FakeServer();
    Api.i.dio.httpClientAdapter = s;
    Api.i.authDio.httpClientAdapter = s;
    if (signedIn) await Session.save(access: 'a0', refresh: 'r0');
    s.answers.addAll({
      '/auth/me': (200, {'id': 'u1', 'name': 'Bilal Ahmed', 'role': 'BRANCH_REP', 'branch': {'id': 'B1', 'name': 'Gulshan'}}),
      '/branch/home': (200, {
        'closed': false, 'cash': {'balance': 5000, 'inHand': 4500, 'inTransit': 500}, 'salesToday': 1200,
        'products': [
          {'id': 'R19', 'name': '19L refill', 'group': 'refill', 'price': 100, 'stock': null},
          {'id': 'OPEN', 'name': 'Open water', 'group': 'refill', 'price': 4, 'stock': null},
          {'id': 'B19', 'name': '19L bottle', 'group': 'sell', 'price': 1500, 'stock': 3},
        ],
      }),
      '/customers': (200, {'rows': [{'id': 'c1', 'number': 'CB-000101', 'name': 'Ayesha Khan', 'phone': '03001234567', 'status': 'ACTIVE'}]}),
      '/branch/customers/CB-000101': (200, {
        'id': 'c1', 'number': 'CB-000101', 'name': 'Ayesha Khan', 'status': 'ACTIVE', 'idn': null, 'creditLimit': 1000, 'overpayLimit': 500, 'waterBalance': 300, 'bottles': 2, 'depositDue': 200,
        'depositRate': 1000, 'returnsWaiting': 0, 'blocked': null, 'rates': {'R19': 90, 'OPEN': 4, 'B19': 1400},
      }),
      '/branch/counter-sales': (201, {'ref': 'CS-1', 'duplicate': false}),
      '/expense-categories': (200, [{'code': 'exp:other', 'name': 'Other'}, {'code': 'exp:meals', 'name': 'Meals'}, {'code': 'exp:fuel', 'name': 'Fuel'}]),
      '/branch/entries': (200, {'opening': 0, 'salesToday': 1200, 'count': 1, 'rows': [_entry]}),
      '/branch/ledger': (200, {'from': '2026-12-01', 'to': '2026-12-31', 'opening': -50, 'closing': 5000, 'rows': [_entry]}),
      '/branch/stock-ledger': (200, {
        'from': '2026-12-01', 'to': '2026-12-31', 'products': [{'id': 'B19', 'name': '19L bottle'}], 'opening': {'B19': 5}, 'closing': {'B19': 3},
        'rows': [{'ref': 'CS-2', 'type': 'bottleSale', 'note': '2 × 19L bottle', 'other': '', 'date': '2026-12-30', 'createdAt': '2026-12-30T08:00:00Z', 'change': {'B19': -2}, 'balance': {'B19': 3}}],
      }),
      '/handovers/parties': (200, {'cash': [{'id': 'o1', 'name': 'Jamal', 'role': 'OWNER', 'branch': null}], 'accounts': [{'id': 'bank', 'name': 'Bank account'}], 'stock': [{'holder': 'MB', 'name': 'Main branch', 'person': 'Jamal', 'master': true}]}),
      '/handovers': (200, [
        {'id': 'h1', 'ref': 'HO-1', 'kind': 'CASH', 'what': 'PKR 500', 'toAccount': null, 'tid': null, 'from': 'Rider One', 'to': 'Bilal Ahmed', 'mine': false, 'status': 'OPEN', 'reason': null, 'createdAt': '2026-12-30T08:00:00Z', 'ageHours': 30.5, 'overdue': true, 'canAccept': true, 'canCancel': false},
      ]),
      '/branch/close': (200, {
        'date': '2026-12-31', 'closed': false, 'reopenReason': null, 'counts': null, 'lastClosed': {'date': '2026-12-30', 'at': '2026-12-30T16:00:00Z'}, 'cash': {'inHand': 4500, 'inTransit': 500},
        'stock': [{'productId': 'B19', 'name': '19L bottle', 'expected': 3}], 'meter': {'lowest': 900, 'open': 1000, 'sold': 200, 'pct': 5, 'allowed': 10, 'saved': null},
      }),
      '/day-close': (201, {'shortage': 0}),
      '/branch/store': (200, {'items': [{'id': 's1', 'name': 'Water dispenser', 'photoUrl': null, 'pay': 'both', 'cashPrice': 9000, 'points': 500}], 'orders': [{'id': 'x', 'ref': 'SO-1', 'item': 'Dispenser', 'pay': 'cash', 'cash': 9000, 'points': 0, 'customer': 'Ayesha Khan'}]}),
    });
    return s;
  }
}

const _entry = {
  'id': 't1', 'ref': 'CS-9', 'type': 'counterSale', 'note': '2 × R19', 'other': 'Ayesha Khan', 'date': '2026-12-31', 'createdAt': '2026-12-31T09:05:00Z', 'amount': 180, 'paid': 100, 'move': 100, 'balance': 4500, 'locked': false,
  'edit': {'customer': 'CB-000101', 'items': [{'productId': 'R19', 'qty': 2}], 'cash': 100, 'amount': null, 'category': null, 'note': null},
};

/// The phone's location: [permission] now, [answer] when Android asks.
class FakeGps extends GeolocatorPlatform with MockPlatformInterfaceMixin {
  LocationPermission permission, answer;
  FakeGps({this.permission = LocationPermission.whileInUse, this.answer = LocationPermission.whileInUse});
  @override
  Future<LocationPermission> checkPermission() async => permission;
  @override
  Future<LocationPermission> requestPermission() async => permission = answer;
  @override
  Future<bool> isLocationServiceEnabled() async => true;
  @override
  Stream<ServiceStatus> getServiceStatusStream() => const Stream.empty();
  @override
  Stream<Position> getPositionStream({LocationSettings? locationSettings}) =>
      Stream.value(Position(latitude: 24.9, longitude: 67.1, timestamp: DateTime(2026), accuracy: 5, altitude: 0, altitudeAccuracy: 0, heading: 0, headingAccuracy: 0, speed: 0, speedAccuracy: 0));
}
