/** Stands in for the simulator, to send telemetry no healthy drone would send. */
import { io, type Socket } from 'socket.io-client';
import { config, protocol } from '../config';
import { waitFor } from '../harness/wait';

export class Publisher {
  private constructor(private socket: Socket) {}

  static async connect(): Promise<Publisher> {
    const socket = io(`${config.api}${protocol.simNamespace}`, { auth: { secret: config.simSecret }, transports: ['websocket'] });
    await waitFor('publisher connection', () => socket.connected, Boolean, 10_000);
    return new Publisher(socket);
  }

  send(device: string, attribute: string, payload: unknown): void {
    this.socket.emit(protocol.simPublish, { topic: protocol.telemetryTopic(config.orgId, device, attribute), payload });
  }

  close(): void {
    this.socket.close();
  }
}
