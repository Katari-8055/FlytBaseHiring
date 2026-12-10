/** Level 1: what one user sees and does. */
import { config, limits } from '../config';
import { countNamed, countText, overlaps, type Box } from '../checks/level1';
import { judge } from '../judge';
import { call } from '../truth/api';
import type { Scenario } from './types';

const presentNamed = async (observer: { snapshot: () => Promise<any> }, name: string) =>
  countNamed((await observer.snapshot()).participants.filter((p: any) => !p.leftAt), name);

export const level1: Scenario[] = [
  {
    id: 'L1-01',
    level: 1,
    layer: 1,
    requirement: 'FR-1.2, FR-1.3, 8.4',
    intent: 'A person given the invite link gets in once, with only a name and a role',
    preconditions: 'A new incident started on screen by Ravi',
    actions: 'Priya opens the invite link, types a name, picks a role, presses Join',
    expected: 'Priya appears exactly once, with that role, for everyone; no secret key appears in the page or address',
    validation: 'Participant rows on Ravi’s screen compared with the API; Priya’s DOM and URL searched for her key',
    evidence: 'screenshots, participant rows',
    run: async (t) => {
      const { ravi, link, observer } = await t.room();
      const priya = await t.user('Priya');
      t.step('Priya opens the invite link and joins as drone operator');
      const id = await priya.join(link, 'drone_operator');
      await t.eventually('Ravi sees Priya exactly once', async () => countNamed((await ravi.screen()).participants, 'Priya'), (n) => n === 1, '1 row');
      t.check('the server holds Priya exactly once', (await presentNamed(observer, 'Priya')) === 1, '1 participant', await presentNamed(observer, 'Priya'));
      const row = (await ravi.screen()).participants.find((p) => p.id === id);
      t.check('Ravi sees the role Priya picked', row?.role === 'drone_operator', 'drone_operator', row?.role);
      const { key } = await priya.session();
      const exposed = [await priya.page.content(), priya.page.url(), priya.consoleLines.join('\n')].some((text) => text.includes(key));
      t.check('the secret key is not in the page, address or console', !exposed, 'not found', exposed ? 'found' : 'not found');
      t.step('Someone opens a link with a wrong token');
      const stranger = await t.user('Stranger');
      await stranger.page.goto(`${config.app}/join/${'x'.repeat(32)}`, { timeout: limits.pageLoadMs });
      await t.eventually('a wrong link shows an error and no join form', async () => ({ invalid: await stranger.id('join-invalid').count(), form: await stranger.id('incident-join').count() }), (v) => v.invalid === 1 && v.form === 0, 'an error, no form');
      const text = await stranger.page.locator('body').innerText();
      t.check('the error reveals nothing about any incident', !text.includes('incident-') && !text.includes('Ravi'), 'no title, no names', text.slice(0, 200));
    },
  },
  {
    id: 'L1-02',
    level: 1,
    layer: 1,
    requirement: 'FR-1.3',
    intent: 'A hurried double-click on Join adds one person',
    preconditions: 'A new incident',
    actions: 'Priya double-clicks Join',
    expected: 'One Priya, for everyone; the button is not clickable twice',
    validation: 'Rows on screen and participants in the API, watched for a while after joining',
    evidence: 'screenshots, participant list',
    run: async (t) => {
      const { ravi, link, observer } = await t.room();
      const priya = await t.user('Priya');
      t.step('Priya double-clicks Join');
      const { disabledBetween } = await priya.doubleClickJoin(link);
      t.observed.push(`between the two clicks the button was ${disabledBetween === null ? 'gone' : disabledBetween ? 'disabled' : 'still enabled'}`);
      await priya.inside();
      await t.eventually('Ravi sees Priya', async () => countNamed((await ravi.screen()).participants, 'Priya'), (n) => n >= 1, 'at least 1');
      await t.always('there is exactly one Priya on screen', async () => countNamed((await ravi.screen()).participants, 'Priya'), (n) => n === 1, '1 row', 4000);
      const n = await presentNamed(observer, 'Priya');
      t.check('there is exactly one Priya on the server', n === 1, '1 participant', n);
    },
  },
  {
    id: 'L1-03',
    level: 1,
    layer: 1,
    requirement: 'FR-1.4',
    intent: 'Leaving and coming back keeps one entry per person',
    preconditions: 'A new incident with Priya inside',
    actions: 'Priya leaves, then opens the link and joins again',
    expected: 'Ravi sees Priya leave, then come back, never twice',
    validation: 'Participant rows by presence',
    evidence: 'participant rows before and after',
    run: async (t) => {
      const { ravi, link, observer, users } = await t.room(['Priya']);
      const priya = users[1];
      const rows = async () => (await ravi.screen()).participants.filter((p) => p.name === 'Priya').map((p) => p.presence);
      t.step('Priya leaves');
      await priya.leave();
      await t.eventually('Ravi sees that Priya left', rows, (r) => r.length === 1 && r[0] === 'left', 'one row, left');
      t.step('Priya opens the link and joins again');
      await priya.join(link);
      await t.eventually('Ravi sees Priya present again', rows, (r) => r.filter((p) => p === 'connected').length === 1, 'one connected row');
      await t.always('Priya is not listed twice', rows, (r) => r.filter((p) => p !== 'left').length === 1 && r.length <= 1, 'one row', 3000);
      const n = await presentNamed(observer, 'Priya');
      t.check('the server holds one present Priya', n === 1, '1', n);
    },
  },
  {
    id: 'L1-04',
    level: 1,
    layer: 1,
    requirement: 'FR-1.5, 8.4',
    intent: 'Only the owner can end the incident',
    preconditions: 'A new incident with a guest',
    actions: 'The guest looks for an End button, tries the owner role, and calls End directly',
    expected: 'No way for a guest to end it, on screen or through the API',
    validation: 'Buttons on screen; API answers; incident status afterwards',
    evidence: 'API answers',
    run: async (t) => {
      const { ravi, link, token, observer, users } = await t.room(['Priya']);
      const priya = users[1];
      t.step('Priya looks for an End button');
      await priya.tab('incident');
      t.check('a guest has no End button', (await priya.id('incident-end').count()) === 0, 'none', await priya.id('incident-end').count());
      t.check('the owner has an End button', (await ravi.id('incident-end').count()) === 1, 'one', await ravi.id('incident-end').count());

      t.step('A second guest picks the role "Incident owner" on the join form');
      const mallory = await t.user('Mallory');
      await mallory.openInvite(link, 'owner');
      await mallory.id('incident-join').click();
      await t.eventually('the join is answered', async () => ({ s: await mallory.screen(), form: await mallory.id('join-page').count() }), (v) => !!v.s.participantId || !!v.s.error, 'joined or refused');
      const endButtons = await mallory.id('incident-end').count();
      t.check('choosing the owner role gives no End button', endButtons === 0, 'none', endButtons);

      t.step('A guest asks the server to end the incident');
      const direct = await call('POST', `/api/incidents/${observer.incidentId}/end`, { participantId: observer.participantId }, observer.headers);
      t.check('the server refuses a guest’s End', direct.status >= 400, 'a refusal', direct.status);
      const claimed = await call('POST', `/api/invites/${token}/join`, { name: 'Eve', role: 'owner', clientId: t.token('eve'), idempotencyKey: t.token('eve') });
      if (claimed.status === 200) {
        const end = await call('POST', `/api/incidents/${claimed.body.incidentId}/end`, { participantId: claimed.body.participant.id }, { 'x-participant-key': claimed.body.key });
        t.check('a self-declared owner cannot end it', end.status >= 400, 'a refusal', `joined as ${claimed.body.participant.role}; end answered ${end.status}`);
      }
      await t.always('the incident is still running', async () => (await observer.snapshot()).incident?.status, (s) => s === 'active', 'active');
    },
  },
  {
    id: 'L1-05',
    level: 1,
    layer: 3,
    requirement: '8.2',
    intent: 'The screen is usable on a phone, a tablet and a desktop',
    preconditions: 'A running incident with a pin and a message',
    actions: 'Open the incident at 390, 820 and 1280 pixels wide',
    expected: 'No sideways scrolling; key controls visible, uncovered and big enough to tap',
    validation: 'Geometry of the controls and what is on top of them',
    evidence: 'a screenshot per width',
    run: async (t) => {
      const { link, observer } = await t.room();
      await observer.pin(t.token('layout-pin'));
      await observer.say(t.token('layout-note'));
      for (const [label, width, height] of [['phone', 390, 780], ['tablet', 820, 1000], ['desktop', 1280, 760]] as const) {
        t.step(`Join on a ${label} (${width}×${height})`);
        const u = await t.user(`${label}-user`, { viewport: { width, height }, phone: label === 'phone' });
        await u.join(link);
        await u.mapReady();
        const phone = label === 'phone';
        const overflow = await u.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        t.check(`${label}: no sideways scrolling`, overflow <= 1, '0 px', overflow);
        const views: [Parameters<typeof u.tab>[0], string[]][] = [
          ['map', ['pin-add', 'area-add-circle', 'map-view-toggle', 'video-tile']],
          ['incident', ['incident-leave', 'incident-status']],
          ['drones', ['drone-freshness']],
          ['chat', ['chat-input', 'chat-send']],
        ];
        for (const [tab, ids] of views) {
          await u.tab(tab);
          if (tab === 'chat') await u.openChat();
          for (const testId of ids) {
            const target = u.id(testId).first();
            await target.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => undefined);
            const seen = await target
              .evaluate((el) => {
                const r = el.getBoundingClientRect();
                const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return { w: Math.round(r.width), h: Math.round(r.height), inside: r.x >= -1 && r.right <= innerWidth + 1 && r.y >= -1 && r.bottom <= innerHeight + 1, covered: !(top && (el === top || el.contains(top))) };
              }, undefined, { timeout: 4000 })
              .catch(() => null);
            const ok = !!seen && seen.w > 0 && seen.inside && !seen.covered;
            t.check(`${label}: ${testId} is visible and not covered`, ok, 'visible, inside the screen, on top', seen ?? 'not on screen');
            if (phone && seen && /pin-add|chat-send|incident-leave/.test(testId)) t.check(`phone: ${testId} is big enough to tap`, seen.h >= 30, 'at least 30 px high', seen.h);
          }
          if (tab === 'map') {
            const boxes: Box[] = [];
            for (const name of ['pin-add', 'area-add-circle', 'map-view-toggle', 'video-tile', 'chat-panel']) {
              const b = await u.id(name).first().boundingBox({ timeout: 2000 }).catch(() => null);
              if (b) boxes.push({ name, x: b.x, y: b.y, w: b.width, h: b.height });
            }
            t.check(`${label}: controls on the map do not overlap`, overlaps(boxes).length === 0, 'no overlaps', overlaps(boxes));
            const shot = await u.page.screenshot();
            t.attach(`${label}.png`, shot);
            const answer = await judge.ask('This is a screenshot of a web app with a map. Does the layout look usable, with no text or buttons cut off or piled on top of each other? Answer yes, no or unsure.', shot);
            if (answer === 'no') t.unsure.push(`the optional AI judge thinks the ${label} layout looks broken; a person should look`);
          }
        }
        await u.close();
        t.users.splice(t.users.indexOf(u), 1);
      }
    },
  },
  {
    id: 'L1-06',
    level: 1,
    layer: 2,
    requirement: 'FR-4.2, FR-4.3 (success only after confirmation)',
    intent: 'Nothing is shown as sent or saved until the server has accepted it',
    preconditions: 'A running incident',
    actions: 'Ravi sends a message, a pin and an area while the server answer is held back, then refused',
    expected: 'While waiting: shown as on its way. After a refusal: shown as failed, never as done',
    validation: 'Screen compared with what the observer actually received',
    evidence: 'screen state while held and after refusal',
    run: async (t) => {
      const { ravi, observer } = await t.room();
      for (const kind of ['messages', 'pins', 'areas'] as const) {
        const what = { messages: 'message', pins: 'pin', areas: 'area' }[kind];
        const text = t.token(`refused-${what}`);
        let release: () => void = () => undefined;
        const held = new Promise<void>((r) => (release = r));
        const stop = await ravi.intercept(new RegExp(`/api/incidents/[^/]+/${kind}$`), async (route) => {
          await held;
          await route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"the server is busy"}' });
        });
        t.step(`Ravi sends a ${what}; the server has not answered yet`);
        if (kind === 'messages') await ravi.say(text);
        if (kind === 'pins') await ravi.pin(text);
        if (kind === 'areas') await ravi.area(text);
        const done = async () => {
          const s = await ravi.screen();
          return { message: countText(s.messages, text), pin: countText(s.pins, text), area: countText(s.areas, text) };
        };
        const nothing = (d: { message: number; pin: number; area: number }) => d.message + d.pin + d.area === 0;
        await t.always(`a ${what} that is still on its way is not shown as done`, done, nothing, 'not listed with the confirmed items');
        t.step('The server refuses it');
        release();
        const failed = async () => {
          const s = await ravi.screen();
          return kind === 'messages' ? s.pending.find((p) => p.text.includes(text))?.delivery : s.draft;
        };
        await t.eventually(`a refused ${what} is shown as failed`, failed, (v) => v === 'failed', 'failed, with a way to retry');
        await t.always(`a refused ${what} never looks done`, done, nothing, 'not listed with the confirmed items');
        t.check(`the refused ${what} reached nobody`, !(await observer.heard(text, 500)), 'not received', 'received');
        await stop();
        if (kind !== 'messages') await ravi.id('pin-cancel').click({ timeout: 3000 }).catch(() => ravi.page.locator('.pin-form button[type="button"]').click());
      }
    },
  },
  {
    id: 'L1-07',
    level: 1,
    layer: 2,
    requirement: '8.3 (loading and error states)',
    intent: 'When the server cannot be reached, the screen says so and lets you try again',
    preconditions: 'An invite link',
    actions: 'Open the link while the invite check fails, then let it through',
    expected: 'An error with a retry button; no endless spinner; retry works',
    validation: 'Join page state',
    evidence: 'screenshot of the error',
    run: async (t) => {
      const { link } = await t.room();
      const priya = await t.user('Priya');
      const stop = await priya.intercept(/\/api\/invites\//, (route) => route.abort());
      t.step('Priya opens the link while the server is unreachable');
      await priya.page.goto(link, { timeout: limits.pageLoadMs });
      await t.eventually('an error is shown', () => priya.id('join-page').getAttribute('data-state'), (s) => s === 'error', 'error state', limits.pageLoadMs);
      t.check('the error offers another try', (await priya.page.getByRole('button', { name: /try again/i }).count()) === 1, 'a retry button', await priya.page.getByRole('button').allInnerTexts());
      await stop();
      t.step('The server is reachable again and Priya retries');
      await priya.page.getByRole('button', { name: /try again/i }).click();
      await t.eventually('the join form appears', () => priya.id('incident-join').count(), (n) => n === 1, 'the form');
    },
  },
  {
    id: 'L1-08',
    level: 1,
    layer: 1,
    requirement: 'accessibility basics',
    intent: 'Buttons and fields have names, and the keyboard can do the main things',
    preconditions: 'A running incident',
    actions: 'Look at every visible control; join and select a drone with the keyboard only',
    expected: 'Every control has an accessible name; Enter joins; Enter selects a drone',
    validation: 'DOM names and keyboard result',
    evidence: 'list of unnamed controls',
    run: async (t) => {
      const { ravi, link } = await t.room();
      const unnamed = await ravi.page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('button, input, select, textarea, [role="button"]'))
          .filter((el) => el.offsetParent !== null)
          .filter((el) => {
            const labelled = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent?.trim() || (el as HTMLInputElement).labels?.length || el.getAttribute('placeholder');
            return !labelled;
          })
          .map((el) => el.outerHTML.slice(0, 120)),
      );
      t.check('every visible control has a name', unnamed.length === 0, 'none unnamed', unnamed.slice(0, 6));
      t.step('Priya joins with the keyboard');
      const priya = await t.user('Priya');
      await priya.openInvite(link);
      await priya.id('incident-name-input').press('Enter');
      await priya.inside();
      t.step('Priya selects a drone with the keyboard');
      const drone = t.feed.drones.at(-1)!;
      await priya.id(`device-row-${drone.id}`).focus();
      await priya.page.keyboard.press('Enter');
      await t.eventually('Enter on a drone row selects it', async () => (await priya.screen()).panel.droneId, (id) => id === drone.id, drone.id);
    },
  },
  {
    id: 'L1-09',
    level: 1,
    layer: 1,
    requirement: 'FR-1 to FR-5 (full journey)',
    intent: 'Start, invite, join, watch a drone, mark an area, talk, leave, end, review',
    preconditions: 'Nothing',
    actions: 'The whole journey with two people',
    expected: 'Every step works and the record shows it',
    validation: 'Screens at each step and the record at the end',
    evidence: 'record entries',
    run: async (t) => {
      const { ravi, users } = await t.room(['Priya']);
      const priya = users[1];
      const drone = t.feed.drones[1] ?? t.feed.drones[0];
      t.step(`Priya selects ${drone.name}`);
      await priya.select(drone.id);
      await t.eventually('Priya sees that drone’s detail', async () => (await priya.screen()).panel.droneId, (id) => id === drone.id, drone.id);
      const area = t.token('journey-area');
      const note = t.token('journey-note');
      t.step('Ravi marks an area and Priya answers with a message');
      await ravi.area(area, 'polygon');
      await t.eventually('Priya sees the area', async () => countText((await priya.screen()).areas, area), (n) => n === 1, '1', limits.latencyMs);
      await priya.say(note);
      await t.eventually('Ravi sees the message', async () => countText((await ravi.screen()).messages, note), (n) => n === 1, '1', limits.latencyMs);
      t.step('Priya leaves; Ravi ends the incident and opens the record');
      await priya.leave();
      await ravi.end();
      await t.eventually('Ravi sees that it has ended', async () => (await ravi.screen()).endedNotice, Boolean, 'ended notice');
      await ravi.openRecord();
      const entries = (await ravi.screen()).review;
      const has = (type: string, containing = '') => entries.some((e) => e.type === type && e.what.includes(containing));
      const missing = [
        ['incident_started', ''],
        ['participant_joined', ''],
        ['area_added', area],
        ['message_sent', note],
        ['participant_left', ''],
        ['incident_ended', ''],
      ].filter(([type, text]) => !has(type, text));
      t.check('the record shows the whole journey', missing.length === 0, 'start, joins, area, message, leave, end', `missing: ${missing.map((m) => m[0]).join(', ')}`);
    },
  },
];
