import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';
import '../api/api_client.dart';

/// Entries made on the phone. Each gets a unique clientId and is saved here first, then sent.
/// With no signal it waits and is sent automatically later. The server ignores a resend of the same clientId.
class OutboxItem {
  final String clientId, path, label, createdAt;
  final Map<String, dynamic> body;
  final String status; // waiting | failed
  final String? error;
  OutboxItem(this.clientId, this.path, this.body, this.label, this.createdAt, this.status, this.error);
}

class Outbox extends ChangeNotifier {
  Outbox._();
  static final Outbox i = Outbox._();
  Database? _db;
  Timer? _timer;
  bool _sending = false;
  List<OutboxItem> items = [];

  Future<void> open() async {
    _db = await openDatabase(p.join(await getDatabasesPath(), 'cyanbay_rider.db'), version: 1, onCreate: (db, v) async {
      await db.execute('CREATE TABLE outbox (client_id TEXT PRIMARY KEY, path TEXT, body TEXT, label TEXT, created_at TEXT, status TEXT, error TEXT)');
      await db.execute('CREATE TABLE cache (k TEXT PRIMARY KEY, v TEXT)');
    });
    await _reload();
    _timer ??= Timer.periodic(const Duration(seconds: 20), (_) => flush());
  }

  Future<void> _reload() async {
    final rows = await _db!.query('outbox', orderBy: 'created_at');
    items = rows.map((r) => OutboxItem(r['client_id'] as String, r['path'] as String, jsonDecode(r['body'] as String), r['label'] as String, r['created_at'] as String, r['status'] as String, r['error'] as String?)).toList();
    notifyListeners();
  }

  int get waiting => items.where((x) => x.status == 'waiting').length;
  int get failed => items.where((x) => x.status == 'failed').length;

  /// Saves the entry and tries to send it now. Returns the server's answer, or null if it is waiting for signal.
  Future<Map<String, dynamic>?> submit(String path, Map<String, dynamic> body, String label) async {
    final id = const Uuid().v4();
    body = {...body, 'clientId': id};
    await _db!.insert('outbox', {'client_id': id, 'path': path, 'body': jsonEncode(body), 'label': label, 'created_at': DateTime.now().toIso8601String(), 'status': 'waiting'});
    await _reload();
    return _send(id, path, body);
  }

  Future<Map<String, dynamic>?> _send(String id, String path, Map<String, dynamic> body) async {
    try {
      final r = await Api.i.post(path, body);
      await _db!.delete('outbox', where: 'client_id = ?', whereArgs: [id]);
      await _reload();
      return r is Map<String, dynamic> ? r : {};
    } on ApiError catch (e) {
      if (e.offline || (e.status != null && e.status! >= 500)) return null; // try again later
      if (e.status == 409) { await _db!.delete('outbox', where: 'client_id = ?', whereArgs: [id]); await _reload(); return {}; }
      await _db!.update('outbox', {'status': 'failed', 'error': e.message}, where: 'client_id = ?', whereArgs: [id]);
      await _reload();
      rethrow;
    }
  }

  /// Sends everything still waiting, oldest first.
  Future<void> flush() async {
    if (_sending || _db == null) return;
    _sending = true;
    try {
      for (final x in items.where((x) => x.status == 'waiting').toList()) {
        try {
          final r = await _send(x.clientId, x.path, x.body);
          if (r == null) break; // still no signal
        } catch (_) {/* marked failed */}
      }
    } finally {
      _sending = false;
    }
  }

  Future<void> discard(String clientId) async {
    await _db!.delete('outbox', where: 'client_id = ?', whereArgs: [clientId]);
    await _reload();
  }

  // small key-value cache (today's route) so the list shows without signal
  Future<void> cachePut(String k, Object v) async {
    await _db!.insert('cache', {'k': k, 'v': jsonEncode(v)}, conflictAlgorithm: ConflictAlgorithm.replace);
  }
  Future<dynamic> cacheGet(String k) async {
    final r = await _db!.query('cache', where: 'k = ?', whereArgs: [k]);
    return r.isEmpty ? null : jsonDecode(r.first['v'] as String);
  }
}
