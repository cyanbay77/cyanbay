import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../data/outbox.dart';
import '../location.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/password_field.dart';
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
    RiderLocation.i.start();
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
    const gap = SizedBox(height: 14);
    final errorBox = [if (error != null) ...[Notice.error(error!), gap]];
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: Scaffold(
        body: SafeArea(
          child: Center(
            child: ListView(shrinkWrap: true, padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 28), children: [
              Text('Cyan Bay Rider', style: heading(24)),
              gap,
              Text(codeMode ? 'We send a code by SMS to your mobile number. Then you set a new password.' : 'Sign in with the mobile number and password the owner gave you.', style: const TextStyle(color: Color(CB.slate))),
              gap,
              if (widget.notice != null) ...[Notice.warn(widget.notice!), gap],
              Labeled('Mobile number', child: TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(hintText: '03xx xxxxxxx'), textInputAction: TextInputAction.next)),
              gap,
              if (!codeMode) ...[
                _PasswordField(key: ObjectKey(password), label: 'Password', hint: 'Your password', controller: password, onSubmitted: signIn),
                gap,
                ...errorBox,
                FilledButton(onPressed: busy ? null : signIn, child: Text(busy ? 'Signing in…' : 'Sign in')),
                const SizedBox(height: 6),
                TextButton(onPressed: () => setState(() { codeMode = true; error = null; }), child: const Text('First sign-in or forgot password', textAlign: TextAlign.center)),
              ] else ...[
                if (!codeSent) ...[
                  ...errorBox,
                  FilledButton(onPressed: busy ? null : sendCode, child: const Text('Send me an SMS code')),
                ],
                if (codeSent) ...[
                  Labeled('6-digit code', child: TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6)),
                  const SizedBox(height: 6),
                  _PasswordField(key: ObjectKey(newPw), label: 'New password (at least 6 characters)', controller: newPw, onSubmitted: verify),
                  gap,
                  ...errorBox,
                  FilledButton(onPressed: busy ? null : verify, child: const Text('Set password and sign in')),
                  const SizedBox(height: 6),
                  TextButton(onPressed: busy ? null : sendCode, child: const Text('Send the code again')),
                ],
                const SizedBox(height: 6),
                TextButton(onPressed: () => setState(() { codeMode = false; codeSent = false; error = null; }), child: const Text('Back to sign in')),
              ],
            ]),
          ),
        ),
      ),
    );
  }
}

/// A password box with an eye button that shows or hides what was typed. Starts hidden.
class _PasswordField extends StatefulWidget {
  final String label;
  final String? hint;
  final TextEditingController controller;
  final VoidCallback onSubmitted;
  const _PasswordField({super.key, required this.label, this.hint, required this.controller, required this.onSubmitted});
  @override
  State<_PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<_PasswordField> {
  bool _visible = false;

  @override
  Widget build(BuildContext context) => Labeled(widget.label, child: TextField(
        controller: widget.controller,
        obscureText: !_visible,
        autocorrect: false,
        enableSuggestions: false,
        onSubmitted: (_) => widget.onSubmitted(),
        decoration: InputDecoration(
          hintText: widget.hint,
          suffixIcon: IconButton(
            onPressed: () => setState(() => _visible = !_visible),
            icon: Icon(_visible ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 22, color: const Color(CB.muted)),
            tooltip: _visible ? 'Hide password' : 'Show password',
          ),
        ),
      ));
}
