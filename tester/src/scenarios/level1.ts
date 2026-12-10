import type { Route } from 'playwright-core';
import { countNamed, countText, overlaps, shownAsDone, type Box } from '../checks/level1';
import { limits } from '../config';
import type { User } from '../users/user';
import type { Context } from './context';
import type { Observer, Scenario } from './types';

/** The named person is listed exactly this often, on a screen and on the server. */
async function listed(t: Context, who: User, observer: Observer, name: string, times: number, when: string): Promise<void> {
  const read = async () => ({ screen: countNamed((await who.screen()).participants, name), server: countNamed(await observer.present(), name) });
  const ok = (v: { screen: number; server: number }) => v.screen === times && v.server === times;
  await t.eventually(`${name} listed ${times}x ${when} (${who.name}'s screen and server)`, read, ok, `${times} and ${times}`);
  await t.always(`${name} stays listed ${times}x ${when}`, read, ok, `${times} and ${times}`);
}

const nowhere = { 'access-control-allow-origin': '*' };
const refuse = (route: Route) => route.fulfill({ status: 409, headers: nowhere, contentType: 'application/json', body: '{"error":"refused for this test"}' });

export const level1: Scenario[] = [
  {
    id: 'L1-01', level: 1, layer: 1,
    intent: 'When I join I appear exactly once, to me and to others',
    preconditions: 'A new incident', actions: 'Two people join one after the other',
    expected: 'Each listed once on every screen and on the server',
    validation: 'Participant rows against the server list', evidence: 'Screenshots, participant list',
    async run(t) {
      const { observer, users: [ravi, priya] } = await t.room('Ravi', 'Priya');
      t.step('Ravi and Priya join');
      await listed(t, ravi, observer, 'Ravi', 1, 'after joining');
      await listed(t, ravi, observer, 'Priya', 1, 'after joining');
      await listed(t, priya, observer, 'Ravi', 1, 'after joining');
    },
  },
  {
    id: 'L1-02', level: 1, layer: 1,
    intent: 'Clicking Join twice in a hurry adds me once',
    preconditions: 'A new incident', actions: 'Two mouse clicks on Join, 150 ms apart',
    expected: 'One participant; the button cannot be pressed again meanwhile',
    validation: 'Participant rows against the server list', evidence: 'Screenshots, participant list',
    async run(t) {
      const observer = await t.observer();
      const ravi = await t.user('Ravi');
      // A slow answer, as on a poor connection, so the second click lands while the first is still running.
      await ravi.intercept('join', async (route) => {
        await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });
      t.step('Ravi double-clicks Join while the server is slow');
      const { disabledBetween } = await ravi.doubleClickJoin(observer.incidentId);
      t.check('Join cannot be pressed again while joining', disabledBetween !== false, 'disabled or gone', { disabledBetween });
      await ravi.inside();
      await listed(t, ravi, observer, 'Ravi', 1, 'after a double-click');
    },
  },
  {
    id: 'L1-03', level: 1, layer: 1,
    intent: 'Leaving removes me and coming back adds me once',
    preconditions: 'Two people inside', actions: 'Ravi leaves, then joins again',
    expected: 'Gone after leaving, listed once after returning',
    validation: 'Priya’s list against the server', evidence: 'Screenshots',
    async run(t) {
      const { observer, users: [ravi, priya] } = await t.room('Ravi', 'Priya');
      t.step('Ravi leaves');
      await ravi.leave();
      await listed(t, priya, observer, 'Ravi', 0, 'after leaving');
      t.step('Ravi joins again');
      await ravi.join(observer.incidentId);
      await listed(t, priya, observer, 'Ravi', 1, 'after rejoining');
    },
  },
  {
    id: 'L1-04', level: 1, layer: 1,
    intent: 'The key controls are usable on a phone, a tablet and a desktop',
    preconditions: 'Inside an incident', actions: 'Open at 390, 820 and 1440 px width',
    expected: 'Each control is visible and clickable; floating panels do not cover each other',
    validation: 'Element rectangles and a hit test at each centre', evidence: 'A screenshot per width',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 900]] as const) {
        t.step(`Reload at ${name} width ${width}`);
        await ravi.page.setViewportSize({ width, height });
        await ravi.page.reload();
        await ravi.inside();
        await ravi.mapReady();
        const controls = ['incident-leave', 'incident-end', 'pin-add', 'map-view-2d', 'map-view-3d', 'video-tile', 'chat-panel', 'device-row-drone-1', 'drone-panel'];
        const unusable: string[] = [];
        for (const id of controls) {
          const el = ravi.id(id);
          await el.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined);
          const problem = await el
            .evaluate((node) => {
              const r = node.getBoundingClientRect();
              if (r.width < 8 || r.height < 8) return 'not visible';
              if (r.left < -1 || r.right > window.innerWidth + 1) return 'cut off sideways';
              const y = Math.min(r.top + r.height / 2, window.innerHeight - 2);
              const hit = document.elementFromPoint(r.left + r.width / 2, Math.max(y, 2));
              return hit && (node === hit || node.contains(hit)) ? '' : `covered by ${hit?.className || hit?.tagName}`;
            }, undefined, { timeout: 5000 })
            .catch(() => 'missing');
          if (problem) unusable.push(`${id}: ${problem}`);
        }
        t.check(`${name}: key controls usable`, unusable.length === 0, 'all visible and clickable', unusable);
        const boxes: Box[] = [];
        for (const id of ['pin-add', 'map-view-toggle', 'video-tile', 'chat-panel']) {
          const b = await ravi.id(id).boundingBox();
          if (b) boxes.push({ name: id, x: b.x, y: b.y, w: b.width, h: b.height });
        }
        const crossed = overlaps(boxes);
        t.check(`${name}: floating panels do not overlap`, crossed.length === 0, 'no overlap', crossed);
        const sideways = await ravi.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        t.check(`${name}: no sideways scrolling`, sideways <= 1, '0 px', `${sideways} px`);
        const squeezed = await ravi.page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>('body *'))
            .filter((el) => el.children.length === 0 && el.offsetParent !== null && (el.textContent?.trim().length ?? 0) >= 4)
            .flatMap((el) => {
              const r = el.getBoundingClientRect();
              const size = Number.parseFloat(getComputedStyle(el).fontSize);
              // Narrower than a couple of letters yet several lines tall: one letter per line.
              return r.width > 0 && r.width < size * 2.5 && r.height > size * 3.5 ? [`"${el.textContent!.trim().slice(0, 30)}" ${Math.round(r.width)} px wide`] : [];
            }),
        );
        t.check(`${name}: no text is squeezed into an unreadable column`, squeezed.length === 0, 'readable text', squeezed.slice(0, 5));
        t.attach(`layout-${name}.png`, await ravi.page.screenshot());
      }
    },
  },
  {
    id: 'L1-05', level: 1, layer: 2,
    intent: 'A pin or message is only shown as done once the server has accepted it',
    preconditions: 'Two people inside', actions: 'Hold, refuse and cut Ravi’s requests',
    expected: 'Held: shown as on its way. Refused or lost: shown as failed. Never listed as done',
    validation: 'Ravi’s lists, and what reached the observer', evidence: 'Screenshots, requests',
    async run(t) {
      const { observer, users: [ravi] } = await t.room('Ravi', 'Priya');
      await ravi.mapReady();

      for (const [kind, label] of [['messages', 'message'], ['pins', 'pin']] as const) {
        const send = (token: string) => (kind === 'pins' ? ravi.pin(token) : ravi.say(token));
        const waiting = async (token: string) => {
          const s = await ravi.screen();
          return kind === 'pins' ? s.pinForm : (s.pending.find((p) => p.text.includes(token))?.state ?? null);
        };
        const clearPin = async () => {
          if (kind === 'pins' && (await ravi.id('pin-cancel').count())) await ravi.id('pin-cancel').click();
        };

        let held: Route | undefined;
        let release = await ravi.intercept(kind, (route) => void (held = route));
        const slow = t.token(`${label}held`);
        t.step(`Ravi sends a ${label} and the server does not answer yet`);
        await send(slow);
        await t.always(`a ${label} with no answer yet is not shown as done`, async () => shownAsDone(await ravi.screen(), slow), (n) => n === 0, '0 listed');
        await t.eventually(`a ${label} with no answer yet is shown as on its way`, () => waiting(slow), (v) => v === 'sending', 'sending', 4000);
        await held?.continue();
        await release();
        await t.eventually(`the ${label} appears once after the answer`, async () => shownAsDone(await ravi.screen(), slow), (n) => n === 1, '1');
        await clearPin();

        for (const [how, handler] of [['refused by the server', refuse], ['lost on the way', (r: Route) => r.abort()]] as const) {
          release = await ravi.intercept(kind, handler);
          const token = t.token(`${label}bad`);
          t.step(`Ravi sends a ${label} that is ${how}`);
          await send(token);
          await t.eventually(`a ${label} ${how} is shown as failed`, () => waiting(token), (v) => v === 'failed', 'failed', 15_000);
          await t.always(`a ${label} ${how} is never shown as done`, async () => shownAsDone(await ravi.screen(), token), (n) => n === 0, '0 listed');
          t.check(`a ${label} ${how} reached nobody`, !JSON.stringify(observer.received).includes(token), 'not delivered', token);
          await release();
          await clearPin();
        }
      }
    },
  },
  {
    id: 'L1-06', level: 1, layer: 2,
    intent: 'Waiting and failure are visible, never a blank screen or a false success',
    preconditions: 'A new incident', actions: 'Slow join, unreachable join, unreachable start',
    expected: 'A busy state while waiting, an error message after failure, and not inside',
    validation: 'Button state and error text presence', evidence: 'Screenshots',
    async run(t) {
      const observer = await t.observer();
      const ravi = await t.user('Ravi');
      const button = () => ravi.joinButton(observer.incidentId);
      await ravi.id('incident-name-input').fill('Ravi');

      let held: Route | undefined;
      let release = await ravi.intercept('join', (route) => void (held = route));
      t.step('Ravi joins while the server is slow');
      await button().click({ timeout: limits.settleMs });
      await t.eventually('a busy state shows while joining', () => button().isDisabled(), Boolean, 'button busy', 4000);
      await held?.abort();
      await release();

      release = await ravi.intercept('join', (route) => route.abort());
      await t.eventually('an error shows after a failed join', async () => (await ravi.screen()).error, (e) => !!e, 'an error message');
      await t.always('a failed join does not put Ravi inside', async () => (await ravi.screen()).participantId, (id) => id === null, 'outside');
      await release();

      release = await ravi.intercept('start', (route) => route.abort());
      t.step('Ravi starts an incident the server never gets');
      await ravi.id('incident-title-input').fill(t.token('unreachable'));
      await ravi.id('incident-start').click();
      await t.eventually('an error shows after a failed start', async () => (await ravi.screen()).error, (e) => !!e, 'an error message');
      await t.always('a failed start does not put Ravi inside', async () => (await ravi.screen()).participantId, (id) => id === null, 'outside');
      await release();
    },
  },
  {
    id: 'L1-07', level: 1, layer: 1,
    intent: 'The app can be used from the keyboard and its controls have names',
    preconditions: 'A new incident', actions: 'Tab through the page; join with Enter; select a drone with Enter',
    expected: 'Every control is named; the main controls can be reached and used',
    validation: 'Accessible names and focus order', evidence: 'List of unreached controls',
    async run(t) {
      const observer = await t.observer();
      const ravi = await t.user('Ravi');
      const unnamed = () =>
        ravi.page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLInputElement>('button, input, select, summary'))
            .filter((el) => el.offsetParent !== null)
            .filter((el) => !(el.getAttribute('aria-label') || el.textContent?.trim() || el.labels?.[0]?.textContent?.trim() || el.title))
            .map((el) => el.outerHTML.slice(0, 120)),
        );
      /** Presses Tab until focus lands on the control, if it ever does. */
      const tabTo = async (testId: string) => {
        for (let i = 0; i < 60; i++) {
          const at = await ravi.page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
          if (at === testId) return true;
          await ravi.page.keyboard.press('Tab');
        }
        return false;
      };
      t.check('lobby controls have names', (await unnamed()).length === 0, 'none unnamed', await unnamed());
      await ravi.id('incident-name-input').fill('Ravi');
      await ravi.joinButton(observer.incidentId).waitFor();
      t.step('Ravi reaches Join with Tab and presses Enter');
      await ravi.joinButton(observer.incidentId).focus();
      await ravi.page.keyboard.press('Shift+Tab');
      await ravi.page.keyboard.press('Tab');
      await ravi.page.keyboard.press('Enter');
      await ravi.inside();
      await ravi.mapReady();
      t.check('controls inside have names', (await unnamed()).length === 0, 'none unnamed', await unnamed());
      const missed: string[] = [];
      for (const id of ['incident-leave', 'incident-end', 'pin-add', 'chat-input', 'device-row-drone-2']) if (!(await tabTo(id))) missed.push(id);
      t.check('main controls can be reached with Tab', missed.length === 0, 'all reachable', missed);
      if (!missed.includes('device-row-drone-2')) {
        await tabTo('device-row-drone-2');
        await ravi.page.keyboard.press('Enter');
        await t.eventually('Enter selects the focused drone', async () => (await ravi.screen()).panel.droneId, (d) => d === 'drone-2', 'drone-2', 5000);
      }
    },
  },
  {
    id: 'L1-08', level: 1, layer: 1,
    intent: 'The whole journey works: start, join, look at a drone, pin, chat, leave, review',
    preconditions: 'Ready app', actions: 'Everything through the screen',
    expected: 'Each step visible to the other person and kept in the record',
    validation: 'Both screens and the server record', evidence: 'Screenshots, record',
    async run(t) {
      const ravi = await t.user('Ravi');
      const priya = await t.user('Priya');
      const title = t.token('journey');
      t.step('Ravi starts an incident');
      await ravi.id('incident-name-input').fill('Ravi');
      await ravi.id('incident-title-input').fill(title);
      await ravi.id('incident-start').click();
      await ravi.inside();
      const incidentId = (await ravi.id('incident-bar').getAttribute('data-incident-id'))!;
      t.step('Priya joins');
      await priya.join(incidentId);
      t.step('Priya looks at drone 3');
      await priya.select('drone-3');
      await t.eventually('Priya’s panel shows drone 3', async () => (await priya.screen()).panel.droneId, (d) => d === 'drone-3', 'drone-3');
      const pin = t.token('pin');
      const message = t.token('msg');
      t.step('Ravi pins, Priya writes');
      await ravi.pin(pin);
      await t.eventually('Priya sees the pin', async () => countText((await priya.screen()).pins, pin), (n) => n === 1, '1');
      await priya.say(message);
      await t.eventually('Ravi sees the message', async () => countText((await ravi.screen()).messages, message), (n) => n === 1, '1');
      t.step('Priya leaves, Ravi ends and reviews');
      await priya.leave();
      await t.eventually('Ravi no longer lists Priya', async () => countNamed((await ravi.screen()).participants, 'Priya'), (n) => n === 0, '0');
      await ravi.end();
      await t.must('the incident shows as ended', async () => (await ravi.screen()).status, (s) => s === 'ended', 'ended');
      await ravi.openReview();
      const wanted: [string, string, string][] = [
        ['participant_joined', 'Ravi', ''], ['participant_joined', 'Priya', ''], ['pin_added', 'Ravi', pin],
        ['message_sent', 'Priya', message], ['participant_left', 'Priya', ''], ['incident_ended', 'Ravi', ''],
      ];
      const missing = async () => {
        const review = (await ravi.screen()).review;
        return wanted.filter(([type, who, text]) => !review.some((e) => e.type === type && e.who === who && e.what.includes(text)));
      };
      await t.eventually('the review holds every step with the right person', missing, (m) => m.length === 0, 'nothing missing', 5000);
    },
  },
];
