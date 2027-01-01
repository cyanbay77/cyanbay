import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_customer/api/api_client.dart';
import 'package:cyanbay_customer/config.dart';
import 'package:cyanbay_customer/format.dart';
import 'package:cyanbay_customer/providers.dart';
import 'package:cyanbay_customer/screens/auth_screen.dart';
import 'package:cyanbay_customer/screens/home_screen.dart';
import 'package:cyanbay_customer/screens/offday_screen.dart';
import 'package:cyanbay_customer/screens/profile_screen.dart';
import 'package:cyanbay_customer/screens/shell.dart';
import 'package:cyanbay_customer/screens/splash_screen.dart';
import 'package:cyanbay_customer/screens/statement_screen.dart';
import 'package:cyanbay_customer/widgets/app_header.dart';
import 'package:cyanbay_customer/widgets/banners.dart';
import 'package:cyanbay_customer/widgets/svg_icon.dart';

/// Answers API calls without a network and keeps what was sent.
class FakeApi implements HttpClientAdapter {
  final Map<String, (int, Map<String, dynamic>)> answers;
  final List<(String, dynamic)> calls = [];
  FakeApi(this.answers);
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    calls.add((o.path, o.data));
    final (status, json) = answers[o.path]!;
    return ResponseBody.fromString(jsonEncode(json), status, headers: {'content-type': ['application/json']});
  }
  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('sign in: the eye button shows and hides the password', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: AuthScreen(notice: 'Please sign in again.')));
    bool hidden() => tester.widget<TextField>(find.byType(TextField).at(1)).obscureText;
    await tester.enterText(find.byType(TextField).at(1), 'secret12');
    expect(hidden(), isTrue);
    expect(tester.getSize(find.byType(TextField).at(1)).height, tester.getSize(find.byType(TextField).at(0)).height);

    await tester.ensureVisible(find.byTooltip('Show password'));
    await tester.tap(find.byTooltip('Show password'));
    await tester.pump();
    expect(hidden(), isFalse);
    expect(find.text('secret12'), findsOneWidget);

    await tester.tap(find.byTooltip('Hide password'));
    await tester.pump();
    expect(hidden(), isTrue);
  });

  testWidgets('home: Water Bill and Deposit beside the wallet balance, no Top up or Recent Statement, banner below the next delivery, quick actions', (tester) async {
    // The real fonts: the test font's letters are far wider, so sizes would mean nothing.
    await tester.runAsync(() async {
      final inter = FontLoader('Inter');
      for (final f in ['Regular', 'SemiBold']) { inter.addFont(rootBundle.load('assets/fonts/Inter-$f.ttf')); }
      await inter.load();
      await (FontLoader('SpaceGrotesk')..addFont(rootBundle.load('assets/fonts/SpaceGrotesk-Bold.ttf'))).load();
    });
    tester.view.physicalSize = const Size(390, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(overrides: [
      homeProvider.overrideWith((ref) async => {
            'customer': {'name': 'Ali', 'status': 'ACTIVE'}, 'water': 1200, 'deposit': 0, 'totalToPay': 1200, 'creditLimit': 5000,
            'banners': [{'title': 'Visit Store', 'text': 'Bottles', 'button': 'store'}], 'offDay': [], 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
          }),
      combinedStatementProvider.overrideWith((ref, from) async => {'closing': {'water': 0, 'deposit': 0, 'total': 0}, 'rows': []}),
      accountProvider.overrideWith((ref) async => {'prices': {'R19': 100, 'OFF': 50}}),
    ], child: const MaterialApp(home: Scaffold(body: HomeScreen()))));
    await tester.pumpAndSettle();
    final wallet = tester.getRect(find.text('Wallet balance')), due = tester.getRect(find.text('- 1,200').first);
    expect(find.textContaining('limit'), findsNothing); // the line under the amount
    for (final label in ['Water Bill:', 'Deposit:']) {
      final box = tester.getRect(find.text(label));
      expect(box.left, greaterThan(wallet.right));
      expect(box.center.dy, inInclusiveRange(wallet.top, due.bottom));
    }
    expect(find.text('Top up'), findsNothing);
    expect(find.text('Recent Statement'), findsNothing);
    expect(tester.getRect(find.byType(BannerCarousel)).top, greaterThan(tester.getRect(find.text('Next Regular delivery')).bottom));

    // A narrow phone with large text: nothing overflows and the label stays on one line.
    tester.view.physicalSize = const Size(320, 1400);
    tester.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(tester.getRect(find.text('Off-Day')).height, lessThan(25));
    for (final hidden in ['Statement', 'Notifications', 'Payment']) { expect(find.text(hidden), findsNothing, reason: hidden); }

    final state = ProviderScope.containerOf(tester.element(find.byType(HomeScreen)));
    for (final (label, tab, kind) in [('Store', 2, 'all'), ('Profile', 4, 'all'), ('Bottles', 1, 'bottles'), ('Loyalty points', 1, 'points')]) {
      state.read(tabProvider.notifier).state = 0;
      await tester.tap(find.text(label));
      await tester.pump();
      expect((state.read(tabProvider), state.read(statementKindProvider)), (tab, kind), reason: label);
    }

    await tester.tap(find.text('QR Code'));
    expect(state.read(qrOpenProvider), isTrue);
    await tester.tap(find.text('Off-Day'));
    expect(state.read(offDayOpenProvider), isTrue);
  });

  testWidgets('off-day deliveries: opened from Home, lists the bookings, orders and cancels one', (tester) async {
    tester.view.physicalSize = const Size(600, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Map<String, dynamic> booking(String id, String day, String status) =>
        {'id': id, 'forDate': day, 'qty': 2, 'amount': 300, 'status': status, 'createdAt': '2026-12-01T06:00:00Z', 'canCancel': status == 'BOOKED'};
    var bookings = <Map<String, dynamic>>[];
    final fake = FakeApi({'/me/offday': (201, {}), '/me/offday/b1/cancel': (201, {})});
    Api.i.dio.httpClientAdapter = fake;
    Never offline() => throw ApiError('offline');
    await tester.pumpWidget(ProviderScope(overrides: [
      homeProvider.overrideWith((ref) async => {
            'customer': {'name': 'Ali', 'status': 'ACTIVE'}, 'water': 0, 'deposit': 0, 'creditLimit': 5000,
            'banners': [], 'offDay': bookings, 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
          }),
      accountProvider.overrideWith((ref) async => {'name': 'Ali', 'number': 'C-1', 'phone': '03001234567', 'prices': {'R19': 100, 'OFF': 50}}),
      for (final p in [bottlesProvider, pointsProvider]) p.overrideWith((ref) async => offline()),
      for (final p in [alertsProvider, storeItemsProvider, myOrdersProvider]) p.overrideWith((ref) async => offline()),
      combinedStatementProvider.overrideWith((ref, from) async => offline()),
    ], child: const MaterialApp(home: Shell())));
    await tester.pumpAndSettle();
    final page = find.byType(OffDayScreen);
    Finder on(Finder f) => find.descendant(of: page, matching: f);
    expect(page, findsNothing);
    await tester.tap(find.text('Off-Day'));
    await tester.pumpAndSettle();
    expect(on(find.textContaining('No off-day deliveries booked')), findsOneWidget);
    expect(on(find.text('Off-day delivery rate: PKR 150 per bottle')), findsOneWidget);
    expect(on(find.text('19L bottle PKR 100 + off-day charge PKR 50')), findsOneWidget);
    expect(tester.getTopLeft(on(find.textContaining('Off-day delivery rate'))).dy, greaterThan(tester.getBottomLeft(on(find.text('Off-Day Delivery'))).dy));

    // Order one: it is sent, and the list shows it.
    await tester.tap(on(find.text('Off-Day Delivery')));
    await tester.pumpAndSettle();
    bookings = [booking('b1', '2099-01-06', 'BOOKED'), booking('b2', '2099-01-07', 'DELIVERED')];
    await tester.tap(find.text('Order delivery'));
    await tester.pumpAndSettle();
    expect((fake.calls.last.$1, fake.calls.last.$2['qty']), ('/me/offday', 1));
    expect(on(find.textContaining('2 × 19L')), findsNWidgets(2));
    expect(on(find.text('Delivered')), findsOneWidget);
    expect(on(find.text('Cancel')), findsOneWidget); // only the one not delivered yet

    await tester.tap(on(find.text('Cancel')));
    await tester.pumpAndSettle();
    bookings = [booking('b2', '2099-01-07', 'DELIVERED')];
    await tester.tap(find.text('Yes, cancel it'));
    await tester.pumpAndSettle();
    expect(fake.calls.last.$1, '/me/offday/b1/cancel');
    expect(on(find.textContaining('2 × 19L')), findsOneWidget);

    // The phone's back button, the page's own and any tab close it.
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(page, findsNothing);
    await tester.tap(find.text('Off-Day'));
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Back'));
    await tester.pumpAndSettle();
    expect(page, findsNothing);
    await tester.tap(find.text('Off-Day'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Home'));
    await tester.pumpAndSettle();
    expect(page, findsNothing);

    // Home lists it too (delivered, so it is not the next one); Profile does not.
    expect(find.text('Your bookings'), findsNothing); // the page's title
    expect(find.text('Delivered'), findsOneWidget);
    expect(find.text('2 × 19L · PKR 300'), findsOneWidget);
    await tester.tap(find.text('Profile').last);
    await tester.pumpAndSettle();
    expect(find.text('My details'), findsOneWidget);
    expect(find.text('My off-day delivery requests', skipOffstage: false), findsNothing);
  });

  testWidgets('off-day form: opens above the tab bar, which stays usable; back closes the form, then the page', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.padding = tester.view.viewPadding = const FakeViewPadding(top: 24, bottom: 48); // a phone with on-screen buttons
    addTearDown(() { tester.view.reset(); tester.platformDispatcher.clearAllTestValues(); });
    bool? handlesBack; // what the phone was last told: false would make its back button leave the app
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (c) async {
      if (c.method == 'SystemNavigator.setFrameworkHandlesBack') handlesBack = c.arguments as bool;
      return null;
    });
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
    Never offline() => throw ApiError('offline');
    for (final (size, text) in [(const Size(390, 844), 1.0), (const Size(320, 568), 1.3)]) {
      tester.view.physicalSize = size;
      tester.platformDispatcher.textScaleFactorTestValue = text;
      await tester.pumpWidget(ProviderScope(key: UniqueKey(), overrides: [
        homeProvider.overrideWith((ref) async => {
              'customer': {'name': 'Ali', 'status': 'ACTIVE'}, 'water': 0, 'deposit': 0, 'creditLimit': 5000,
              'banners': [], 'offDay': [], 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
            }),
        accountProvider.overrideWith((ref) async => {'name': 'Ali', 'number': 'C-1', 'phone': '03001234567', 'prices': {'R19': 100, 'OFF': 50}}),
        for (final p in [bottlesProvider, pointsProvider]) p.overrideWith((ref) async => offline()),
        for (final p in [alertsProvider, storeItemsProvider, myOrdersProvider]) p.overrideWith((ref) async => offline()),
        combinedStatementProvider.overrideWith((ref, from) async => offline()),
      ], child: const MaterialApp(home: Shell())));
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed); // the phone is only told while the app is in front
      await tester.pumpAndSettle();
      final state = ProviderScope.containerOf(tester.element(find.byType(Shell)));
      final page = find.byType(OffDayScreen), form = find.byType(BottomSheet);
      Future<void> open() async {
        state.read(offDayOpenProvider.notifier).state = true;
        await tester.pumpAndSettle();
        await tester.tap(find.text('Off-Day Delivery'));
        await tester.pumpAndSettle();
      }

      await open();
      expect(tester.takeException(), isNull);
      final bar = tester.getRect(find.byWidgetPredicate((w) => w is ColoredBox && w.color == const Color(CB.ink)).last);
      expect(bar.bottom, size.height);
      expect(tester.getRect(form).bottom, bar.top);
      expect(tester.getRect(form).top, greaterThanOrEqualTo(24));
      await tester.ensureVisible(find.text('Order delivery')); // a small screen scrolls to it
      await tester.pumpAndSettle();
      expect(find.text('Order delivery').hitTestable(), findsOneWidget);
      expect(tester.getRect(find.text('Order delivery')).bottom, lessThan(bar.top));
      expect(handlesBack, isTrue);

      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(form, findsNothing);
      expect(page, findsOneWidget);
      expect(handlesBack, isTrue);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(page, findsNothing);

      await open();
      await tester.tap(find.text('Statement'));
      await tester.pumpAndSettle();
      expect((form.evaluate().length, page.evaluate().length, state.read(tabProvider)), (0, 0, 1));
    }
  });

  testWidgets('home: the next regular delivery and, below it, the next off-day one, with the dates in line', (tester) async {
    await tester.runAsync(() async {
      final inter = FontLoader('Inter');
      for (final f in ['Regular', 'SemiBold']) { inter.addFont(rootBundle.load('assets/fonts/Inter-$f.ttf')); }
      await inter.load();
    });
    tester.view.physicalSize = const Size(390, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Map<String, dynamic> booking(String id, String day, String status) => {'id': id, 'forDate': day, 'qty': 3, 'amount': 450, 'status': status, 'createdAt': '2026-12-29T06:00:00Z', 'canCancel': false};
    Future<ProviderContainer> show(List<Map<String, dynamic>> offDay, {String status = 'ACTIVE'}) async {
      await tester.pumpWidget(ProviderScope(key: UniqueKey(), overrides: [
        homeProvider.overrideWith((ref) async => {
              'customer': {'name': 'Ali', 'status': status}, 'water': 0, 'deposit': 0, 'creditLimit': 5000,
              'banners': [], 'offDay': offDay, 'deliveryDays': [1, 4], 'nextDelivery': '2099-01-08', 'blocked': null,
            }),
        accountProvider.overrideWith((ref) async => {'prices': {'R19': 100, 'OFF': 50}}),
      ], child: const MaterialApp(home: Scaffold(body: HomeScreen()))));
      await tester.pumpAndSettle();
      return ProviderScope.containerOf(tester.element(find.byType(HomeScreen)));
    }

    var state = await show([booking('b0', '2099-01-01', 'DELIVERED'), booking('b1', '2099-01-02', 'BOOKED'), booking('b2', '2099-01-05', 'BOOKED')]);
    expect(find.text('Every Mon and Thu'), findsOneWidget);
    expect(find.text('Next Off-Day delivery'), findsNothing); // the line under Next Regular delivery
    // only the nearest one still to come
    for (final (t, n) in [('Your bookings', 0), ('Delivered', 0), ('Next Off-Day Delivery', 1), ('Booked', 0), ('3 × 19L · PKR 450', 1)]) { expect(find.text(t), findsNWidgets(n), reason: t); }
    final right = tester.getTopRight(find.text(dayComma('2099-01-08'))).dx;
    for (final (d, n) in [('2099-01-01', 0), ('2099-01-02', 1), ('2099-01-05', 0)]) {
      final f = find.text(dayComma(d));
      expect(f, findsNWidgets(n));
      for (var i = 0; i < n; i++) { expect(tester.getTopRight(f.at(i)).dx, moreOrLessEquals(right, epsilon: 0.5)); }
    }
    await tester.tap(find.text('Next Off-Day Delivery').last);
    expect(state.read(offDayOpenProvider), isTrue);
    state.read(offDayOpenProvider.notifier).state = false;

    state = await show([]);
    expect(find.text('Next Off-Day Delivery'), findsNothing);
    expect(find.text('Next Regular delivery'), findsOneWidget);
    expect(find.text('Order now'), findsNothing);

    await show([], status: 'DEACTIVATED'); // cannot order
    expect(find.text('Next Regular delivery'), findsOneWidget);
    expect(find.text('Order now'), findsNothing);
  });

  testWidgets('home: the next off-day delivery follows Your bookings: only the nearest to come, also after a cancel or coming back to the app', (tester) async {
    tester.view.physicalSize = const Size(600, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    String day(int n) => DateTime.parse('${todayPk()}T00:00:00Z').add(Duration(days: n)).toIso8601String().substring(0, 10);
    Map<String, dynamic> booking(String id, int inDays, int qty, [String status = 'BOOKED']) =>
        {'id': id, 'forDate': day(inDays), 'qty': qty, 'amount': 150 * qty, 'status': status, 'createdAt': '2026-12-01T06:00:00Z', 'canCancel': status == 'BOOKED'};
    // not in order, with one of a past day (the page was loaded before midnight) and one already delivered
    var bookings = [booking('b6', 6, 6), booking('old', -1, 9), booking('b0', 0, 8, 'DELIVERED'), booking('b2', 2, 2)];
    final fake = FakeApi({'/me/offday/b2/cancel': (201, {}), '/me/home': (200, {})});
    Api.i.dio.httpClientAdapter = fake;
    Never offline() => throw ApiError('offline');
    await tester.pumpWidget(ProviderScope(overrides: [
      homeProvider.overrideWith((ref) async => {
            'customer': {'name': 'Ali', 'status': 'ACTIVE'}, 'water': 0, 'deposit': 0, 'creditLimit': 5000,
            'banners': [], 'offDay': bookings, 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
          }),
      accountProvider.overrideWith((ref) async => {'name': 'Ali', 'number': 'C-1', 'phone': '03001234567', 'prices': {'R19': 100, 'OFF': 50}}),
      for (final p in [bottlesProvider, pointsProvider]) p.overrideWith((ref) async => offline()),
      for (final p in [alertsProvider, storeItemsProvider, myOrdersProvider]) p.overrideWith((ref) async => offline()),
      combinedStatementProvider.overrideWith((ref, from) async => offline()),
    ], child: const MaterialApp(home: Shell())));
    await tester.pumpAndSettle();
    void shows(int qty, String date) {
      final next = find.ancestor(of: find.text('Next Off-Day Delivery'), matching: find.byType(InkWell)).first; // one only
      expect(find.descendant(of: next, matching: find.text('$qty × 19L · ${pkr(150 * qty)}')), findsOneWidget);
      expect(find.descendant(of: next, matching: find.text(date)), findsOneWidget);
      expect(find.textContaining(RegExp(r'^\d+ × 19L · PKR')), findsOneWidget);
    }

    shows(2, dayComma(day(2)));
    // It opens Your bookings, where the same one is cancelled: Home goes on to the next.
    await tester.tap(find.text('Next Off-Day Delivery'));
    await tester.pumpAndSettle();
    final page = find.byType(OffDayScreen);
    final line = find.descendant(of: page, matching: find.textContaining('${dayComma(day(2))} · 2 × 19L'));
    expect(line, findsOneWidget);
    await tester.tap(find.descendant(of: page, matching: find.text('Cancel')).last);
    await tester.pumpAndSettle();
    bookings = [booking('b6', 6, 6)];
    await tester.tap(find.text('Yes, cancel it'));
    await tester.pumpAndSettle();
    expect(fake.calls.last.$1, '/me/offday/b2/cancel');
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    shows(6, dayComma(day(6)));

    // Changed elsewhere while the app was in the background.
    Future<void> comeBack() async {
      for (final x in [AppLifecycleState.inactive, AppLifecycleState.resumed]) { tester.binding.handleAppLifecycleStateChanged(x); }
      await tester.pumpAndSettle();
    }
    bookings = [booking('b7', 0, 3), booking('b6', 6, 6)];
    await comeBack();
    shows(3, 'Today');
    fake.answers['/me/home'] = (503, {}); // no server: what was shown stays
    bookings = [];
    await comeBack();
    expect(find.text('Next Off-Day Delivery'), findsOneWidget);
    fake.answers['/me/home'] = (200, {});
    await comeBack();
    expect(find.text('Next Off-Day Delivery'), findsNothing);
  });

  testWidgets('home: the wallet shows the same total and signs as the statement, in colours for the dark header', (tester) async {
    await tester.pumpWidget(ProviderScope(overrides: [
      homeProvider.overrideWith((ref) async => {
            'customer': {'name': 'Ali', 'status': 'ACTIVE'}, 'water': 1200, 'deposit': -500, 'totalToPay': 1200, 'creditLimit': 5000,
            'banners': [], 'offDay': [], 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
          }),
      combinedStatementProvider.overrideWith((ref, from) async => {'closing': {'water': 0, 'deposit': 0, 'total': 0}, 'rows': []}),
    ], child: const MaterialApp(home: Scaffold(body: HomeScreen()))));
    await tester.pumpAndSettle();
    Color? color(String t) => tester.widget<Text>(find.text(t)).style?.color;
    expect(color('- 700'), const Color(CB.headerRed));
    expect(color('- 1,200'), const Color(CB.headerRed));
    expect(find.text('Deposit refund:'), findsOneWidget);
    expect(color('+ 500'), const Color(CB.headerGreen));
  });

  testWidgets('Recent Statement (hidden on Home for now) is the end of the full statement', (tester) async {
    tester.view.physicalSize = const Size(600, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Map pay(int n, int water, int? deposit) =>
        {'part': 'cash', 'type': 'payment', 'date': '2026-12-0$n', 'at': null, 'ref': 'TX-$n', 'water': water, 'deposit': deposit, 'sum': water + (deposit ?? 0)};
    await tester.pumpWidget(ProviderScope(overrides: [
      combinedStatementProvider.overrideWith((ref, from) async => {
            'closing': {'water': 1200, 'deposit': 0, 'total': 1200},
            'rows': [pay(1, -10, null), pay(2, -20, null), pay(3, -300, -50), pay(4, 400, null)], // oldest first
          }),
    ], child: const MaterialApp(home: Scaffold(body: RecentStatement()))));
    await tester.pumpAndSettle();
    expect(find.textContaining('TX-1'), findsNothing); // only the last 3
    expect(tester.getTopLeft(find.textContaining('TX-2')).dy, lessThan(tester.getTopLeft(find.textContaining('TX-4')).dy));
    expect(find.text('+ 50'), findsOneWidget); // deposit column
    expect(find.text('+ 350'), findsOneWidget); // total column
    final closing = tester.getCenter(find.text('Closing balance')).dy;
    expect(tester.widgetList<Text>(find.text('- 1,200')).length, 2); // closing water and total
    expect((tester.getCenter(find.text('- 1,200').last).dy - closing).abs(), lessThan(2));
  });

  testWidgets('statement: the wallet in the header shows the closing balance; no Bottles or Points tabs', (tester) async {
    tester.view.physicalSize = const Size(390, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(overrides: [
      // Home leaves the refund out of its total; the statement takes it off.
      homeProvider.overrideWith((ref) async => {'customer': {'name': 'Ali'}, 'water': 1200, 'deposit': -500, 'totalToPay': 1200}),
      combinedStatementProvider.overrideWith((ref, from) async => {
            'opening': {'water': 0, 'deposit': 0, 'total': 0},
            'closing': {'water': 1200, 'deposit': -500, 'total': 700},
            'rows': [],
          }),
    ], child: const MaterialApp(home: Scaffold(body: StatementScreen()))));
    await tester.pumpAndSettle();
    Color? color(Finder f) => tester.widget<Text>(f).style?.color;
    expect(find.text('Wallet balance'), findsOneWidget);
    for (final hidden in ['All', 'Bottles', 'Points']) { expect(find.text(hidden), findsNothing); }
    expect(find.textContaining('adds to what you owe'), findsNothing);
    expect(find.text('- 700'), findsNWidgets(2)); // total in the wallet, closing balance in the table
    expect(color(find.text('- 700').first), const Color(CB.headerRed));
    expect(color(find.text('- 700').last), const Color(CB.red));
    expect(find.text('Deposit refund:'), findsOneWidget);
    // water and deposit: once in the wallet, once below their columns on the closing line
    final closing = tester.getRect(find.text('Closing balance'));
    for (final (value, head, c, dark) in [('- 1,200', 'WATER', CB.red, CB.headerRed), ('+ 500', 'DEPOSIT', CB.green, CB.headerGreen), ('- 700', 'TOTAL', CB.red, CB.headerRed)]) {
      expect(find.text(value), findsNWidgets(2));
      expect(color(find.text(value).first), Color(dark));
      expect(color(find.text(value).last), Color(c));
      final box = tester.getRect(find.text(value).last);
      expect(box.center.dy, closeTo(closing.center.dy, 2));
      expect(box.right, closeTo(tester.getRect(find.text(head)).right, 1));
    }
  });

  testWidgets('statement: the wallet, filter and table heading stay in place while the lines scroll', (tester) async {
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Future<ProviderContainer> show(Size size) async {
      tester.view.physicalSize = size;
      await tester.pumpWidget(ProviderScope(key: UniqueKey(), overrides: [
        homeProvider.overrideWith((ref) async => {'customer': {'name': 'Ali'}, 'water': 1200, 'deposit': 0}),
        combinedStatementProvider.overrideWith((ref, from) async => {
              'opening': {'water': 0, 'deposit': 0, 'total': 0},
              'closing': {'water': 1200, 'deposit': 0, 'total': 1200},
              'rows': [for (var i = 1; i <= 30; i++) {'part': 'charge', 'type': 'sale', 'date': '2026-12-${'$i'.padLeft(2, '0')}', 'ref': 'TX-$i', 'note': '$i × 19L', 'water': 40, 'deposit': null, 'sum': 40}],
            }),
        bottlesProvider.overrideWith((ref) async => {
              'bottles': 30,
              'rows': [for (var i = 30; i >= 1; i--) {'kind': 'delivery', 'date': '2026-12-${'$i'.padLeft(2, '0')}', 'ref': 'TX-$i', 'bottlesChange': 1, 'bottles': i}],
            }),
      ], child: const MaterialApp(home: Scaffold(body: StatementScreen()))));
      await tester.pumpAndSettle();
      return ProviderScope.containerOf(tester.element(find.byType(StatementScreen)));
    }

    Future<void> scroll() async {
      await tester.fling(find.byType(CustomScrollView), const Offset(0, -3000), 5000);
      await tester.pumpAndSettle();
    }

    var state = await show(const Size(390, 760));
    const fixed = ['Wallet balance', 'Full statement', 'Last 7 days', 'WATER', 'Opening balance'];
    final before = {for (final t in fixed) t: tester.getTopLeft(find.text(t))};
    expect(tester.getTopLeft(find.text('Delivery · 1 × 19L')).dy, greaterThan(before['Opening balance']!.dy));
    await scroll();
    for (final t in fixed) { expect(tester.getTopLeft(find.text(t)), before[t], reason: t); }
    expect(tester.getBottomLeft(find.text('Closing balance')).dy, lessThan(760));
    await tester.tap(find.text('Last 30 days')); // still works, with lines behind it
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(find.text('Last 30 days')).style?.fontWeight, FontWeight.w600);

    state.read(statementKindProvider.notifier).state = 'bottles';
    await tester.pumpAndSettle();
    final start = tester.getTopLeft(find.text('At the start'));
    await scroll();
    expect(tester.getTopLeft(find.text('At the start')), start);

    state = await show(const Size(760, 390)); // on its side: they scroll, to leave room for the lines
    expect(tester.takeException(), isNull);
    await scroll();
    expect(find.text('Opening balance').hitTestable(), findsNothing);
    expect(find.text('Closing balance').hitTestable(), findsOneWidget);
  });

  testWidgets('statement: Bottles and Points show their number in the dark header', (tester) async {
    tester.view.physicalSize = const Size(390, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(overrides: [
      homeProvider.overrideWith((ref) async => {'customer': {'name': 'Ali'}, 'water': 0, 'deposit': 0}),
      bottlesProvider.overrideWith((ref) async => {'bottles': 7, 'rows': []}),
      pointsProvider.overrideWith((ref) async => {'available': 140, 'lines': [], 'expiringSoon': 30, 'expiringOn': '2027-01-15'}),
    ], child: const MaterialApp(home: Scaffold(body: StatementScreen()))));
    final state = ProviderScope.containerOf(tester.element(find.byType(StatementScreen)));
    Finder inHeader(String t) => find.descendant(of: find.byType(AppHeader), matching: find.text(t));
    state.read(statementKindProvider.notifier).state = 'bottles';
    await tester.pumpAndSettle();
    for (final t in ['19L bottles with you', '7']) { expect(inHeader(t), findsOneWidget); }
    expect(find.text('Bottle history'), findsOneWidget);
    expect(find.text('Wallet balance'), findsNothing);
    state.read(statementKindProvider.notifier).state = 'points';
    await tester.pumpAndSettle();
    for (final t in ['Loyalty points free to use', '140', '30 points expire on 15 Jan 2027 — use them in the Store before then.']) { expect(inHeader(t), findsOneWidget); }
    expect(find.text('Loyalty points history'), findsOneWidget);
  });

  testWidgets('tab bar: Notifications fits in its tab on a small phone', (tester) async {
    await tester.runAsync(() async {
      final inter = FontLoader('Inter');
      for (final f in ['Regular', 'SemiBold']) { inter.addFont(rootBundle.load('assets/fonts/Inter-$f.ttf')); }
      await inter.load();
    });
    tester.view.physicalSize = const Size(320, 700);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Never offline() => throw ApiError('offline');
    await tester.pumpWidget(ProviderScope(overrides: [
      for (final p in [homeProvider, accountProvider, bottlesProvider, pointsProvider]) p.overrideWith((ref) async => offline()),
      for (final p in [alertsProvider, storeItemsProvider, myOrdersProvider]) p.overrideWith((ref) async => offline()),
      combinedStatementProvider.overrideWith((ref, from) async => offline()),
    ], child: const MaterialApp(home: Shell())));
    await tester.pumpAndSettle();
    final box = tester.getRect(find.text('Notifications')); // the tab; Home's tiles need the account to load
    expect(box.width, lessThanOrEqualTo((320 - 12) / 4));
    await tester.tap(find.text('Notifications'));
    await tester.pumpAndSettle();
    expect(ProviderScope.containerOf(tester.element(find.byType(Shell))).read(tabProvider), 3);
    // dark like the header: the open tab white on the wallet's panel colour, the others muted
    Text label(String t) => tester.widget<Text>(find.text(t).last);
    expect(label('Notifications').style?.color, Colors.white);
    expect(label('Home').style?.color, const Color(CB.headerMuted));
    expect(tester.widget<Material>(find.ancestor(of: find.text('Notifications').last, matching: find.byType(Material)).first).color, const Color(CB.headerPanel));
    expect(find.text('Alerts'), findsNothing);
  });

  testWidgets('tab bar: Store and Profile open from the tiles; Profile is in the bar only when Home has no tiles', (tester) async {
    tester.view.physicalSize = const Size(600, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Never offline() => throw ApiError('offline');
    Future<ProviderContainer> open(String? status) async {
      await tester.pumpWidget(ProviderScope(key: UniqueKey(), overrides: [
        homeProvider.overrideWith((ref) async => status == null ? offline() : {
              'customer': {'name': 'Ali', 'status': status}, 'water': 0, 'deposit': 0, 'creditLimit': 5000,
              'banners': [], 'offDay': [], 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
            }),
        for (final p in [accountProvider, bottlesProvider, pointsProvider]) p.overrideWith((ref) async => offline()),
        for (final p in [alertsProvider, storeItemsProvider, myOrdersProvider]) p.overrideWith((ref) async => offline()),
        combinedStatementProvider.overrideWith((ref, from) async => offline()),
      ], child: const MaterialApp(home: Shell())));
      await tester.pumpAndSettle();
      return ProviderScope.containerOf(tester.element(find.byType(Shell)));
    }

    final state = await open('ACTIVE');
    for (final (label, tab) in [('Store', 2), ('Profile', 4)]) {
      expect(find.text(label), findsOneWidget); // the tile
      await tester.tap(find.text(label));
      await tester.pumpAndSettle();
      expect(state.read(tabProvider), tab);
      await tester.binding.handlePopRoute(); // the phone's back button returns to Home
      await tester.pumpAndSettle();
      expect(state.read(tabProvider), 0);
    }
    for (final (label, kind) in [('Bottles', 'bottles'), ('Loyalty points', 'points')]) {
      for (final back in [true, false]) {
        await tester.tap(find.text(label));
        await tester.pumpAndSettle();
        expect((state.read(tabProvider), state.read(statementKindProvider)), (1, kind));
        if (back) {
          await tester.binding.handlePopRoute(); // back to Home
          await tester.pumpAndSettle();
          expect(state.read(tabProvider), 0);
        } else {
          await tester.tap(find.text('Statement')); // the tab opens the full statement
          await tester.pumpAndSettle();
          expect((state.read(tabProvider), state.read(statementKindProvider)), (1, 'all'));
          await tester.tap(find.text('Home'));
          await tester.pumpAndSettle();
        }
      }
    }
    for (final status in ['PENDING', null]) {
      final state = await open(status);
      expect(find.text('Store'), findsNothing);
      await tester.tap(find.text('Profile'));
      await tester.pumpAndSettle();
      expect(state.read(tabProvider), 4);
      expect(find.text('Sign out'), findsNWidgets(2)); // in the header and in Settings
    }
  });

  testWidgets('header: Sign out asks first', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: MaterialApp(home: Scaffold(body: AppHeader(name: 'Ali', home: null)))));
    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();
    expect(find.text('Sign out?'), findsOneWidget);
    await tester.tapAt(const Offset(5, 5)); // closed without an answer: still signed in
    await tester.pumpAndSettle();
    expect(find.text('Sign out?'), findsNothing);
    expect(find.byType(AppHeader), findsOneWidget);
  });

  testWidgets('profile: Settings has only Change password and Sign out', (tester) async {
    tester.view.physicalSize = const Size(390, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(overrides: [
      accountProvider.overrideWith((ref) async => {'name': 'Ali', 'number': 'C-1', 'phone': '03001234567', 'address': 'House 1', 'creditLimit': 5000}),
      homeProvider.overrideWith((ref) async => {'customer': {'name': 'Ali'}, 'offDay': []}),
      bottlesProvider.overrideWith((ref) async => {'bottles': 2}),
    ], child: const MaterialApp(home: Scaffold(body: ProfileScreen()))));
    await tester.pumpAndSettle();
    for (final shown in ['Settings', 'Change password']) { expect(find.text(shown), findsOneWidget); }
    expect(find.text('Sign out'), findsNWidgets(2)); // in the header and in Settings
    expect(find.text('Credit limit'), findsOneWidget);
    for (final hidden in ['19L bottles on rent', 'Help and settings', 'My QR code', 'I paid by JazzCash or bank', 'Report a problem']) { expect(find.text(hidden), findsNothing); }
  });

  testWidgets('temporary password: the customer must choose their own', (tester) async {
    final fake = FakeApi({
      '/auth/customer/login': (403, {'error': 'CHANGE_PASSWORD', 'message': 'This is a temporary password.'}),
      '/auth/customer/first-password': (400, {'message': 'Choose a password different from the temporary one.'}),
    });
    Api.i.dio.httpClientAdapter = fake;
    await tester.pumpWidget(const MaterialApp(home: AuthScreen()));
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), '03001234567');
    await tester.enterText(find.byType(TextField).at(1), 'temp2345');
    await tester.ensureVisible(find.text('Sign in'));
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Choose your password'), findsOneWidget);
    Future<void> save(String a, String b) async {
      await tester.enterText(find.byType(TextField).at(0), a);
      await tester.enterText(find.byType(TextField).at(1), b);
      await tester.ensureVisible(find.text('Save and continue'));
      await tester.tap(find.text('Save and continue'));
      await tester.pumpAndSettle();
    }
    await save('my-own-1', 'my-own-2');
    expect(find.text('The two passwords are not the same.'), findsOneWidget);
    expect(fake.calls.length, 1); // nothing sent
    await save('temp2345', 'temp2345');
    expect(fake.calls.last.$1, '/auth/customer/first-password');
    expect(fake.calls.last.$2, {'phone': '03001234567', 'temporaryPassword': 'temp2345', 'newPassword': 'temp2345'});
    expect(find.text('Choose a password different from the temporary one.'), findsOneWidget);
  });

  test('amounts are bold in alerts', () {
    final s = boldAmounts('Paid PKR 1,300 cash · bill PKR 300', const TextStyle());
    final bold = s.children!.where((c) => (c as TextSpan).style?.fontWeight == FontWeight.w700).map((c) => (c as TextSpan).text).toList();
    expect(bold, ['PKR 1,300', 'PKR 300']);
    expect(pkr(-1500), 'PKR 1,500');
  });

  testWidgets('banners: tiles and dots, store button works', (tester) async {
    String? pressed;
    final banners = [
      {'title': 'Free bottle', 'message': 'Order 9, get the 10th free', 'type': 'offer', 'button': 'store'},
      {'title': 'New prices', 'message': 'From 1 Jan', 'type': 'price', 'button': 'none'},
    ];
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: BannerCarousel(banners: banners, onButton: (b) => pressed = b))));
    expect(find.text('Free bottle'), findsOneWidget);
    expect(find.text('OFFER'), findsOneWidget);
    await tester.tap(find.text('Visit Store'));
    expect(pressed, 'store');
    expect(find.bySemanticsLabel('Show message 2 of 2'), findsOneWidget);
    await tester.pumpWidget(const SizedBox()); // dispose the timer
  });

  testWidgets('banner photo: shown on the right; the icon comes back when it cannot be loaded', (tester) async {
    final banners = [{'title': 'With photo', 'message': 'x', 'type': 'offer', 'button': 'none', 'photoUrl': 'http://localhost/uploads/banners/1/a.webp'}];
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: BannerCarousel(banners: banners, onButton: (_) {}))));
    expect(find.byType(Image), findsOneWidget);
    await tester.pumpAndSettle(); // tests have no network: every picture fails
    expect(find.byType(SvgIcon), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('splash shows the brand, then opens the next screen', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: SplashScreen(next: Scaffold(body: Text('Sign in')))));
    expect(find.text('WATER DELIVERY'), findsOneWidget);
    expect(find.text('Sign in'), findsNothing);
    await tester.pump(const Duration(milliseconds: 2000));
    await tester.pumpAndSettle();
    expect(find.text('Sign in'), findsOneWidget);
    expect(find.byType(SplashScreen), findsNothing);
  });
}
