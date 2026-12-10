import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { parseParticipantTopic, participantTopic } from '@cockpit/protocol';
import type { Command, CommandAck, IncidentMessage } from '@cockpit/protocol';
import { bug } from './bugs.js';
import { incidentErrors, incidentRouter } from './incidents/router.js';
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

  const incidents = new IncidentStore({
    // Everyone still inside gets the event on their own topic, filtered for them; someone who left is cut off.
    onEvent: (incidentId, event, presentIds) => {
      // BUG dm_leak: one person who was not addressed is also sent the private message.
      const extra =
        bug('dm_leak') && event.type === 'message_sent'
          ? presentIds.find((id) => !canReadMessage(event.payload.message, id))
          : undefined;
      for (const id of presentIds) {
        const forThem = id === extra ? event : eventFor(event, id);
        hub.sendPrivate(participantTopic(opts.orgId, incidentId, id), { kind: 'event', event: forThem });
      }
      if (event.type === 'participant_left') {
        hub.closePrivate(participantTopic(opts.orgId, incidentId, event.payload.participantId));
      }
    },
  });

  // Records in the history when a drone's telemetry stops being current.
  const watcher = new DroneWatcher(opts.orgId);
  const watching = setInterval(() => incidents.noteDrones(watcher.readings(Date.now())), incidentConfig.watchEveryMs);
  httpServer.on('close', () => clearInterval(watching));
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
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method !== 'GET') console.log(`[backend] ${req.method} ${req.path} from ${req.ip} ua=${(req.get('user-agent') ?? '').slice(0, 40)} ref=${req.get('referer') ?? '-'}`);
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

  app.get('/api/devices', async (_req, res) => {
    try {
      const devices = await sim.devices();
      res.json({ devices, orgId: opts.orgId });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  app.use('/api/control', controlRouter(sim, video, faults));
  app.use('/api/incidents', incidentRouter(incidents));
  app.use('/api/incidents', incidentErrors);

  app.get('/dashboard', (_req, res) => res.sendFile(join(publicDir, 'dashboard.html')));
  app.use('/dashboard', express.static(publicDir));
  app.get('/', (_req, res) => res.redirect('/dashboard'));

  return { app, httpServer, io: hub.io, publish: hub.publish, sim, video, retained, faults };
}
