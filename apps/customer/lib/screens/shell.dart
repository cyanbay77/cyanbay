import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config.dart';
import '../providers.dart';
import '../widgets/svg_icon.dart';
import 'alerts_screen.dart';
import 'home_screen.dart';
import 'profile_screen.dart';
import 'qr_screen.dart';
import 'statement_screen.dart';
import 'store_screen.dart';

/// The five tabs. Home draws its own teal header under the status bar; the others sit below it.
class Shell extends ConsumerWidget {
  const Shell({super.key});

  static const _tabs = [('home', 'Home'), ('statement', 'Statement'), ('shop', 'Shop'), ('alerts', 'Notifications'), ('profile', 'Profile')];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tab = ref.watch(tabProvider);
    final qr = ref.watch(qrOpenProvider);
    void closeQr() => ref.read(qrOpenProvider.notifier).state = false;
    return PopScope(
      canPop: !qr, // the phone's back button closes My QR code first
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) closeQr();
      },
      child: Scaffold(
        body: Stack(children: [
          IndexedStack(index: tab, children: const [
            HomeScreen(),
            StatementScreen(),
            StoreScreen(),
            AlertsScreen(),
            ProfileScreen(),
          ]),
          if (qr) Positioned.fill(child: QrScreen(onBack: closeQr)),
        ]),
        // Figma "Tab Bar / Icons": white bar, the open tab on a light-teal rounded tile.
        bottomNavigationBar: Container(
          decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: Color(0xFFDCE7EA)))),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(6, 6, 6, 10),
              child: Row(children: [
                for (var i = 0; i < _tabs.length; i++)
                  Expanded(
                      child: _Tab(
                          icon: _tabs[i].$1,
                          label: _tabs[i].$2,
                          selected: i == tab,
                          onTap: () {
                            closeQr();
                            ref.read(tabProvider.notifier).state = i;
                          })),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

class _Tab extends StatelessWidget {
  final String icon, label;
  final bool selected;
  final VoidCallback onTap;
  const _Tab({required this.icon, required this.label, required this.selected, required this.onTap});
  @override
  Widget build(BuildContext context) {
    final color = Color(selected ? CB.teal : CB.muted);
    return Semantics(
      selected: selected,
      button: true,
      label: label,
      excludeSemantics: true,
      child: Material(
        color: selected ? const Color(0xFFE3F3F5) : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: SizedBox(
            height: 56,
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              SvgIcon(icon, size: 20, color: color),
              const SizedBox(height: 4),
              // "Notifications" is wider than a tab on a small phone: shrink it rather than cut it off.
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(label,
                    maxLines: 1,
                    softWrap: false,
                    style: TextStyle(fontFamily: 'Inter', fontSize: 11, fontWeight: selected ? FontWeight.w600 : FontWeight.w400, color: color)),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}
