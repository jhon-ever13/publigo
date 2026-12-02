import { DurableObject } from 'cloudflare:workers';
import { chatMessageSchema, type ChatMessageDTO } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';

interface SessionAttachment {
  userId: string;
  userName: string;
  adId: string;
}

interface SqlMessageRow {
  [key: string]: SqlStorageValue;
  seq: number;
  id: string;
  ad_id: string;
  sender_id: string;
  sender_name: string;
  body: string;
  created_at: string;
}

/**
 * Durable Object `AdChatRoom` (RF-07, ADR-02, RNF-05, RNF-06, CP-05).
 * - Una sala aislada por anuncio (`adId`).
 * - WebSocket Hibernation API activa (`ctx.acceptWebSocket`) para evitar cobros por conexiones inactivas.
 * - Historial persistido en SQLite embebido (`ctx.storage.sql`) con orden estricto por `seq`.
 */
export class AdChatRoom extends DurableObject<Bindings> {
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS chat_messages (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT UNIQUE NOT NULL,
          ad_id TEXT NOT NULL,
          sender_id TEXT NOT NULL,
          sender_name TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    });
  }

  private getHistory(limit = 100): ChatMessageDTO[] {
    const rows = this.ctx.storage.sql
      .exec<SqlMessageRow>(
        `SELECT seq, id, ad_id, sender_id, sender_name, body, created_at
         FROM chat_messages
         ORDER BY seq ASC
         LIMIT ?`,
        limit,
      )
      .toArray();

    return rows.map((r) => ({
      id: r.id,
      adId: r.ad_id,
      senderId: r.sender_id,
      senderName: r.sender_name,
      body: r.body,
      createdAt: r.created_at,
    }));
  }

  private saveMessage(attachment: SessionAttachment, body: string): ChatMessageDTO {
    const id = `msg-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();

    this.ctx.storage.sql.exec(
      `INSERT INTO chat_messages (id, ad_id, sender_id, sender_name, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      attachment.adId,
      attachment.userId,
      attachment.userName,
      body,
      createdAt,
    );

    return {
      id,
      adId: attachment.adId,
      senderId: attachment.userId,
      senderName: attachment.userName,
      body,
      createdAt,
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/history' && request.method === 'GET') {
      return Response.json({ messages: this.getHistory(200) });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Se requiere conexión WebSocket', { status: 426 });
    }

    const userId = request.headers.get('X-User-Id') ?? url.searchParams.get('userId') ?? 'anon';
    const userName = request.headers.get('X-User-Name') ?? url.searchParams.get('userName') ?? 'Usuario';
    const adId = request.headers.get('X-Ad-Id') ?? url.searchParams.get('adId') ?? 'unknown';

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const attachment: SessionAttachment = { userId, userName, adId };
    server.serializeAttachment(attachment);

    // WebSocket Hibernation API: el runtime puede hibernar el DO mientras mantiene el socket abierto
    this.ctx.acceptWebSocket(server);

    const history = this.getHistory(100);
    server.send(
      JSON.stringify({
        type: 'history',
        adId,
        hibernation: true,
        messages: history,
      }),
    );

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      ws.send(JSON.stringify({ type: 'error', error: 'Formato JSON inválido' }));
      return;
    }

    if (typeof payload === 'object' && payload !== null && (payload as { type?: string }).type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      return;
    }

    const parsed = chatMessageSchema.safeParse(payload);
    if (!parsed.success) {
      ws.send(JSON.stringify({ type: 'error', error: 'Mensaje vacío o demasiado largo' }));
      return;
    }

    const attachment = (ws.deserializeAttachment() as SessionAttachment | null) ?? {
      userId: 'anon',
      userName: 'Usuario',
      adId: 'unknown',
    };

    const saved = this.saveMessage(attachment, parsed.data.body);
    const frame = JSON.stringify({ type: 'message', message: saved });

    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(frame);
      } catch {
        // Socket ya cerrado; será limpiado en webSocketClose
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Ignorar si el socket ya está cerrado
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // Ignorar
    }
  }
}
