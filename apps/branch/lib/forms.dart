import 'dart:ui';

/// What a branch rep records. Colours, icons and wording follow the prototype.
enum FormKey {
  refill('Water refill', '19L, 13L or open water', 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z', Color(0xFFDCEFFB), Color(0xFF1D5F99), Cust.optional),
  sell('Sell', '19L and 13L bottles, caps', 'M3 12V4h8l10 10-8 8zM7 7.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0z', Color(0xFFE3F3F5), Color(0xFF0E6E7C), Cust.optional),
  payment('Collect cash', 'Customer pays balance', 'M3 6h18v12H3zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z', Color(0xFFE8F6EC), Color(0xFF1C7A3E), Cust.required),
  rent('Rent out bottle', 'Against deposit', 'M13 4h7v7M20 4l-9 9M18 14v6H4V6h6', Color(0xFFFFF1DC), Color(0xFF8A4B08), Cust.required),
  giveBack('Receive bottle back', 'Admin approves first', 'M11 20H4v-7M4 20l9-9M6 10V4h14v14h-6', Color(0xFFEFEDFF), Color(0xFF5B3FC4), Cust.required),
  give('Cash give', 'Pay wallet or approved deposit', 'M3 6h18v12H3zM12 15V9M9.5 11.5L12 9l2.5 2.5', Color(0xFFFCE8F3), Color(0xFFA3246B), Cust.required),
  expense('Expense', 'Cash paid out', 'M3 7h18v12H3zM6 7l2-3h8l2 3M9 13h6', Color(0xFFFDECEC), Color(0xFFB42318), Cust.none);

  final String label, hint, icon;
  final Color bg, fg;
  final Cust cust;
  const FormKey(this.label, this.hint, this.icon, this.bg, this.fg, this.cust);

  bool get isSale => this == refill || this == sell;
  bool get isDeposit => this == rent || this == giveBack;
  bool get givesCash => this == giveBack || this == give;
}

enum Cust { optional, required, none }
