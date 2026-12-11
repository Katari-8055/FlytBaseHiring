import { useEffect, useRef, useState } from 'react';
import { bug } from '../bugs';
import { useClock } from '../incident/clock';
import { FRESHNESS_LABEL, agoText, videoFreshness } from '../incident/freshness';
import { useNetwork } from '../incident/network';
import { useVideoState } from '../incident/video.store';
import { freshnessConfig } from '../incident/freshness.config';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { frameCount, playWhep, type WhepState } from './whep';

/** Time since the last new picture, re-checked on a timer; null before the first one. */
function useFrameAge(videoRef: React.RefObject<HTMLVideoElement>, active: boolean): number | null {
  const [age, setAge] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    let last = 0;
    let lastAt: number | null = null;
    const timer = setInterval(() => {
      const el = videoRef.current;
      if (!el) return;
      const count = frameCount(el);
      if (count > 0 && count !== last) {
        last = count;
        lastAt = Date.now();
      }
      setAge(lastAt === null ? null : Date.now() - lastAt);
    }, freshnessConfig.tickMs);
    return () => clearInterval(timer);
  }, [videoRef, active]);
  return age;
}

/** One drone's picture. It is re-created for every drone and stream, so nothing carries over. */
function VideoFeed({ droneId, name, url }: { droneId?: string; name?: string; url: string | null }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<WhepState>('connecting');
  const connected = useClock((s) => s.status === 'connected');
  // Re-render on the page clock, so "still loading" eventually becomes "disconnected".
  useClock((s) => s.now);
  const openedAt = useRef(Date.now());
  const enabled = url !== null;
  const frameAgeMs = useFrameAge(videoRef, enabled);

  useEffect(() => {
    const el = videoRef.current;
    if (!url || !el) return;
    return playWhep(url, el, setState);
  }, [url]);

  const freshness = videoFreshness({
    enabled,
    reconnecting: state === 'reconnecting',
    frameAgeMs,
    openForMs: Date.now() - openedAt.current,
    connected,
  });
  const loading = freshness === 'unavailable' && enabled;
  const word = !enabled ? 'off' : loading ? 'loading' : freshness;

  useEffect(() => {
    useVideoState.setState({ droneId: droneId ?? null, freshness });
  }, [droneId, freshness]);

  return (
    <div className="video-tile" data-testid={TESTIDS.videoTile} data-drone-id={droneId} data-video-status={word} data-freshness={freshness}>
      <div className="video-header">
        <span>FPV {name ? `· ${name}` : ''}</span>
        <span className={`video-state video-state-${word}`} data-testid={TESTIDS.videoState}>
          {loading ? 'loading' : enabled ? FRESHNESS_LABEL[freshness] : 'Unavailable'}
        </span>
      </div>
      {enabled ? (
        <div className="video-frame">
          <video data-testid={TESTIDS.videoPlayer} data-state={state} ref={videoRef} autoPlay muted playsInline className="video-player" />
          {freshness !== 'live' && (
            <div className="video-overlay" data-testid={TESTIDS.videoOverlay}>
              {loading
                ? `Loading ${name ?? 'video'}…`
                : `Not live: ${frameAgeMs === null ? 'no picture' : `last picture ${agoText(frameAgeMs)}`}`}
            </div>
          )}
        </div>
      ) : (
        <div className="video-placeholder" data-testid={TESTIDS.videoPlayer} data-state="off">
          Video off
        </div>
      )}
    </div>
  );
}

/** On a poor connection the picture is the first thing to go; everything else keeps coming. */
function VideoPaused({ droneId, name }: { droneId?: string; name?: string }) {
  const resume = useNetwork((s) => s.showAnyway);
  useEffect(() => {
    useVideoState.setState({ droneId: droneId ?? null, freshness: 'unavailable' });
  }, [droneId]);
  return (
    <div className="video-tile" data-testid={TESTIDS.videoTile} data-drone-id={droneId} data-video-status="paused" data-freshness="unavailable">
      <div className="video-header">
        <span>FPV {name ? `· ${name}` : ''}</span>
        <span className="video-state" data-testid={TESTIDS.videoState}>Paused</span>
      </div>
      <div className="video-placeholder" data-testid={TESTIDS.videoPaused} role="status">
        Video paused: your connection is slow. Updates keep coming.
        <button type="button" className="btn btn-small" data-testid={TESTIDS.videoResume} onClick={resume}>
          Show video anyway
        </button>
      </div>
    </div>
  );
}

export function VideoTile() {
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const devices = useTelemetryStore((s) => s.devices);
  const gone = useTelemetryStore((s) => (selected ? s.removed[selected] : undefined));
  const device = devices.find((d) => d.id === selected) ?? gone;
  const droneId = device?.type === 'drone' ? device.id : device?.droneId;
  const video = useTelemetryStore((s) => (droneId ? s.data[droneId]?.video : undefined));
  const url = video?.enabled === true && video.url ? video.url : null;
  const name = gone?.name ?? devices.find((d) => d.id === droneId)?.name;
  const firstUrl = useRef<string | null>(null);
  firstUrl.current ??= url;
  const paused = useNetwork((s) => s.slow && !s.insisted);

  // BUG slow_keeps_video: a poor connection is noticed but the video keeps taking the bandwidth.
  if (paused && url !== null && !bug('slow_keeps_video')) return <VideoPaused droneId={droneId} name={name} />;

  // BUG video_mismatch: the label follows the selection, but the player is never restarted.
  if (bug('video_mismatch')) return <VideoFeed key="stuck" droneId={droneId} name={name} url={firstUrl.current} />;

  return <VideoFeed key={`${droneId}|${url}`} droneId={droneId} name={name} url={url} />;
}
