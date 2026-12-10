/** One person with their own browser context (own storage, so own identity). */
import type { Browser, BrowserContext, Page, Route } from 'playwright-core';
import { config, limits } from '../config';
import { gesturePause, until, waitFor } from '../harness/wait';
import { readScreen, type Screen } from '../screen/read';

export class User {
  /** Uncaught errors in the page: always a product problem. */
  pageErrors: string[] = [];
  consoleLines: string[] = [];
  networkFailures: string[] = [];
  videoRequests: string[] = [];
  socketFrames = 0;

  private constructor(
    readonly name: string,
    readonly context: BrowserContext,
    readonly page: Page,
  ) {}

  static async open(browser: Browser, name: string, trace = false): Promise<User> {
    const context = await browser.newContext({ viewport: { width: 1120, height: 700 } });
    // The TypeScript runner wraps functions with a helper the page does not have.
    await context.addInitScript('window.__name = (f) => f;');
    if (config.blockMapTiles) await context.route(/google|cesium\.com|openstreetmap|virtualearth|arcgis/, (r) => r.abort());
    // Tracing is slow with a 3D map on screen, so only a re-run of something that did not pass records one.
    if (trace) await context.tracing.start({ snapshots: true });
    const page = await context.newPage();
    const user = new User(name, context, page);
    page.on('pageerror', (e) => user.pageErrors.push(e.message));
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && user.consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`));
    page.on('requestfailed', (r) => user.networkFailures.push(`${r.method()} ${r.url().slice(0, 120)} ${r.failure()?.errorText}`));
    page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/whep') && user.videoRequests.push(r.url()));
    page.on('websocket', (ws) => ws.on('framereceived', () => user.socketFrames++));
    await page.goto(config.app, { timeout: limits.pageLoadMs });
    await user.id('incident-name-input').or(user.id('incident-bar').and(page.locator('[data-incident-id]'))).first().waitFor({ timeout: limits.pageLoadMs });
    return user;
  }

  id = (testId: string) => this.page.getByTestId(testId);
  screen = (): Promise<Screen> => readScreen(this.page);

  async inside(): Promise<string> {
    const s = await waitFor(`${this.name} inside the incident`, this.screen, (v) => v.sync === 'live' && !!v.participantId, limits.settleMs);
    return s.participantId!;
  }

  joinButton(incidentId: string) {
    return this.page.locator(`[data-testid="incident-item"][data-incident-id="${incidentId}"] [data-testid="incident-join"]`);
  }

  async join(incidentId: string): Promise<string> {
    await this.id('incident-name-input').fill(this.name);
    await this.joinButton(incidentId).click({ timeout: limits.settleMs });
    return this.inside();
  }

  /** Two real mouse clicks on the same spot, as a hurried user does. */
  async doubleClickJoin(incidentId: string): Promise<{ disabledBetween: boolean | null }> {
    await this.id('incident-name-input').fill(this.name);
    const button = this.joinButton(incidentId);
    await button.waitFor({ timeout: limits.settleMs });
    const box = (await button.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await this.page.mouse.click(x, y);
    await gesturePause(150);
    // Read at once: waiting for a button that has gone would hide what happened.
    const disabledBetween = await this.page.evaluate(
      (id) => document.querySelector<HTMLButtonElement>(`[data-incident-id="${id}"] [data-testid="incident-join"]`)?.disabled ?? null,
      incidentId,
    );
    await this.page.mouse.click(x, y);
    return { disabledBetween };
  }

  async leave(): Promise<void> {
    await this.id('incident-leave').click();
    await this.id('incident-name-input').waitFor({ timeout: limits.settleMs });
  }

  async end(): Promise<void> {
    await this.id('incident-end').click();
  }

  async select(droneId: string): Promise<void> {
    await this.id(`device-row-${droneId}`).click();
  }

  async mapReady(): Promise<void> {
    await waitFor(`${this.name}'s map`, this.screen, (s) => s.map.some((m) => m.kind === 'drone'), limits.pageLoadMs);
  }

  /** Chooses a spot on the map that nothing covers, clicks it and fills the form. */
  async startPin(note: string): Promise<void> {
    await this.mapReady();
    const point = await this.page.evaluate(() => {
      const canvas = document.querySelector('.cesium-widget canvas')!.getBoundingClientRect();
      for (const fy of [0.3, 0.2, 0.45]) {
        for (const fx of [0.4, 0.55, 0.25, 0.7]) {
          const x = canvas.x + canvas.width * fx;
          const y = canvas.y + canvas.height * fy;
          if (document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
        }
      }
      return null;
    });
    if (!point) throw new Error(`no uncovered spot on ${this.name}'s map`);
    // A map that is still drawing can swallow a click, so try again before giving up.
    for (let i = 0; i < 3; i++) {
      await this.id('pin-add').click();
      await this.page.mouse.click(point.x, point.y);
      if ((await until(() => this.id('pin-form').count(), (n) => n > 0, 4000)).ok) break;
      await this.id('pin-add').click();
    }
    await this.id('pin-note').fill(note, { timeout: 5000 });
  }

  async pin(note: string): Promise<void> {
    await this.startPin(note);
    await this.id('pin-save').click();
  }

  async openChat(): Promise<void> {
    if (!(await this.id('chat-input').isVisible())) await this.page.locator('.chat-title').click();
  }

  /** `to` empty means everyone. */
  async say(text: string, to: string[] = []): Promise<void> {
    await this.openChat();
    const boxes: ReturnType<Page['locator']>[] = [];
    if (to.length) {
      await this.id('chat-to').click();
      for (const participantId of to) boxes.push(this.page.locator(`[data-testid="chat-recipient"][data-participant-id="${participantId}"]`));
      for (const box of boxes) await box.check();
    }
    await this.id('chat-input').fill(text);
    await this.id('chat-send').click();
    for (const box of boxes) await box.uncheck();
    if (to.length) await this.id('chat-to').click();
  }

  async openReview(): Promise<void> {
    await this.id('review-open').first().click({ timeout: limits.settleMs });
    await waitFor(`${this.name}'s review`, this.screen, (s) => s.review.length > 0, limits.settleMs);
  }

  /** Holds, fails or refuses this user's own requests of one kind. */
  async intercept(kind: 'join' | 'messages' | 'pins' | 'start', handle: (route: Route) => unknown): Promise<() => Promise<void>> {
    const pattern = kind === 'start' ? /\/api\/incidents$/ : new RegExp(`/api/incidents/[^/]+/${kind}$`);
    const handler = (route: Route) => (route.request().method() === 'POST' ? handle(route) : route.fallback());
    await this.page.route(pattern, handler);
    return () => this.page.unroute(pattern, handler);
  }

  async close(): Promise<void> {
    await this.context.close();
  }
}
