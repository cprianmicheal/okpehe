import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from './db.ts';
import { hashToken } from './security.ts';

const clientSockets = new Map<number, Set<WebSocket>>();
const adminSockets = new Set<WebSocket>();

function registerSocket(ws: WebSocket, token: string): boolean {
  const tokenHash = hashToken(token);
  const nowIso = new Date().toISOString();
  const session = db
    .prepare(
      `SELECT subject_type, subject_id
       FROM sessions
       WHERE token_hash = ? AND expires_at > ?`
    )
    .get(tokenHash, nowIso) as { subject_type: string; subject_id: number } | undefined;

  if (!session) {
    return false;
  }

  if (session.subject_type === 'admin') {
    adminSockets.add(ws);
    ws.on('close', () => {
      adminSockets.delete(ws);
    });
    return true;
  }

  if (session.subject_type === 'client') {
    const userId = Number(session.subject_id);
    let set = clientSockets.get(userId);
    if (!set) {
      set = new Set<WebSocket>();
      clientSockets.set(userId, set);
    }
    set.add(ws);
    ws.on('close', () => {
      const current = clientSockets.get(userId);
      if (current) {
        current.delete(ws);
        if (current.size === 0) {
          clientSockets.delete(userId);
        }
      }
    });
    return true;
  }

  return false;
}

export function attachWebSocketServer(server: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    let authenticated = false;

    const authTimeout = setTimeout(() => {
      if (!authenticated && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 8000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string' && msg.token.length > 0) {
          const ok = registerSocket(ws, msg.token);
          if (ok) {
            authenticated = true;
            clearTimeout(authTimeout);
            ws.send(JSON.stringify({ event: 'ws:ready' }));
          } else {
            ws.close(4003, 'Invalid session token');
          }
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
    });
  });
}

export function notifyClientSocket(userId: number, event: string, payload?: unknown): void {
  const set = clientSockets.get(userId);
  if (!set) return;
  const message = JSON.stringify({ event, payload });
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(message);
    }
  }
}

export function notifyAdminSockets(event: string, payload?: unknown): void {
  const message = JSON.stringify({ event, payload });
  for (const ws of adminSockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(message);
    }
  }
}

export function broadcastAllClients(event: string, payload?: unknown): void {
  const message = JSON.stringify({ event, payload });
  for (const set of clientSockets.values()) {
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(message);
      }
    }
  }
}
