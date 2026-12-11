import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { FRESHNESS_CONFIG, WARNING_RULES, parseParticipantTopic, participantTopic } from '@cockpit/protocol';
import type { Command, CommandAck, IncidentMessage } from '@cockpit/protocol';
import { bug } from './bugs.js';
import { incidentErrors, incidentRouter, inviteRouter, reviewRouter } from './incidents/router.js';
import { PresenceTracker } from './incidents/presence.js';
import { IncidentStore } from './incidents/store.js';
import { incidentConfig } from './incidents/config.js';
import { canReadMessage, eventFor } from './incidents/visibility.js';
import { DroneWatcher } from './incidents/watcher.js';
import { controlRouter } from './control/router.js';
import { FaultController } from './control/faults.js';
import { SimClient } from './control/sim-client.js';
import { VideoController } from './control/video.js';
import { RetainedStore } from './socket/retained.js';
import { attachSocket } from './socket/server.js';

export interface AppOptions {
  simSharedSecret: string;
  simUrl: string;
  corsOrigin: string[];
  orgId: string;
  videoApiUrl: string;
  videoRtspInternal: string;
  videoWhepPublicUrl: string;
  videoSampleFiles: string[];
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(opts: AppOptions) {
  const app = express();
  const httpServer = createServer(app);
  const retained = new RetainedStore();
  const sim = new SimClient(opts.simUrl);
  const startedAt = Date.now();
  let simConnected = false;
  let faults: FaultController | undefined;

  // Records drone flight changes and warnings in running incidents.
  const watcher: DroneWatcher = new DroneWatcher(opts.orgId, (activity) => incidents.noteSystem(activity));

  const sendTo = (incidentId: string, participantId: string, message: IncidentMessage) =>
    hub.sendPrivate(participantTopic(opts.orgId, incidentId, participantId), message);

  const incidents: IncidentStore = new IncidentStore({
    dronePosition: (droneId) => watcher.positionOf(droneId),
    onLive: (incidentId, message, presentIds) => {
      for (const id of presentIds) sendTo(incidentId, id, message);
    },
    droneReadings: () => watcher.readings(Date.now()),
    // Everyone still inside gets the event on their own topic, filtered for them; someone who left is cut off.
    onEvent: (incidentId, event, presentIds) => {
      // BUG dm_leak: one person who was not addressed is also sent the private message.
      const extra =
        bug('dm_leak') && event.type === 'message_sent'
          ? presentIds.find((id) => !canReadMessage(event.payload.message, id))
          : undefined;
      for (const id of presentIds) {
        sendTo(incidentId, id, { kind: 'event', event: id === extra ? event : eventFor(event, id) });
      }
      if (event.type === 'participant_left') {
        hub.closePrivate(participantTopic(opts.orgId, incidentId, event.payload.participantId));
      }
      // The end cuts off live access.
      if (event.type === 'incident_ended' && !bug('ended_still_open')) {
        for (const id of presentIds) hub.closePrivate(participantTopic(opts.orgId, incidentId, id));
      }
    },
  });

  const presence = new PresenceTracker(incidentConfig.disconnectGraceMs, (incidentId, participantId, connected) =>
    incidents.setPresence(incidentId, participantId, connected),
  );

  // Records in the history when a drone's telemetry stops being current.
  const watching = setInterval(() => incidents.noteDrones(watcher.readings(Date.now())), incidentConfig.watchEveryMs);
  httpServer.on('close', () => {
    clearInterval(watching);
    presence.stop();
  });
  watching.unref();

  const openIncidentTopic = (t: string, key: unknown): IncidentMessage => {
    const parsed = parseParticipantTopic(t);
    if (!parsed || parsed.orgId !== opts.orgId) return { kind: 'refused', reason: 'bad_key' };
    const reason = incidents.checkSubscribe(parsed.incidentId, parsed.participantId, key);
    if (reason) return { kind: 'refused', reason };
    return { kind: 'snapshot', snapshot: incidents.snapshot(parsed.incidentId, parsed.participantId) };
  };

  const hub = attachSocket(httpServer, {
    openIncidentTopic,
    onPrivateOpened: (socketId, t) => {
      const p = parseParticipantTopic(t);
      if (p) presence.opened(socketId, p.incidentId, p.participantId);
    },
    onPrivateClosed: (socketId, t) => {
      const p = t ? parseParticipantTopic(t) : null;
      if (!t || p) presence.closed(socketId, p?.incidentId, p?.participantId);
    },
    onDelivered: (msg) => watcher.observe(msg.topic, msg.payload),
    simSharedSecret: opts.simSharedSecret,
    corsOrigin: opts.corsOrigin,
    retained,
    onCommand: async (cmd: Command): Promise<CommandAck> => {
      try {
        return await sim.command(cmd);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    onSimStatus: (connected) => {
      simConnected = connected;
    },
    faults: () => faults,
  });

  const video = new VideoController({
    apiUrl: opts.videoApiUrl,
    rtspInternal: opts.videoRtspInternal,
    whepPublicUrl: opts.videoWhepPublicUrl,
    sampleFiles: opts.videoSampleFiles,
    orgId: opts.orgId,
    publish: hub.publish,
  });

  faults = new FaultController({
    kickClients: hub.kickClients,
    kickSimulator: hub.kickSimulator,
    video,
    droneIds: async () => (await sim.devices()).filter((d) => d.type === 'drone').map((d) => d.id),
  });

  app.use(cors({ origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin }));
  app.use(express.json({ limit: '300kb' }));
  app.use((req, _res, next) => {
    // Invite and review tokens are secrets that sit in the path, so they are left out of the log.
    const path = req.path.replace(/^\/api\/(invites|review)\/[^/]+/, '/api/$1/…');
    if (req.method !== 'GET') console.log(`[backend] ${req.method} ${path} from ${req.ip} ua=${(req.get('user-agent') ?? '').slice(0, 40)} ref=${req.get('referer') ?? '-'}`);
    next();
  });

  app.get('/api/health', async (_req, res) => {
    res.json({
      status: 'ok',
      simulator: simConnected ? 'connected' : 'disconnected',
      video: (await video.isUp()) ? 'up' : 'down',
      uptime: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  // Lets browsers measure data age on the server's clock instead of their own.
  app.get('/api/time', (_req, res) => res.json({ now: Date.now() }));

  // Read only: the same thresholds the screens and the record use.
  app.get('/api/config/freshness', (_req, res) => res.json(FRESHNESS_CONFIG));
  app.get('/api/config/warnings', (_req, res) => res.json({ rules: WARNING_RULES }));

  app.get('/api/devices', async (_req, res) => {
    try {
      const devices = await sim.devices();
      res.json({ devices, orgId: opts.orgId });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  app.use(
    '/api/control',
    controlRouter(sim, video, faults, (what, droneId = null) => {
      if (what === 'drone removed' && droneId) watcher.remove(droneId);
      incidents.noteSystem({ type: 'sim_event', payload: { what, droneId } });
    }),
  );
  app.use('/api/incidents', incidentRouter(incidents));
  app.use('/api/invites', inviteRouter(incidents));
  app.use('/api/review', reviewRouter(incidents));
  app.use(['/api/incidents', '/api/invites', '/api/review'], incidentErrors);

  app.get('/dashboard', (_req, res) => res.sendFile(join(publicDir, 'dashboard.html')));
  app.use('/dashboard', express.static(publicDir));
  app.get('/', (_req, res) => res.redirect('/dashboard'));

  return { app, httpServer, io: hub.io, publish: hub.publish, sim, video, retained, faults };
}
