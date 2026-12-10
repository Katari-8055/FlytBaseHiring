import { chromium, type Browser } from 'playwright-core';

/** The installed Chrome: it can decode the drone video, and uses the graphics card for the map. */
export function launch(): Promise<Browser> {
  return chromium.launch({
    channel: 'chrome',
    headless: process.env.QA_HEADED !== '1',
    args: ['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
  });
}
