/** What a user can see, read from data-testid and data-* attributes. The only file that knows the markup. */
import type { Page } from 'playwright-core';

export interface Screen {
  sync: string | null;
  status: string | null;
  participantId: string | null;
  connection: string | null;
  error: string | null;
  participants: { id: string; name: string; self: boolean }[];
  pins: { id: string; text: string }[];
  messages: { id: string; text: string; private: boolean }[];
  pending: { id: string; text: string; state: string }[];
  pinForm: string | null;
  rows: { id: string; freshness: string }[];
  panel: {
    droneId: string | null;
    heading: string;
    shownId: string;
    dock: string;
    freshness: string | null;
    lat: number | null;
    lon: number | null;
    battery: string;
    heading_deg: string;
    fields: Record<string, string>;
  };
  video: { droneId: string | null; label: string; status: string; badge: string };
  map: { id: string; kind: string; lat: number; lon: number; freshness: string | null; selected: boolean }[];
  review: { seq: number; type: string; time: string; who: string; what: string }[];
}

export function readScreen(page: Page): Promise<Screen> {
  return page.evaluate(() => {
    const one = (id: string, root: ParentNode = document) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const all = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector));
    const byId = (id: string) => all(`[data-testid="${id}"]`);
    const text = (el: Element | null | undefined) => el?.textContent?.trim() ?? '';
    const num = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v));
    const bar = one('incident-bar');
    const panel = one('drone-panel');
    const video = one('video-tile');
    return {
      sync: bar?.dataset.sync ?? null,
      status: bar?.dataset.incidentStatus ?? null,
      participantId: bar?.dataset.participantId ?? null,
      connection: one('incident-connection')?.dataset.connection ?? null,
      error: one('incident-error') ? text(one('incident-error')) : null,
      participants: byId('participant-row').map((el) => ({
        id: el.dataset.participantId!,
        name: text(el.querySelector('.incident-name')).replace(/you$/, ''),
        self: el.dataset.self === 'true',
      })),
      pins: byId('pin-row').map((el) => ({ id: el.dataset.pinId!, text: text(el) })),
      messages: all('[data-testid="chat-list"] [data-testid="chat-message"]').map((el) => ({
        id: el.dataset.messageId!,
        text: text(el.querySelector('.message-text')),
        private: el.dataset.private === 'true',
      })),
      pending: byId('chat-pending').map((el) => ({
        id: el.dataset.messageId!,
        text: text(el.querySelector('.message-text')),
        state: el.dataset.state!,
      })),
      pinForm: one('pin-form')?.dataset.state ?? null,
      rows: all('li[data-testid^="device-row-"]').map((el) => ({ id: el.dataset.droneId!, freshness: el.dataset.freshness! })),
      panel: {
        droneId: panel?.dataset.droneId ?? null,
        heading: text(panel?.querySelector('h2 span')),
        shownId: text(one('drone-id')),
        dock: text(one('drone-dock')),
        freshness: panel?.dataset.freshness ?? null,
        lat: num(panel?.dataset.lat),
        lon: num(panel?.dataset.lon),
        battery: text(one('telemetry-battery')),
        heading_deg: text(one('telemetry-heading')),
        fields: Object.fromEntries(byId('drone-field').map((el) => [el.dataset.key!, text(el.querySelector('dd'))])),
      },
      video: {
        droneId: video?.dataset.droneId ?? null,
        label: text(video?.querySelector('.video-header span')),
        status: video?.dataset.videoStatus ?? '',
        badge: text(one('video-state')),
      },
      map: byId('map-entity').map((el) => ({
        id: el.dataset.entityId!,
        kind: el.dataset.kind!,
        lat: Number(el.dataset.lat),
        lon: Number(el.dataset.lon),
        freshness: el.dataset.freshness ?? null,
        selected: el.dataset.selected === 'true',
      })),
      review: byId('review-entry').map((el) => ({
        seq: Number(el.dataset.eventSeq),
        type: el.dataset.eventType!,
        time: el.querySelector('time')?.getAttribute('datetime') ?? '',
        who: text(el.querySelector('strong')),
        what: text(el.querySelector('span')),
      })),
    };
  });
}
