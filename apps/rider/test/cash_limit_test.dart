import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_rider/screens/stop_screen.dart';
import 'package:cyanbay_rider/theme.dart';

/// The delivery screen without a network: it works with the figures it was opened with, as with no signal.
void main() {
  Future<void> open(WidgetTester tester, Map<String, dynamic> customer, {Map<String, dynamic>? stop}) async {
    tester.view.physicalSize = const Size(390, 1300);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(MaterialApp(theme: riderTheme(), home: StopScreen(key: UniqueKey(), customer: customer, stop: stop)));
    await tester.pumpAndSettle();
  }

  const base = {'id': '1', 'number': 'CB-000101', 'name': 'Sample Customer', 'phone': '03000000001', 'status': 'ACTIVE'};
  const known = {...base, 'overpayLimit': 5000, 'prices': {'R19': 100, 'R13': 80, 'OFF': 50, 'DEP': 1000}};
  final note = find.textContaining('At most');

  testWidgets('cash: at most the total due with this delivery plus the extra allowed; more is not saved', (tester) async {
    await open(tester, {...known, 'waterBalance': 300, 'depositDue': 0});
    await tester.enterText(find.byType(TextField), '5300');
    await tester.pump();
    expect(note, findsNothing);
    await tester.enterText(find.byType(TextField), '5,301');
    await tester.pump();
    expect(find.text('At most PKR 5,300 can be taken: the total due plus PKR 5,000.'), findsOneWidget);
    await tester.tap(find.text('Save'));
    await tester.pump();
    expect(find.textContaining('Save for'), findsNothing); // never asked to save
    expect(note, findsNWidgets(2)); // the note and the message
    await tester.pump(const Duration(seconds: 1)); // the message has come in
    await tester.pump(const Duration(seconds: 6)); // and its time is over
    await tester.pumpAndSettle();
    expect(note, findsOneWidget);

    // one bottle given and kept: 100 water + 1,000 deposit more may be taken
    await tester.tap(find.byTooltip('One more').first);
    await tester.pump();
    expect(note, findsNothing);
    await tester.enterText(find.byType(TextField), '6401');
    await tester.pump();
    expect(find.text('At most PKR 6,400 can be taken: the total due plus PKR 5,000.'), findsOneWidget);
    // its empty came back: no deposit
    await tester.tap(find.byTooltip('One more').at(1));
    await tester.pump();
    expect(find.text('At most PKR 5,400 can be taken: the total due plus PKR 5,000.'), findsOneWidget);
  });

  testWidgets('cash limit: the balances of the route are used, an advance does not lower it, off-day bottles cost more', (tester) async {
    await open(tester, known, stop: {'waterBalance': -700, 'depositDue': 2000, 'status': 'pending'});
    await tester.enterText(find.byType(TextField), '7001');
    await tester.pump();
    expect(find.text('At most PKR 7,000 can be taken: the total due plus PKR 5,000.'), findsOneWidget);

    await open(tester, known, stop: {'waterBalance': 0, 'depositDue': 0, 'status': 'pending', 'offDay': {'id': 'b', 'ref': 'OD-1', 'qty': 2}});
    await tester.enterText(find.byType(TextField), '9000');
    await tester.pump();
    expect(find.text('At most PKR 7,300 can be taken: the total due plus PKR 5,000.'), findsOneWidget); // 2 × (100 + 50) + 2 × 1,000
  });

  testWidgets('cash limit: without the figures (older route on the phone) the server decides', (tester) async {
    await open(tester, base);
    await tester.enterText(find.byType(TextField), '90000');
    await tester.pump();
    expect(note, findsNothing);
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Save for Sample Customer?'), findsOneWidget);
  });
}
