import 'package:dio/dio.dart';
import '../config.dart';
import 'session.dart';

/// A readable error for the rep: the API's message, or "no signal".
class ApiError implements Exception {
  final String message;
  final int? status;
  final bool offline;

  /// The API's name for the error, e.g. SET_PASSWORD.
  final String? code;
  ApiError(this.message, {this.status, this.offline = false, this.code});
  @override
  String toString() => message;
}

/// HTTP client: adds the access token, refreshes it once when it expires, and turns errors into ApiError.
class Api {
  Api._() {
    dio = Dio(BaseOptions(baseUrl: apiUrl, connectTimeout: const Duration(seconds: 10), receiveTimeout: const Duration(seconds: 20)));
    dio.interceptors.add(InterceptorsWrapper(
      onRequest: (o, h) {
        final t = Session.accessToken;
        if (t != null && o.headers['Authorization'] == null) o.headers['Authorization'] = 'Bearer $t';
        o.extra['epoch'] ??= Session.epoch;
        h.next(o);
      },
      onError: (e, h) async {
        final req = e.requestOptions;
        final isAuthCall = req.path.startsWith('/auth/') && req.path != '/auth/me';
        bool sameSession() => Session.signedIn && req.extra['epoch'] == Session.epoch;
        if (e.response?.statusCode != 401 || isAuthCall || req.extra['retried'] == true || !sameSession()) return h.next(e);
        // another request may have renewed the session while this one was on its way
        if (req.headers['Authorization'] == 'Bearer ${Session.accessToken}') {
          final failed = await _renew();
          if (failed != null) return h.next(_refused(failed) ? e : failed);
        }
        if (!sameSession()) return h.next(e);
        req.extra['retried'] = true;
        req.headers['Authorization'] = 'Bearer ${Session.accessToken}';
        try {
          return h.resolve(await dio.fetch(req));
        } on DioException catch (again) {
          return h.next(again); // the request's own error: the session is fine
        }
      },
    ));
  }
  static final Api i = Api._();

  /// Renews the session, without the interceptor above.
  final Dio authDio = Dio(BaseOptions(baseUrl: apiUrl, connectTimeout: const Duration(seconds: 10), receiveTimeout: const Duration(seconds: 20)));
  Future<DioException?>? _renewing;

  /// A refresh token works once, so requests that expire together share one renewal. Null when it worked.
  Future<DioException?> _renew() => _renewing ??= _renewOnce().whenComplete(() => _renewing = null);

  static bool _refused(DioException e) => e.response?.statusCode == 401 || e.response?.statusCode == 403;

  Future<DioException?> _renewOnce() async {
    final epoch = Session.epoch;
    try {
      final r = await authDio.post('/auth/refresh', data: {'refreshToken': Session.refreshToken});
      if (epoch == Session.epoch) await Session.save(access: r.data['accessToken'], refresh: r.data['refreshToken']);
      return null;
    } on DioException catch (e) {
      // only the server's refusal ends the session; no signal or a server fault keeps it for the next try
      if (_refused(e)) {
        if (epoch == Session.epoch) await Session.end();
        return e;
      }
      return (e.response?.statusCode ?? 0) >= 500 ? e : DioException(requestOptions: e.requestOptions, type: e.type, error: e.error);
    }
  }

  late final Dio dio;

  Future<dynamic> get(String path, [Map<String, dynamic>? q]) => _wrap(() => dio.get(path, queryParameters: q));
  Future<dynamic> post(String path, [Object? body]) => _wrap(() => dio.post(path, data: body ?? {}));

  Future<dynamic> patch(String path, [Object? body]) => _wrap(() => dio.patch(path, data: body ?? {}));

  Future<dynamic> _wrap(Future<Response> Function() f) async {
    try {
      return (await f()).data;
    } on DioException catch (e) {
      if (e.response == null) throw ApiError('No connection. Check the internet and try again.', offline: true);
      final d = e.response!.data;
      var msg = 'The server did not answer. Try again.';
      if (d is Map && d['message'] != null) msg = d['message'] is List ? (d['message'] as List).join('\n') : d['message'].toString();
      throw ApiError(msg, status: e.response!.statusCode, code: d is Map ? d['error']?.toString() : null);
    }
  }
}

String errText(Object e) => e is ApiError ? e.message : 'Something went wrong. Try again.';
