import 'package:intl/intl.dart';

// Money is whole rupees; dates and times are always Pakistan time.
final _n = NumberFormat.decimalPattern('en_US');

String fmt(num? n) => _n.format((n ?? 0).round());
String money(num n) => (n.round() < 0 ? '−' : '') + fmt(n.abs());
String signed(num n) => n.round() == 0 ? '0' : (n > 0 ? '+' : '−') + fmt(n.abs());

/// What is typed in a number box: whole and never negative; empty is 0.
int toNum(String v) => int.tryParse(v) ?? 0;

DateTime _pk(DateTime t) => t.toUtc().add(const Duration(hours: 5));
DateTime _at(String iso) => iso.length == 10 ? DateTime.parse(iso) : _pk(DateTime.parse(iso));

/// "29 Dec 2026"
String dateLabel(String iso) => DateFormat('dd MMM yyyy').format(_at(iso));

/// "Tue, 29 Dec"
String dayLabel(String iso) => DateFormat('E, dd MMM').format(_at(iso));

/// "02:05 pm"
String time12(String iso) => DateFormat('hh:mm a').format(_at(iso)).toLowerCase();
String nowPk() => time12(DateTime.now().toUtc().toIso8601String());

/// Today in Pakistan, as the server writes dates: "2026-12-29".
String todayPk() => isoDay(_pk(DateTime.now()));
String isoDay(DateTime d) => DateFormat('yyyy-MM-dd').format(d);
