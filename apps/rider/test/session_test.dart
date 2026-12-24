import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_rider/api/api_client.dart';
import 'package:cyanbay_rider/api/session.dart';
import 'package:cyanbay_rider/data/outbox.dart';
import 'package:cyanbay_rider/screens/login_screen.dart';
import 'package:cyanbay_rider/main.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// A small server: one valid access token, refresh tokens that work once.
class FakeServer implements HttpClientAdapter {
  String access = 'a0', refresh = 'r0';
  int renewals = 0;
  bool renewOffline = false, renewFault = false, refuse = false;
  final Map<String, (int, Object)> answers = {}; // other answers for a signed-in request
  final List<(String, String?)> served = [];
  void expire() => access = 'expired-$renewals';
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    await Future<void>.delayed(const Duration(milliseconds: 5));
    ResponseBody json(int s, Object d) => ResponseBody.fromString(jsonEncode(d), s, headers: {'content-type': ['application/json']});
    if (o.path == '/auth/refresh') {
      if (renewOffline) throw DioException.connectionError(requestOptions: o, reason: 'no signal');
      if (renewFault) return json(503, {'message': 'Down'});
      if (refuse || o.data['refreshToken'] != refresh) return json(401, {'message': 'Sign in again.'});
      renewals++;
      access = 'a$renewals';
      refresh = 'r$renewals';
      return json(200, {'accessToken': access, 'refreshToken': refresh});
    }
    if (o.headers['Authorization'] != 'Bearer $access') return json(401, {'message': 'Your session has expired. Sign in again.'});
    served.add((o.path, o.data is Map ? o.data['clientId'] as String? : null));
    final (s, d) = answers[o.path] ?? (200, {'ok': true});
    return json(s, d);
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  late FakeServer server;
  late int ended;
  setUp(() async {
    TestWidgetsFlutterBinding.ensureInitialized();
    FlutterSecureStorage.setMockInitialValues({});
    await Session.clear();
    server = FakeServer();
    Api.i.dio.httpClientAdapter = server;
    Api.i.authDio.httpClientAdapter = server;
    await Session.save(access: 'a0', refresh: 'r0', id: 'rider-1');
    ended = 0;
    Session.onEnded = () => ended++;
  });

  test('requests that expire together renew once and all succeed', () async {
    server.expire();
    final r = await Future.wait([for (var i = 0; i < 5; i++) Api.i.get('/x$i')]);
    expect(r.length, 5);
    expect(server.renewals, 1);
    expect(Session.refreshToken, 'r1');
    expect(ended, 0);
  });

  test('no signal or a server fault while renewing keeps the session', () async {
    server.expire();
    server.renewOffline = true;
    await expectLater(Api.i.get('/x'), throwsA(isA<ApiError>().having((e) => e.offline, 'offline', true)));
    server.renewOffline = false;
    server.renewFault = true;
    await expectLater(Api.i.get('/x'), throwsA(isA<ApiError>().having((e) => e.status, 'status', 503)));
    expect(Session.refreshToken, 'r0');
    server.renewFault = false;
    await Api.i.get('/x');
    expect(ended, 0);
  });

  test("an error after renewing is the request's own and keeps the session", () async {
    server.expire();
    server.answers['/bad'] = (400, {'message': 'Not allowed'});
    await expectLater(Api.i.get('/bad'), throwsA(isA<ApiError>().having((e) => e.message, 'message', 'Not allowed')));
    expect(Session.refreshToken, 'r1');
    expect(ended, 0);
  });

  test('a refused session ends once, however many requests were open', () async {
    server.expire();
    server.refuse = true;
    await Future.wait([for (var i = 0; i < 4; i++) expectLater(Api.i.get('/x'), throwsA(isA<ApiError>().having((e) => e.status, 'status', 401)))]);
    expect(ended, 1);
    expect(Session.signedIn, false);
  });

  test('unsent entries: upgraded, kept when the session ends, sent only by the same rider', () async {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfiNoIsolate;
    final path = p.join(await getDatabasesPath(), 'cyanbay_rider.db');
    await deleteDatabase(path);
    // the database of the previous version, with an entry it gave up on and one the server refused
    final old = await openDatabase(path, version: 1, onCreate: (db, _) async {
      await db.execute('CREATE TABLE outbox (client_id TEXT PRIMARY KEY, path TEXT, body TEXT, label TEXT, created_at TEXT, status TEXT, error TEXT)');
      await db.execute('CREATE TABLE cache (k TEXT PRIMARY KEY, v TEXT)');
    });
    for (final (id, err) in [('old-1', 'Sign in first.'), ('old-2', 'The day is closed.')]) {
      await old.insert('outbox', {'client_id': id, 'path': '/deliveries', 'body': jsonEncode({'clientId': id}), 'label': id, 'created_at': '2026-01-01T08:00:00', 'status': 'failed', 'error': err});
    }
    await old.close();

    final box = Outbox.i;
    await box.open();
    expect((box.waiting, box.failed), (1, 1));

    server.expire();
    server.refuse = true;
    expect(await box.submit('/deliveries', {'cash': 100}, 'new'), isNull);
    expect(ended, 1);
    expect(server.served, isEmpty);

    // another rider signs in: nothing of rider 1 is shown or sent
    server.refuse = false;
    server.access = 'b';
    await Session.save(access: 'b', refresh: server.refresh, id: 'rider-2');
    await box.flush();
    expect((box.items.length, box.others), (0, 3));
    expect(server.served, isEmpty);

    // rider 1 is back: both waiting entries go, the refused one stays for him to see
    await Session.clear();
    await Session.save(access: 'b', refresh: server.refresh, id: 'rider-1');
    await box.flush();
    expect(server.served.length, 2);
    expect(server.served.first.$2, 'old-1');
    expect((box.waiting, box.failed, box.others), (0, 1, 0));
    await deleteDatabase(path);
  });

  testWidgets('session ends: back to Sign in with the reason', (tester) async {
    await Session.clear();
    await tester.pumpWidget(const ProviderScope(child: RiderApp()));
    Session.onEnded!();
    await tester.pumpAndSettle();
    expect(find.byType(LoginScreen), findsOneWidget);
    expect(find.textContaining('Your session has ended'), findsOneWidget);
  });
}
