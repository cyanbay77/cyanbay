import 'package:flutter/material.dart';
import '../config.dart';
import '../format.dart';
import 'svg_icon.dart';

/// An amount's colour on the dark header: light red is owed, light green is an advance or a refund.
Color _onDark(int owed) => owed > 0 ? const Color(CB.headerRed) : owed < 0 ? const Color(CB.headerGreen) : Colors.white;

/// The panel in the dark header of Home and Statement: "Wallet balance", with Water Bill and Deposit beside it
/// ([onTap]: Home opens the statement; none on the statement itself).
/// The Top up button is hidden for now: pass `onTopUp: () => reportPayment(context)` to show it again.
class WalletPanel extends StatelessWidget {
  final int water, deposit;
  final num? limit; // null: not loaded, so not shown
  final VoidCallback? onTopUp, onTap;
  /// "Payment due · limit" under the amount is hidden for now; true shows it again.
  static const _showLimit = false;

  const WalletPanel({super.key, required this.limit, required this.water, required this.deposit, this.onTopUp, this.onTap});

  @override
  Widget build(BuildContext context) {
    const small = TextStyle(fontFamily: 'Inter', fontSize: 12, color: Color(CB.headerMuted));
    final total = water + deposit; // as on the statement: an advance or a refund is taken off (the API's totalToPay leaves it out)
    return Material(
      color: const Color(CB.headerPanel),
      borderRadius: BorderRadius.circular(12),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          // Each side is as wide as its text, so Water Bill and Deposit sit at the right edge.
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            Flexible(
                flex: 5,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Wallet balance', style: small),
              const SizedBox(height: 2),
              // a large amount on a small phone shrinks instead of breaking into two lines
              FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(signedOwed(total), maxLines: 1, softWrap: false, style: TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w700, fontSize: 28, height: 1.2, color: _onDark(total)))),
              if (_showLimit && limit != null) ...[
                const SizedBox(height: 2),
                Text(total > 0 ? '${onTopUp == null ? 'Payment due' : 'Top up to clear due'} · limit ${amount(limit!)}' : 'Credit limit ${amount(limit!)}', style: small.copyWith(fontSize: 11)),
              ],
            ])),
            const SizedBox(width: 12),
            Flexible(
                flex: 6,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              _Breakdown('drop', water < 0 ? 'Water advance' : 'Water Bill', water, onTap),
              _Breakdown('bottle', deposit < 0 ? 'Deposit refund' : 'Deposit', deposit, onTap),
            ])),
          ]),
          if (onTopUp != null) ...[
            const SizedBox(height: 10),
            FilledButton(
              onPressed: onTopUp,
              style: FilledButton.styleFrom(
                minimumSize: const Size(0, 44),
                backgroundColor: const Color(CB.teal),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              child: const Row(mainAxisSize: MainAxisSize.min, children: [
                SvgIcon('wallet', size: 20, color: Colors.white),
                SizedBox(width: 8),
                Text('Top up', style: TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 15)),
              ]),
            ),
          ],
          if (water < 0 || deposit < 0)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                  [if (water < 0) 'Your water advance of ${pkr(water)} pays for your next deliveries.', if (deposit < 0) 'Cyan Bay owes you ${pkr(deposit)} of deposit for bottles you returned.']
                      .join(' '),
                  style: small.copyWith(color: const Color(CB.headerGreen))),
            ),
        ]),
      ),
    );
  }
}

class _Breakdown extends StatelessWidget {
  final String icon, label;
  final int value;
  final VoidCallback? onTap;
  const _Breakdown(this.icon, this.label, this.value, this.onTap);
  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 3),
          // The amount goes below the label when a narrow phone has no room for both on one line.
          child: Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 6, runSpacing: 2, children: [
            Row(mainAxisSize: MainAxisSize.min, children: [
              SvgIcon(icon, size: 14, color: const Color(CB.headerMuted)),
              const SizedBox(width: 6),
              Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: Text('$label:', style: const TextStyle(fontFamily: 'Inter', fontSize: 12, color: Color(CB.headerMuted))))),
            ]),
            Text(signedOwed(value), style: TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 14, color: _onDark(value))),
          ]),
        ),
      );
}

/// The same panel for one number, in the header of the Bottles and Points pages: label, number and a line about it,
/// with the page's icon at the right edge. [warning] is a line that needs attention, in amber.
class CountPanel extends StatelessWidget {
  final String icon, label, value, text;
  final String? warning;
  const CountPanel({super.key, required this.icon, required this.label, required this.value, required this.text, this.warning});

  @override
  Widget build(BuildContext context) {
    const small = TextStyle(fontFamily: 'Inter', fontSize: 12, color: Color(CB.headerMuted));
    return Container(
      decoration: BoxDecoration(color: const Color(CB.headerPanel), borderRadius: BorderRadius.circular(12)),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: small),
            const SizedBox(height: 2),
            Text(value, style: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 18, color: Colors.white)),
            const SizedBox(height: 2),
            Text(text, style: small.copyWith(fontSize: 11, height: 1.35)),
          ])),
          const SizedBox(width: 16),
          SvgIcon(icon, size: 28, color: const Color(CB.headerMuted)),
        ]),
        if (warning != null)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(warning!, style: small.copyWith(color: const Color(CB.headerAmber))),
          ),
      ]),
    );
  }
}
