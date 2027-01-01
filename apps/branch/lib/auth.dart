import 'package:flutter/foundation.dart';
import 'api/api_client.dart';
import 'api/session.dart';
import 'location.dart';

class Me {
  final String id, name, branch;
  const Me({required this.id, required this.name, required this.branch});
}

enum AuthStatus { loading, signedIn, signedOut, offline }

/// Who is signed in. Only a branch rep with a branch gets in.
class Auth extends ChangeNotifier {
  Auth._();
  static final i = Auth._();

  AuthStatus status = AuthStatus.signedOut;
  Me? me;

  /// Why the rep is at the sign-in screen again.
  String? notice;

  void _set(AuthStatus s, {Me? me, String? notice}) {
    status = s;
    this.me = me;
    this.notice = notice;
    notifyListeners();
  }

  Future<void> start() async {
    Session.onEnded = () {
      BranchLocation.i.stop();
      _set(AuthStatus.signedOut, notice: 'Your session has ended. Please sign in again.');
    };
    await Session.load();
    await load();
  }

  Future<void> load() async {
    if (!Session.signedIn) return _set(AuthStatus.signedOut);
    _set(AuthStatus.loading);
    try {
      final d = await Api.i.get('/auth/me') as Map;
      final why = refusal(d['role'], (d['branch'] as Map?)?['id']);
      if (why != null) {
        await _logout();
        return _set(AuthStatus.signedOut, notice: why);
      }
      _set(AuthStatus.signedIn, me: Me(id: d['id'], name: d['name'], branch: d['branch']['name']));
    } on ApiError {
      // a refused session is already ended by the API client; a lost connection keeps him signed in
      if (Session.signedIn) _set(AuthStatus.offline);
    }
  }

  static String? refusal(Object? role, Object? branchId) => role != 'BRANCH_REP'
      ? 'Only branch reps sign in here.'
      : branchId == null || branchId == 'MB'
          ? 'No branch is set for this rep. Ask the owner.'
          : null;

  /// Takes the answer of a sign-in call. Anyone who may not use this app is signed out again straight away.
  Future<void> signIn(Map d) async {
    final user = d['user'] as Map;
    final why = refusal(user['role'], user['branchId']);
    if (why != null) {
      try { await Api.i.post('/auth/logout', {'refreshToken': d['refreshToken']}); } on ApiError { /* it expires by itself */ }
      throw ApiError(why);
    }
    await Session.save(access: d['accessToken'], refresh: d['refreshToken']);
    await load();
  }

  Future<void> signOut() async {
    _set(AuthStatus.loading); // the server is told first, which can take a while on a weak connection
    await BranchLocation.i.stop(reportOff: true);
    await _logout();
    _set(AuthStatus.signedOut);
  }

  Future<void> _logout() async {
    final token = Session.refreshToken;
    try { await Api.i.post('/auth/logout', {'refreshToken': token}); } on ApiError { /* it expires by itself */ }
    await Session.clear();
  }
}
