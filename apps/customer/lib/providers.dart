import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'api/api_client.dart';

Map<String, dynamic> _m(dynamic v) => Map<String, dynamic>.from(v as Map);
List<Map<String, dynamic>> _l(dynamic v) => (v as List).map((x) => Map<String, dynamic>.from(x as Map)).toList();

final homeProvider = FutureProvider.autoDispose((ref) async => _m(await Api.i.get('/me/home')));
final accountProvider = FutureProvider.autoDispose((ref) async => _m(await Api.i.get('/me/account')));
final statementProvider = FutureProvider.autoDispose.family<Map<String, dynamic>, String?>((ref, from) async => _m(await Api.i.get('/me/statement', {if (from != null) 'from': from})));
/// Water bill and deposit in one table (Statement → All), from a date to today. Each transaction is at most two rows.
final combinedStatementProvider = FutureProvider.autoDispose.family<Map<String, dynamic>, String?>((ref, from) async => _m(await Api.i.get('/me/statement/combined', {if (from != null) 'from': from})));
final bottlesProvider = FutureProvider.autoDispose((ref) async => _m(await Api.i.get('/me/bottles')));
final pointsProvider = FutureProvider.autoDispose((ref) async => _m(await Api.i.get('/me/points')));
final alertsProvider = FutureProvider.autoDispose((ref) async => _l(await Api.i.get('/me/alerts')));
final storeItemsProvider = FutureProvider.autoDispose((ref) async => _l(await Api.i.get('/me/store/items')));
final myOrdersProvider = FutureProvider.autoDispose((ref) async => _l(await Api.i.get('/me/store/orders')));

/// Which tab is open (0 Home, 1 Statement, 2 Store, 3 Notifications, 4 Profile) and which statement.
final tabProvider = StateProvider<int>((ref) => 0);
final statementKindProvider = StateProvider<String>((ref) => 'all');

/// Which tab of the Store screen is open: shop | orders.
final shopTabProvider = StateProvider.autoDispose<String>((ref) => 'shop');

/// The My QR code page is open (over whichever tab is selected; choosing a tab closes it).
final qrOpenProvider = StateProvider<bool>((ref) => false);

/// The Off-day deliveries page is open (over Home; choosing a tab closes it).
final offDayOpenProvider = StateProvider<bool>((ref) => false);

void refreshAll(WidgetRef ref) {
  ref.invalidate(homeProvider);
  ref.invalidate(combinedStatementProvider);
  ref.invalidate(accountProvider);
  ref.invalidate(bottlesProvider);
  ref.invalidate(pointsProvider);
  ref.invalidate(alertsProvider);
  ref.invalidate(myOrdersProvider);
}
