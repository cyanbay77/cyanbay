import 'dart:async';
import 'package:flutter/material.dart' hide Page;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../auth.dart';
import '../config.dart';
import '../data.dart';
import '../format.dart';
import '../location.dart';
import '../nav.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'close_screen.dart';
import 'entries_screen.dart';
import 'handover_screen.dart';
import 'home_screen.dart';
import 'ledger_screen.dart';
import 'store_screen.dart';
import 'tx_screen.dart';

const _home = 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10', _act = 'M12 5v14M5 12h14', _store = 'M6 7h12l-1 13H7zM9 7a3 3 0 0 1 6 0';
const _titles = {Page.home: 'Home', Page.entries: "Today's entries", Page.ledger: 'My ledger', Page.handover: 'Handover', Page.close: 'Close day', Page.store: 'Store'};
const _actions = [
  (Page.entries, 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5'),
  (Page.ledger, 'M4 5h16v14H4zM4 9h16M9 9v10'),
  (Page.handover, 'M4 12h12M12 6l6 6-6 6'),
  (Page.close, 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4'),
];

/// Header, the open screen, and the tabs. Also keeps what is shown fresh and the location shared.
class Shell extends ConsumerStatefulWidget {
  const Shell({super.key});
  @override
  ConsumerState<Shell> createState() => _ShellState();
}

class _ShellState extends ConsumerState<Shell> with WidgetsBindingObserver {
  bool sheet = false;
  Timer? _tick;
  String _day = todayPk();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    BranchLocation.i.start();
    _tick = Timer.periodic(const Duration(seconds: 30), (_) {
      BranchLocation.i.retry();
      if (_day != todayPk()) { _day = todayPk(); return refreshAll(ref); }
      ref.invalidate(homeProvider);
      ref.invalidate(handoversProvider);
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (s != AppLifecycleState.resumed) return;
    refreshAll(ref);
    BranchLocation.i.start();
  }

  void go(Page p) {
    setState(() => sheet = false);
    ScaffoldMessenger.of(context).clearSnackBars();
    FocusManager.instance.primaryFocus?.unfocus();
    ref.read(navProvider.notifier).state = Dest(p);
  }

  @override
  Widget build(BuildContext context) {
    final dest = ref.watch(navProvider), page = dest.page, home = ref.watch(homeProvider);
    Widget tab(String label, String icon, bool on, VoidCallback tap) => Expanded(
          child: Semantics(
            selected: on, button: true,
            child: Material(
              color: on ? const Color(CB.tealBg) : Colors.transparent,
              borderRadius: BorderRadius.circular(12),
              child: InkWell(
                borderRadius: BorderRadius.circular(12), onTap: tap,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 56),
                  child: Column(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, spacing: 3, children: [
                    PathIcon(icon, color: Color(on ? CB.teal : CB.muted), stroke: on ? 1.9 : 1.8),
                    Text(label, style: TextStyle(fontSize: 12, fontWeight: on ? FontWeight.w700 : FontWeight.w400, color: Color(on ? CB.teal : CB.muted))),
                  ]),
                ),
              ),
            ),
          ),
        );
    return PopScope(
      canPop: page == Page.home && !sheet,
      onPopInvokedWithResult: (popped, _) {
        if (popped) return;
        if (sheet) { setState(() => sheet = false); } else { go(Page.home); }
      },
      child: Stack(children: [
        Scaffold(
          body: Stack(children: [
            Column(children: [
              _Header(title: dest.form?.label ?? _titles[page]!, showCash: page == Page.home),
              Expanded(
                child: RefreshIndicator(
                  color: teal,
                  onRefresh: () async { refreshAll(ref); try { await ref.read(homeProvider.future); } catch (_) { /* shown on the screen */ } },
                  child: SingleChildScrollView(
                    key: ObjectKey(dest),
                    physics: const AlwaysScrollableScrollPhysics(),
                    keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                    padding: const EdgeInsets.all(14),
                    child: Gap(12, [
                      switch (page) {
                        Page.home => const HomeScreen(),
                        Page.entries => const EntriesScreen(),
                        Page.ledger => const LedgerScreen(),
                        Page.handover => const HandoverScreen(),
                        Page.close => const CloseScreen(),
                        Page.store => const StoreScreen(),
                        Page.form => TxScreen(form: dest.form!, entry: dest.entry),
                      },
                      Text(home.hasError ? 'Could not reach the server. What you see may be out of date.' : 'Live: reading and saving the shared database.', textAlign: TextAlign.center, style: s11),
                    ]),
                  ),
                ),
              ),
            ]),
            if (sheet) ...[
              Positioned.fill(child: Semantics(label: 'Close actions', button: true, child: GestureDetector(onTap: () => setState(() => sheet = false), child: const ColoredBox(color: Color(0x660F2A33))))),
              Positioned(left: 10, right: 10, bottom: 10, child: _sheet()),
            ],
          ]),
          bottomNavigationBar: DecoratedBox(
            decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: Color(CB.line)))),
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                child: Row(spacing: 6, children: [
                  tab('Home', _home, !sheet && (page == Page.home || page == Page.form), () => go(Page.home)),
                  tab('Actions', _act, sheet || _actions.any((a) => a.$1 == page), () { FocusManager.instance.primaryFocus?.unfocus(); setState(() => sheet = !sheet); }),
                  tab('Store', _store, !sheet && page == Page.store, () => go(Page.store)),
                ]),
              ),
            ),
          ),
        ),
        const LocationCover(),
      ]),
    );
  }

  Widget _sheet() {
    Widget tile((Page, String) a) => Expanded(
          child: OutlinedButton(
            style: OutlinedButton.styleFrom(minimumSize: const Size(48, 76), padding: const EdgeInsets.all(8), backgroundColor: const Color(CB.soft), foregroundColor: const Color(CB.ink), side: const BorderSide(color: Color(CB.line)), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 14, fontWeight: FontWeight.w600)),
            onPressed: () => go(a.$1),
            child: Column(mainAxisSize: MainAxisSize.min, spacing: 4, children: [PathIcon(a.$2, color: teal), Text(_titles[a.$1]!, textAlign: TextAlign.center)]),
          ),
        );
    return Material(
      color: Colors.white, elevation: 12, borderRadius: BorderRadius.circular(18),
      child: Padding(padding: const EdgeInsets.all(10), child: Gap(8, [Row(spacing: 8, children: [tile(_actions[0]), tile(_actions[1])]), Row(spacing: 8, children: [tile(_actions[2]), tile(_actions[3])])])),
    );
  }
}

class _Header extends ConsumerWidget {
  final String title;
  final bool showCash;
  const _Header({required this.title, required this.showCash});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    const sub = TextStyle(fontSize: 12, color: Color(CB.headerMuted)), small = TextStyle(fontSize: 11, color: Color(CB.headerMuted));
    final h = ref.watch(homeProvider).valueOrNull, me = Auth.i.me;
    Widget dot(String text, Color c, Color t) => Row(mainAxisSize: MainAxisSize.min, spacing: 6, children: [Container(width: 8, height: 8, decoration: BoxDecoration(color: c, shape: BoxShape.circle)), Flexible(child: Text(text, style: TextStyle(fontSize: 11, color: t)))]);
    return Container(
      width: double.infinity,
      color: const Color(CB.ink),
      padding: EdgeInsets.fromLTRB(18, 14 + MediaQuery.paddingOf(context).top, 18, 12),
      child: Gap(10, [
        Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 2, children: [
              Text('${me?.name} · ${me?.branch}', style: sub),
              Semantics(header: true, child: Text(title, style: heading(20, color: Colors.white))),
              ListenableBuilder(
                listenable: BranchLocation.i,
                builder: (_, _) => switch (BranchLocation.i.state) {
                  LocState.on => dot('Location shared', const Color(0xFF34C46A), const Color(0xFF9FE0B4)),
                  LocState.waiting => dot('Finding your location', const Color(CB.wait), const Color(CB.wait)),
                  LocState.unavailable => dot('Location not available', const Color(CB.wait), const Color(CB.wait)),
                  _ => const SizedBox(),
                },
              ),
            ]),
          ),
          Column(crossAxisAlignment: CrossAxisAlignment.end, spacing: 6, children: [
            const _Clock(),
            OutlinedButton(
              style: OutlinedButton.styleFrom(minimumSize: const Size(48, 32), padding: const EdgeInsets.symmetric(horizontal: 12), backgroundColor: Colors.transparent, foregroundColor: const Color(CB.headerMuted), side: const BorderSide(color: Color(0xFF5B7C86)), shape: const StadiumBorder(), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 12, fontWeight: FontWeight.w600)),
              onPressed: Auth.i.signOut, child: const Text('Sign out'),
            ),
          ]),
        ]),
        if (showCash)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(color: const Color(CB.headerPanel), borderRadius: BorderRadius.circular(12)),
            child: Row(spacing: 8, children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 2, children: [const Text('Cash with me', style: sub), Text('PKR ${h == null ? '…' : money(h.inHand)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: Colors.white))])),
              Column(crossAxisAlignment: CrossAxisAlignment.end, spacing: 2, children: [
                Text('Sales today PKR ${h == null ? '…' : fmt(h.salesToday)}', style: small),
                if ((h?.inTransit ?? 0) != 0) Text('PKR ${fmt(h!.inTransit)} in transit', style: small.copyWith(color: const Color(CB.wait))),
              ]),
            ]),
          ),
      ]),
    );
  }
}

class _Clock extends StatefulWidget {
  const _Clock();
  @override
  State<_Clock> createState() => _ClockState();
}

class _ClockState extends State<_Clock> {
  late final _t = Timer.periodic(const Duration(seconds: 15), (_) => setState(() {}));
  @override
  void initState() { super.initState(); _t; }
  @override
  void dispose() { _t.cancel(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Text('${dayLabel(todayPk())} · ${nowPk()}', style: const TextStyle(fontSize: 12, color: Color(CB.headerMuted)));
}

/// Asks for the location, and covers the app while it is blocked.
class LocationCover extends StatelessWidget {
  const LocationCover({super.key});
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: BranchLocation.i,
        builder: (_, _) {
          final loc = BranchLocation.i;
          if (loc.state == LocState.off) {
            return Positioned.fill(
              child: FullMessage(
                title: 'Location is needed',
                text: "Sales can't be recorded while location is blocked. Allow location for this app, then try again. The admin has been told.",
                button: 'Try again',
                onPressed: () async { if (await loc.needsSettings()) { await loc.openSettings(); } else { loc.askAgain(); } },
                extra: OutlinedButton(onPressed: Auth.i.signOut, child: const Text('Sign out')),
              ),
            );
          }
          if (loc.state != LocState.ask) return const SizedBox();
          return Positioned.fill(
            child: Material(
              color: const Color(0x8C0F2A33),
              child: Align(
                alignment: Alignment.bottomCenter,
                child: Container(
                  width: double.infinity,
                  padding: EdgeInsets.fromLTRB(20, 22, 20, 26 + MediaQuery.paddingOf(context).bottom),
                  decoration: const BoxDecoration(color: Colors.white, borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
                  child: Gap(12, [
                    Text('Share your location', style: heading(20)),
                    const Text('The admin and owner see where you are on the map while you are signed in and this app is open. Your phone asks next: choose “While using the app”.', style: TextStyle(color: Color(CB.slate), height: 1.45)),
                    FilledButton(style: FilledButton.styleFrom(backgroundColor: green), onPressed: loc.allow, child: const Text('Allow location')),
                    OutlinedButton(onPressed: loc.block, child: const Text('Block')),
                  ]),
                ),
              ),
            ),
          );
        },
      );
}
