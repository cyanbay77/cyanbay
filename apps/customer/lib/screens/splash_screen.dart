import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../config.dart';

/// Shown on every launch (Figma: "Splash B – Deep teal"). Fills the progress bar, then fades to [next].
class SplashScreen extends StatefulWidget {
  final Widget next;
  final Duration duration;
  const SplashScreen({super.key, required this.next, this.duration = const Duration(milliseconds: 2000)});
  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: widget.duration)
    ..addStatusListener((s) {
      if (s == AnimationStatus.completed) _go();
    })
    ..forward();

  // Logo and text ease in during the first third; the progress bar runs the whole time.
  late final Animation<double> _intro = CurvedAnimation(parent: _c, curve: const Interval(0, 0.35, curve: Curves.easeOutCubic));
  late final Animation<double> _progress = CurvedAnimation(parent: _c, curve: Curves.easeInOut);

  void _go() {
    if (!mounted) return;
    Navigator.of(context).pushReplacement(PageRouteBuilder(
      transitionDuration: const Duration(milliseconds: 400),
      pageBuilder: (_, __, ___) => widget.next,
      transitionsBuilder: (_, a, __, child) => FadeTransition(opacity: a, child: child),
    ));
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: const Color(CB.splashBottom)),
      child: Scaffold(
        body: DecoratedBox(
          decoration: const BoxDecoration(
            gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(CB.splashTop), Color(CB.splashBottom)]),
          ),
          child: LayoutBuilder(builder: (context, box) {
            // Bubbles keep their place relative to the 390 × 844 Figma frame.
            final sx = box.maxWidth / 390, sy = box.maxHeight / 844;
            Widget bubble(double x, double y, double d, double a) => Positioned(
                  left: x * sx,
                  top: y * sy,
                  child: _Circle(d * sx, Colors.white.withValues(alpha: a)),
                );
            return Stack(children: [
              bubble(5, 85, 70, 0.06),
              bubble(280, 40, 100, 0.08),
              bubble(235, 565, 150, 0.05),
              bubble(38, 668, 44, 0.10),
              bubble(200, 770, 20, 0.12),
              bubble(339, 287, 26, 0.10),
              bubble(22, 412, 16, 0.12),
              // Logo, name and "WATER DELIVERY": placed as in Figma (ring top at 161 of 844), shrinks on short screens.
              Positioned.fill(
                bottom: 120,
                child: Align(
                  alignment: const Alignment(0, 0.07),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: FadeTransition(
                      opacity: _intro,
                      child: ScaleTransition(
                        scale: Tween(begin: 0.92, end: 1.0).animate(_intro),
                        child: const _Brand(),
                      ),
                    ),
                  ),
                ),
              ),
              // Progress bar and tagline, pinned to the bottom.
              Positioned(
                left: 0,
                right: 0,
                bottom: 67,
                child: SafeArea(
                  top: false,
                  child: Column(children: [
                    SizedBox(
                      width: 140,
                      height: 4,
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(2),
                        child: AnimatedBuilder(
                          animation: _progress,
                          builder: (_, __) => LinearProgressIndicator(
                            value: _progress.value,
                            minHeight: 4,
                            backgroundColor: Colors.white.withValues(alpha: 0.25),
                            valueColor: const AlwaysStoppedAnimation(Colors.white),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    Text('The refreshing taste of water',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontFamily: 'Montserrat', fontSize: 12, color: Colors.white.withValues(alpha: 0.8))),
                  ]),
                ),
              ),
            ]);
          }),
        ),
      ),
    );
  }
}

/// Rings + logo + "Cyan Bay" + "WATER DELIVERY", sized as in Figma.
class _Brand extends StatelessWidget {
  const _Brand();
  @override
  Widget build(BuildContext context) {
    return Column(mainAxisSize: MainAxisSize.min, children: [
      SizedBox(
        width: 318,
        height: 318,
        child: Stack(alignment: Alignment.center, children: [
          _Circle(318, Colors.white.withValues(alpha: 0.07)),
          _Circle(282, Colors.white.withValues(alpha: 0.12)),
          Image.asset('assets/images/logo.png', width: 250, height: 250, semanticLabel: 'Cyan Bay'),
        ]),
      ),
      const SizedBox(height: 13),
      const Text('Cyan Bay', style: TextStyle(fontFamily: 'GreatVibes', fontSize: 56, color: Colors.white, height: 1.25)),
      const SizedBox(height: 6),
      const Text('WATER DELIVERY',
          style: TextStyle(fontFamily: 'Montserrat', fontWeight: FontWeight.w600, fontSize: 12, letterSpacing: 3.6, color: Color(0xFFCEEFE4))),
    ]);
  }
}

class _Circle extends StatelessWidget {
  final double size;
  final Color color;
  const _Circle(this.size, this.color);
  @override
  Widget build(BuildContext context) =>
      Container(width: size, height: size, decoration: BoxDecoration(color: color, shape: BoxShape.circle));
}
