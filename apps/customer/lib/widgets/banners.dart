import 'dart:async';
import 'package:flutter/material.dart';
import '../config.dart';

/// Swipeable banner tiles (84% wide so the next one peeks in). Moves on every 5 seconds; a touch pauses it for 10 seconds.
/// Customers cannot close banners.
class BannerCarousel extends StatefulWidget {
  final List<Map<String, dynamic>> banners;
  final void Function(String button) onButton;
  const BannerCarousel({super.key, required this.banners, required this.onButton});
  @override
  State<BannerCarousel> createState() => _BannerCarouselState();
}

class _BannerCarouselState extends State<BannerCarousel> {
  late final PageController ctrl = PageController(viewportFraction: widget.banners.length > 1 ? 0.86 : 1);
  Timer? timer;
  int page = 0;
  DateTime pausedUntil = DateTime.fromMillisecondsSinceEpoch(0);

  static const _types = {
    'offer': ('Offer', Color(CB.teal), Color(0xFFE3F3F5), Icons.local_offer_outlined),
    'price': ('Price change', Color(CB.amber), Color(0xFFFFF4E5), Icons.trending_up),
    'notice': ('Notice', Color(0xFF2F5560), Color(0xFFEEF3F5), Icons.info_outline),
  };

  @override
  void initState() {
    super.initState();
    timer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (widget.banners.length < 2 || DateTime.now().isBefore(pausedUntil) || !ctrl.hasClients) return;
      ctrl.animateToPage((page + 1) % widget.banners.length, duration: const Duration(milliseconds: 400), curve: Curves.easeOut);
    });
  }

  @override
  void dispose() { timer?.cancel(); ctrl.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final n = widget.banners.length;
    return Column(children: [
      Listener(
        onPointerDown: (_) => pausedUntil = DateTime.now().add(const Duration(seconds: 10)),
        child: SizedBox(
          height: 160,
          child: PageView.builder(
            controller: ctrl,
            padEnds: false,
            itemCount: n,
            onPageChanged: (i) => setState(() => page = i),
            itemBuilder: (_, i) {
              final b = widget.banners[i];
              final t = _types[b['type']] ?? _types['notice']!;
              return Padding(
                padding: EdgeInsets.only(right: n > 1 ? 10 : 0),
                child: Container(
                  decoration: BoxDecoration(color: t.$3, borderRadius: BorderRadius.circular(16), border: Border.all(color: t.$2.withValues(alpha: 0.25))),
                  padding: const EdgeInsets.all(14),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Container(width: 40, height: 40, decoration: BoxDecoration(color: t.$2, borderRadius: BorderRadius.circular(12)), child: Icon(t.$4, color: Colors.white, size: 20)),
                    const SizedBox(width: 12),
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(t.$1.toUpperCase(), style: TextStyle(color: t.$2, fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.5)),
                      Text(b['title'] ?? '', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 2),
                      Expanded(child: Text(b['message'] ?? '', maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Color(0xFF2F5560), fontSize: 13))),
                      if (b['button'] == 'store' || b['button'] == 'prices')
                        FilledButton(style: FilledButton.styleFrom(backgroundColor: t.$2, minimumSize: const Size(40, 34), padding: const EdgeInsets.symmetric(horizontal: 14)), onPressed: () => widget.onButton(b['button']), child: Text(b['button'] == 'store' ? 'Open Store' : 'See my prices', style: const TextStyle(fontSize: 13))),
                    ])),
                  ]),
                ),
              );
            },
          ),
        ),
      ),
      if (n > 1)
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          for (var i = 0; i < n; i++)
            GestureDetector(
              onTap: () { pausedUntil = DateTime.now().add(const Duration(seconds: 10)); ctrl.animateToPage(i, duration: const Duration(milliseconds: 300), curve: Curves.easeOut); },
              child: Semantics(label: 'Show message ${i + 1} of $n', button: true, child: Padding(padding: const EdgeInsets.all(8), child: AnimatedContainer(duration: const Duration(milliseconds: 300), height: 8, width: i == page ? 20 : 8, decoration: BoxDecoration(color: i == page ? const Color(CB.teal) : const Color(0xFFC6D7DB), borderRadius: BorderRadius.circular(99))))),
            ),
        ]),
    ]);
  }
}
