import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_customer/format.dart';
import 'package:cyanbay_customer/screens/splash_screen.dart';
import 'package:cyanbay_customer/widgets/banners.dart';
import 'package:cyanbay_customer/widgets/svg_icon.dart';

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
