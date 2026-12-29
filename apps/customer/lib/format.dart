import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'config.dart';

final _n = NumberFormat.decimalPattern('en_US');
String pkr(num v) => 'PKR ${_n.format(v.round().abs())}';

/// An amount without "PKR", as the Home design shows it: 1,250.
String amount(num v) => _n.format(v.round().abs());

/// What the customer owes, as Home's wallet card and the full statement write it: "- 1,200" in red is owed,
/// "+ 500" in green is an advance or a refund.
String signedOwed(num owed) => owed > 0 ? '- ${amount(owed)}' : owed < 0 ? '+ ${amount(owed)}' : '0';
Color owedColor(num owed) => Color(owed > 0 ? CB.red : owed < 0 ? CB.green : CB.muted);

DateTime _pk(String iso) => iso.length == 10 ? DateTime.parse(iso) : DateTime.parse(iso).toUtc().add(const Duration(hours: 5));
String dayLabel(String iso) => DateFormat('EEE d MMM').format(_pk(iso));
String dateLabel(String iso) => DateFormat('d MMM yyyy').format(_pk(iso));
/// Thu, 17 Dec
String dayComma(String iso) => DateFormat('EEE, d MMM').format(_pk(iso));
String shortDate(String iso) => DateFormat('d MMM').format(_pk(iso));
String timeLabel(String iso) => DateFormat('h:mm a').format(_pk(iso));

/// Today's date in Pakistan (UTC+5), as YYYY-MM-DD.
String todayPk() => DateFormat('yyyy-MM-dd').format(DateTime.now().toUtc().add(const Duration(hours: 5)));

/// Text with every "PKR 1,234" in bold.
TextSpan boldAmounts(String text, TextStyle base) {
  final re = RegExp(r'PKR\s?[\d,]+');
  final spans = <TextSpan>[];
  var i = 0;
  for (final m in re.allMatches(text)) {
    if (m.start > i) spans.add(TextSpan(text: text.substring(i, m.start)));
    spans.add(TextSpan(text: m.group(0), style: const TextStyle(fontWeight: FontWeight.w700)));
    i = m.end;
  }
  if (i < text.length) spans.add(TextSpan(text: text.substring(i)));
  return TextSpan(style: base, children: spans);
}
