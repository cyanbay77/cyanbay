import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_rider/theme.dart';
import 'package:cyanbay_rider/screens/home_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:cyanbay_rider/data/providers.dart';
import 'package:cyanbay_rider/format.dart';
import 'package:cyanbay_rider/screens/login_screen.dart';
import 'package:cyanbay_rider/widgets/counter.dart';

void main() {
  test('money and balance texts', () {
    expect(pkr(1250), 'PKR 1,250');
    expect(waterText(300), 'Owes PKR 300');
    expect(waterText(-200), 'Advance PKR 200');
    expect(waterText(0), 'Settled');
    expect(depositText(1000), 'Deposit due PKR 1,000');
    expect(depositText(-500), 'Refundable PKR 500');
  });

  testWidgets('sign in: the eye button shows and hides the password', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));
    bool hidden() => tester.widget<TextField>(find.byType(TextField).at(1)).obscureText;
    await tester.enterText(find.byType(TextField).at(1), 'secret12');
    expect(hidden(), isTrue);
    await tester.tap(find.byTooltip('Show password'));
    await tester.pump();
    expect(hidden(), isFalse);
    expect(find.text('secret12'), findsOneWidget);
    await tester.tap(find.byTooltip('Hide password'));
    await tester.pump();
    expect(hidden(), isTrue);
  });

  testWidgets('home: two quick actions in a row, Hand over cash below them over the full width, no Type number or New Actions', (tester) async {
    tester.view.physicalSize = const Size(390, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(overrides: [
      routeProvider.overrideWith((ref) async => {'stops': []}),
      summaryProvider.overrideWith((ref) async => {'cashWithMe': 0, 'deliveries': 0, 'bottles19Given': 0, 'empties19Back': 0}),
    ], child: MaterialApp(theme: riderTheme(), home: const HomeScreen())));
    await tester.pumpAndSettle();
    for (final hidden in ['Type number', 'New Actions', 'Find customer', 'My cash', "Tomorrow's route"]) { expect(find.text(hidden), findsNothing); }
    Rect box(String t) => tester.getRect(find.ancestor(of: find.text(t), matching: find.byType(OutlinedButton)));
    final scan = box('Scan QR code'), noQr = box('No QR code'), cash = box('Hand over cash');
    expect(scan.top, noQr.top);
    expect(cash.top, greaterThanOrEqualTo(scan.bottom));
    expect((cash.left, cash.right), (scan.left, noQr.right));
    expect(tester.takeException(), isNull);
  });

  testWidgets('bottle counter goes up and down, not below zero', (tester) async {
    var v = 0;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: StatefulBuilder(builder: (c, set) => Counter(label: '19L filled given', value: v, onChanged: (n) => set(() => v = n))))));
    expect(find.text('0'), findsOneWidget);
    await tester.tap(find.byTooltip('One more'));
    await tester.pump();
    expect(find.text('1'), findsOneWidget);
    await tester.tap(find.byTooltip('One less'));
    await tester.tap(find.byTooltip('One less'));
    await tester.pump();
    expect(v, 0);
  });
}
