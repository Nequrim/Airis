import type { ClientMsg, ServerMsg } from '../../../agent-host/src/protocol';

declare global { interface Window { AIRIS_TOKEN?: string } }

type Listener = (m: ServerMsg) => void;

/** WebSocket zum agent-host mit automatischem Reconnect. */
class Socket {
  private ws?: WebSocket;
  private listeners = new Set<Listener>();
  private queue: string[] = [];
  connected = false;
  onConnection?: (ok: boolean) => void;
  private conn = new Set<(ok: boolean) => void>();
  private gestartet = false;
  /** Mehrere Bereiche können auf (Wieder-)Verbindung reagieren. */
  onConn(f: (ok: boolean) => void) { this.conn.add(f); if (this.connected) f(true); return () => { this.conn.delete(f); }; }

  /** Einmal starten (weitere Aufrufe tun nichts). */
  start() { if (!this.gestartet) { this.gestartet = true; this.connect(); } }

  connect() {
    const token = window.AIRIS_TOKEN ?? import.meta.env.VITE_AIRIS_TOKEN ?? '';
    const host = import.meta.env.DEV ? `127.0.0.1:${import.meta.env.VITE_AIRIS_PORT ?? 4317}` : location.host;
    this.ws = new WebSocket(`ws://${host}/ws?token=${encodeURIComponent(token)}`);
    this.ws.onopen = () => {
      this.connected = true; this.onConnection?.(true); for (const f of this.conn) f(true);
      for (const q of this.queue.splice(0)) this.ws!.send(q);
    };
    this.ws.onclose = () => {
      this.connected = false; this.onConnection?.(false); for (const f of this.conn) f(false);
      setTimeout(() => this.connect(), 1500);
    };
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data) as ServerMsg; for (const l of this.listeners) l(m); };
  }

  send(m: ClientMsg) {
    const s = JSON.stringify(m);
    if (this.connected) this.ws!.send(s); else this.queue.push(s);
  }

  on(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
}

export const socket = new Socket();
