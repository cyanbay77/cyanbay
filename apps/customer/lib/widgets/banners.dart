import 'dart:async';
import 'package:flutter/material.dart';
import '../config.dart';
import 'svg_icon.dart';

/// Swipeable promo banners (Figma "Promo Banner"): the next one peeks in. Moves on every 5 seconds; a touch pauses it
/// for 10 seconds. Customers cannot close banners. The owner's photo replaces the icon on the right.
class BannerCarousel extends StatefulWidget {
  final List<Map<String, dynamic>> banners;
  final void Function(String button) onButton;
  const BannerCarousel({super.key, required this.banners, required this.onButton});
  @override
  State<BannerCarousel> createState() => _BannerCarouselState();
}

/// Tag, gradient (the button text uses [from]) and icon for each banner type. Teal and orange are the two Figma banners.
typedef _Look = ({String tag, Color from, Color to, String icon});

class _BannerCarouselState extends State<BannerCarousel> {
  PageController? ctrl;
  Timer? timer;
  int page = 0;
  DateTime pausedUntil = DateTime.fromMillisecondsSinceEpoch(0);

  static const Map<String, _Look> _types = {
    'offer': (tag: 'Offer', from: Color(CB.teal), to: Color(0xFF1BA3B5), icon: 'package'),
    'price': (tag: 'Price change', from: Color(CB.amber), to: Color(0xFFE8A33D), icon: 'star'),
    'notice': (tag: 'Notice', from: Color(CB.teal), to: Color(0xFF1BA3B5), icon: 'package'),
  };

  @override
  void initState() {
    super.initState();
    timer = Timer.periodic(const Duration(seconds: 5), (_) {
      final c = ctrl;
      if (widget.banners.length < 2 || DateTime.now().isBefore(pausedUntil) || c == null || !c.hasClients) return;
      c.animateToPage((page + 1) % widget.banners.length, duration: const Duration(milliseconds: 400), curve: Curves.easeOut);
    });
  }

  @override
  void dispose() { timer?.cancel(); ctrl?.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final n = widget.banners.length;
    return Column(children: [
      LayoutBuilder(builder: (context, box) {
        // Figma: 330-wide banners with a 12 gap in a 358-wide row, so 342 of 358 is one page.
        ctrl ??= PageController(viewportFraction: n > 1 ? ((box.maxWidth - 16) / box.maxWidth).clamp(0.8, 1.0) : 1);
        return Listener(
          onPointerDown: (_) => pausedUntil = DateTime.now().add(const Duration(seconds: 10)),
          child: SizedBox(
            height: 148,
            child: PageView.builder(
              controller: ctrl,
              padEnds: false,
              itemCount: n,
              onPageChanged: (i) => setState(() => page = i),
              itemBuilder: (_, i) => Padding(
                padding: EdgeInsets.only(right: n > 1 ? 12 : 0),
                child: _Banner(b: widget.banners[i], look: _types[widget.banners[i]['type']] ?? _types['notice']!, onButton: widget.onButton),
              ),
            ),
          ),
        );
      }),
      if (n > 1)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            for (var i = 0; i < n; i++)
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () { pausedUntil = DateTime.now().add(const Duration(seconds: 10)); ctrl?.animateToPage(i, duration: const Duration(milliseconds: 300), curve: Curves.easeOut); },
                child: Semantics(
                  label: 'Show message ${i + 1} of $n',
                  button: true,
                  // 6-high dots as in Figma, inside a larger tap area.
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 8),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 300),
                      height: 6,
                      width: i == page ? 18 : 6,
                      decoration: BoxDecoration(color: i == page ? const Color(CB.teal) : const Color(0xFFC6D7DB), borderRadius: BorderRadius.circular(3)),
                    ),
                  ),
                ),
              ),
          ]),
        ),
    ]);
  }
}

class _Banner extends StatelessWidget {
  final Map<String, dynamic> b;
  final _Look look;
  final void Function(String button) onButton;
  const _Banner({required this.b, required this.look, required this.onButton});

  @override
  Widget build(BuildContext context) {
    final button = b['button'];
    final hasButton = button == 'store' || button == 'prices';
    final photo = b['photoUrl'] as String?;
    // Without a photo (or while it loads, or if it fails): two soft circles with the icon.
    final art = SizedBox(
      width: 96,
      height: 116,
      child: Stack(clipBehavior: Clip.none, children: [
        Positioned(left: 4, top: 12, child: _Circle(110, Colors.white.withValues(alpha: 0.12))),
        Positioned(left: 26, top: 34, child: _Circle(64, Colors.white.withValues(alpha: 0.18))),
        Positioned(left: 34, top: 42, child: SvgIcon(look.icon, size: 48, color: Colors.white)),
      ]),
    );
    return Container(
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(18), gradient: LinearGradient(colors: [look.from, look.to])),
      clipBehavior: Clip.antiAlias,
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(999)),
              child: Text(look.tag.toUpperCase(), style: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w700, fontSize: 10, letterSpacing: 0.6, color: Colors.white)),
            ),
            const SizedBox(height: 6),
            Text(b['title'] ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: 'SpaceGrotesk', fontWeight: FontWeight.w700, fontSize: 18, color: Colors.white)),
            const SizedBox(height: 6),
            Flexible(child: Text(b['message'] ?? '', maxLines: hasButton ? 2 : 4, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: 'Inter', fontSize: 12, color: Color(0xFFD6F0F3)))),
            if (hasButton) ...[
              const SizedBox(height: 6),
              Material(
                color: Colors.white,
                shape: const StadiumBorder(),
                child: InkWell(
                  customBorder: const StadiumBorder(),
                  onTap: () => onButton(button),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    child: Text(button == 'store' ? 'Visit Store' : 'See my prices', style: TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 12, color: look.from)),
                  ),
                ),
              ),
            ],
          ]),
        ),
        if (photo == null)
          art
        else ...[
          const SizedBox(width: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: Image.network(
              photo,
              width: 96,
              height: 116,
              fit: BoxFit.cover,
              excludeFromSemantics: true,
              loadingBuilder: (_, child, progress) => progress == null ? child : art,
              errorBuilder: (_, __, ___) => art,
            ),
          ),
        ],
      ]),
    );
  }
}

class _Circle extends StatelessWidget {
  final double size;
  final Color color;
  const _Circle(this.size, this.color);
  @override
  Widget build(BuildContext context) => Container(width: size, height: size, decoration: BoxDecoration(color: color, shape: BoxShape.circle));
}
