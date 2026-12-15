import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../format.dart';
import '../providers.dart';
import '../widgets/common.dart';
import 'auth_screen.dart';

/// Shows the customer's QR code (it holds the customer number) for the rider or branch to scan.
void showQr(BuildContext context, Map c) {
  showDialog(context: context, builder: (d) => AlertDialog(
    title: Text('${c['name']} · ${c['number']}'),
    content: SizedBox(width: 240, height: 260, child: Column(children: [
      QrImageView(data: c['number'], size: 220, backgroundColor: Colors.white),
      const Text('Show this to the rider or at the branch.', style: TextStyle(fontSize: 12, color: Color(CB.muted))),
    ])),
    actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Close'))],
  ));
}

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final acc = ref.watch(accountProvider);
    return acc.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => ListView(children: [Text('$e')]),
      data: (a) {
        final p = Map<String, dynamic>.from(a['prices'] ?? {});
        final area = a['area'] as Map?;
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        Widget kv(String k, String v) => Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [SizedBox(width: 140, child: Text(k, style: const TextStyle(color: Color(CB.muted)))), Expanded(child: Text(v, style: const TextStyle(fontWeight: FontWeight.w600)))]));
        return ListView(padding: const EdgeInsets.all(14), children: [
          const Text('Profile', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(children: [
            kv('Name', a['name']), kv('Customer ID', a['number']), kv('Registered number', a['phone']), kv('Address', a['address'] ?? '—'),
            kv('Delivery days', area == null ? 'Set when your account is approved' : (area['deliveryDays'] as List).map((d) => days[d as int]).join(', ')),
            kv('Credit limit', pkr(a['creditLimit'] ?? 0)),
          ]))),
          const SizedBox(height: 10),
          if (p.isNotEmpty) Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('My prices', style: TextStyle(fontWeight: FontWeight.w700)),
            if (p['R19'] != null) kv('19L delivered', pkr(p['R19'])),
            if (p['R13'] != null) kv('13L delivered', pkr(p['R13'])),
            if (p['OFF'] != null) kv('Off-day delivery', '+ ${pkr(p['OFF'])} / bottle'),
            if (p['DEP'] != null) kv('Bottle deposit', '${pkr(p['DEP'])} / bottle (refundable)'),
          ]))),
          const SizedBox(height: 10),
          Card(child: Column(children: [
            ListTile(leading: const Icon(Icons.qr_code), title: const Text('My QR code'), onTap: () => showQr(context, a)),
            ListTile(leading: const Icon(Icons.payments_outlined), title: const Text('I paid by JazzCash or bank'), subtitle: Text('Pay to Cyan Bay, then tell us here. Helpline $helpline'), onTap: () => _paid(context, ref)),
            ListTile(leading: const Icon(Icons.report_problem_outlined), title: const Text('Report a problem'), onTap: () => _complain(context)),
            ListTile(leading: const Icon(Icons.lock_reset), title: const Text('Change password'), subtitle: const Text('We send an SMS code to your registered number'), onTap: () => _password(context, a['phone'])),
            ListTile(leading: const Icon(Icons.logout, color: Color(CB.red)), title: const Text('Sign out', style: TextStyle(color: Color(CB.red))), onTap: () async {
              if (!await confirm(context, 'Sign out?', 'You will need your password to sign in again.', ok: 'Sign out')) return;
              await Api.i.post('/auth/logout', {'refreshToken': Session.refreshToken}).catchError((_) => null);
              await Session.clear();
              ref.read(tabProvider.notifier).state = 0;
              if (context.mounted) Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => const AuthScreen()), (_) => false);
            }),
          ])),
        ]);
      },
    );
  }

  Future<void> _paid(BuildContext context, WidgetRef ref) async {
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

  Future<void> _complain(BuildContext context) async {
    final t = TextEditingController();
    final ok = await showDialog<bool>(context: context, builder: (d) => AlertDialog(title: const Text('Report a problem'), content: TextField(controller: t, maxLines: 4, decoration: const InputDecoration(hintText: 'What happened?')), actions: [TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Back')), FilledButton(onPressed: () => Navigator.pop(d, true), child: const Text('Send'))]));
    if (ok != true) return;
    try { await Api.i.post('/me/complaints', {'text': t.text}); if (context.mounted) toast(context, 'Thanks. The admin will contact you.'); } on ApiError catch (e) { if (context.mounted) toast(context, e.message); }
  }

  Future<void> _password(BuildContext context, String phone) async {
    try { await Api.i.post('/auth/otp/request', {'audience': 'customer', 'phone': phone, 'purpose': 'reset'}); } on ApiError catch (e) { if (context.mounted) toast(context, e.message); return; }
    if (!context.mounted) return;
    final code = TextEditingController(), pw = TextEditingController();
    String? err;
    await showDialog(context: context, builder: (d) => StatefulBuilder(builder: (d, set) => AlertDialog(
      title: const Text('Change password'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        Text('We sent a 6-digit code to $phone.', style: const TextStyle(fontSize: 13)),
        TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, decoration: const InputDecoration(labelText: 'Code')),
        TextField(controller: pw, obscureText: true, decoration: const InputDecoration(labelText: 'New password')),
        if (err != null) Text(err!, style: const TextStyle(color: Color(CB.red))),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')),
        FilledButton(onPressed: () async {
          try {
            final r = await Api.i.post('/auth/otp/verify', {'audience': 'customer', 'phone': phone, 'code': code.text, 'newPassword': pw.text});
            await Session.save(access: r['accessToken'], refresh: r['refreshToken']);
            if (d.mounted) Navigator.pop(d);
            if (context.mounted) toast(context, 'Password changed.');
          } on ApiError catch (e) { set(() => err = e.message); }
        }, child: const Text('Save')),
      ],
    )));
  }
}
