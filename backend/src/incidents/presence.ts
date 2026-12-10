/** Which sockets belong to which participant, so a dropped connection shows as disconnected, not left. */
export class PresenceTracker {
  /** "incidentId/participantId" -> socket ids. */
  private sockets = new Map<string, Set<string>>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private graceMs: number,
    private onChange: (incidentId: string, participantId: string, connected: boolean) => void,
  ) {}

  opened(socketId: string, incidentId: string, participantId: string): void {
    const who = `${incidentId}/${participantId}`;
    clearTimeout(this.timers.get(who));
    this.timers.delete(who);
    const set = this.sockets.get(who) ?? new Set<string>();
    set.add(socketId);
    this.sockets.set(who, set);
    this.onChange(incidentId, participantId, true);
  }

  /** The socket is gone, or no longer listens to this participant. Without a name: gone from all. */
  closed(socketId: string, incidentId?: string, participantId?: string): void {
    const only = incidentId ? `${incidentId}/${participantId}` : null;
    for (const [who, set] of this.sockets) {
      if ((only && who !== only) || !set.delete(socketId) || set.size > 0) continue;
      this.sockets.delete(who);
      const [incident, participant] = who.split('/');
      const timer = setTimeout(() => {
        this.timers.delete(who);
        this.onChange(incident, participant, false);
      }, this.graceMs);
      timer.unref?.();
      this.timers.set(who, timer);
    }
  }

  stop(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
