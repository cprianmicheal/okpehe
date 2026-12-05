import type { IncomingMessage, ServerResponse } from 'node:http';
import { app, ensureBackendReady, syncBackendToSupabase } from '../server.ts';

function normalizeVercelApiUrl(rawUrl: string | undefined): string {
  const input = rawUrl || '/api';
  const parsed = new URL(input, 'http://localhost');
  const rewrittenPath = parsed.searchParams.get('__path');
  if (rewrittenPath !== null) {
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    const cleanedSub = rewrittenPath.replace(/^\/+/, '');
    return `/api${cleanedSub ? `/${cleanedSub}` : ''}${qs ? `?${qs}` : ''}`;
  }
  if (!parsed.pathname.startsWith('/api')) {
    return `/api${parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`}${parsed.search}`;
  }
  return `${parsed.pathname}${parsed.search}`;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('X-Cash-Api', '1');
  res.setHeader('X-Cash-Runtime', 'vercel');

  try {
    await ensureBackendReady({ refreshIfOlderThanMs: 2500 });

    req.url = normalizeVercelApiUrl(req.url);
    const method = String(req.method || 'GET').toUpperCase();

    // If Vercel runtime pre-parsed req.body, prevent Express body-parser from re-reading an empty stream.
    const preParsedReq = req as IncomingMessage & { body?: unknown; _body?: boolean };
    if (preParsedReq.body !== undefined && preParsedReq._body !== true) {
      if (typeof preParsedReq.body === 'string') {
        const ct = String(req.headers['content-type'] || '').toLowerCase();
        if (ct.includes('application/json')) {
          try {
            preParsedReq.body = JSON.parse(preParsedReq.body);
          } catch {
            // Leave raw body string for route error handling
          }
        }
      }
      preParsedReq._body = true;
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = async () => {
        if (settled) return;
        settled = true;
        try {
          if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && res.statusCode < 400) {
            await syncBackendToSupabase();
          }
          resolve();
        } catch (err) {
          reject(err);
        }
      };

      res.once('finish', () => {
        void finish();
      });
      res.once('close', () => {
        void finish();
      });
      res.once('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      app(req as never, res as never);
    });
  } catch (err) {
    console.error('Vercel API handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Server error processing request. Please try again.' }));
    }
  }
}
