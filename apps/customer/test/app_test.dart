import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_customer/format.dart';
import 'package:cyanbay_customer/widgets/banners.dart';

void main() {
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
    await tester.tap(find.text('Open Store'));
    expect(pressed, 'store');
    expect(find.bySemanticsLabel('Show message 2 of 2'), findsOneWidget);
    await tester.pumpWidget(const SizedBox()); // dispose the timer
  });
}
