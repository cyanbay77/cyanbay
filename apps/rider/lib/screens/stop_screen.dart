import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data/outbox.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/bottle_entry.dart';

/// Best-effort location pin for the entry (never blocks saving).
Future<Map<String, double>?> currentPin() async {
  try {
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    if (p == LocationPermission.denied || p == LocationPermission.deniedForever) return null;
    final pos = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 8)));
    return {'lat': pos.latitude, 'lng': pos.longitude};
  } catch (_) {
    return null;
  }
}

/// One customer: deliver (19L, 13L), take empties back, take cash, or mark not delivered.
class StopScreen extends StatefulWidget {
  final Map<String, dynamic> customer;
  final Map<String, dynamic>? stop;
  const StopScreen({super.key, required this.customer, this.stop});
  @override
  State<StopScreen> createState() => _StopScreenState();
}

class _StopScreenState extends State<StopScreen> {
  late Map<String, dynamic> c = widget.customer;
  int r19 = 0, r13 = 0, empties = 0;
  final cash = TextEditingController();
  bool busy = false;

  Map<String, dynamic>? get offDay => widget.stop?['offDay'] == null ? null : Map<String, dynamic>.from(widget.stop!['offDay']);
  Map<String, dynamic> get prices => c['prices'] == null ? {} : Map<String, dynamic>.from(c['prices']);
  bool get deactivated => c['status'] == 'DEACTIVATED';

  @override
  void initState() {
    super.initState();
    if (offDay != null) r19 = (offDay!['qty'] as num).toInt();
    cash.addListener(() => setState(() {})); // the limit note follows the amount
    // fresh balances and prices (if there is signal)
    Api.i.get('/customers/by-number/${c['number']}').then((v) { if (mounted) setState(() => c = Map<String, dynamic>.from(v)); }).catchError((_) {});
  }

  int? get bill {
    if (prices.isEmpty) return null;
    final p19 = (prices['R19'] ?? 0) as num, p13 = (prices['R13'] ?? 0) as num, off = (prices['OFF'] ?? 0) as num;
    return (r19 * p19 + r13 * p13 + (offDay != null ? r19 * off : 0)).round();
  }

  // from the route until the fresh balances arrive (or when there is no signal)
  num figure(String k) => (c[k] ?? widget.stop?[k] ?? 0) as num;
  int get cashN => int.tryParse(cash.text.replaceAll(',', '').trim()) ?? 0;

  /// Why this much cash cannot be taken, or null. The same rule as the branch and the server: what is owed with this
  /// delivery (water and deposit) plus the extra allowed for the customer. Without the figures the server decides.
  String? get overCash {
    final extra = c['overpayLimit'] as num?, b = bill;
    if (extra == null || b == null) return null;
    final left = r19 > empties ? r19 - empties : 0; // bottles staying with the customer add to the deposit
    final water = figure('waterBalance') + b, deposit = figure('depositDue') + left * ((prices['DEP'] ?? 0) as num);
    final most = (water > 0 ? water : 0) + (deposit > 0 ? deposit : 0) + extra;
    return cashN > most ? 'At most ${pkr(most)} can be taken: the total due plus ${pkr(extra)}.' : null;
  }

  Future<void> save() async {
    final cashN = this.cashN, over = overCash;
    if (r19 + r13 == 0 && empties == 0 && cashN == 0) { toast(context, 'Enter the bottles given, the empties back or the cash received.'); return; }
    if (deactivated && r19 + r13 > 0) { toast(context, 'Deactivated customer: only payments and bottle returns.'); return; }
    if (over != null) { toast(context, over); return; }
    final parts = [if (r19 > 0) '$r19 × 19L', if (r13 > 0) '$r13 × 13L', if (empties > 0) '$empties empties back', if (cashN > 0) 'cash ${pkr(cashN)}'];
    final b = bill;
    final note = [
      parts.join(' · '),
      if (b != null && b > 0) 'Bill ${pkr(b)}',
      if (empties > r19) '${empties - r19} more empties than filled: the owner or admin approves the return first.',
    ].join('\n');
    if (!await confirm(context, 'Save for ${c['name']}?', note, ok: 'Save')) return;
    setState(() => busy = true);
    final pin = await currentPin();
    final body = <String, dynamic>{
      'customerId': c['id'],
      'items': [if (r19 > 0) {'productId': 'R19', 'qty': r19}, if (r13 > 0) {'productId': 'R13', 'qty': r13}],
      'empties19': empties,
      'cash': cashN,
      if (offDay != null && r19 > 0) 'offDayBookingId': offDay!['id'],
      if (pin != null) 'pin': pin,
    };
    try {
      final r = await Outbox.i.submit('/deliveries', body, '${c['name']} · ${parts.join(' · ')}');
      if (!mounted) return;
      if (r == null) {
        await showResult(context, 'Saved on the phone', 'No signal. It will be sent automatically.', icon: Icons.cloud_upload_outlined, color: const Color(CB.amber));
      } else {
        final s = r['split'] == null ? null : Map<String, dynamic>.from(r['split']);
        await showResult(
          context,
          'Saved · ${r['ref'] ?? ''}',
          [
            if ((r['bill'] ?? 0) > 0) 'Bill ${pkr(r['bill'])}',
            if (s != null && cashN > 0) 'Cash ${pkr(cashN)}: water ${pkr(s['water'])}, deposit ${pkr(s['deposit'])}, advance ${pkr(s['advance'])}',
            if ((r['emptiesWaitingApproval'] ?? 0) > 0) '${r['emptiesWaitingApproval']} extra empties sent for approval',
            if (r['waterBalance'] != null) 'Water balance now: ${waterText(r['waterBalance'])}',
            if (r['overCreditLimit'] == true) 'Over the credit limit.',
          ].join('\n'),
        );
      }
      if (mounted) Navigator.pop(context);
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> notDelivered() async {
    const reasons = {'not-home': 'Customer not at home', 'not-needed': 'Customer did not need water today', 'credit-limit': 'Balance over the credit limit', 'other': 'Other (write the reason)'};
    final code = await showModalBottomSheet<String>(context: context, showDragHandle: true, builder: (c) => ListView(shrinkWrap: true, padding: pagePadding(c).copyWith(top: 0), children: [
      Text('Not delivered', style: heading(20)),
      for (final e in reasons.entries) Padding(padding: const EdgeInsets.only(top: 10), child: Panel(onTap: () => Navigator.pop(c, e.key), child: Text(e.value, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
    ]));
    if (code == null || !mounted) return;
    String? text;
    if (code == 'other') {
      final t = TextEditingController();
      text = await showDialog<String>(context: context, builder: (d) => AlertDialog(title: const Text('Reason'), content: TextField(controller: t, autofocus: true), actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Back')), FilledButton(onPressed: () => Navigator.pop(d, t.text), child: const Text('Save'))]));
      if (text == null || text.trim().length < 3) return;
    }
    try {
      await Outbox.i.submit('/visits', {'customerId': c['id'], 'code': code, if (text != null) 'reason': text, if (offDay != null) 'offDayBookingId': offDay!['id']}, '${c['name']} · not delivered');
      if (mounted) Navigator.pop(context);
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = bill, over = overCash;
    final water = figure('waterBalance'), deposit = figure('depositDue');
    Color dueColor(num v) => Color(v > 0 ? CB.redInk : CB.green);
    const gap = SizedBox(height: 12);
    return Scaffold(
      appBar: AppBar(title: Text(deactivated ? 'Payment or bottle return' : 'Delivery')),
      body: ListView(padding: pagePadding(context), children: [
        if (deactivated) ...[
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: const Color(CB.redBg), border: Border.all(color: const Color(CB.red), width: 1.5), borderRadius: BorderRadius.circular(16)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Customer deactivated', style: heading(19, color: const Color(CB.redInk))),
              const SizedBox(height: 8),
              const Text('Payments and bottle returns only.', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(CB.redInk))),
            ]),
          ),
          gap,
        ],
        Panel(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${c['name']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            Text('${c['number']} · ${c['phone'] ?? ''}', style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
            if ((c['address'] ?? '').toString().isNotEmpty) Text(c['address'], style: const TextStyle(fontSize: 12, color: Color(CB.muted))),
            if (offDay != null) Padding(padding: const EdgeInsets.only(top: 6), child: Align(alignment: Alignment.centerLeft, child: Pill('Off-day booking ${offDay!['ref']} · ${offDay!['qty']} × 19L', const Color(CB.purple)))),
            const SizedBox(height: 6),
            InfoRow(water >= 0 ? 'Water due' : 'Water advance', pkr(water), color: dueColor(water)),
            InfoRow(deposit >= 0 ? 'Deposit due' : 'Deposit refundable', pkr(deposit), color: dueColor(deposit)),
            const Divider(height: 7, color: Color(CB.divider)),
            InfoRow('Total due before this delivery', pkr((water > 0 ? water : 0) + (deposit > 0 ? deposit : 0)), bold: true),
            if (c['creditLimit'] != null) InfoRow('Credit limit', pkr(c['creditLimit'])),
            InfoRow('Bottles on rent', '${figure('bottles')} × 19L'),
          ]),
        ),
        gap,
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            BottleEntry(
              r19: r19, r13: r13, empties: empties,
              on19: (v) => setState(() => r19 = v),
              on13: (v) => setState(() => r13 = v),
              onEmpties: (v) => setState(() => empties = v),
              price19: prices['R19'], price13: prices['R13'],
              canDeliver: !deactivated,
            ),
            if (b != null && !deactivated) ...[
              const SizedBox(height: 9),
              InfoRow('This delivery', pkr(b), size: 14),
              const SizedBox(height: 9),
              const Divider(height: 1, color: Color(CB.divider)),
            ],
            const SizedBox(height: 10),
            const Text('Cash goes to the water bill first, then the deposit, then an advance.', style: TextStyle(color: Color(CB.muted), fontSize: 12)),
            CashField(controller: cash, onSubmitted: save),
            if (over != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(over, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(CB.redInk)))),
          ]),
        ),
        gap,
        FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(48, 54)), onPressed: busy ? null : save, child: Text(busy ? 'Saving…' : 'Save')),
        if (widget.stop != null && widget.stop!['status'] == 'pending') ...[
          gap,
          OutlinedButton(onPressed: busy ? null : notDelivered, style: OutlinedButton.styleFrom(foregroundColor: const Color(CB.red), side: const BorderSide(color: Color(CB.red))), child: const Text('Not delivered')),
        ],
      ]),
    );
  }
}
