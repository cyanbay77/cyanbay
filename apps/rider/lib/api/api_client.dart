import 'package:dio/dio.dart';
import '../config.dart';
import 'session.dart';

/// A readable error for the rider: the API's message, or "no signal".
class ApiError implements Exception {
  final String message;
  final int? status;
  final bool offline;
  ApiError(this.message, {this.status, this.offline = false});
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
        h.next(o);
      },
      onError: (e, h) async {
        final req = e.requestOptions;
        final isAuthCall = req.path.startsWith('/auth/');
        if (e.response?.statusCode == 401 && !isAuthCall && req.extra['retried'] != true && Session.refreshToken != null) {
          try {
            final r = await Dio(BaseOptions(baseUrl: apiUrl)).post('/auth/refresh', data: {'refreshToken': Session.refreshToken});
            await Session.save(access: r.data['accessToken'], refresh: r.data['refreshToken']);
            req.extra['retried'] = true;
            req.headers['Authorization'] = 'Bearer ${Session.accessToken}';
            return h.resolve(await dio.fetch(req));
          } catch (_) {
            await Session.clear();
          }
        }
        h.next(e);
      },
    ));
  }
  static final Api i = Api._();
  late final Dio dio;

  Future<dynamic> get(String path, [Map<String, dynamic>? q]) => _wrap(() => dio.get(path, queryParameters: q));
  Future<dynamic> post(String path, [Object? body]) => _wrap(() => dio.post(path, data: body ?? {}));

  Future<dynamic> _wrap(Future<Response> Function() f) async {
    try {
      return (await f()).data;
    } on DioException catch (e) {
      if (e.response == null) throw ApiError('Cannot reach the server at $apiUrl. Check the internet connection, or that the server is running. Anything you save is kept on the phone and sent later.', offline: true);
      final d = e.response!.data;
      var msg = 'Something went wrong.';
      if (d is Map && d['message'] != null) msg = d['message'] is List ? (d['message'] as List).join('\n') : d['message'].toString();
      throw ApiError(msg, status: e.response!.statusCode);
    }
  }
}
