import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../config.dart';
import '../push.dart';
import '../widgets/back_circle.dart';
import 'shell.dart';

enum _Mode { welcome, signIn, signUp, code, ownPassword }

/// Welcome, sign in, create an account. New accounts and forgotten passwords use an SMS code, then a password.
/// A customer added by the owner signs in with a temporary password, then chooses their own.
/// Layout follows Figma "Login & Registration — Redesign v2": a teal hero with the logo, and a white sheet below.
class AuthScreen extends StatefulWidget {
  /// Why the customer is here again (the session ended). Opens on Sign in.
  final String? notice;
  const AuthScreen({super.key, this.notice});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  late _Mode mode = widget.notice == null ? _Mode.welcome : _Mode.signIn;
  final phone = TextEditingController(), password = TextEditingController(), name = TextEditingController(), address = TextEditingController(), code = TextEditingController(), newPw = TextEditingController(), repeatPw = TextEditingController();
  bool busy = false;
  String? error;
  late String? info = widget.notice;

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
        on ApiError catch (e) {
          if (e.code == 'CHANGE_PASSWORD') { newPw.clear(); repeatPw.clear(); setState(() { mode = _Mode.ownPassword; info = null; }); return; }
          if (e.message.contains('SMS code')) { setState(() { mode = _Mode.code; info = null; }); await sendCode(); return; }
          rethrow;
        }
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

  void setOwnPassword() => _run(() async {
        if (newPw.text != repeatPw.text) throw ApiError('The two passwords are not the same.');
        await _done(await Api.i.post('/auth/customer/first-password', {'phone': phone.text, 'temporaryPassword': password.text, 'newPassword': newPw.text}));
      });

  void _goTo(_Mode m) => setState(() { mode = m; error = null; info = null; });

  @override
  Widget build(BuildContext context) {
    final List<Widget> sheet;
    switch (mode) {
      case _Mode.welcome:
        sheet = [
          const _Heading('Clean water, delivered to your door',
              'Order refills in seconds, track deliveries and manage your account — all in one place.', size: 24, lineHeight: 30, gap: 10),
          const SizedBox(height: 28),
          _PrimaryButton('Sign in', () => _goTo(_Mode.signIn)),
          const SizedBox(height: 12),
          _OutlineButton('Create account', () => _goTo(_Mode.signUp)),
          const SizedBox(height: 28),
          const Text('By continuing you agree to our Terms & Privacy Policy',
              textAlign: TextAlign.center, style: TextStyle(fontFamily: _inter, fontSize: 12, height: 16 / 12, color: Color(CB.muted))),
        ];
      case _Mode.signIn:
        sheet = [
          const _Heading('Welcome back', 'Sign in with your mobile number to continue.'),
          const SizedBox(height: 28),
          _Field(label: 'Mobile number', hint: '03xx xxxxxxx', controller: phone, keyboard: TextInputType.phone),
          const SizedBox(height: 14),
          _Field(label: 'Password', hint: 'Your password', controller: password, obscure: true, onSubmitted: signIn),
          const SizedBox(height: 14),
          Align(
            alignment: Alignment.centerRight,
            child: _Link('Forgot password?', busy ? null : () => _run(() async { setState(() => mode = _Mode.code); await sendCode(); })),
          ),
          ..._messages(),
          const SizedBox(height: 28),
          _PrimaryButton('Sign in', busy ? null : signIn, busy: busy),
          const Spacer(),
          _Footer('New to Cyan Bay?', 'Create account', () => _goTo(_Mode.signUp)),
        ];
      case _Mode.signUp:
        sheet = [
          const _Heading('Create account', 'It takes less than a minute to get set up.'),
          const SizedBox(height: 24),
          _Field(label: 'Full name', hint: 'Your full name', controller: name, capitalize: true),
          const SizedBox(height: 12),
          _Field(label: 'Mobile number', hint: '03xx xxxxxxx', controller: phone, keyboard: TextInputType.phone),
          const SizedBox(height: 12),
          _Field(label: 'House address', hint: 'House, street, block', controller: address, onSubmitted: signUp),
          ..._messages(),
          const SizedBox(height: 24),
          _PrimaryButton('Create account', busy ? null : signUp, busy: busy),
          const SizedBox(height: 12),
          const Text('Cyan Bay approves new accounts and sets your delivery days and prices.',
              style: TextStyle(fontFamily: _inter, fontSize: 13, height: 18 / 13, color: Color(CB.muted))),
          const Spacer(),
          _Footer('Already have an account?', 'Sign in', () => _goTo(_Mode.signIn)),
        ];
      case _Mode.code:
        sheet = [
          _Heading('Enter the SMS code', phone.text.isEmpty ? 'Then choose a password for your account.' : 'Sent to ${phone.text}. Then choose a password.'),
          const SizedBox(height: 28),
          _Field(label: '6-digit SMS code', hint: '000000', controller: code, keyboard: TextInputType.number, maxLength: 6),
          const SizedBox(height: 14),
          _Field(label: 'New password', hint: 'At least 6 characters', controller: newPw, obscure: true, onSubmitted: verify),
          ..._messages(),
          const SizedBox(height: 28),
          _PrimaryButton('Set password and continue', busy ? null : verify, busy: busy),
          const SizedBox(height: 8),
          Center(child: _Link('Send the code again', busy ? null : () => _run(sendCode))),
        ];
      case _Mode.ownPassword:
        sheet = [
          const _Heading('Choose your password', 'You signed in with a temporary password. Choose one only you know.'),
          const SizedBox(height: 28),
          _Field(label: 'New password', hint: 'At least 6 characters', controller: newPw, obscure: true),
          const SizedBox(height: 14),
          _Field(label: 'New password again', hint: 'Type it once more', controller: repeatPw, obscure: true, onSubmitted: setOwnPassword),
          ..._messages(),
          const SizedBox(height: 28),
          _PrimaryButton('Save and continue', busy ? null : setOwnPassword, busy: busy),
        ];
    }

    return PopScope(
      canPop: mode == _Mode.welcome,
      onPopInvokedWithResult: (didPop, _) { if (!didPop) _goTo(_Mode.welcome); },
      child: Scaffold(
        backgroundColor: Colors.white,
        body: LayoutBuilder(builder: (context, box) {
          final top = MediaQuery.paddingOf(context).top;
          final s = (box.maxHeight / 844).clamp(0.8, 1.0); // hero shrinks a little on short phones
          final hero = _HeroLayout.of(mode, s, top);
          return SingleChildScrollView(
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: box.maxHeight),
              child: Stack(children: [
                _Hero(layout: hero, onBack: mode == _Mode.welcome ? null : () => _goTo(_Mode.welcome)),
                // The white sheet overlaps the hero by 32 so its rounded top sits on the teal.
                AnimatedPadding(
                  duration: _anim,
                  curve: Curves.easeOutCubic,
                  padding: EdgeInsets.only(top: hero.height - 32),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(minHeight: box.maxHeight - hero.height + 32),
                    child: Container(
                      decoration: const BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
                        boxShadow: [BoxShadow(color: Color(0x1A053338), offset: Offset(0, -8), blurRadius: 24)],
                      ),
                      padding: EdgeInsets.fromLTRB(24, 32, 24, 32 + MediaQuery.paddingOf(context).bottom),
                      child: IntrinsicHeight(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: sheet)),
                    ),
                  ),
                ),
              ]),
            ),
          );
        }),
      ),
    );
  }

  List<Widget> _messages() => [
        if (info != null) Padding(padding: const EdgeInsets.only(top: 14), child: Text(info!, style: const TextStyle(fontFamily: _inter, fontSize: 14, color: Color(CB.green)))),
        if (error != null) Padding(padding: const EdgeInsets.only(top: 14), child: Text(error!, style: const TextStyle(fontFamily: _inter, fontSize: 14, fontWeight: FontWeight.w600, color: Color(CB.red)))),
      ];
}

const _inter = 'Inter';
const _grotesk = 'SpaceGrotesk';
const _anim = Duration(milliseconds: 350);

/// Hero size and logo placement per screen, from the Figma frames (390 × 844, status bar 47).
class _HeroLayout {
  final double height, logo, logoTop;
  final bool showName;
  const _HeroLayout(this.height, this.logo, this.logoTop, this.showName);

  static _HeroLayout of(_Mode m, double s, double safeTop) {
    // Figma y values include a 47 pt status bar; on the phone we start below the real one.
    _HeroLayout at(double h, double logo, double glowTop, bool name) => _HeroLayout(safeTop + (h - 47) * s, logo * s, safeTop + (glowTop - 47) * s, name);
    return switch (m) {
      _Mode.welcome => at(500, 172, 110, true),
      _Mode.signUp => at(196, 80, 44, false),
      _ => at(300, 116, 56, false), // sign in, SMS code and own password
    };
  }
}

class _Hero extends StatelessWidget {
  final _HeroLayout layout;
  final VoidCallback? onBack;
  const _Hero({required this.layout, this.onBack});

  @override
  Widget build(BuildContext context) {
    final glow = layout.logo + 36;
    final w = MediaQuery.sizeOf(context).width;
    return AnimatedContainer(
      duration: _anim,
      curve: Curves.easeOutCubic,
      height: layout.height,
      decoration: const BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(CB.splashTop), Color(CB.splashBottom)]),
      ),
      clipBehavior: Clip.hardEdge,
      child: Stack(clipBehavior: Clip.none, children: [
        // Bubbles: two hang off the top/left edges; the lower two follow the hero's bottom.
        Positioned(left: w - 104, top: -40, child: _Circle(150, Colors.white.withValues(alpha: 0.08))),
        AnimatedPositioned(duration: _anim, curve: Curves.easeOutCubic, left: -50, top: layout.height - 150, child: _Circle(130, Colors.white.withValues(alpha: 0.07))),
        AnimatedPositioned(duration: _anim, curve: Curves.easeOutCubic, left: w - 72, top: layout.height - 120, child: _Circle(44, Colors.white.withValues(alpha: 0.12))),
        Positioned(left: 36, top: 90, child: _Circle(18, Colors.white.withValues(alpha: 0.18))),
        // Logo with its soft white ring.
        AnimatedPositioned(
          duration: _anim,
          curve: Curves.easeOutCubic,
          top: layout.logoTop,
          left: (w - glow) / 2,
          child: AnimatedContainer(
            duration: _anim,
            curve: Curves.easeOutCubic,
            width: glow,
            height: glow,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.14), shape: BoxShape.circle),
            child: AnimatedContainer(
              duration: _anim,
              curve: Curves.easeOutCubic,
              width: layout.logo,
              height: layout.logo,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: const Color(0x40053338), offset: Offset(0, layout.logo * 0.025), blurRadius: layout.logo * 0.035)],
              ),
              child: Image.asset('assets/images/logo.png', semanticLabel: 'Cyan Bay'),
            ),
          ),
        ),
        // Welcome only: name and tagline under the logo.
        Positioned(
          left: 0,
          right: 0,
          top: layout.logoTop + glow + 26,
          child: AnimatedOpacity(
            duration: const Duration(milliseconds: 200),
            opacity: layout.showName ? 1 : 0,
            child: Column(children: [
              const Text('Cyan Bay Water', style: TextStyle(fontFamily: _grotesk, fontWeight: FontWeight.w700, fontSize: 30, color: Colors.white)),
              const SizedBox(height: 8),
              Text('THE REFRESHING TASTE OF WATER',
                  style: TextStyle(fontFamily: _inter, fontWeight: FontWeight.w500, fontSize: 12, letterSpacing: 1.68, color: Colors.white.withValues(alpha: 0.8))),
            ]),
          ),
        ),
        if (onBack != null)
          Positioned(
            left: 20,
            top: MediaQuery.paddingOf(context).top + 5,
            child: BackCircle(onTap: onBack),
          ),
      ]),
    );
  }
}

class _Heading extends StatelessWidget {
  final String title, text;
  final double size, lineHeight, gap;
  const _Heading(this.title, this.text, {this.size = 26, this.lineHeight = 32, this.gap = 6});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title, style: TextStyle(fontFamily: _grotesk, fontWeight: FontWeight.w700, fontSize: size, height: lineHeight / size, color: const Color(CB.ink))),
        SizedBox(height: gap),
        Text(text, style: const TextStyle(fontFamily: _inter, fontSize: 15, height: 22 / 15, color: Color(CB.muted))),
      ]);
}

/// Label above a 48-high white field with a soft border (Figma component "Input").
/// A password field ([obscure]) gets an eye button that shows or hides what was typed.
class _Field extends StatefulWidget {
  final String label, hint;
  final TextEditingController controller;
  final TextInputType? keyboard;
  final bool obscure, capitalize;
  final int? maxLength;
  final VoidCallback? onSubmitted;
  const _Field({required this.label, required this.hint, required this.controller, this.keyboard, this.obscure = false, this.capitalize = false, this.maxLength, this.onSubmitted});

  @override
  State<_Field> createState() => _FieldState();
}

class _FieldState extends State<_Field> {
  bool _visible = false;

  // Flutter can reuse this state for another field when the screen changes; a password always starts hidden.
  @override
  void didUpdateWidget(_Field old) {
    super.didUpdateWidget(old);
    if (old.controller != widget.controller) _visible = false;
  }

  static OutlineInputBorder _border(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: c, width: w));

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(widget.label, style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 13, color: Color(0xFF2F5560))),
        const SizedBox(height: 6),
        TextField(
          controller: widget.controller,
          keyboardType: widget.keyboard,
          obscureText: widget.obscure && !_visible,
          autocorrect: !widget.obscure,
          enableSuggestions: !widget.obscure,
          maxLength: widget.maxLength,
          textCapitalization: widget.capitalize ? TextCapitalization.words : TextCapitalization.none,
          onSubmitted: widget.onSubmitted == null ? null : (_) => widget.onSubmitted!(),
          style: const TextStyle(fontFamily: _inter, fontSize: 16, color: Color(CB.ink)),
          decoration: InputDecoration(
            hintText: widget.hint,
            hintStyle: const TextStyle(fontFamily: _inter, fontSize: 16, color: Color(0xFF8AA0A6)),
            counterText: '',
            filled: true,
            fillColor: Colors.white,
            isDense: true,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            suffixIcon: !widget.obscure
                ? null
                : IconButton(
                    onPressed: () => setState(() => _visible = !_visible),
                    icon: Icon(_visible ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 22, color: const Color(CB.muted)),
                    tooltip: _visible ? 'Hide password' : 'Show password',
                  ),
            enabledBorder: _border(const Color(0xFFC6D7DB)),
            focusedBorder: _border(const Color(CB.teal), 1.5),
            border: _border(const Color(0xFFC6D7DB)),
          ),
        ),
      ]);
}

const _buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(14)));
const _buttonText = TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 16);

class _PrimaryButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  const _PrimaryButton(this.label, this.onPressed, {this.busy = false});
  @override
  Widget build(BuildContext context) => FilledButton(
        onPressed: onPressed,
        style: FilledButton.styleFrom(
          minimumSize: const Size.fromHeight(52),
          backgroundColor: const Color(CB.teal),
          disabledBackgroundColor: const Color(CB.teal).withValues(alpha: 0.6),
          disabledForegroundColor: Colors.white,
          shape: _buttonShape,
          textStyle: _buttonText,
        ),
        child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : Text(label),
      );
}

class _OutlineButton extends StatelessWidget {
  final String label;
  final VoidCallback onPressed;
  const _OutlineButton(this.label, this.onPressed);
  @override
  Widget build(BuildContext context) => OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          minimumSize: const Size.fromHeight(52),
          foregroundColor: const Color(CB.teal),
          side: const BorderSide(color: Color(CB.teal)),
          shape: _buttonShape,
          textStyle: _buttonText,
        ),
        child: Text(label),
      );
}

class _Link extends StatelessWidget {
  final String text;
  final VoidCallback? onTap;
  const _Link(this.text, this.onTap);
  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(6),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Text(text, style: const TextStyle(fontFamily: _inter, fontWeight: FontWeight.w600, fontSize: 14, color: Color(CB.teal))),
        ),
      );
}

class _Footer extends StatelessWidget {
  final String text, link;
  final VoidCallback onTap;
  const _Footer(this.text, this.link, this.onTap);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 24),
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Text(text, style: const TextStyle(fontFamily: _inter, fontSize: 14, color: Color(CB.muted))),
          const SizedBox(width: 4),
          _Link(link, onTap),
        ]),
      );
}

class _Circle extends StatelessWidget {
  final double size;
  final Color color;
  const _Circle(this.size, this.color);
  @override
  Widget build(BuildContext context) => Container(width: size, height: size, decoration: BoxDecoration(color: color, shape: BoxShape.circle));
}
