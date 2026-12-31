import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config.dart';
import '../format.dart';
import '../screens/profile_screen.dart' show signOut;

/// The dark top of every tab, laid out like the branch app's: customer number and area above the name, the date
/// and Sign out on the right, and on Home a panel below ([child], the wallet).
/// Draws under the status bar.
class AppHeader extends ConsumerWidget {
  final String name;
  /// The answer of /me/home (null until it has loaded): gives the customer number and area.
  final Map<String, dynamic>? home;
  final Widget? child;
  const AppHeader({super.key, required this.name, required this.home, this.child});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    const small = TextStyle(fontFamily: 'Inter', fontSize: 12, height: 1.21, color: Color(CB.headerMuted));
    final details = [(home?['customer'] as Map?)?['number'], home?['areaName']].whereType<String>().join(' · ');
    return Container(
      width: double.infinity,
      color: const Color(CB.ink),
      padding: EdgeInsets.fromLTRB(18, MediaQuery.paddingOf(context).top + 16, 18, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(details, maxLines: 1, overflow: TextOverflow.ellipsis, style: small),
            const SizedBox(height: 2),
            Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 20, height: 1.28, color: Colors.white)),
          ])),
          const SizedBox(width: 12),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(dayComma(todayPk()), style: small),
            const SizedBox(height: 6),
            OutlinedButton(
              onPressed: () => signOut(context, ref),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(48, 32),
                padding: const EdgeInsets.symmetric(horizontal: 12),
                foregroundColor: const Color(CB.headerMuted),
                side: const BorderSide(color: Color(0xFF5B7C86)),
                shape: const StadiumBorder(),
                textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 12, fontWeight: FontWeight.w600),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text('Sign out'),
            ),
          ]),
        ]),
        if (child != null) ...[const SizedBox(height: 10), child!],
      ]),
    );
  }
}
