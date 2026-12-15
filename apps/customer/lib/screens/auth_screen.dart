import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../push.dart';
import 'shell.dart';

enum _Mode { welcome, signIn, signUp, code }

/// Welcome, sign in, create an account. New accounts and forgotten passwords use an SMS code, then a password.
class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  _Mode mode = _Mode.welcome;
  final phone = TextEditingController(), password = TextEditingController(), name = TextEditingController(), address = TextEditingController(), code = TextEditingController(), newPw = TextEditingController();
  bool busy = false;
  String? error, info;

  Future<void> _run(Future<void> Function() f) async {
    setState(() { busy = true; error = null; });
    try { await f(); } on ApiError catch (e) { setState(() => error = e.message); } finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> _done(Map d) async {
    await Session.save(access: d['accessToken'], refresh: d['refreshToken']);
    Push.register();
    if (!mounted) return;
    Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => const Shell()));
  }

  void signIn() => _run(() async {
        try { await _done(await Api.i.post('/auth/customer/login', {'phone': phone.text, 'password': password.text})); }
        on ApiError catch (e) { if (e.message.contains('SMS code')) { setState(() { mode = _Mode.code; info = null; }); await sendCode(); return; } rethrow; }
      });

  void signUp() => _run(() async {
        final r = await Api.i.post('/auth/customer/signup', {'name': name.text, 'phone': phone.text, 'address': address.text});
        setState(() { mode = _Mode.code; info = r['message']; });
      });

  Future<void> sendCode() async {
    await Api.i.post('/auth/otp/request', {'audience': 'customer', 'phone': phone.text, 'purpose': 'reset'});
    setState(() => info = 'We sent an SMS code to ${phone.text}.');
  }

  void verify() => _run(() async => _done(await Api.i.post('/auth/otp/verify', {'audience': 'customer', 'phone': phone.text, 'code': code.text, 'newPassword': newPw.text})));

  @override
  Widget build(BuildContext context) {
    Widget body;
    switch (mode) {
      case _Mode.welcome:
        body = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('Clean water at your door.', style: TextStyle(fontSize: 18, color: Color(CB.muted))),
          const SizedBox(height: 32),
          FilledButton(onPressed: () => setState(() => mode = _Mode.signIn), child: const Text('Sign in')),
          const SizedBox(height: 12),
          OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 52)), onPressed: () => setState(() => mode = _Mode.signUp), child: const Text('Create an account')),
        ]);
      case _Mode.signIn:
        body = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Mobile number', hintText: '03001234567')),
          const SizedBox(height: 12),
          TextField(controller: password, obscureText: true, decoration: const InputDecoration(labelText: 'Password'), onSubmitted: (_) => signIn()),
          const SizedBox(height: 16),
          FilledButton(onPressed: busy ? null : signIn, child: const Text('Sign in')),
          TextButton(onPressed: busy ? null : () => _run(() async { setState(() => mode = _Mode.code); await sendCode(); }), child: const Text('Forgot password')),
        ]);
      case _Mode.signUp:
        body = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(controller: name, decoration: const InputDecoration(labelText: 'Your name')),
          const SizedBox(height: 12),
          TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Mobile number', hintText: '03001234567')),
          const SizedBox(height: 12),
          TextField(controller: address, decoration: const InputDecoration(labelText: 'Address'), onSubmitted: (_) => signUp()),
          const SizedBox(height: 16),
          FilledButton(onPressed: busy ? null : signUp, child: const Text('Create account')),
          const Padding(padding: EdgeInsets.only(top: 8), child: Text('Cyan Bay approves new accounts and sets your delivery days and prices.', style: TextStyle(color: Color(CB.muted)))),
        ]);
      case _Mode.code:
        body = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, decoration: const InputDecoration(labelText: '6-digit SMS code')),
          TextField(controller: newPw, obscureText: true, decoration: const InputDecoration(labelText: 'New password (at least 6 characters)'), onSubmitted: (_) => verify()),
          const SizedBox(height: 16),
          FilledButton(onPressed: busy ? null : verify, child: const Text('Set password and continue')),
          TextButton(onPressed: busy ? null : () => _run(sendCode), child: const Text('Send the code again')),
        ]);
    }
    return Scaffold(
      body: SafeArea(child: ListView(padding: const EdgeInsets.all(24), children: [
        const SizedBox(height: 32),
        Row(children: [
          if (mode != _Mode.welcome) IconButton(onPressed: () => setState(() { mode = _Mode.welcome; error = null; info = null; }), icon: const Icon(Icons.arrow_back), tooltip: 'Back'),
          const Text('Cyan Bay', style: TextStyle(fontSize: 32, fontWeight: FontWeight.w700, color: Color(CB.teal))),
        ]),
        const SizedBox(height: 24),
        body,
        if (info != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(info!, style: const TextStyle(color: Color(CB.green)))),
        if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: Color(CB.red), fontWeight: FontWeight.w600))),
      ])),
    );
  }
}
