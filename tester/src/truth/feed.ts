/** The tester's own subscription to the same telemetry the browser gets: the truth about the drones. */
import { io, type Socket } from 'socket.io-client';
import { config, protocol } from '../config';
import { get } from './api';

export interface Device {
  id: string;
  name: string;
  type: 'drone' | 'dock';
  dockId?: string;
}

export interface Sample {
  at: number;
  payload: any;
}

export class Feed {
  devices: Device[] = [];
  private socket!: Socket;
  private history = new Map<string, Sample[]>();
  /** Server clock minus ours. */
  private offset = 0;

  now = () => Date.now() + this.offset;

  async start(): Promise<void> {
    const before = Date.now();
    const { now } = await get<{ now: number }>('/api/time');
    this.offset = now - (before + Date.now()) / 2;
    this.devices = await this.waitForDevices();
    this.socket = io(config.api, { auth: { 'org-id': config.orgId }, transports: ['websocket'] });
    this.socket.on('connect', () => this.subscribeAll());
    // socket.io does not come back by itself after the server cuts or refuses a socket.
    this.socket.on('disconnect', (reason) => reason === 'io server disconnect' && setTimeout(() => this.socket.connect(), 500));
    this.socket.on('connect_error', () => !this.socket.active && setTimeout(() => this.socket.connected || this.socket.connect(), 1000));
    this.socket.onAny((topic: string, payload: unknown) => {
      const list = this.history.get(topic) ?? [];
      list.push({ at: this.now(), payload });
      if (list.length > 60) list.shift();
      this.history.set(topic, list);
    });
  }

  /** Just after a restart the backend has no device list yet, until the simulator has connected. */
  private async waitForDevices(): Promise<Device[]> {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const devices = await get<{ devices?: Device[] }>('/api/devices').then((r) => r.devices, () => undefined);
      if (devices?.length) return devices;
      if (Date.now() > deadline) throw new Error('The app has no devices after 60 s: is the simulator connected?');
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  private subscribeAll(): void {
    for (const d of this.devices) {
      for (const attribute of d.type === 'drone' ? protocol.droneAttributes : ['dock']) {
        this.socket.emit(protocol.subscribe, { topic: protocol.telemetryTopic(config.orgId, d.id, attribute) });
      }
    }
  }

  stop(): void {
    this.socket?.close();
  }

  get drones(): Device[] {
    return this.devices.filter((d) => d.type === 'drone');
  }

  samples(device: string, attribute: string): Sample[] {
    return this.history.get(protocol.telemetryTopic(config.orgId, device, attribute)) ?? [];
  }

  latest(device: string, attribute: string): any {
    return this.samples(device, attribute).at(-1)?.payload;
  }

  /**
   * Age of the drone's data by the time written inside it; the older of position and heartbeat.
   * For each, the newest reading counts, not the last to arrive: delayed messages can overtake each other.
   */
  age(drone: string): number {
    const newest = (attribute: string, field: string) => {
      const stamps = this.samples(drone, attribute).map((s) => s.payload?.[field]).filter((t): t is number => typeof t === 'number');
      return stamps.length ? Math.max(...stamps) : undefined;
    };
    const times = [newest('global_position', 'timestamp'), newest('heartbeat', 'device_heartbeat_timestamp')].filter(
      (t): t is number => t !== undefined,
    );
    return times.length ? this.now() - Math.min(...times) : Infinity;
  }

  /** Positions received lately: the screen may be showing any one of them. */
  recentPositions(drone: string, withinMs = 3000): { latitude: number; longitude: number }[] {
    const all = this.samples(drone, 'global_position');
    const recent = all.filter((s) => s.at >= this.now() - withinMs);
    return (recent.length ? recent : all.slice(-1)).map((s) => s.payload?.position).filter(Boolean);
  }
}
