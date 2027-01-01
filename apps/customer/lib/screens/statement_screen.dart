import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/app_header.dart';
import '../widgets/wallet_panel.dart';

/// The full statement (water bill and deposit in one table), or the Bottles or Points history when opened from their
/// tiles on Home. Tables run oldest first, opening balance at the top.
/// Cash follows Figma "Statement – Cash - this month"; the other tabs follow the "improved" statement frames.
class StatementScreen extends ConsumerStatefulWidget {
  const StatementScreen({super.key});
  @override
  ConsumerState<StatementScreen> createState() => _StatementScreenState();
}

class _StatementScreenState extends ConsumerState<StatementScreen> {
  /// The All, Bottles and Points tabs are hidden for now (Home's tiles open the last two); true shows them again.
  static const _showTabs = false;

  String period = 'month';
  String allPeriod = '7'; // All tab: last 7, 30 or 60 days

  String? get from {
    final t = DateTime.parse(todayPk());
    if (period == 'month') return '${t.year}-${t.month.toString().padLeft(2, '0')}-01';
    if (period == 'last') return t.subtract(const Duration(days: 30)).toIso8601String().substring(0, 10);
    return null;
  }

  /// First day shown on the All tab: today minus 7, 30 or 60 days.
  String get allFrom => DateTime.parse(todayPk()).subtract(Duration(days: int.parse(allPeriod))).toIso8601String().substring(0, 10);

  /// The number at the top of the Bottles and Points pages; null until it has loaded.
  Widget? _countPanel(String kind, Map<String, dynamic>? home) {
    if (kind == 'bottles') {
      final now = ref.watch(bottlesProvider).valueOrNull?['bottles'] ?? home?['bottles'];
      return now == null ? null : CountPanel(icon: 'bottle', label: '19L bottles with you', value: '$now', text: 'Cyan Bay 19L bottles at your place.');
    }
    final p = ref.watch(pointsProvider).valueOrNull;
    if (p == null) return null;
    return CountPanel(
      icon: 'points',
      label: 'Loyalty points free to use',
      value: '${p['available']}',
      text: 'Loyalty points expire 12 months after you earn them and can be used only in the Store.',
      warning: (p['expiringSoon'] ?? 0) > 0 ? '${p['expiringSoon']} points expire on ${dateLabel(p['expiringOn'])} — use them in the Store before then.' : null,
    );
  }

  @override
  Widget build(BuildContext context) {
    // Cash and Deposit are hidden for now (the All tab covers both); anything still asking for them gets All.
    final asked = ref.watch(statementKindProvider);
    final kind = asked == 'cash' || asked == 'deposit' ? 'all' : asked;
    final home = ref.watch(homeProvider).valueOrNull;
    final name = home == null ? '' : (home['customer'] as Map)['name'] as String;
    // The wallet shows the statement's own closing balance, so the two always agree. Until it loads, Home's figures
    // stand in (not its totalToPay, which leaves out an advance or a refund instead of taking it off).
    final now = kind != 'all' ? null : (ref.watch(combinedStatementProvider(allFrom)).valueOrNull?['closing'] as Map?) ?? home;
    final periods = _Periods(value: period, onChanged: (p) => setState(() => period = p));
    final allPeriods = _Periods(value: allPeriod, items: _Periods.days, onChanged: (p) => setState(() => allPeriod = p));
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: DefaultTextStyle.merge(
        style: const TextStyle(fontFamily: _inter, height: 1.21),
        child: Column(children: [
          AppHeader(
            name: name,
            home: home,
            child: kind != 'all'
                ? _countPanel(kind, home)
                : now == null
                    ? null
                    : WalletPanel(limit: home?['creditLimit'] as num?, water: ((now['water'] as num?) ?? 0).toInt(), deposit: ((now['deposit'] as num?) ?? 0).toInt()),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async => refreshAll(ref),
              child: CustomScrollView(key: ValueKey(kind), physics: const AlwaysScrollableScrollPhysics(), slivers: [
                if (_showTabs)
                  SliverToBoxAdapter(
                      child: Padding(
                          padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                          child: _Tabs(value: kind, onChanged: (k) => ref.read(statementKindProvider.notifier).state = k))),
                if (kind == 'all') _All(from: allFrom, periods: allPeriods),
                if (kind == 'bottles') _Bottles(from: from, periods: periods),
                if (kind == 'points') _Points(from: from, periods: periods),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

const _inter = 'Inter';
const _border = Color(0xFFDCE7EA);
const _divider = Color(0xFFEEF3F4);
const _tint = Color(0xFFF6FAFB);

/// What a cash statement row was, in words.
String statementTitle(Map r) {
  final t = r['type'], note = (r['note'] ?? '') as String;
  switch (t) {
    case 'sale': return r['debit'] > 0 ? 'Delivery · $note' : 'Paid on delivery · cash';
    case 'counterSale': return r['debit'] > 0 ? 'Branch refill · $note' : 'Paid at the branch · cash';
    case 'payment': return 'Payment${note.isNotEmpty ? ' · $note' : ''}';
    case 'storeSale': return note;
    case 'balMove': return r['credit'] > 0 ? 'Moved from your deposit' : 'Moved to your deposit';
    case 'noqrAllocation': return 'Delivery';
    default: return note.isNotEmpty ? note : 'Adjustment';
  }
}

/// "14 Dec · TX-5521" (the reference is left out when a line has none).
String _sub(String date, Object? ref) => [shortDate(date), if (ref != null && '$ref'.isNotEmpty) '$ref'].join(' · ');

// ── Shared pieces ──────────────────────────────────────────────────────────────

/// All · Bottles · Points, as a segmented control (Figma "Statement tabs").
/// Cash and Deposit are hidden for now; to bring them back, add ('cash', 'Cash') and ('deposit', 'Deposit') here
/// and their lines back in StatementScreen.build.
class _Tabs extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;
  const _Tabs({required this.value, required this.onChanged});
  static const _items = [('all', 'All'), ('bottles', 'Bottles'), ('points', 'Points')];
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: const Color(0xFFE6EEF0), borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          for (var i = 0; i < _items.length; i++) ...[
            if (i > 0) const SizedBox(width: 4),
            Expanded(
              child: Semantics(
                selected: _items[i].$1 == value,
                button: true,
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => onChanged(_items[i].$1),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    height: 36,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: _items[i].$1 == value ? Colors.white : Colors.transparent,
                      borderRadius: BorderRadius.circular(9),
                      boxShadow: _items[i].$1 == value ? const [BoxShadow(color: Color(0x260F2A33), offset: Offset(0, 1), blurRadius: 1.5)] : null,
                    ),
                    child: Text(_items[i].$2,
                        style: TextStyle(fontSize: 12, fontWeight: _items[i].$1 == value ? FontWeight.w700 : FontWeight.w600, color: Color(_items[i].$1 == value ? CB.teal : CB.muted))),
                  ),
                ),
              ),
            ),
          ],
        ]),
      );
}

/// This month · Last 30 days · Since account opened (or another set of chips, like [days] on the All tab).
class _Periods extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;
  final List<(String, String)> _items;
  const _Periods({required this.value, required this.onChanged, List<(String, String)> items = _Periods.standard}) : _items = items;
  static const standard = [('month', 'This month'), ('last', 'Last 30 days'), ('all', 'Since account opened')];
  static const days = [('7', 'Last 7 days'), ('30', 'Last 30 days'), ('60', 'Last 60 days')];
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          for (var i = 0; i < _items.length; i++) ...[
            if (i > 0) const SizedBox(width: 6),
            Semantics(
              selected: _items[i].$1 == value,
              button: true,
              child: GestureDetector(
                onTap: () => onChanged(_items[i].$1),
                child: Container(
                  height: 32,
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: _items[i].$1 == value ? const Color(0xFFE3F3F5) : Colors.white,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: _items[i].$1 == value ? const Color(CB.teal) : const Color(0xFFC6D7DB), width: _items[i].$1 == value ? 2 : 1),
                  ),
                  child: Text(_items[i].$2,
                      style: TextStyle(fontSize: 12, fontWeight: _items[i].$1 == value ? FontWeight.w600 : FontWeight.w400, color: Color(_items[i].$1 == value ? CB.teal : CB.muted))),
                ),
              ),
            ),
          ],
        ]),
      );
}

class _Card extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  const _Card({required this.child, this.padding = EdgeInsets.zero});
  @override
  Widget build(BuildContext context) => Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
        // Border in front, so tinted bands at the top and bottom don't cover it.
        foregroundDecoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: _border)),
        padding: padding,
        child: child,
      );
}

/// Summary card: small label, big number, then a line of explanation (and anything extra).
class _Summary extends StatelessWidget {
  final String label, value;
  final Color color;
  final String? text;
  final Widget? trailing;
  final List<Widget> extra;
  const _Summary({required this.label, required this.value, required this.color, this.text, this.trailing, this.extra = const []});
  @override
  Widget build(BuildContext context) => _Card(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: Color(CB.muted))),
              const SizedBox(height: 4),
              Text(value, style: TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 28, color: color)),
            ])),
            if (trailing != null) trailing!,
          ]),
          ...extra,
          if (text != null) ...[
            const SizedBox(height: 8),
            Text(text!, style: const TextStyle(fontSize: 12, height: 1.45, color: Color(CB.muted))),
          ],
        ]),
      );
}

/// Section title, the period chips, then the table (the Cash and Deposit tabs; the others use [_StickyHistory]).
class _History extends StatelessWidget {
  final String title;
  final _Periods periods;
  final Widget table;
  final String? footnote;
  const _History({required this.title, required this.periods, required this.table, this.footnote});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Color(CB.ink))),
          const SizedBox(height: 10),
          periods,
          const SizedBox(height: 10),
          table,
          if (footnote != null) ...[
            const SizedBox(height: 10),
            Text(footnote!, style: const TextStyle(fontSize: 11, height: 1.5, color: Color(CB.muted))),
          ],
        ]),
      );
}

/// A history as slivers: the title, the period chips and the table's headings stay at the top while its lines scroll.
/// Without [head] (still loading, or an error) [lines] is shown as it is, not in a card.
class _StickyHistory extends StatelessWidget {
  final String title;
  final _Periods periods;
  final List<Widget>? head; // column headings and opening balance
  final List<Widget> lines;
  final String? footnote;
  const _StickyHistory({required this.title, required this.periods, required this.head, required this.lines, this.footnote});

  /// On a shorter page (a phone on its side) nothing stays, so there is room left for the lines.
  static const _minHeight = 300.0;

  static Widget _column(List<Widget> children) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children);

  @override
  Widget build(BuildContext context) {
    final top = Container(
      color: const Color(CB.bg), // the lines pass behind it
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
      child: _column([
        Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Color(CB.ink))),
        const SizedBox(height: 10),
        periods,
        const SizedBox(height: 10),
        if (head != null) _CardPart(top: true, child: _column(head!)),
      ]),
    );
    return SliverMainAxisGroup(slivers: [
      SliverLayoutBuilder(builder: (context, box) => box.viewportMainAxisExtent < _minHeight ? SliverToBoxAdapter(child: top) : PinnedHeaderSliver(child: top)),
      SliverPadding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        sliver: SliverToBoxAdapter(
          child: _column([
            if (head == null) ...lines else _CardPart(top: false, child: _column(lines)),
            if (footnote != null) ...[
              const SizedBox(height: 10),
              Text(footnote!, style: const TextStyle(fontSize: 11, height: 1.5, color: Color(CB.muted))),
            ],
          ]),
        ),
      ),
    ]);
  }
}

/// The upper or lower part of a [_Card] cut in two: together they look like one.
class _CardPart extends StatelessWidget {
  final bool top;
  final Widget child;
  const _CardPart({required this.top, required this.child});
  static const _r = Radius.circular(16);
  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: top ? const BorderRadius.vertical(top: _r) : const BorderRadius.vertical(bottom: _r),
        child: Stack(children: [
          ColoredBox(color: Colors.white, child: child),
          // the border runs past the cut, where it is clipped off
          Positioned(
            left: 0,
            right: 0,
            top: top ? 0 : -20,
            bottom: top ? -20 : 0,
            child: IgnorePointer(child: DecoratedBox(decoration: BoxDecoration(borderRadius: const BorderRadius.all(_r), border: Border.all(color: _border)))),
          ),
        ]),
      );
}

/// Grey band at the top or bottom of a table ("Closing balance", "Now", "At the start").
class _Band extends StatelessWidget {
  final String label, value;
  final bool top, strong, thickTop;
  const _Band(this.label, this.value, {this.top = false, this.strong = true, this.thickTop = false});
  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: _tint, border: top ? null : Border(top: BorderSide(color: thickTop ? _border : _divider, width: thickTop ? 2 : 1))),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(children: [
          Expanded(child: Text(label, style: TextStyle(fontSize: strong ? 13 : 12, fontWeight: strong ? FontWeight.w700 : FontWeight.w400, color: Color(strong ? CB.ink : CB.muted)))),
          Text(value, style: TextStyle(fontSize: strong ? 13 : 12, fontWeight: strong ? FontWeight.w700 : FontWeight.w600, color: Color(strong ? CB.ink : CB.muted))),
        ]),
      );
}

/// Column headings: DETAILS … CHANGE / WITH YOU etc.
class _Head extends StatelessWidget {
  final List<(String, double)> right; // label and width
  final double? leftWidth;
  final String? leftLabel;
  final double gap; // space before each right-hand column
  const _Head(this.right, {this.leftWidth, this.leftLabel, this.gap = 12});
  static const _style = TextStyle(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: 0.6, color: Color(CB.muted));
  @override
  Widget build(BuildContext context) => Container(
        color: _tint,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        child: Row(children: [
          if (leftWidth != null) ...[SizedBox(width: leftWidth, child: Text(leftLabel!.toUpperCase(), style: _style)), const SizedBox(width: 12)],
          const Expanded(child: Text('DETAILS', style: _style)),
          for (final r in right) ...[SizedBox(width: gap), SizedBox(width: r.$2, child: Text(r.$1.toUpperCase(), textAlign: TextAlign.right, style: _style))],
        ]),
      );
}

class _Empty extends StatelessWidget {
  final String text;
  const _Empty(this.text);
  @override
  Widget build(BuildContext context) => Container(
        decoration: const BoxDecoration(border: Border(top: BorderSide(color: _divider))),
        padding: const EdgeInsets.all(16),
        child: Text(text, style: const TextStyle(fontSize: 13, color: Color(CB.muted))),
      );
}

Widget _loading() => const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()));
Widget _error(Object e) => Padding(padding: const EdgeInsets.all(16), child: Text('$e', style: const TextStyle(color: Color(CB.muted))));

// ── All (water bill + deposit) ─────────────────────────────────────────────────

/// What a deposit line was, in words (Deposit and All tabs).
String _depositTitle(Map r) {
  final bc = (r['bottlesChange'] ?? 0) as num, pc = (r['depositPaidChange'] ?? 0) as num;
  if (r['kind'] == 'deposit-money') {
    if (r['type'] == 'balMove') return pc > 0 ? 'Moved from your water bill' : 'Moved to your water bill';
    return pc > 0 ? 'Paid to deposit' : 'Deposit refunded';
  }
  return bc > 0 ? '$bc more bottle${bc == 1 ? '' : 's'} with you' : '${bc.abs()} bottle${bc.abs() == 1 ? '' : 's'} returned';
}

/// "22 Dec · 4:00 PM · TX-5521": the time is left out when the line has none.
String _subWithTime(String day, Object? at, Object? ref) =>
    [shortDate(day), if (at != null && '$at'.isNotEmpty) timeLabel('$at'), if (ref != null && '$ref'.isNotEmpty) '$ref'].join(' · ');

String _bottlesText(num n) => n > 0 ? '$n more bottle${n == 1 ? '' : 's'} with you' : '${n.abs()} bottle${n.abs() == 1 ? '' : 's'} returned';

String _methodText(Object? m) => switch (m) { 'jazz' => 'JazzCash', 'bank' => 'bank transfer', 'cash' => 'cash', _ => '' };

/// One row of the All table, from GET /me/statement/combined. The server groups each transaction into at most a
/// charge row and a cash row (see api/src/statements/combined-statement.ts); here it is only put into words.
/// [water], [deposit] and [owed] are how much the row adds to what the customer owes (negative = owes less).
class _AllLine {
  final String title, date;
  final Object? ref, at;
  final num? water, deposit;
  final num owed;
  final List<String> notes; // extra detail under the title, e.g. "2 more bottles with you" on a delivery
  const _AllLine({required this.title, required this.date, required this.owed, this.ref, this.at, this.water, this.deposit, this.notes = const []});

  factory _AllLine.fromServer(Map r) {
    final part = r['part'], type = r['type'] as String?, note = (r['note'] ?? '') as String;
    final water = r['water'] as num?, deposit = r['deposit'] as num?;
    final bottles = r['bottlesChange'] as num?;
    final how = _methodText(r['method']);
    String title;
    final notes = <String>[];
    if (part == 'move') {
      title = (water ?? 0) < 0 ? 'Moved from your deposit to your water bill' : 'Moved from your water bill to your deposit';
    } else if (part == 'charge') {
      if (water == null) {
        // bottles only: left, rented, returned, or bottles when the account opened
        final kinds = List<String>.from(r['moveKinds'] ?? const []);
        title = kinds.contains('opening') ? 'Bottles when your account opened' : bottles != null && bottles != 0 ? _bottlesText(bottles) : 'Deposit adjustment';
      } else {
        title = switch (type) {
          // the note starts with the items ("4 × R19 · 2 × 19L empties back · cash PKR 2000")
          'sale' => note.isNotEmpty ? 'Delivery · ${note.split(' · ').first}' : 'Delivery',
          'noqrAllocation' => 'Delivery',
          'counterSale' => note.isNotEmpty ? 'Branch refill · $note' : 'Branch refill',
          'storeSale' => note.isNotEmpty ? note.replaceFirst('Shop purchase', 'Store purchase') : 'Store order',
          _ => note.isNotEmpty ? note : 'Adjustment',
        };
        if (bottles != null && bottles != 0) notes.add(_bottlesText(bottles));
      }
    } else {
      title = switch (type) {
        'sale' || 'noqrAllocation' => 'Paid on delivery${how.isNotEmpty ? ' · $how' : ''}',
        'counterSale' => 'Paid at the branch${how.isNotEmpty ? ' · $how' : ''}',
        'payment' => 'Payment${how.isNotEmpty ? ' · $how' : ''}',
        'refund' => 'Cash given${how.isNotEmpty ? ' · $how' : ''}',
        _ => water == null ? ((deposit ?? 0) <= 0 ? 'Paid to deposit' : 'Deposit refunded') : (note.isNotEmpty ? note : 'Payment'),
      };
    }
    return _AllLine(title: title, notes: notes, date: r['date'] as String, at: r['at'], ref: r['ref'], water: water, deposit: deposit, owed: (r['sum'] as num?) ?? (water ?? 0) + (deposit ?? 0));
  }
}

/// Water bill and deposit in one table: Details · Water · Deposit · Total, oldest first, with the combined opening
/// balance at the top and closing at the bottom. The server builds the rows and balances (GET /me/statement/combined).
class _All extends ConsumerWidget {
  final String? from;
  final _Periods periods;
  const _All({required this.from, required this.periods});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final statement = ref.watch(combinedStatementProvider(from));
    _StickyHistory history(List<Widget>? head, List<Widget> lines) => _StickyHistory(
          title: 'Full statement',
          periods: periods,
          head: head,
          lines: lines,
          footnote: 'Your payments clear the water bill first, then the deposit.',
        );
    return statement.when(
      loading: () => history(null, [_loading()]),
      error: (e, _) => history(null, [_error(e)]),
      data: (s) {
        // Oldest first, as the server sends it; opening and closing are the water bill and deposit together.
        final lines = [for (final r in List<Map>.from(s['rows'])) _AllLine.fromServer(r)];
        return history([
          _allHead,
          _Balances('Opening balance', s['opening'] as Map),
        ], [
          for (final l in lines) _AllRow(l),
          if (lines.isEmpty) const _Empty('Nothing in this period.'),
          _Balances('Closing balance', s['closing'] as Map, closing: true),
        ]);
      },
    );
  }
}

/// Recent Statement on Home: the end of the full statement (its last 3 lines and closing balance), in the same table.
class RecentStatement extends ConsumerWidget {
  const RecentStatement({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => DefaultTextStyle.merge(
        style: const TextStyle(fontFamily: _inter),
        // no start date: a customer with nothing lately still sees their last lines
        child: ref.watch(combinedStatementProvider(null)).when(
              loading: () => _Card(child: _loading()),
              error: (e, _) => _Card(child: _error(e)),
              data: (s) {
                final rows = List<Map>.from(s['rows']);
                if (rows.isEmpty) {
                  return const _Card(
                      padding: EdgeInsets.all(14),
                      child: Text('Nothing yet. Your deliveries and payments will show here.', style: TextStyle(fontSize: 13, color: Color(CB.muted))));
                }
                return _Card(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    _allHead,
                    for (final r in rows.skip(rows.length > 3 ? rows.length - 3 : 0)) _AllRow(_AllLine.fromServer(r)),
                    _Balances('Closing balance', s['closing'] as Map, closing: true),
                  ]),
                );
              },
            ),
      );
}

const _allHead = _Head([('Water', 56), ('Deposit', 56), ('Total', 60)], gap: 8);

/// An amount under one of the table's columns. A long one shrinks to fit instead of breaking.
class _Amount extends StatelessWidget {
  final num owed;
  final double width;
  final bool strong;
  const _Amount(this.owed, {this.width = 56, this.strong = false});
  @override
  Widget build(BuildContext context) => SizedBox(
        width: width,
        child: FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerRight,
          child: Text(signedOwed(owed),
              maxLines: 1, style: TextStyle(fontSize: strong ? 13 : 12, fontWeight: strong ? FontWeight.w700 : FontWeight.w600, color: owedColor(owed))),
        ),
      );
}

/// Opening or closing balance: water bill, deposit and both together, each under its column. Opening plus the lines
/// makes closing, column by column.
class _Balances extends StatelessWidget {
  final String label;
  final Map totals;
  final bool closing;
  const _Balances(this.label, this.totals, {this.closing = false});
  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: _tint, border: closing ? const Border(top: BorderSide(color: _border, width: 2)) : null),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(children: [
          Expanded(
              child: Text(label,
                  style: TextStyle(fontSize: closing ? 13 : 12, fontWeight: closing ? FontWeight.w700 : FontWeight.w400, color: Color(closing ? CB.ink : CB.muted)))),
          const SizedBox(width: 8),
          _Amount(totals['water'] as num, strong: closing),
          const SizedBox(width: 8),
          _Amount(totals['deposit'] as num, strong: closing),
          const SizedBox(width: 8),
          _Amount(totals['total'] as num, width: 60, strong: closing),
        ]),
      );
}

class _AllRow extends StatelessWidget {
  final _AllLine l;
  const _AllRow(this.l);

  /// One amount cell. The Total cell is bold, and shows 0 (not —) for a line that nets to nothing, like a move.
  static Widget _amt(num? owed, {double width = 56, bool sum = false}) => owed == null || (owed == 0 && !sum)
      ? SizedBox(width: width, child: const Text('—', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, color: Color(CB.muted))))
      : _Amount(owed, width: width, strong: sum);

  @override
  Widget build(BuildContext context) => Container(
        decoration: const BoxDecoration(border: Border(top: BorderSide(color: _divider))),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(l.title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(CB.ink))),
            for (final n in l.notes) ...[const SizedBox(height: 2), Text(n, style: const TextStyle(fontSize: 12, color: Color(0xFF2F5560)))],
            const SizedBox(height: 3),
            Text(_subWithTime(l.date, l.at, l.ref), style: const TextStyle(fontSize: 11, color: Color(CB.muted))),
          ])),
          const SizedBox(width: 8),
          _amt(l.water),
          const SizedBox(width: 8),
          _amt(l.deposit),
          const SizedBox(width: 8),
          _amt(l.owed, width: 60, sum: true),
        ]),
      );
}

// ── Cash ───────────────────────────────────────────────────────────────────────

// Hidden for now (not on the tab bar); kept to bring back.
// ignore: unused_element
class _Cash extends ConsumerWidget {
  final String? from;
  final _Periods periods;
  final Map<String, dynamic>? home;
  const _Cash({required this.from, required this.periods, required this.home});

  static String _bal(num b) => b > 0 ? 'PKR ${amount(b)}' : b < 0 ? 'Advance PKR ${amount(b)}' : 'Settled';

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final water = (home?['water'] as num?) ?? 0, limit = (home?['creditLimit'] as num?) ?? 0;
    final summary = _Summary(
      label: water > 0 ? 'Water bill · you owe' : water < 0 ? 'Water bill · advance' : 'Water bill · settled',
      value: water > 0 ? '- ${amount(water)}' : water < 0 ? '+ ${amount(water)}' : '0',
      color: Color(water > 0 ? CB.red : water < 0 ? CB.green : CB.teal),
      text: water < 0
          ? 'Your advance pays for your next deliveries. Credit limit PKR ${amount(limit)}.'
          : 'Credit limit PKR ${amount(limit)}. Pay the rider in cash, or send it by JazzCash or bank transfer.',
    );
    final table = ref.watch(statementProvider(from)).when(
          loading: _loading,
          error: (e, _) => _error(e),
          data: (s) {
            final rows = List<Map>.from(s['rows']);
            return _Card(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                _Band('Closing balance', _bal(s['closing']), top: true),
                for (final r in rows) _CashLine(r),
                if (rows.isEmpty) const _Empty('Nothing in this period.'),
                _Band('Opening balance', _bal(s['opening']), strong: false, thickTop: true),
              ]),
            );
          },
        );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [summary, _History(title: 'Cash statement', periods: periods, table: table)]);
  }
}

class _CashLine extends StatelessWidget {
  final Map r;
  const _CashLine(this.r);
  @override
  Widget build(BuildContext context) {
    final charge = (r['debit'] as num) > 0;
    final bal = r['balance'] as num;
    return Container(
      decoration: const BoxDecoration(border: Border(top: BorderSide(color: _divider))),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(statementTitle(r), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(CB.ink))),
          const SizedBox(height: 3),
          Text(_sub(r['postingDate'], r['ref']), style: const TextStyle(fontSize: 11, color: Color(CB.muted))),
        ])),
        const SizedBox(width: 12),
        SizedBox(
          width: 88,
          child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(charge ? '- ${amount(r['debit'])}' : '+ ${amount(r['credit'])}',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(charge ? CB.red : CB.green))),
            const SizedBox(height: 3),
            Text(bal < 0 ? 'Adv ${amount(bal)}' : 'Bal ${amount(bal)}', style: const TextStyle(fontSize: 11, color: Color(CB.muted))),
          ]),
        ),
      ]),
    );
  }
}

// ── Bottles ────────────────────────────────────────────────────────────────────

class _Bottles extends ConsumerWidget {
  final String? from;
  final _Periods periods;
  const _Bottles({required this.from, required this.periods});
  static const _names = {'delivery': 'Delivery', 'empties': 'Empties taken back', 'rental': 'Bottles rented', 'return': 'Bottles returned at the branch', 'opening': 'Bottles when your account opened', 'adjust': 'Adjustment'};

  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(bottlesProvider).when(
        loading: () => SliverToBoxAdapter(child: _loading()),
        error: (e, _) => SliverToBoxAdapter(child: _error(e)),
        data: (s) {
          final rows = List<Map>.from(s['rows'])
              .where((r) => r['kind'] != 'deposit-money' && (r['bottlesChange'] ?? 0) != 0 && (from == null || (r['date'] as String).compareTo(from!) >= 0))
              .toList();
          final now = s['bottles'] as num;
          // Before the oldest line shown (rows are newest first).
          final start = rows.isEmpty ? now : (rows.last['bottles'] as num) - (rows.last['bottlesChange'] as num);
          return _StickyHistory(
            title: 'Bottle history',
            periods: periods,
            footnote: 'Only visits that changed the count are listed — a full-for-empty swap is not.\n+ more bottles left with you (more full given than empties taken back, or rented).  − bottles returned.',
            head: [
              const _Head([('Change', 56), ('With you', 64)]),
              _Band('At the start', '$start', top: true, strong: false),
            ],
            lines: [
                for (final r in rows.reversed) // oldest first
                  _Row3(
                    title: _names[r['kind']] ?? '${r['kind']}',
                    sub: _sub(r['date'], r['ref']),
                    change: '${(r['bottlesChange'] as num) > 0 ? '+' : '−'}${(r['bottlesChange'] as num).abs()}',
                    changeColor: Color((r['bottlesChange'] as num) > 0 ? CB.red : CB.green),
                    value: '${r['bottles']}',
                  ),
                if (rows.isEmpty) const _Empty('No change in your bottles in this period.'),
                _Row3(title: 'Now', change: '', value: '$now', band: true),
            ],
          );
        },
      );
}

/// Table row: details (title + sub), change column (56) and value column (64).
class _Row3 extends StatelessWidget {
  final String title, change, value;
  final String? sub;
  final Color changeColor;
  final bool band;
  const _Row3({required this.title, required this.change, required this.value, this.sub, this.changeColor = const Color(CB.ink), this.band = false});
  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: band ? _tint : null, border: const Border(top: BorderSide(color: _divider))),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: TextStyle(fontSize: 13, fontWeight: band ? FontWeight.w700 : FontWeight.w600, color: const Color(CB.ink))),
            if (sub != null) ...[const SizedBox(height: 3), Text(sub!, style: const TextStyle(fontSize: 11, color: Color(CB.muted)))],
          ])),
          const SizedBox(width: 12),
          SizedBox(width: 56, child: Text(change, textAlign: TextAlign.right, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: changeColor))),
          const SizedBox(width: 12),
          SizedBox(width: 64, child: Text(value, textAlign: TextAlign.right, style: TextStyle(fontSize: 13, fontWeight: band ? FontWeight.w700 : FontWeight.w600, color: const Color(CB.ink)))),
        ]),
      );
}

// ── Deposit ────────────────────────────────────────────────────────────────────

// Hidden for now (not on the tab bar); kept to bring back.
// ignore: unused_element
class _Deposit extends ConsumerWidget {
  final String? from;
  final _Periods periods;
  const _Deposit({required this.from, required this.periods});

  static String _due(num d) => d > 0 ? 'To pay ${amount(d)}' : d < 0 ? 'Refund ${amount(d)}' : 'Settled';
  static Color _dueColor(num d) => Color(d > 0 ? CB.red : d < 0 ? CB.green : CB.muted);

  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(bottlesProvider).when(
        loading: _loading,
        error: (e, _) => _error(e),
        data: (s) {
          final needed = (s['needed'] as num).toInt(), paid = (s['paid'] as num).toInt(), due = (s['due'] as num).toInt();
          final all = List<Map>.from(s['rows']).where((r) => (r['depositNeededChange'] ?? 0) != 0 || (r['depositPaidChange'] ?? 0) != 0).toList();
          // Amount still to pay after each line, worked back from today's figure (rows are newest first).
          final after = <num>[];
          num d = due;
          for (final r in all) {
            after.add(d);
            d = d - ((r['depositNeededChange'] ?? 0) as num) + ((r['depositPaidChange'] ?? 0) as num);
          }
          final shown = [for (var i = 0; i < all.length; i++) if (from == null || (all[i]['date'] as String).compareTo(from!) >= 0) i];
          final start = shown.isEmpty ? due : after[shown.last] - ((all[shown.last]['depositNeededChange'] ?? 0) as num) + ((all[shown.last]['depositPaidChange'] ?? 0) as num);
          final pct = needed > 0 ? (paid / needed).clamp(0.0, 1.0) : 1.0;

          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _Summary(
              label: due > 0 ? 'Deposit still to pay' : due < 0 ? 'Cyan Bay owes you' : 'Deposit',
              value: due == 0 ? 'Settled' : 'PKR ${amount(due)}',
              color: Color(due > 0 ? CB.red : due < 0 ? CB.green : CB.teal),
              trailing: needed > 0
                  ? Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(color: const Color(0xFFE8F6EC), borderRadius: BorderRadius.circular(999)),
                      child: Text('${(pct * 100).round()}% paid', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(CB.green))),
                    )
                  : null,
              extra: [
                const SizedBox(height: 10),
                ClipRRect(
                  borderRadius: BorderRadius.circular(999),
                  child: LinearProgressIndicator(value: pct, minHeight: 8, color: const Color(CB.green), backgroundColor: const Color(0xFFF3D3D0)),
                ),
                const SizedBox(height: 14),
                Row(children: [
                  Expanded(child: _Mini('Bottles', '${s['bottles']}')),
                  const SizedBox(width: 8),
                  Expanded(child: _Mini('Needed', amount(needed))),
                  const SizedBox(width: 8),
                  Expanded(child: _Mini('Paid', amount(paid))),
                ]),
              ],
              text: due > 0
                  ? 'Your payments clear the water bill first, then this deposit.'
                  : due < 0
                      ? 'You returned bottles you had paid a deposit for.'
                      : 'Your deposit matches the bottles with you.',
            ),
            _History(
              title: 'Deposit history',
              periods: periods,
              footnote: 'Every 19L bottle with you needs a refundable deposit. Bottles already with you keep the rate of the day they went out. Return an empty to reduce it.',
              table: _Card(
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  const _Head([('Balance', 96)]),
                  _DepositRow(title: 'Now', notes: const [], balance: _due(due), balanceColor: _dueColor(due), band: true),
                  for (final i in shown) _depositRow(all[i], after[i]),
                  if (shown.isEmpty) const _Empty('No deposit changes in this period.'),
                  _Band('At the start', _due(start), strong: false, thickTop: true),
                ]),
              ),
            ),
          ]);
        },
      );

  static Widget _depositRow(Map r, num dueAfter) {
    final nc = (r['depositNeededChange'] ?? 0) as num, pc = (r['depositPaidChange'] ?? 0) as num;
    final money = r['kind'] == 'deposit-money';
    return _DepositRow(
      title: _depositTitle(r),
      notes: [
        if (nc != 0) ('Deposit needed ${nc > 0 ? '+' : '−'} PKR ${amount(nc)}', Color(nc > 0 ? CB.red : CB.green)),
        if (pc != 0 && !money) ('${pc > 0 ? 'Paid to deposit' : 'Refunded'} PKR ${amount(pc)}', const Color(CB.green)),
        if (money) ('${pc > 0 ? '+' : '−'} PKR ${amount(pc)}', Color(pc > 0 ? CB.green : CB.muted)),
      ],
      sub: _sub(r['date'], r['ref']),
      balance: _due(dueAfter),
      balanceColor: _dueColor(dueAfter),
    );
  }
}

class _DepositRow extends StatelessWidget {
  final String title, balance;
  final String? sub;
  final List<(String, Color)> notes;
  final Color balanceColor;
  final bool band;
  const _DepositRow({required this.title, required this.notes, required this.balance, required this.balanceColor, this.sub, this.band = false});
  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: band ? _tint : null, border: const Border(top: BorderSide(color: _divider))),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: TextStyle(fontSize: 13, fontWeight: band ? FontWeight.w700 : FontWeight.w600, color: const Color(CB.ink))),
            for (final n in notes) ...[const SizedBox(height: 3), Text(n.$1, style: TextStyle(fontSize: 12, color: n.$2))],
            if (sub != null) ...[const SizedBox(height: 3), Text(sub!, style: const TextStyle(fontSize: 11, color: Color(CB.muted)))],
          ])),
          const SizedBox(width: 12),
          SizedBox(width: 96, child: Text(balance, textAlign: TextAlign.right, style: TextStyle(fontSize: band ? 13 : 12, fontWeight: FontWeight.w700, color: balanceColor))),
        ]),
      );
}

class _Mini extends StatelessWidget {
  final String label, value;
  const _Mini(this.label, this.value);
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        decoration: BoxDecoration(color: _tint, borderRadius: BorderRadius.circular(10)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w500, color: Color(CB.muted))),
          const SizedBox(height: 2),
          Text(value, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Color(CB.ink))),
        ]),
      );
}

// ── Points ─────────────────────────────────────────────────────────────────────

class _Points extends ConsumerWidget {
  final String? from;
  final _Periods periods;
  const _Points({required this.from, required this.periods});
  static const _names = {'earn': 'Earned', 'hold': 'Held for a store order', 'release': 'Back from a cancelled order', 'redeem': 'Used in the store', 'expire': 'Expired', 'adjust': 'Adjustment'};

  @override
  Widget build(BuildContext context, WidgetRef ref) => ref.watch(pointsProvider).when(
        loading: () => SliverToBoxAdapter(child: _loading()),
        error: (e, _) => SliverToBoxAdapter(child: _error(e)),
        data: (p) {
          final lines = List<Map>.from(p['lines']).where((l) => from == null || (l['date'] as String).compareTo(from!) >= 0).toList();
          final available = p['available'] as num;
          final closing = lines.isEmpty ? available : lines.first['balance'] as num;
          final opening = lines.isEmpty ? available : (lines.last['balance'] as num) - (lines.last['pts'] as num);
          return _StickyHistory(
            title: 'Loyalty points history',
            periods: periods,
            head: [
              const _Head([('Points', 44), ('Bal.', 40)], leftWidth: 48, leftLabel: 'Date'),
              _Band('Opening balance', '$opening', top: true, strong: false),
            ],
            lines: [
                for (final l in lines.reversed) _PointsRow(l, _names), // oldest first
                if (lines.isEmpty) const _Empty('No points in this period.'),
                _Band('Closing balance', '$closing', thickTop: true),
            ],
          );
        },
      );
}

class _PointsRow extends StatelessWidget {
  final Map l;
  final Map<String, String> names;
  const _PointsRow(this.l, this.names);
  @override
  Widget build(BuildContext context) {
    final pts = l['pts'] as num;
    return Container(
      decoration: const BoxDecoration(border: Border(top: BorderSide(color: _divider))),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 48, child: Text(shortDate(l['date']), style: const TextStyle(fontSize: 12, color: Color(CB.muted)))),
        const SizedBox(width: 12),
        Expanded(child: Text('${names[l['kind']] ?? l['kind']}${l['note'] != null ? ' · ${l['note']}' : ''}', style: const TextStyle(fontSize: 12, color: Color(CB.ink)))),
        const SizedBox(width: 12),
        SizedBox(width: 44, child: Text('${pts > 0 ? '+' : '−'}${pts.abs()}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(pts > 0 ? CB.green : CB.red)))),
        const SizedBox(width: 12),
        SizedBox(width: 40, child: Text('${l['balance']}', textAlign: TextAlign.right, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(CB.ink)))),
      ]),
    );
  }
}
