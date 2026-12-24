import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cyanbay_customer/api/api_client.dart';
import 'package:cyanbay_customer/format.dart';
import 'package:cyanbay_customer/screens/auth_screen.dart';
import 'package:cyanbay_customer/screens/splash_screen.dart';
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
