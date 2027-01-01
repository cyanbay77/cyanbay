import 'package:cyanbay_branch/api/api_client.dart';
import 'package:cyanbay_branch/api/session.dart';
import 'package:cyanbay_branch/auth.dart';
import 'package:cyanbay_branch/location.dart';
import 'package:cyanbay_branch/main.dart';
import 'package:cyanbay_branch/screens/shell.dart';
import 'package:cyanbay_branch/screens/sign_in_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'fake_server.dart';

Future<FakeServer> open(WidgetTester t, {bool signedIn = true, FakeGps? gps, double textScale = 1}) async {
  // a small phone
  t.view.physicalSize = const Size(360, 640);
  t.view.devicePixelRatio = 1;
  t.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(t.view.reset);
  addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
  GeolocatorPlatform.instance = gps ?? FakeGps();
  // real time: the first answers do not wait for a frame
  final s = (await t.runAsync(() async {
    final s = await FakeServer.start(signedIn: signedIn);
    await Auth.i.start();
    return s;
  }))!;
  await t.pumpWidget(const ProviderScope(child: BranchApp()));
  await t.pumpAndSettle();
  return s;
}

/// Takes the app down, so no timer is left running.
Future<void> shut(WidgetTester t) async {
  await t.pumpWidget(const SizedBox());
  await BranchLocation.i.stop();
  await t.pump(const Duration(seconds: 25));
}

Future<void> press(WidgetTester t, String text) async {
  await t.ensureVisible(find.text(text).last);
  await t.pumpAndSettle();
  await t.tap(find.text(text).last);
  await t.pumpAndSettle();
}

Finder box(String hint) => find.byWidgetPredicate((w) => w is TextField && w.decoration?.hintText == hint);

void main() {
  testWidgets('sign-in: other roles are refused and signed out again; a rep gets in', (t) async {
    final s = await open(t, signedIn: false);
    expect(find.byType(SignInScreen), findsOneWidget);
    s.answers['/auth/staff/login'] = (200, {'accessToken': 'a0', 'refreshToken': 'r0', 'user': {'role': 'RIDER', 'branchId': null}});
    await t.enterText(box('03xx xxxxxxx'), '03001112222');
    await t.enterText(box('Your password'), 'secret');
    await press(t, 'Sign in');
    expect(find.text('Only branch reps sign in here.'), findsOneWidget);
    expect(s.lastTo('/auth/logout'), {'refreshToken': 'r0'});
    expect(Session.signedIn, false);
    s.answers['/auth/staff/login'] = (200, {'accessToken': 'a0', 'refreshToken': 'r0', 'user': {'role': 'BRANCH_REP', 'branchId': 'B1'}});
    await press(t, 'Sign in');
    expect(find.byType(Shell), findsOneWidget);
    expect(find.text('PKR 4,500'), findsOneWidget);
    expect(s.lastTo('/branch/location')['status'], 'ON');
    await shut(t);
  });

  testWidgets('first sign-in: SMS code, then a new password', (t) async {
    final s = await open(t, signedIn: false);
    s.answers['/auth/staff/login'] = (403, {'message': 'Set a password with an SMS code.', 'error': 'SET_PASSWORD'});
    await t.enterText(box('03xx xxxxxxx'), '03001112222');
    await t.enterText(box('Your password'), 'x');
    await press(t, 'Sign in');
    expect(s.lastTo('/auth/otp/request')['phone'], '03001112222');
    expect(find.text('Set password and sign in'), findsOneWidget);
    await shut(t);
  });

  for (final scale in [1.0, 1.5]) {
    testWidgets('every screen opens and fits a small phone (text × $scale)', (t) async {
      await open(t, textScale: scale);
      for (final (name, seen) in [("Today's entries", 'Counter sale · 2 × 19L refill · paid 100 cash'), ('My ledger', 'PKR −50'), ('Handover', 'Overdue · waiting 30 h'), ('Close day', 'Close day and lock')]) {
        await press(t, 'Actions');
        await press(t, name);
        expect(find.text(seen), findsOneWidget, reason: name);
        if (name == 'My ledger') {
          await press(t, 'Inventory ledger');
          expect(find.text('5 bottles'), findsOneWidget);
          expect(find.text('3 bottles'), findsOneWidget);
        }
      }
      await press(t, 'Store');
      expect(find.text('Water dispenser'), findsOneWidget);
      for (final f in ['Water refill', 'Sell', 'Collect cash', 'Rent out bottle', 'Receive bottle back', 'Cash give', 'Expense']) {
        await press(t, 'Home');
        await press(t, f);
        expect(find.byTooltip('Back to Home'), findsOneWidget, reason: f);
      }
      await t.binding.handlePopRoute();
      await t.pumpAndSettle();
      expect(find.text('New transaction'), findsOneWidget);
      await shut(t);
    });
  }

  testWidgets('a sale to a customer is posted once with his own price', (t) async {
    final s = await open(t);
    await press(t, 'Water refill');
    await t.enterText(box('Walk-in customer'), 'aye');
    await t.pump(const Duration(milliseconds: 400));
    await t.pumpAndSettle();
    await press(t, 'Ayesha Khan · CB-000101 · 03001234567');
    await press(t, '+');
    await press(t, '+');
    s.answers['/branch/counter-sales'] = (500, {'message': 'Try later.'});
    await press(t, 'Post water refill · PKR 180');
    expect(find.text('Try later.'), findsOneWidget);
    final first = s.lastTo('/branch/counter-sales')['clientId'];
    s.answers['/branch/counter-sales'] = (201, {'ref': 'CS-1', 'duplicate': false});
    await press(t, 'Post water refill · PKR 180');
    expect(s.lastTo('/branch/counter-sales'), {'customerId': 'c1', 'items': [{'productId': 'R19', 'qty': 2}], 'cash': 180, 'bill': 180, 'clientId': first});
    expect(find.text('CS-1 posted: PKR 180 water refill for Ayesha Khan.'), findsOneWidget);
    expect(find.text('New transaction'), findsOneWidget);
    await shut(t);
  });

  testWidgets('a walk-in refill takes the full cash unless unticked', (t) async {
    final s = await open(t);
    await press(t, 'Water refill');
    await press(t, '+');
    expect(find.text('Amount (PKR)'), findsNothing);
    await press(t, 'Full cash received');
    expect(find.text('Walk-in sales are cash only. Collect PKR 100.'), findsOneWidget);
    await t.enterText(find.byType(TextField).last, '100');
    await t.pumpAndSettle();
    await press(t, 'Post water refill · PKR 100');
    final b = s.lastTo('/branch/counter-sales');
    expect((b['cash'], b['bill'], b.containsKey('customerId')), (100, 100, false));
    await shut(t);
  });

  for (final scale in [1.0, 1.5]) {
    testWidgets('open litres: the charge can be rounded, and starts again with other litres (text × $scale)', (t) async {
      final s = await open(t, textScale: scale);
      await press(t, 'Water refill');
      expect(find.text('Charge (PKR)'), findsNothing);
      await t.enterText(box('0'), '24');
      await t.pumpAndSettle();
      expect(find.text('Open litres can be charged PKR 10 more or less, from PKR 86 to PKR 106.'), findsOneWidget);
      await t.enterText(box('96'), '107');
      await t.pumpAndSettle();
      expect(find.text('The refill amount can be PKR 86 to PKR 106.'), findsOneWidget);
      await t.enterText(box('96'), '100');
      await t.pumpAndSettle();
      expect(find.text('Post water refill · PKR 100'), findsOneWidget);
      await t.enterText(box('0'), '25');
      await t.pumpAndSettle();
      expect(find.text('Post water refill · PKR 100'), findsOneWidget); // 25 × 4, no longer the typed charge
      expect(t.widget<TextField>(box('100')).controller!.text, '');
      await t.enterText(box('100'), '95');
      await t.pumpAndSettle();
      await press(t, 'Post water refill · PKR 95');
      final b = s.lastTo('/branch/counter-sales');
      expect((b['cash'], b['bill']), (95, 95));
      expect(b['items'], [{'productId': 'OPEN', 'qty': 25}]);
      await shut(t);
    });
  }

  testWidgets('correcting a refill keeps its charge and full cash', (t) async {
    final s = await open(t);
    s.answers['/branch/entries'] = (200, {'opening': 0, 'salesToday': 100, 'count': 1, 'rows': [
      {
        'id': 't2', 'ref': 'CS-8', 'type': 'counterSale', 'note': '24 × OPEN', 'other': 'Walk-in', 'date': '2026-12-31', 'createdAt': '2026-12-31T09:05:00Z', 'amount': 100, 'paid': 100, 'move': 100, 'balance': 4500, 'locked': false,
        'edit': {'customer': null, 'items': [{'productId': 'OPEN', 'qty': 24}], 'cash': 100, 'bill': 100, 'amount': 100, 'category': null, 'note': null},
      },
    ]});
    s.answers['/branch/entries/t2'] = (200, {'ref': 'CS-8'});
    await press(t, 'Actions');
    await press(t, "Today's entries");
    await press(t, 'Edit');
    expect(t.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, true);
    await press(t, 'Save changes');
    expect(s.lastTo('/branch/entries/t2'), {'customerId': null, 'items': [{'productId': 'OPEN', 'qty': 24}], 'cash': 100, 'bill': 100});
    await shut(t);
  });

  testWidgets('an entry is corrected in its own form', (t) async {
    final s = await open(t);
    s.answers['/branch/entries/t1'] = (200, {'ref': 'CS-9'});
    await press(t, 'Actions');
    await press(t, "Today's entries");
    await press(t, 'Edit');
    await press(t, '+');
    await press(t, 'Save changes');
    expect(s.sent.last.$1, 'PATCH');
    expect(s.lastTo('/branch/entries/t1'), {'customerId': 'c1', 'items': [{'productId': 'R19', 'qty': 3}], 'cash': 100, 'bill': 270});
    await shut(t);
  });

  testWidgets('closing the day sends what was counted, after a question', (t) async {
    final s = await open(t);
    await press(t, 'Actions');
    await press(t, 'Close day');
    await t.enterText(box('4500'), '4400');
    await t.enterText(box('1200'), '1250');
    await t.pumpAndSettle();
    expect(find.text('Over limit'), findsOneWidget);
    await t.enterText(box('e.g. pipe leak at the filling point'), 'Pipe leak');
    await t.pumpAndSettle();
    await press(t, 'Close day and lock');
    expect(s.sent.any((x) => x.$2 == '/day-close'), false);
    await press(t, 'Close day and lock');
    expect(s.lastTo('/day-close')['counts'], {'cash': 4400, 'stock': {'B19': 3}, 'meter': 1250, 'meterReason': 'Pipe leak'});
    await shut(t);
  });

  testWidgets('cash handover', (t) async {
    final s = await open(t);
    s.answers['/handovers'] = (200, []);
    await press(t, 'Actions');
    await press(t, 'Handover');
    await press(t, 'Post handover');
    expect(find.text('Select who receives.'), findsOneWidget);
    await press(t, 'Select who receives');
    await press(t, 'Bank account');
    await t.enterText(find.byType(TextField).at(0), '700');
    await t.enterText(find.byType(TextField).at(1), 'DEP-77');
    s.answers['/handovers'] = (201, {'ref': 'HO-2', 'amount': 700});
    await press(t, 'Post handover');
    final b = s.lastTo('/handovers');
    expect((b['kind'], b['amount'], b['toAccount'], b['tid'], b['toUserId']), ('CASH', 700, 'bank', 'DEP-77', null));
    await shut(t);
  });

  testWidgets('sign-out tells the server and forgets the session', (t) async {
    final s = await open(t);
    await press(t, 'Sign out');
    expect(find.byType(SignInScreen), findsOneWidget);
    expect(s.lastTo('/branch/location')['status'], 'OFF');
    expect(s.lastTo('/auth/logout'), {'refreshToken': 'r0'});
    expect(Session.signedIn, false);
    await shut(t);
  });

  testWidgets('blocked location covers the app until it is allowed', (t) async {
    final gps = FakeGps(permission: LocationPermission.denied, answer: LocationPermission.denied);
    final s = await open(t, gps: gps);
    await press(t, 'Allow location');
    expect(find.text('Location is needed'), findsOneWidget);
    expect(s.lastTo('/branch/location'), {'status': 'BLOCKED'});
    gps.answer = LocationPermission.whileInUse;
    await press(t, 'Try again');
    await press(t, 'Allow location');
    expect(find.text('Location shared'), findsOneWidget);
    expect(s.lastTo('/branch/location')['status'], 'ON');
    await shut(t);
  });

  testWidgets('the session: renewed once, kept without a signal, ended when refused', (t) async {
    final s = await open(t);
    s.access = 'expired';
    await t.runAsync(() => Future.wait([for (var i = 0; i < 4; i++) Api.i.get('/x$i')]));
    expect(s.renewals, 1);
    s.offline = true;
    await t.runAsync(Auth.i.load);
    await t.pumpAndSettle();
    expect(find.text("Data didn't load"), findsOneWidget);
    expect(Session.signedIn, true);
    s.offline = false;
    s.access = 'expired';
    s.refuse = true;
    await t.runAsync(Auth.i.load);
    await t.pumpAndSettle();
    expect(Session.signedIn, false);
    expect(find.byType(SignInScreen), findsOneWidget);
    expect(find.textContaining('Your session has ended'), findsOneWidget);
    await shut(t);
  });
}
