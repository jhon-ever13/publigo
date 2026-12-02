import { DurableObject } from 'cloudflare:workers';
import type { MatchAlertDTO } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';

interface SqlAlertRow {
  [key: string]: SqlStorageValue;
  id: string;
  payload: string;
  read: number;
  created_at: string;
}

/**
 * Durable Object `UserAlertHub` (RF-08, RNF-06).
 * Entrega alertas instantáneas de coincidencias semánticas por usuario usando WebSocket Hibernation
 * y persiste notificaciones recientes en SQLite embebido para usuarios desconectados.
 */
export class UserAlertHub extends DurableObject<Bindings> {
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS user_alerts (
          id TEXT PRIMARY KEY,
          payload TEXT NOT NULL,
          read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
      `);
    });
  }

  private listAlerts(limit = 30): MatchAlertDTO[] {
    const rows = this.ctx.storage.sql
      .exec<SqlAlertRow>(
        `SELECT id, payload, read, created_at
         FROM user_alerts
         ORDER BY created_at DESC
         LIMIT ?`,
        limit,
      )
      .toArray();

    return rows
      .map((r) => {
        try {
          return JSON.parse(r.payload) as MatchAlertDTO;
        } catch {
          return null;
        }
      })
      .filter((x): x is MatchAlertDTO => x !== null);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Endpoint interno invocado por `adModerationConsumer` al detectar un match
    if (url.pathname === '/notify' && request.method === 'POST') {
      const alert = (await request.json()) as MatchAlertDTO;
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO user_alerts (id, payload, read, created_at)
         VALUES (?, ?, 0, ?)`,
        alert.id,
        JSON.stringify(alert),
        alert.createdAt,
      );

      const frame = JSON.stringify({ type: 'alert', alert });
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send(frame);
        } catch {
          // Ignorar sockets cerrados
        }
      }

      return Response.json({ delivered: this.ctx.getWebSockets().length, saved: true });
    }

    if (url.pathname === '/list' && request.method === 'GET') {
      return Response.json({ alerts: this.listAlerts(30) });
    }

    if (url.pathname === '/mark-read' && request.method === 'POST') {
      this.ctx.storage.sql.exec('UPDATE user_alerts SET read = 1 WHERE read = 0');
      return Response.json({ ok: true });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Se requiere conexión WebSocket', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: 'alerts_init', alerts: this.listAlerts(20) }));

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
    if (raw.includes('ping')) {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Ignorar
    }
  }
}
