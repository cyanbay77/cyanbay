import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/app_header.dart';
import '../widgets/common.dart';
import '../widgets/svg_icon.dart';
import 'auth_screen.dart';

/// Opens the My QR code page (the QR holds the customer number, for the rider or branch to scan).
void showQr(WidgetRef ref) => ref.read(qrOpenProvider.notifier).state = true;

/// Asks to confirm, ends the session and goes back to the sign-in screen. Used by Sign out in the header and on Profile.
Future<void> signOut(BuildContext context, WidgetRef ref) async {
  if (!await confirm(context, 'Sign out?', 'You will need your password to sign in again.', ok: 'Sign out')) return;
  await Api.i.post('/auth/logout', {'refreshToken': Session.refreshToken}).catchError((_) => null);
  await Session.clear();
  ref.read(tabProvider.notifier).state = 0;
  ref.read(qrOpenProvider.notifier).state = false;
  ref.read(offDayOpenProvider.notifier).state = false;
  if (context.mounted) Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => const AuthScreen()), (_) => false);
}

/// "I paid by JazzCash or bank": tells Cyan Bay about a payment. Top up on Home opens it too, when shown.
Future<void> reportPayment(BuildContext context) async {
  var method = 'jazz';
  final amount = TextEditingController(), refNo = TextEditingController();
  String? err;
  await showModalBottomSheet(context: context, isScrollControlled: true, showDragHandle: true, builder: (c) => StatefulBuilder(builder: (c, set) => Padding(
    padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.of(c).viewInsets.bottom + 16),
    child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Text('I paid Cyan Bay', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
      const SizedBox(height: 8),
      SegmentedButton<String>(segments: const [ButtonSegment(value: 'jazz', label: Text('JazzCash')), ButtonSegment(value: 'bank', label: Text('Bank transfer'))], selected: {method}, onSelectionChanged: (s) => set(() => method = s.first)),
      const SizedBox(height: 10),
      TextField(controller: amount, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Amount (PKR)')),
      const SizedBox(height: 10),
      TextField(controller: refNo, decoration: const InputDecoration(labelText: 'Transaction ID (TID) or reference')),
      if (err != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err!, style: const TextStyle(color: Color(CB.red)))),
      const SizedBox(height: 12),
      FilledButton(onPressed: () async {
        try {
          await Api.i.post('/me/payment-notices', {'method': method, 'amount': int.tryParse(amount.text.replaceAll(',', '')) ?? 0, 'reference': refNo.text});
          if (c.mounted) Navigator.pop(c);
          if (context.mounted) toast(context, 'Thanks. We will confirm it once we see it in our account.');
        } on ApiError catch (e) { set(() => err = e.message); }
      }, child: const Text('Send')),
    ]),
  )));
}

/// Profile (Figma "Profile"): my details, home delivery prices, my account,
/// then settings (change password, sign out).
class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  /// My QR code, "I paid by JazzCash or bank" and Report a problem are hidden for now; true shows them again.
  static const _showHelp = false;

  /// Booked off-day deliveries are only on their own page (OffDayScreen); true shows them here too.
  static const _showOffDay = false;

  /// "19L bottles on rent" is hidden for now (the number is on the Bottles page); true shows it again.
  static const _showBottles = false;
  static const _days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final acc = ref.watch(accountProvider);
    final home = ref.watch(homeProvider).valueOrNull;
    final bottles = _showBottles ? ref.watch(bottlesProvider).valueOrNull : null;
    // always on the page, also when the profile cannot be loaded
    final signOutRow = _Action('Sign out', danger: true, onTap: () => signOut(context, ref));
    final name = (acc.valueOrNull?['name'] ?? (home?['customer'] as Map?)?['name'] ?? '') as String;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: DefaultTextStyle.merge(
        style: const TextStyle(fontFamily: 'Inter', height: 1.21),
        child: Column(children: [
          AppHeader(name: name, home: home),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async => refreshAll(ref),
              child: acc.when(
                loading: () => ListView(padding: const EdgeInsets.all(16), children: [
                  const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())),
                  _Section('Settings', [signOutRow]),
                ]),
                error: (e, _) => ListView(padding: const EdgeInsets.all(16), children: [
                  Padding(padding: const EdgeInsets.symmetric(vertical: 24), child: LoadError(e, busy: acc.isLoading, onRetry: () => refreshAll(ref))),
                  _Section('Settings', [signOutRow]),
                ]),
                data: (a) {
                  final p = Map<String, dynamic>.from(a['prices'] ?? {});
                  final area = a['area'] as Map?;
                  final offDay = List<Map>.from((home?['offDay'] as List?) ?? const []);
                  const gap = SizedBox(height: 14);
                  return ListView(padding: const EdgeInsets.all(16), children: [
                    const Text('Profile', style: TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 20, color: Color(CB.ink))),
                    gap,
                    _Section('My details', [
                      _Kv('Name', '${a['name']}'),
                      _Kv('Customer ID', '${a['number']}'),
                      _Kv('Registered number', _phone('${a['phone']}')),
                      _Kv('Address', (a['address'] ?? '—') as String),
                      _Kv('Delivery days', area == null ? 'Set when your account is approved' : (area['deliveryDays'] as List).map((d) => _days[d as int]).join(', ')),
                    ]),
                    if (p['R19'] != null || p['R13'] != null || p['OFF'] != null) ...[
                      gap,
                      _Section('Home delivery', [
                        if (p['R19'] != null) _Kv('19L delivered', pkr(p['R19'])),
                        if (p['R13'] != null) _Kv('13L delivered', pkr(p['R13'])),
                        if (p['OFF'] != null) _Kv('Off-day delivery', '+ ${pkr(p['OFF'])} / bottle'),
                      ]),
                    ],
                    gap,
                    _Section('My account', [
                      _Kv('Credit limit', pkr(a['creditLimit'] ?? 0)),
                      if (bottles != null) _Kv('19L bottles on rent', '${bottles['bottles']}'),
                      if (p['DEP'] != null) _Kv('Bottle deposit', '${pkr(p['DEP'])} / bottle (refundable)'),
                    ]),
                    if (_showOffDay && offDay.isNotEmpty) ...[
                      gap,
                      _Section('My off-day delivery requests', [
                        for (final b in offDay) _OffDayLine(b),
                      ]),
                    ],
                    gap,
                    _Section('Settings', [
                      if (_showHelp) ...[
                        _Action('My QR code', onTap: () => showQr(ref)),
                        _Action('I paid by JazzCash or bank', sub: 'Pay to Cyan Bay, then tell us here. Helpline $helpline', onTap: () => reportPayment(context)),
                        _Action('Report a problem', onTap: () => _complain(context)),
                      ],
                      _Action('Change password', sub: 'With your current password', onTap: () => _password(context)),
                      signOutRow,
                    ]),
                  ]);
                },
              ),
            ),
          ),
        ]),
      ),
    );
  }

  /// 03001234567 → 0300 1234567
  static String _phone(String p) => p.length == 11 && !p.contains(' ') ? '${p.substring(0, 4)} ${p.substring(4)}' : p;

  Future<void> _complain(BuildContext context) async {
    final t = TextEditingController();
    final ok = await showDialog<bool>(context: context, builder: (d) => AlertDialog(title: const Text('Report a problem'), content: TextField(controller: t, maxLines: 4, decoration: const InputDecoration(hintText: 'What happened?')), actions: [TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Back')), FilledButton(onPressed: () => Navigator.pop(d, true), child: const Text('Send'))]));
    if (ok != true) return;
    try { await Api.i.post('/me/complaints', {'text': t.text}); if (context.mounted) toast(context, 'Thanks. The admin will contact you.'); } on ApiError catch (e) { if (context.mounted) toast(context, e.message); }
  }

  Future<void> _password(BuildContext context) async {
    final current = TextEditingController(), pw = TextEditingController(), again = TextEditingController();
    String? err;
    var busy = false;
    await showDialog(context: context, builder: (d) => StatefulBuilder(builder: (d, set) => AlertDialog(
      title: const Text('Change password'),
      content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: current, obscureText: true, decoration: const InputDecoration(labelText: 'Current password')),
        TextField(controller: pw, obscureText: true, decoration: const InputDecoration(labelText: 'New password (at least 6 characters)')),
        TextField(controller: again, obscureText: true, decoration: const InputDecoration(labelText: 'New password again')),
        if (err != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(err!, style: const TextStyle(color: Color(CB.red)))),
      ])),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')),
        FilledButton(onPressed: busy ? null : () async {
          if (pw.text != again.text) { set(() => err = 'The two passwords are not the same.'); return; }
          set(() { busy = true; err = null; });
          try {
            // other devices are signed out; this one goes on with the new tokens
            final r = await Api.i.post('/auth/password', {'currentPassword': current.text, 'newPassword': pw.text});
            await Session.save(access: r['accessToken'], refresh: r['refreshToken']);
            if (d.mounted) Navigator.pop(d);
            if (context.mounted) toast(context, 'Password changed.');
          } on ApiError catch (e) { if (d.mounted) set(() { busy = false; err = e.message; }); }
        }, child: const Text('Save')),
      ],
    )));
  }
}

/// White card with a tinted title band (Figma section card).
class _Section extends StatelessWidget {
  final String title;
  final List<Widget> rows;
  const _Section(this.title, this.rows);
  @override
  Widget build(BuildContext context) => Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
        foregroundDecoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFDCE7EA))),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Container(
            color: const Color(0xFFF6FAFB),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
            child: Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(CB.teal))),
          ),
          for (final r in rows) Container(decoration: const BoxDecoration(border: Border(top: BorderSide(color: Color(0xFFEEF3F4)))), child: r),
        ]),
      );
}

/// Label on the left, value in bold on the right.
class _Kv extends StatelessWidget {
  final String k, v;
  const _Kv(this.k, this.v);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(k, style: const TextStyle(fontSize: 13, color: Color(CB.muted))),
          const SizedBox(width: 16),
          Expanded(child: Text(v, textAlign: TextAlign.right, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(CB.ink)))),
        ]),
      );
}

/// An upcoming or today's off-day request: booking date, what and when, and its state.
class _OffDayLine extends StatelessWidget {
  final Map b;
  const _OffDayLine(this.b);
  @override
  Widget build(BuildContext context) {
    final delivered = b['status'] == 'DELIVERED';
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 54, child: Text(DateFormat('dd MMM').format(DateTime.parse(b['createdAt']).toUtc().add(const Duration(hours: 5))), style: const TextStyle(fontSize: 12, color: Color(CB.muted)))),
        const SizedBox(width: 8),
        Expanded(child: Text('${b['qty']} × 19L on ${dayComma(b['forDate'])}', style: const TextStyle(fontSize: 13, color: Color(CB.ink)))),
        const SizedBox(width: 8),
        Text(delivered ? 'Delivered' : 'Booked', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(delivered ? 0xFF1C5E33 : CB.purple))),
      ]),
    );
  }
}

/// A tappable row with an optional second line and a chevron.
class _Action extends StatelessWidget {
  final String title;
  final String? sub;
  final bool danger;
  final VoidCallback onTap;
  const _Action(this.title, {this.sub, this.danger = false, required this.onTap});
  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          child: Row(children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(danger ? CB.red : CB.ink))),
              if (sub != null) ...[const SizedBox(height: 2), Text(sub!, style: const TextStyle(fontSize: 12, color: Color(CB.muted)))],
            ])),
            const SizedBox(width: 8),
            SvgIcon('chevron_right', size: 16, color: Color(danger ? CB.red : CB.muted)),
          ]),
        ),
      );
}
