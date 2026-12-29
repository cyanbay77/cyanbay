import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../data/outbox.dart';
import '../widgets/common.dart';
import 'home_screen.dart';

/// Sign in with mobile number and password. First sign-in and forgotten password: SMS code, then a new password.
class LoginScreen extends StatefulWidget {
  /// Why the rider is here again (the session ended).
  final String? notice;
  const LoginScreen({super.key, this.notice});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final phone = TextEditingController(), password = TextEditingController(), code = TextEditingController(), newPw = TextEditingController();
  bool codeMode = false, codeSent = false, busy = false;
  String? error;

  Future<void> _done(Map data) async {
    final user = data['user'] as Map?;
    if (user == null || user['role'] != 'RIDER') {
      setState(() => error = 'This app is for riders. Use the Cyan Bay web app for other roles.');
      return;
    }
    await Session.save(access: data['accessToken'], refresh: data['refreshToken'], name: user['name'], id: user['id']);
    Outbox.i.flush(); // send what waited for this rider
    if (!mounted) return;
    Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => const HomeScreen()));
  }

  Future<void> _run(Future<void> Function() f) async {
    setState(() { busy = true; error = null; });
    try { await f(); } on ApiError catch (e) { setState(() => error = e.message); } finally { if (mounted) setState(() => busy = false); }
  }

  void signIn() => _run(() async {
        try {
          await _done(await Api.i.post('/auth/staff/login', {'phone': phone.text, 'password': password.text}));
        } on ApiError catch (e) {
          if (e.status == 403 && e.message.contains('SMS code')) { setState(() { codeMode = true; error = e.message; }); return; }
          rethrow;
        }
      });

  void sendCode() => _run(() async {
        await Api.i.post('/auth/otp/request', {'audience': 'staff', 'phone': phone.text, 'purpose': 'reset'});
        setState(() => codeSent = true);
        if (mounted) toast(context, 'Code sent by SMS to ${phone.text}.');
      });

  void verify() => _run(() async => _done(await Api.i.post('/auth/otp/verify', {'audience': 'staff', 'phone': phone.text, 'code': code.text, 'newPassword': newPw.text})));

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 40),
          const Text('Cyan Bay', style: TextStyle(fontSize: 32, fontWeight: FontWeight.w700, color: Color(CB.teal))),
          const Text('Rider app', style: TextStyle(fontSize: 16, color: Color(CB.muted))),
          const SizedBox(height: 32),
          if (widget.notice != null) Padding(padding: const EdgeInsets.only(bottom: 16), child: Text(widget.notice!, style: const TextStyle(color: Color(CB.amber), fontWeight: FontWeight.w600))),
          TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Mobile number', hintText: '03001234567'), textInputAction: TextInputAction.next),
          const SizedBox(height: 12),
          if (!codeMode) ...[
            _PasswordField(key: ObjectKey(password), label: 'Password', controller: password, onSubmitted: signIn),
            const SizedBox(height: 16),
            FilledButton(onPressed: busy ? null : signIn, child: Text(busy ? 'Signing in…' : 'Sign in')),
            TextButton(onPressed: () => setState(() { codeMode = true; error = null; }), child: const Text('First sign-in or forgot password')),
          ] else ...[
            if (!codeSent) FilledButton(onPressed: busy ? null : sendCode, child: const Text('Send me an SMS code')),
            if (codeSent) ...[
              TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, decoration: const InputDecoration(labelText: '6-digit code')),
              _PasswordField(key: ObjectKey(newPw), label: 'New password (at least 6 characters)', controller: newPw, onSubmitted: verify),
              const SizedBox(height: 16),
              FilledButton(onPressed: busy ? null : verify, child: const Text('Set password and sign in')),
              TextButton(onPressed: busy ? null : sendCode, child: const Text('Send the code again')),
            ],
            TextButton(onPressed: () => setState(() { codeMode = false; codeSent = false; error = null; }), child: const Text('Back to sign in')),
          ],
          if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: Color(CB.red), fontWeight: FontWeight.w600))),
        ]),
      ),
    );
  }
}

/// A password box with an eye button that shows or hides what was typed. Starts hidden.
class _PasswordField extends StatefulWidget {
  final String label;
  final TextEditingController controller;
  final VoidCallback onSubmitted;
  const _PasswordField({super.key, required this.label, required this.controller, required this.onSubmitted});
  @override
  State<_PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<_PasswordField> {
  bool _visible = false;

  @override
  Widget build(BuildContext context) => TextField(
        controller: widget.controller,
        obscureText: !_visible,
        autocorrect: false,
        enableSuggestions: false,
        onSubmitted: (_) => widget.onSubmitted(),
        decoration: InputDecoration(
          labelText: widget.label,
          suffixIcon: IconButton(
            onPressed: () => setState(() => _visible = !_visible),
            icon: Icon(_visible ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 22, color: const Color(CB.muted)),
            tooltip: _visible ? 'Hide password' : 'Show password',
          ),
        ),
      );
}
