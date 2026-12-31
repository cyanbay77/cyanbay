import 'package:intl/intl.dart';

final _pkr = NumberFormat.decimalPattern('en_US');

/// PKR 1,250 (whole rupees).
String pkr(num v) => 'PKR ${_pkr.format(v.round().abs())}';

/// "Owes PKR 300", "Advance PKR 200", "Settled" for a water balance (positive = customer owes).
String waterText(num b) => b > 0 ? 'Owes ${pkr(b)}' : b < 0 ? 'Advance ${pkr(b)}' : 'Settled';

/// "Due PKR 1,000", "Refundable PKR 500", "Settled" for a deposit balance (positive = due).
String depositText(num d) => d > 0 ? 'Deposit due ${pkr(d)}' : d < 0 ? 'Refundable ${pkr(d)}' : 'Deposit settled';

/// Pakistan time for a server timestamp.
String timePk(String? iso) {
  if (iso == null) return '';
  final t = DateTime.parse(iso).toUtc().add(const Duration(hours: 5));
  return DateFormat('h:mm a').format(t);
}

/// Today in Pakistan, e.g. "Tue 29 Dec".
String todayLabelPk() => DateFormat('EEE d MMM').format(DateTime.now().toUtc().add(const Duration(hours: 5)));

/// Today in Pakistan plus [add] days, as the server writes dates: "2026-12-29".
String dayPk([int add = 0]) => DateFormat('yyyy-MM-dd').format(DateTime.now().toUtc().add(Duration(hours: 5, days: add)));

/// "2026-12-29" as "Tue 29 Dec".
String dayLabel(String date) => DateFormat('EEE d MMM').format(DateTime.parse(date));
