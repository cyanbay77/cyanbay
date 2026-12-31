import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_rider/api/api_client.dart';
import 'package:cyanbay_rider/api/session.dart';
import 'package:cyanbay_rider/data/providers.dart';
import 'package:cyanbay_rider/format.dart';
import 'package:cyanbay_rider/screens/find_customer_screen.dart';
import 'package:cyanbay_rider/screens/my_cash_screen.dart';
import 'package:cyanbay_rider/screens/tomorrow_screen.dart';
import 'package:cyanbay_rider/theme.dart';

/// Answers API calls without a network and keeps what was asked.
class FakeApi implements HttpClientAdapter {
  final Map<String, Object> answers;
  final List<RequestOptions> calls = [];
  FakeApi(this.answers);
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    calls.add(o);
    final a = answers[o.path];
    if (a == null) throw DioException.connectionError(requestOptions: o, reason: 'offline');
    return ResponseBody.fromString(jsonEncode(a), 200, headers: {'content-type': ['application/json']});
  }
  @override
  void close({bool force = false}) {}
}

Map<String, Object> answers() => {
      '/customers': {
        'total': 3,
        'rows': [
          {'id': '1', 'number': 'CB-000101', 'name': 'Sample Customer', 'phone': '03000000001', 'address': 'House 12, Street 4', 'status': 'ACTIVE', 'area': {'name': 'Model Colony'}},
          {'id': '2', 'number': 'CB-000102', 'name': 'Sample Closed', 'phone': '03000000002', 'address': null, 'status': 'DEACTIVATED', 'area': {'name': 'Model Colony'}},
          {'id': '3', 'number': 'CB-000103', 'name': 'Sample Waiting', 'phone': '03000000003', 'address': null, 'status': 'PENDING', 'area': null},
        ],
      },
      '/customers/by-number/CB-000101': {'id': '1', 'number': 'CB-000101', 'name': 'Sample Customer', 'phone': '03000000001', 'address': 'House 12, Street 4', 'status': 'ACTIVE', 'area': 'Model Colony', 'creditLimit': 5000, 'prices': {'R19': 100}, 'waterBalance': 300, 'bottles': 2, 'depositDue': 0},
      '/ledger/accounts/cash:r1': {
        'opening': 500, 'closing': 1700, 'transit': 1000,
        'rows': [ // newest first
          {'ref': 'HO-7', 'type': 'handover', 'postingDate': '2026-12-30', 'createdAt': '2026-12-30T09:00:00Z', 'debit': 0, 'credit': 800, 'balance': 1700, 'counterparty': 'Sample Admin'},
          {'ref': 'TX-9', 'type': 'sale', 'postingDate': '2026-12-30', 'createdAt': '2026-12-30T06:00:00Z', 'debit': 2000, 'credit': 0, 'balance': 2500, 'counterparty': 'Sample Customer · CB-000101'},
        ],
      },
      '/rider/route': {
        'stops': [
          {'customer': {'name': 'Sample Customer', 'number': 'CB-000101', 'address': 'House 12, Street 4', 'area': 'Model Colony'}, 'kind': 'planned', 'offDay': null, 'bottles': 2, 'waterBalance': 300},
          {'customer': {'name': 'Sample Office', 'number': 'CB-000140', 'address': 'Plot 8', 'area': 'Model Colony'}, 'kind': 'offday', 'offDay': {'qty': 3}, 'bottles': 4, 'waterBalance': 0},
        ],
      },
    };

/// The screens' tiles are hidden on Home for now, so each is opened from a plain page, which keeps what it returns.
const screens = <String, Widget>{'Find customer': FindCustomerScreen(), 'My cash': MyCashScreen(), "Tomorrow's route": TomorrowScreen()};
String? returned;
Widget opener(Widget screen) => ProviderScope(overrides: [
      routeProvider.overrideWith((ref) async => {'stops': []}),
      summaryProvider.overrideWith((ref) async => {'cashWithMe': 1700, 'deliveries': 4, 'bottles19Given': 9, 'empties19Back': 8}),
    ], child: MaterialApp(debugShowCheckedModeBanner: false, theme: riderTheme(), home: Builder(builder: (c) => TextButton(
        onPressed: () async => returned = await Navigator.push<String>(c, MaterialPageRoute(builder: (_) => screen)), child: const Text('open')))));

void main() {
  late FakeApi api;
  setUp(() {
    api = FakeApi(answers());
    Api.i.dio.httpClientAdapter = api;
    Session.userId = 'r1';
  });
  tearDown(() => Session.userId = null);

  void size(WidgetTester t, double w, [double text = 1]) {
    t.view.physicalSize = Size(w, 900);
    t.view.devicePixelRatio = 1;
    t.platformDispatcher.textScaleFactorTestValue = text;
    addTearDown(() { t.view.reset(); t.platformDispatcher.clearAllTestValues(); });
  }

  Future<void> open(WidgetTester t, String tile) async {
    returned = null;
    await t.pumpWidget(opener(screens[tile]!));
    await t.tap(find.text('open'));
    await t.pumpAndSettle();
  }

  testWidgets('Find customer: searches while typing, leaves out unapproved ones, returns the customer', (t) async {
    size(t, 390);
    await open(t, 'Find customer');
    await t.enterText(find.byType(TextField), 'S');
    await t.pump(const Duration(seconds: 1));
    expect(api.calls, isEmpty); // too short
    await t.enterText(find.byType(TextField), 'Sam');
    await t.enterText(find.byType(TextField), 'Sample');
    await t.pump(const Duration(milliseconds: 500));
    await t.pumpAndSettle();
    expect([for (final c in api.calls) c.queryParameters['q']], ['Sample']); // one request, for the last text
    expect(find.text('Sample Closed'), findsOneWidget);
    expect(find.text('Sample Waiting'), findsNothing);
    await t.tap(find.text('Sample Customer'));
    await t.pumpAndSettle();
    expect(returned, startsWith('CB-'));
    expect(api.calls.every((c) => c.method == 'GET'), isTrue);
  });

  testWidgets('My cash: balance, entries and the period', (t) async {
    size(t, 390);
    await open(t, 'My cash');
    expect(api.calls.single.queryParameters, {'from': dayPk(), 'to': dayPk()});
    for (final x in ['PKR 1,700', 'PKR 1,000 handed over, waiting to be accepted', '− PKR 800', '+ PKR 2,000', 'Handed over', 'PKR 500']) { expect(find.text(x), findsOneWidget, reason: x); }
    await t.tap(find.text('Last 7 days'));
    await t.pumpAndSettle();
    expect(api.calls.last.queryParameters, {'from': dayPk(-6), 'to': dayPk()});
  });

  testWidgets("Tomorrow's route: asks for tomorrow and adds up the load", (t) async {
    size(t, 390);
    await open(t, "Tomorrow's route");
    expect(api.calls.single.queryParameters, {'date': dayPk(1)});
    expect(find.text('2 customers'), findsOneWidget);
    expect(find.text('6 × 19L bottles with them · 3 × 19L booked off-day'), findsOneWidget);
    expect(find.text('Off-day booking: 3 × 19L'), findsOneWidget);
  });

  testWidgets('no signal: each screen says so', (t) async {
    size(t, 390);
    api.answers.clear();
    for (final tile in ['My cash', "Tomorrow's route"]) {
      await open(t, tile);
      expect(find.textContaining('No signal.'), findsOneWidget);
      await t.pumpWidget(const SizedBox());
    }
    await open(t, 'Find customer');
    await t.enterText(find.byType(TextField), 'Sample');
    await t.pump(const Duration(milliseconds: 500));
    await t.pumpAndSettle();
    expect(find.textContaining('No signal.'), findsOneWidget);
  });

  testWidgets('a small phone with large text: nothing overflows', (t) async {
    size(t, 320, 1.3);
    for (final tile in ['Find customer', 'My cash', "Tomorrow's route"]) {
      await open(t, tile);
      if (tile == 'Find customer') {
        await t.enterText(find.byType(TextField), 'Sample');
        await t.pump(const Duration(milliseconds: 500));
        await t.pumpAndSettle();
      }
      expect(t.takeException(), isNull, reason: tile);
      await t.pumpWidget(const SizedBox());
    }
  });
}
