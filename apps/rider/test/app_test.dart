import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_rider/format.dart';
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
