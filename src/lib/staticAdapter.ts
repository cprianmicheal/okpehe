import { evaluatePasswordStrength } from '../shared/passwordPolicy';
import type {
  AccountNoteRecord,
  AdminActivityLogRecord,
  AdminContactInquiryRecord,
  AdminOverviewStats,
  ChatMessageRecord,
  ChatThreadSummary,
  ClientUser,
  ClientWithBalances,
  DailyChartPoint,
  DemoActivityRecord,
  FeePaymentMethod,
  LoadingRequestRecord,
  NotificationRecord,
  PayoutAccountType,
  PlatformFeeSettings,
  PasswordRecoveryRequestRecord,
  RequestStatus,
  StatusBreakdown,
  TransactionRecord,
  UserBalances,
  WithdrawalFeePaymentRecord,
  WithdrawalRequestRecord,
} from '../shared/types';

const STORAGE_KEY = 'cash_app_static_ledger_v1';
const ACTIVE_CLIENT_SESSION_KEY = 'cash_app_static_client_token_v1';
const CLIENT_SESSION_HOURS = 15 * 24;

// Default seeded admin hash (salted SHA-256)
const DEFAULT_ADMIN_SALT = 'fc47ad1811de7436a4cc2a8f5a35a04c';
const DEFAULT_ADMIN_HASH = '0b589b01240b0b4e0b720f57b29f085e8e11f1e96c8a7ea2e12ee06bd9995b3b';

interface StoredUser extends ClientUser {
  passwordSalt: string;
  passwordHash: string;
}

interface StoredSession {
  token: string;
  subjectType: 'client' | 'admin';
  subjectId: number;
  subjectEmail: string;
  expiresAt: string;
}

interface StoredResetToken {
  userId: number;
  codeHash: string;
  plainCode?: string;
  expiresAt: string;
  used: boolean;
}

interface StaticChatThread {
  userId: number;
  escalated: boolean;
  escalationReason: string | null;
  updatedAt: string;
}

interface StoredRegistrationVerification {
  email: string;
  fullName: string;
  country: string;
  countryCode: string;
  phone: string;
  passwordSalt: string;
  passwordHash: string;
  codeHash: string;
  expiresAt: string;
  used: boolean;
}

interface StaticStore {
  nextId: number;
  adminConfigured: boolean;
  adminSalt: string;
  adminHash: string;
  users: StoredUser[];
  transactions: TransactionRecord[];
  loadingRequests: LoadingRequestRecord[];
  withdrawalRequests: WithdrawalRequestRecord[];
  notifications: NotificationRecord[];
  notes: AccountNoteRecord[];
  auditLogs: AdminActivityLogRecord[];
  recoveryRequests: PasswordRecoveryRequestRecord[];
  resetTokens: StoredResetToken[];
  registrationVerifications: StoredRegistrationVerification[];
  demoActivities: DemoActivityRecord[];
  sessions: StoredSession[];
  platformSettings: PlatformFeeSettings;
  feePayments: WithdrawalFeePaymentRecord[];
  contactInquiries: AdminContactInquiryRecord[];
  chatMessages: ChatMessageRecord[];
  chatThreads: StaticChatThread[];
}

export class StaticAdapterError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function defaultDemoActivities(): DemoActivityRecord[] {
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  return [
    {
      id: 1,
      clientName: 'David Johnson',
      cashTag: '$DavidJ***',
      avatarUrl: '/src/assets/images/demo_client_david_1796140184345.jpg',
      message: 'David Johnson (United States) just withdrew $5,000 via Cash App.',
      activityDate: today,
      active: true,
      sortOrder: 0,
      updatedAt: now,
    },
    {
      id: 2,
      clientName: 'Sarah Williams',
      cashTag: '$SarahW***',
      avatarUrl: '/src/assets/images/demo_client_sarah_1796140185469.jpg',
      message: 'Sarah Williams (United States) just withdrew $3,500 via Cash App.',
      activityDate: today,
      active: true,
      sortOrder: 1,
      updatedAt: now,
    },
    {
      id: 3,
      clientName: 'Yuki Takahashi',
      cashTag: 'BTC:bc1q9k***',
      avatarUrl: '/src/assets/images/demo_client_michael_1796140186893.jpg',
      message: 'Yuki Takahashi (Japan) just withdrew $4,200 via Bitcoin.',
      activityDate: today,
      active: true,
      sortOrder: 2,
      updatedAt: now,
    },
    {
      id: 4,
      clientName: 'Mateo Alvarez',
      cashTag: 'BTC:bc1q4a***',
      avatarUrl: '/src/assets/images/demo_client_james_1796140185970.jpg',
      message: 'Mateo Alvarez (Spain) just withdrew $2,800 via Bitcoin.',
      activityDate: today,
      active: true,
      sortOrder: 3,
      updatedAt: now,
    },
  ];
}

function defaultPlatformSettings(): PlatformFeeSettings {
  return {
    withdrawalFeeCents: 25000,
    feeBitcoinWallet: '',
    feeGiftCardInstructions:
      'Pay with Apple, Razer Gold, Steam, or Visa gift card and submit the card brand and code/PIN below.',
    adminContactEmail: '',
    adminContactHandle: '',
    adminContactNote:
      'Contact the administrator to confirm Bitcoin wallet or gift card payment details for your withdrawal fee.',
    updatedAt: new Date().toISOString(),
  };
}

function createInitialStore(): StaticStore {
  return {
    nextId: 100,
    adminConfigured: true,
    adminSalt: DEFAULT_ADMIN_SALT,
    adminHash: DEFAULT_ADMIN_HASH,
    users: [],
    transactions: [],
    loadingRequests: [],
    withdrawalRequests: [],
    notifications: [],
    notes: [],
    auditLogs: [],
    recoveryRequests: [],
    resetTokens: [],
    registrationVerifications: [],
    demoActivities: defaultDemoActivities(),
    sessions: [],
    platformSettings: defaultPlatformSettings(),
    feePayments: [],
    contactInquiries: [],
    chatMessages: [],
    chatThreads: [],
  };
}

let memoryStore: StaticStore | null = null;

function upgradeLegacyDemoItems(items: DemoActivityRecord[]): DemoActivityRecord[] {
  const upgrades: Record<string, { message: string; cashTag: string }> = {
    'David Johnson submitted a $500 loading request.': {
      message: 'David Johnson (United States) just withdrew $5,000 via Cash App.',
      cashTag: '$DavidJ***',
    },
    'David Johnson just withdrew $5,000 from his account.': {
      message: 'David Johnson (United States) just withdrew $5,000 via Cash App.',
      cashTag: '$DavidJ***',
    },
    'Sarah Williams requested a verified withdrawal.': {
      message: 'Sarah Williams (United States) just withdrew $3,500 via Cash App.',
      cashTag: '$SarahW***',
    },
    'Sarah Williams just withdrew $3,500 from her account.': {
      message: 'Sarah Williams (United States) just withdrew $3,500 via Cash App.',
      cashTag: '$SarahW***',
    },
    "Michael Brown's transaction is being processed.": {
      message: 'Michael Brown (United States) just withdrew $4,200 via Cash App.',
      cashTag: '$MichB***',
    },
    'Michael Brown just withdrew $4,200 from his account.': {
      message: 'Michael Brown (United States) just withdrew $4,200 via Cash App.',
      cashTag: '$MichB***',
    },
    'James Wilson completed a verified transaction.': {
      message: 'James Wilson (United States) just withdrew $2,800 via Cash App.',
      cashTag: '$JamesW***',
    },
    'James Wilson just withdrew $2,800 from his account.': {
      message: 'James Wilson (United States) just withdrew $2,800 via Cash App.',
      cashTag: '$JamesW***',
    },
  };
  return items.map((item) => {
    const up = upgrades[item.message];
    if (up) {
      return { ...item, message: up.message, cashTag: up.cashTag };
    }
    return item;
  });
}

function readStore(): StaticStore {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StaticStore;
        if (parsed && Array.isArray(parsed.users)) {
          parsed.users = parsed.users.map((u) => ({
            ...u,
            cashTag: typeof u.cashTag === 'string' ? u.cashTag : '',
          }));
          if (Array.isArray(parsed.transactions)) {
            parsed.transactions = parsed.transactions.map((tx) => ({
              ...tx,
              channel: tx.channel === 'Cash App Loading Program' ? 'Cash loading' : tx.channel || 'Cash loading',
            }));
          }
          if (Array.isArray(parsed.demoActivities)) {
            parsed.demoActivities = upgradeLegacyDemoItems(parsed.demoActivities);
          } else {
            parsed.demoActivities = defaultDemoActivities();
          }
          if (!parsed.platformSettings) {
            parsed.platformSettings = defaultPlatformSettings();
          }
          if (!Array.isArray(parsed.feePayments)) {
            parsed.feePayments = [];
          }
          if (!Array.isArray(parsed.contactInquiries)) {
            parsed.contactInquiries = [];
          }
          if (!Array.isArray(parsed.chatMessages)) {
            parsed.chatMessages = [];
          }
          if (!Array.isArray(parsed.chatThreads)) {
            parsed.chatThreads = [];
          }
          if (!Array.isArray(parsed.registrationVerifications)) {
            parsed.registrationVerifications = [];
          }
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  if (!memoryStore) {
    memoryStore = createInitialStore();
  }
  return memoryStore;
}

function writeStore(store: StaticStore): void {
  memoryStore = store;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // ignore quota errors
    }
  }
}

function emitSyncEvent(eventName: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cash:static-sync', { detail: { event: eventName } }));
  }
}

function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Pure-JS SHA-256 fallback for environments without subtle crypto
  const utf8 = unescape(encodeURIComponent(input));
  const msg = new Uint8Array(utf8.length);
  for (let i = 0; i < utf8.length; i++) msg[i] = utf8.charCodeAt(i);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const l = msg.length;
  const paddedLen = Math.ceil((l + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[l] = 0x80;
  const bitLen = l * 8;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 2 ** 32), false);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < paddedLen; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (v) => v.toString(16).padStart(8, '0')).join('');
}

async function hashWithSalt(password: string, salt?: string): Promise<{ salt: string; hash: string }> {
  const s = salt || randomHex(16);
  const hash = await sha256Hex(`${s}:${password}`);
  return { salt: s, hash };
}

function nextId(store: StaticStore): number {
  store.nextId += 1;
  return store.nextId;
}

function genRef(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${datePart}-${randomHex(4).toUpperCase()}`;
}

function toPublicUser(u: StoredUser): ClientUser {
  return {
    id: u.id,
    clientCode: u.clientCode,
    fullName: u.fullName,
    email: u.email,
    phone: u.phone,
    country: u.country,
    countryCode: u.countryCode,
    cashTag: u.cashTag || '',
    avatarUrl: u.avatarUrl,
    accountStatus: u.accountStatus,
    notifyEmail: u.notifyEmail,
    notifyInApp: u.notifyInApp,
    notifySecurity: u.notifySecurity,
    dollarAccount: u.dollarAccount,
    bitcoinAccount: u.bitcoinAccount,
    transferAccount: u.transferAccount,
    preferredPayoutAccount: u.preferredPayoutAccount,
    payoutChoiceRequested: u.payoutChoiceRequested,
    payoutChoicePrompt: u.payoutChoicePrompt,
    payoutChoiceUpdatedAt: u.payoutChoiceUpdatedAt,
    createdAt: u.createdAt,
  };
}

function calculateBalances(store: StaticStore, userId: number): UserBalances {
  let totalLoaded = 0;
  let totalWithdrawn = 0;
  let pendingBalance = 0;
  let pendingWithdrawals = 0;
  let netAdjustments = 0;
  let dollarNet = 0;
  let bitcoinNet = 0;
  let transferNet = 0;

  for (const tx of store.transactions) {
    if (tx.userId !== userId) continue;
    const total = Number(tx.amount) || 0;
    const acct = tx.targetAccount;
    if (tx.transactionType === 'funds_loaded') {
      if (tx.status === 'successful') {
        totalLoaded += total;
        if (acct === 'dollar') dollarNet += total;
        else if (acct === 'bitcoin') bitcoinNet += total;
        else if (acct === 'transfer') transferNet += total;
      } else if (tx.status === 'pending' || tx.status === 'processing' || tx.status === 'approved' || tx.status === 'on_hold') {
        pendingBalance += total;
      }
    } else if (tx.transactionType === 'withdrawal') {
      if (tx.status === 'successful') {
        totalWithdrawn += total;
        if (acct === 'dollar') dollarNet -= total;
        else if (acct === 'bitcoin') bitcoinNet -= total;
        else if (acct === 'transfer') transferNet -= total;
      } else if (tx.status === 'pending' || tx.status === 'processing' || tx.status === 'approved' || tx.status === 'on_hold') {
        pendingWithdrawals += total;
        if (acct === 'dollar') dollarNet -= total;
        else if (acct === 'bitcoin') bitcoinNet -= total;
        else if (acct === 'transfer') transferNet -= total;
      }
    } else if (tx.transactionType === 'adjustment' || tx.transactionType === 'refund') {
      if (tx.status === 'successful') {
        netAdjustments += total;
        if (acct === 'dollar') dollarNet += total;
        else if (acct === 'bitcoin') bitcoinNet += total;
        else if (acct === 'transfer') transferNet += total;
      }
    }
  }

  return {
    availableBalance: Math.max(0, totalLoaded + netAdjustments - totalWithdrawn - pendingWithdrawals),
    pendingBalance,
    pendingWithdrawals,
    totalLoaded: totalLoaded + Math.max(0, netAdjustments),
    totalWithdrawn,
    dollarBalance: Math.max(0, dollarNet),
    bitcoinBalance: Math.max(0, bitcoinNet),
    transferBalance: Math.max(0, transferNet),
  };
}

function addNotification(store: StaticStore, userId: number, title: string, message: string, category = 'general') {
  store.notifications.unshift({
    id: nextId(store),
    userId,
    title,
    message,
    category,
    readStatus: false,
    createdAt: new Date().toISOString(),
  });
}

function addAudit(store: StaticStore, adminEmail: string, action: string, targetUserId: number | null, details: string) {
  const user = targetUserId ? store.users.find((u) => u.id === targetUserId) : null;
  store.auditLogs.unshift({
    id: nextId(store),
    adminId: 1,
    adminEmail,
    action,
    targetUserId,
    targetUserName: user ? user.fullName : null,
    details,
    createdAt: new Date().toISOString(),
  });
}

function buildAdminChatThreads(store: StaticStore): ChatThreadSummary[] {
  const userIds = Array.from(new Set(store.chatMessages.map((m) => m.userId)));
  const summaries: ChatThreadSummary[] = [];
  for (const uid of userIds) {
    const u = store.users.find((x) => x.id === uid);
    if (!u) continue;
    const msgs = store.chatMessages.filter((m) => m.userId === uid);
    const lastMsg = msgs[msgs.length - 1];
    const thread = store.chatThreads.find((t) => t.userId === uid);
    const unreadCount = msgs.filter((m) => m.senderRole === 'client' && !m.readByAdmin).length;
    summaries.push({
      userId: uid,
      clientName: u.fullName,
      clientCode: u.clientCode,
      clientEmail: u.email,
      clientAvatarUrl: u.avatarUrl || null,
      escalated: Boolean(thread?.escalated),
      escalationReason: thread?.escalationReason || null,
      unreadCount,
      lastMessage: lastMsg?.message || '',
      lastSenderRole: lastMsg?.senderRole || 'client',
      updatedAt: lastMsg?.createdAt || thread?.updatedAt || new Date().toISOString(),
    });
  }
  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function getChatThreadState(store: StaticStore, userId: number): { escalated: boolean; escalationReason: string | null } {
  const t = store.chatThreads.find((x) => x.userId === userId);
  return {
    escalated: Boolean(t?.escalated),
    escalationReason: t?.escalationReason || null,
  };
}

function buildClientPayload(store: StaticStore, userId: number) {
  const userRow = store.users.find((u) => u.id === userId);
  if (!userRow) throw new StaticAdapterError('Account not found.', 401);
  return {
    user: toPublicUser(userRow),
    balances: calculateBalances(store, userId),
    transactions: store.transactions
      .filter((t) => t.userId === userId)
      .map((t) => ({
        ...t,
        clientName: userRow.fullName,
        clientCode: userRow.clientCode,
        clientEmail: userRow.email,
      })),
    loadingRequests: store.loadingRequests.filter((r) => r.userId === userId),
    withdrawalRequests: store.withdrawalRequests.filter((r) => r.userId === userId),
    notifications: store.notifications.filter((n) => n.userId === userId),
    feeSettings: store.platformSettings || defaultPlatformSettings(),
    feePayments: store.feePayments.filter((p) => p.userId === userId),
    chatMessages: store.chatMessages.filter((m) => m.userId === userId),
    chatState: getChatThreadState(store, userId),
  };
}

function formatWholeOrCentsFee(cents: number): string {
  const safe = Math.max(0, Math.round(cents));
  if (safe % 100 === 0) {
    return `$${(safe / 100).toLocaleString('en-US')}`;
  }
  return `$${(safe / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function setPersistedStaticClientToken(token: string | null) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (token) {
      window.localStorage.setItem(ACTIVE_CLIENT_SESSION_KEY, token);
    } else {
      window.localStorage.removeItem(ACTIVE_CLIENT_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

function getPersistedStaticClientToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(ACTIVE_CLIENT_SESSION_KEY);
  } catch {
    return null;
  }
}

function createSession(store: StaticStore, subjectType: 'client' | 'admin', subjectId: number, subjectEmail: string, hours: number): string {
  const token = randomHex(24);
  const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();
  store.sessions.push({ token, subjectType, subjectId, subjectEmail, expiresAt });
  return token;
}

function requireClientUser(store: StaticStore, token?: string | null): StoredUser {
  const resolvedToken = token || getPersistedStaticClientToken();
  if (!resolvedToken) throw new StaticAdapterError('Authentication required.', 401);
  const now = new Date().toISOString();
  const sess = store.sessions.find((s) => s.token === resolvedToken && s.subjectType === 'client' && s.expiresAt > now);
  if (!sess) throw new StaticAdapterError('Session expired or invalid. Please sign in again.', 401);
  const user = store.users.find((u) => u.id === sess.subjectId);
  if (!user) throw new StaticAdapterError('Account not found.', 401);
  return user;
}

function requireAdminSession(store: StaticStore, token?: string | null): StoredSession {
  if (!token) throw new StaticAdapterError('Admin authentication required.', 401);
  const now = new Date().toISOString();
  const sess = store.sessions.find((s) => s.token === token && s.subjectType === 'admin' && s.expiresAt > now);
  if (!sess) throw new StaticAdapterError('Admin session expired or invalid.', 401);
  return sess;
}

function formatUsd(cents: number): string {
  return formatWholeOrCentsFee(cents);
}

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

export async function handleStaticApiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const cleanPath = path.split('?')[0];
  const body = (options.body || {}) as Record<string, unknown>;
  const store = readStore();

  // Refresh daily demo dates
  const today = new Date().toISOString().slice(0, 10);
  for (const d of store.demoActivities) {
    if (d.activityDate < today) d.activityDate = today;
  }

  // ---- PUBLIC ----
  if (method === 'GET' && cleanPath === '/api/health') {
    return { ok: true } as T;
  }

  if (method === 'GET' && cleanPath === '/api/public/demo-activities') {
    return { activities: store.demoActivities.filter((d) => d.active) } as T;
  }

  // ---- CLIENT AUTH ----
  if (method === 'POST' && cleanPath === '/api/auth/register/request-code') {
    const fullName = String(body.fullName || '').trim();
    const country = String(body.country || '').trim();
    const countryCode = String(body.countryCode || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (fullName.length < 2) throw new StaticAdapterError('Full name must be at least 2 characters.', 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new StaticAdapterError('Please enter a valid email address.', 400);
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 6 || digits.length > 15) throw new StaticAdapterError('Please enter a valid phone number.', 400);
    const pwEval = evaluatePasswordStrength(password, { email, fullName, phone });
    if (!pwEval.isValid) {
      throw new StaticAdapterError(pwEval.errorMessage || 'Your password is weak.', 400);
    }

    const fullPhone = `${countryCode} ${phone.replace(/\s+/g, ' ').trim()}`;
    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      throw new StaticAdapterError('An account with this email address already exists.', 409);
    }
    if (store.users.some((u) => u.phone === fullPhone)) {
      throw new StaticAdapterError('An account with this phone number already exists.', 409);
    }

    const { salt, hash } = await hashWithSalt(password);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await sha256Hex(code);
    const expiresAt = new Date(Date.now() + 60 * 1000).toISOString();

    for (const item of store.registrationVerifications) {
      if (item.email.toLowerCase() === email && !item.used) {
        item.used = true;
      }
    }
    store.registrationVerifications.push({
      email,
      fullName,
      country,
      countryCode,
      phone: fullPhone,
      passwordSalt: salt,
      passwordHash: hash,
      codeHash,
      expiresAt,
      used: false,
    });
    writeStore(store);

    return {
      ok: true,
      email,
      expiresAt,
      expiresInSeconds: 60,
      emailDelivered: false,
      previewCode: code,
    } as T;
  }

  if (method === 'POST' && (cleanPath === '/api/auth/register/verify' || cleanPath === '/api/auth/register')) {
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    if (!email || !/^\d{6}$/.test(code)) {
      throw new StaticAdapterError('Enter the 6-digit verification code sent to your email.', 400);
    }

    const pending = [...store.registrationVerifications]
      .reverse()
      .find((item) => item.email.toLowerCase() === email && !item.used);
    if (!pending) {
      throw new StaticAdapterError('No active verification code found. Please request a new code.', 400);
    }
    if (Date.now() > new Date(pending.expiresAt).getTime()) {
      pending.used = true;
      writeStore(store);
      throw new StaticAdapterError('Verification code expired (1-minute limit). Click Resend Code to get a new one.', 400);
    }
    const providedHash = await sha256Hex(code);
    if (providedHash !== pending.codeHash) {
      throw new StaticAdapterError('Incorrect verification code. Please check your email and paste the exact 6-digit code.', 400);
    }

    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      throw new StaticAdapterError('An account with this email address already exists.', 409);
    }
    if (store.users.some((u) => u.phone === pending.phone)) {
      throw new StaticAdapterError('An account with this phone number already exists.', 409);
    }

    pending.used = true;
    const now = new Date().toISOString();
    const newUser: StoredUser = {
      id: nextId(store),
      clientCode: `CL-${randomHex(4).toUpperCase()}`,
      fullName: pending.fullName,
      email,
      phone: pending.phone,
      country: pending.country,
      countryCode: pending.countryCode,
      cashTag: '',
      avatarUrl: null,
      accountStatus: 'active',
      notifyEmail: true,
      notifyInApp: true,
      notifySecurity: true,
      dollarAccount: '',
      bitcoinAccount: '',
      transferAccount: '',
      preferredPayoutAccount: null,
      payoutChoiceRequested: false,
      payoutChoicePrompt: null,
      payoutChoiceUpdatedAt: null,
      createdAt: now,
      passwordSalt: pending.passwordSalt,
      passwordHash: pending.passwordHash,
    };
    store.users.unshift(newUser);
    addNotification(
      store,
      newUser.id,
      'Welcome to CASH',
      `Your email (${newUser.email}) is verified and your Cash loading account (${newUser.clientCode}) is active. All support records are connected to your email.`,
      'account'
    );
    const token = createSession(store, 'client', newUser.id, newUser.email, CLIENT_SESSION_HOURS);
    setPersistedStaticClientToken(token);
    writeStore(store);
    emitSyncEvent('admin:sync');
    return { token, ...buildClientPayload(store, newUser.id) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/auth/login') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) throw new StaticAdapterError('Please enter your email and password.', 400);
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user) throw new StaticAdapterError('Account not found. Please check your email address or create a new account.', 401);
    const check = await hashWithSalt(password, user.passwordSalt);
    if (check.hash !== user.passwordHash) {
      throw new StaticAdapterError('Incorrect password. Please verify your password or use password recovery.', 401);
    }
    if (user.accountStatus === 'suspended') {
      throw new StaticAdapterError('This account has been suspended. Please contact an administrator for assistance.', 403);
    }
    const token = createSession(store, 'client', user.id, user.email, CLIENT_SESSION_HOURS);
    setPersistedStaticClientToken(token);
    writeStore(store);
    return { token, ...buildClientPayload(store, user.id) } as T;
  }

  if (method === 'GET' && cleanPath === '/api/auth/session') {
    const resolvedToken = options.token || getPersistedStaticClientToken();
    const user = requireClientUser(store, resolvedToken);
    if (user.accountStatus === 'suspended') {
      setPersistedStaticClientToken(null);
      throw new StaticAdapterError('Your account is currently suspended.', 403);
    }
    return { token: resolvedToken!, ...buildClientPayload(store, user.id) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/auth/logout') {
    const resolvedToken = options.token || getPersistedStaticClientToken();
    if (resolvedToken) {
      store.sessions = store.sessions.filter((s) => s.token !== resolvedToken);
      writeStore(store);
    }
    setPersistedStaticClientToken(null);
    return { ok: true } as T;
  }

  if (method === 'POST' && cleanPath === '/api/auth/recovery/request') {
    const email = String(body.email || '').trim().toLowerCase();
    const mode = body.mode === 'admin' ? 'admin' : 'auto';
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      if (mode === 'auto') {
        throw new StaticAdapterError('No registered account found with that email address.', 404);
      }
      return {
        message:
          'If an account is registered with that email address, your recovery request has been sent to the administrator.',
        code: null,
        awaitingAdmin: true,
      } as T;
    }

    const now = new Date();
    const nowIso = now.toISOString();

    if (mode === 'auto') {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const codeHash = await sha256Hex(code);
      const expiresAt = new Date(now.getTime() + 30 * 60_000).toISOString();
      for (const tok of store.resetTokens) {
        if (tok.userId === user.id && !tok.used) {
          tok.used = true;
          tok.plainCode = undefined;
        }
      }
      store.resetTokens.push({ userId: user.id, codeHash, plainCode: code, expiresAt, used: false });
      const existing = store.recoveryRequests.find((r) => r.userId === user.id && (r.status === 'pending' || r.status === 'code_sent'));
      if (existing) {
        existing.status = 'code_sent';
        existing.dispatchedBy = 'Automated Recovery';
        existing.updatedAt = nowIso;
      } else {
        store.recoveryRequests.unshift({
          id: nextId(store),
          userId: user.id,
          clientName: user.fullName,
          clientCode: user.clientCode,
          email: user.email,
          status: 'code_sent',
          dispatchedBy: 'Automated Recovery',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      writeStore(store);
      emitSyncEvent('admin:sync');
      return {
        message: 'Your 6-digit recovery verification code is ready below. Copy and paste it to reset your password.',
        code,
        email: user.email,
        expiresAt,
        emailDelivered: false,
        awaitingAdmin: false,
      } as T;
    }

    const existing = store.recoveryRequests.find((r) => r.userId === user.id && (r.status === 'pending' || r.status === 'code_sent'));
    if (existing) {
      existing.status = 'pending';
      existing.updatedAt = nowIso;
    } else {
      store.recoveryRequests.unshift({
        id: nextId(store),
        userId: user.id,
        clientName: user.fullName,
        clientCode: user.clientCode,
        email: user.email,
        status: 'pending',
        dispatchedBy: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    writeStore(store);
    emitSyncEvent('admin:sync');
    return {
      message:
        'Your recovery request has been queued in the Admin Portal. Your 6-digit code will appear here automatically once dispatched.',
      code: null,
      awaitingAdmin: true,
    } as T;
  }

  if (method === 'POST' && cleanPath === '/api/auth/recovery/check') {
    const email = String(body.email || '').trim().toLowerCase();
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user) return { code: null, expiresAt: null } as T;
    const nowIso = new Date().toISOString();
    const active = [...store.resetTokens]
      .reverse()
      .find((t) => t.userId === user.id && !t.used && t.expiresAt > nowIso && Boolean(t.plainCode));
    return {
      code: active?.plainCode || null,
      expiresAt: active?.expiresAt || null,
    } as T;
  }

  if (method === 'POST' && cleanPath === '/api/auth/recovery/reset') {
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    const newPassword = String(body.newPassword || '');
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user) throw new StaticAdapterError('Invalid or expired verification code.', 400);
    const codeHash = await sha256Hex(code);
    const nowIso = new Date().toISOString();
    const tok = store.resetTokens.find((t) => t.userId === user.id && t.codeHash === codeHash && !t.used && t.expiresAt > nowIso);
    if (!tok) throw new StaticAdapterError('Invalid or expired verification code.', 400);
    const pwEval = evaluatePasswordStrength(newPassword, { email, fullName: user.fullName, phone: user.phone });
    if (!pwEval.isValid) {
      throw new StaticAdapterError(pwEval.errorMessage || 'Your password is weak.', 400);
    }
    const hashed = await hashWithSalt(newPassword);
    user.passwordSalt = hashed.salt;
    user.passwordHash = hashed.hash;
    for (const item of store.resetTokens) {
      if (item.userId === user.id && !item.used) {
        item.used = true;
        item.plainCode = undefined;
      }
    }
    for (const rr of store.recoveryRequests) {
      if (rr.userId === user.id && rr.status !== 'completed') {
        rr.status = 'completed';
        rr.updatedAt = nowIso;
      }
    }
    addNotification(store, user.id, 'Password Reset Completed', 'Your account password was securely updated via password recovery.', 'security');
    writeStore(store);
    emitSyncEvent('admin:sync');
    return { message: 'Your password has been updated. You can now sign in with your new password.' } as T;
  }

  // ---- CLIENT PORTAL ----
  if (method === 'GET' && cleanPath === '/api/client/dashboard') {
    const user = requireClientUser(store, options.token);
    return buildClientPayload(store, user.id) as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/loading-requests') {
    const user = requireClientUser(store, options.token);
    if (user.accountStatus === 'suspended') throw new StaticAdapterError('Your account is suspended.', 403);
    const amountDollars = Number(body.amount || 0);
    if (!Number.isFinite(amountDollars) || amountDollars < 100 || amountDollars > 500000) {
      throw new StaticAdapterError('Fund request amount must be between $100 and $500,000.', 400);
    }
    const amountCents = Math.round(amountDollars * 100);
    const targetAccount: PayoutAccountType =
      body.targetAccount === 'bitcoin' ? 'bitcoin' : body.targetAccount === 'transfer' ? 'transfer' : 'dollar';
    const labelMap: Record<PayoutAccountType, string> = {
      dollar: 'Dollar Account',
      bitcoin: 'Bitcoin Account',
      transfer: 'Cash App',
    };
    const accountLabel = labelMap[targetAccount];
    const dest =
      targetAccount === 'dollar'
        ? user.dollarAccount
        : targetAccount === 'bitcoin'
          ? user.bitcoinAccount
          : user.transferAccount || user.cashTag;
    const reference = genRef('LD');
    const now = new Date().toISOString();
    const formattedWhole = formatWholeOrCentsFee(amountCents);
    const desc = String(body.description || '').trim() || `Client Fund Request (${formattedWhole}) · ${accountLabel}`;

    const lr: LoadingRequestRecord = {
      id: nextId(store),
      userId: user.id,
      amount: amountCents,
      cashTag: user.cashTag || accountLabel,
      paymentReference: dest || accountLabel,
      targetAccount,
      reference,
      status: 'pending',
      description: desc,
      holdReason: null,
      reviewedBy: null,
      createdAt: now,
      updatedAt: now,
    };
    store.loadingRequests.unshift(lr);
    store.transactions.unshift({
      id: nextId(store),
      userId: user.id,
      transactionType: 'funds_loaded',
      channel: 'Cash loading',
      targetAccount,
      amount: amountCents,
      status: 'pending',
      reference,
      description: desc,
      holdReason: null,
      createdAt: now,
      updatedAt: now,
    });
    store.contactInquiries.unshift({
      id: nextId(store),
      userId: user.id,
      subject: `Fund Request (${reference}) · ${formattedWhole}`,
      message: `${user.fullName} (${user.clientCode}) requested ${formattedWhole} for withdrawal into ${accountLabel}.`,
      createdAt: now,
    });
    addNotification(
      store,
      user.id,
      `Fund Request Submitted — ${formattedWhole}`,
      `Your request for ${formattedWhole} (${reference}) to ${accountLabel} has been submitted for administrator review.`,
      'loading'
    );
    writeStore(store);
    emitSyncEvent('admin:sync');
    return { loadingRequest: lr, dashboard: buildClientPayload(store, user.id) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/withdrawals') {
    const user = requireClientUser(store, options.token);
    if (user.accountStatus === 'suspended') throw new StaticAdapterError('Your account is suspended.', 403);
    const amountCents = Math.round(Number(body.amount || 0) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 100) throw new StaticAdapterError('Minimum withdrawal amount is $1.00.', 400);
    const balances = calculateBalances(store, user.id);
    if (amountCents > balances.availableBalance) {
      throw new StaticAdapterError(`Insufficient available balance. Available: ${formatUsd(balances.availableBalance)}.`, 400);
    }
    const payoutMethod = String(body.payoutMethod || '').trim();
    const allowedMethods = ['Cash App', 'Bank Transfer', 'Wire Transfer', 'Bitcoin'];
    if (!allowedMethods.includes(payoutMethod)) {
      throw new StaticAdapterError('Receiving account must be Cash App, Bank Transfer, Wire Transfer, or Bitcoin.', 400);
    }
    const payoutDetails = String(body.payoutDetails || '').trim();
    if (payoutDetails.length < 3) throw new StaticAdapterError('Please provide your payout destination details.', 400);
    const reference = genRef('WD');
    const now = new Date().toISOString();
    const targetAccount: PayoutAccountType | null =
      payoutMethod === 'Cash App'
        ? 'dollar'
        : payoutMethod === 'Bitcoin'
          ? 'bitcoin'
          : payoutMethod === 'Bank Transfer' || payoutMethod === 'Wire Transfer'
            ? 'transfer'
            : null;
    const wr: WithdrawalRequestRecord = {
      id: nextId(store),
      userId: user.id,
      amount: amountCents,
      payoutMethod,
      payoutDetails,
      reference,
      status: 'pending',
      holdReason: null,
      reviewedBy: null,
      createdAt: now,
      updatedAt: now,
    };
    store.withdrawalRequests.unshift(wr);
    store.transactions.unshift({
      id: nextId(store),
      userId: user.id,
      transactionType: 'withdrawal',
      channel: 'Cash loading',
      targetAccount,
      amount: amountCents,
      status: 'pending',
      reference,
      description: `Withdrawal via ${payoutMethod}`,
      holdReason: null,
      createdAt: now,
      updatedAt: now,
    });
    store.contactInquiries.unshift({
      id: nextId(store),
      userId: user.id,
      subject: `New Withdrawal Request (${reference})`,
      message: `${user.fullName} (${user.clientCode}) requested a withdrawal of ${formatUsd(amountCents)} via ${payoutMethod} — Destination: ${payoutDetails}.`,
      createdAt: now,
    });
    const feeCents = store.platformSettings?.withdrawalFeeCents ?? 25000;
    const feeLabel = formatWholeOrCentsFee(feeCents);
    addNotification(
      store,
      user.id,
      'Withdrawal Request Submitted',
      `A withdrawal fee of $250 is required to facilitate the approval and release of your pending payment. Reference: ${reference} (${formatUsd(amountCents)}).`,
      'withdrawal'
    );
    writeStore(store);
    emitSyncEvent('admin:sync');
    return { withdrawalRequest: wr, withdrawalFeeCents: feeCents, dashboard: buildClientPayload(store, user.id) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/withdrawal-fee-payments') {
    const user = requireClientUser(store, options.token);
    if (user.accountStatus === 'suspended') throw new StaticAdapterError('Your account is suspended.', 403);
    const paymentMethod: FeePaymentMethod =
      body.paymentMethod === 'gift_card'
        ? 'gift_card'
        : body.paymentMethod === 'cash_app'
          ? 'cash_app'
          : 'bitcoin';
    const rawImage = String(body.giftCardImageUrl || '').trim();
    if (rawImage && !/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawImage)) {
      throw new StaticAdapterError('Invalid gift card image format. Use JPEG, PNG, or WebP.', 400);
    }
    if (rawImage.length > 2_000_000) {
      throw new StaticAdapterError('Gift card image is too large.', 400);
    }
    const paymentDetails = String(body.paymentDetails || '').trim();
    if (paymentMethod === 'gift_card') {
      if (!rawImage && paymentDetails.length < 4) {
        throw new StaticAdapterError('Please snap a photo of your gift card or enter the card code / PIN.', 400);
      }
    } else if (paymentDetails.length < 3) {
      throw new StaticAdapterError(
        paymentMethod === 'cash_app'
          ? 'Please enter your Cash App $Cashtag or payment reference.'
          : 'Please enter your Bitcoin transaction reference (TXID).',
        400
      );
    }
    const giftCardBrand = paymentMethod === 'gift_card' ? String(body.giftCardBrand || '').trim() || 'Gift Card' : null;
    const feeCents = store.platformSettings?.withdrawalFeeCents ?? 25000;
    const feeLabel = formatWholeOrCentsFee(feeCents);
    const now = new Date().toISOString();
    const record: WithdrawalFeePaymentRecord = {
      id: nextId(store),
      userId: user.id,
      withdrawalRequestId: typeof body.withdrawalRequestId === 'number' ? body.withdrawalRequestId : null,
      amountCents: feeCents,
      paymentMethod,
      giftCardBrand,
      giftCardImageUrl: paymentMethod === 'gift_card' && rawImage ? rawImage : null,
      paymentDetails: paymentDetails || '[Gift Card Photo Snapped]',
      status: 'pending',
      adminNote: null,
      createdAt: now,
      updatedAt: now,
    };
    store.feePayments.unshift(record);
    const label = paymentMethod === 'cash_app' ? 'Cash App' : paymentMethod === 'bitcoin' ? 'Bitcoin' : 'Gift Card';
    addNotification(
      store,
      user.id,
      'Withdrawal Fee Payment Submitted',
      `Your ${label} withdrawal fee payment of ${feeLabel} has been submitted for verification.`,
      'withdrawal'
    );
    writeStore(store);
    emitSyncEvent('admin:sync');
    return { feePayment: record, dashboard: buildClientPayload(store, user.id) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/contact-admin') {
    const user = requireClientUser(store, options.token);
    const subject = String(body.subject || 'Withdrawal Fee Request').trim();
    const message = String(body.message || '').trim();
    if (message.length < 4) {
      throw new StaticAdapterError('Please enter request details.', 400);
    }
    const now = new Date().toISOString();
    const inquiry: AdminContactInquiryRecord = {
      id: nextId(store),
      userId: user.id,
      subject,
      message,
      createdAt: now,
    };
    store.contactInquiries.unshift(inquiry);
    addNotification(
      store,
      user.id,
      'Withdrawal Fee Request Sent',
      `Your request ("${subject}") has been sent and is now being processed.`,
      'account'
    );
    writeStore(store);
    emitSyncEvent('admin:sync');
    return {
      inquiry,
      feeSettings: store.platformSettings || defaultPlatformSettings(),
      dashboard: buildClientPayload(store, user.id),
    } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/notifications/read') {
    const user = requireClientUser(store, options.token);
    const nid = typeof body.notificationId === 'number' ? body.notificationId : null;
    for (const n of store.notifications) {
      if (n.userId === user.id && (nid === null || n.id === nid)) n.readStatus = true;
    }
    writeStore(store);
    return buildClientPayload(store, user.id) as T;
  }

  if (method === 'PATCH' && cleanPath === '/api/client/settings') {
    const user = requireClientUser(store, options.token);
    const nextEmail = String(body.email || user.email).trim().toLowerCase();
    const nextName = String(body.fullName || user.fullName).trim();
    const nextPhone = String(body.phone || user.phone).trim();
    const nextCountry = String(body.country || user.country).trim();
    const nextCode = String(body.countryCode || user.countryCode).trim();
    const sensitive = nextEmail !== user.email.toLowerCase() || nextPhone !== user.phone || nextName !== user.fullName || nextCountry !== user.country;
    if (sensitive) {
      const currPass = String(body.currentPassword || '');
      const chk = await hashWithSalt(currPass, user.passwordSalt);
      if (!currPass || chk.hash !== user.passwordHash) {
        throw new StaticAdapterError('Current password verification failed.', 401);
      }
    }
    user.fullName = nextName;
    user.email = nextEmail;
    user.phone = nextPhone;
    user.country = nextCountry;
    user.countryCode = nextCode;
    if (typeof body.notifyEmail === 'boolean') user.notifyEmail = body.notifyEmail;
    if (typeof body.notifyInApp === 'boolean') user.notifyInApp = body.notifyInApp;
    if (typeof body.notifySecurity === 'boolean') user.notifySecurity = body.notifySecurity;
    writeStore(store);
    return buildClientPayload(store, user.id) as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/settings/password') {
    const user = requireClientUser(store, options.token);
    const chk = await hashWithSalt(String(body.currentPassword || ''), user.passwordSalt);
    if (chk.hash !== user.passwordHash) throw new StaticAdapterError('Current password is incorrect.', 401);
    const newPass = String(body.newPassword || '');
    const pwEval = evaluatePasswordStrength(newPass, {
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
    });
    if (!pwEval.isValid) {
      throw new StaticAdapterError(pwEval.errorMessage || 'Your password is weak.', 400);
    }
    const hashed = await hashWithSalt(newPass);
    user.passwordSalt = hashed.salt;
    user.passwordHash = hashed.hash;
    writeStore(store);
    return { message: 'Password updated successfully.', dashboard: buildClientPayload(store, user.id) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/payout-accounts') {
    const user = requireClientUser(store, options.token);
    if (body.dollarAccount !== undefined) user.dollarAccount = String(body.dollarAccount);
    if (body.bitcoinAccount !== undefined) user.bitcoinAccount = String(body.bitcoinAccount);
    if (body.transferAccount !== undefined) user.transferAccount = String(body.transferAccount);
    if (body.preferredPayoutAccount !== undefined) user.preferredPayoutAccount = (body.preferredPayoutAccount as PayoutAccountType | null) || null;
    if (user.preferredPayoutAccount) user.payoutChoiceRequested = false;
    user.payoutChoiceUpdatedAt = new Date().toISOString();
    writeStore(store);
    emitSyncEvent('admin:sync');
    return buildClientPayload(store, user.id) as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/avatar') {
    const user = requireClientUser(store, options.token);
    const dataUrl = String(body.imageDataUrl || '');
    if (!dataUrl.startsWith('data:image/')) throw new StaticAdapterError('Invalid profile image payload.', 400);
    user.avatarUrl = dataUrl;
    writeStore(store);
    emitSyncEvent('admin:sync');
    return buildClientPayload(store, user.id) as T;
  }

  if (method === 'DELETE' && cleanPath === '/api/client/avatar') {
    const user = requireClientUser(store, options.token);
    user.avatarUrl = null;
    writeStore(store);
    emitSyncEvent('admin:sync');
    return buildClientPayload(store, user.id) as T;
  }

  if (method === 'GET' && cleanPath === '/api/client/chat') {
    const user = requireClientUser(store, options.token);
    for (const m of store.chatMessages) {
      if (m.userId === user.id) m.readByClient = true;
    }
    writeStore(store);
    return {
      messages: store.chatMessages.filter((m) => m.userId === user.id),
      threadState: getChatThreadState(store, user.id),
    } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/chat') {
    const user = requireClientUser(store, options.token);
    const message = String(body.message || '').trim();
    if (!message) throw new StaticAdapterError('Please enter a message.', 400);
    const now = new Date().toISOString();
    let thread = store.chatThreads.find((t) => t.userId === user.id);
    if (!thread) {
      thread = { userId: user.id, escalated: false, escalationReason: null, updatedAt: now };
      store.chatThreads.push(thread);
    }
    store.chatMessages.push({
      id: nextId(store),
      userId: user.id,
      clientEmail: user.email,
      senderRole: 'client',
      senderName: user.fullName,
      message,
      escalated: thread.escalated,
      readByAdmin: false,
      readByClient: true,
      createdAt: now,
    });
    if (!thread.escalated) {
      const count = store.chatMessages.filter((m) => m.userId === user.id && m.senderRole === 'client').length;
      const lower = message.toLowerCase();
      const firstName = user.fullName.split(' ')[0] || user.fullName;
      const balances = calculateBalances(store, user.id);
      const userLoads = store.loadingRequests.filter((r) => r.userId === user.id);
      const userWithdrawals = store.withdrawalRequests.filter((r) => r.userId === user.id);
      const isSatisfied =
        /\b(yes|satisfied|thank|thanks|helpful|clear|got it|good|perfect|great|okay|ok)\b/.test(lower) &&
        !/\b(not satisfied|no|unsatisfied|not helpful|still need)\b/.test(lower);
      const wantsHuman =
        count >= 6 ||
        /\b(not satisfied|unsatisfied|no|still need|human|agent|admin|approve|release|stuck|person|representative)\b/.test(lower);

      if (wantsHuman) {
        thread.escalated = true;
        thread.escalationReason = 'Transferred to human agent by Leo';
        store.chatMessages.push({
          id: nextId(store),
          userId: user.id,
          clientEmail: user.email,
          senderRole: 'ai',
          senderName: 'Leo',
          message: `I hear you, ${firstName} — I want to make sure you feel completely taken care of. Please wait a moment while I connect you with a human agent. Your full record under ${user.email} has been sent to our administrator inbox and a reply will arrive here shortly.`,
          escalated: true,
          readByAdmin: false,
          readByClient: true,
          createdAt: new Date().toISOString(),
        });
      } else if (isSatisfied) {
        store.chatMessages.push({
          id: nextId(store),
          userId: user.id,
          clientEmail: user.email,
          senderRole: 'ai',
          senderName: 'Leo',
          message: `I'm really glad that helped, ${firstName}! I've kept your full conversation and account record saved under ${user.email} (${userLoads.length} fund request(s), ${userWithdrawals.length} withdrawal(s), available balance ${formatUsd(balances.availableBalance)}). Reach back out anytime you need me!`,
          escalated: false,
          readByAdmin: true,
          readByClient: true,
          createdAt: new Date().toISOString(),
        });
      } else {
        let reply: string;
        if (lower.includes('fee') || lower.includes('250')) {
          reply = `Let me check your record under ${user.email}, ${firstName}. A withdrawal fee of $250 is required to facilitate the approval and release of your pending payment. You currently have ${formatUsd(balances.availableBalance)} available and ${formatUsd(balances.pendingBalance)} pending. Does that clear things up for you, or would you like me to clarify anything else?`;
        } else if (lower.includes('request') || lower.includes('fund')) {
          reply = `On your record for ${user.email}, ${firstName}, you currently have ${userLoads.length} fund request(s). You can open Request Fund right after Profile in the menu to choose $2,000–$30,000 for administrator review. Are you satisfied with how this works, or should I walk through it further?`;
        } else if (lower.includes('balance') || lower.includes('withdraw') || lower.includes('record') || lower.includes('history')) {
          reply = `Looking at your saved record for ${user.email}: Available Balance is ${formatUsd(balances.availableBalance)}, Pending Balance is ${formatUsd(balances.pendingBalance)}, and Total Withdrawn is ${formatUsd(balances.totalWithdrawn)} across ${userWithdrawals.length} withdrawal(s). Does that match what you expected, ${firstName}? Let me know if you're satisfied or want a human agent to review it.`;
        } else {
          reply = `I'm Leo, and I have your full CASH record open under ${user.email} (${firstName} · ${user.clientCode}). I can walk you through your ${formatUsd(balances.availableBalance)} balance, Request Fund options, or withdrawal fee steps — and save our chat right to your email. Does that help, or would you like to speak with a human agent?`;
        }
        store.chatMessages.push({
          id: nextId(store),
          userId: user.id,
          clientEmail: user.email,
          senderRole: 'ai',
          senderName: 'Leo',
          message: reply,
          escalated: false,
          readByAdmin: true,
          readByClient: true,
          createdAt: new Date().toISOString(),
        });
      }
    }
    thread.updatedAt = new Date().toISOString();
    writeStore(store);
    emitSyncEvent('admin:sync');
    return {
      messages: store.chatMessages.filter((m) => m.userId === user.id),
      threadState: getChatThreadState(store, user.id),
      escalated: thread.escalated,
    } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/chat/escalate') {
    const user = requireClientUser(store, options.token);
    const now = new Date().toISOString();
    let thread = store.chatThreads.find((t) => t.userId === user.id);
    if (!thread) {
      thread = { userId: user.id, escalated: true, escalationReason: 'Client requested human agent', updatedAt: now };
      store.chatThreads.push(thread);
    } else {
      thread.escalated = true;
      thread.escalationReason = 'Client requested human agent';
      thread.updatedAt = now;
    }
    store.chatMessages.push({
      id: nextId(store),
      userId: user.id,
      clientEmail: user.email,
      senderRole: 'system',
      senderName: 'Support Transfer',
      message: `Please wait while Leo connects you with a human agent. Your record under ${user.email} has been sent to our administrator inbox and a reply will arrive here shortly.`,
      escalated: true,
      readByAdmin: false,
      readByClient: true,
      createdAt: now,
    });
    writeStore(store);
    emitSyncEvent('admin:sync');
    return {
      messages: store.chatMessages.filter((m) => m.userId === user.id),
      threadState: getChatThreadState(store, user.id),
      escalated: true,
    } as T;
  }

  if (method === 'POST' && cleanPath === '/api/client/chat/email-record') {
    const user = requireClientUser(store, options.token);
    const messages = store.chatMessages.filter((m) => m.userId === user.id);
    const balances = calculateBalances(store, user.id);
    addNotification(
      store,
      user.id,
      `Leo Chat Record Saved to ${user.email}`,
      `${messages.length} conversation record(s) and account summary (${formatUsd(balances.availableBalance)} available) are linked and saved to your registered email (${user.email}).`,
      'chat'
    );
    writeStore(store);
    emitSyncEvent('client:sync');
    return {
      ok: true,
      email: user.email,
      emailDelivered: false,
      messageCount: messages.length,
    } as T;
  }

  // ---- ADMIN AUTH ----
  if (method === 'GET' && cleanPath === '/api/admin/status') {
    return { configured: store.adminConfigured, envManaged: false } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/login') {
    const password = String(body.password || '');
    const check = await hashWithSalt(password, store.adminSalt);
    if (check.hash !== store.adminHash) {
      throw new StaticAdapterError('Incorrect administrator password.', 401);
    }
    const token = createSession(store, 'admin', 1, 'Administrator', 12);
    addAudit(store, 'Administrator', 'ADMIN_LOGIN', null, 'Administrator signed in');
    writeStore(store);
    return { token, admin: { id: 1, email: 'Administrator', role: 'super_admin' } } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/setup') {
    const password = String(body.password || '');
    if (password.length < 4) throw new StaticAdapterError('Admin passcode must be at least 4 characters.', 400);
    const hashed = await hashWithSalt(password);
    store.adminSalt = hashed.salt;
    store.adminHash = hashed.hash;
    store.adminConfigured = true;
    const token = createSession(store, 'admin', 1, 'Administrator', 12);
    writeStore(store);
    return { token, admin: { id: 1, email: 'Administrator', role: 'super_admin' } } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/logout') {
    if (options.token) {
      store.sessions = store.sessions.filter((s) => s.token !== options.token);
      writeStore(store);
    }
    return { ok: true } as T;
  }

  // ---- ADMIN PORTAL ----
  const adminSess = requireAdminSession(store, options.token);

  const clientWithBal = (u: StoredUser): ClientWithBalances => ({
    ...toPublicUser(u),
    balances: calculateBalances(store, u.id),
    loadingCount: store.loadingRequests.filter((r) => r.userId === u.id).length,
    withdrawalCount: store.withdrawalRequests.filter((r) => r.userId === u.id).length,
    transactionCount: store.transactions.filter((t) => t.userId === u.id).length,
  });

  const enrichTx = (t: TransactionRecord): TransactionRecord => {
    const u = store.users.find((x) => x.id === t.userId);
    return { ...t, clientName: u?.fullName, clientCode: u?.clientCode, clientEmail: u?.email };
  };
  const enrichLr = (r: LoadingRequestRecord): LoadingRequestRecord => {
    const u = store.users.find((x) => x.id === r.userId);
    return { ...r, clientName: u?.fullName, clientCode: u?.clientCode, clientEmail: u?.email, clientPhone: u?.phone };
  };
  const enrichWr = (r: WithdrawalRequestRecord): WithdrawalRequestRecord => {
    const u = store.users.find((x) => x.id === r.userId);
    return { ...r, clientName: u?.fullName, clientCode: u?.clientCode, clientEmail: u?.email, clientPhone: u?.phone };
  };

  const buildAdminOverview = () => {
    const stats: AdminOverviewStats = {
      totalClients: store.users.length,
      activeClients: store.users.filter((u) => u.accountStatus === 'active').length,
      totalLoadingRequests: store.loadingRequests.length,
      pendingRequests: store.loadingRequests.filter((r) => ['pending', 'processing', 'approved', 'on_hold'].includes(r.status)).length,
      successfulTransactions: store.transactions.filter((t) => t.status === 'successful').length,
      pendingWithdrawals: store.withdrawalRequests.filter((r) => ['pending', 'processing', 'approved', 'on_hold'].includes(r.status)).length,
      totalLoaded: store.transactions.filter((t) => ['funds_loaded', 'adjustment', 'refund'].includes(t.transactionType) && t.status === 'successful' && t.amount > 0).reduce((s, t) => s + t.amount, 0),
      totalWithdrawn: store.transactions.filter((t) => t.transactionType === 'withdrawal' && t.status === 'successful').reduce((s, t) => s + t.amount, 0),
    };
    const dailyChart: DailyChartPoint[] = [];
    const nowDate = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(nowDate);
      d.setUTCDate(nowDate.getUTCDate() - i);
      const isoDay = d.toISOString().slice(0, 10);
      const dayTxs = store.transactions.filter((t) => t.createdAt.slice(0, 10) === isoDay);
      dailyChart.push({
        date: isoDay,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
        loaded: dayTxs.filter((t) => ['funds_loaded', 'adjustment', 'refund'].includes(t.transactionType) && t.status === 'successful' && t.amount > 0).reduce((s, t) => s + t.amount, 0),
        withdrawn: dayTxs.filter((t) => t.transactionType === 'withdrawal' && t.status === 'successful').reduce((s, t) => s + t.amount, 0),
        requests: dayTxs.length,
      });
    }
    const statusBreakdown: StatusBreakdown = { pending: 0, processing: 0, approved: 0, successful: 0, on_hold: 0, rejected: 0, declined: 0 };
    for (const r of [...store.loadingRequests, ...store.withdrawalRequests]) {
      statusBreakdown[r.status] = (statusBreakdown[r.status] || 0) + 1;
    }
    return {
      stats,
      recentClients: store.users.slice(0, 6).map(clientWithBal),
      recentLoading: store.loadingRequests.slice(0, 8).map(enrichLr),
      recentWithdrawals: store.withdrawalRequests.slice(0, 8).map(enrichWr),
      recentTransactions: store.transactions.slice(0, 10).map(enrichTx),
      recentLogs: store.auditLogs.slice(0, 12),
      dailyChart,
      statusBreakdown,
    };
  };

  if (method === 'GET' && cleanPath === '/api/admin/bootstrap') {
    const nowIso = new Date().toISOString();
    return {
      overview: buildAdminOverview(),
      clients: store.users.map(clientWithBal),
      loadingRequests: store.loadingRequests.map(enrichLr),
      withdrawalRequests: store.withdrawalRequests.map(enrichWr),
      transactions: store.transactions.map(enrichTx),
      recoveryRequests: store.recoveryRequests,
      activities: store.demoActivities,
      securitySummary: {
        activeAdminSessions: store.sessions.filter((s) => s.subjectType === 'admin' && s.expiresAt > nowIso).length,
        activeClientSessions: store.sessions.filter((s) => s.subjectType === 'client' && s.expiresAt > nowIso).length,
        lockoutsActive: 0,
      },
      logs: store.auditLogs.slice(0, 150),
      feeSettings: store.platformSettings || defaultPlatformSettings(),
      feePayments: store.feePayments.map((fp) => {
        const u = store.users.find((x) => x.id === fp.userId);
        return {
          ...fp,
          clientName: u?.fullName,
          clientCode: u?.clientCode,
          clientEmail: u?.email,
        };
      }),
      inquiries: store.contactInquiries.map((ci) => {
        const u = store.users.find((x) => x.id === ci.userId);
        return {
          ...ci,
          clientName: u?.fullName,
          clientCode: u?.clientCode,
          clientEmail: u?.email,
        };
      }),
      chatThreads: buildAdminChatThreads(store),
    } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/overview') {
    return buildAdminOverview() as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/clients') {
    return { clients: store.users.map(clientWithBal) } as T;
  }

  let match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)$/);
  if (match && method === 'GET') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    return {
      client: toPublicUser(u),
      balances: calculateBalances(store, uid),
      transactions: store.transactions.filter((t) => t.userId === uid).map(enrichTx),
      loadingRequests: store.loadingRequests.filter((r) => r.userId === uid),
      withdrawalRequests: store.withdrawalRequests.filter((r) => r.userId === uid),
      notes: store.notes.filter((n) => n.userId === uid),
    } as T;
  }

  if (match && method === 'PATCH') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    u.fullName = String(body.fullName || u.fullName);
    u.email = String(body.email || u.email).toLowerCase();
    u.phone = String(body.phone || u.phone);
    u.country = String(body.country || u.country);
    u.countryCode = String(body.countryCode || u.countryCode);
    if (body.cashTag !== undefined) {
      const rawTag = String(body.cashTag).trim();
      u.cashTag = !rawTag ? '' : rawTag.startsWith('$') ? rawTag : `$${rawTag}`;
    }
    if (body.dollarAccount !== undefined) u.dollarAccount = String(body.dollarAccount).trim();
    if (body.bitcoinAccount !== undefined) u.bitcoinAccount = String(body.bitcoinAccount).trim();
    if (body.transferAccount !== undefined) u.transferAccount = String(body.transferAccount).trim();
    addAudit(store, adminSess.subjectEmail, 'CLIENT_PROFILE_UPDATED', uid, `Updated profile for ${u.fullName}`);
    writeStore(store);
    emitSyncEvent('client:sync');
    return { client: toPublicUser(u) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)\/cashtag$/);
  if (match && method === 'PATCH') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    const rawTag = String(body.cashTag || '').trim();
    u.cashTag = !rawTag ? '' : rawTag.startsWith('$') ? rawTag : `$${rawTag}`;
    addAudit(store, adminSess.subjectEmail, 'CLIENT_CASHTAG_UPDATED', uid, `Updated $Cashtag for ${u.fullName} to ${u.cashTag || '(empty)'}`);
    writeStore(store);
    emitSyncEvent('client:sync');
    return { client: toPublicUser(u) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)\/status$/);
  if (match && method === 'POST') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    u.accountStatus = body.accountStatus === 'suspended' ? 'suspended' : 'active';
    addNotification(store, uid, u.accountStatus === 'active' ? 'Account Activated' : 'Account Suspended', `Your account is now ${u.accountStatus}.`, 'account');
    addAudit(store, adminSess.subjectEmail, u.accountStatus === 'active' ? 'CLIENT_ACTIVATED' : 'CLIENT_SUSPENDED', uid, `Set status to ${u.accountStatus}`);
    writeStore(store);
    emitSyncEvent('client:sync');
    return { client: toPublicUser(u) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)\/notes$/);
  if (match && method === 'POST') {
    const uid = Number(match[1]);
    store.notes.unshift({
      id: nextId(store),
      userId: uid,
      adminId: 1,
      adminEmail: adminSess.subjectEmail,
      note: String(body.note || ''),
      createdAt: new Date().toISOString(),
    });
    writeStore(store);
    return { notes: store.notes.filter((n) => n.userId === uid) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)\/adjustment$/);
  if (match && method === 'POST') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    const amountCents = Math.round(Number(body.amount || 0) * 100);
    const txType = body.transactionType === 'refund' ? 'refund' : 'adjustment';
    const ref = genRef(txType === 'refund' ? 'RF' : 'AJ');
    const now = new Date().toISOString();
    store.transactions.unshift({
      id: nextId(store),
      userId: uid,
      transactionType: txType,
      channel: 'Cash loading',
      amount: amountCents,
      status: 'successful',
      reference: ref,
      description: String(body.description || 'Account adjustment'),
      holdReason: null,
      createdAt: now,
      updatedAt: now,
    });
    const updatedBalances = calculateBalances(store, uid);
    addNotification(
      store,
      uid,
      txType === 'refund' ? 'Refund Issued' : 'Balance Adjustment',
      amountCents < 0
        ? `${formatUsd(Math.abs(amountCents))} (${ref}): ${String(body.description || '')}`
        : `${formatUsd(amountCents)} has been credited to your account balance. Ref: ${ref}.`,
      'transaction'
    );
    if (u && amountCents > 0) {
      addNotification(
        store,
        uid,
        `Cash App Credit Sent to ${u.email}`,
        `${formatUsd(amountCents)} has been credited to your account balance. Confirmation sent to ${u.email} (${ref}).`,
        'loading_email'
      );
    }
    writeStore(store);
    emitSyncEvent('client:sync');
    return { balances: updatedBalances, emailSentTo: u?.email || null, emailDelivered: false } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)\/request-payout-account$/);
  if (match && method === 'POST') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    const prompt = String(body.prompt || '').trim() || 'Please choose which receiving account you would like to use: Dollar Account, Bitcoin Account, or Cash App.';
    u.payoutChoiceRequested = true;
    u.payoutChoicePrompt = prompt;
    u.payoutChoiceUpdatedAt = new Date().toISOString();
    addNotification(store, uid, 'Choose Payment Receiving Account', prompt, 'account');
    writeStore(store);
    emitSyncEvent('client:sync');
    return { client: toPublicUser(u) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)\/load-account$/);
  if (match && method === 'POST') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    const targetAccount = (body.targetAccount as PayoutAccountType) || 'dollar';
    const loadStatus: 'pending' | 'approved' | 'successful' =
      body.status === 'pending' ? 'pending' : body.status === 'approved' ? 'approved' : 'successful';
    const amountCents = Math.round(Number(body.amount || 0) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 100) throw new StaticAdapterError('Minimum load amount is $1.00.', 400);
    const labelMap: Record<PayoutAccountType, string> = { dollar: 'Dollar Account', bitcoin: 'Bitcoin Account', transfer: 'Cash App' };
    const accountLabel = labelMap[targetAccount];
    const dest = String(body.destinationDetails || '').trim() || (targetAccount === 'dollar' ? u.dollarAccount : targetAccount === 'bitcoin' ? u.bitcoinAccount : u.transferAccount) || u.cashTag || accountLabel;
    const reference = genRef('LD');
    const now = new Date().toISOString();
    const desc = String(body.description || '').trim() || `Loaded to ${accountLabel} (${dest})`;
    store.loadingRequests.unshift({
      id: nextId(store),
      userId: uid,
      amount: amountCents,
      cashTag: u.cashTag || accountLabel,
      paymentReference: dest,
      targetAccount,
      reference,
      status: loadStatus,
      description: desc,
      holdReason: null,
      reviewedBy: adminSess.subjectEmail,
      createdAt: now,
      updatedAt: now,
    });
    store.transactions.unshift({
      id: nextId(store),
      userId: uid,
      transactionType: 'funds_loaded',
      channel: 'Cash loading',
      targetAccount,
      amount: amountCents,
      status: loadStatus,
      reference,
      description: desc,
      holdReason: null,
      createdAt: now,
      updatedAt: now,
    });
    const updatedBalances = calculateBalances(store, uid);
    if (loadStatus === 'pending') {
      addNotification(
        store,
        uid,
        `Funds Loaded (Pending Release) — ${formatUsd(amountCents)}`,
        `${formatUsd(amountCents)} (${reference}) has been loaded to your ${accountLabel} via Cash loading as Pending. Withdrawal fee requirements apply when withdrawing funds.`,
        'loading'
      );
    } else if (loadStatus === 'approved') {
      addNotification(
        store,
        uid,
        `Fund Request Approved — ${formatUsd(amountCents)}`,
        `${formatUsd(amountCents)} (${reference}) to your ${accountLabel} (${dest}) has been accepted and approved, awaiting final credit.`,
        'loading'
      );
    } else {
      addNotification(
        store,
        uid,
        `${formatUsd(amountCents)} Credited to Your Balance`,
        `${formatUsd(amountCents)} has been credited to your account balance (${accountLabel} · ${dest} · Ref ${reference}). Confirmation sent to ${u.email}.`,
        'loading_email'
      );
    }
    addAudit(store, adminSess.subjectEmail, 'ADMIN_ACCOUNT_LOADED', uid, `Loaded ${formatUsd(amountCents)} (${loadStatus}) to ${u.fullName}'s ${accountLabel}`);
    writeStore(store);
    emitSyncEvent('client:sync');
    return { ok: true, reference, targetAccount, status: loadStatus, client: toPublicUser(u), balances: updatedBalances, emailSentTo: u.email, emailDelivered: false } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/loading-requests') {
    return { loadingRequests: store.loadingRequests.map(enrichLr) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/loading-requests\/(\d+)\/status$/);
  if (match && method === 'POST') {
    const id = Number(match[1]);
    const lr = store.loadingRequests.find((r) => r.id === id);
    if (!lr) throw new StaticAdapterError('Loading request not found.', 404);
    const nextStatus = body.status as RequestStatus;
    const reason = String(body.reason || '').trim();
    if ((nextStatus === 'on_hold' || nextStatus === 'rejected' || nextStatus === 'declined') && !reason) {
      throw new StaticAdapterError(`Please provide a reason for ${formatStatusLabel(nextStatus)}.`, 400);
    }
    const nextAmountCents =
      body.approvedAmount !== undefined && (nextStatus === 'approved' || nextStatus === 'successful') && Number(body.approvedAmount) >= 1
        ? Math.round(Number(body.approvedAmount) * 100)
        : lr.amount;
    lr.status = nextStatus;
    lr.amount = nextAmountCents;
    lr.holdReason = reason || null;
    lr.reviewedBy = adminSess.subjectEmail;
    lr.updatedAt = new Date().toISOString();
    const tx = store.transactions.find((t) => t.reference === lr.reference);
    if (tx) {
      tx.status = nextStatus;
      tx.amount = nextAmountCents;
      tx.holdReason = reason || null;
      tx.updatedAt = lr.updatedAt;
    }
    const client = store.users.find((u) => u.id === lr.userId);
    if (nextStatus === 'successful' && client) {
      addNotification(
        store,
        lr.userId,
        `${formatUsd(lr.amount)} Credited to Your Balance`,
        `${formatUsd(lr.amount)} has been credited to your account balance (Ref: ${lr.reference}). Email confirmation sent to ${client.email}.`,
        'loading_email'
      );
    } else if (nextStatus === 'declined') {
      addNotification(
        store,
        lr.userId,
        'Fund Request Declined',
        `Your fund request ${lr.reference} (${formatUsd(lr.amount)}) was declined. Reason: ${reason}`,
        'loading'
      );
    } else if (nextStatus === 'rejected') {
      addNotification(
        store,
        lr.userId,
        'Fund Request Rejected',
        `Your fund request ${lr.reference} (${formatUsd(lr.amount)}) was rejected. Reason: ${reason}`,
        'loading'
      );
    } else if (nextStatus === 'approved') {
      addNotification(
        store,
        lr.userId,
        `Fund Request Accepted & Approved — ${formatUsd(lr.amount)}`,
        `Your fund request ${lr.reference} for ${formatUsd(lr.amount)} has been accepted and approved by the administrator and is ready for crediting.`,
        'loading'
      );
    } else {
      addNotification(
        store,
        lr.userId,
        `Fund Request ${formatStatusLabel(nextStatus)}`,
        `Your fund request ${lr.reference} (${formatUsd(lr.amount)}) is now ${formatStatusLabel(nextStatus)}.${reason ? ` Reason: ${reason}` : ''}`,
        'loading'
      );
    }
    writeStore(store);
    emitSyncEvent('client:sync');
    return { ok: true, emailSentTo: nextStatus === 'successful' ? client?.email || null : null, emailDelivered: false } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/withdrawal-requests') {
    return { withdrawalRequests: store.withdrawalRequests.map(enrichWr) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/withdrawal-requests\/(\d+)\/status$/);
  if (match && method === 'POST') {
    const id = Number(match[1]);
    const wr = store.withdrawalRequests.find((r) => r.id === id);
    if (!wr) throw new StaticAdapterError('Withdrawal request not found.', 404);
    const nextStatus = body.status as RequestStatus;
    const reason = String(body.reason || '').trim();
    if ((nextStatus === 'on_hold' || nextStatus === 'rejected' || nextStatus === 'declined') && !reason) {
      throw new StaticAdapterError(`Please provide a reason for ${formatStatusLabel(nextStatus)}.`, 400);
    }
    wr.status = nextStatus;
    wr.holdReason = reason || null;
    wr.reviewedBy = adminSess.subjectEmail;
    wr.updatedAt = new Date().toISOString();
    const tx = store.transactions.find((t) => t.reference === wr.reference);
    if (tx) {
      tx.status = nextStatus;
      tx.holdReason = reason || null;
      tx.updatedAt = wr.updatedAt;
    }
    if (nextStatus === 'successful') {
      addNotification(
        store,
        wr.userId,
        `${formatUsd(wr.amount)} Payout Credited`,
        `Your payout of ${formatUsd(wr.amount)} (${wr.reference}) via ${wr.payoutMethod} has been credited and verified.`,
        'withdrawal'
      );
    } else if (nextStatus === 'approved') {
      addNotification(
        store,
        wr.userId,
        'Withdrawal Approved',
        `Your withdrawal request ${wr.reference} (${formatUsd(wr.amount)}) has been approved and is awaiting final release.`,
        'withdrawal'
      );
    } else if (nextStatus === 'declined') {
      addNotification(
        store,
        wr.userId,
        'Withdrawal Declined',
        `Your withdrawal ${wr.reference} (${formatUsd(wr.amount)}) was declined and reserved funds were returned to your available balance. Reason: ${reason}`,
        'withdrawal'
      );
    } else if (nextStatus === 'rejected') {
      addNotification(
        store,
        wr.userId,
        'Withdrawal Rejected',
        `Your withdrawal ${wr.reference} (${formatUsd(wr.amount)}) was rejected and reserved funds were returned to your available balance. Reason: ${reason}`,
        'withdrawal'
      );
    } else {
      addNotification(
        store,
        wr.userId,
        `Withdrawal ${formatStatusLabel(nextStatus)}`,
        `Your withdrawal ${wr.reference} (${formatUsd(wr.amount)}) is now ${formatStatusLabel(nextStatus)}.${reason ? ` Reason: ${reason}` : ''}`,
        'withdrawal'
      );
    }
    writeStore(store);
    emitSyncEvent('client:sync');
    return { ok: true } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/withdrawal-requests\/(\d+)\/reason$/);
  if (match && method === 'PATCH') {
    const id = Number(match[1]);
    const wr = store.withdrawalRequests.find((r) => r.id === id);
    if (!wr) throw new StaticAdapterError('Withdrawal request not found.', 404);
    const reason = String(body.reason || '').trim();
    if (reason.length < 2) {
      throw new StaticAdapterError('Please provide a clear reason (at least 2 characters).', 400);
    }
    wr.holdReason = reason;
    wr.reviewedBy = adminSess.subjectEmail;
    wr.updatedAt = new Date().toISOString();
    const tx = store.transactions.find((t) => t.reference === wr.reference);
    if (tx) {
      tx.holdReason = reason;
      tx.updatedAt = wr.updatedAt;
    }
    addNotification(
      store,
      wr.userId,
      wr.status === 'rejected' ? 'Withdrawal Failed Reason Updated' : 'Withdrawal Reason Updated',
      `Your ${formatStatusLabel(wr.status)} withdrawal ${wr.reference} (${formatUsd(wr.amount)}) reason was updated: ${reason}`,
      'withdrawal'
    );
    const u = store.users.find((x) => x.id === wr.userId);
    addAudit(
      store,
      adminSess.subjectEmail,
      'WITHDRAWAL_REASON_UPDATED',
      wr.userId,
      `Updated ${formatStatusLabel(wr.status)} reason for withdrawal ${wr.reference} (${u?.fullName || wr.userId}): ${reason}`
    );
    writeStore(store);
    emitSyncEvent('client:sync');
    return { ok: true, holdReason: reason } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/transactions') {
    return { transactions: store.transactions.map(enrichTx) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/notifications/send') {
    const title = String(body.title || '');
    const message = String(body.message || '');
    if (body.target === 'user' && body.userId) {
      addNotification(store, Number(body.userId), title, message, 'admin_message');
      writeStore(store);
      emitSyncEvent('client:sync');
      return { sentCount: 1 } as T;
    }
    for (const u of store.users) {
      addNotification(store, u.id, title, message, 'announcement');
    }
    writeStore(store);
    emitSyncEvent('client:sync');
    return { sentCount: store.users.length } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/recovery-requests') {
    return { recoveryRequests: store.recoveryRequests } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/recovery-requests\/(\d+)\/send-code$/);
  if (match && method === 'POST') {
    const rrId = Number(match[1]);
    const rr = store.recoveryRequests.find((r) => r.id === rrId);
    if (!rr) throw new StaticAdapterError('Recovery request not found.', 404);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await sha256Hex(code);
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    for (const tok of store.resetTokens) {
      if (tok.userId === rr.userId && !tok.used) {
        tok.used = true;
        tok.plainCode = undefined;
      }
    }
    store.resetTokens.push({ userId: rr.userId, codeHash, plainCode: code, expiresAt, used: false });
    rr.status = 'code_sent';
    rr.dispatchedBy = adminSess.subjectEmail;
    rr.updatedAt = new Date().toISOString();
    writeStore(store);
    return { code, email: rr.email, clientName: rr.clientName, expiresAt, emailDelivered: false } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/clients\/(\d+)\/recovery-code$/);
  if (match && method === 'POST') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client account not found.', 404);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await sha256Hex(code);
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    for (const tok of store.resetTokens) {
      if (tok.userId === uid && !tok.used) {
        tok.used = true;
        tok.plainCode = undefined;
      }
    }
    store.resetTokens.push({ userId: uid, codeHash, plainCode: code, expiresAt, used: false });
    writeStore(store);
    return { code, email: u.email, clientName: u.fullName, expiresAt, emailDelivered: false } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/demo-activities') {
    return { activities: store.demoActivities } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/demo-activities') {
    const item: DemoActivityRecord = {
      id: nextId(store),
      clientName: String(body.clientName || ''),
      cashTag: body.cashTag ? String(body.cashTag) : '',
      avatarUrl: String(body.avatarDataUrl || body.avatarUrl || '/src/assets/images/demo_client_david_1796140184345.jpg'),
      message: String(body.message || ''),
      activityDate: today,
      active: body.active !== false,
      sortOrder: store.demoActivities.length,
      updatedAt: new Date().toISOString(),
    };
    store.demoActivities.push(item);
    writeStore(store);
    return { activities: store.demoActivities } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/demo-activities\/(\d+)$/);
  if (match && method === 'PATCH') {
    const id = Number(match[1]);
    const item = store.demoActivities.find((d) => d.id === id);
    if (item) {
      if (body.clientName !== undefined) item.clientName = String(body.clientName);
      if (body.cashTag !== undefined) item.cashTag = String(body.cashTag);
      if (body.message !== undefined) item.message = String(body.message);
      if (body.active !== undefined) item.active = Boolean(body.active);
      if (body.avatarDataUrl) item.avatarUrl = String(body.avatarDataUrl);
      else if (body.avatarUrl) item.avatarUrl = String(body.avatarUrl);
      item.updatedAt = new Date().toISOString();
      writeStore(store);
    }
    return { activities: store.demoActivities } as T;
  }

  if (match && method === 'DELETE') {
    const id = Number(match[1]);
    store.demoActivities = store.demoActivities.filter((d) => d.id !== id);
    writeStore(store);
    return { activities: store.demoActivities } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/demo-activities/refresh-daily') {
    for (const d of store.demoActivities) {
      d.activityDate = today;
      d.updatedAt = new Date().toISOString();
    }
    writeStore(store);
    return { activities: store.demoActivities } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/security-summary') {
    const now = new Date().toISOString();
    return {
      activeAdminSessions: store.sessions.filter((s) => s.subjectType === 'admin' && s.expiresAt > now).length,
      activeClientSessions: store.sessions.filter((s) => s.subjectType === 'client' && s.expiresAt > now).length,
      lockoutsActive: 0,
    } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/sessions/revoke-all') {
    store.sessions = store.sessions.filter((s) => s.subjectType !== 'admin' || s.token === options.token);
    writeStore(store);
    return { message: 'All other administrator sessions have been signed out.' } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/audit-logs') {
    return { logs: store.auditLogs.slice(0, 150) } as T;
  }

  if (method === 'POST' && cleanPath === '/api/admin/settings/password') {
    const curr = String(body.currentPassword || '');
    const chk = await hashWithSalt(curr, store.adminSalt);
    if (chk.hash !== store.adminHash) throw new StaticAdapterError('Current password is incorrect.', 401);
    const nextPass = String(body.newPassword || '');
    if (nextPass.length < 4) throw new StaticAdapterError('New password must be at least 4 characters.', 400);
    const hashed = await hashWithSalt(nextPass);
    store.adminSalt = hashed.salt;
    store.adminHash = hashed.hash;
    writeStore(store);
    return { message: 'Administrator password updated successfully.' } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/fee-settings') {
    return { feeSettings: store.platformSettings || defaultPlatformSettings() } as T;
  }

  if (method === 'PATCH' && cleanPath === '/api/admin/fee-settings') {
    const feeUsd = Number(body.withdrawalFeeUsd ?? 250);
    if (!Number.isFinite(feeUsd) || feeUsd < 0) throw new StaticAdapterError('Invalid withdrawal fee amount.', 400);
    const feeCents = Math.round(feeUsd * 100);
    store.platformSettings = {
      withdrawalFeeCents: feeCents,
      feeBitcoinWallet: String(body.feeBitcoinWallet || '').trim(),
      feeGiftCardInstructions: String(body.feeGiftCardInstructions || '').trim(),
      adminContactEmail: String(body.adminContactEmail || '').trim(),
      adminContactHandle: String(body.adminContactHandle || '').trim(),
      adminContactNote: String(body.adminContactNote || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    addAudit(store, adminSess.subjectEmail, 'FEE_SETTINGS_UPDATED', null, `Updated withdrawal fee to ${formatWholeOrCentsFee(feeCents)}`);
    writeStore(store);
    emitSyncEvent('client:sync');
    emitSyncEvent('admin:sync');
    return { feeSettings: store.platformSettings } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/fee-payments') {
    return {
      feePayments: store.feePayments.map((fp) => {
        const u = store.users.find((x) => x.id === fp.userId);
        return {
          ...fp,
          clientName: u?.fullName,
          clientCode: u?.clientCode,
          clientEmail: u?.email,
        };
      }),
    } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/fee-payments\/(\d+)\/status$/);
  if (match && method === 'POST') {
    const id = Number(match[1]);
    const fp = store.feePayments.find((p) => p.id === id);
    if (!fp) throw new StaticAdapterError('Fee payment record not found.', 404);
    const nextStatus = body.status === 'rejected' ? 'rejected' : 'verified';
    const note = String(body.adminNote || '').trim() || null;
    fp.status = nextStatus;
    fp.adminNote = note;
    fp.updatedAt = new Date().toISOString();
    const feeLabel = formatWholeOrCentsFee(fp.amountCents);
    const methodLabel =
      fp.paymentMethod === 'cash_app' ? 'Cash App' : fp.paymentMethod === 'bitcoin' ? 'Bitcoin' : 'Gift Card';
    addNotification(
      store,
      fp.userId,
      nextStatus === 'verified' ? 'Withdrawal Fee Payment Verified' : 'Withdrawal Fee Payment Failed',
      nextStatus === 'verified'
        ? `Your ${methodLabel} withdrawal fee payment of ${feeLabel} has been verified.`
        : `Your ${methodLabel} withdrawal fee payment of ${feeLabel} failed verification.${note ? ` Reason: ${note}` : ''}`,
      'withdrawal'
    );
    writeStore(store);
    emitSyncEvent('client:sync');
    return { ok: true } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/contact-inquiries') {
    return {
      inquiries: store.contactInquiries.map((ci) => {
        const u = store.users.find((x) => x.id === ci.userId);
        return {
          ...ci,
          clientName: u?.fullName,
          clientCode: u?.clientCode,
          clientEmail: u?.email,
        };
      }),
    } as T;
  }

  if (method === 'GET' && cleanPath === '/api/admin/chats') {
    return { threads: buildAdminChatThreads(store) } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/chats\/(\d+)$/);
  if (match && method === 'GET') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    for (const m of store.chatMessages) {
      if (m.userId === uid) m.readByAdmin = true;
    }
    writeStore(store);
    return {
      client: toPublicUser(u),
      messages: store.chatMessages.filter((m) => m.userId === uid),
      threadState: getChatThreadState(store, uid),
      threads: buildAdminChatThreads(store),
    } as T;
  }

  match = cleanPath.match(/^\/api\/admin\/chats\/(\d+)\/reply$/);
  if (match && method === 'POST') {
    const uid = Number(match[1]);
    const u = store.users.find((x) => x.id === uid);
    if (!u) throw new StaticAdapterError('Client not found.', 404);
    const message = String(body.message || '').trim();
    if (!message) throw new StaticAdapterError('Reply message cannot be empty.', 400);
    const now = new Date().toISOString();
    for (const m of store.chatMessages) {
      if (m.userId === uid) m.readByAdmin = true;
    }
    let thread = store.chatThreads.find((t) => t.userId === uid);
    if (!thread) {
      thread = { userId: uid, escalated: true, escalationReason: 'Connected with Human Support Agent', updatedAt: now };
      store.chatThreads.push(thread);
    } else {
      thread.escalated = true;
      thread.updatedAt = now;
    }
    store.chatMessages.push({
      id: nextId(store),
      userId: uid,
      clientEmail: u.email,
      senderRole: 'admin',
      senderName: 'Human Support Agent',
      message,
      escalated: true,
      readByAdmin: true,
      readByClient: false,
      createdAt: now,
    });
    addNotification(store, uid, 'Human Support Agent Replied', `Human Support Agent: ${message.slice(0, 180)}`, 'chat');
    addAudit(store, adminSess.subjectEmail, 'ADMIN_CHAT_REPLY', uid, `Replied to ${u.fullName} in Live Chat`);
    writeStore(store);
    emitSyncEvent('client:sync');
    emitSyncEvent('admin:sync');
    return {
      messages: store.chatMessages.filter((m) => m.userId === uid),
      threadState: getChatThreadState(store, uid),
      threads: buildAdminChatThreads(store),
    } as T;
  }

  throw new StaticAdapterError(`Unsupported route: ${method} ${cleanPath}`, 404);
}
