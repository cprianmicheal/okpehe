import { handleStaticApiRequest, StaticAdapterError } from './staticAdapter';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export class NetworkOfflineError extends Error {
  constructor(message = 'Network connection unavailable. Showing your saved account data.') {
    super(message);
    this.name = 'NetworkOfflineError';
  }
}

const OFFLINE_DASHBOARD_CACHE_KEY = 'cash_offline_dashboard_v1';
const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;

export function saveOfflineDashboardCache<T>(dashboard: T): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const safePayload = { ...((dashboard as Record<string, unknown>) || {}) };
    delete safePayload.token;
    window.localStorage.setItem(
      OFFLINE_DASHBOARD_CACHE_KEY,
      JSON.stringify({
        expiresAt: Date.now() + FIFTEEN_DAYS_MS,
        savedAt: new Date().toISOString(),
        data: safePayload,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadOfflineDashboardCache<T>(): { data: T; savedAt: string } | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_DASHBOARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt?: number; savedAt?: string; data?: T };
    if (!parsed || typeof parsed.expiresAt !== 'number' || parsed.expiresAt <= Date.now() || !parsed.data) {
      window.localStorage.removeItem(OFFLINE_DASHBOARD_CACHE_KEY);
      return null;
    }
    return { data: parsed.data, savedAt: parsed.savedAt || new Date().toISOString() };
  } catch {
    return null;
  }
}

export function clearOfflineDashboardCache(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(OFFLINE_DASHBOARD_CACHE_KEY);
  } catch {
    // ignore
  }
}

type BackendMode = 'unknown' | 'express' | 'static';
let backendMode: BackendMode = 'unknown';
let isServerlessBackend = false;

export function isUsingServerlessBackend(): boolean {
  return isServerlessBackend;
}

function getConfiguredApiBase(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
  return raw.trim().replace(/\/+$/, '');
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const externalBase = getConfiguredApiBase();
  if (externalBase) {
    return `${externalBase}${normalizedPath}`;
  }
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  return `${base}${normalizedPath}`;
}

function resolveSubpathFallbackUrl(path: string): string | null {
  if (typeof window === 'undefined' || /^https?:\/\//i.test(path)) return null;
  const pathname = window.location.pathname || '/';
  if (pathname === '/' || pathname === '') return null;
  const dir = pathname.endsWith('/') ? pathname : pathname.slice(0, pathname.lastIndexOf('/') + 1);
  if (!dir || dir === '/') return null;
  const trimmedPath = path.replace(/^\/+/, '');
  return `${dir}${trimmedPath}`;
}

function looksLikeHtml(contentType: string, rawText: string): boolean {
  if (contentType.includes('text/html')) return true;
  const trimmed = rawText.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html');
}

async function runStaticFallback<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null }
): Promise<T> {
  backendMode = 'static';
  try {
    return await handleStaticApiRequest<T>(path, options);
  } catch (err) {
    if (err instanceof StaticAdapterError) {
      throw new ApiError(err.message, err.status);
    }
    throw err;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  } = {}
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false && backendMode !== 'static') {
    throw new NetworkOfflineError();
  }

  if (backendMode === 'static' && path.startsWith('/api')) {
    return runStaticFallback<T>(path, options);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'CASH-Web',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const fetchOpts: RequestInit = {
    method: options.method || 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  };

  let response: Response;
  try {
    response = await fetch(resolveApiUrl(path), fetchOpts);
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new NetworkOfflineError();
    }
    if (backendMode === 'express') {
      throw new NetworkOfflineError();
    }
    if (path.startsWith('/api')) {
      return runStaticFallback<T>(path, options);
    }
    throw new NetworkOfflineError();
  }

  let hasCashHeader = response.headers.get('X-Cash-Api') === '1';

  if (!hasCashHeader && response.status === 404) {
    const fallbackUrl = resolveSubpathFallbackUrl(path);
    if (fallbackUrl && fallbackUrl !== resolveApiUrl(path)) {
      try {
        const retryResp = await fetch(fallbackUrl, fetchOpts);
        if (retryResp.headers.get('X-Cash-Api') === '1') {
          response = retryResp;
          hasCashHeader = true;
        }
      } catch {
        // Ignore retry network errors and fall back to static adapter below
      }
    }
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text().catch(() => '');

  let data: Record<string, unknown> = {};
  let parsedJson = false;
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
      parsedJson = true;
    } catch {
      data = {};
    }
  }

  const isExpressJson =
    hasCashHeader ||
    (response.ok && parsedJson && contentType.includes('application/json') && !looksLikeHtml(contentType, rawText));

  const runtimeHeader = (response.headers.get('X-Cash-Runtime') || '').toLowerCase();
  if (runtimeHeader === 'netlify' || runtimeHeader === 'vercel') {
    isServerlessBackend = true;
  }

  if (isExpressJson) {
    backendMode = 'express';
  } else if (backendMode !== 'express' && path.startsWith('/api')) {
    const isGenuineStaticHost =
      !getConfiguredApiBase() &&
      !hasCashHeader &&
      (response.status === 404 || looksLikeHtml(contentType, rawText));
    if (isGenuineStaticHost) {
      return runStaticFallback<T>(path, options);
    }
  }

  if (!response.ok) {
    const message =
      typeof data.error === 'string' && data.error.length > 0
        ? data.error
        : response.status === 413
          ? 'Uploaded image or payload is too large. Please try a smaller image.'
          : `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export function connectRealtimeSocket(
  token: string,
  onEvent: (eventName: string, payload?: unknown) => void
): () => void {
  if (backendMode === 'static') {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent<{ event?: string; payload?: unknown }>).detail;
      if (detail?.event) {
        onEvent(detail.event, detail.payload);
      }
    };
    window.addEventListener('cash:static-sync', handler);
    return () => {
      window.removeEventListener('cash:static-sync', handler);
    };
  }

  if (isServerlessBackend) {
    return () => {};
  }

  let closedByCaller = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = () => {
    if (closedByCaller || backendMode === 'static' || isServerlessBackend) return;
    const externalBase = getConfiguredApiBase();
    let url: string;
    if (externalBase) {
      url = `${externalBase.replace(/^http/i, 'ws')}/ws`;
    } else {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
      url = `${protocol}//${window.location.host}${base}/ws`;
    }

    ws = new WebSocket(url);

    ws.onopen = () => {
      attempt = 0;
      ws?.send(JSON.stringify({ type: 'auth', token }));
    };

    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data as string) as { event?: string; payload?: unknown };
        if (parsed.event && parsed.event !== 'ws:ready') {
          onEvent(parsed.event, parsed.payload);
        }
      } catch {
        // Ignore invalid frames
      }
    };

    ws.onclose = () => {
      if (closedByCaller || backendMode === 'static') return;
      attempt += 1;
      if (attempt >= 3 && backendMode === 'unknown') return;
      const delay = Math.min(10_000, 1000 * Math.pow(1.5, attempt));
      reconnectTimer = window.setTimeout(connect, delay);
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  connect();

  return () => {
    closedByCaller = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    if (ws) {
      ws.close();
    }
  };
}

