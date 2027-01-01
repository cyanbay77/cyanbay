import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../api/api_client.dart';
import '../auth.dart';
import '../config.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// Mobile number and password. First sign-in: an SMS code, then his own password.
class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});
  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final phone = TextEditingController(), pw = TextEditingController(), code = TextEditingController();
  bool first = false, busy = false;
  String? error;

  @override
  void dispose() {
    for (final c in [phone, pw, code]) { c.dispose(); }
    super.dispose();
  }

  Future<void> _run(Future<void> Function() f) async {
    if (busy) return;
    setState(() { busy = true; error = null; });
    try { await f(); } catch (e) { if (mounted) setState(() => error = errText(e)); } finally { if (mounted) setState(() => busy = false); }
  }

  Future<void> _sendCode() => Api.i.post('/auth/otp/request', {'audience': 'staff', 'phone': phone.text.trim(), 'purpose': 'reset'});

  void submit() {
    if (phone.text.trim().isEmpty || pw.text.isEmpty || (first && code.text.isEmpty)) {
      setState(() => error = first ? 'Enter the SMS code and a new password.' : 'Enter your mobile number and password.');
      return;
    }
    _run(() async {
      final p = phone.text.trim();
      if (first) return Auth.i.signIn(await Api.i.post('/auth/otp/verify', {'audience': 'staff', 'phone': p, 'code': code.text, 'newPassword': pw.text}));
      try {
        await Auth.i.signIn(await Api.i.post('/auth/staff/login', {'phone': p, 'password': pw.text}));
      } on ApiError catch (e) {
        if (e.code != 'SET_PASSWORD') rethrow;
        setState(() { first = true; pw.clear(); });
        await _sendCode();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final notice = Auth.i.notice;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Panel(
                padding: const EdgeInsets.all(24),
                child: AutofillGroup(
                  child: Gap(14, [
                    Text('Cyan Bay · Branch', style: heading(24)),
                    Text(first ? 'First sign-in: type the 6-digit code sent to ${phone.text.trim()} by SMS, then choose your password.' : 'Sign in to record counter sales at your branch.', style: const TextStyle(color: Color(CB.slate))),
                    if (notice != null && error == null) Notice.warn(notice),
                    if (first) ...[
                      Labeled('SMS code', child: TextField(controller: code, keyboardType: TextInputType.number, autofillHints: const [AutofillHints.oneTimeCode], inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)], decoration: const InputDecoration(hintText: '6 digits'), textInputAction: TextInputAction.next)),
                      PasswordField(key: const ValueKey('new'), isNew: true, label: 'New password', hint: 'At least 6 characters', controller: pw, onSubmitted: submit),
                    ] else ...[
                      Labeled('Mobile number', child: TextField(controller: phone, keyboardType: TextInputType.phone, autofillHints: const [AutofillHints.username], decoration: const InputDecoration(hintText: '03xx xxxxxxx'), textInputAction: TextInputAction.next)),
                      PasswordField(key: const ValueKey('current'), label: 'Password', hint: 'Your password', controller: pw, onSubmitted: submit),
                    ],
                    FilledButton(onPressed: busy ? null : submit, child: Text(first ? 'Set password and sign in' : busy ? 'Signing in…' : 'Sign in')),
                    if (first) ...[
                      TextButton(onPressed: busy ? null : () => _run(_sendCode), child: const Text('Send the code again')),
                      TextButton(onPressed: busy ? null : () => setState(() { first = false; pw.clear(); code.clear(); error = null; }), child: const Text('Back')),
                    ],
                    if (error != null) Notice.error(error!),
                  ]),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
