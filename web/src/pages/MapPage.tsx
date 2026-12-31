import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Anchor, Badge, Group, ScrollArea, SegmentedControl, Select, SimpleGrid, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { dateLabel, timeLabel, todayPk } from '../format';
import { Card, Page } from '../components/ui';

/** Google Maps key for the web app (Maps JavaScript API). Without it the page shows the list with "Open in Google Maps" links. */
const KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined;

type Rider = { id: string; name: string; phone: string; areas: string[]; status: string; lat: number | null; lng: number | null; at: string | null };
type Pin = { id: string; number: string; name: string; phone: string; address: string | null; area: string | null; areaId: string | null; lat: number; lng: number; today: { kind: string; status: string; deliveredAt: string | null; reason: string | null } | null };
type StopState = 'pending' | 'delivered' | 'not-delivered' | 'offday' | 'other';
type RiderLook = 'live' | 'stale' | 'blocked' | 'unavailable';
type OverlayMark = { overlay: any; el: HTMLDivElement };

const COLORS: Record<StopState, string> = { pending: '#B42318', delivered: '#1C7A3E', 'not-delivered': '#D97706', offday: '#5B3FD1', other: '#3E555C' };
const RIDER_COLORS: Record<RiderLook, string> = { live: '#2563EB', stale: '#5B6770', blocked: '#B42318', unavailable: '#8A6A12' };
const RIDER_STATUS: Record<string, string> = { ON: 'Sharing location', BLOCKED: 'Location blocked', UNAVAILABLE: 'Location not available', OFF: 'Not sharing location' };
const LABEL: Record<StopState, string> = { pending: 'Planned, pending', offday: 'Off-day, pending', delivered: 'Delivered', 'not-delivered': 'Not delivered', other: 'Not planned today' };
const RIDER_LOOK: Record<RiderLook, string> = { live: 'Live on route', stale: 'Last known location', blocked: 'Location blocked', unavailable: 'Location not available' };
const state = (p: Pin): StopState => (!p.today ? 'other' : p.today.status === 'pending' && p.today.kind === 'offday' ? 'offday' : p.today.status as StopState);
const stale = (at: string | null) => !!at && Date.now() - Date.parse(at) > 5 * 60_000;
const riderLook = (r: Rider): RiderLook => r.status === 'BLOCKED' ? 'blocked' : r.status === 'UNAVAILABLE' ? 'unavailable' : r.status === 'ON' && !stale(r.at) ? 'live' : 'stale';

const STOP_ICON: Record<StopState, string> = {
  pending: '<circle cx="12" cy="12" r="7.2" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M12 8.2v4.1l2.6 1.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
  delivered: '<path d="M7.4 12.2l3 3 6.2-6.4" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
  'not-delivered': '<path d="M8.4 8.4l7.2 7.2M15.6 8.4l-7.2 7.2" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>',
  offday: '<rect x="7.2" y="8" width="9.6" height="8.4" rx="1.4" fill="none" stroke="#fff" stroke-width="1.7"/><path d="M7.2 10.6h9.6M9.4 6.8v2.2M14.6 6.8v2.2" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>',
  other: '<path d="M8.2 12.2L12 8.6l3.8 3.6V16H8.2z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/>',
};
const RIDER_ICON = '<path class="cb-rider-body" d="M32 81.2C32 81.2 7.2 51.4 7.2 32.4 7.2 18.6 18.4 7.4 32 7.4s24.8 11.2 24.8 25c0 19-24.8 48.8-24.8 48.8z"/><circle class="cb-rider-ring" cx="32" cy="31.2" r="16.2"/><g fill="#fff"><path d="M20.4 26.2h12.2c.5 0 .9.4.9.9v8.2H20.4v-9.1z"/><path d="M33.5 28.8h4.3c.4 0 .8.2 1 .5l2.3 3c.2.2.2.5.2.8v2.2h-7.8v-6.5z"/><circle cx="24.4" cy="36.2" r="2.15"/><circle cx="37.4" cy="36.2" r="2.15"/></g><path class="cb-rider-cut" d="M34.8 29.6h2.8l1.7 2.2h-4.5v-2.2z"/><circle class="cb-rider-cut" cx="24.4" cy="36.2" r=".85"/><circle class="cb-rider-cut" cx="37.4" cy="36.2" r=".85"/>';

const stopPinHtml = (s: StopState) => `<span class="cb-pin-mark"><svg viewBox="0 0 24 24" aria-hidden="true">${STOP_ICON[s]}</svg></span>`;
const riderPinHtml = () => `<span class="cb-rider-pulse"></span><svg class="cb-rider-svg" viewBox="0 0 64 84" aria-hidden="true">${RIDER_ICON}</svg>`;

let loader: Promise<any> | null = null;
function loadMaps(): Promise<any> {
  const w = window as any;
  if (w.google?.maps) return Promise.resolve(w.google.maps);
  loader ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY!)}&v=weekly`;
    s.async = true;
    s.onload = () => resolve(w.google.maps);
    s.onerror = () => { loader = null; reject(new Error('Google Maps could not load.')); };
    document.head.appendChild(s);
  });
  return loader;
}

function pinOverlay(g: any) {
  return class extends g.OverlayView {
    pos: any;
    el: HTMLDivElement;
    constructor(pos: any, el: HTMLDivElement) { super(); this.pos = pos; this.el = el; }
    onAdd() { this.el.style.position = 'absolute'; this.getPanes().overlayMouseTarget.appendChild(this.el); }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(this.pos);
      if (!p) return;
      this.el.style.left = p.x + 'px';
      this.el.style.top = p.y + 'px';
    }
    onRemove() { this.el.remove(); }
    setPos(lat: number, lng: number) { this.pos = new g.LatLng(lat, lng); this.draw(); }
  };
}

function infoHtml(title: string, lines: string[], tone: string) {
  const wrap = document.createElement('div');
  wrap.className = 'cb-map-info';
  const head = document.createElement('strong');
  head.textContent = title;
  wrap.appendChild(head);
  const chip = document.createElement('span');
  chip.className = 'cb-map-chip';
  chip.style.background = tone;
  chip.textContent = lines[0] ?? '';
  wrap.appendChild(chip);
  for (const t of lines.slice(1)) { const d = document.createElement('div'); d.textContent = t; wrap.appendChild(d); }
  return wrap;
}

/** Delivery pins and rider pins. Owner and admin. */
export default function MapPage() {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || todayPk();
  const live = date === todayPk();
  const [area, setArea] = useState<string | null>(null);
  const [show, setShow] = useState('today');
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const { data } = useQuery({ queryKey: ['map', date, area], queryFn: () => api<{ pins: Pin[]; riders: Rider[]; unpinned: any[]; withoutPin: number }>('/reports/map', { query: { date, area } }), refetchInterval: live ? 15_000 : 60_000 });
  const pins = useMemo(() => (data?.pins ?? []).filter((p) => show === 'all' || p.today), [data, show]);
  const riders = useMemo(() => data?.riders ?? [], [data]);
  const counts = Object.fromEntries((Object.keys(COLORS) as StopState[]).map((k) => [k, (data?.pins ?? []).filter((p) => state(p) === k).length]));
  return (
    <Page title="Map" actions={<Group justify="flex-end"><Select w={190} placeholder="All service areas" clearable value={area} onChange={setArea} data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} /><TextInput type="date" value={date} onChange={(e) => setParams({ date: e.currentTarget.value })} /></Group>}>
      <Group justify="space-between" wrap="wrap">
        <Group gap={10} className="cb-map-legend">
          {(Object.keys(COLORS) as StopState[]).map((k) => <Group key={k} gap={6}><span className={'cb-legend-pin ' + k} /><Text size="xs" c="gray.8">{LABEL[k]} ({counts[k] ?? 0})</Text></Group>)}
          <Group gap={6}><span className="cb-legend-rider live" /><Text size="xs" c="gray.8">Rider live ({riders.filter((r) => r.lat != null && riderLook(r) === 'live').length})</Text></Group>
          <Group gap={6}><span className="cb-legend-rider stale" /><Text size="xs" c="gray.8">Rider last seen ({riders.filter((r) => r.lat != null && riderLook(r) !== 'live').length})</Text></Group>
        </Group>
        <SegmentedControl value={show} onChange={setShow} data={[{ value: 'today', label: `Stops on ${dateLabel(date)}` }, { value: 'all', label: 'All customers' }]} />
      </Group>
      {KEY ? <GoogleMap pins={pins} riders={live ? riders : []} fitKey={`${date}|${area ?? ''}|${show}|${riders.map((r) => r.id + (r.lat != null ? '1' : '0')).join()}`} /> : <Alert color="yellow" title="Map key not set">Add a Google Maps key (VITE_GOOGLE_MAPS_KEY) to show the map. Until then, use the list below: each customer opens in Google Maps.</Alert>}
      {live && riders.length > 0 && <Card p="sm"><Text fw={600} size="sm" mb={4}>Riders</Text>
        {riders.map((r) => { const look = riderLook(r); return <Group key={r.id} justify="space-between" wrap="wrap"><Group gap={8}><span className={'cb-legend-rider ' + look} /><Text size="sm">{r.name} · {r.areas.join(', ') || 'no area'} · {r.phone}</Text></Group>
          <Group gap={8}><Text size="xs" c={look === 'blocked' ? 'red' : 'dimmed'}>{RIDER_LOOK[look]} · {RIDER_STATUS[r.status] ?? r.status}{r.at ? ` · ${stale(r.at) ? 'last seen' : 'seen'} ${dateLabel(r.at)} ${timeLabel(r.at)}` : ''}</Text>{r.lat != null && <Anchor size="xs" href={`https://www.google.com/maps?q=${r.lat},${r.lng}`} target="_blank" rel="noreferrer">{look === 'live' ? 'Google Maps' : 'Last seen here'}</Anchor>}</Group></Group>; })}
      </Card>}
      <SimpleGrid cols={{ base: 1, md: data?.unpinned.length ? 2 : 1 }}>
        <Card p="xs"><ScrollArea h={KEY ? 260 : 520}>
          <div className="cb-list">
            {pins.map((p) => (
              <Group key={p.id} justify="space-between" wrap="nowrap" px={6}>
                <Group gap={8} wrap="nowrap"><span className={'cb-legend-pin ' + state(p)} />
                  <div><Anchor component={Link} to={'/customers/' + p.id} size="sm" fw={600}>{p.name} · {p.number}</Anchor><Text size="xs" c="dimmed">{p.phone} · {p.area ?? 'no area'}{p.address ? ' · ' + p.address : ''}</Text></div></Group>
                <Group gap={6} wrap="nowrap">
                  <Text size="xs" fw={700} c={COLORS[state(p)]}>{LABEL[state(p)]}{p.today?.deliveredAt ? ' ' + timeLabel(p.today.deliveredAt) : ''}{p.today?.reason ? ' · ' + p.today.reason : ''}</Text>
                  <Anchor size="xs" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">Google Maps</Anchor>
                </Group>
              </Group>))}
            {!pins.length && <Text size="sm" c="dimmed" p="sm">No customers with a location to show.</Text>}
          </div>
        </ScrollArea></Card>
        {!!data?.unpinned.length && <Card p="sm">
          <Text fw={600} size="sm">Stops without a location ({data.unpinned.length})</Text>
          <Text size="xs" c="dimmed" mb="xs">The rider's app saves the location at the next delivery.</Text>
          {data.unpinned.map((c) => <Text key={c.id} size="sm">{c.name} · {c.number} · {c.phone}{c.address ? ' · ' + c.address : ''}</Text>)}
        </Card>}
      </SimpleGrid>
      {data && data.withoutPin > 0 && <Text size="xs" c="dimmed">{data.withoutPin} customer{data.withoutPin > 1 ? 's have' : ' has'} no location yet.</Text>}
      <Badge variant="light" color="gray" w="fit-content">{live ? 'Riders update every 15 seconds' : 'Updates every minute'}</Badge>
    </Page>
  );
}

function GoogleMap({ pins, riders, fitKey }: { pins: Pin[]; riders: Rider[]; fitKey: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const Overlay = useRef<any>(null);
  const pinMarks = useRef(new Map<string, OverlayMark>());
  const riderMarks = useRef(new Map<string, OverlayMark>());
  const pinData = useRef(pins);
  const riderData = useRef(riders);
  const info = useRef<any>(null);
  const fitted = useRef('');
  const [err, setErr] = useState('');
  pinData.current = pins;
  riderData.current = riders;
  useEffect(() => {
    let cancelled = false;
    loadMaps().then((g) => {
      if (cancelled || !el.current) return;
      Overlay.current ??= pinOverlay(g);
      map.current ??= new g.Map(el.current, { center: { lat: 24.8966, lng: 67.1931 }, zoom: 12, mapTypeControl: false, streetViewControl: false, fullscreenControl: true });
      info.current ??= new g.InfoWindow();
      const keepPins = new Set(pins.map((p) => p.id));
      for (const [id, m] of pinMarks.current) if (!keepPins.has(id)) { m.overlay.setMap(null); pinMarks.current.delete(id); }
      for (const p of pins) {
        const st = state(p);
        let m = pinMarks.current.get(p.id);
        if (m) {
          m.overlay.setPos(p.lat, p.lng);
          if (m.el.dataset.state !== st) { m.el.dataset.state = st; m.el.className = 'cb-map-pin ' + st; m.el.innerHTML = stopPinHtml(st); }
          m.el.title = `${p.name} · ${p.number} · ${LABEL[st]}`;
        } else {
          const node = document.createElement('div');
          node.className = 'cb-map-pin ' + st;
          node.dataset.state = st;
          node.title = `${p.name} · ${p.number} · ${LABEL[st]}`;
          node.innerHTML = stopPinHtml(st);
          node.addEventListener('click', () => {
            const pin = pinData.current.find((x) => x.id === p.id) ?? p;
            const look = state(pin);
            info.current.setContent(infoHtml(`${pin.name} · ${pin.number}`, [LABEL[look] + (pin.today?.reason ? ' · ' + pin.today.reason : ''), pin.phone, pin.address ?? ''].filter(Boolean), COLORS[look]));
            info.current.setPosition({ lat: pin.lat, lng: pin.lng });
            info.current.open({ map: map.current });
          });
          const overlay = new Overlay.current(new g.LatLng(p.lat, p.lng), node);
          overlay.setMap(map.current);
          pinMarks.current.set(p.id, { overlay, el: node });
        }
      }
      const liveRiders = riders.filter((x) => x.lat != null && x.lng != null);
      const keepRiders = new Set(liveRiders.map((r) => r.id));
      for (const [id, m] of riderMarks.current) if (!keepRiders.has(id)) { m.overlay.setMap(null); riderMarks.current.delete(id); }
      for (const r of liveRiders) {
        const look = riderLook(r);
        let m = riderMarks.current.get(r.id);
        if (m) {
          m.overlay.setPos(r.lat!, r.lng!);
          if (m.el.dataset.state !== look) { m.el.dataset.state = look; m.el.className = 'cb-map-rider ' + look; m.el.innerHTML = riderPinHtml(); }
          m.el.title = `${r.name} · Rider · ${RIDER_LOOK[look]}`;
        } else {
          const node = document.createElement('div');
          node.className = 'cb-map-rider ' + look;
          node.dataset.state = look;
          node.title = `${r.name} · Rider · ${RIDER_LOOK[look]}`;
          node.innerHTML = riderPinHtml();
          node.addEventListener('click', () => {
            const rider = riderData.current.find((x) => x.id === r.id) ?? r;
            const now = riderLook(rider);
            info.current.setContent(infoHtml(rider.name, [RIDER_LOOK[now], rider.phone, rider.areas.join(', ') || 'No area', rider.at ? `${stale(rider.at) ? 'Last seen' : 'Seen'} ${timeLabel(rider.at)}` : ''].filter(Boolean), RIDER_COLORS[now]));
            info.current.setPosition({ lat: rider.lat, lng: rider.lng });
            info.current.open({ map: map.current });
          });
          const overlay = new Overlay.current(new g.LatLng(r.lat!, r.lng!), node);
          overlay.setMap(map.current);
          riderMarks.current.set(r.id, { overlay, el: node });
        }
      }
      if (fitted.current !== fitKey) {
        const b = new g.LatLngBounds();
        pins.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
        liveRiders.forEach((r) => b.extend({ lat: r.lat!, lng: r.lng! }));
        if (!b.isEmpty()) { map.current.fitBounds(b, 48); if (pins.length + liveRiders.length === 1) map.current.setZoom(15); fitted.current = fitKey; }
      }
    }).catch((e) => setErr(e.message));
    return () => { cancelled = true; };
  }, [pins, riders, fitKey]);
  useEffect(() => () => {
    for (const m of pinMarks.current.values()) m.overlay.setMap(null);
    for (const m of riderMarks.current.values()) m.overlay.setMap(null);
    pinMarks.current.clear();
    riderMarks.current.clear();
  }, []);
  if (err) return <Alert color="red">{err} Check the key and that the Maps JavaScript API is enabled for it.</Alert>;
  return <div ref={el} className="cb-map" />;
}
