import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../providers.dart';
import '../widgets/svg_icon.dart';
import 'alerts_screen.dart';
import 'home_screen.dart';
import 'offday_screen.dart';
import 'profile_screen.dart';
import 'qr_screen.dart';
import 'statement_screen.dart';
import 'store_screen.dart';

/// The five tabs; Store and Profile are not in the bottom bar, they open from Home's tiles. Each draws the dark header (AppHeader) under the status bar.
class Shell extends ConsumerStatefulWidget {
  const Shell({super.key});
  @override
  ConsumerState<Shell> createState() => _ShellState();
}

class _ShellState extends ConsumerState<Shell> with WidgetsBindingObserver {
  /// The Off-day page has a navigator of its own, so that its order form opens above the tab bar, not over it.
  final _offDayNav = GlobalKey<NavigatorState>();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Back in the app: a booking may have been delivered or cancelled meanwhile, so Home and Your bookings load again.
  /// Asked for first, so that without a signal the page keeps what it shows instead of turning into an error.
  @override
  Future<void> didChangeAppLifecycleState(AppLifecycleState state) async {
    if (state != AppLifecycleState.resumed) return;
    try {
      await Api.i.get('/me/home');
    } on ApiError {
      return;
    }
    if (mounted) ref.invalidate(homeProvider);
  }

  static const _tabs = [('home', 'Home'), ('statement', 'Statement'), ('shop', 'Store'), ('alerts', 'Notifications'), ('profile', 'Profile')];
  static const _statement = 1, _shop = 2, _profile = 4;

  @override
  Widget build(BuildContext context) {
    final tab = ref.watch(tabProvider);
    final qr = ref.watch(qrOpenProvider);
    final offDay = ref.watch(offDayOpenProvider);
    final home = ref.watch(homeProvider);
    // Home has no tiles while the account waits for approval or when it could not be loaded: Profile (with Sign out)
    // is then in the bar, as there is no other way to it.
    final noTiles = home.hasError || (home.valueOrNull?['customer'] as Map?)?['status'] == 'PENDING';
    // pages opened from Home's tiles, without a tab of their own
    final fromHome = tab == _shop || tab == _profile || (tab == _statement && ref.watch(statementKindProvider) != 'all');
    // the pages shown over the tabs: My QR code and Off-day deliveries
    void closePages() {
      ref.read(qrOpenProvider.notifier).state = false;
      ref.read(offDayOpenProvider.notifier).state = false;
    }

    return PopScope(
      canPop: !qr && !offDay && !fromHome, // the phone's back button closes the open page, or goes back to Home, first
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (offDay && !qr && (_offDayNav.currentState?.canPop() ?? false)) return _offDayNav.currentState!.pop(); // the open form first
        if (!qr && !offDay) ref.read(tabProvider.notifier).state = 0;
        closePages();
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
          if (offDay)
            Positioned.fill(
              child: Navigator(key: _offDayNav, onGenerateRoute: (_) => MaterialPageRoute(builder: (_) => OffDayScreen(onBack: closePages))),
            ),
          if (qr) Positioned.fill(child: QrScreen(onBack: closePages)),
        ]),
        // Figma "Bottom bar", option A: dark like the header, the open tab on the wallet's panel colour.
        bottomNavigationBar: AnnotatedRegion<SystemUiOverlayStyle>(
          // the phone's own buttons below the bar: the same colour
          value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: const Color(CB.ink)),
          child: ColoredBox(
          color: const Color(CB.ink),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(6, 6, 6, 10),
              child: Row(children: [
                for (var i = 0; i < _tabs.length; i++)
                  if (i != _shop && (i != _profile || noTiles)) Expanded(
                      child: _Tab(
                          icon: _tabs[i].$1,
                          label: _tabs[i].$2,
                          selected: i == tab,
                          onTap: () {
                            closePages();
                            if (i == _statement) ref.read(statementKindProvider.notifier).state = 'all'; // not Bottles or Points
                            ref.read(tabProvider.notifier).state = i;
                          })),
              ]),
            ),
          ),
        )),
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
    final color = selected ? Colors.white : const Color(CB.headerMuted);
    return Semantics(
      selected: selected,
      button: true,
      label: label,
      excludeSemantics: true,
      child: Material(
        color: selected ? const Color(CB.headerPanel) : Colors.transparent,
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
