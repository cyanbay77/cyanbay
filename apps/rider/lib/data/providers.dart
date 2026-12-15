import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import 'outbox.dart';

/// Today's route. Falls back to the last copy on the phone when there is no signal.
final routeProvider = FutureProvider.autoDispose<Map<String, dynamic>>((ref) async {
  try {
    final r = Map<String, dynamic>.from(await Api.i.get('/rider/route'));
    await Outbox.i.cachePut('route', r);
    return r;
  } on ApiError catch (e) {
    if (!e.offline) rethrow;
    final c = await Outbox.i.cacheGet('route');
    if (c == null) rethrow;
    return {...Map<String, dynamic>.from(c), 'offline': true};
  }
});

final summaryProvider = FutureProvider.autoDispose<Map<String, dynamic>>((ref) async => Map<String, dynamic>.from(await Api.i.get('/rider/summary')));
