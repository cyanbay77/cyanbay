import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../data/outbox.dart';
import '../data/providers.dart';
import '../format.dart';
import '../location.dart';
import '../widgets/common.dart';
import 'handover_screen.dart';
import 'login_screen.dart';
import 'noqr_screen.dart';
import 'scan_screen.dart';
import 'stop_screen.dart';

/// Today: cash with me, entries waiting to send, and the route (pending first, then delivered).
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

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

    return Scaffold(
      appBar: AppBar(
        title: Text('Today · ${Session.userName ?? ''}'),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () async {
              if (Outbox.i.items.isNotEmpty) { toast(context, 'Some entries are not sent yet. Get signal and wait for them first.'); return; }
              if (!await confirm(context, 'Sign out?', 'You will need your password to sign in again.', ok: 'Sign out')) return;
              await RiderLocation.i.stop();
              await Api.i.post('/auth/logout', {'refreshToken': Session.refreshToken}).catchError((_) => null);
              await Session.clear();
              if (context.mounted) Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => const LoginScreen()), (_) => false);
            },
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: refresh,
        child: ListView(padding: const EdgeInsets.all(12), children: [
          ListenableBuilder(
            listenable: Outbox.i,
            builder: (_, __) => Outbox.i.items.isEmpty
                ? const SizedBox.shrink()
                : Card(
                    color: Outbox.i.failed > 0 ? const Color(0xFFFDECEC) : const Color(0xFFFFF4E5),
                    child: ListTile(
                      leading: Icon(Outbox.i.failed > 0 ? Icons.error_outline : Icons.cloud_upload_outlined),
                      title: Text(Outbox.i.failed > 0 ? '${Outbox.i.failed} entr${Outbox.i.failed > 1 ? 'ies' : 'y'} not accepted' : '${Outbox.i.waiting} waiting to send'),
                      subtitle: Text(Outbox.i.failed > 0 ? 'Tap to see why' : 'They go automatically when there is signal'),
                      onTap: () => _showOutbox(context),
                    ),
                  ),
          ),
          ListenableBuilder(
            listenable: Outbox.i,
            builder: (_, __) => Outbox.i.others == 0
                ? const SizedBox.shrink()
                : Card(child: ListTile(leading: const Icon(Icons.person_outline), title: Text('${Outbox.i.others} unsent from another rider'), subtitle: const Text('They are sent when that rider signs in on this phone'))),
          ),
          ListenableBuilder(
            listenable: RiderLocation.i,
            builder: (_, __) {
              final s = RiderLocation.i.state;
              if (s == 'on' || s == 'checking' || s == 'off') return const SizedBox.shrink();
              return Card(
                color: s == 'blocked' ? const Color(0xFFFDECEC) : const Color(0xFFFFF4E5),
                child: ListTile(
                  leading: Icon(s == 'blocked' ? Icons.location_off : Icons.location_disabled),
                  title: Text(s == 'blocked' ? 'Location is blocked' : 'Location is not available'),
                  subtitle: const Text('The office cannot see where you are. Deliveries still work. Tap to try again.'),
                  onTap: RiderLocation.i.start,
                ),
              );
            },
          ),
          summary.when(
            data: (s) => Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text('Cash with me', style: TextStyle(color: Color(CB.muted))),
                  Text(pkr(s['cashWithMe'] ?? 0), style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w700)),
                  if ((s['handoverInTransit'] ?? 0) > 0) Text('${pkr(s['handoverInTransit'])} handed over, waiting to be accepted', style: const TextStyle(color: Color(CB.amber))),
                  const SizedBox(height: 8),
                  Text('${s['deliveries']} deliveries · ${s['bottles19Given']} × 19L given · ${s['empties19Back']} empties back'),
                ]),
              ),
            ),
            loading: () => const LinearProgressIndicator(),
            error: (e, _) => const SizedBox.shrink(),
          ),
          const SizedBox(height: 8),
          Row(children: [
            Expanded(child: FilledButton.icon(icon: const Icon(Icons.qr_code_scanner), label: const Text('Scan QR'), onPressed: () async {
              final n = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanScreen()));
              if (n != null && context.mounted) _openCustomer(context, ref, n);
            })),
            const SizedBox(width: 8),
            Expanded(child: OutlinedButton.icon(icon: const Icon(Icons.keyboard), label: const Text('Type number'), style: OutlinedButton.styleFrom(minimumSize: const Size(48, 52)), onPressed: () async {
              final n = await _askNumber(context);
              if (n != null && context.mounted) _openCustomer(context, ref, n);
            })),
          ]),
          const SizedBox(height: 8),
          Row(children: [
            Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)), onPressed: () async {
              await Navigator.push(context, MaterialPageRoute(builder: (_) => const NoQrScreen()));
              ref.invalidate(summaryProvider);
            }, child: const Text('No QR sale'))),
            const SizedBox(width: 8),
            Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)), onPressed: () async {
              await Navigator.push(context, MaterialPageRoute(builder: (_) => const HandoverScreen()));
              ref.invalidate(summaryProvider);
            }, child: const Text('Hand over cash'))),
          ]),
          const SizedBox(height: 16),
          route.when(
            data: (r) {
              final stops = List<Map<String, dynamic>>.from((r['stops'] as List).map((x) => Map<String, dynamic>.from(x)));
              final pending = stops.where((s) => s['status'] == 'pending').length;
              return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text('Route · $pending of ${stops.length} still to go${r['offline'] == true ? ' · saved copy (no signal)' : ''}', style: const TextStyle(fontWeight: FontWeight.w700, color: Color(CB.muted))),
                const SizedBox(height: 6),
                if (stops.isEmpty) const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('No deliveries planned for today.'))),
                for (final s in stops) _StopTile(stop: s, onTap: () async {
                  await Navigator.push(context, MaterialPageRoute(builder: (_) => StopScreen(customer: Map<String, dynamic>.from(s['customer']), stop: s)));
                  ref.invalidate(routeProvider);
                  ref.invalidate(summaryProvider);
                }),
              ]);
            },
            loading: () => const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
            error: (e, _) => Card(child: Padding(padding: const EdgeInsets.all(16), child: Text('Could not load the route: $e'))),
          ),
        ]),
      ),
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
    showModalBottomSheet(context: context, showDragHandle: true, builder: (c) => ListenableBuilder(listenable: Outbox.i, builder: (_, __) => ListView(padding: const EdgeInsets.all(12), children: [
      for (final x in Outbox.i.items)
        ListTile(
          title: Text(x.label),
          subtitle: Text(x.status == 'failed' ? 'Not accepted: ${x.error}' : 'Waiting for signal'),
          trailing: x.status == 'failed' ? TextButton(onPressed: () async { if (await confirm(c, 'Remove this entry?', 'It was not accepted and will not be sent. Enter it again if needed.', ok: 'Remove', danger: true)) Outbox.i.discard(x.clientId); }, child: const Text('Remove')) : null,
        ),
    ])));
  }
}

class _StopTile extends StatelessWidget {
  final Map<String, dynamic> stop;
  final VoidCallback onTap;
  const _StopTile({required this.stop, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = Map<String, dynamic>.from(stop['customer']);
    final st = stop['status'];
    final off = stop['kind'] == 'offday';
    final statusPill = st == 'delivered' ? Pill('Delivered ${timePk(stop['deliveredAt'])}', const Color(CB.green)) : st == 'not-delivered' ? Pill('Not delivered', const Color(CB.amber)) : const Pill('Pending', Color(CB.red));
    return Card(
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [Expanded(child: Text('${c['name']} · ${c['number']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))), statusPill]),
            if ((c['address'] ?? '').toString().isNotEmpty) Text(c['address'], style: const TextStyle(color: Color(CB.muted))),
            const SizedBox(height: 6),
            Wrap(spacing: 8, runSpacing: 4, children: [
              off ? Pill('Off-day · ${stop['offDay']?['qty'] ?? ''} × 19L', const Color(CB.purple)) : const Pill('Planned', Color(CB.teal)),
              Text(waterText(stop['waterBalance'] ?? 0)),
              Text('· ${stop['bottles']} bottles · ${depositText(stop['depositDue'] ?? 0)}'),
            ]),
            if (stop['notDeliveredReason'] != null) Text(stop['notDeliveredReason'], style: const TextStyle(color: Color(CB.amber))),
          ]),
        ),
      ),
    );
  }
}
