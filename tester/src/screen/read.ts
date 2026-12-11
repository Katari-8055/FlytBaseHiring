/** What a user can see, read from data-testid and data-* attributes. The only file that knows the markup. */
import type { Page } from 'playwright-core';

export interface Screen {
  sync: string | null;
  status: string | null;
  participantId: string | null;
  lastSeq: number;
  error: string | null;
  endedNotice: boolean;
  participants: { id: string; name: string; self: boolean; presence: string; role: string; freshness: string; lat: number | null; lon: number | null }[];
  pins: { id: string; text: string }[];
  areas: { id: string; text: string; status: string }[];
  messages: { id: string; text: string; private: boolean; delivery: string }[];
  pending: { id: string; text: string; delivery: string }[];
  draft: string | null;
  rows: { id: string; freshness: string }[];
  panel: {
    droneId: string | null;
    heading: string;
    shownId: string;
    dock: string;
    freshness: string | null;
    positionFreshness: string | null;
    lat: number | null;
    lon: number | null;
    battery: string;
    compass: string;
    fields: Record<string, string>;
  };
  video: { droneId: string | null; label: string; status: string; freshness: string | null };
  map: { id: string; kind: string; lat: number; lon: number; freshness: string | null; selected: boolean; areaStatus: string | null }[];
  timeline: { seq: number; type: string; what: string }[];
  review: { seq: number; type: string; time: string; who: string; what: string }[];
  /** What my own messages say about reaching people. */
  receipts: { id: string; recipients: number; delivered: number; acked: number | null }[];
  /** The urgent message demanding attention, and whether all of it and its button fit on the screen. */
  urgent: { id: string; text: string; fits: boolean } | null;
  requests: { id: string; text: string; status: string; droneId: string | null; canAccept: boolean }[];
  /** Pictures shown with pins; `width` is 0 if the picture did not load. */
  photos: { pinId: string; width: number }[];
  warnings: { code: string; level: string; text: string }[];
  rowWarnings: { id: string; level: string }[];
  videoPaused: boolean;
  summary: { people: number; areas: number; pins: number; requests: number } | null;
}

export function readScreen(page: Page): Promise<Screen> {
  return page.evaluate(() => {
    const one = (id: string, root: ParentNode = document) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const all = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector));
    const byId = (id: string) => all(`[data-testid="${id}"]`);
    const text = (el: Element | null | undefined) => el?.textContent?.trim() ?? '';
    const num = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v));
    const entry = (el: HTMLElement) => ({
      seq: Number(el.dataset.eventSeq),
      type: el.dataset.eventType ?? '',
      time: el.querySelector('time')?.getAttribute('datetime') ?? '',
      who: text(el.querySelector('strong')),
      what: text(el.querySelector('span')),
    });
    const bar = one('incident-bar');
    const panel = one('drone-panel');
    const video = one('video-tile');
    return {
      sync: bar?.dataset.sync ?? null,
      status: bar?.dataset.incidentStatus ?? null,
      participantId: bar?.dataset.participantId ?? null,
      lastSeq: Number(bar?.dataset.lastSeq ?? 0),
      error: one('incident-error') ? text(one('incident-error')) : null,
      endedNotice: !!one('incident-ended-notice'),
      participants: byId('participant-row').map((el) => ({
        id: el.dataset.participantId!,
        name: text(one('participant-name', el)),
        self: el.dataset.self === 'true',
        presence: el.dataset.presence ?? '',
        role: el.dataset.role ?? '',
        freshness: el.dataset.freshness ?? '',
        lat: num(el.dataset.lat),
        lon: num(el.dataset.lon),
      })),
      pins: byId('pin-row').map((el) => ({ id: el.dataset.pinId!, text: text(el) })),
      areas: byId('area-row').map((el) => ({ id: el.dataset.areaId!, text: text(el), status: el.dataset.areaStatus ?? '' })),
      messages: all('[data-testid="chat-list"] [data-testid="chat-message"]').map((el) => ({
        id: el.dataset.messageId!,
        text: text(el.querySelector('.message-text')),
        private: el.dataset.private === 'true',
        delivery: el.dataset.delivery ?? '',
      })),
      pending: byId('chat-pending').map((el) => ({
        id: el.dataset.messageId!,
        text: text(el.querySelector('.message-text')),
        delivery: el.dataset.delivery ?? '',
      })),
      draft: (one('pin-form') ?? one('area-form'))?.dataset.state ?? null,
      rows: all('li[data-testid^="device-row-"]').map((el) => ({ id: el.dataset.droneId!, freshness: el.dataset.freshness ?? '' })),
      panel: {
        droneId: panel?.dataset.droneId ?? null,
        heading: text(panel?.querySelector('h2 span')),
        shownId: text(one('drone-id')),
        dock: text(one('drone-dock')),
        freshness: panel?.dataset.freshness ?? null,
        positionFreshness: panel?.dataset.positionFreshness ?? null,
        lat: num(panel?.dataset.lat),
        lon: num(panel?.dataset.lon),
        battery: text(one('telemetry-battery')),
        compass: text(one('telemetry-heading')),
        fields: Object.fromEntries(byId('drone-field').map((el) => [el.dataset.key!, text(el.querySelector('dd'))])),
      },
      video: {
        droneId: video?.dataset.droneId ?? null,
        label: text(video?.querySelector('.video-header span')),
        status: video?.dataset.videoStatus ?? '',
        freshness: video?.dataset.freshness ?? null,
      },
      map: byId('map-entity').map((el) => ({
        id: el.dataset.entityId!,
        kind: el.dataset.kind!,
        lat: Number(el.dataset.lat),
        lon: Number(el.dataset.lon),
        freshness: el.dataset.freshness ?? null,
        selected: el.dataset.selected === 'true',
        areaStatus: el.dataset.areaStatus ?? null,
      })),
      receipts: all('[data-testid="chat-list"] [data-testid="chat-message"]').flatMap((el) => {
        const r = one('chat-receipts', el);
        return r
          ? [{ id: el.dataset.messageId!, recipients: Number(r.dataset.recipientCount), delivered: Number(r.dataset.deliveredCount), acked: num(r.dataset.ackedCount) }]
          : [];
      }),
      urgent: (() => {
        const el = one('urgent-alert');
        if (!el) return null;
        const inside = (node: Element | null) => {
          const r = node?.getBoundingClientRect();
          return !!r && r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1;
        };
        const button = one('urgent-ack', el);
        const b = button?.getBoundingClientRect();
        const onTop = !!b && !!button?.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        return { id: el.dataset.messageId!, text: text(el), fits: inside(el) && inside(button) && onTop };
      })(),
      requests: byId('request-row').map((el) => ({
        id: el.dataset.requestId!,
        text: text(el.querySelector('.incident-name')),
        status: el.dataset.status ?? '',
        droneId: el.dataset.droneId ?? null,
        canAccept: !!one('request-accept', el),
      })),
      photos: byId('pin-row').flatMap((el) => {
        const img = one('pin-photo-thumb', el) as HTMLImageElement | null;
        return img ? [{ pinId: el.dataset.pinId!, width: img.naturalWidth }] : [];
      }),
      warnings: byId('drone-rule-warning').map((el) => ({ code: el.dataset.code ?? '', level: el.dataset.level ?? '', text: text(el) })),
      rowWarnings: all('li[data-testid^="device-row-"][data-warning]').map((el) => ({ id: el.dataset.droneId!, level: el.dataset.warning! })),
      videoPaused: !!one('video-paused'),
      summary: (() => {
        const el = one('summary');
        return el ? { people: Number(el.dataset.people), areas: Number(el.dataset.areas), pins: Number(el.dataset.pins), requests: Number(el.dataset.requests) } : null;
      })(),
      timeline: byId('timeline-entry').map(entry),
      review: byId('review-entry').map(entry),
    };
  });
}
