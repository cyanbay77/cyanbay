import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_customer/api/api_client.dart';
import 'package:cyanbay_customer/api/session.dart';
import 'package:cyanbay_customer/main.dart';
import 'package:cyanbay_customer/providers.dart';
import 'package:cyanbay_customer/screens/profile_screen.dart';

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
    await Session.save(access: 'a0', refresh: 'r0');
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

  testWidgets('session ends: back to Sign in with the reason', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: CustomerApp()));
    await tester.runAsync(Session.end);
    await tester.pumpAndSettle();
    expect(find.text('Your session has ended. Please sign in again.'), findsOneWidget);
    expect(find.text('Sign in'), findsOneWidget);
  });

  testWidgets('profile that cannot load still has Sign out and Try again', (tester) async {
    var tries = 0;
    await tester.pumpWidget(ProviderScope(
      overrides: [
        accountProvider.overrideWith((ref) async { tries++; throw ApiError('No internet connection. Please try again.', offline: true); }),
        homeProvider.overrideWith((ref) async => throw ApiError('x')),
        bottlesProvider.overrideWith((ref) async => throw ApiError('x')),
      ],
      child: const MaterialApp(home: Scaffold(body: ProfileScreen())),
    ));
    expect(find.text('Sign out'), findsNWidgets(2)); // in the header and in Settings, while loading
    await tester.pumpAndSettle();
    expect(find.text('Sign out'), findsNWidgets(2));
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(tries, 2);
  });
}
