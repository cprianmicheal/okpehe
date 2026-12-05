import type { DatabaseSync } from 'node:sqlite';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

interface TableSpec {
  name: string;
  columns: readonly string[];
  boolCols?: readonly string[];
  pruneMissing?: boolean;
  naturalConflict?: string;
}

export const SYNC_TABLES: readonly TableSpec[] = [
  {
    name: 'admin_users',
    columns: ['id', 'email', 'password_hash', 'role', 'created_at'],
    pruneMissing: true,
    naturalConflict: 'email',
  },
  {
    name: 'users',
    columns: [
      'id',
      'client_code',
      'full_name',
      'email',
      'phone',
      'country',
      'country_code',
      'cash_tag',
      'password_hash',
      'account_status',
      'avatar_url',
      'notify_email',
      'notify_in_app',
      'notify_security',
      'dollar_account',
      'bitcoin_account',
      'transfer_account',
      'preferred_payout_account',
      'payout_choice_requested',
      'payout_choice_prompt',
      'payout_choice_updated_at',
      'created_at',
    ],
    boolCols: ['notify_email', 'notify_in_app', 'notify_security', 'payout_choice_requested'],
    naturalConflict: 'email',
  },
  {
    name: 'platform_settings',
    columns: [
      'id',
      'withdrawal_fee_cents',
      'fee_bitcoin_wallet',
      'fee_gift_card_instructions',
      'admin_contact_email',
      'admin_contact_handle',
      'admin_contact_note',
      'updated_at',
    ],
  },
  {
    name: 'demo_activities',
    columns: [
      'id',
      'client_name',
      'cash_tag',
      'avatar_url',
      'message',
      'activity_date',
      'active',
      'sort_order',
      'updated_at',
    ],
    boolCols: ['active'],
    pruneMissing: true,
  },
  {
    name: 'transactions',
    columns: [
      'id',
      'user_id',
      'transaction_type',
      'channel',
      'target_account',
      'amount',
      'status',
      'reference',
      'description',
      'hold_reason',
      'created_at',
      'updated_at',
    ],
    naturalConflict: 'reference',
  },
  {
    name: 'loading_requests',
    columns: [
      'id',
      'user_id',
      'amount',
      'cash_tag',
      'payment_reference',
      'target_account',
      'reference',
      'status',
      'description',
      'hold_reason',
      'reviewed_by',
      'created_at',
      'updated_at',
    ],
    naturalConflict: 'reference',
  },
  {
    name: 'withdrawal_requests',
    columns: [
      'id',
      'user_id',
      'amount',
      'payout_method',
      'payout_details',
      'reference',
      'status',
      'hold_reason',
      'reviewed_by',
      'created_at',
      'updated_at',
    ],
    naturalConflict: 'reference',
  },
  {
    name: 'notifications',
    columns: ['id', 'user_id', 'title', 'message', 'category', 'read_status', 'created_at'],
    boolCols: ['read_status'],
  },
  {
    name: 'admin_activity_logs',
    columns: ['id', 'admin_id', 'admin_email', 'action', 'target_user_id', 'details', 'created_at'],
  },
  {
    name: 'account_notes',
    columns: ['id', 'user_id', 'admin_id', 'admin_email', 'note', 'created_at'],
  },
  {
    name: 'password_reset_tokens',
    columns: ['id', 'user_id', 'token_hash', 'expires_at', 'used', 'created_at'],
    boolCols: ['used'],
  },
  {
    name: 'password_recovery_requests',
    columns: ['id', 'user_id', 'email', 'status', 'dispatched_by', 'created_at', 'updated_at'],
  },
  {
    name: 'sessions',
    columns: ['id', 'token_hash', 'subject_type', 'subject_id', 'subject_email', 'expires_at', 'created_at'],
    pruneMissing: true,
    naturalConflict: 'token_hash',
  },
  {
    name: 'withdrawal_fee_payments',
    columns: [
      'id',
      'user_id',
      'withdrawal_request_id',
      'amount_cents',
      'payment_method',
      'gift_card_brand',
      'gift_card_image_url',
      'payment_details',
      'status',
      'admin_note',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'admin_contact_inquiries',
    columns: ['id', 'user_id', 'subject', 'message', 'created_at'],
  },
  {
    name: 'chat_threads',
    columns: ['id', 'user_id', 'client_email', 'escalated', 'escalation_reason', 'updated_at'],
    boolCols: ['escalated'],
    naturalConflict: 'user_id',
  },
  {
    name: 'chat_messages',
    columns: [
      'id',
      'user_id',
      'client_email',
      'sender_role',
      'sender_name',
      'message',
      'escalated',
      'read_by_admin',
      'read_by_client',
      'created_at',
    ],
    boolCols: ['escalated', 'read_by_admin', 'read_by_client'],
  },
  {
    name: 'registration_verifications',
    columns: [
      'id',
      'email',
      'full_name',
      'country',
      'country_code',
      'phone',
      'password_hash',
      'code_hash',
      'expires_at',
      'used',
      'created_at',
    ],
    boolCols: ['used'],
  },
];

export const SUPABASE_SCHEMA_SQL = `-- Run in Supabase SQL Editor (Safe to re-run — preserves existing records)
CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  client_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  country TEXT NOT NULL,
  country_code TEXT NOT NULL,
  cash_tag TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  account_status TEXT NOT NULL DEFAULT 'active',
  avatar_url TEXT,
  notify_email BOOLEAN NOT NULL DEFAULT TRUE,
  notify_in_app BOOLEAN NOT NULL DEFAULT TRUE,
  notify_security BOOLEAN NOT NULL DEFAULT TRUE,
  dollar_account TEXT NOT NULL DEFAULT '',
  bitcoin_account TEXT NOT NULL DEFAULT '',
  transfer_account TEXT NOT NULL DEFAULT '',
  preferred_payout_account TEXT,
  payout_choice_requested BOOLEAN NOT NULL DEFAULT FALSE,
  payout_choice_prompt TEXT,
  payout_choice_updated_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'super_admin',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id BIGINT PRIMARY KEY,
  withdrawal_fee_cents BIGINT NOT NULL DEFAULT 25000,
  fee_bitcoin_wallet TEXT NOT NULL DEFAULT '',
  fee_gift_card_instructions TEXT NOT NULL DEFAULT '',
  admin_contact_email TEXT NOT NULL DEFAULT '',
  admin_contact_handle TEXT NOT NULL DEFAULT '',
  admin_contact_note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS demo_activities (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  client_name TEXT NOT NULL,
  cash_tag TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL,
  message TEXT NOT NULL,
  activity_date TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_type TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'Cash loading',
  target_account TEXT,
  amount BIGINT NOT NULL,
  status TEXT NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  description TEXT,
  hold_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS loading_requests (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL,
  cash_tag TEXT,
  payment_reference TEXT,
  target_account TEXT,
  reference TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  description TEXT,
  hold_reason TEXT,
  reviewed_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL,
  payout_method TEXT NOT NULL,
  payout_details TEXT NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  hold_reason TEXT,
  reviewed_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  read_status BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  admin_id BIGINT,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_user_id BIGINT,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account_notes (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  admin_id BIGINT,
  admin_email TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_recovery_requests (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  dispatched_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  subject_type TEXT NOT NULL,
  subject_id BIGINT NOT NULL,
  subject_email TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS withdrawal_fee_payments (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  withdrawal_request_id BIGINT,
  amount_cents BIGINT NOT NULL,
  payment_method TEXT NOT NULL,
  gift_card_brand TEXT,
  gift_card_image_url TEXT,
  payment_details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_contact_inquiries (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_threads (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  client_email TEXT NOT NULL DEFAULT '',
  escalated BOOLEAN NOT NULL DEFAULT FALSE,
  escalation_reason TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_email TEXT NOT NULL DEFAULT '',
  sender_role TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  message TEXT NOT NULL,
  escalated BOOLEAN NOT NULL DEFAULT FALSE,
  read_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
  read_by_client BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS registration_verifications (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  country TEXT NOT NULL,
  country_code TEXT NOT NULL,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);

-- Upgrade missing columns on older databases
ALTER TABLE users ADD COLUMN IF NOT EXISTS cash_tag TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS dollar_account TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS bitcoin_account TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS transfer_account TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_payout_account TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_choice_requested BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_choice_prompt TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_choice_updated_at TEXT;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'Cash loading';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS target_account TEXT;
ALTER TABLE loading_requests ADD COLUMN IF NOT EXISTS target_account TEXT;
ALTER TABLE demo_activities ADD COLUMN IF NOT EXISTS cash_tag TEXT NOT NULL DEFAULT '';
ALTER TABLE withdrawal_fee_payments ADD COLUMN IF NOT EXISTS gift_card_image_url TEXT;
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS client_email TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS client_email TEXT NOT NULL DEFAULT '';

-- Disable RLS & grant access to service_role for server-side backend sync
ALTER TABLE users DISABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users DISABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE demo_activities DISABLE ROW LEVEL SECURITY;
ALTER TABLE transactions DISABLE ROW LEVEL SECURITY;
ALTER TABLE loading_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE withdrawal_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE notifications DISABLE ROW LEVEL SECURITY;
ALTER TABLE admin_activity_logs DISABLE ROW LEVEL SECURITY;
ALTER TABLE account_notes DISABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens DISABLE ROW LEVEL SECURITY;
ALTER TABLE password_recovery_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE withdrawal_fee_payments DISABLE ROW LEVEL SECURITY;
ALTER TABLE admin_contact_inquiries DISABLE ROW LEVEL SECURITY;
ALTER TABLE chat_threads DISABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages DISABLE ROW LEVEL SECURITY;
ALTER TABLE registration_verifications DISABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;`;

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';
let hydrationPromise: Promise<void> | null = null;
let lastHydratedAt = 0;
let syncQueue: Promise<void> = Promise.resolve();
let lastSyncWarnings: string[] = [];

function normalizeSupabaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (
      parsed.hostname.endsWith('.supabase.co') ||
      parsed.hostname.endsWith('.supabase.in') ||
      /^\/(rest|auth|storage|realtime|functions)\/v1(\/.*)?$/i.test(cleanPath)
    ) {
      return parsed.origin;
    }
    return cleanPath ? `${parsed.origin}${cleanPath}` : parsed.origin;
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL || '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  return Boolean(url && key);
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL || '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!url || !key) return null;
  const configKey = `${url}::${key.length}`;
  if (!cachedClient || cachedConfigKey !== configKey) {
    cachedClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedConfigKey = configKey;
  }
  return cachedClient;
}

function toPgRow(row: Record<string, unknown>, spec: TableSpec, omittedCols?: Set<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const boolSet = new Set(spec.boolCols || []);
  for (const col of spec.columns) {
    if (omittedCols?.has(col)) continue;
    const val = row[col];
    if (boolSet.has(col)) {
      out[col] = Boolean(val);
    } else if (val === undefined) {
      out[col] = null;
    } else {
      out[col] = val;
    }
  }
  return out;
}

function toSqliteValue(val: unknown, isBool: boolean): string | number | null {
  if (val === null || val === undefined) return null;
  if (isBool) return val === true || val === 1 || val === '1' || val === 'true' ? 1 : 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'boolean') return val ? 1 : 0;
  return String(val);
}

function chunkPayloadsBySize(rows: Array<Record<string, unknown>>, maxBatchBytes = 850_000, maxBatchCount = 20) {
  const batches: Array<Array<Record<string, unknown>>> = [];
  let current: Array<Record<string, unknown>> = [];
  let currentBytes = 2;

  for (const row of rows) {
    const rowSize = Buffer.byteLength(JSON.stringify(row), 'utf8');
    if (
      current.length > 0 &&
      (current.length >= maxBatchCount || currentBytes + rowSize > maxBatchBytes)
    ) {
      batches.push(current);
      current = [];
      currentBytes = 2;
    }
    current.push(row);
    currentBytes += rowSize + 1;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

async function upsertTableResilient(
  client: SupabaseClient,
  spec: TableSpec,
  localRows: Array<Record<string, unknown>>
): Promise<string | null> {
  if (localRows.length === 0) return null;
  const omittedCols = new Set<string>();

  const runBatch = async (
    rowsToSend: Array<Record<string, unknown>>,
    conflictCol: string
  ): Promise<{ ok: boolean; errorMsg?: string; code?: string }> => {
    const payload = rowsToSend.map((r) => toPgRow(r, spec, omittedCols));
    const { error } = await client.from(spec.name).upsert(payload, { onConflict: conflictCol });
    if (!error) return { ok: true };

    const msg = error.message || '';
    // Handle PGRST204: Could not find the '<col>' column of '<table>' in the schema cache
    const missingColMatch = msg.match(/Could not find the '([^']+)' column/i);
    if ((error.code === 'PGRST204' || missingColMatch) && missingColMatch?.[1]) {
      omittedCols.add(missingColMatch[1]);
      const retryPayload = rowsToSend.map((r) => toPgRow(r, spec, omittedCols));
      const retry = await client.from(spec.name).upsert(retryPayload, { onConflict: conflictCol });
      if (!retry.error) {
        return {
          ok: true,
          errorMsg: `Remote table "${spec.name}" is missing column "${missingColMatch[1]}". Run the Supabase Schema Upgrade SQL.`,
        };
      }
      return { ok: false, errorMsg: retry.error.message, code: retry.error.code };
    }
    return { ok: false, errorMsg: msg, code: error.code };
  };

  const batches = chunkPayloadsBySize(localRows);
  let warning: string | null = null;

  for (const batch of batches) {
    const res = await runBatch(batch, 'id');
    if (res.ok) {
      if (res.errorMsg) warning = res.errorMsg;
      continue;
    }

    // Unique violation (23505) on natural key (e.g. local SQLite ID != remote Supabase ID for same email/reference)
    if (res.code === '23505' && spec.naturalConflict) {
      for (const singleRow of batch) {
        const singleRes = await runBatch([singleRow], 'id');
        if (!singleRes.ok && singleRes.code === '23505') {
          const withoutIdCols = new Set(omittedCols);
          withoutIdCols.add('id');
          const natPayload = toPgRow(singleRow, spec, withoutIdCols);
          const { error: natErr } = await client
            .from(spec.name)
            .upsert([natPayload], { onConflict: spec.naturalConflict });
          if (natErr) {
            warning = `${spec.name}: ${natErr.message}`;
          }
        } else if (!singleRes.ok && singleRes.errorMsg) {
          warning = `${spec.name}: ${singleRes.errorMsg}`;
        }
      }
      continue;
    }

    if (res.errorMsg) {
      warning = `${spec.name}: ${res.errorMsg}`;
    }
  }

  return warning;
}

export async function checkSupabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  reason?: string;
}> {
  const rawUrl = process.env.SUPABASE_URL?.trim() || '';
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!rawUrl && !rawKey) {
    return { configured: false, connected: false, reason: 'Missing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' };
  }
  if (!rawUrl) {
    return { configured: false, connected: false, reason: 'Missing SUPABASE_URL.' };
  }
  if (!rawKey) {
    return { configured: false, connected: false, reason: 'Missing SUPABASE_SERVICE_ROLE_KEY.' };
  }
  const client = getSupabaseAdminClient();
  if (!client) {
    return { configured: false, connected: false, reason: 'SUPABASE_URL is not a valid https:// project URL.' };
  }
  try {
    const { error } = await client.from('platform_settings').select('id').limit(1);
    if (error) {
      const msg = (error.message || '').toLowerCase();
      const code = error.code ? `[${error.code}] ` : '';
      let safeReason = `${code}${error.message || 'Supabase query returned an error.'}`
        .replace(/https?:\/\/\S+/gi, '[url]')
        .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')
        .slice(0, 180);
      if (msg.includes('could not find the table') || msg.includes('does not exist') || error.code === '42P01' || error.code === 'PGRST205') {
        safeReason = 'Connected to Supabase, but database tables do not exist yet (paste and run the SQL schema script in Supabase SQL Editor).';
      } else if (msg.includes('invalid api key') || msg.includes('jwt') || msg.includes('unauthorized') || error.code === 'PGRST301') {
        safeReason = 'Invalid SUPABASE_SERVICE_ROLE_KEY or mismatched SUPABASE_URL.';
      } else if (msg.includes('permission denied') || error.code === '42501') {
        const hint = (error.hint || '').toLowerCase();
        if (hint.includes('service_role')) {
          safeReason =
            'Supabase tables are missing GRANT privileges for service_role — run GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role; in Supabase SQL Editor.';
        } else {
          safeReason =
            'Permission denied by Supabase RLS — verify SUPABASE_SERVICE_ROLE_KEY is the service_role key (not anon key).';
        }
      }
      return {
        configured: true,
        connected: false,
        reason: safeReason,
      };
    }
    return { configured: true, connected: true };
  } catch {
    return {
      configured: true,
      connected: false,
      reason: 'Network request to SUPABASE_URL failed (check SUPABASE_URL format: https://your-ref.supabase.co).',
    };
  }
}

export async function ensureSupabaseHydrated(
  db: DatabaseSync,
  options?: { refreshIfOlderThanMs?: number }
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const maxAgeMs = options?.refreshIfOlderThanMs;
  const shouldRefresh =
    typeof maxAgeMs === 'number' && maxAgeMs > 0 && lastHydratedAt > 0 && Date.now() - lastHydratedAt > maxAgeMs;

  if (!hydrationPromise || shouldRefresh) {
    hydrationPromise = (async () => {
      const client = getSupabaseAdminClient();
      if (!client) return;

      try {
        const warnings: string[] = [];
        const fetched = new Map<string, Array<Record<string, unknown>>>();

        const results = await Promise.all(
          SYNC_TABLES.map(async (spec) => {
            try {
              const { data, error } = await client.from(spec.name).select('*').order('id', { ascending: true });
              return { spec, data: (data || []) as Array<Record<string, unknown>>, error };
            } catch (err) {
              return {
                spec,
                data: [] as Array<Record<string, unknown>>,
                error: { message: err instanceof Error ? err.message : 'Fetch failed' },
              };
            }
          })
        );

        for (const item of results) {
          if (item.error) {
            warnings.push(`${item.spec.name}: ${item.error.message}`);
            console.warn(`Supabase hydrate table warning (${item.spec.name}):`, item.error.message);
            continue;
          }
          fetched.set(item.spec.name, item.data);
        }

        const remoteHasCoreData =
          (fetched.get('users')?.length || 0) > 0 ||
          (fetched.get('admin_users')?.length || 0) > 0 ||
          (fetched.get('demo_activities')?.length || 0) > 0;

        const remoteUserEmails = new Set(
          (fetched.get('users') || []).map((r) => String(r.email || '').trim().toLowerCase()).filter(Boolean)
        );

        if (remoteHasCoreData) {
          db.exec('PRAGMA foreign_keys = OFF');
          db.exec('BEGIN IMMEDIATE');
          try {
            const nowIso = new Date().toISOString();
            for (const spec of SYNC_TABLES) {
              if (!fetched.has(spec.name)) continue;
              const rows = fetched.get(spec.name) || [];
              if (spec.name === 'sessions') {
                db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).run(nowIso);
              } else if ((spec.pruneMissing || spec.name === 'platform_settings') && rows.length > 0) {
                db.prepare(`DELETE FROM "${spec.name}"`).run();
              }
              if (rows.length === 0) continue;

              const boolSet = new Set(spec.boolCols || []);
              const placeholders = spec.columns.map(() => '?').join(', ');
              const colList = spec.columns.map((c) => `"${c}"`).join(', ');
              const stmt = db.prepare(
                `INSERT OR REPLACE INTO "${spec.name}" (${colList}) VALUES (${placeholders})`
              );

              for (const row of rows) {
                const values = spec.columns.map((col) => toSqliteValue(row[col], boolSet.has(col)));
                stmt.run(...values);
              }
            }
            db.exec('COMMIT');
          } catch (err) {
            try {
              db.exec('ROLLBACK');
            } catch {
              // ignore
            }
            throw err;
          } finally {
            db.exec('PRAGMA foreign_keys = ON');
          }
        }

        // Seed any empty tables in Supabase (or extra local clients missing remotely) from local SQLite
        for (const spec of SYNC_TABLES) {
          if (!fetched.has(spec.name)) continue;
          const remoteRows = fetched.get(spec.name) || [];
          if (remoteRows.length > 0) {
            if (spec.name === 'users') {
              const localUsers = db.prepare(`SELECT * FROM users ORDER BY id ASC`).all() as Array<
                Record<string, unknown>
              >;
              const missingUsers = localUsers.filter(
                (u) => !remoteUserEmails.has(String(u.email || '').trim().toLowerCase())
              );
              if (missingUsers.length > 0) {
                const warn = await upsertTableResilient(client, spec, missingUsers);
                if (warn) warnings.push(warn);
              }
            }
            continue;
          }

          const localRows = db.prepare(`SELECT * FROM "${spec.name}" ORDER BY id ASC`).all() as Array<
            Record<string, unknown>
          >;
          if (localRows.length > 0) {
            const warn = await upsertTableResilient(client, spec, localRows);
            if (warn) warnings.push(warn);
          }
        }

        lastSyncWarnings = warnings;
        lastHydratedAt = Date.now();
      } catch (err) {
        console.warn('Supabase startup hydration warning:', err instanceof Error ? err.message : err);
      }
    })();
  }
  return hydrationPromise;
}

export async function lookupSessionInSupabase(
  db: DatabaseSync,
  tokenHash: string,
  expectedType: 'client' | 'admin'
): Promise<{ subject_id: number; subject_email: string } | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('sessions')
      .select('id, token_hash, subject_type, subject_id, subject_email, expires_at, created_at')
      .eq('token_hash', tokenHash)
      .eq('subject_type', expectedType)
      .gt('expires_at', nowIso)
      .maybeSingle();

    if (error || !data) return null;

    db.prepare(
      `INSERT OR REPLACE INTO sessions (id, token_hash, subject_type, subject_id, subject_email, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      Number(data.id),
      String(data.token_hash),
      String(data.subject_type),
      Number(data.subject_id),
      String(data.subject_email),
      String(data.expires_at),
      String(data.created_at)
    );

    return {
      subject_id: Number(data.subject_id),
      subject_email: String(data.subject_email),
    };
  } catch {
    return null;
  }
}

export function syncDatabaseToSupabase(db: DatabaseSync): Promise<void> {
  if (!isSupabaseConfigured()) return Promise.resolve();

  const run = async () => {
    const client = getSupabaseAdminClient();
    if (!client) return;

    const warnings: string[] = [];
    for (const spec of SYNC_TABLES) {
      try {
        const localRows = db.prepare(`SELECT * FROM "${spec.name}" ORDER BY id ASC`).all() as Array<
          Record<string, unknown>
        >;
        if (localRows.length > 0) {
          const warn = await upsertTableResilient(client, spec, localRows);
          if (warn) warnings.push(warn);
        }

        if (spec.pruneMissing && spec.name !== 'sessions') {
          const localIds = new Set(localRows.map((r) => Number(r.id)));
          const { data: remoteIds, error: readErr } = await client.from(spec.name).select('id');
          if (!readErr && remoteIds) {
            const staleIds = remoteIds
              .map((r) => Number((r as { id: unknown }).id))
              .filter((id) => Number.isFinite(id) && !localIds.has(id));
            if (staleIds.length > 0) {
              await client.from(spec.name).delete().in('id', staleIds);
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`${spec.name}: ${msg}`);
        console.warn(`Supabase sync warning (${spec.name}):`, msg);
      }
    }
    lastSyncWarnings = warnings;
  };

  syncQueue = syncQueue.then(run, run);
  return syncQueue;
}

export async function getSupabaseSyncDiagnostics(db: DatabaseSync): Promise<{
  health: { configured: boolean; connected: boolean; reason?: string };
  warnings: string[];
  localCounts: Record<string, number>;
  remoteCounts: Record<string, number>;
}> {
  const health = await checkSupabaseHealth();
  const localCounts: Record<string, number> = {};
  const remoteCounts: Record<string, number> = {};

  for (const spec of SYNC_TABLES) {
    try {
      const row = db.prepare(`SELECT COUNT(*) AS cnt FROM "${spec.name}"`).get() as { cnt: number };
      localCounts[spec.name] = Number(row.cnt) || 0;
    } catch {
      localCounts[spec.name] = 0;
    }
  }

  const client = getSupabaseAdminClient();
  if (client && health.configured) {
    const counts = await Promise.all(
      SYNC_TABLES.map(async (spec) => {
        try {
          const { count, error } = await client.from(spec.name).select('*', { count: 'exact', head: true });
          if (error) return { name: spec.name, count: -1 };
          return { name: spec.name, count: Number(count || 0) };
        } catch {
          return { name: spec.name, count: -1 };
        }
      })
    );
    for (const item of counts) {
      remoteCounts[item.name] = item.count;
    }
  }

  return {
    health,
    warnings: [...lastSyncWarnings],
    localCounts,
    remoteCounts,
  };
}

export async function forcePushLocalToSupabase(db: DatabaseSync): Promise<{
  ok: boolean;
  warnings: string[];
  diagnostics: Awaited<ReturnType<typeof getSupabaseSyncDiagnostics>>;
}> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      warnings: ['SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured on this server.'],
      diagnostics: await getSupabaseSyncDiagnostics(db),
    };
  }
  await syncDatabaseToSupabase(db);
  lastHydratedAt = Date.now();
  const diagnostics = await getSupabaseSyncDiagnostics(db);
  return {
    ok: diagnostics.health.connected && diagnostics.warnings.length === 0,
    warnings: diagnostics.warnings,
    diagnostics,
  };
}
