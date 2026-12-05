import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derivedKey}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

let cachedFallbackSigningKey: Buffer | null = null;

function getSessionSigningKey(): Buffer {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) {
    return crypto.createHash('sha256').update(`cash-session:${explicit}`).digest();
  }
  const serverEnvMaterial = [
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '',
    process.env.DATABASE_URL?.trim() || '',
    process.env.ADMIN_PASSWORD?.trim() || '',
    process.env.VERCEL_PROJECT_ID?.trim() || '',
  ]
    .filter(Boolean)
    .join('|');

  if (serverEnvMaterial.length > 0) {
    return crypto.createHmac('sha256', 'cash-serverless-session-v1').update(serverEnvMaterial).digest();
  }

  if (!cachedFallbackSigningKey) {
    cachedFallbackSigningKey = crypto.randomBytes(32);
  }
  return cachedFallbackSigningKey;
}

export interface SignedSessionPayload {
  t: 'client' | 'admin';
  id: number;
  e: string;
  exp: number;
  jti: string;
}

export function signSessionToken(input: {
  subjectType: 'client' | 'admin';
  subjectId: number;
  subjectEmail: string;
  expiresAtMs: number;
}): string {
  const payload: SignedSessionPayload = {
    t: input.subjectType,
    id: input.subjectId,
    e: input.subjectEmail,
    exp: input.expiresAtMs,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSigningKey()).update(encodedPayload).digest('base64url');
  return `cash1.${encodedPayload}.${sig}`;
}

export function verifySignedSessionToken(
  token: string,
  expectedType: 'client' | 'admin'
): { subjectId: number; subjectEmail: string; expiresAtMs: number } | null {
  if (!token.startsWith('cash1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSigningKey())
      .update(encodedPayload)
      .digest('base64url');
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return null;
    }

    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Partial<SignedSessionPayload>;
    if (
      parsed.t !== expectedType ||
      typeof parsed.id !== 'number' ||
      typeof parsed.e !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }

    return {
      subjectId: parsed.id,
      subjectEmail: parsed.e,
      expiresAtMs: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function generateUniqueRef(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${randomPart}`;
}

export function generateNumericCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += crypto.randomInt(0, 10).toString();
  }
  return code;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(windowMs: number, maxRequests: number, keyPrefix: string) {
  const buckets = new Map<string, RateBucket>();

  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(30_000, windowMs)).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
    }

    existing.count += 1;
    return next();
  };
}
