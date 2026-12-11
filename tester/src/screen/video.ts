/** Looks at the picture itself, not the badge: a tiny grey copy of the current frame. */
import type { Page } from 'playwright-core';

export interface Frame {
  /** Frames drawn so far by this player. */
  count: number;
  /** 16 x 9 grey values, or null when there is no picture. */
  grey: number[] | null;
}

export function readFrame(page: Page): Promise<Frame> {
  return page.evaluate(() => {
    const video = document.querySelector<HTMLVideoElement>('video[data-testid="video-player"]');
    if (!video || !video.videoWidth) return { count: 0, grey: null };
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 9;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0, 16, 9);
    const rgba = ctx.getImageData(0, 0, 16, 9).data;
    const grey: number[] = [];
    for (let i = 0; i < rgba.length; i += 4) grey.push(Math.round((rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3));
    return { count: video.getVideoPlaybackQuality().totalVideoFrames, grey };
  });
}

/** Mean difference between two pictures, 0 to 255. */
export function difference(a: number[], b: number[]): number {
  return a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
}
