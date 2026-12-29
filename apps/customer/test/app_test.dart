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
import 'package:cyanbay_customer/screens/profile_screen.dart';
import 'package:cyanbay_customer/screens/shell.dart';
import 'package:cyanbay_customer/screens/splash_screen.dart';
import 'package:cyanbay_customer/screens/statement_screen.dart';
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

  testWidgets('home: Water Bill and Deposit beside the wallet balance, no Top up, banner below the statement, quick actions', (tester) async {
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
            'banners': [{'title': 'Shop now', 'text': 'Bottles', 'button': 'store'}], 'offDay': [], 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
          }),
      combinedStatementProvider.overrideWith((ref, from) async => {'closing': {'water': 0, 'deposit': 0, 'total': 0}, 'rows': []}),
      accountProvider.overrideWith((ref) async => {'prices': {'R19': 100, 'OFF': 50}}),
    ], child: const MaterialApp(home: Scaffold(body: HomeScreen()))));
    await tester.pumpAndSettle();
    final wallet = tester.getRect(find.text('Wallet balance')), due = tester.getRect(find.textContaining('Payment due'));
    for (final label in ['Water Bill', 'Deposit']) {
      final box = tester.getRect(find.text(label));
      expect(box.left, greaterThan(wallet.right));
      expect(box.center.dy, inInclusiveRange(wallet.top, due.bottom));
    }
    expect(find.text('Top up'), findsNothing);
    expect(tester.getRect(find.byType(BannerCarousel)).top, greaterThan(tester.getRect(find.textContaining('Nothing yet')).bottom));

    // A narrow phone with large text: nothing overflows and the label stays on one line.
    tester.view.physicalSize = const Size(320, 1400);
    tester.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(tester.getRect(find.text('Statement')).height, lessThan(24));

    final state = ProviderScope.containerOf(tester.element(find.byType(HomeScreen)));
    for (final (label, tab, kind) in [('Shop', 2, 'all'), ('Notifications', 3, 'all'), ('Profile', 4, 'all'), ('Bottles', 1, 'bottles'), ('Points', 1, 'points'), ('Statement', 1, 'all')]) {
      state.read(tabProvider.notifier).state = 0;
      await tester.tap(find.text(label));
      await tester.pump();
      expect((state.read(tabProvider), state.read(statementKindProvider)), (tab, kind), reason: label);
    }

    await tester.tap(find.text('My QR Code'));
    expect(state.read(qrOpenProvider), isTrue);
    await tester.tap(find.text('Payment'));
    await tester.pump();
    expect(find.text('Payment is coming soon.'), findsOneWidget);
    await tester.pumpAndSettle(const Duration(seconds: 5)); // the message closes
    await tester.tap(find.text('Off Day Delivery'));
    await tester.pumpAndSettle();
    expect(find.text('Order delivery'), findsOneWidget);
  });

  testWidgets('home: the wallet card shows the same total, signs and colours as the statement', (tester) async {
    await tester.pumpWidget(ProviderScope(overrides: [
      homeProvider.overrideWith((ref) async => {
            'customer': {'name': 'Ali', 'status': 'ACTIVE'}, 'water': 1200, 'deposit': -500, 'totalToPay': 1200, 'creditLimit': 5000,
            'banners': [], 'offDay': [], 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
          }),
      combinedStatementProvider.overrideWith((ref, from) async => {'closing': {'water': 0, 'deposit': 0, 'total': 0}, 'rows': []}),
    ], child: const MaterialApp(home: Scaffold(body: HomeScreen()))));
    await tester.pumpAndSettle();
    Color? color(String t) => tester.widget<Text>(find.text(t)).style?.color;
    expect(color('- 700'), const Color(CB.red));
    expect(color('- 1,200'), const Color(CB.red));
    expect(find.text('Deposit refund'), findsOneWidget);
    expect(color('+ 500'), const Color(CB.green));
  });

  testWidgets('home: Recent Statement is the end of the full statement', (tester) async {
    tester.view.physicalSize = const Size(600, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Map pay(int n, int water, int? deposit) =>
        {'part': 'cash', 'type': 'payment', 'date': '2026-12-0$n', 'at': null, 'ref': 'TX-$n', 'water': water, 'deposit': deposit, 'sum': water + (deposit ?? 0)};
    await tester.pumpWidget(ProviderScope(overrides: [
      homeProvider.overrideWith((ref) async => {
            'customer': {'name': 'Ali', 'status': 'ACTIVE'}, 'water': 1200, 'deposit': 0, 'totalToPay': 1200, 'creditLimit': 5000,
            'banners': [], 'offDay': [], 'deliveryDays': [1, 4], 'nextDelivery': null, 'blocked': null,
          }),
      combinedStatementProvider.overrideWith((ref, from) async => {
            'closing': {'water': 1200, 'deposit': 0, 'total': 1200},
            'rows': [pay(1, -10, null), pay(2, -20, null), pay(3, -300, -50), pay(4, 400, null)], // oldest first
          }),
    ], child: const MaterialApp(home: Scaffold(body: HomeScreen()))));
    await tester.pumpAndSettle();
    expect(find.textContaining('TX-1'), findsNothing); // only the last 3
    expect(tester.getTopLeft(find.textContaining('TX-2')).dy, lessThan(tester.getTopLeft(find.textContaining('TX-4')).dy));
    expect(find.text('+ 50'), findsOneWidget); // deposit column
    expect(find.text('+ 350'), findsOneWidget); // total column
    final closing = tester.getCenter(find.text('Closing balance')).dy;
    expect(tester.widgetList<Text>(find.text('- 1,200')).length, 4); // wallet total, Water Bill, closing water and total
    expect((tester.getCenter(find.text('- 1,200').last).dy - closing).abs(), lessThan(2));
  });

  testWidgets('statement: the top card shows the closing balance with the same signs and colours', (tester) async {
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
    expect(find.text('Wallet Balance'), findsOneWidget);
    expect(find.textContaining('adds to what you owe'), findsNothing);
    expect(find.text('- 700'), findsNWidgets(2)); // total on the card, closing balance in the table
    expect(color(find.text('- 700').first), const Color(CB.red));
    expect(color(find.text('- 700').last), const Color(CB.red));
    expect(find.text('Deposit refund'), findsOneWidget);
    // water and deposit: once on the card, once below their columns on the closing line
    final closing = tester.getRect(find.text('Closing balance'));
    for (final (value, head, c) in [('- 1,200', 'WATER', CB.red), ('+ 500', 'DEPOSIT', CB.green), ('- 700', 'TOTAL', CB.red)]) {
      expect(find.text(value), findsNWidgets(2));
      expect(color(find.text(value).first), Color(c));
      expect(color(find.text(value).last), Color(c));
      final box = tester.getRect(find.text(value).last);
      expect(box.center.dy, closeTo(closing.center.dy, 2));
      expect(box.right, closeTo(tester.getRect(find.text(head)).right, 1));
    }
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
    expect(box.width, lessThanOrEqualTo((320 - 12) / 5));
    await tester.tap(find.text('Notifications'));
    await tester.pumpAndSettle();
    expect(ProviderScope.containerOf(tester.element(find.byType(Shell))).read(tabProvider), 3);
    expect(find.text('Alerts'), findsNothing);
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
    for (final shown in ['Settings', 'Change password', 'Sign out']) { expect(find.text(shown), findsOneWidget); }
    for (final hidden in ['Help and settings', 'My QR code', 'I paid by JazzCash or bank', 'Report a problem']) { expect(find.text(hidden), findsNothing); }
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
    await tester.tap(find.text('Shop now'));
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
