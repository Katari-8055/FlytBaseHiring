import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { CLIENT_EVENTS, SIM_EVENTS, attributesTopic, isIncidentTopic, parseTopic } from '@cockpit/protocol';
import type { Command, CommandAck, IncidentMessage, PublishMessage, SubscribeMessage } from '@cockpit/protocol';
import type { RetainedStore } from './retained.js';
import type { FaultController } from '../control/faults.js';

export interface SocketDeps {
  simSharedSecret: string;
  corsOrigin: string[];
  retained: RetainedStore;
  onCommand: (cmd: Command) => Promise<CommandAck>;
  onSimStatus: (connected: boolean) => void;
  /** Set after construction so the controller can kick sockets through the hub. */
  faults?: () => FaultController | undefined;
  /** Sees every message at the moment it is actually delivered (after drop and delay faults). */
  onDelivered?: (msg: PublishMessage) => void;
  /** Checks the key for an incident topic and says what to send back to that one socket. */
  openIncidentTopic: (topic: string, key: unknown) => IncidentMessage;
  /** A socket started listening on a participant topic. */
  onPrivateOpened?: (socketId: string, topic: string) => void;
  /** A socket stopped listening on one topic, or (no topic) disconnected. */
  onPrivateClosed?: (socketId: string, topic?: string) => void;
}

export interface SocketHub {
  io: Server;
  publish: (msg: PublishMessage) => void;
  /** Direct send to an incident topic: never retained, and telemetry faults do not apply. */
  sendPrivate: (topic: string, message: IncidentMessage) => void;
  closePrivate: (topic: string) => void;
  kickClients: () => void;
  kickSimulator: () => void;
}

export function attachSocket(httpServer: HttpServer, deps: SocketDeps): SocketHub {
  const origin = deps.corsOrigin.includes('*') ? '*' : deps.corsOrigin;
  // A phone that loses signal is noticed within about 12 s. The timeout is not shorter because a
  // busy phone (for example while the 3D map loads) can take several seconds to answer.
  const io = new Server(httpServer, { cors: { origin }, pingInterval: 4000, pingTimeout: 8000 });

  const faults = () => deps.faults?.();

  /** deviceId -> attributes it has sent. */
  const attributes = new Map<string, Set<string>>();

  /** Tells browsers which attributes a device sends, so a new one is subscribed without a code change. */
  const announce = (t: string) => {
    const parsed = parseTopic(t);
    if (!parsed) return;
    const known = attributes.get(parsed.deviceId) ?? new Set<string>();
    if (known.has(parsed.attribute)) return;
    attributes.set(parsed.deviceId, known.add(parsed.attribute));
    const list = attributesTopic(parsed.orgId, parsed.deviceId);
    deps.retained.set(list, [...known]);
    io.of('/').to(list).emit(list, [...known]);
  };

  const publish = (msg: PublishMessage) => {
    const f = faults();
    if (f?.shouldDrop(msg.topic)) return;
    if (!msg.topic.endsWith('/alerts')) deps.retained.set(msg.topic, msg.payload);
    const emit = () => {
      announce(msg.topic);
      deps.onDelivered?.(msg);
      io.of('/').to(msg.topic).emit(msg.topic, msg.payload);
    };
    const delay = f?.delayFor() ?? 0;
    if (delay > 0) setTimeout(emit, delay);
    else emit();
  };

  io.of('/').use((_socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable'));
    next();
  });

  io.of('/').on('connection', (socket) => {
    socket.on(CLIENT_EVENTS.SUBSCRIBE, (msg: SubscribeMessage) => {
      const topic = msg?.topic;
      if (typeof topic !== 'string') return;
      if (isIncidentTopic(topic)) {
        const reply = deps.openIncidentTopic(topic, msg.key);
        if (reply.kind !== 'refused') socket.join(topic);
        socket.emit(topic, reply);
        if (reply.kind !== 'refused') deps.onPrivateOpened?.(socket.id, topic);
        return;
      }
      socket.join(topic);
      const last = deps.retained.get(topic);
      if (last !== undefined) socket.emit(topic, last);
    });

    socket.on(CLIENT_EVENTS.UNSUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic !== 'string') return;
      socket.leave(topic);
      if (isIncidentTopic(topic)) deps.onPrivateClosed?.(socket.id, topic);
    });

    socket.on('disconnect', () => deps.onPrivateClosed?.(socket.id));

    socket.on(CLIENT_EVENTS.COMMAND, async (cmd: Command, ack?: (a: CommandAck) => void) => {
      const reply = (a: CommandAck) => ack?.(a);
      if (!cmd || typeof cmd.deviceId !== 'string' || typeof cmd.type !== 'string') {
        return reply({ ok: false, error: 'invalid command' });
      }
      reply(await deps.onCommand(cmd));
    });
  });

  const sim = io.of('/sim');
  sim.use((socket, next) => {
    if (socket.handshake.auth?.secret !== deps.simSharedSecret) return next(new Error('unauthorized'));
    if (faults()?.simRefused()) return next(new Error('unavailable'));
    next();
  });
  sim.on('connection', (socket) => {
    deps.onSimStatus(true);
    socket.on(SIM_EVENTS.PUBLISH, (msg: PublishMessage) => {
      if (msg && typeof msg.topic === 'string') publish(msg);
    });
    socket.on('disconnect', () => deps.onSimStatus(sim.sockets.size > 0));
  });

  return {
    io,
    publish,
    sendPrivate: (topic, message) => void io.of('/').to(topic).emit(topic, message),
    closePrivate: (topic) => io.of('/').socketsLeave(topic),
    kickClients: () => io.of('/').disconnectSockets(true),
    kickSimulator: () => sim.disconnectSockets(true),
  };
}
