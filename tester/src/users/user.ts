/** One person with their own browser context (own storage, so own identity and own location). */
import type { Browser, BrowserContext, Page, Route } from 'playwright-core';
import { config, limits } from '../config';
import { until, waitFor, gesturePause } from '../harness/wait';
import { readScreen, type Screen } from '../screen/read';

export interface UserOptions {
  viewport?: { width: number; height: number };
  /** A phone: touch screen and narrow layout. */
  phone?: boolean;
  location?: { latitude: number; longitude: number };
  trace?: boolean;
}

export class User {
  /** Uncaught errors in the page: always a product problem. */
  pageErrors: string[] = [];
  consoleLines: string[] = [];
  networkFailures: string[] = [];
  /** Every video stream the page asked for. */
  videoRequests: string[] = [];

  private constructor(
    readonly name: string,
    readonly context: BrowserContext,
    readonly page: Page,
  ) {}

  static async open(browser: Browser, name: string, options: UserOptions = {}): Promise<User> {
    const context = await browser.newContext({
      viewport: options.viewport ?? (options.phone ? { width: 390, height: 780 } : { width: 1120, height: 700 }),
      hasTouch: !!options.phone,
      isMobile: !!options.phone,
      geolocation: options.location ?? { latitude: 18.5611, longitude: 73.6951 },
      permissions: ['geolocation'],
    });
    // The TypeScript runner wraps functions with a helper the page does not have.
    await context.addInitScript('window.__name = (f) => f;');
    if (config.blockMapTiles) await context.route(/google|cesium\.com|openstreetmap|virtualearth|arcgis/, (r) => r.abort());
    // Tracing is slow with a 3D map on screen, so only a re-run of something that did not pass records one.
    if (options.trace) await context.tracing.start({ snapshots: true });
    const page = await context.newPage();
    page.setDefaultTimeout(limits.settleMs);
    const user = new User(name, context, page);
    page.on('pageerror', (e) => user.pageErrors.push(e.message));
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && user.consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`));
    page.on('requestfailed', (r) => user.networkFailures.push(`${r.method()} ${r.url().slice(0, 100)} ${r.failure()?.errorText}`));
    page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/whep') && user.videoRequests.push(r.url()));
    return user;
  }

  id = (testId: string) => this.page.getByTestId(testId);
  screen = (): Promise<Screen> => readScreen(this.page);

  /** On a phone only one section is on screen at a time. */
  async tab(name: 'map' | 'incident' | 'drones' | 'chat'): Promise<void> {
    if (await this.id(`tab-${name}`).isVisible()) await this.id(`tab-${name}`).click();
  }

  /** Starts an incident as its owner and returns the invite link shown on screen. */
  async start(title: string): Promise<string> {
    await this.page.goto(config.app, { timeout: limits.pageLoadMs });
    await this.id('incident-name-input').fill(this.name, { timeout: limits.pageLoadMs });
    await this.id('incident-title-input').fill(title);
    await this.id('incident-start').click({ timeout: limits.pageLoadMs });
    await this.inside();
    await this.tab('incident');
    const link = await this.id('invite-link').inputValue();
    await this.tab('map');
    return link;
  }

  /** Opens the link and fills the form, without pressing Join. */
  async openInvite(link: string, role?: string): Promise<void> {
    await this.page.goto(link, { timeout: limits.pageLoadMs });
    await this.id('incident-name-input').fill(this.name, { timeout: limits.pageLoadMs });
    if (role) await this.id('join-role').selectOption(role);
  }

  async join(link: string, role?: string): Promise<string> {
    await this.openInvite(link, role);
    await this.id('incident-join').click({ timeout: limits.pageLoadMs });
    return this.inside();
  }

  /** Two real mouse clicks on the same spot, as a hurried user does. */
  async doubleClickJoin(link: string): Promise<{ disabledBetween: boolean | null }> {
    await this.openInvite(link);
    const box = (await this.id('incident-join').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await this.page.mouse.click(x, y);
    await gesturePause(150);
    // Read at once: waiting for a button that has gone would hide what happened.
    const disabledBetween = await this.page.evaluate(() => document.querySelector<HTMLButtonElement>('[data-testid="incident-join"]')?.disabled ?? null);
    await this.page.mouse.click(x, y);
    return { disabledBetween };
  }

  async inside(): Promise<string> {
    const s = await waitFor(`${this.name} inside the incident`, this.screen, (v) => v.sync === 'live' && !!v.participantId, limits.pageLoadMs);
    return s.participantId!;
  }

  /** This tab's own secrets. Used only to ask the API what this person may see. */
  session(): Promise<{ incidentId: string; participantId: string; key: string; ownerKey?: string; inviteToken: string }> {
    return this.page.evaluate(() => JSON.parse(sessionStorage.getItem('incident.session') ?? 'null'));
  }

  async leave(): Promise<void> {
    await this.tab('incident');
    await this.id('incident-leave').click();
    await waitFor(`${this.name} out`, this.screen, (s) => s.participantId === null, limits.settleMs);
  }

  async end(): Promise<void> {
    await this.tab('incident');
    await this.id('incident-end').click();
    await this.id('incident-end-confirm').click();
  }

  async select(droneId: string): Promise<void> {
    await this.tab('drones');
    await this.id(`device-row-${droneId}`).click();
  }

  async mapReady(): Promise<void> {
    await waitFor(`${this.name}'s map`, this.screen, (s) => s.map.some((m) => m.kind === 'drone'), limits.pageLoadMs);
  }

  /** Spots on the map that nothing covers, spread out so a shape drawn on them has a size. */
  private mapSpots(count: number): Promise<{ x: number; y: number }[]> {
    return this.page.evaluate((n) => {
      const canvas = document.querySelector('.cesium-widget canvas')!.getBoundingClientRect();
      const spots: { x: number; y: number }[] = [];
      for (const fy of [0.35, 0.5, 0.25, 0.6, 0.45]) {
        for (const fx of [0.35, 0.65, 0.5, 0.25, 0.75, 0.15, 0.85]) {
          const x = Math.round(canvas.x + canvas.width * fx);
          const y = Math.round(canvas.y + canvas.height * fy);
          const free = document.elementFromPoint(x, y)?.tagName === 'CANVAS';
          if (free && spots.every((s) => Math.hypot(s.x - x, s.y - y) > 60)) spots.push({ x, y });
          if (spots.length === n) return spots;
        }
      }
      return spots;
    }, count);
  }

  /** Presses a map tool and clicks the map until the form for it appears. */
  private async draw(button: string, form: string, clicks: number, finish = false): Promise<void> {
    await this.mapReady();
    await this.tab('map');
    // A map that is still drawing can swallow a click, so try again before giving up.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (button.startsWith('replace:')) {
        await this.tab('incident');
        await this.page.locator(`[data-testid="area-row"][data-area-id="${button.slice(8)}"] [data-testid="area-replace"]`).click();
        await this.tab('map');
      } else await this.id(button).click();
      const spots = await this.mapSpots(clicks);
      if (spots.length < clicks) throw new Error(`no ${clicks} uncovered spots on ${this.name}'s map`);
      for (const spot of spots) {
        await this.page.mouse.click(spot.x, spot.y);
        await gesturePause(350); // the pause between two taps, so they are not read as a double-click
      }
      if (finish) await this.id('area-finish').click({ timeout: 4000 }).catch(() => undefined);
      if ((await until(() => this.id(form).count(), (n) => n > 0, 4000)).ok) return;
      await this.id('draw-cancel').click({ timeout: 2000 }).catch(() => undefined);
    }
    throw new Error(`${this.name}'s map did not respond to taps`);
  }

  async startPin(note: string): Promise<void> {
    await this.draw('pin-add', 'pin-form', 1);
    await this.id('pin-note').fill(note);
  }

  async pin(note: string): Promise<void> {
    await this.startPin(note);
    await this.id('pin-save').click();
  }

  async startArea(label: string, shape: 'circle' | 'polygon' = 'circle'): Promise<void> {
    if (shape === 'circle') await this.draw('area-add-circle', 'area-form', 2);
    else await this.draw('area-add-polygon', 'area-form', 3, true);
    await this.id('area-label').fill(label);
  }

  /** Draws and shares an area. A tap while the map is still moving can make a shape the app refuses: draw it again. */
  async area(label: string, shape: 'circle' | 'polygon' = 'circle'): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.startArea(label, shape);
      await this.id('area-save').click();
      const outcome = await until(
        async () => ((await this.id('area-form').count()) === 0 ? 'closed' : (await this.id('pin-error').count()) ? 'refused' : 'sending'),
        (v) => v !== 'sending',
        limits.settleMs,
      );
      if (outcome.value !== 'refused' || attempt === 2) return;
      await this.id('pin-cancel').click();
    }
  }

  /** Replaces a circle area with a new boundary. */
  async replaceArea(areaId: string, label: string): Promise<void> {
    await this.draw(`replace:${areaId}`, 'area-form', 2);
    await this.id('area-label').fill(label);
    await this.id('area-save').click();
  }

  async openChat(): Promise<void> {
    await this.tab('chat');
    if (!(await this.id('chat-input').isVisible())) await this.page.locator('.chat-panel .chat-title').click();
  }

  /** `to` empty means everyone. */
  async say(text: string, to: string[] = []): Promise<void> {
    await this.openChat();
    const boxes = to.map((id) => this.page.locator(`[data-testid="chat-recipient"][data-participant-id="${id}"]`));
    if (to.length) {
      await this.id('chat-to').click();
      for (const box of boxes) await box.check();
    }
    await this.id('chat-input').fill(text);
    await this.id('chat-send').click();
    for (const box of boxes) await box.uncheck();
    if (to.length) await this.id('chat-to').click();
  }

  /** Sends a message to everyone marked urgent. */
  async sayUrgent(text: string): Promise<void> {
    await this.openChat();
    await this.id('chat-urgent').check();
    await this.id('chat-input').fill(text);
    await this.id('chat-send').click();
  }

  /** Asks the drone team about one drone. */
  async ask(text: string, droneId: string): Promise<void> {
    await this.tab('incident');
    await this.id('request-input').fill(text);
    await this.id('request-drone').selectOption(droneId);
    await this.id('request-send').click();
  }

  async answer(requestId: string, action: 'accept' | 'done' | 'decline'): Promise<void> {
    await this.tab('incident');
    await this.page.locator(`[data-testid="request-row"][data-request-id="${requestId}"] [data-testid="request-${action}"]`).click();
  }

  /** A pin with a picture attached. */
  async photoPin(note: string, picture: Buffer): Promise<void> {
    await this.startPin(note);
    await this.id('pin-photo').setInputFiles({ name: 'scene.png', mimeType: 'image/png', buffer: picture });
    await waitFor(`${this.name}'s picture preview`, () => this.id('pin-photo-preview').count(), (n) => n > 0, limits.settleMs);
    await this.id('pin-save').click();
  }

  async openTimeline(): Promise<void> {
    await this.tab('incident');
    if ((await this.id('timeline').count()) === 0) await this.id('timeline-toggle').click();
  }

  async openRecord(): Promise<void> {
    await this.tab('incident');
    await this.id('review-open').first().click();
    await this.tab('map');
    await waitFor(`${this.name}'s record`, this.screen, (s) => s.review.length > 0, limits.settleMs);
  }

  /** Holds, fails or refuses this user's own requests that match. */
  async intercept(pattern: RegExp, handle: (route: Route) => unknown): Promise<() => Promise<void>> {
    const handler = (route: Route) => (route.request().method() === 'OPTIONS' ? route.fallback() : handle(route));
    await this.page.route(pattern, handler);
    return () => this.page.unroute(pattern, handler);
  }

  offline = (value: boolean) => this.context.setOffline(value);

  async close(): Promise<void> {
    await this.context.close();
  }
}
