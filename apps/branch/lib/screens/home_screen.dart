import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config.dart';
import '../data.dart';
import '../forms.dart';
import '../nav.dart';
import '../widgets/common.dart';

const locked = Notice.error("Your day is closed. Only the owner can post or change today's entries. Handovers still work.");

/// The buttons for a new transaction.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final home = ref.watch(homeProvider);
    Widget tile(FormKey f) => OutlinedButton(
          style: OutlinedButton.styleFrom(minimumSize: const Size(48, 108), padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10), foregroundColor: const Color(CB.ink)),
          onPressed: () { ScaffoldMessenger.of(context).clearSnackBars(); ref.read(navProvider.notifier).state = Dest.newEntry(f); },
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(width: 42, height: 42, alignment: Alignment.center, decoration: BoxDecoration(color: f.bg, borderRadius: BorderRadius.circular(12)), child: PathIcon(f.icon, color: f.fg)),
            const SizedBox(height: 6),
            Text(f.label, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, height: 1.2)),
            const SizedBox(height: 4),
            Text(f.hint, textAlign: TextAlign.center, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w400, height: 1.2, color: Color(CB.muted))),
          ]),
        );
    const all = FormKey.values;
    return Gap(12, [
      ...loadError(home.error),
      if (home.valueOrNull?.closed == true) locked,
      const Text('New transaction', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
      Gap(10, [
        for (var i = 0; i < all.length; i += 3)
          IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [for (var k = i; k < i + 3; k++) Expanded(child: k < all.length ? tile(all[k]) : const SizedBox())])),
      ]),
    ]);
  }
}
