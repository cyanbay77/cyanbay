import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../data/outbox.dart';
import '../data/providers.dart';
import '../format.dart';
import '../location.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/line_icon.dart';
import 'find_customer_screen.dart';
import 'handover_screen.dart';
import 'login_screen.dart';
import 'my_cash_screen.dart';
import 'noqr_screen.dart';
import 'scan_screen.dart';
import 'stop_screen.dart';
import 'tomorrow_screen.dart';

/// Today: cash with me, entries waiting to send, and the route (pending first, then delivered).
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  /// Opening a customer by typing the number is hidden for now; true shows the tile again.
  static const _showTypeNumber = false;

  /// Find customer, My cash and Tomorrow's route are hidden for now; true shows them again.
  static const _showNewActions = false;

  Future<void> _openCustomer(BuildContext context, WidgetRef ref, String number) async {
    try {
      final c = Map<String, dynamic>.from(await Api.i.get('/customers/by-number/${Uri.encodeComponent(number.trim())}'));
      if (!context.mounted) return;
      await Navigator.push(context, MaterialPageRoute(builder: (_) => StopScreen(customer: c)));
      ref.invalidate(routeProvider);
      ref.invalidate(summaryProvider);
    } on ApiError catch (e) {
      if (context.mounted) toast(context, e.status == 404 ? 'No customer with number $number.' : e.message);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final route = ref.watch(routeProvider);
    final summary = ref.watch(summaryProvider);
    Future<void> refresh() async {
      await Outbox.i.flush();
      ref.invalidate(routeProvider);
      ref.invalidate(summaryProvider);
    }

    Future<void> signOut() async {
      if (Outbox.i.items.isNotEmpty) { toast(context, 'Some entries are not sent yet. Get signal and wait for them first.'); return; }
      if (!await confirm(context, 'Sign out?', 'You will need your password to sign in again.', ok: 'Sign out', danger: true)) return;
      await RiderLocation.i.stop();
      await Api.i.post('/auth/logout', {'refreshToken': Session.refreshToken}).catchError((_) => null);
      await Session.clear();
      if (context.mounted) Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => const LoginScreen()), (_) => false);
    }

    const gap = SizedBox(height: 12);
    return Scaffold(
      body: Column(children: [
        _Header(route: route.valueOrNull, summary: summary, onSignOut: signOut),
        Expanded(
          child: RefreshIndicator(
            onRefresh: refresh,
            child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: pagePadding(context), children: [
              ListenableBuilder(
                listenable: Outbox.i,
                builder: (_, __) => Outbox.i.items.isEmpty
                    ? const SizedBox.shrink()
                    : Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: _InfoCard(
                          icon: Outbox.i.failed > 0 ? Icons.error_outline : Icons.cloud_upload_outlined,
                          title: Outbox.i.failed > 0 ? '${Outbox.i.failed} entr${Outbox.i.failed > 1 ? 'ies' : 'y'} not accepted' : '${Outbox.i.waiting} waiting to send',
                          text: Outbox.i.failed > 0 ? 'Tap to see why' : 'They go automatically when there is signal',
                          ink: Outbox.i.failed > 0 ? CB.redInk : CB.amberInk,
                          background: Outbox.i.failed > 0 ? CB.redBg : CB.amberBg,
                          border: Outbox.i.failed > 0 ? CB.redLine : CB.amberLine,
                          onTap: () => _showOutbox(context),
                        ),
                      ),
              ),
              ListenableBuilder(
                listenable: Outbox.i,
                builder: (_, __) => Outbox.i.others == 0
                    ? const SizedBox.shrink()
                    : Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: _InfoCard(icon: Icons.person_outline, title: '${Outbox.i.others} unsent from another rider', text: 'They are sent when that rider signs in on this phone'),
                      ),
              ),
              ListenableBuilder(
                listenable: RiderLocation.i,
                builder: (_, __) {
                  final s = RiderLocation.i.state;
                  if (s == 'on' || s == 'checking' || s == 'off') return const SizedBox.shrink();
                  final blocked = s == 'blocked';
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: _InfoCard(
                      icon: blocked ? Icons.location_off : Icons.location_disabled,
                      title: blocked ? 'Location is blocked' : 'Location is not available',
                      text: 'The office cannot see where you are. Deliveries still work. Tap to try again.',
                      ink: blocked ? CB.redInk : CB.amberInk,
                      background: blocked ? CB.redBg : CB.amberBg,
                      border: blocked ? CB.redLine : CB.amberLine,
                      onTap: RiderLocation.i.start,
                    ),
                  );
                },
              ),
              _Tiles(perRow: _showTypeNumber ? 3 : 2, [
                _ActionTile(icon: LineIconKind.qr, label: 'Scan QR code', hint: 'Open the customer', color: const Color(CB.teal), background: const Color(0xFFE3F3F5), onTap: () async {
                  final n = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanScreen()));
                  if (n != null && context.mounted) _openCustomer(context, ref, n);
                }),
                _ActionTile(icon: LineIconKind.pen, label: 'No QR code', hint: 'Admin allocates it', color: const Color(0xFF8A4B08), background: const Color(0xFFFFF1DC), onTap: () async {
                  await Navigator.push(context, MaterialPageRoute(builder: (_) => const NoQrScreen()));
                  ref.invalidate(summaryProvider);
                }),
                if (_showTypeNumber) _ActionTile(icon: LineIconKind.number, label: 'Type number', hint: 'Customer number, CB-…', color: const Color(0xFF5B3FC4), background: const Color(0xFFEFEDFF), onTap: () async {
                  final n = await _askNumber(context);
                  if (n != null && context.mounted) _openCustomer(context, ref, n);
                }),
              ]),
              const SizedBox(height: 10),
              _ActionTile(wide: true, icon: LineIconKind.cash, label: 'Hand over cash', hint: 'To the admin or owner', color: const Color(CB.green), background: const Color(0xFFE8F6EC), onTap: () async {
                await Navigator.push(context, MaterialPageRoute(builder: (_) => const HandoverScreen()));
                ref.invalidate(summaryProvider);
              }),
              if (_showNewActions) ...[
                const SizedBox(height: 16),
                const Text('New Actions', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                const SizedBox(height: 10),
                _Tiles(perRow: 3, [
                  _ActionTile(icon: LineIconKind.search, label: 'Find customer', hint: 'Name or mobile', color: const Color(0xFF1D5F99), background: const Color(0xFFDCEFFB), onTap: () async {
                    final n = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const FindCustomerScreen()));
                    if (n != null && context.mounted) _openCustomer(context, ref, n);
                  }),
                  _ActionTile(icon: LineIconKind.list, label: 'My cash', hint: 'Taken and given', color: const Color(0xFF5B3FC4), background: const Color(0xFFEFEDFF),
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const MyCashScreen()))),
                  _ActionTile(icon: LineIconKind.calendar, label: "Tomorrow's route", hint: 'Plan your load', color: const Color(0xFFA3246B), background: const Color(0xFFFCE8F3),
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const TomorrowScreen()))),
                ]),
              ],
              const SizedBox(height: 16),
              route.when(
                data: (r) {
                  final stops = List<Map<String, dynamic>>.from((r['stops'] as List).map((x) => Map<String, dynamic>.from(x)));
                  final done = stops.where((s) => s['status'] == 'delivered').toList();
                  final toDeliver = stops.where((s) => s['status'] != 'delivered').toList();
                  Widget tile(Map<String, dynamic> s) => Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: _StopTile(stop: s, onTap: () async {
                          await Navigator.push(context, MaterialPageRoute(builder: (_) => StopScreen(customer: Map<String, dynamic>.from(s['customer']), stop: s)));
                          ref.invalidate(routeProvider);
                          ref.invalidate(summaryProvider);
                        }),
                      );
                  return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
                      Expanded(child: Text("Today's deliveries", style: heading(19))),
                      Text('${done.length} of ${stops.length} done', style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
                    ]),
                    if (r['offline'] == true) ...[gap, const Notice.warn('Saved copy (no signal)')],
                    if (stops.isEmpty) ...[gap, const Panel(child: Text('No deliveries planned for today.', style: TextStyle(color: Color(CB.slate))))],
                    if (toDeliver.isNotEmpty) ...[gap, _SectionLabel('To deliver (${toDeliver.length})', const Color(CB.teal))],
                    for (final s in toDeliver) tile(s),
                    if (stops.isNotEmpty && toDeliver.isEmpty) ...[gap, const Notice.good("All of today's customers are done.")],
                    if (done.isNotEmpty) ...[const SizedBox(height: 16), _SectionLabel('Done today (${done.length})', const Color(CB.green))],
                    for (final s in done) tile(s),
                  ]);
                },
                loading: () => const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
                error: (e, _) => Notice.error('Could not load the route: $e'),
              ),
            ]),
          ),
        ),
      ]),
    );
  }

  Future<String?> _askNumber(BuildContext context) {
    final t = TextEditingController(text: 'CB-');
    return showDialog<String>(context: context, builder: (c) => AlertDialog(
      title: const Text('Customer number'),
      content: TextField(controller: t, autofocus: true, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(hintText: 'CB-000101'), onSubmitted: (v) => Navigator.pop(c, v)),
      actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Back')), FilledButton(onPressed: () => Navigator.pop(c, t.text), child: const Text('Open'))],
    ));
  }

  void _showOutbox(BuildContext context) {
    showModalBottomSheet(context: context, showDragHandle: true, builder: (c) => ListenableBuilder(listenable: Outbox.i, builder: (_, __) => ListView(padding: pagePadding(c).copyWith(top: 0), children: [
      Text('Not sent yet', style: heading(20)),
      for (final x in Outbox.i.items)
        Padding(
          padding: const EdgeInsets.only(top: 12),
          child: Panel(
            child: Row(children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(x.label, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                const SizedBox(height: 3),
                Text(x.status == 'failed' ? 'Not accepted: ${x.error}' : 'Waiting for signal', style: TextStyle(fontSize: 12, color: Color(x.status == 'failed' ? CB.redInk : CB.muted))),
              ])),
              if (x.status == 'failed') TextButton(style: TextButton.styleFrom(foregroundColor: const Color(CB.red)), onPressed: () async { if (await confirm(c, 'Remove this entry?', 'It was not accepted and will not be sent. Enter it again if needed.', ok: 'Remove', danger: true)) Outbox.i.discard(x.clientId); }, child: const Text('Remove')),
            ]),
          ),
        ),
    ])));
  }
}

/// Dark top of the page: who is signed in, the date, sign out and the cash in hand.
class _Header extends StatelessWidget {
  final Map<String, dynamic>? route;
  final AsyncValue<Map<String, dynamic>> summary;
  final VoidCallback onSignOut;
  const _Header({required this.route, required this.summary, required this.onSignOut});

  @override
  Widget build(BuildContext context) {
    const small = TextStyle(fontSize: 12, color: Color(CB.headerMuted));
    final areas = {for (final s in (route?['stops'] as List? ?? [])) if (s['customer']?['area'] != null) '${s['customer']['area']}'}.join(', ');
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Container(
        width: double.infinity,
        color: const Color(CB.ink),
        child: SafeArea(
          bottom: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(areas.isEmpty ? 'Rider' : 'Rider · $areas', maxLines: 1, overflow: TextOverflow.ellipsis, style: small),
                  const SizedBox(height: 2),
                  Text(Session.userName ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: heading(20, color: Colors.white)),
                ])),
                const SizedBox(width: 12),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text(todayLabelPk(), style: small),
                  const SizedBox(height: 6),
                  OutlinedButton(
                    onPressed: onSignOut,
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(48, 32),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      backgroundColor: Colors.transparent,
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
              summary.when(
                data: (s) => Container(
                  margin: const EdgeInsets.only(top: 12),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(color: const Color(CB.headerPanel), borderRadius: BorderRadius.circular(12)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Text('Cash with me', style: small),
                    const SizedBox(height: 2),
                    Text(pkr(s['cashWithMe'] ?? 0), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: Colors.white)),
                    if ((s['handoverInTransit'] ?? 0) > 0) Text('${pkr(s['handoverInTransit'])} handed over, waiting to be accepted', style: const TextStyle(fontSize: 12, color: Color(0xFFF3D3A6))),
                    const SizedBox(height: 2),
                    Text('${s['deliveries']} deliveries · ${s['bottles19Given']} × 19L given · ${s['empties19Back']} empties back', style: small),
                  ]),
                ),
                loading: () => const Padding(padding: EdgeInsets.only(top: 12), child: LinearProgressIndicator(color: Color(0xFF5FD0DE), backgroundColor: Color(CB.headerPanel))),
                error: (e, _) => const SizedBox.shrink(),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// The quick actions, [perRow] side by side and equally tall.
class _Tiles extends StatelessWidget {
  final List<Widget> tiles;
  final int perRow;
  const _Tiles(this.tiles, {required this.perRow});
  @override
  Widget build(BuildContext context) => Column(children: [
        for (var i = 0; i < tiles.length; i += perRow) ...[
          if (i > 0) const SizedBox(height: 10),
          IntrinsicHeight(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (var k = i; k < i + perRow; k++) ...[if (k > i) const SizedBox(width: 10), Expanded(child: k < tiles.length ? tiles[k] : const SizedBox())],
            ]),
          ),
        ],
      ]);
}

/// A quick action, as on the Branch app's home: icon on a coloured square, a label and a short hint.
/// [wide] is a bar over the full width: the icon on the left, the text beside it.
class _ActionTile extends StatelessWidget {
  final LineIconKind icon;
  final String label, hint;
  final Color color, background;
  final VoidCallback onTap;
  final bool wide;
  const _ActionTile({required this.icon, required this.label, required this.hint, required this.color, required this.background, required this.onTap, this.wide = false});
  @override
  Widget build(BuildContext context) {
    final square = Container(
      width: 42,
      height: 42,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(12)),
      child: LineIcon(icon, size: 22, color: color),
    );
    final small = Text(hint, textAlign: wide ? TextAlign.start : TextAlign.center, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w400, height: 1.2, color: Color(CB.muted)));
    return OutlinedButton(
        onPressed: onTap,
        style: OutlinedButton.styleFrom(
          minimumSize: Size(48, wide ? 64 : 116),
          padding: wide ? const EdgeInsets.symmetric(horizontal: 14, vertical: 10) : const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
          foregroundColor: const Color(CB.ink),
          textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 13, fontWeight: FontWeight.w600, height: 1.2),
        ),
        child: wide
            ? Row(children: [
                square,
                const SizedBox(width: 12),
                Expanded(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label), const SizedBox(height: 4), small])),
                const Icon(Icons.chevron_right, size: 24, color: Color(CB.muted)),
              ])
            : Column(mainAxisSize: MainAxisSize.min, children: [
                square,
                const SizedBox(height: 6),
                // side by side there is little room: larger text would split the words
                MediaQuery.withClampedTextScaling(maxScaleFactor: 1, child: Text(label, textAlign: TextAlign.center)),
                const SizedBox(height: 4),
                small,
              ]),
      );
  }
}

class _InfoCard extends StatelessWidget {
  final IconData icon;
  final String title, text;
  final int ink, background, border;
  final VoidCallback? onTap;
  const _InfoCard({required this.icon, required this.title, required this.text, this.ink = CB.slate, this.background = 0xFFFFFFFF, this.border = CB.line, this.onTap});
  @override
  Widget build(BuildContext context) => Panel(
        color: Color(background),
        border: Color(border),
        onTap: onTap,
        child: Row(children: [
          Icon(icon, color: Color(ink)),
          const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Color(ink))),
            Text(text, style: TextStyle(fontSize: 12, color: Color(ink))),
          ])),
          if (onTap != null) Icon(Icons.chevron_right, color: Color(ink)),
        ]),
      );
}

class _SectionLabel extends StatelessWidget {
  final String text;
  final Color color;
  const _SectionLabel(this.text, this.color);
  @override
  Widget build(BuildContext context) => Text(text.toUpperCase(), semanticsLabel: text, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, letterSpacing: 0.52, color: color));
}

class _StopTile extends StatelessWidget {
  final Map<String, dynamic> stop;
  final VoidCallback onTap;
  const _StopTile({required this.stop, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = Map<String, dynamic>.from(stop['customer']);
    final done = stop['status'] == 'delivered';
    final water = (stop['waterBalance'] ?? 0) as num, limit = c['creditLimit'] as num?;
    const small = TextStyle(fontSize: 12, color: Color(CB.muted));
    Widget line(Widget w) => Padding(padding: const EdgeInsets.only(top: 3), child: w);
    return Panel(
      onTap: onTap,
      color: done ? const Color(0xFFF8FBF9) : Colors.white,
      border: Color(done ? 0xFFD5E9DB : CB.line),
      child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${c['name']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
          if ((c['address'] ?? '').toString().isNotEmpty) line(Text(c['address'], style: small)),
          line(Text('${c['number']} · ${stop['bottles']} bottles · ${depositText(stop['depositDue'] ?? 0)}', style: small)),
          line(Text(waterText(water), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Color(limit != null && water > limit ? CB.red : CB.ink)))),
          if (done) line(Text('Delivered ${timePk(stop['deliveredAt'])}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(CB.green)))),
          if (stop['kind'] == 'offday') Padding(padding: const EdgeInsets.only(top: 7), child: Pill('Off-day booking: ${stop['offDay']?['qty'] ?? ''} × 19L', const Color(CB.purple))),
          if (stop['status'] == 'not-delivered') Padding(padding: const EdgeInsets.only(top: 7), child: Pill(stop['notDeliveredReason'] == null ? 'Not delivered' : 'Not delivered: ${stop['notDeliveredReason']}', const Color(CB.redInk))),
        ])),
        const SizedBox(width: 12),
        const Icon(Icons.chevron_right, color: Color(CB.muted)),
      ]),
    );
  }
}
