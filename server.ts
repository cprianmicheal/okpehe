import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  DATA_DIR,
  db,
  calculateUserBalances,
  createNotification,
  getAdminChatThreads,
  getAdminChartSeries,
  getAdminNotesForUser,
  getAdminOverviewStats,
  getAdminStatusBreakdown,
  getAllClientsWithBalances,
  getClientById,
  getClientChatMessages,
  getClientChatThreadState,
  getDemoActivities,
  getPlatformFeeSettings,
  getRecentAdminLogs,
  mapContactInquiryRow,
  mapFeePaymentRow,
  mapLoadingRow,
  mapNotificationRow,
  mapTransactionRow,
  mapUserRow,
  mapWithdrawalRow,
  recordAdminAction,
  upgradeLegacyDemoActivities,
} from './server/db.ts';
import {
  constantTimeEqual,
  createRateLimiter,
  generateNumericCode,
  generateUniqueRef,
  hashPassword,
  hashToken,
  signSessionToken,
  verifyPassword,
  verifySignedSessionToken,
} from './server/security.ts';
import { attachWebSocketServer, broadcastAllClients, notifyAdminSockets, notifyClientSocket } from './server/realtime.ts';
import {
  SUPABASE_SCHEMA_SQL,
  checkSupabaseHealth,
  ensureSupabaseHydrated,
  forcePushLocalToSupabase,
  getSupabaseSyncDiagnostics,
  lookupSessionInSupabase,
  syncDatabaseToSupabase,
} from './server/supabase.ts';
import { evaluatePasswordStrength } from './src/shared/passwordPolicy.ts';
import type { ChatMessageRecord, ClientUser, PayoutAccountType, RequestStatus } from './src/shared/types.ts';

import crypto from 'node:crypto';
dotenv.config();

export async function ensureBackendReady(options?: { refreshIfOlderThanMs?: number }): Promise<void> {
  await ensureSupabaseHydrated(db, options);
  upgradeLegacyDemoActivities();
}

export async function syncBackendToSupabase(): Promise<void> {
  await syncDatabaseToSupabase(db);
}

function resolveListenPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if ((arg === '--port' || arg === '-p') && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) return parsed;
    }
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort < 65536) return envPort;
  return 3000;
}

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = resolveListenPort();
const AVATARS_DIR = path.resolve(DATA_DIR, 'avatars');
fs.mkdirSync(AVATARS_DIR, { recursive: true });
const app = express();
export { app };

app.disable('x-powered-by');
app.set('trust proxy', 1);

const BLOCKED_PROBE_PATTERNS = [
  /^\/\.env/i,
  /^\/\.git/i,
  /^\/\.svn/i,
  /^\/\.hg/i,
  /^\/\.aws/i,
  /^\/\.ssh/i,
  /^\/wp-admin/i,
  /^\/wp-login/i,
  /^\/wp-content/i,
  /^\/wordpress/i,
  /^\/xmlrpc\.php/i,
  /^\/phpmyadmin/i,
  /^\/pma/i,
  /^\/adminer/i,
  /^\/phpinfo/i,
  /^\/server-status/i,
  /^\/actuator/i,
  /^\/swagger/i,
  /^\/api-docs/i,
  /^\/graphql/i,
  /^\/cgi-bin/i,
  /^\/boaform/i,
  /^\/config\.(json|ya?ml|php|js)$/i,
  /^\/package(-lock)?\.json$/i,
  /^\/composer\.(json|lock)$/i,
];

app.use((req, res, next) => {
  const rawPath = (req.path || req.url || '/').split('?')[0];
  if (rawPath.includes('..') || BLOCKED_PROBE_PATTERNS.some((re) => re.test(rawPath))) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(403).type('text/plain').send('Access denied.');
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(self)');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
  const configuredAppUrl = process.env.APP_URL?.trim();
  const origin = req.headers.origin;
  if (origin && configuredAppUrl) {
    try {
      const allowedOrigin = new URL(configuredAppUrl).origin;
      if (origin === allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
        if (req.method === 'OPTIONS') {
          return res.status(204).end();
        }
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  // Collapse duplicate leading slashes and normalize Netlify/reverse-proxy prefixes
  let normalizedUrl = req.url.replace(/^\/{2,}/, '/');
  if (normalizedUrl.startsWith('/.netlify/functions/api')) {
    normalizedUrl = normalizedUrl.replace(/^\/\.netlify\/functions\/api/, '/api');
  } else {
    const apiIndex = normalizedUrl.indexOf('/api/');
    if (apiIndex > 0) {
      normalizedUrl = normalizedUrl.slice(apiIndex);
    } else if (
      (process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME) &&
      !normalizedUrl.startsWith('/api')
    ) {
      normalizedUrl = `/api${normalizedUrl.startsWith('/') ? normalizedUrl : `/${normalizedUrl}`}`;
    }
  }
  req.url = normalizedUrl;
  if (req.url.startsWith('/api/') || req.url === '/api') {
    res.setHeader('X-Cash-Api', '1');
  }
  next();
});
app.use(express.json({ limit: '4mb' }));

const isServerlessRuntime = Boolean(
  process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME
);
app.use('/api', (req, res, next) => {
  const readyPromise = isServerlessRuntime
    ? ensureBackendReady({ refreshIfOlderThanMs: 2500 })
    : ensureBackendReady();

  readyPromise
    .then(() => {
      if (!isServerlessRuntime && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method.toUpperCase())) {
        res.on('finish', () => {
          if (res.statusCode < 400) {
            void syncBackendToSupabase();
          }
        });
      }
      next();
    })
    .catch((err) => {
      console.error('Backend readiness error:', err);
      next();
    });
});

interface AuthedClientRequest extends Request {
  clientUser?: ClientUser;
  sessionTokenHash?: string;
  sessionToken?: string;
}

interface AuthedAdminRequest extends Request {
  adminUser?: { id: number | null; email: string; role: string };
  sessionTokenHash?: string;
}

const CLIENT_SESSION_HOURS = 15 * 24;
const CLIENT_SESSION_COOKIE_NAME = 'cash_client_session';

const authLimiter = createRateLimiter(5 * 60 * 1000, 25, 'auth');
const mutationLimiter = createRateLimiter(60 * 1000, 45, 'mutation');

const adminLockouts = new Map<string, { fails: number; lockedUntil: number }>();

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL || process.env.NETLIFY);
}

function setClientSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = CLIENT_SESSION_HOURS * 3600;
  const parts = [
    `${CLIENT_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearClientSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${CLIENT_SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

const revokedTokenHashes = new Set<string>();

function createSession(subjectType: 'client' | 'admin', subjectId: number, subjectEmail: string, ttlHours: number): string {
  const now = new Date();
  const expiresAtMs = now.getTime() + ttlHours * 60 * 60 * 1000;
  const rawToken = signSessionToken({
    subjectType,
    subjectId,
    subjectEmail,
    expiresAtMs,
  });
  const tokenHash = hashToken(rawToken);
  db.prepare(
    `INSERT INTO sessions (token_hash, subject_type, subject_id, subject_email, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, subjectType, subjectId, subjectEmail, new Date(expiresAtMs).toISOString(), now.toISOString());
  return rawToken;
}

async function requireClient(req: AuthedClientRequest, res: Response, next: NextFunction) {
  const bearerToken = extractBearerToken(req);
  const cookieToken = !bearerToken ? parseCookies(req)[CLIENT_SESSION_COOKIE_NAME] || null : null;
  const token = bearerToken || cookieToken;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (!bearerToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (req.headers['x-requested-with'] !== 'CASH-Web') {
      return res.status(403).json({ error: 'Invalid request origin or missing security header.' });
    }
  }
  const tokenHash = hashToken(token);
  if (revokedTokenHashes.has(tokenHash)) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }

  const nowIso = new Date().toISOString();
  let session = db
    .prepare(
      `SELECT subject_id FROM sessions
       WHERE token_hash = ? AND subject_type = 'client' AND expires_at > ?`
    )
    .get(tokenHash, nowIso) as { subject_id: number } | undefined;

  if (!session) {
    const remoteSession = await lookupSessionInSupabase(db, tokenHash, 'client');
    if (remoteSession) {
      session = { subject_id: remoteSession.subject_id };
    }
  }

  let subjectId: number | null = session ? Number(session.subject_id) : null;
  if (subjectId === null) {
    const signed = verifySignedSessionToken(token, 'client');
    if (signed) {
      subjectId = signed.subjectId;
    }
  }

  if (subjectId === null) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }

  let user = getClientById(subjectId);
  if (!user) {
    await ensureBackendReady({ refreshIfOlderThanMs: 1 });
    user = getClientById(subjectId);
  }
  if (!user) {
    return res.status(401).json({ error: 'Account not found.' });
  }

  req.clientUser = user;
  req.sessionTokenHash = tokenHash;
  req.sessionToken = token;
  return next();
}

function requireActiveClient(req: AuthedClientRequest, res: Response, next: NextFunction) {
  if (!req.clientUser) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.clientUser.accountStatus === 'suspended') {
    return res.status(403).json({ error: 'Your account is currently suspended. Contact an administrator.' });
  }
  return next();
}

async function requireAdmin(req: AuthedAdminRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Admin authentication required.' });
  }
  const tokenHash = hashToken(token);
  if (revokedTokenHashes.has(tokenHash)) {
    return res.status(401).json({ error: 'Admin session expired or invalid.' });
  }

  const nowIso = new Date().toISOString();
  let session = db
    .prepare(
      `SELECT subject_id, subject_email FROM sessions
       WHERE token_hash = ? AND subject_type = 'admin' AND expires_at > ?`
    )
    .get(tokenHash, nowIso) as { subject_id: number; subject_email: string } | undefined;

  if (!session) {
    const remoteSession = await lookupSessionInSupabase(db, tokenHash, 'admin');
    if (remoteSession) {
      session = remoteSession;
    }
  }

  if (!session) {
    const signed = verifySignedSessionToken(token, 'admin');
    if (signed) {
      session = { subject_id: signed.subjectId, subject_email: signed.subjectEmail };
    }
  }

  if (!session) {
    return res.status(401).json({ error: 'Admin session expired or invalid.' });
  }

  req.adminUser = {
    id: session.subject_id > 0 ? Number(session.subject_id) : null,
    email: session.subject_email,
    role: 'super_admin',
  };
  req.sessionTokenHash = tokenHash;
  return next();
}

function getClientDashboardPayload(userId: number) {
  const user = getClientById(userId);
  const balances = calculateUserBalances(userId);

  const transactions = (
    db
      .prepare(
        `SELECT t.*, u.full_name AS client_name, u.client_code, u.email AS client_email
         FROM transactions t
         JOIN users u ON t.user_id = u.id
         WHERE t.user_id = ?
         ORDER BY t.created_at DESC LIMIT 100`
      )
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapTransactionRow);

  const loadingRequests = (
    db
      .prepare(`SELECT * FROM loading_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapLoadingRow);

  const withdrawalRequests = (
    db
      .prepare(`SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapWithdrawalRow);

  const notifications = (
    db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapNotificationRow);

  const feeSettings = getPlatformFeeSettings();

  const feePayments = (
    db
      .prepare(`SELECT * FROM withdrawal_fee_payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapFeePaymentRow);

  const chatMessages = getClientChatMessages(userId);
  const chatState = getClientChatThreadState(userId);

  return {
    user,
    balances,
    transactions,
    loadingRequests,
    withdrawalRequests,
    notifications,
    feeSettings,
    feePayments,
    chatMessages,
    chatState,
  };
}

function formatWholeOrCentsFee(cents: number): string {
  const safe = Math.max(0, Math.round(cents));
  if (safe % 100 === 0) {
    return `$${(safe / 100).toLocaleString('en-US')}`;
  }
  return `$${(safe / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ---------- CLIENT AUTHENTICATION ----------

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(100),
  country: z.string().trim().min(2, 'Please select a country.').max(100),
  countryCode: z.string().trim().min(1).max(12),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9\-\s()]{6,18}$/, 'Please enter a valid phone number.'),
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z.string().min(1, 'Your password is weak. It must be at least 8 characters long.').max(128),
});

const verifyRegistrationSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Please enter the 6-digit verification code sent to your email.'),
});

function completeVerifiedRegistration(params: {
  fullName: string;
  country: string;
  countryCode: string;
  fullPhone: string;
  normalizedEmail: string;
  passwordHash: string;
  verificationId?: number;
}) {
  const now = new Date().toISOString();
  const clientCode = `CL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  db.exec('BEGIN IMMEDIATE');
  if (params.verificationId) {
    db.prepare(`UPDATE registration_verifications SET used = 1 WHERE id = ?`).run(params.verificationId);
  }
  const inserted = db
    .prepare(
      `INSERT INTO users (client_code, full_name, email, phone, country, country_code, password_hash, account_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
       RETURNING id, client_code, full_name, email, phone, country, country_code, cash_tag, avatar_url, account_status, notify_email, notify_in_app, notify_security, dollar_account, bitcoin_account, transfer_account, preferred_payout_account, payout_choice_requested, payout_choice_prompt, payout_choice_updated_at, created_at`
    )
    .get(
      clientCode,
      params.fullName,
      params.normalizedEmail,
      params.fullPhone,
      params.country,
      params.countryCode,
      params.passwordHash,
      now
    ) as Record<string, unknown>;

  const user = mapUserRow(inserted);
  createNotification(
    user.id,
    'Welcome to CASH',
    `Your Cash loading account (${user.clientCode}) is active and verified for ${user.email}. Funds loaded by an administrator and Leo AI chat records are saved under your email.`,
    'account'
  );
  db.exec('COMMIT');
  return user;
}

app.post('/api/auth/register/request-code', authLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
  }

  const { fullName, country, countryCode, phone, email, password } = parsed.data;
  const pwEval = evaluatePasswordStrength(password, { email, fullName, phone });
  if (!pwEval.isValid) {
    return res.status(400).json({ error: pwEval.errorMessage || 'Your password is weak.' });
  }

  const normalizedEmail = email.toLowerCase();
  const normalizedDigits = phone.replace(/\D/g, '');
  if (normalizedDigits.length < 6 || normalizedDigits.length > 15) {
    return res.status(400).json({ error: 'Phone number must contain between 6 and 15 digits.' });
  }
  const fullPhone = `${countryCode} ${phone.replace(/\s+/g, ' ').trim()}`;

  const existingEmail = db
    .prepare(`SELECT id FROM users WHERE LOWER(email) = ?`)
    .get(normalizedEmail);
  if (existingEmail) {
    return res.status(409).json({ error: 'An account with this email address already exists.' });
  }

  const existingPhone = db.prepare(`SELECT id FROM users WHERE phone = ?`).get(fullPhone);
  if (existingPhone) {
    return res.status(409).json({ error: 'An account with this phone number already exists.' });
  }

  const passwordHash = hashPassword(password);
  const code = generateNumericCode(6);
  const codeHash = hashToken(code);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

  try {
    db.exec('BEGIN IMMEDIATE');
    db.prepare(`UPDATE registration_verifications SET used = 1 WHERE LOWER(email) = ? AND used = 0`).run(normalizedEmail);
    db.prepare(
      `INSERT INTO registration_verifications (email, full_name, country, country_code, phone, password_hash, code_hash, expires_at, used, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(normalizedEmail, fullName, country, countryCode, fullPhone, passwordHash, codeHash, expiresAt, now.toISOString());
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Registration verification create error:', err);
    return res.status(500).json({ error: 'Unable to send verification code right now.' });
  }

  const emailDelivered = await trySendRegistrationVerificationEmail(normalizedEmail, fullName, code);

  return res.json({
    ok: true,
    email: normalizedEmail,
    expiresAt,
    expiresInSeconds: 60,
    emailDelivered,
    // Only expose instant preview code when external email delivery is not configured
    previewCode: emailDelivered ? null : code,
  });
});

app.post('/api/auth/register/verify', authLimiter, (req, res) => {
  const parsed = verifyRegistrationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter the 6-digit verification code.' });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const row = db
    .prepare(
      `SELECT * FROM registration_verifications
       WHERE LOWER(email) = ? AND used = 0
       ORDER BY id DESC LIMIT 1`
    )
    .get(normalizedEmail) as Record<string, unknown> | undefined;

  if (!row) {
    return res.status(400).json({ error: 'No active verification code found. Please request a new code.' });
  }

  if (Date.now() > new Date(String(row.expires_at)).getTime()) {
    db.prepare(`UPDATE registration_verifications SET used = 1 WHERE id = ?`).run(Number(row.id));
    return res.status(400).json({ error: 'Verification code expired (1-minute limit). Click Resend Code to get a new one.' });
  }

  if (hashToken(parsed.data.code.trim()) !== String(row.code_hash)) {
    return res.status(400).json({ error: 'Incorrect verification code. Please check your email and paste the exact 6-digit code.' });
  }

  const existingEmail = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(normalizedEmail);
  if (existingEmail) {
    return res.status(409).json({ error: 'An account with this email address already exists.' });
  }

  const fullPhone = String(row.phone);
  const existingPhone = db.prepare(`SELECT id FROM users WHERE phone = ?`).get(fullPhone);
  if (existingPhone) {
    return res.status(409).json({ error: 'An account with this phone number already exists.' });
  }

  try {
    const user = completeVerifiedRegistration({
      fullName: String(row.full_name),
      country: String(row.country),
      countryCode: String(row.country_code),
      fullPhone,
      normalizedEmail,
      passwordHash: String(row.password_hash),
      verificationId: Number(row.id),
    });

    const token = createSession('client', user.id, user.email, CLIENT_SESSION_HOURS);
    setClientSessionCookie(req, res, token);
    notifyAdminSockets('admin:sync', { type: 'client:registered', userId: user.id });

    return res.status(201).json({
      token,
      ...getClientDashboardPayload(user.id),
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Verified registration error:', err);
    return res.status(500).json({ error: 'Unable to complete verified registration right now.' });
  }
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^\d{6}$/.test(code) || !email) {
    return res.status(400).json({ error: 'Email verification code is required before creating an account.' });
  }
  const row = db
    .prepare(
      `SELECT * FROM registration_verifications
       WHERE LOWER(email) = ? AND used = 0
       ORDER BY id DESC LIMIT 1`
    )
    .get(email) as Record<string, unknown> | undefined;

  if (!row || Date.now() > new Date(String(row.expires_at)).getTime() || hashToken(code) !== String(row.code_hash)) {
    return res.status(400).json({ error: 'Invalid or expired 1-minute verification code.' });
  }

  const existingEmail = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(email);
  if (existingEmail) {
    return res.status(409).json({ error: 'An account with this email address already exists.' });
  }

  try {
    const user = completeVerifiedRegistration({
      fullName: String(row.full_name),
      country: String(row.country),
      countryCode: String(row.country_code),
      fullPhone: String(row.phone),
      normalizedEmail: email,
      passwordHash: String(row.password_hash),
      verificationId: Number(row.id),
    });

    const token = createSession('client', user.id, user.email, CLIENT_SESSION_HOURS);
    setClientSessionCookie(req, res, token);
    notifyAdminSockets('admin:sync', { type: 'client:registered', userId: user.id });

    return res.status(201).json({
      token,
      ...getClientDashboardPayload(user.id),
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Registration error:', err);
    return res.status(500).json({ error: 'Unable to complete registration right now.' });
  }
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Please enter your password.'),
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid sign-in details.' });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const row = db
    .prepare(`SELECT * FROM users WHERE LOWER(email) = ?`)
    .get(normalizedEmail) as Record<string, unknown> | undefined;

  if (!row) {
    return res.status(401).json({ error: 'Account not found. Please check your email address or create a new account.' });
  }

  const valid = verifyPassword(parsed.data.password, String(row.password_hash));
  if (!valid) {
    return res.status(401).json({ error: 'Incorrect password. Please verify your password or use password recovery.' });
  }

  if (String(row.account_status) === 'suspended') {
    return res.status(403).json({ error: 'This account has been suspended. Please contact an administrator for assistance.' });
  }

  const user = mapUserRow(row);
  const token = createSession('client', user.id, user.email, CLIENT_SESSION_HOURS);
  setClientSessionCookie(req, res, token);
  return res.json({
    token,
    ...getClientDashboardPayload(user.id),
  });
});

app.get('/api/auth/session', requireClient, (req: AuthedClientRequest, res) => {
  const user = req.clientUser!;
  if (user.accountStatus === 'suspended') {
    clearClientSessionCookie(req, res);
    return res.status(403).json({ error: 'Your account is currently suspended. Contact an administrator.' });
  }
  return res.json({
    token: req.sessionToken!,
    ...getClientDashboardPayload(user.id),
  });
});

app.post('/api/auth/logout', (req: AuthedClientRequest, res) => {
  const token = extractBearerToken(req) || parseCookies(req)[CLIENT_SESSION_COOKIE_NAME] || null;
  if (token) {
    const tokenHash = hashToken(token);
    revokedTokenHashes.add(tokenHash);
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
  }
  clearClientSessionCookie(req, res);
  return res.json({ ok: true });
});

const pendingAdminRecoveryCodes = new Map<string, { code: string; expiresAt: number }>();

const recoveryRequestSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  mode: z.enum(['auto', 'admin']).optional().default('auto'),
});

app.post('/api/auth/recovery/request', authLimiter, async (req, res) => {
  const parsed = recoveryRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid email is required.' });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const mode = parsed.data.mode;
  const userRow = db
    .prepare(`SELECT id, full_name, email FROM users WHERE LOWER(email) = ?`)
    .get(normalizedEmail) as { id: number; full_name: string; email: string } | undefined;

  if (!userRow) {
    if (mode === 'auto') {
      return res.status(404).json({ error: 'No registered account found with that email address.' });
    }
    return res.json({
      message:
        'If an account is registered with that email address, your recovery request has been sent to the administrator.',
      code: null,
      awaitingAdmin: true,
    });
  }

  const now = new Date();
  const nowIso = now.toISOString();

  if (mode === 'auto') {
    const code = generateNumericCode(6);
    const codeHash = hashToken(code);
    const expires = new Date(now.getTime() + 30 * 60 * 1000);

    db.exec('BEGIN IMMEDIATE');
    db.prepare(`UPDATE password_reset_tokens SET used = 1 WHERE user_id = ? AND used = 0`).run(userRow.id);
    db.prepare(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, used, created_at)
       VALUES (?, ?, ?, 0, ?)`
    ).run(userRow.id, codeHash, expires.toISOString(), nowIso);

    const existingReq = db
      .prepare(
        `SELECT id FROM password_recovery_requests
         WHERE user_id = ? AND status IN ('pending', 'code_sent')
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(userRow.id) as { id: number } | undefined;

    if (existingReq) {
      db.prepare(
        `UPDATE password_recovery_requests SET status = 'code_sent', dispatched_by = 'Automated Recovery', updated_at = ? WHERE id = ?`
      ).run(nowIso, existingReq.id);
    } else {
      db.prepare(
        `INSERT INTO password_recovery_requests (user_id, email, status, dispatched_by, created_at, updated_at)
         VALUES (?, ?, 'code_sent', 'Automated Recovery', ?, ?)`
      ).run(userRow.id, userRow.email, nowIso, nowIso);
    }
    db.exec('COMMIT');

    pendingAdminRecoveryCodes.set(normalizedEmail, { code, expiresAt: expires.getTime() });
    notifyAdminSockets('admin:sync', { type: 'recovery:code_sent', userId: userRow.id });
    const emailDelivered = await trySendRecoveryEmail(userRow.email, userRow.full_name, code);

    return res.json({
      message: 'Your 6-digit recovery verification code is ready below. Copy and paste it to reset your password.',
      code,
      email: userRow.email,
      expiresAt: expires.toISOString(),
      emailDelivered,
      awaitingAdmin: false,
    });
  }

  // Admin dispatch mode
  const existingPending = db
    .prepare(
      `SELECT id FROM password_recovery_requests
       WHERE user_id = ? AND status IN ('pending', 'code_sent')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(userRow.id) as { id: number } | undefined;

  if (existingPending) {
    db.prepare(
      `UPDATE password_recovery_requests SET status = 'pending', updated_at = ? WHERE id = ?`
    ).run(nowIso, existingPending.id);
  } else {
    db.prepare(
      `INSERT INTO password_recovery_requests (user_id, email, status, created_at, updated_at)
       VALUES (?, ?, 'pending', ?, ?)`
    ).run(userRow.id, userRow.email, nowIso, nowIso);
  }

  notifyAdminSockets('admin:sync', { type: 'recovery:requested', userId: userRow.id });

  return res.json({
    message:
      'Recovery request sent to the administrator. Once the administrator sends the code, it will appear below automatically for you to copy and paste.',
    code: null,
    awaitingAdmin: true,
  });
});

app.post('/api/auth/recovery/check', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email) {
    return res.json({ code: null });
  }
  const entry = pendingAdminRecoveryCodes.get(email);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) pendingAdminRecoveryCodes.delete(email);
    return res.json({ code: null });
  }
  return res.json({
    code: entry.code,
    expiresAt: new Date(entry.expiresAt).toISOString(),
  });
});

const recoveryResetSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits.'),
  newPassword: z.string().min(1, 'Your password is weak. It must be at least 8 characters long.').max(128),
});

app.post('/api/auth/recovery/reset', authLimiter, (req, res) => {
  const parsed = recoveryResetSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset details.' });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const pwEval = evaluatePasswordStrength(parsed.data.newPassword, { email: normalizedEmail });
  if (!pwEval.isValid) {
    return res.status(400).json({ error: pwEval.errorMessage || 'Your password is weak.' });
  }

  const codeHash = hashToken(parsed.data.code);
  const nowIso = new Date().toISOString();

  const userRow = db
    .prepare(`SELECT id FROM users WHERE LOWER(email) = ?`)
    .get(normalizedEmail) as { id: number } | undefined;

  if (!userRow) {
    return res.status(400).json({ error: 'Invalid or expired verification code.' });
  }

  const tokenRow = db
    .prepare(
      `SELECT id FROM password_reset_tokens
       WHERE user_id = ? AND token_hash = ? AND used = 0 AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(userRow.id, codeHash, nowIso) as { id: number } | undefined;

  if (!tokenRow) {
    return res.status(400).json({ error: 'Invalid or expired verification code.' });
  }

  const newHash = hashPassword(parsed.data.newPassword);
  db.exec('BEGIN IMMEDIATE');
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, userRow.id);
  db.prepare(`UPDATE password_reset_tokens SET used = 1 WHERE id = ?`).run(tokenRow.id);
  db.prepare(
    `UPDATE password_recovery_requests SET status = 'completed', updated_at = ?
     WHERE user_id = ? AND status != 'completed'`
  ).run(nowIso, userRow.id);
  db.prepare(`DELETE FROM sessions WHERE subject_type = 'client' AND subject_id = ?`).run(userRow.id);
  createNotification(
    userRow.id,
    'Password Reset Completed',
    'Your account password was securely updated via password recovery.',
    'security'
  );
  db.exec('COMMIT');

  pendingAdminRecoveryCodes.delete(normalizedEmail);
  notifyAdminSockets('admin:sync', { type: 'recovery:completed', userId: userRow.id });
  return res.json({ message: 'Your password has been updated. You can now sign in with your new password.' });
});

// ---------- CLIENT DASHBOARD & ACTIONS ----------

app.get('/api/client/dashboard', requireClient, (req: AuthedClientRequest, res) => {
  const userId = req.clientUser!.id;
  return res.json(getClientDashboardPayload(userId));
});

const clientFundRequestSchema = z.object({
  amount: z.number().finite().min(100, 'Minimum fund request amount is $100.').max(500000, 'Maximum fund request amount is $500,000.'),
  targetAccount: z.enum(['dollar', 'bitcoin', 'transfer']).optional().default('dollar'),
  description: z.string().trim().max(240).optional().default(''),
});

app.post('/api/client/loading-requests', requireClient, requireActiveClient, mutationLimiter, (req: AuthedClientRequest, res) => {
  const parsed = clientFundRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid fund request.' });
  }

  const user = req.clientUser!;
  const amountCents = Math.round(parsed.data.amount * 100);
  const targetAccount: PayoutAccountType = parsed.data.targetAccount;
  const labelMap: Record<PayoutAccountType, string> = {
    dollar: 'Dollar Account',
    bitcoin: 'Bitcoin Account',
    transfer: 'Cash App',
  };
  const accountLabel = labelMap[targetAccount];
  const savedDest =
    targetAccount === 'dollar'
      ? user.dollarAccount
      : targetAccount === 'bitcoin'
        ? user.bitcoinAccount
        : user.transferAccount || user.cashTag;

  const reference = generateUniqueRef('LD');
  const now = new Date().toISOString();
  const formattedWhole = formatWholeOrCentsFee(amountCents);
  const desc = parsed.data.description.trim() || `Client Fund Request (${formattedWhole}) · ${accountLabel}`;

  try {
    db.exec('BEGIN IMMEDIATE');
    const lrRow = db
      .prepare(
        `INSERT INTO loading_requests (
          user_id, amount, cash_tag, payment_reference, target_account, reference, status, description, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
        RETURNING *`
      )
      .get(
        user.id,
        amountCents,
        user.cashTag || accountLabel,
        savedDest || accountLabel,
        targetAccount,
        reference,
        desc,
        now,
        now
      ) as Record<string, unknown>;

    db.prepare(
      `INSERT INTO transactions (
        user_id, transaction_type, channel, target_account, amount, status, reference, description, created_at, updated_at
      ) VALUES (?, 'funds_loaded', 'Cash loading', ?, ?, 'pending', ?, ?, ?, ?)`
    ).run(user.id, targetAccount, amountCents, reference, desc, now, now);

    createNotification(
      user.id,
      `Fund Request Submitted — ${formattedWhole}`,
      `Your request for ${formattedWhole} (${reference}) to ${accountLabel} has been submitted for administrator review.`,
      'loading'
    );

    db.prepare(
      `INSERT INTO admin_contact_inquiries (user_id, subject, message, created_at)
       VALUES (?, ?, ?, ?)`
    ).run(
      user.id,
      `Fund Request (${reference}) · ${formattedWhole}`,
      `${user.fullName} (${user.clientCode}) requested ${formattedWhole} for withdrawal into ${accountLabel}${savedDest ? ` (${savedDest})` : ''}.`,
      now
    );

    db.exec('COMMIT');

    notifyClientSocket(user.id, 'client:sync', { type: 'loading:created', reference });
    notifyAdminSockets('admin:sync', { type: 'loading:created', userId: user.id, reference });

    return res.status(201).json({
      loadingRequest: mapLoadingRow(lrRow),
      dashboard: getClientDashboardPayload(user.id),
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Client fund request error:', err);
    return res.status(500).json({ error: 'Failed to submit fund request.' });
  }
});

const withdrawalRequestSchema = z.object({
  amount: z.number().finite().min(1, 'Minimum withdrawal amount is $1.00.').max(100000),
  payoutMethod: z.enum([
    'Cash App',
    'Bank Transfer',
    'Wire Transfer',
    'Bitcoin',
  ]),
  payoutDetails: z.string().trim().min(3, 'Please provide your payout destination details.').max(180),
});

app.post('/api/client/withdrawals', requireClient, requireActiveClient, mutationLimiter, (req: AuthedClientRequest, res) => {
  const parsed = withdrawalRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid withdrawal request.' });
  }

  const user = req.clientUser!;
  const amountCents = Math.round(parsed.data.amount * 100);
  if (amountCents < 100) {
    return res.status(400).json({ error: 'Minimum withdrawal amount is $1.00.' });
  }

  const cutoffIso = new Date(Date.now() - 20_000).toISOString();
  const duplicateRecent = db
    .prepare(
      `SELECT id FROM withdrawal_requests
       WHERE user_id = ? AND amount = ? AND payout_method = ? AND created_at > ?`
    )
    .get(user.id, amountCents, parsed.data.payoutMethod, cutoffIso);

  if (duplicateRecent) {
    return res.status(409).json({
      error: 'A matching withdrawal request was just submitted. Please wait before submitting again.',
    });
  }

  const reference = generateUniqueRef('WD');
  const now = new Date().toISOString();
  const formattedDollars = (amountCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });

  try {
    db.exec('BEGIN IMMEDIATE');
    const balances = calculateUserBalances(user.id);
    if (amountCents > balances.availableBalance) {
      db.exec('ROLLBACK');
      return res.status(400).json({
        error: `Insufficient available balance. Available: ${(balances.availableBalance / 100).toLocaleString('en-US', {
          style: 'currency',
          currency: 'USD',
        })}.`,
      });
    }

    const wrRow = db
      .prepare(
        `INSERT INTO withdrawal_requests (user_id, amount, payout_method, payout_details, reference, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
         RETURNING *`
      )
      .get(
        user.id,
        amountCents,
        parsed.data.payoutMethod,
        parsed.data.payoutDetails,
        reference,
        now,
        now
      ) as Record<string, unknown>;

    const targetAccount: PayoutAccountType | null =
      parsed.data.payoutMethod === 'Cash App'
        ? 'dollar'
        : parsed.data.payoutMethod === 'Bitcoin'
          ? 'bitcoin'
          : parsed.data.payoutMethod === 'Bank Transfer' || parsed.data.payoutMethod === 'Wire Transfer'
            ? 'transfer'
            : null;

    db.prepare(
      `INSERT INTO transactions (user_id, transaction_type, channel, target_account, amount, status, reference, description, created_at, updated_at)
       VALUES (?, 'withdrawal', 'Cash loading', ?, ?, 'pending', ?, ?, ?, ?)`
    ).run(
      user.id,
      targetAccount,
      amountCents,
      reference,
      `Withdrawal via ${parsed.data.payoutMethod}`,
      now,
      now
    );

    const feeSettings = getPlatformFeeSettings();
    const feeLabel = formatWholeOrCentsFee(feeSettings.withdrawalFeeCents);

    createNotification(
      user.id,
      'Withdrawal Request Submitted',
      `A withdrawal fee of $250 is required to facilitate the approval and release of your pending payment. Reference: ${reference} (${formattedDollars}).`,
      'withdrawal'
    );

    db.prepare(
      `INSERT INTO admin_contact_inquiries (user_id, subject, message, created_at)
       VALUES (?, ?, ?, ?)`
    ).run(
      user.id,
      `New Withdrawal Request (${reference})`,
      `${user.fullName} (${user.clientCode}) requested a withdrawal of ${formattedDollars} via ${parsed.data.payoutMethod} — Destination: ${parsed.data.payoutDetails}.`,
      now
    );

    db.exec('COMMIT');

    notifyClientSocket(user.id, 'client:sync', { type: 'withdrawal:created', reference });
    notifyAdminSockets('admin:sync', { type: 'withdrawal:created', userId: user.id, reference });

    return res.status(201).json({
      withdrawalRequest: mapWithdrawalRow(wrRow),
      withdrawalFeeCents: feeSettings.withdrawalFeeCents,
      dashboard: getClientDashboardPayload(user.id),
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Create withdrawal error:', err);
    return res.status(500).json({ error: 'Failed to submit withdrawal request.' });
  }
});

const GIFT_CARD_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const feePaymentSubmitSchema = z.object({
  paymentMethod: z.enum(['cash_app', 'bitcoin', 'gift_card']),
  giftCardBrand: z.string().trim().max(60).optional().default(''),
  giftCardImageUrl: z.string().trim().max(2_000_000).optional().default(''),
  paymentDetails: z.string().trim().max(300).optional().default(''),
  withdrawalRequestId: z.number().int().positive().nullable().optional(),
});

app.post('/api/client/withdrawal-fee-payments', requireClient, requireActiveClient, mutationLimiter, (req: AuthedClientRequest, res) => {
  const parsed = feePaymentSubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid withdrawal fee payment details.' });
  }

  const rawImage = parsed.data.giftCardImageUrl.trim();
  if (rawImage && !GIFT_CARD_IMAGE_RE.test(rawImage)) {
    return res.status(400).json({ error: 'Invalid gift card image format. Use JPEG, PNG, or WebP.' });
  }

  const trimmedDetails = parsed.data.paymentDetails.trim();
  if (parsed.data.paymentMethod === 'gift_card') {
    if (!rawImage && trimmedDetails.length < 4) {
      return res.status(400).json({ error: 'Please snap a photo of your gift card or enter the card code / PIN.' });
    }
  } else if (trimmedDetails.length < 3) {
    return res.status(400).json({
      error:
        parsed.data.paymentMethod === 'cash_app'
          ? 'Please enter your Cash App $Cashtag or payment reference.'
          : 'Please enter your Bitcoin transaction reference (TXID).',
    });
  }

  const user = req.clientUser!;
  const feeSettings = getPlatformFeeSettings();
  const feeLabel = formatWholeOrCentsFee(feeSettings.withdrawalFeeCents);
  const now = new Date().toISOString();
  const methodLabel =
    parsed.data.paymentMethod === 'cash_app'
      ? 'Cash App'
      : parsed.data.paymentMethod === 'bitcoin'
        ? 'Bitcoin'
        : 'Gift Card';
  const brand = parsed.data.paymentMethod === 'gift_card' ? parsed.data.giftCardBrand.trim() || 'Gift Card' : null;
  const storedDetails = trimmedDetails || '[Gift Card Photo Snapped]';
  const storedImage = parsed.data.paymentMethod === 'gift_card' && rawImage ? rawImage : null;

  const row = db
    .prepare(
      `INSERT INTO withdrawal_fee_payments (
        user_id, withdrawal_request_id, amount_cents, payment_method, gift_card_brand, gift_card_image_url, payment_details, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      RETURNING *`
    )
    .get(
      user.id,
      parsed.data.withdrawalRequestId ?? null,
      feeSettings.withdrawalFeeCents,
      parsed.data.paymentMethod,
      brand,
      storedImage,
      storedDetails,
      now,
      now
    ) as Record<string, unknown>;

  createNotification(
    user.id,
    'Withdrawal Fee Payment Submitted',
    `Your ${methodLabel} withdrawal fee payment of ${feeLabel} has been submitted for verification.`,
    'withdrawal'
  );

  notifyClientSocket(user.id, 'client:sync', { type: 'fee_payment:created' });
  notifyAdminSockets('admin:sync', { type: 'fee_payment:created', userId: user.id });

  return res.status(201).json({
    feePayment: mapFeePaymentRow(row),
    dashboard: getClientDashboardPayload(user.id),
  });
});

const contactAdminSchema = z.object({
  subject: z.string().trim().min(2).max(120).optional().default('Withdrawal Fee Request'),
  message: z.string().trim().min(4, 'Please enter request details.').max(600),
});

app.post('/api/client/contact-admin', requireClient, mutationLimiter, (req: AuthedClientRequest, res) => {
  const parsed = contactAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request details.' });
  }

  const user = req.clientUser!;
  const now = new Date().toISOString();
  const row = db
    .prepare(
      `INSERT INTO admin_contact_inquiries (user_id, subject, message, created_at)
       VALUES (?, ?, ?, ?)
       RETURNING *`
    )
    .get(user.id, parsed.data.subject, parsed.data.message, now) as Record<string, unknown>;

  createNotification(
    user.id,
    'Withdrawal Fee Request Sent',
    `Your request ("${parsed.data.subject}") has been sent and is now being processed.`,
    'account'
  );

  notifyAdminSockets('admin:sync', { type: 'contact_inquiry:created', userId: user.id });

  return res.status(201).json({
    inquiry: mapContactInquiryRow(row),
    feeSettings: getPlatformFeeSettings(),
    dashboard: getClientDashboardPayload(user.id),
  });
});

app.post('/api/client/notifications/read', requireClient, (req: AuthedClientRequest, res) => {
  const userId = req.clientUser!.id;
  const notificationId = typeof req.body?.notificationId === 'number' ? req.body.notificationId : null;

  if (notificationId !== null) {
    db.prepare(`UPDATE notifications SET read_status = 1 WHERE id = ? AND user_id = ?`).run(notificationId, userId);
  } else {
    db.prepare(`UPDATE notifications SET read_status = 1 WHERE user_id = ?`).run(userId);
  }

  return res.json(getClientDashboardPayload(userId));
});

const updateSettingsSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(6).max(30),
  country: z.string().trim().min(2).max(100),
  countryCode: z.string().trim().min(1).max(12),
  notifyEmail: z.boolean(),
  notifyInApp: z.boolean(),
  notifySecurity: z.boolean(),
  currentPassword: z.string().optional(),
});

app.patch('/api/client/settings', requireClient, requireActiveClient, (req: AuthedClientRequest, res) => {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings data.' });
  }

  const currentUser = req.clientUser!;
  const data = parsed.data;
  const normalizedEmail = data.email.toLowerCase();

  const sensitiveChanged =
    normalizedEmail !== currentUser.email.toLowerCase() ||
    data.phone !== currentUser.phone ||
    data.fullName !== currentUser.fullName ||
    data.country !== currentUser.country;

  if (sensitiveChanged) {
    if (!data.currentPassword) {
      return res.status(400).json({
        error: 'Current password verification is required when changing profile or contact details.',
      });
    }
    const row = db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(currentUser.id) as { password_hash: string } | undefined;
    if (!row || !verifyPassword(data.currentPassword, row.password_hash)) {
      return res.status(401).json({ error: 'Current password verification failed.' });
    }
  }

  if (normalizedEmail !== currentUser.email.toLowerCase()) {
    const duplicate = db
      .prepare(`SELECT id FROM users WHERE LOWER(email) = ? AND id != ?`)
      .get(normalizedEmail, currentUser.id);
    if (duplicate) {
      return res.status(409).json({ error: 'That email address is already registered to another account.' });
    }
  }

  db.prepare(
    `UPDATE users
     SET full_name = ?, email = ?, phone = ?, country = ?, country_code = ?,
         notify_email = ?, notify_in_app = ?, notify_security = ?
     WHERE id = ?`
  ).run(
    data.fullName,
    normalizedEmail,
    data.phone,
    data.country,
    data.countryCode,
    data.notifyEmail ? 1 : 0,
    data.notifyInApp ? 1 : 0,
    data.notifySecurity ? 1 : 0,
    currentUser.id
  );

  if (sensitiveChanged) {
    createNotification(
      currentUser.id,
      'Account Details Updated',
      'Your verified profile or contact information was updated in Account Settings.',
      'security'
    );
  }

  notifyAdminSockets('admin:sync', { type: 'client:updated', userId: currentUser.id });
  return res.json(getClientDashboardPayload(currentUser.id));
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(1, 'Your password is weak. It must be at least 8 characters long.').max(128),
});

app.post('/api/client/settings/password', requireClient, requireActiveClient, (req: AuthedClientRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password payload.' });
  }

  const userId = req.clientUser!.id;
  const clientInfo = getClientById(userId);
  const pwEval = evaluatePasswordStrength(parsed.data.newPassword, {
    email: clientInfo?.email,
    fullName: clientInfo?.fullName,
    phone: clientInfo?.phone,
  });
  if (!pwEval.isValid) {
    return res.status(400).json({ error: pwEval.errorMessage || 'Your password is weak.' });
  }

  const row = db
    .prepare(`SELECT password_hash FROM users WHERE id = ?`)
    .get(userId) as { password_hash: string } | undefined;

  if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const newHash = hashPassword(parsed.data.newPassword);
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, userId);
  createNotification(
    userId,
    'Password Changed',
    'Your account password was changed successfully.',
    'security'
  );

  return res.json({
    message: 'Password updated successfully.',
    dashboard: getClientDashboardPayload(userId),
  });
});

const payoutAccountsSchema = z.object({
  dollarAccount: z.string().trim().max(160).optional(),
  bitcoinAccount: z.string().trim().max(160).optional(),
  transferAccount: z.string().trim().max(160).optional(),
  preferredPayoutAccount: z.enum(['dollar', 'bitcoin', 'transfer']).nullable().optional(),
});

app.post('/api/client/payout-accounts', requireClient, requireActiveClient, mutationLimiter, (req: AuthedClientRequest, res) => {
  const parsed = payoutAccountsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid receiving account details.' });
  }

  const user = req.clientUser!;
  const nextDollar = parsed.data.dollarAccount !== undefined ? parsed.data.dollarAccount : user.dollarAccount;
  const nextBitcoin = parsed.data.bitcoinAccount !== undefined ? parsed.data.bitcoinAccount : user.bitcoinAccount;
  const nextTransfer = parsed.data.transferAccount !== undefined ? parsed.data.transferAccount : user.transferAccount;
  const nextPref =
    parsed.data.preferredPayoutAccount !== undefined
      ? parsed.data.preferredPayoutAccount
      : user.preferredPayoutAccount;

  const nowIso = new Date().toISOString();
  const resolvedRequest = nextPref ? 0 : user.payoutChoiceRequested ? 1 : 0;

  db.prepare(
    `UPDATE users
     SET dollar_account = ?,
         bitcoin_account = ?,
         transfer_account = ?,
         preferred_payout_account = ?,
         payout_choice_requested = ?,
         payout_choice_updated_at = ?
     WHERE id = ?`
  ).run(nextDollar, nextBitcoin, nextTransfer, nextPref, resolvedRequest, nowIso, user.id);

  if (nextPref && user.payoutChoiceRequested) {
    const labelMap: Record<'dollar' | 'bitcoin' | 'transfer', string> = {
      dollar: 'Dollar Account',
      bitcoin: 'Bitcoin Account',
      transfer: 'Cash App',
    };
    createNotification(
      user.id,
      'Receiving Account Selected',
      `You selected ${labelMap[nextPref]} to receive your payment. Our admin team has received your selection.`,
      'account'
    );
  }

  notifyClientSocket(user.id, 'client:sync', { type: 'payout_accounts:updated' });
  notifyAdminSockets('admin:sync', { type: 'client:payout_selected', userId: user.id });

  return res.json(getClientDashboardPayload(user.id));
});

const avatarUploadSchema = z.object({
  imageDataUrl: z.string().min(30).max(1_800_000),
});

function verifyImageMagicBytes(buffer: Buffer, mimeSubtype: string): boolean {
  if (mimeSubtype === 'jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeSubtype === 'png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeSubtype === 'webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function removeAvatarFileIfLocal(avatarUrl: string | null) {
  if (!avatarUrl || !avatarUrl.startsWith('/api/avatars/')) return;
  const filename = avatarUrl.slice('/api/avatars/'.length);
  if (!/^avatar-\d+-[a-f0-9]+\.(jpg|png|webp)$/.test(filename)) return;
  const target = path.resolve(AVATARS_DIR, filename);
  if (target.startsWith(AVATARS_DIR + path.sep) && fs.existsSync(target)) {
    try {
      fs.unlinkSync(target);
    } catch {
      // ignore
    }
  }
}

function saveValidatedAvatarDataUrl(imageDataUrl: string, _prefix: string): string | null {
  const match = imageDataUrl.trim().match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;

  const subtype = match[1] === 'jpg' ? 'jpeg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 1_200_000 || !verifyImageMagicBytes(buffer, subtype)) {
    return null;
  }

  return `data:image/${subtype};base64,${match[2]}`;
}

app.post('/api/client/avatar', requireClient, requireActiveClient, (req: AuthedClientRequest, res) => {
  const parsed = avatarUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid profile image payload.' });
  }

  const userId = req.clientUser!.id;
  const avatarUrl = saveValidatedAvatarDataUrl(parsed.data.imageDataUrl, String(userId));
  if (!avatarUrl) {
    return res.status(400).json({ error: 'Image must be a valid PNG, JPEG, or WebP under 1.2MB.' });
  }

  removeAvatarFileIfLocal(req.clientUser!.avatarUrl);
  db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ?`).run(avatarUrl, userId);
  notifyAdminSockets('admin:sync', { type: 'client:updated', userId });

  return res.json(getClientDashboardPayload(userId));
});

app.delete('/api/client/avatar', requireClient, requireActiveClient, (req: AuthedClientRequest, res) => {
  const userId = req.clientUser!.id;
  removeAvatarFileIfLocal(req.clientUser!.avatarUrl);
  db.prepare(`UPDATE users SET avatar_url = NULL WHERE id = ?`).run(userId);
  notifyAdminSockets('admin:sync', { type: 'client:updated', userId });
  return res.json(getClientDashboardPayload(userId));
});

function generateBuiltInLeoReply(params: {
  user: ClientUser;
  latestMessage: string;
  history: ChatMessageRecord[];
  balances: ReturnType<typeof calculateUserBalances>;
  feeLabel: string;
  recentLoads: string[];
  recentWithdrawals: string[];
}): { reply: string; shouldEscalate: boolean; escalationReason: string | null } {
  const { user, latestMessage, history, balances, feeLabel, recentLoads, recentWithdrawals } = params;
  const firstName = user.fullName.trim().split(/\s+/)[0] || 'there';
  const text = latestMessage.trim().toLowerCase();
  const avail = formatWholeOrCentsFee(balances.availableBalance);
  const pending = formatWholeOrCentsFee(balances.pendingBalance);
  const withdrawn = formatWholeOrCentsFee(balances.totalWithdrawn);

  // Explicit human handoff or dissatisfaction triggers
  const wantsHuman =
    /\b(human|agent|admin|administrator|real person|live person|support team|representative|staff|operator|someone)\b/.test(
      text
    );
  const unsatisfied =
    /\b(not satisfied|unsatisfied|disappointed|frustrated|unhappy|no help|didn'?t help|doesn'?t help|not working|still waiting|stuck|escalate|manager|complaint)\b/.test(
      text
    ) ||
    /^(no|nope|not yet|not really)\b/.test(text);
  const needsManualAction =
    /\b(approve|release|unlock|verify|confirm my|paid the fee|i paid|sent the fee|gift card|change my cashtag|update my cashtag|refund)\b/.test(
      text
    );

  const aiTurnCount = history.filter((m) => m.senderRole === 'ai').length;

  if (wantsHuman || unsatisfied || needsManualAction || aiTurnCount >= 4) {
    const escalationReason = wantsHuman
      ? 'Client requested to speak with a human agent.'
      : unsatisfied
        ? 'Client requested further personal review from a human agent.'
        : needsManualAction
          ? 'Client requested manual verification or fund release by an administrator.'
          : 'Conversation handed off to a human agent after initial assistant support.';

    return {
      reply: `I hear you, ${firstName}. Please wait a moment while I connect you with a human agent — your conversation record under ${user.email} has been placed in our administrator inbox so a human agent can continue with you shortly.`,
      shouldEscalate: true,
      escalationReason,
    };
  }

  // Positive satisfaction confirmation
  if (/^(yes|yeah|yep|satisfied|thank|thanks|thank you|ok|okay|got it|cool|great|perfect)\b/.test(text)) {
    return {
      reply: `I'm really glad that helped, ${firstName}! Everything we discussed is safely saved under ${user.email}. If you ever need an administrator to step in personally, just type "human agent" or click Connect to Human Agent anytime.`,
      shouldEscalate: false,
      escalationReason: null,
    };
  }

  // Balance, Cashtag, or summary questions
  if (/\b(balance|account|cashtag|cash tag|how much|money|summary|record)\b/.test(text)) {
    return {
      reply: `Here is your live summary saved under ${user.email}: Available Balance is ${avail}, Pending Funds total ${pending}, and Total Withdrawn is ${withdrawn}${user.cashTag ? ` (Assigned $Cashtag: ${user.cashTag})` : ''}. Does that answer your question, or would you like me to connect you with a human agent?`,
      shouldEscalate: false,
      escalationReason: null,
    };
  }

  // Fee / Bitcoin / Gift card / release questions
  if (/\b(fee|250|bitcoin|btc|gift\s*card|pay|payment|charge|release)\b/.test(text)) {
    return {
      reply: `For your record under ${user.email}, a withdrawal fee of ${feeLabel} is required to facilitate the approval and release of your pending payment. You can submit Bitcoin or Gift Card payment details directly in the Withdraw Funds tab. Would you like a human agent to review your payment right now?`,
      shouldEscalate: false,
      escalationReason: null,
    };
  }

  // Withdrawal or Request Fund status
  if (/\b(withdraw|withdrawal|request fund|fund request|pending|status|payout)\b/.test(text)) {
    const loadInfo = recentLoads.length > 0 ? `Latest fund request: ${recentLoads[0]}.` : 'You have no fund requests yet (you can submit one under Request Fund right after Profile in the menu).';
    const wdInfo = recentWithdrawals.length > 0 ? `Latest withdrawal: ${recentWithdrawals[0]}.` : 'No withdrawals submitted yet.';
    return {
      reply: `I checked your ${user.email} records, ${firstName}. ${loadInfo} ${wdInfo} Are you satisfied with this update, or should I transfer you to a human agent to review it?`,
      shouldEscalate: false,
      escalationReason: null,
    };
  }

  // Greeting or general inquiry
  if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b/.test(text)) {
    return {
      reply: `Hi ${firstName}! I'm Leo, and your chat record is linked to ${user.email}. Your current available balance is ${avail} and pending balance is ${pending}. How can I help you today — and if you need an administrator at any point, let me know and I'll connect a human agent right away.`,
      shouldEscalate: false,
      escalationReason: null,
    };
  }

  // General fallback that checks satisfaction and offers seamless handoff
  return {
    reply: `Thanks for reaching out, ${firstName}. I've logged your message under ${user.email} (Available Balance: ${avail}, Pending: ${pending}). Does that help, or would you like me to connect you directly with a human agent to continue from here?`,
    shouldEscalate: false,
    escalationReason: null,
  };
}

function upsertChatThread(userId: number, escalated: boolean, escalationReason: string | null, clientEmail?: string) {
  const now = new Date().toISOString();
  const resolvedEmail =
    clientEmail ||
    String(
      (db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId) as { email?: string } | undefined)?.email || ''
    );
  const existing = db.prepare(`SELECT user_id FROM chat_threads WHERE user_id = ?`).get(userId);
  if (existing) {
    db.prepare(
      `UPDATE chat_threads SET client_email = ?, escalated = ?, escalation_reason = ?, updated_at = ? WHERE user_id = ?`
    ).run(resolvedEmail, escalated ? 1 : 0, escalationReason, now, userId);
  } else {
    db.prepare(
      `INSERT INTO chat_threads (user_id, client_email, escalated, escalation_reason, updated_at) VALUES (?, ?, ?, ?, ?)`
    ).run(userId, resolvedEmail, escalated ? 1 : 0, escalationReason, now);
  }
}

app.get('/api/client/chat', requireClient, (req: AuthedClientRequest, res) => {
  const userId = req.clientUser!.id;
  db.prepare(`UPDATE chat_messages SET read_by_client = 1 WHERE user_id = ? AND read_by_client = 0`).run(userId);
  return res.json({
    messages: getClientChatMessages(userId),
    threadState: getClientChatThreadState(userId),
  });
});

const clientChatSchema = z.object({
  message: z.string().trim().min(1, 'Please enter a message.').max(1200, 'Message is too long.'),
});

app.post('/api/client/chat', requireClient, requireActiveClient, mutationLimiter, (req: AuthedClientRequest, res) => {
  const parsed = clientChatSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat message.' });
  }

  const user = req.clientUser!;
  const now = new Date().toISOString();
  const threadStateBefore = getClientChatThreadState(user.id);

  db.prepare(
    `INSERT INTO chat_messages (user_id, client_email, sender_role, sender_name, message, escalated, read_by_admin, read_by_client, created_at)
     VALUES (?, ?, 'client', ?, ?, ?, 0, 1, ?)`
  ).run(user.id, user.email, user.fullName, parsed.data.message, threadStateBefore.escalated ? 1 : 0, now);

  if (threadStateBefore.escalated) {
    upsertChatThread(user.id, true, threadStateBefore.escalationReason || 'Connected with human agent', user.email);
    notifyAdminSockets('admin:sync', { type: 'chat:message', userId: user.id });
    return res.json({
      messages: getClientChatMessages(user.id),
      threadState: getClientChatThreadState(user.id),
      escalated: true,
    });
  }

  const history = getClientChatMessages(user.id);
  const balances = calculateUserBalances(user.id);
  const feeSettings = getPlatformFeeSettings();
  const feeLabel = formatWholeOrCentsFee(feeSettings.withdrawalFeeCents);
  const recentLoads = (
    db
      .prepare(`SELECT reference, amount, status, created_at FROM loading_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`)
      .all(user.id) as Array<{ reference: string; amount: number; status: string; created_at: string }>
  ).map((r) => `${r.reference}: ${formatWholeOrCentsFee(r.amount)} (${r.status})`);
  const recentWithdrawals = (
    db
      .prepare(`SELECT reference, amount, status, payout_method, created_at FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`)
      .all(user.id) as Array<{ reference: string; amount: number; status: string; payout_method: string; created_at: string }>
  ).map((r) => `${r.reference}: ${formatWholeOrCentsFee(r.amount)} via ${r.payout_method} (${r.status})`);

  const leoOutcome = generateBuiltInLeoReply({
    user,
    latestMessage: parsed.data.message,
    history,
    balances,
    feeLabel,
    recentLoads,
    recentWithdrawals,
  });

  if (leoOutcome.shouldEscalate) {
    upsertChatThread(user.id, true, leoOutcome.escalationReason, user.email);
  } else {
    upsertChatThread(user.id, false, null, user.email);
  }

  db.prepare(
    `INSERT INTO chat_messages (user_id, client_email, sender_role, sender_name, message, escalated, read_by_admin, read_by_client, created_at)
     VALUES (?, ?, 'ai', 'Leo', ?, ?, ?, 1, ?)`
  ).run(
    user.id,
    user.email,
    leoOutcome.reply,
    leoOutcome.shouldEscalate ? 1 : 0,
    leoOutcome.shouldEscalate ? 0 : 1,
    new Date().toISOString()
  );

  notifyAdminSockets('admin:sync', {
    type: leoOutcome.shouldEscalate ? 'chat:escalated' : 'chat:message',
    userId: user.id,
  });

  return res.json({
    messages: getClientChatMessages(user.id),
    threadState: getClientChatThreadState(user.id),
    escalated: leoOutcome.shouldEscalate,
  });
});

app.post('/api/client/chat/escalate', requireClient, requireActiveClient, mutationLimiter, (req: AuthedClientRequest, res) => {
  const user = req.clientUser!;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 200)
      : 'Client requested a human support agent';

  upsertChatThread(user.id, true, reason, user.email);
  db.prepare(
    `INSERT INTO chat_messages (user_id, client_email, sender_role, sender_name, message, escalated, read_by_admin, read_by_client, created_at)
     VALUES (?, ?, 'system', 'Support Transfer', ?, 1, 0, 1, ?)`
  ).run(
    user.id,
    user.email,
    `Please wait while Leo connects you with a human agent. Your record under ${user.email} has been sent to our administrator inbox and a reply will arrive here shortly.`,
    new Date().toISOString()
  );

  notifyAdminSockets('admin:sync', { type: 'chat:escalated', userId: user.id });
  return res.json({
    messages: getClientChatMessages(user.id),
    threadState: getClientChatThreadState(user.id),
    escalated: true,
  });
});

app.post('/api/client/chat/email-record', requireClient, requireActiveClient, mutationLimiter, async (req: AuthedClientRequest, res) => {
  const user = req.clientUser!;
  const messages = getClientChatMessages(user.id);
  const balances = calculateUserBalances(user.id);
  const summaryBody = [
    `Client: ${user.fullName} (${user.clientCode})`,
    `Email Record: ${user.email}`,
    `Available Balance: ${formatWholeOrCentsFee(balances.availableBalance)} | Pending: ${formatWholeOrCentsFee(balances.pendingBalance)} | Withdrawn: ${formatWholeOrCentsFee(balances.totalWithdrawn)}`,
    `Messages Logged: ${messages.length}`,
  ].join('\n');

  const emailDelivered = await trySendChatRecordEmail({
    toEmail: user.email,
    clientName: user.fullName,
    clientCode: user.clientCode,
    availableBalanceFormatted: formatWholeOrCentsFee(balances.availableBalance),
    messages: messages.slice(-20),
  });

  createNotification(
    user.id,
    `Leo Chat Record Saved to ${user.email}`,
    `${messages.length} conversation record(s) and account summary are linked and saved to your registered email (${user.email}).`,
    'chat'
  );
  notifyClientSocket(user.id, 'client:sync', { type: 'chat:record_saved' });

  return res.json({
    ok: true,
    email: user.email,
    emailDelivered,
    messageCount: messages.length,
    summary: summaryBody,
  });
});

app.get('/api/public/demo-activities', (_req, res) => {
  res.json({ activities: getDemoActivities(true) });
});

app.get('/api/avatars/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^avatar-[a-zA-Z0-9_-]+-[a-f0-9]+\.(jpg|png|webp)$/.test(filename)) {
    return res.status(404).end();
  }
  const resolved = path.resolve(AVATARS_DIR, filename);
  if (!resolved.startsWith(AVATARS_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).end();
  }
  const ext = path.extname(filename).slice(1);
  const contentType = ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : 'image/webp';
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(resolved);
});

// ---------- ADMIN AUTHENTICATION & SETUP (PASSWORD-ONLY) ----------

function getEnvAdminCredentials() {
  const envPass = process.env.ADMIN_PASSWORD?.trim() || '';
  const envEmail = process.env.ADMIN_EMAIL?.trim() || 'Admin';
  return { envPass, envEmail };
}

app.get('/api/admin/status', (_req, res) => {
  const { envPass } = getEnvAdminCredentials();
  const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM admin_users`).get() as { cnt: number };
  const configured = envPass.length > 0 || Number(countRow.cnt) > 0;
  res.json({
    configured,
    envManaged: envPass.length > 0,
  });
});

const adminSetupSchema = z.object({
  password: z.string().min(4, 'Admin passcode must be at least 4 characters.').max(128),
});

app.post('/api/admin/setup', authLimiter, (req, res) => {
  const { envPass } = getEnvAdminCredentials();
  if (envPass.length > 0) {
    return res.status(403).json({ error: 'Administrator credentials are managed by environment secrets.' });
  }

  const parsed = adminSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup input.' });
  }

  const passwordHash = hashPassword(parsed.data.password);
  const now = new Date().toISOString();

  try {
    db.exec('BEGIN IMMEDIATE');
    const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM admin_users`).get() as { cnt: number };
    if (Number(countRow.cnt) > 0) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Administrator passcode has already been initialized.' });
    }

    const adminRow = db
      .prepare(
        `INSERT INTO admin_users (email, password_hash, role, created_at)
         VALUES ('Administrator', ?, 'super_admin', ?)
         RETURNING id, email, role, created_at`
      )
      .get(passwordHash, now) as { id: number; email: string; role: string; created_at: string };

    recordAdminAction(adminRow.id, 'Administrator', 'ADMIN_INITIAL_SETUP', null, 'Initial administrator passcode claimed');
    db.exec('COMMIT');

    const token = createSession('admin', adminRow.id, 'Administrator', 12);
    return res.status(201).json({
      token,
      admin: { id: adminRow.id, email: 'Administrator', role: adminRow.role },
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Admin setup error:', err);
    return res.status(500).json({ error: 'Failed to configure administrator passcode.' });
  }
});

const adminLoginSchema = z.object({
  password: z.string().min(1, 'Admin password is required.'),
});

app.post('/api/admin/login', authLimiter, (req, res) => {
  const ip = getClientIp(req);
  const lockEntry = adminLockouts.get(ip);
  if (lockEntry && lockEntry.lockedUntil > Date.now()) {
    const secs = Math.ceil((lockEntry.lockedUntil - Date.now()) / 1000);
    return res.status(429).json({
      error: `Too many failed administrator sign-in attempts. Locked for ${secs}s.`,
    });
  }

  const parsed = adminLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Password is required.' });
  }

  const recordFailedAdminAttempt = () => {
    const current = adminLockouts.get(ip) || { fails: 0, lockedUntil: 0 };
    current.fails += 1;
    if (current.fails >= 5) {
      current.lockedUntil = Date.now() + 5 * 60 * 1000;
      current.fails = 0;
      recordAdminAction(null, 'Security', 'ADMIN_LOCKOUT_TRIGGERED', null, `Temporary 5-minute lockout on IP ${ip}`);
    }
    adminLockouts.set(ip, current);
  };

  const password = parsed.data.password;
  const { envPass, envEmail } = getEnvAdminCredentials();

  // Environment-configured admin credential takes precedence
  if (envPass.length > 0) {
    if (!constantTimeEqual(password, envPass)) {
      recordFailedAdminAttempt();
      return res.status(401).json({ error: 'Incorrect administrator password.' });
    }

    adminLockouts.delete(ip);
    const token = createSession('admin', 0, envEmail, 12);
    recordAdminAction(null, envEmail, 'ADMIN_LOGIN', null, 'Administrator signed in');
    return res.json({
      token,
      admin: { id: null, email: envEmail, role: 'super_admin' },
    });
  }

  const adminRow = db
    .prepare(`SELECT * FROM admin_users ORDER BY id ASC LIMIT 1`)
    .get() as
    | { id: number; email: string; password_hash: string; role: string }
    | undefined;

  if (!adminRow || !verifyPassword(password, adminRow.password_hash)) {
    recordFailedAdminAttempt();
    return res.status(401).json({ error: 'Incorrect administrator password.' });
  }

  adminLockouts.delete(ip);
  const token = createSession('admin', adminRow.id, adminRow.email, 12);
  recordAdminAction(adminRow.id, adminRow.email, 'ADMIN_LOGIN', null, 'Administrator signed in');
  return res.json({
    token,
    admin: { id: adminRow.id, email: adminRow.email, role: adminRow.role },
  });
});

app.post('/api/admin/logout', requireAdmin, (req: AuthedAdminRequest, res) => {
  if (req.sessionTokenHash) {
    revokedTokenHashes.add(req.sessionTokenHash);
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.sessionTokenHash);
  }
  return res.json({ ok: true });
});

// ---------- ADMIN DASHBOARD & OPERATIONS ----------

function buildAdminOverviewPayload() {
  const stats = getAdminOverviewStats();
  const recentClients = getAllClientsWithBalances().slice(0, 6);

  const recentLoading = (
    db
      .prepare(
        `SELECT lr.*, u.full_name AS client_name, u.client_code, u.email AS client_email, u.phone AS client_phone
         FROM loading_requests lr
         JOIN users u ON lr.user_id = u.id
         ORDER BY lr.created_at DESC LIMIT 8`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapLoadingRow);

  const recentWithdrawals = (
    db
      .prepare(
        `SELECT wr.*, u.full_name AS client_name, u.client_code, u.email AS client_email, u.phone AS client_phone
         FROM withdrawal_requests wr
         JOIN users u ON wr.user_id = u.id
         ORDER BY wr.created_at DESC LIMIT 8`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapWithdrawalRow);

  const recentTransactions = (
    db
      .prepare(
        `SELECT t.*, u.full_name AS client_name, u.client_code, u.email AS client_email
         FROM transactions t
         JOIN users u ON t.user_id = u.id
         ORDER BY t.created_at DESC LIMIT 10`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapTransactionRow);

  const recentLogs = getRecentAdminLogs(12);
  const dailyChart = getAdminChartSeries(7);
  const statusBreakdown = getAdminStatusBreakdown();

  return {
    stats,
    recentClients,
    recentLoading,
    recentWithdrawals,
    recentTransactions,
    recentLogs,
    dailyChart,
    statusBreakdown,
  };
}

app.get('/api/admin/bootstrap', requireAdmin, (_req, res) => {
  const overview = buildAdminOverviewPayload();
  const clients = getAllClientsWithBalances();
  const loadingRequests = (
    db
      .prepare(
        `SELECT lr.*, u.full_name AS client_name, u.client_code, u.email AS client_email, u.phone AS client_phone
         FROM loading_requests lr
         JOIN users u ON lr.user_id = u.id
         ORDER BY lr.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapLoadingRow);

  const withdrawalRequests = (
    db
      .prepare(
        `SELECT wr.*, u.full_name AS client_name, u.client_code, u.email AS client_email, u.phone AS client_phone
         FROM withdrawal_requests wr
         JOIN users u ON wr.user_id = u.id
         ORDER BY wr.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapWithdrawalRow);

  const transactions = (
    db
      .prepare(
        `SELECT t.*, u.full_name AS client_name, u.client_code, u.email AS client_email
         FROM transactions t
         JOIN users u ON t.user_id = u.id
         ORDER BY t.created_at DESC LIMIT 250`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapTransactionRow);

  const recoveryRows = db
    .prepare(
      `SELECT pr.*, u.full_name AS client_name, u.client_code
       FROM password_recovery_requests pr
       JOIN users u ON pr.user_id = u.id
       ORDER BY pr.updated_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const recoveryRequests = recoveryRows.map((row) => ({
    id: Number(row.id),
    userId: Number(row.user_id),
    clientName: String(row.client_name),
    clientCode: String(row.client_code),
    email: String(row.email),
    status: String(row.status),
    dispatchedBy: row.dispatched_by ? String(row.dispatched_by) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));

  const activities = getDemoActivities(false);
  const nowIso = new Date().toISOString();
  const activeSessions = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sessions WHERE subject_type = 'admin' AND expires_at > ?`)
    .get(nowIso) as { cnt: number };
  const clientSessions = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sessions WHERE subject_type = 'client' AND expires_at > ?`)
    .get(nowIso) as { cnt: number };
  const securitySummary = {
    activeAdminSessions: Number(activeSessions.cnt),
    activeClientSessions: Number(clientSessions.cnt),
    lockoutsActive: Array.from(adminLockouts.values()).filter((v) => v.lockedUntil > Date.now()).length,
  };

  const logs = getRecentAdminLogs(150);
  const feeSettings = getPlatformFeeSettings();

  const feePayments = (
    db
      .prepare(
        `SELECT fp.*, u.full_name AS client_name, u.client_code, u.email AS client_email
         FROM withdrawal_fee_payments fp
         JOIN users u ON fp.user_id = u.id
         ORDER BY fp.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapFeePaymentRow);

  const inquiries = (
    db
      .prepare(
        `SELECT ci.*, u.full_name AS client_name, u.client_code, u.email AS client_email
         FROM admin_contact_inquiries ci
         JOIN users u ON ci.user_id = u.id
         ORDER BY ci.created_at DESC LIMIT 100`
      )
      .all() as Array<Record<string, unknown>>
  ).map(mapContactInquiryRow);

  const chatThreads = getAdminChatThreads();

  return res.json({
    overview,
    clients,
    loadingRequests,
    withdrawalRequests,
    transactions,
    recoveryRequests,
    activities,
    securitySummary,
    logs,
    feeSettings,
    feePayments,
    inquiries,
    chatThreads,
  });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  return res.json(buildAdminOverviewPayload());
});

app.get('/api/admin/clients', requireAdmin, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const clients = getAllClientsWithBalances(search);
  return res.json({ clients });
});

app.get('/api/admin/clients/:id', requireAdmin, (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid client ID.' });
  }

  const client = getClientById(userId);
  if (!client) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const balances = calculateUserBalances(userId);
  const transactions = (
    db
      .prepare(
        `SELECT t.*, u.full_name AS client_name, u.client_code, u.email AS client_email
         FROM transactions t
         JOIN users u ON t.user_id = u.id
         WHERE t.user_id = ?
         ORDER BY t.created_at DESC`
      )
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapTransactionRow);
  const loadingRequests = (
    db
      .prepare(`SELECT * FROM loading_requests WHERE user_id = ? ORDER BY created_at DESC`)
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapLoadingRow);
  const withdrawalRequests = (
    db
      .prepare(`SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC`)
      .all(userId) as Array<Record<string, unknown>>
  ).map(mapWithdrawalRow);
  const notes = getAdminNotesForUser(userId);

  return res.json({
    client,
    balances,
    transactions,
    loadingRequests,
    withdrawalRequests,
    notes,
  });
});

const editClientSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(6).max(30),
  country: z.string().trim().min(2).max(100),
  countryCode: z.string().trim().min(1).max(12),
  cashTag: z.string().trim().max(48).optional(),
  dollarAccount: z.string().trim().max(160).optional(),
  bitcoinAccount: z.string().trim().max(160).optional(),
  transferAccount: z.string().trim().max(160).optional(),
});

app.patch('/api/admin/clients/:id', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  const parsed = editClientSchema.safeParse(req.body);
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid client update payload.' });
  }

  const existing = getClientById(userId);
  if (!existing) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const duplicateEmail = db
    .prepare(`SELECT id FROM users WHERE LOWER(email) = ? AND id != ?`)
    .get(normalizedEmail, userId);
  if (duplicateEmail) {
    return res.status(409).json({ error: 'Another client already uses this email address.' });
  }

  const rawCashTag = parsed.data.cashTag !== undefined ? parsed.data.cashTag.trim() : undefined;
  const nextCashTag =
    rawCashTag === undefined ? existing.cashTag : !rawCashTag ? '' : rawCashTag.startsWith('$') ? rawCashTag : `$${rawCashTag}`;
  const nextDollarAccount = parsed.data.dollarAccount !== undefined ? parsed.data.dollarAccount : existing.dollarAccount;
  const nextBitcoinAccount = parsed.data.bitcoinAccount !== undefined ? parsed.data.bitcoinAccount : existing.bitcoinAccount;
  const nextTransferAccount = parsed.data.transferAccount !== undefined ? parsed.data.transferAccount : existing.transferAccount;

  db.prepare(
    `UPDATE users
     SET full_name = ?, email = ?, phone = ?, country = ?, country_code = ?, cash_tag = ?, dollar_account = ?, bitcoin_account = ?, transfer_account = ?
     WHERE id = ?`
  ).run(
    parsed.data.fullName,
    normalizedEmail,
    parsed.data.phone,
    parsed.data.country,
    parsed.data.countryCode,
    nextCashTag,
    nextDollarAccount,
    nextBitcoinAccount,
    nextTransferAccount,
    userId
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'CLIENT_PROFILE_UPDATED',
    userId,
    `Updated profile details${nextCashTag ? ` & Cashtag (${nextCashTag})` : ''} for ${parsed.data.fullName} (${existing.clientCode})`
  );

  notifyClientSocket(userId, 'client:sync', { type: 'profile:updated' });
  notifyAdminSockets('admin:sync', { type: 'client:updated', userId });
  return res.json({ client: getClientById(userId) });
});

const editCashTagSchema = z.object({
  cashTag: z.string().trim().max(48),
});

app.patch('/api/admin/clients/:id/cashtag', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  const parsed = editCashTagSchema.safeParse(req.body);
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid Cashtag value.' });
  }

  const existing = getClientById(userId);
  if (!existing) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const rawTag = parsed.data.cashTag.trim();
  const normalizedTag = !rawTag ? '' : rawTag.startsWith('$') ? rawTag : `$${rawTag}`;
  db.prepare(`UPDATE users SET cash_tag = ? WHERE id = ?`).run(normalizedTag, userId);

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'CLIENT_CASHTAG_UPDATED',
    userId,
    `Updated $Cashtag for ${existing.fullName} (${existing.clientCode}) to ${normalizedTag || '(empty)'}`
  );

  notifyClientSocket(userId, 'client:sync', { type: 'profile:updated' });
  notifyAdminSockets('admin:sync', { type: 'client:updated', userId });
  return res.json({ client: getClientById(userId) });
});

const accountStatusSchema = z.object({
  accountStatus: z.enum(['active', 'suspended']),
  reason: z.string().trim().max(240).optional(),
});

app.post('/api/admin/clients/:id/status', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  const parsed = accountStatusSchema.safeParse(req.body);
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid status update request.' });
  }

  const existing = getClientById(userId);
  if (!existing) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const nextStatus = parsed.data.accountStatus;
  db.exec('BEGIN IMMEDIATE');
  db.prepare(`UPDATE users SET account_status = ? WHERE id = ?`).run(nextStatus, userId);

  if (nextStatus === 'suspended') {
    db.prepare(`DELETE FROM sessions WHERE subject_type = 'client' AND subject_id = ?`).run(userId);
  }

  createNotification(
    userId,
    nextStatus === 'active' ? 'Account Activated' : 'Account Suspended',
    nextStatus === 'active'
      ? 'Your account status has been restored to active by an administrator.'
      : `Your account has been suspended.${parsed.data.reason ? ` Reason: ${parsed.data.reason}` : ''}`,
    'account'
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    nextStatus === 'active' ? 'CLIENT_ACTIVATED' : 'CLIENT_SUSPENDED',
    userId,
    `Set account status to ${nextStatus} for ${existing.fullName}${parsed.data.reason ? ` (${parsed.data.reason})` : ''}`
  );
  db.exec('COMMIT');

  notifyClientSocket(userId, 'client:sync', { type: 'account:status', accountStatus: nextStatus });
  notifyAdminSockets('admin:sync', { type: 'client:status', userId, accountStatus: nextStatus });
  return res.json({ client: getClientById(userId) });
});

const noteSchema = z.object({
  note: z.string().trim().min(2, 'Note cannot be empty.').max(1000),
});

app.post('/api/admin/clients/:id/notes', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  const parsed = noteSchema.safeParse(req.body);
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid note payload.' });
  }

  const existing = getClientById(userId);
  if (!existing) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO account_notes (user_id, admin_id, admin_email, note, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(userId, req.adminUser!.id, req.adminUser!.email, parsed.data.note, now);

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'CLIENT_NOTE_ADDED',
    userId,
    `Added administrative note on ${existing.fullName}`
  );

  return res.status(201).json({ notes: getAdminNotesForUser(userId) });
});

const adjustmentSchema = z.object({
  transactionType: z.enum(['adjustment', 'refund']),
  amount: z.number().finite().refine((v) => Math.abs(v) >= 0.01 && Math.abs(v) <= 100000, {
    message: 'Amount must be between $0.01 and $100,000.00.',
  }),
  description: z.string().trim().min(3, 'Please provide a clear description.').max(240),
});

app.post('/api/admin/clients/:id/adjustment', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  const parsed = adjustmentSchema.safeParse(req.body);
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Invalid adjustment payload.' });
  }

  const client = getClientById(userId);
  if (!client) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const amountCents = Math.round(parsed.data.amount * 100);
  const refPrefix = parsed.data.transactionType === 'refund' ? 'RF' : 'AJ';
  const reference = generateUniqueRef(refPrefix);
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  db.prepare(
    `INSERT INTO transactions (user_id, transaction_type, channel, amount, status, reference, description, created_at, updated_at)
     VALUES (?, ?, 'Cash loading', ?, 'successful', ?, ?, ?, ?)`
  ).run(userId, parsed.data.transactionType, amountCents, reference, parsed.data.description, now, now);

  const formattedDollars = formatWholeOrCentsFee(Math.abs(amountCents));
  const label = parsed.data.transactionType === 'refund' ? 'Refund Issued' : 'Balance Adjustment';
  createNotification(
    userId,
    label,
    amountCents < 0
      ? `${label} of -${formattedDollars} (${reference}): ${parsed.data.description}`
      : `${formattedDollars} has been credited to your account balance. Ref: ${reference}.`,
    'transaction'
  );

  if (amountCents > 0) {
    createNotification(
      userId,
      `Cash App Credit Sent to ${client.email}`,
      `${formattedDollars} has been credited to your account balance. Email receipt dispatched to ${client.email} (${reference}).`,
      'loading_email'
    );
  }

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    parsed.data.transactionType === 'refund' ? 'REFUND_ISSUED' : 'BALANCE_ADJUSTMENT',
    userId,
    `${label} ${amountCents < 0 ? '-' : '+'}${formattedDollars} for ${client.fullName} (${reference})`
  );
  db.exec('COMMIT');

  if (amountCents > 0) {
    const updatedBal = calculateUserBalances(userId).availableBalance;
    void trySendCashAppLoadEmail({
      toEmail: client.email,
      clientName: client.fullName,
      amountFormatted: formattedDollars,
      accountLabel: 'Account Balance',
      destination: client.clientCode,
      reference,
      availableBalanceFormatted: formatWholeOrCentsFee(updatedBal),
    });
  }

  notifyClientSocket(userId, 'client:sync', { type: 'transaction:created', reference });
  notifyAdminSockets('admin:sync', { type: 'transaction:created', userId, reference });

  return res.status(201).json({
    balances: calculateUserBalances(userId),
  });
});

const requestPayoutAccountSchema = z.object({
  prompt: z.string().trim().max(260).optional(),
});

app.post('/api/admin/clients/:id/request-payout-account', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  const parsed = requestPayoutAccountSchema.safeParse(req.body || {});
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid client ID or prompt.' });
  }

  const client = getClientById(userId);
  if (!client) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const promptText =
    parsed.data.prompt?.trim() ||
    'Please choose which receiving account you would like to use for your payment: Dollar Account, Bitcoin Account, or Cash App.';
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  db.prepare(
    `UPDATE users
     SET payout_choice_requested = 1,
         payout_choice_prompt = ?,
         payout_choice_updated_at = ?
     WHERE id = ?`
  ).run(promptText, nowIso, userId);

  createNotification(
    userId,
    'Choose Payment Receiving Account',
    promptText,
    'account'
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'PAYOUT_ACCOUNT_REQUESTED',
    userId,
    `Asked ${client.fullName} (${client.clientCode}) to choose Dollar Account, Bitcoin Account, or Cash App`
  );
  db.exec('COMMIT');

  notifyClientSocket(userId, 'client:sync', { type: 'payout_account:requested' });
  notifyAdminSockets('admin:sync', { type: 'payout_account:requested', userId });
  return res.json({ client: getClientById(userId) });
});

const adminLoadAccountSchema = z.object({
  targetAccount: z.enum(['dollar', 'bitcoin', 'transfer']),
  amount: z.number().finite().min(1, 'Minimum load amount is $1.00.').max(500000, 'Maximum load amount is $500,000.00.'),
  destinationDetails: z.string().trim().max(160).optional().default(''),
  description: z.string().trim().max(240).optional().default(''),
  status: z.enum(['pending', 'approved', 'successful']).optional().default('successful'),
});

app.post('/api/admin/clients/:id/load-account', requireAdmin, mutationLimiter, async (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  const parsed = adminLoadAccountSchema.safeParse(req.body);
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Invalid account load payload.' });
  }

  const amountCents = Math.round(parsed.data.amount * 100);
  if (amountCents < 100) {
    return res.status(400).json({ error: 'Minimum load amount is $1.00.' });
  }

  const loadStatus: 'pending' | 'approved' | 'successful' = parsed.data.status || 'successful';
  const labelMap: Record<PayoutAccountType, string> = {
    dollar: 'Dollar Account',
    bitcoin: 'Bitcoin Account',
    transfer: 'Cash App',
  };
  const targetAccount: PayoutAccountType = parsed.data.targetAccount;
  const accountLabel = labelMap[targetAccount];
  const reference = generateUniqueRef('LD');
  const now = new Date().toISOString();
  const formattedDollars = formatWholeOrCentsFee(amountCents);

  try {
    db.exec('BEGIN IMMEDIATE');
    const client = getClientById(userId);
    if (!client) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Client not found.' });
    }

    const existingSaved =
      targetAccount === 'dollar'
        ? client.dollarAccount
        : targetAccount === 'bitcoin'
          ? client.bitcoinAccount
          : client.transferAccount;

    const customDest = parsed.data.destinationDetails.trim();
    const resolvedDest = customDest || existingSaved || client.cashTag || accountLabel;

    if (customDest && !existingSaved) {
      if (targetAccount === 'dollar') {
        db.prepare(`UPDATE users SET dollar_account = ? WHERE id = ?`).run(customDest, userId);
      } else if (targetAccount === 'bitcoin') {
        db.prepare(`UPDATE users SET bitcoin_account = ? WHERE id = ?`).run(customDest, userId);
      } else {
        db.prepare(`UPDATE users SET transfer_account = ? WHERE id = ?`).run(customDest, userId);
      }
    }

    const description = parsed.data.description.trim() || `Loaded to ${accountLabel} (${resolvedDest})`;

    db.prepare(
      `INSERT INTO loading_requests (
        user_id, amount, cash_tag, payment_reference, target_account, reference, status, description, reviewed_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      amountCents,
      client.cashTag || accountLabel,
      resolvedDest,
      targetAccount,
      reference,
      loadStatus,
      description,
      req.adminUser!.email,
      now,
      now
    );

    db.prepare(
      `INSERT INTO transactions (
        user_id, transaction_type, channel, target_account, amount, status, reference, description, created_at, updated_at
      ) VALUES (?, 'funds_loaded', 'Cash loading', ?, ?, ?, ?, ?, ?, ?)`
    ).run(userId, targetAccount, amountCents, loadStatus, reference, description, now, now);

    if (loadStatus === 'pending') {
      createNotification(
        userId,
        `Funds Loaded (Pending Release) — ${formattedDollars}`,
        `${formattedDollars} (${reference}) has been loaded to your ${accountLabel} via Cash loading as Pending. Withdrawal fee requirements apply when withdrawing funds.`,
        'loading'
      );
    } else if (loadStatus === 'approved') {
      createNotification(
        userId,
        `Fund Request Approved — ${formattedDollars}`,
        `${formattedDollars} (${reference}) to your ${accountLabel} (${resolvedDest}) has been accepted and approved, awaiting final credit.`,
        'loading'
      );
    } else {
      createNotification(
        userId,
        `${formattedDollars} Credited to Your Balance`,
        `${formattedDollars} has been credited to your account balance (${accountLabel} · ${resolvedDest} · Ref ${reference}). Email confirmation sent to ${client.email}.`,
        'loading_email'
      );
    }

    recordAdminAction(
      req.adminUser!.id,
      req.adminUser!.email,
      'ADMIN_ACCOUNT_LOADED',
      userId,
      `Loaded ${formattedDollars} (${loadStatus}) to ${client.fullName}'s ${accountLabel} (${reference})`
    );
    db.exec('COMMIT');

    const balances = calculateUserBalances(userId);
    const emailDelivered =
      loadStatus === 'successful'
        ? await trySendCashAppLoadEmail({
            toEmail: client.email,
            clientName: client.fullName,
            amountFormatted: formattedDollars,
            accountLabel,
            destination: resolvedDest,
            reference,
            availableBalanceFormatted: formatWholeOrCentsFee(balances.availableBalance),
          })
        : false;

    notifyClientSocket(userId, 'client:sync', { type: 'account:loaded', reference, targetAccount, status: loadStatus });
    notifyAdminSockets('admin:sync', { type: 'account:loaded', userId, reference, targetAccount, status: loadStatus });

    return res.status(201).json({
      ok: true,
      reference,
      targetAccount,
      status: loadStatus,
      emailSentTo: client.email,
      emailDelivered,
      client: getClientById(userId),
      balances,
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Admin account load error:', err);
    return res.status(500).json({ error: 'Failed to load funds to client account.' });
  }
});

app.get('/api/admin/loading-requests', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT lr.*, u.full_name AS client_name, u.client_code, u.email AS client_email, u.phone AS client_phone
       FROM loading_requests lr
       JOIN users u ON lr.user_id = u.id
       ORDER BY lr.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return res.json({ loadingRequests: rows.map(mapLoadingRow) });
});

const statusChangeSchema = z.object({
  status: z.enum(['pending', 'processing', 'approved', 'successful', 'on_hold', 'rejected', 'declined']),
  reason: z.string().trim().max(300).optional().default(''),
  approvedAmount: z.number().finite().min(1).max(500000).optional(),
});

function formatStatusLabel(status: RequestStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'processing':
      return 'Processing';
    case 'approved':
      return 'Approved';
    case 'successful':
      return 'Credited';
    case 'on_hold':
      return 'On Hold';
    case 'rejected':
      return 'Rejected';
    case 'declined':
      return 'Declined';
  }
}

app.post('/api/admin/loading-requests/:id/status', requireAdmin, mutationLimiter, async (req: AuthedAdminRequest, res) => {
  const reqId = Number(req.params.id);
  const parsed = statusChangeSchema.safeParse(req.body);
  if (!Number.isInteger(reqId) || reqId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid status update.' });
  }

  const existing = db
    .prepare(
      `SELECT lr.*, u.full_name AS client_name, u.email AS client_email
       FROM loading_requests lr
       JOIN users u ON lr.user_id = u.id
       WHERE lr.id = ?`
    )
    .get(reqId) as Record<string, unknown> | undefined;

  if (!existing) {
    return res.status(404).json({ error: 'Loading request not found.' });
  }

  const nextStatus = parsed.data.status;
  const reason = parsed.data.reason.trim();
  if ((nextStatus === 'on_hold' || nextStatus === 'rejected' || nextStatus === 'declined') && !reason) {
    return res.status(400).json({
      error: `Please provide a clear reason when marking a request as ${formatStatusLabel(nextStatus)}.`,
    });
  }

  const now = new Date().toISOString();
  const userId = Number(existing.user_id);
  const reference = String(existing.reference);
  const clientEmail = String(existing.client_email || '');
  const clientName = String(existing.client_name || 'Client');
  const nextAmountCents =
    parsed.data.approvedAmount !== undefined && (nextStatus === 'approved' || nextStatus === 'successful')
      ? Math.round(parsed.data.approvedAmount * 100)
      : Number(existing.amount);
  const amountDollars = formatWholeOrCentsFee(nextAmountCents);

  db.exec('BEGIN IMMEDIATE');
  db.prepare(
    `UPDATE loading_requests
     SET status = ?, amount = ?, hold_reason = ?, reviewed_by = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextStatus, nextAmountCents, reason || null, req.adminUser!.email, now, reqId);

  db.prepare(
    `UPDATE transactions
     SET status = ?, amount = ?, hold_reason = ?, updated_at = ?
     WHERE reference = ?`
  ).run(nextStatus, nextAmountCents, reason || null, now, reference);

  let notifTitle = `Fund Request ${formatStatusLabel(nextStatus)}`;
  let notifMessage = `Your fund request ${reference} (${amountDollars}) is now ${formatStatusLabel(nextStatus)}.`;
  let notifCat = 'loading';
  if (nextStatus === 'successful') {
    notifTitle = `${amountDollars} Credited to Your Balance`;
    notifMessage = `${amountDollars} has been credited to your account balance (Ref: ${reference}). Email confirmation sent to ${clientEmail}.`;
    notifCat = 'loading_email';
  } else if (nextStatus === 'approved') {
    notifTitle = `Fund Request Accepted & Approved — ${amountDollars}`;
    notifMessage = `Your fund request ${reference} for ${amountDollars} has been accepted and approved by the administrator and is ready for crediting.`;
  } else if (nextStatus === 'processing') {
    notifTitle = 'Fund Request Processing';
    notifMessage = `Your fund request ${reference} for ${amountDollars} is currently processing.`;
  } else if (nextStatus === 'on_hold') {
    notifTitle = 'Fund Request On Hold';
    notifMessage = `Your fund request ${reference} (${amountDollars}) was placed on hold. Reason: ${reason}`;
  } else if (nextStatus === 'declined') {
    notifTitle = 'Fund Request Declined';
    notifMessage = `Your fund request ${reference} (${amountDollars}) was declined by the administrator. Reason: ${reason}`;
  } else if (nextStatus === 'rejected') {
    notifTitle = 'Fund Request Rejected';
    notifMessage = `Your fund request ${reference} (${amountDollars}) was rejected. Reason: ${reason}`;
  }

  createNotification(userId, notifTitle, notifMessage, notifCat);
  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    `LOADING_${nextStatus.toUpperCase()}`,
    userId,
    `Set fund request ${reference} (${amountDollars}) for ${clientName} to ${nextStatus}${
      reason ? ` — Reason: ${reason}` : ''
    }`
  );
  db.exec('COMMIT');

  let emailDelivered = false;
  if (nextStatus === 'successful' && clientEmail) {
    const balances = calculateUserBalances(userId);
    const targetAcct = existing.target_account ? String(existing.target_account) : '';
    const acctLabel =
      targetAcct === 'bitcoin'
        ? 'Bitcoin Account'
        : targetAcct === 'transfer'
          ? 'Cash App'
          : 'Dollar Account';
    emailDelivered = await trySendCashAppLoadEmail({
      toEmail: clientEmail,
      clientName,
      amountFormatted: amountDollars,
      accountLabel: acctLabel,
      destination: String(existing.cash_tag || existing.payment_reference || acctLabel),
      reference,
      availableBalanceFormatted: formatWholeOrCentsFee(balances.availableBalance),
    });
  }

  notifyClientSocket(userId, 'client:sync', { type: 'loading:updated', reference, status: nextStatus });
  notifyAdminSockets('admin:sync', { type: 'loading:updated', reference, status: nextStatus });

  return res.json({
    ok: true,
    emailSentTo: nextStatus === 'successful' ? clientEmail : undefined,
    emailDelivered: nextStatus === 'successful' ? emailDelivered : undefined,
  });
});

app.get('/api/admin/withdrawal-requests', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT wr.*, u.full_name AS client_name, u.client_code, u.email AS client_email, u.phone AS client_phone
       FROM withdrawal_requests wr
       JOIN users u ON wr.user_id = u.id
       ORDER BY wr.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return res.json({ withdrawalRequests: rows.map(mapWithdrawalRow) });
});

app.post('/api/admin/withdrawal-requests/:id/status', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const reqId = Number(req.params.id);
  const parsed = statusChangeSchema.safeParse(req.body);
  if (!Number.isInteger(reqId) || reqId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid status update.' });
  }

  const existing = db
    .prepare(
      `SELECT wr.*, u.full_name AS client_name
       FROM withdrawal_requests wr
       JOIN users u ON wr.user_id = u.id
       WHERE wr.id = ?`
    )
    .get(reqId) as Record<string, unknown> | undefined;

  if (!existing) {
    return res.status(404).json({ error: 'Withdrawal request not found.' });
  }

  const nextStatus = parsed.data.status;
  const reason = parsed.data.reason.trim();
  if ((nextStatus === 'on_hold' || nextStatus === 'rejected' || nextStatus === 'declined') && !reason) {
    return res.status(400).json({
      error: `Please provide a clear explanation when marking a withdrawal as ${formatStatusLabel(nextStatus)}.`,
    });
  }

  const now = new Date().toISOString();
  const userId = Number(existing.user_id);
  const reference = String(existing.reference);
  const amountDollars = formatWholeOrCentsFee(Number(existing.amount));

  db.exec('BEGIN IMMEDIATE');
  db.prepare(
    `UPDATE withdrawal_requests
     SET status = ?, hold_reason = ?, reviewed_by = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextStatus, reason || null, req.adminUser!.email, now, reqId);

  db.prepare(
    `UPDATE transactions
     SET status = ?, hold_reason = ?, updated_at = ?
     WHERE reference = ?`
  ).run(nextStatus, reason || null, now, reference);

  let notifTitle = `Withdrawal ${formatStatusLabel(nextStatus)}`;
  let notifMessage = `Your withdrawal request ${reference} (${amountDollars}) is now ${formatStatusLabel(nextStatus)}.`;
  if (nextStatus === 'successful') {
    notifTitle = `${amountDollars} Payout Credited`;
    notifMessage = `Your payout of ${amountDollars} (${reference}) via ${String(existing.payout_method)} has been credited and verified.`;
  } else if (nextStatus === 'approved') {
    notifTitle = 'Withdrawal Approved';
    notifMessage = `Your withdrawal request ${reference} (${amountDollars}) has been approved and is awaiting final release.`;
  } else if (nextStatus === 'processing') {
    notifTitle = 'Withdrawal Processing';
    notifMessage = `Your withdrawal request ${reference} (${amountDollars}) is currently being processed.`;
  } else if (nextStatus === 'on_hold') {
    notifTitle = 'Withdrawal Placed On Hold';
    notifMessage = `Your withdrawal ${reference} (${amountDollars}) has been placed on hold. Explanation: ${reason}`;
  } else if (nextStatus === 'declined') {
    notifTitle = 'Withdrawal Declined';
    notifMessage = `Your withdrawal ${reference} (${amountDollars}) was declined and reserved funds were returned to your available balance. Reason: ${reason}`;
  } else if (nextStatus === 'rejected') {
    notifTitle = 'Withdrawal Rejected';
    notifMessage = `Your withdrawal ${reference} (${amountDollars}) was rejected and reserved funds were returned to your available balance. Reason: ${reason}`;
  }

  createNotification(userId, notifTitle, notifMessage, 'withdrawal');
  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    `WITHDRAWAL_${nextStatus.toUpperCase()}`,
    userId,
    `Set withdrawal ${reference} (${amountDollars}) for ${String(existing.client_name)} to ${nextStatus}${
      reason ? ` — Reason: ${reason}` : ''
    }`
  );
  db.exec('COMMIT');

  notifyClientSocket(userId, 'client:sync', { type: 'withdrawal:updated', reference, status: nextStatus });
  notifyAdminSockets('admin:sync', { type: 'withdrawal:updated', reference, status: nextStatus });

  return res.json({ ok: true });
});

const withdrawalReasonSchema = z.object({
  reason: z.string().trim().min(2, 'Please provide a clear reason (at least 2 characters).').max(300),
});

app.patch('/api/admin/withdrawal-requests/:id/reason', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const reqId = Number(req.params.id);
  const parsed = withdrawalReasonSchema.safeParse(req.body);
  if (!Number.isInteger(reqId) || reqId <= 0 || !parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Please enter a valid reason.' });
  }

  const existing = db
    .prepare(
      `SELECT wr.*, u.full_name AS client_name
       FROM withdrawal_requests wr
       JOIN users u ON wr.user_id = u.id
       WHERE wr.id = ?`
    )
    .get(reqId) as Record<string, unknown> | undefined;

  if (!existing) {
    return res.status(404).json({ error: 'Withdrawal request not found.' });
  }

  const reason = parsed.data.reason.trim();
  const now = new Date().toISOString();
  const userId = Number(existing.user_id);
  const reference = String(existing.reference);
  const status = String(existing.status) as RequestStatus;
  const amountDollars = (Number(existing.amount) / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });

  db.exec('BEGIN IMMEDIATE');
  db.prepare(
    `UPDATE withdrawal_requests
     SET hold_reason = ?, reviewed_by = ?, updated_at = ?
     WHERE id = ?`
  ).run(reason, req.adminUser!.email, now, reqId);

  db.prepare(
    `UPDATE transactions
     SET hold_reason = ?, updated_at = ?
     WHERE reference = ?`
  ).run(reason, now, reference);

  createNotification(
    userId,
    status === 'rejected' ? 'Withdrawal Failed Reason Updated' : 'Withdrawal Reason Updated',
    `Your ${formatStatusLabel(status)} withdrawal ${reference} (${amountDollars}) reason was updated: ${reason}`,
    'withdrawal'
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'WITHDRAWAL_REASON_UPDATED',
    userId,
    `Updated ${formatStatusLabel(status)} reason for withdrawal ${reference} (${String(existing.client_name)}): ${reason}`
  );
  db.exec('COMMIT');

  notifyClientSocket(userId, 'client:sync', { type: 'withdrawal:updated', reference, status });
  notifyAdminSockets('admin:sync', { type: 'withdrawal:updated', reference, status });

  return res.json({ ok: true, holdReason: reason });
});

app.get('/api/admin/transactions', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT t.*, u.full_name AS client_name, u.client_code, u.email AS client_email
       FROM transactions t
       JOIN users u ON t.user_id = u.id
       ORDER BY t.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return res.json({ transactions: rows.map(mapTransactionRow) });
});

const adminSendNotificationSchema = z.object({
  target: z.enum(['all', 'user']),
  userId: z.number().int().positive().optional(),
  title: z.string().trim().min(2, 'Title is required.').max(120),
  message: z.string().trim().min(3, 'Message is required.').max(800),
});

app.post('/api/admin/notifications/send', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const parsed = adminSendNotificationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid notification payload.' });
  }

  const { target, userId, title, message } = parsed.data;
  if (target === 'user') {
    if (!userId) {
      return res.status(400).json({ error: 'Please select a target client.' });
    }
    const client = getClientById(userId);
    if (!client) {
      return res.status(404).json({ error: 'Client not found.' });
    }
    createNotification(userId, title, message, 'admin_message');
    recordAdminAction(
      req.adminUser!.id,
      req.adminUser!.email,
      'NOTIFICATION_SENT',
      userId,
      `Sent message "${title}" to ${client.fullName}`
    );
    notifyClientSocket(userId, 'client:sync', { type: 'notification:new' });
    return res.json({ sentCount: 1 });
  }

  const allUsers = db.prepare(`SELECT id FROM users`).all() as Array<{ id: number }>;
  db.exec('BEGIN IMMEDIATE');
  for (const row of allUsers) {
    createNotification(Number(row.id), title, message, 'announcement');
  }
  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'ANNOUNCEMENT_BROADCAST',
    null,
    `Broadcast "${title}" to ${allUsers.length} clients`
  );
  db.exec('COMMIT');

  broadcastAllClients('client:sync', { type: 'notification:new' });
  return res.json({ sentCount: allUsers.length });
});

app.get('/api/admin/recovery-requests', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT pr.*, u.full_name AS client_name, u.client_code
       FROM password_recovery_requests pr
       JOIN users u ON pr.user_id = u.id
       ORDER BY pr.updated_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return res.json({
    recoveryRequests: rows.map((row) => ({
      id: Number(row.id),
      userId: Number(row.user_id),
      clientName: String(row.client_name),
      clientCode: String(row.client_code),
      email: String(row.email),
      status: String(row.status),
      dispatchedBy: row.dispatched_by ? String(row.dispatched_by) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    })),
  });
});

function issueAdminRecoveryCode(userId: number, adminId: number | null, adminEmail: string, recoveryRequestId?: number) {
  const client = getClientById(userId);
  if (!client) return null;

  const code = generateNumericCode(6);
  const codeHash = hashToken(code);
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 60 * 1000);
  const nowIso = now.toISOString();

  db.exec('BEGIN IMMEDIATE');
  db.prepare(`UPDATE password_reset_tokens SET used = 1 WHERE user_id = ? AND used = 0`).run(userId);
  db.prepare(
    `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, used, created_at)
     VALUES (?, ?, ?, 0, ?)`
  ).run(userId, codeHash, expires.toISOString(), nowIso);

  if (recoveryRequestId) {
    db.prepare(
      `UPDATE password_recovery_requests SET status = 'code_sent', dispatched_by = ?, updated_at = ? WHERE id = ?`
    ).run(adminEmail, nowIso, recoveryRequestId);
  } else {
    db.prepare(
      `INSERT INTO password_recovery_requests (user_id, email, status, dispatched_by, created_at, updated_at)
       VALUES (?, ?, 'code_sent', ?, ?, ?)`
    ).run(userId, client.email, adminEmail, nowIso, nowIso);
  }

  createNotification(
    userId,
    'Recovery Code Issued',
    `An administrator generated a 6-digit password recovery code for dispatch to ${client.email}.`,
    'security'
  );
  recordAdminAction(
    adminId,
    adminEmail,
    'RECOVERY_CODE_DISPATCHED',
    userId,
    `Issued 6-digit recovery code for ${client.fullName} (${client.email})`
  );
  db.exec('COMMIT');

  pendingAdminRecoveryCodes.set(client.email.toLowerCase(), {
    code,
    expiresAt: expires.getTime(),
  });
  notifyAdminSockets('admin:sync', { type: 'recovery:code_sent', userId });
  return {
    code,
    email: client.email,
    clientName: client.fullName,
    expiresAt: expires.toISOString(),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function trySendCashAppLoadEmail(params: {
  toEmail: string;
  clientName: string;
  amountFormatted: string;
  accountLabel: string;
  destination: string;
  reference: string;
  availableBalanceFormatted: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !fromEmail) return false;
  try {
    const safeName = escapeHtml(params.clientName);
    const safeAmount = escapeHtml(params.amountFormatted);
    const safeAccount = escapeHtml(params.accountLabel);
    const safeDest = escapeHtml(params.destination);
    const safeRef = escapeHtml(params.reference);
    const safeAvail = escapeHtml(params.availableBalanceFormatted);
    const html = `
      <div style="background:#0a0a0a;padding:32px 16px;font-family:Inter,Arial,sans-serif;color:#ffffff;">
        <div style="max-width:520px;margin:0 auto;background:#111111;border:1px solid #222222;border-radius:18px;padding:28px;">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:22px;">
            <div style="width:44px;height:44px;border-radius:12px;background:#00D632;color:#000000;font-size:24px;font-weight:800;line-height:44px;text-align:center;display:inline-block;">$</div>
            <div style="display:inline-block;vertical-align:middle;">
              <div style="font-size:16px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">CASH · Cash loading</div>
              <div style="font-size:12px;color:#00D632;font-weight:600;">Deposit Confirmation</div>
            </div>
          </div>
          <p style="font-size:14px;color:#e5e5e5;margin:0 0 12px;">Hello ${safeName},</p>
          <p style="font-size:14px;color:#00D632;font-weight:700;line-height:1.6;margin:0 0 20px;">
            ${safeAmount} has been credited to your account balance.
          </p>
          <div style="background:#171717;border:1px solid #262626;border-radius:14px;padding:18px;margin-bottom:20px;">
            <div style="font-size:12px;color:#a1a1a1;margin-bottom:4px;">Credited Amount</div>
            <div style="font-size:28px;font-weight:800;color:#00D632;margin-bottom:14px;">${safeAmount}</div>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <tr><td style="padding:5px 0;color:#a1a1a1;">Receiving Account</td><td style="padding:5px 0;color:#ffffff;text-align:right;font-weight:600;">${safeAccount}</td></tr>
              <tr><td style="padding:5px 0;color:#a1a1a1;">Destination</td><td style="padding:5px 0;color:#ffffff;text-align:right;font-family:monospace;">${safeDest}</td></tr>
              <tr><td style="padding:5px 0;color:#a1a1a1;">Reference</td><td style="padding:5px 0;color:#ffffff;text-align:right;font-family:monospace;">${safeRef}</td></tr>
              <tr><td style="padding:5px 0;color:#a1a1a1;">Account Balance</td><td style="padding:5px 0;color:#00D632;text-align:right;font-weight:700;">${safeAvail}</td></tr>
            </table>
          </div>
          <p style="font-size:12px;color:#737373;margin:0;">
            Sign in to your CASH portal anytime to review your balance and transaction history.
          </p>
        </div>
      </div>
    `;
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.toEmail],
        subject: `Cash App Credit: ${params.amountFormatted} has been credited to your account balance`,
        html,
        text: `Hello ${params.clientName},\n\n${params.amountFormatted} has been credited to your account balance (${params.accountLabel} · ${params.destination} · Ref ${params.reference}).\nAccount Balance: ${params.availableBalanceFormatted}\n`,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function trySendRecoveryEmail(toEmail: string, clientName: string, code: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !fromEmail) return false;
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: 'CASH Account Password Recovery Code',
        text: `Hello ${clientName},\n\nYour 6-digit CASH password recovery verification code is: ${code}\n\nEnter this code in the Recovery tab on CASH to reset your password. This code expires in 30 minutes.\n`,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function trySendRegistrationVerificationEmail(
  toEmail: string,
  clientName: string,
  code: string
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !fromEmail) return false;
  try {
    const safeName = escapeHtml(clientName);
    const safeEmail = escapeHtml(toEmail);
    const safeCode = escapeHtml(code);
    const html = `
      <div style="background:#0a0a0a;padding:32px 16px;font-family:Inter,Arial,sans-serif;color:#ffffff;">
        <div style="max-width:500px;margin:0 auto;background:#111111;border:1px solid #222222;border-radius:18px;padding:28px;">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;">
            <div style="width:44px;height:44px;border-radius:12px;background:#00D632;color:#000000;font-size:24px;font-weight:800;line-height:44px;text-align:center;display:inline-block;">$</div>
            <div style="display:inline-block;vertical-align:middle;">
              <div style="font-size:16px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">CASH · Cash loading</div>
              <div style="font-size:12px;color:#00D632;font-weight:600;">Account Email Verification</div>
            </div>
          </div>
          <p style="font-size:14px;color:#e5e5e5;margin:0 0 12px;">Hello ${safeName},</p>
          <p style="font-size:13px;color:#cccccc;line-height:1.6;margin:0 0 18px;">
            Paste this 6-digit verification code into the CASH sign-up verification field for <strong style="color:#ffffff;">${safeEmail}</strong> to open your account:
          </p>
          <div style="background:#171717;border:1px solid #00D632;border-radius:14px;padding:18px;text-align:center;margin-bottom:18px;">
            <div style="font-size:32px;font-weight:800;letter-spacing:8px;font-family:monospace;color:#00D632;">${safeCode}</div>
            <div style="font-size:11px;color:#f5b942;margin-top:8px;font-weight:600;">Expires in 1 minute (60 seconds)</div>
          </div>
          <p style="font-size:12px;color:#737373;margin:0;">
            If you did not request to open a CASH account, you can safely ignore this email.
          </p>
        </div>
      </div>
    `;
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: `Cash App Verification Code: ${code} (Expires in 1 minute)`,
        html,
        text: `Hello ${clientName},\n\nPaste this 6-digit CASH verification code to complete creating your account (${toEmail}): ${code}\n\nThis code expires in 1 minute.\n`,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function trySendChatRecordEmail(params: {
  toEmail: string;
  clientName: string;
  clientCode: string;
  availableBalanceFormatted: string;
  messages: ChatMessageRecord[];
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !fromEmail) return false;
  try {
    const safeName = escapeHtml(params.clientName);
    const safeEmail = escapeHtml(params.toEmail);
    const safeCode = escapeHtml(params.clientCode);
    const safeAvail = escapeHtml(params.availableBalanceFormatted);
    const rowsHtml = params.messages
      .map(
        (m) =>
          `<div style="padding:10px 12px;border-bottom:1px solid #222222;"><div style="font-size:11px;color:#00D632;font-weight:700;">${escapeHtml(m.senderName)} · ${escapeHtml(m.createdAt)}</div><div style="font-size:13px;color:#e5e5e5;margin-top:4px;">${escapeHtml(m.message)}</div></div>`
      )
      .join('');
    const html = `
      <div style="background:#0a0a0a;padding:32px 16px;font-family:Inter,Arial,sans-serif;color:#ffffff;">
        <div style="max-width:560px;margin:0 auto;background:#111111;border:1px solid #222222;border-radius:18px;padding:28px;">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;">
            <div style="width:44px;height:44px;border-radius:12px;background:#00D632;color:#000000;font-size:24px;font-weight:800;line-height:44px;text-align:center;display:inline-block;">$</div>
            <div style="display:inline-block;vertical-align:middle;">
              <div style="font-size:16px;font-weight:800;color:#ffffff;">CASH · Leo Support Record</div>
              <div style="font-size:12px;color:#00D632;font-weight:600;">Connected to ${safeEmail}</div>
            </div>
          </div>
          <p style="font-size:13px;color:#e5e5e5;margin:0 0 14px;">Hello ${safeName} (${safeCode}), here is your saved Leo support record. Available Balance: <strong style="color:#00D632;">${safeAvail}</strong>.</p>
          <div style="background:#171717;border:1px solid #262626;border-radius:12px;overflow:hidden;">${rowsHtml}</div>
        </div>
      </div>
    `;
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.toEmail],
        subject: `CASH Support Record with Leo (${params.clientCode})`,
        html,
        text: `Hello ${params.clientName},\n\nYour Leo live chat records are saved under ${params.toEmail} (Available Balance: ${params.availableBalanceFormatted}).\n\n` + params.messages.map((m) => `[${m.senderName}] ${m.message}`).join('\n'),
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

app.post('/api/admin/recovery-requests/:id/send-code', requireAdmin, mutationLimiter, async (req: AuthedAdminRequest, res) => {
  const reqId = Number(req.params.id);
  if (!Number.isInteger(reqId) || reqId <= 0) {
    return res.status(400).json({ error: 'Invalid recovery request ID.' });
  }
  const row = db
    .prepare(`SELECT id, user_id FROM password_recovery_requests WHERE id = ?`)
    .get(reqId) as { id: number; user_id: number } | undefined;
  if (!row) {
    return res.status(404).json({ error: 'Recovery request not found.' });
  }
  const result = issueAdminRecoveryCode(Number(row.user_id), req.adminUser!.id, req.adminUser!.email, reqId);
  if (!result) {
    return res.status(404).json({ error: 'Client account not found.' });
  }
  const emailDelivered = await trySendRecoveryEmail(result.email, result.clientName, result.code);
  return res.json({ ...result, emailDelivered });
});

app.post('/api/admin/clients/:id/recovery-code', requireAdmin, mutationLimiter, async (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid client ID.' });
  }
  const result = issueAdminRecoveryCode(userId, req.adminUser!.id, req.adminUser!.email);
  if (!result) {
    return res.status(404).json({ error: 'Client account not found.' });
  }
  const emailDelivered = await trySendRecoveryEmail(result.email, result.clientName, result.code);
  return res.json({ ...result, emailDelivered });
});

// ---------- ADMIN DEMO ACTIVITY MANAGEMENT ----------

const demoActivitySchema = z.object({
  clientName: z.string().trim().min(2, 'Client name is required.').max(80),
  cashTag: z.string().trim().max(40).optional().default(''),
  message: z.string().trim().min(4, 'Activity message is required.').max(220),
  avatarUrl: z.string().trim().optional(),
  avatarDataUrl: z.string().optional(),
  active: z.boolean().optional().default(true),
});

app.get('/api/admin/demo-activities', requireAdmin, (_req, res) => {
  return res.json({ activities: getDemoActivities(false) });
});

app.post('/api/admin/demo-activities', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const parsed = demoActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid demo activity payload.' });
  }

  let resolvedAvatar = '/src/assets/images/demo_client_david_1796140184345.jpg';
  if (parsed.data.avatarDataUrl) {
    const saved = saveValidatedAvatarDataUrl(parsed.data.avatarDataUrl, 'demo');
    if (!saved) {
      return res.status(400).json({ error: 'Uploaded image must be a valid PNG, JPEG, or WebP under 1.2MB.' });
    }
    resolvedAvatar = saved;
  } else if (
    parsed.data.avatarUrl &&
    (parsed.data.avatarUrl.startsWith('/src/assets/images/') ||
      parsed.data.avatarUrl.startsWith('/api/avatars/') ||
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(parsed.data.avatarUrl))
  ) {
    resolvedAvatar = parsed.data.avatarUrl;
  }

  const today = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  const maxRow = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM demo_activities`).get() as { m: number };

  db.prepare(
    `INSERT INTO demo_activities (client_name, cash_tag, avatar_url, message, activity_date, active, sort_order, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    parsed.data.clientName,
    parsed.data.cashTag,
    resolvedAvatar,
    parsed.data.message,
    today,
    parsed.data.active ? 1 : 0,
    Number(maxRow.m) + 1,
    nowIso
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'DEMO_ACTIVITY_CREATED',
    null,
    `Added daily demo activity for ${parsed.data.clientName}`
  );
  notifyAdminSockets('admin:sync', { type: 'demo:updated' });
  return res.status(201).json({ activities: getDemoActivities(false) });
});

app.patch('/api/admin/demo-activities/:id', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const id = Number(req.params.id);
  const parsed = demoActivitySchema.partial().safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid demo activity update.' });
  }

  const existing = db.prepare(`SELECT * FROM demo_activities WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Demo activity item not found.' });
  }

  let nextAvatar = String(existing.avatar_url);
  if (parsed.data.avatarDataUrl) {
    const saved = saveValidatedAvatarDataUrl(parsed.data.avatarDataUrl, 'demo');
    if (!saved) {
      return res.status(400).json({ error: 'Invalid uploaded image.' });
    }
    nextAvatar = saved;
  } else if (
    parsed.data.avatarUrl &&
    (parsed.data.avatarUrl.startsWith('/src/assets/images/') ||
      parsed.data.avatarUrl.startsWith('/api/avatars/') ||
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(parsed.data.avatarUrl))
  ) {
    nextAvatar = parsed.data.avatarUrl;
  }

  const today = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE demo_activities
     SET client_name = ?, cash_tag = ?, avatar_url = ?, message = ?, active = ?, activity_date = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    parsed.data.clientName ?? String(existing.client_name),
    parsed.data.cashTag !== undefined ? parsed.data.cashTag : String(existing.cash_tag || ''),
    nextAvatar,
    parsed.data.message ?? String(existing.message),
    parsed.data.active !== undefined ? (parsed.data.active ? 1 : 0) : Number(existing.active),
    today,
    nowIso,
    id
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'DEMO_ACTIVITY_UPDATED',
    null,
    `Updated daily demo activity #${id}`
  );
  notifyAdminSockets('admin:sync', { type: 'demo:updated' });
  return res.json({ activities: getDemoActivities(false) });
});

app.delete('/api/admin/demo-activities/:id', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid demo activity ID.' });
  }
  db.prepare(`DELETE FROM demo_activities WHERE id = ?`).run(id);
  recordAdminAction(req.adminUser!.id, req.adminUser!.email, 'DEMO_ACTIVITY_DELETED', null, `Deleted demo activity #${id}`);
  notifyAdminSockets('admin:sync', { type: 'demo:updated' });
  return res.json({ activities: getDemoActivities(false) });
});

app.post('/api/admin/demo-activities/refresh-daily', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  db.prepare(`UPDATE demo_activities SET activity_date = ?, updated_at = ?`).run(today, nowIso);
  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'DEMO_ACTIVITY_DAILY_REFRESH',
    null,
    `Refreshed daily demo activity feed for ${today}`
  );
  notifyAdminSockets('admin:sync', { type: 'demo:updated' });
  return res.json({ activities: getDemoActivities(false) });
});

// ---------- ADMIN SECURITY CONTROLS ----------

app.get('/api/admin/security-summary', requireAdmin, (_req, res) => {
  const nowIso = new Date().toISOString();
  const activeSessions = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sessions WHERE subject_type = 'admin' AND expires_at > ?`)
    .get(nowIso) as { cnt: number };
  const clientSessions = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sessions WHERE subject_type = 'client' AND expires_at > ?`)
    .get(nowIso) as { cnt: number };
  res.json({
    activeAdminSessions: Number(activeSessions.cnt),
    activeClientSessions: Number(clientSessions.cnt),
    lockoutsActive: Array.from(adminLockouts.values()).filter((v) => v.lockedUntil > Date.now()).length,
  });
});

app.post('/api/admin/sessions/revoke-all', requireAdmin, (req: AuthedAdminRequest, res) => {
  db.prepare(`DELETE FROM sessions WHERE subject_type = 'admin' AND token_hash != ?`).run(req.sessionTokenHash || '');
  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'ADMIN_SESSIONS_REVOKED',
    null,
    'Revoked all other active administrator sessions'
  );
  return res.json({ message: 'All other administrator sessions have been signed out.' });
});

app.get('/api/admin/audit-logs', requireAdmin, (_req, res) => {
  return res.json({ logs: getRecentAdminLogs(150) });
});

app.post('/api/admin/settings/password', requireAdmin, (req: AuthedAdminRequest, res) => {
  const { envPass } = getEnvAdminCredentials();
  if (envPass.length > 0) {
    return res.status(400).json({
      error: 'Admin password is managed by environment configuration (ADMIN_PASSWORD).',
    });
  }

  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
  }

  const adminId = req.adminUser!.id;
  if (!adminId) {
    return res.status(400).json({ error: 'Unable to resolve admin record.' });
  }

  const adminRow = db
    .prepare(`SELECT password_hash FROM admin_users WHERE id = ?`)
    .get(adminId) as { password_hash: string } | undefined;

  if (!adminRow || !verifyPassword(parsed.data.currentPassword, adminRow.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const newHash = hashPassword(parsed.data.newPassword);
  db.prepare(`UPDATE admin_users SET password_hash = ? WHERE id = ?`).run(newHash, adminId);
  recordAdminAction(adminId, req.adminUser!.email, 'ADMIN_PASSWORD_CHANGED', null, 'Administrator rotated login password');

  return res.json({ message: 'Administrator password updated successfully.' });
});

app.get('/api/admin/fee-settings', requireAdmin, (_req, res) => {
  return res.json({ feeSettings: getPlatformFeeSettings() });
});

const feeSettingsSchema = z.object({
  withdrawalFeeUsd: z.number().finite().min(0, 'Withdrawal fee cannot be negative.').max(100000),
  feeBitcoinWallet: z.string().trim().max(160).optional().default(''),
  feeGiftCardInstructions: z.string().trim().max(400).optional().default(''),
  adminContactEmail: z.string().trim().max(160).optional().default(''),
  adminContactHandle: z.string().trim().max(120).optional().default(''),
  adminContactNote: z.string().trim().max(400).optional().default(''),
});

app.patch('/api/admin/fee-settings', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const parsed = feeSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid fee settings.' });
  }

  const feeCents = Math.round(parsed.data.withdrawalFeeUsd * 100);
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE platform_settings
     SET withdrawal_fee_cents = ?,
         fee_bitcoin_wallet = ?,
         fee_gift_card_instructions = ?,
         admin_contact_email = ?,
         admin_contact_handle = ?,
         admin_contact_note = ?,
         updated_at = ?
     WHERE id = 1`
  ).run(
    feeCents,
    parsed.data.feeBitcoinWallet,
    parsed.data.feeGiftCardInstructions,
    parsed.data.adminContactEmail,
    parsed.data.adminContactHandle,
    parsed.data.adminContactNote,
    now
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'FEE_SETTINGS_UPDATED',
    null,
    `Updated withdrawal fee to ${formatWholeOrCentsFee(feeCents)}${parsed.data.feeBitcoinWallet ? ` and BTC wallet` : ''}`
  );

  broadcastAllClients('client:sync', { type: 'fee_settings:updated' });
  notifyAdminSockets('admin:sync', { type: 'fee_settings:updated' });

  return res.json({ feeSettings: getPlatformFeeSettings() });
});

app.get('/api/admin/fee-payments', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT fp.*, u.full_name AS client_name, u.client_code, u.email AS client_email
       FROM withdrawal_fee_payments fp
       JOIN users u ON fp.user_id = u.id
       ORDER BY fp.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return res.json({ feePayments: rows.map(mapFeePaymentRow) });
});

const feePaymentStatusSchema = z.object({
  status: z.enum(['verified', 'rejected']),
  adminNote: z.string().trim().max(300).optional().default(''),
});

app.post('/api/admin/fee-payments/:id/status', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const paymentId = Number(req.params.id);
  const parsed = feePaymentStatusSchema.safeParse(req.body);
  if (!Number.isInteger(paymentId) || paymentId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid fee payment status update.' });
  }

  const existing = db
    .prepare(
      `SELECT fp.*, u.full_name AS client_name
       FROM withdrawal_fee_payments fp
       JOIN users u ON fp.user_id = u.id
       WHERE fp.id = ?`
    )
    .get(paymentId) as Record<string, unknown> | undefined;

  if (!existing) {
    return res.status(404).json({ error: 'Fee payment record not found.' });
  }

  const now = new Date().toISOString();
  const userId = Number(existing.user_id);
  const feeLabel = formatWholeOrCentsFee(Number(existing.amount_cents));
  const methodLabel =
    String(existing.payment_method) === 'cash_app'
      ? 'Cash App'
      : String(existing.payment_method) === 'bitcoin'
        ? 'Bitcoin'
        : 'Gift Card';
  const note = parsed.data.adminNote.trim() || null;

  db.prepare(
    `UPDATE withdrawal_fee_payments
     SET status = ?, admin_note = ?, updated_at = ?
     WHERE id = ?`
  ).run(parsed.data.status, note, now, paymentId);

  createNotification(
    userId,
    parsed.data.status === 'verified' ? 'Withdrawal Fee Payment Verified' : 'Withdrawal Fee Payment Failed',
    parsed.data.status === 'verified'
      ? `Your ${methodLabel} withdrawal fee payment of ${feeLabel} has been verified.${note ? ` Note: ${note}` : ''}`
      : `Your ${methodLabel} withdrawal fee payment of ${feeLabel} failed verification.${note ? ` Reason: ${note}` : ' Please submit an updated payment option.'}`,
    'withdrawal'
  );

  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    `FEE_PAYMENT_${parsed.data.status === 'rejected' ? 'FAILED' : 'VERIFIED'}`,
    userId,
    `${parsed.data.status === 'verified' ? 'Verified' : 'Marked Failed'} ${methodLabel} withdrawal fee (${feeLabel}) for ${String(existing.client_name)}`
  );

  notifyClientSocket(userId, 'client:sync', { type: 'fee_payment:updated', status: parsed.data.status });
  notifyAdminSockets('admin:sync', { type: 'fee_payment:updated', paymentId });

  return res.json({ ok: true });
});

app.get('/api/admin/contact-inquiries', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT ci.*, u.full_name AS client_name, u.client_code, u.email AS client_email
       FROM admin_contact_inquiries ci
       JOIN users u ON ci.user_id = u.id
       ORDER BY ci.created_at DESC LIMIT 100`
    )
    .all() as Array<Record<string, unknown>>;

  return res.json({ inquiries: rows.map(mapContactInquiryRow) });
});

app.get('/api/admin/chats', requireAdmin, (_req, res) => {
  return res.json({ threads: getAdminChatThreads() });
});

app.get('/api/admin/chats/:userId', requireAdmin, (req, res) => {
  const userId = Number(req.params.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid client ID.' });
  }
  const client = getClientById(userId);
  if (!client) {
    return res.status(404).json({ error: 'Client not found.' });
  }
  db.prepare(`UPDATE chat_messages SET read_by_admin = 1 WHERE user_id = ? AND read_by_admin = 0`).run(userId);
  return res.json({
    client,
    messages: getClientChatMessages(userId),
    threadState: getClientChatThreadState(userId),
    threads: getAdminChatThreads(),
  });
});

const adminChatReplySchema = z.object({
  message: z.string().trim().min(1, 'Reply message cannot be empty.').max(1500),
});

app.post('/api/admin/chats/:userId/reply', requireAdmin, mutationLimiter, (req: AuthedAdminRequest, res) => {
  const userId = Number(req.params.userId);
  const parsed = adminChatReplySchema.safeParse(req.body);
  if (!Number.isInteger(userId) || userId <= 0 || !parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Invalid reply payload.' });
  }
  const client = getClientById(userId);
  if (!client) {
    return res.status(404).json({ error: 'Client not found.' });
  }

  const now = new Date().toISOString();
  const agentName = req.adminUser!.email && req.adminUser!.email !== 'Administrator' ? `${req.adminUser!.email} (Agent)` : 'Human Support Agent';

  db.exec('BEGIN IMMEDIATE');
  db.prepare(`UPDATE chat_messages SET read_by_admin = 1 WHERE user_id = ?`).run(userId);
  upsertChatThread(userId, true, 'Connected with Human Support Agent', client.email);
  db.prepare(
    `INSERT INTO chat_messages (user_id, client_email, sender_role, sender_name, message, escalated, read_by_admin, read_by_client, created_at)
     VALUES (?, ?, 'admin', ?, ?, 1, 1, 0, ?)`
  ).run(userId, client.email, agentName, parsed.data.message, now);

  createNotification(
    userId,
    'Human Support Agent Replied',
    `${agentName}: ${parsed.data.message.slice(0, 180)}`,
    'chat'
  );
  recordAdminAction(
    req.adminUser!.id,
    req.adminUser!.email,
    'ADMIN_CHAT_REPLY',
    userId,
    `Replied to ${client.fullName} (${client.clientCode}) in Live Chat`
  );
  db.exec('COMMIT');

  notifyClientSocket(userId, 'client:sync', { type: 'chat:reply' });
  notifyAdminSockets('admin:sync', { type: 'chat:replied', userId });

  return res.status(201).json({
    messages: getClientChatMessages(userId),
    threadState: getClientChatThreadState(userId),
    threads: getAdminChatThreads(),
  });
});

// ---------- ADMIN GLOBAL SYNC & SNAPSHOT TRANSFER ----------

app.get('/api/admin/global-sync', requireAdmin, async (_req, res) => {
  try {
    const diagnostics = await getSupabaseSyncDiagnostics(db);
    return res.json({
      ...diagnostics,
      runtime: isServerlessRuntime ? 'serverless' : 'server',
      schemaSql: SUPABASE_SCHEMA_SQL,
    });
  } catch (err) {
    console.error('Global sync diagnostics error:', err);
    return res.status(500).json({ error: 'Unable to check global sync status.' });
  }
});

app.post('/api/admin/global-sync/push', requireAdmin, mutationLimiter, async (req: AuthedAdminRequest, res) => {
  try {
    const result = await forcePushLocalToSupabase(db);
    recordAdminAction(
      req.adminUser!.id,
      req.adminUser!.email,
      'GLOBAL_SUPABASE_SYNC_PUSH',
      null,
      result.ok
        ? 'Pushed local records to global Supabase database'
        : `Global push completed with warnings: ${result.warnings.join('; ') || 'Not configured'}`
    );
    return res.json({
      ...result,
      runtime: isServerlessRuntime ? 'serverless' : 'server',
    });
  } catch (err) {
    console.error('Global sync push error:', err);
    return res.status(500).json({ error: 'Unable to push local records to Supabase.' });
  }
});

app.get('/api/admin/global-sync/snapshot', requireAdmin, (_req, res) => {
  const users = db.prepare(`SELECT * FROM users ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const transactions = db.prepare(`SELECT * FROM transactions ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const loadingRequests = db.prepare(`SELECT * FROM loading_requests ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const withdrawalRequests = db.prepare(`SELECT * FROM withdrawal_requests ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const notifications = db.prepare(`SELECT * FROM notifications ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const accountNotes = db.prepare(`SELECT * FROM account_notes ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const feePayments = db.prepare(`SELECT * FROM withdrawal_fee_payments ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const contactInquiries = db.prepare(`SELECT * FROM admin_contact_inquiries ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const chatThreads = db.prepare(`SELECT * FROM chat_threads ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const chatMessages = db.prepare(`SELECT * FROM chat_messages ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const demoActivities = db.prepare(`SELECT * FROM demo_activities ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const platformSettings = db.prepare(`SELECT * FROM platform_settings WHERE id = 1`).get() as Record<string, unknown> | undefined;

  return res.json({
    version: 1,
    exportedAt: new Date().toISOString(),
    users,
    transactions,
    loadingRequests,
    withdrawalRequests,
    notifications,
    accountNotes,
    feePayments,
    contactInquiries,
    chatThreads,
    chatMessages,
    demoActivities,
    platformSettings: platformSettings || null,
  });
});

const snapshotImportSchema = z.object({
  version: z.number().int().optional(),
  users: z.array(z.record(z.string(), z.unknown())).max(5000),
  transactions: z.array(z.record(z.string(), z.unknown())).max(20000).optional().default([]),
  loadingRequests: z.array(z.record(z.string(), z.unknown())).max(20000).optional().default([]),
  withdrawalRequests: z.array(z.record(z.string(), z.unknown())).max(20000).optional().default([]),
  notifications: z.array(z.record(z.string(), z.unknown())).max(50000).optional().default([]),
  accountNotes: z.array(z.record(z.string(), z.unknown())).max(10000).optional().default([]),
  feePayments: z.array(z.record(z.string(), z.unknown())).max(10000).optional().default([]),
  contactInquiries: z.array(z.record(z.string(), z.unknown())).max(10000).optional().default([]),
  chatThreads: z.array(z.record(z.string(), z.unknown())).max(5000).optional().default([]),
  chatMessages: z.array(z.record(z.string(), z.unknown())).max(50000).optional().default([]),
  demoActivities: z.array(z.record(z.string(), z.unknown())).max(500).optional().default([]),
  platformSettings: z.record(z.string(), z.unknown()).nullable().optional(),
});

app.post('/api/admin/global-sync/import', requireAdmin, mutationLimiter, async (req: AuthedAdminRequest, res) => {
  const parsed = snapshotImportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid snapshot file format.' });
  }

  const snap = parsed.data;
  const userIdMap = new Map<number, number>();
  let importedClients = 0;
  let updatedClients = 0;
  let importedTransactions = 0;
  let importedLoadingRequests = 0;
  let importedWithdrawalRequests = 0;

  try {
    db.exec('BEGIN IMMEDIATE');

    for (const rawUser of snap.users) {
      const oldId = Number(rawUser.id);
      const email = String(rawUser.email || '').trim().toLowerCase();
      if (!email) continue;

      const existing = db
        .prepare(`SELECT id FROM users WHERE LOWER(email) = ?`)
        .get(email) as { id: number } | undefined;

      if (existing) {
        const targetId = Number(existing.id);
        userIdMap.set(oldId, targetId);
        db.prepare(
          `UPDATE users
           SET cash_tag = CASE WHEN cash_tag = '' THEN ? ELSE cash_tag END,
               dollar_account = CASE WHEN dollar_account = '' THEN ? ELSE dollar_account END,
               bitcoin_account = CASE WHEN bitcoin_account = '' THEN ? ELSE bitcoin_account END,
               transfer_account = CASE WHEN transfer_account = '' THEN ? ELSE transfer_account END,
               avatar_url = COALESCE(avatar_url, ?)
           WHERE id = ?`
        ).run(
          String(rawUser.cash_tag || ''),
          String(rawUser.dollar_account || ''),
          String(rawUser.bitcoin_account || ''),
          String(rawUser.transfer_account || ''),
          rawUser.avatar_url ? String(rawUser.avatar_url) : null,
          targetId
        );
        updatedClients += 1;
      } else {
        let clientCode = String(rawUser.client_code || `CL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`);
        const codeTaken = db.prepare(`SELECT id FROM users WHERE client_code = ?`).get(clientCode);
        if (codeTaken) {
          clientCode = `CL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        }
        const inserted = db
          .prepare(
            `INSERT INTO users (
               client_code, full_name, email, phone, country, country_code, cash_tag, password_hash,
               account_status, avatar_url, notify_email, notify_in_app, notify_security,
               dollar_account, bitcoin_account, transfer_account, preferred_payout_account,
               payout_choice_requested, payout_choice_prompt, payout_choice_updated_at, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             RETURNING id`
          )
          .get(
            clientCode,
            String(rawUser.full_name || 'Client'),
            email,
            String(rawUser.phone || ''),
            String(rawUser.country || 'United States'),
            String(rawUser.country_code || '+1'),
            String(rawUser.cash_tag || ''),
            String(rawUser.password_hash || hashPassword(crypto.randomBytes(12).toString('hex'))),
            String(rawUser.account_status || 'active'),
            rawUser.avatar_url ? String(rawUser.avatar_url) : null,
            rawUser.notify_email ? 1 : 0,
            rawUser.notify_in_app ? 1 : 0,
            rawUser.notify_security ? 1 : 0,
            String(rawUser.dollar_account || ''),
            String(rawUser.bitcoin_account || ''),
            String(rawUser.transfer_account || ''),
            rawUser.preferred_payout_account ? String(rawUser.preferred_payout_account) : null,
            rawUser.payout_choice_requested ? 1 : 0,
            rawUser.payout_choice_prompt ? String(rawUser.payout_choice_prompt) : null,
            rawUser.payout_choice_updated_at ? String(rawUser.payout_choice_updated_at) : null,
            String(rawUser.created_at || new Date().toISOString())
          ) as { id: number };
        userIdMap.set(oldId, Number(inserted.id));
        importedClients += 1;
      }
    }

    for (const tx of snap.transactions) {
      const targetUserId = userIdMap.get(Number(tx.user_id));
      const ref = String(tx.reference || '').trim();
      if (!targetUserId || !ref) continue;
      const exists = db.prepare(`SELECT id FROM transactions WHERE reference = ?`).get(ref);
      if (exists) continue;
      db.prepare(
        `INSERT INTO transactions (
           user_id, transaction_type, channel, target_account, amount, status, reference,
           description, hold_reason, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        targetUserId,
        String(tx.transaction_type || 'funds_loaded'),
        String(tx.channel || 'Cash loading'),
        tx.target_account ? String(tx.target_account) : null,
        Number(tx.amount) || 0,
        String(tx.status || 'pending'),
        ref,
        tx.description ? String(tx.description) : null,
        tx.hold_reason ? String(tx.hold_reason) : null,
        String(tx.created_at || new Date().toISOString()),
        String(tx.updated_at || new Date().toISOString())
      );
      importedTransactions += 1;
    }

    for (const lr of snap.loadingRequests) {
      const targetUserId = userIdMap.get(Number(lr.user_id));
      const ref = String(lr.reference || '').trim();
      if (!targetUserId || !ref) continue;
      const exists = db.prepare(`SELECT id FROM loading_requests WHERE reference = ?`).get(ref);
      if (exists) continue;
      db.prepare(
        `INSERT INTO loading_requests (
           user_id, amount, cash_tag, payment_reference, target_account, reference,
           status, description, hold_reason, reviewed_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        targetUserId,
        Number(lr.amount) || 0,
        lr.cash_tag ? String(lr.cash_tag) : null,
        lr.payment_reference ? String(lr.payment_reference) : null,
        lr.target_account ? String(lr.target_account) : null,
        ref,
        String(lr.status || 'pending'),
        lr.description ? String(lr.description) : null,
        lr.hold_reason ? String(lr.hold_reason) : null,
        lr.reviewed_by ? String(lr.reviewed_by) : null,
        String(lr.created_at || new Date().toISOString()),
        String(lr.updated_at || new Date().toISOString())
      );
      importedLoadingRequests += 1;
    }

    for (const wr of snap.withdrawalRequests) {
      const targetUserId = userIdMap.get(Number(wr.user_id));
      const ref = String(wr.reference || '').trim();
      if (!targetUserId || !ref) continue;
      const exists = db.prepare(`SELECT id FROM withdrawal_requests WHERE reference = ?`).get(ref);
      if (exists) continue;
      db.prepare(
        `INSERT INTO withdrawal_requests (
           user_id, amount, payout_method, payout_details, reference, status, hold_reason,
           reviewed_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        targetUserId,
        Number(wr.amount) || 0,
        String(wr.payout_method || 'Cash App'),
        String(wr.payout_details || ''),
        ref,
        String(wr.status || 'pending'),
        wr.hold_reason ? String(wr.hold_reason) : null,
        wr.reviewed_by ? String(wr.reviewed_by) : null,
        String(wr.created_at || new Date().toISOString()),
        String(wr.updated_at || new Date().toISOString())
      );
      importedWithdrawalRequests += 1;
    }

    for (const n of snap.notifications) {
      const targetUserId = userIdMap.get(Number(n.user_id));
      if (!targetUserId) continue;
      const title = String(n.title || '');
      const createdAt = String(n.created_at || new Date().toISOString());
      const exists = db
        .prepare(`SELECT id FROM notifications WHERE user_id = ? AND title = ? AND created_at = ?`)
        .get(targetUserId, title, createdAt);
      if (exists) continue;
      db.prepare(
        `INSERT INTO notifications (user_id, title, message, category, read_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        targetUserId,
        title,
        String(n.message || ''),
        String(n.category || 'general'),
        n.read_status ? 1 : 0,
        createdAt
      );
    }

    for (const fp of snap.feePayments) {
      const targetUserId = userIdMap.get(Number(fp.user_id));
      if (!targetUserId) continue;
      const createdAt = String(fp.created_at || new Date().toISOString());
      const exists = db
        .prepare(`SELECT id FROM withdrawal_fee_payments WHERE user_id = ? AND created_at = ?`)
        .get(targetUserId, createdAt);
      if (exists) continue;
      db.prepare(
        `INSERT INTO withdrawal_fee_payments (
           user_id, withdrawal_request_id, amount_cents, payment_method, gift_card_brand,
           gift_card_image_url, payment_details, status, admin_note, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        targetUserId,
        fp.withdrawal_request_id !== null && fp.withdrawal_request_id !== undefined
          ? Number(fp.withdrawal_request_id)
          : null,
        Number(fp.amount_cents) || 25000,
        String(fp.payment_method || 'bitcoin'),
        fp.gift_card_brand ? String(fp.gift_card_brand) : null,
        fp.gift_card_image_url ? String(fp.gift_card_image_url) : null,
        String(fp.payment_details || ''),
        String(fp.status || 'pending'),
        fp.admin_note ? String(fp.admin_note) : null,
        createdAt,
        String(fp.updated_at || createdAt)
      );
    }

    for (const ct of snap.chatThreads) {
      const targetUserId = userIdMap.get(Number(ct.user_id));
      if (!targetUserId) continue;
      const exists = db.prepare(`SELECT id FROM chat_threads WHERE user_id = ?`).get(targetUserId);
      if (!exists) {
        db.prepare(
          `INSERT INTO chat_threads (user_id, client_email, escalated, escalation_reason, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(
          targetUserId,
          String(ct.client_email || ''),
          ct.escalated ? 1 : 0,
          ct.escalation_reason ? String(ct.escalation_reason) : null,
          String(ct.updated_at || new Date().toISOString())
        );
      }
    }

    for (const cm of snap.chatMessages) {
      const targetUserId = userIdMap.get(Number(cm.user_id));
      if (!targetUserId) continue;
      const createdAt = String(cm.created_at || new Date().toISOString());
      const message = String(cm.message || '');
      const exists = db
        .prepare(`SELECT id FROM chat_messages WHERE user_id = ? AND created_at = ? AND message = ?`)
        .get(targetUserId, createdAt, message);
      if (exists) continue;
      db.prepare(
        `INSERT INTO chat_messages (
           user_id, client_email, sender_role, sender_name, message, escalated,
           read_by_admin, read_by_client, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        targetUserId,
        String(cm.client_email || ''),
        String(cm.sender_role || 'client'),
        String(cm.sender_name || 'Client'),
        message,
        cm.escalated ? 1 : 0,
        cm.read_by_admin ? 1 : 0,
        cm.read_by_client ? 1 : 0,
        createdAt
      );
    }

    if (snap.platformSettings) {
      const ps = snap.platformSettings;
      db.prepare(
        `UPDATE platform_settings
         SET withdrawal_fee_cents = ?,
             fee_bitcoin_wallet = CASE WHEN fee_bitcoin_wallet = '' THEN ? ELSE fee_bitcoin_wallet END,
             admin_contact_email = CASE WHEN admin_contact_email = '' THEN ? ELSE admin_contact_email END,
             admin_contact_handle = CASE WHEN admin_contact_handle = '' THEN ? ELSE admin_contact_handle END,
             updated_at = ?
         WHERE id = 1`
      ).run(
        Number(ps.withdrawal_fee_cents) || 25000,
        String(ps.fee_bitcoin_wallet || ''),
        String(ps.admin_contact_email || ''),
        String(ps.admin_contact_handle || ''),
        new Date().toISOString()
      );
    }

    recordAdminAction(
      req.adminUser!.id,
      req.adminUser!.email,
      'GLOBAL_SNAPSHOT_IMPORTED',
      null,
      `Imported ${importedClients} new client(s), merged ${updatedClients}, ${importedTransactions} transaction(s)`
    );

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Snapshot import error:', err);
    return res.status(500).json({ error: 'Unable to import snapshot file cleanly.' });
  }

  const pushResult = await forcePushLocalToSupabase(db);
  broadcastAllClients('client:sync', { type: 'snapshot:imported' });
  notifyAdminSockets('admin:sync', { type: 'snapshot:imported' });

  return res.json({
    ok: true,
    importedClients,
    updatedClients,
    importedTransactions,
    importedLoadingRequests,
    importedWithdrawalRequests,
    supabaseSynced: pushResult.ok,
    warnings: pushResult.warnings,
    diagnostics: pushResult.diagnostics,
  });
});

// ---------- VITE / STATIC SERVING ----------

app.get('/api/health', async (_req, res) => {
  const supabase = await checkSupabaseHealth();
  res.json({ ok: true, runtime: isServerlessRuntime ? 'serverless' : 'server', supabase });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

app.get('/favicon.ico', (_req, res) => {
  const distFavicon = path.join(ROOT_DIR, 'dist', 'favicon.ico');
  if (fs.existsSync(distFavicon)) {
    return res.sendFile(distFavicon);
  }
  return res.status(204).end();
});

async function startServer() {
  await ensureBackendReady();
  const server = http.createServer(app);
  attachWebSocketServer(server);

  const distDir = path.resolve(ROOT_DIR, 'dist');
  const isProd = process.env.NODE_ENV !== 'development' && fs.existsSync(distDir);

  if (!isProd) {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      root: ROOT_DIR,
      server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CASH server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry && !isServerlessRuntime) {
  startServer().catch((err) => {
    console.error('Failed to start CASH server:', err);
    process.exit(1);
  });
}
