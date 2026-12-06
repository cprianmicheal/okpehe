import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Bitcoin,
  Briefcase,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  CreditCard,
  Database,
  DollarSign,
  Download,
  Headphones,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  Pencil,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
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
  LoadingRequestRecord,
  PasswordRecoveryRequestRecord,
  PayoutAccountType,
  PlatformFeeSettings,
  RequestStatus,
  StatusBreakdown,
  TransactionRecord,
  TransactionType,
  UserBalances,
  WithdrawalFeePaymentRecord,
  WithdrawalRequestRecord,
} from '../shared/types';
import { apiRequest, ApiError, connectRealtimeSocket, isUsingServerlessBackend } from '../lib/api';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatStatusLabel,
  formatTransactionType,
} from '../lib/format';
import {
  extractClipboardImageFile,
  extractDroppedImageFile,
  processDroppedUriToDataUrl,
  processImageFileToDataUrl,
} from '../lib/imageDrop';
import { CountryFlag } from './CountryFlag';
import { CountrySelect } from './CountrySelect';
import { StatusBadge } from './StatusBadge';

type AdminSection =
  | 'overview'
  | 'clients'
  | 'loading'
  | 'withdrawals'
  | 'fees'
  | 'transactions'
  | 'recovery'
  | 'demo'
  | 'chat'
  | 'notifications'
  | 'management'
  | 'audit'
  | 'settings';

const DEMO_PORTRAIT_PRESETS = [
  { label: 'David', url: '/src/assets/images/demo_client_david_1796140184345.jpg' },
  { label: 'Sarah', url: '/src/assets/images/demo_client_sarah_1796140185469.jpg' },
  { label: 'Michael', url: '/src/assets/images/demo_client_michael_1796140186893.jpg' },
  { label: 'James', url: '/src/assets/images/demo_client_james_1796140185970.jpg' },
];

const FAILED_REASON_PRESETS = [
  'The cashtag is incorrect',
  'The Bitcoin wallet address is incorrect',
  'Bank or wire transfer details are incorrect',
  'Required withdrawal fee has not been paid',
  'Unable to verify receiving account details',
];

const ON_HOLD_REASON_PRESETS = [
  'Awaiting withdrawal fee verification',
  'Pending receiving account confirmation',
  'Additional verification required',
];

async function resizeDemoAvatarToDataUrl(file: File): Promise<string> {
  return processImageFileToDataUrl(file, {
    mode: 'square',
    maxDim: 256,
    quality: 0.86,
    maxBase64Bytes: 750_000,
  });
}

interface AdminPortalProps {
  token: string;
  admin: { id: number | null; email: string; role: string };
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onLogout: () => void;
}

interface OverviewPayload {
  stats: AdminOverviewStats;
  recentClients: ClientWithBalances[];
  recentLoading: LoadingRequestRecord[];
  recentWithdrawals: WithdrawalRequestRecord[];
  recentTransactions: TransactionRecord[];
  recentLogs: AdminActivityLogRecord[];
  dailyChart: DailyChartPoint[];
  statusBreakdown: StatusBreakdown;
}

interface SecuritySummaryPayload {
  activeAdminSessions: number;
  activeClientSessions: number;
  lockoutsActive: number;
}

interface ClientDetailPayload {
  client: ClientUser;
  balances: UserBalances;
  transactions: TransactionRecord[];
  loadingRequests: LoadingRequestRecord[];
  withdrawalRequests: WithdrawalRequestRecord[];
  notes: AccountNoteRecord[];
}

const SLIDE_TRANSITION = {
  initial: { opacity: 0, x: 20 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -20 },
  transition: { duration: 0.2, ease: 'easeOut' as const },
};

export function AdminPortal({ token, admin, theme, onToggleTheme, onLogout }: AdminPortalProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [clients, setClients] = useState<ClientWithBalances[]>([]);
  const [loadingRequests, setLoadingRequests] = useState<LoadingRequestRecord[]>([]);
  const [withdrawalRequests, setWithdrawalRequests] = useState<WithdrawalRequestRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [recoveryRequests, setRecoveryRequests] = useState<PasswordRecoveryRequestRecord[]>([]);
  const [demoActivities, setDemoActivities] = useState<DemoActivityRecord[]>([]);
  const [feeSettings, setFeeSettings] = useState<PlatformFeeSettings | null>(null);
  const [feePayments, setFeePayments] = useState<WithdrawalFeePaymentRecord[]>([]);
  const [contactInquiries, setContactInquiries] = useState<AdminContactInquiryRecord[]>([]);
  const [chatThreads, setChatThreads] = useState<ChatThreadSummary[]>([]);
  const [activeChatUserId, setActiveChatUserId] = useState<number | null>(null);
  const [activeChatClient, setActiveChatClient] = useState<ClientUser | null>(null);
  const [activeChatMessages, setActiveChatMessages] = useState<ChatMessageRecord[]>([]);
  const [activeChatThreadState, setActiveChatThreadState] = useState<{
    escalated: boolean;
    escalationReason: string | null;
  } | null>(null);
  const [chatThreadLoading, setChatThreadLoading] = useState(false);
  const [chatReplyInput, setChatReplyInput] = useState('');
  const [chatReplyBusy, setChatReplyBusy] = useState(false);
  const [chatInboxOpen, setChatInboxOpen] = useState(false);
  const [approvedAmounts, setApprovedAmounts] = useState<Record<number, string>>({});
  const activeChatUserIdRef = useRef<number | null>(null);
  const selectedClientIdRef = useRef<number | null>(null);
  const [securitySummary, setSecuritySummary] = useState<SecuritySummaryPayload | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminActivityLogRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [dispatchedCode, setDispatchedCode] = useState<{
    code: string;
    email: string;
    clientName: string;
    expiresAt: string;
    emailDelivered?: boolean;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);

  // Withdrawal Fee Settings & Moderation State
  const [feeUsdInput, setFeeUsdInput] = useState('250');
  const [feeBtcWalletInput, setFeeBtcWalletInput] = useState('');
  const [feeGiftInstructionsInput, setFeeGiftInstructionsInput] = useState('');
  const [adminContactEmailInput, setAdminContactEmailInput] = useState('');
  const [adminContactHandleInput, setAdminContactHandleInput] = useState('');
  const [adminContactNoteInput, setAdminContactNoteInput] = useState('');
  const [feeSaving, setFeeSaving] = useState(false);
  const [feeNoteById, setFeeNoteById] = useState<Record<number, string>>({});
  const [inspectGiftCardUrl, setInspectGiftCardUrl] = useState<string | null>(null);
  const feeFormInitializedRef = useRef(false);

  // Daily Demo Activity Form state
  const [demoClientName, setDemoClientName] = useState('');
  const [demoCashTag, setDemoCashTag] = useState('');
  const [demoMessage, setDemoMessage] = useState('');
  const [demoAvatarPreset, setDemoAvatarPreset] = useState(DEMO_PORTRAIT_PRESETS[0].url);
  const [demoAvatarDataUrl, setDemoAvatarDataUrl] = useState<string | null>(null);
  const [editingDemoId, setEditingDemoId] = useState<number | null>(null);
  const [demoDragOver, setDemoDragOver] = useState(false);
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});
  const demoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Filters
  const [clientSearch, setClientSearch] = useState('');
  const [loadStatusFilter, setLoadStatusFilter] = useState<'all' | RequestStatus>('all');
  const [wdStatusFilter, setWdStatusFilter] = useState<'all' | RequestStatus>('all');
  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | TransactionType>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | RequestStatus>('all');

  // Client Profile Modal / Drawer
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [clientDetail, setClientDetail] = useState<ClientDetailPayload | null>(null);
  const [clientDetailLoading, setClientDetailLoading] = useState(false);
  const [editClientMode, setEditClientMode] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editCountryCode, setEditCountryCode] = useState('');
  const [editCashTag, setEditCashTag] = useState('');
  const [editDollarAccount, setEditDollarAccount] = useState('');
  const [editBitcoinAccount, setEditBitcoinAccount] = useState('');
  const [editTransferAccount, setEditTransferAccount] = useState('');
  const [quickCashTag, setQuickCashTag] = useState('');
  const [inlineCashTagClientId, setInlineCashTagClientId] = useState<number | null>(null);
  const [inlineCashTagValue, setInlineCashTagValue] = useState('');
  const [inlineCashTagSaving, setInlineCashTagSaving] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [adjType, setAdjType] = useState<'adjustment' | 'refund'>('adjustment');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjDesc, setAdjDesc] = useState('');
  const [payoutAskPrompt, setPayoutAskPrompt] = useState(
    'Please choose which receiving account you want to use for your payment: Dollar Account, Bitcoin Account, or Cash App.'
  );

  // Dashboard Direct Account Load state
  const [dashLoadClientId, setDashLoadClientId] = useState<number>(0);
  const [dashLoadAccount, setDashLoadAccount] = useState<PayoutAccountType>('bitcoin');
  const [dashLoadAmount, setDashLoadAmount] = useState('');
  const [dashLoadDest, setDashLoadDest] = useState('');
  const [dashLoadNote, setDashLoadNote] = useState('');
  const [dashLoadStatus, setDashLoadStatus] = useState<'pending' | 'approved' | 'successful'>('successful');
  const [dashLoadSubmitting, setDashLoadSubmitting] = useState(false);

  // Client Drawer Direct Account Load state
  const [drawerLoadAccount, setDrawerLoadAccount] = useState<PayoutAccountType>('bitcoin');
  const [drawerLoadAmount, setDrawerLoadAmount] = useState('');
  const [drawerLoadDest, setDrawerLoadDest] = useState('');
  const [drawerLoadNote, setDrawerLoadNote] = useState('');
  const [drawerLoadStatus, setDrawerLoadStatus] = useState<'pending' | 'approved' | 'successful'>('successful');
  const [drawerLoadSubmitting, setDrawerLoadSubmitting] = useState(false);

  // Status Action Modal (for hold / failed reasons, cash loading approval confirmation, or detail view)
  const [inspectLoad, setInspectLoad] = useState<LoadingRequestRecord | null>(null);
  const [inspectWithdrawal, setInspectWithdrawal] = useState<WithdrawalRequestRecord | null>(null);
  const [statusPrompt, setStatusPrompt] = useState<{
    mode?: 'change_status' | 'edit_reason';
    kind: 'loading' | 'withdrawal';
    id: number;
    reference: string;
    targetStatus: RequestStatus;
    clientName: string;
  } | null>(null);
  const [cashCreditConfirm, setCashCreditConfirm] = useState<
    | {
        mode: 'direct_load';
        clientId: number;
        clientName: string;
        targetAccount: PayoutAccountType;
        amountStr: string;
        parsedAmount: number;
        destinationDetails: string;
        description: string;
        source: 'dashboard' | 'drawer';
      }
    | {
        mode: 'loading_request';
        id: number;
        reference: string;
        clientName: string;
        amountCents: number;
        approvedAmountUsd?: number;
      }
    | null
  >(null);
  const [statusReason, setStatusReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Notification composer
  const [notifTarget, setNotifTarget] = useState<'all' | 'user'>('all');
  const [notifUserId, setNotifUserId] = useState<number>(0);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [notifSending, setNotifSending] = useState(false);

  // Management sub-tab
  const [mgmtTab, setMgmtTab] = useState<
    'clients' | 'balances' | 'loading' | 'withdrawals' | 'transactions' | 'notifications' | 'accounts' | 'audit'
  >('balances');

  // Admin password change
  const [adminCurrPass, setAdminCurrPass] = useState('');
  const [adminNewPass, setAdminNewPass] = useState('');
  const [adminConfirmPass, setAdminConfirmPass] = useState('');
  const [adminPassMsg, setAdminPassMsg] = useState<string | null>(null);
  const [adminPassErr, setAdminPassErr] = useState<string | null>(null);

  // Global Supabase sync & snapshot transfer state
  const [globalSyncInfo, setGlobalSyncInfo] = useState<{
    health: { configured: boolean; connected: boolean; reason?: string };
    warnings: string[];
    localCounts: Record<string, number>;
    remoteCounts: Record<string, number>;
    runtime: 'serverless' | 'server';
    schemaSql: string;
  } | null>(null);
  const [globalSyncLoading, setGlobalSyncLoading] = useState(false);
  const [globalSyncMsg, setGlobalSyncMsg] = useState<string | null>(null);
  const [globalSyncErr, setGlobalSyncErr] = useState<string | null>(null);
  const [copiedSchemaSql, setCopiedSchemaSql] = useState(false);
  const snapshotInputRef = useRef<HTMLInputElement | null>(null);

  const loadAllAdminData = async () => {
    try {
      const boot = await apiRequest<{
        overview: OverviewPayload;
        clients: ClientWithBalances[];
        loadingRequests: LoadingRequestRecord[];
        withdrawalRequests: WithdrawalRequestRecord[];
        transactions: TransactionRecord[];
        recoveryRequests: PasswordRecoveryRequestRecord[];
        activities: DemoActivityRecord[];
        securitySummary: SecuritySummaryPayload;
        logs: AdminActivityLogRecord[];
        feeSettings: PlatformFeeSettings;
        feePayments: WithdrawalFeePaymentRecord[];
        inquiries: AdminContactInquiryRecord[];
        chatThreads?: ChatThreadSummary[];
      }>('/api/admin/bootstrap', { token });

      setOverview(boot.overview);
      setClients(boot.clients);
      setLoadingRequests(boot.loadingRequests);
      setWithdrawalRequests(boot.withdrawalRequests);
      setTransactions(boot.transactions);
      setRecoveryRequests(boot.recoveryRequests);
      setDemoActivities(boot.activities);
      setSecuritySummary(boot.securitySummary);
      setAuditLogs(boot.logs);
      setFeeSettings(boot.feeSettings);
      setFeePayments(boot.feePayments);
      setContactInquiries(boot.inquiries);
      setChatThreads(boot.chatThreads || []);
      if (!feeFormInitializedRef.current && boot.feeSettings) {
        feeFormInitializedRef.current = true;
        setFeeUsdInput(String(Number((boot.feeSettings.withdrawalFeeCents / 100).toFixed(2))));
        setFeeBtcWalletInput(boot.feeSettings.feeBitcoinWallet || '');
        setFeeGiftInstructionsInput(boot.feeSettings.feeGiftCardInstructions || '');
        setAdminContactEmailInput(boot.feeSettings.adminContactEmail || '');
        setAdminContactHandleInput(boot.feeSettings.adminContactHandle || '');
        setAdminContactNoteInput(boot.feeSettings.adminContactNote || '');
      }
      setBannerError(null);
      if (boot.clients.length > 0 && notifUserId === 0) {
        setNotifUserId(boot.clients[0].id);
      }
      if (boot.clients.length > 0 && dashLoadClientId === 0) {
        setDashLoadClientId(boot.clients[0].id);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onLogout();
      } else {
        setBannerError(err instanceof ApiError ? err.message : 'Unable to fetch admin data.');
      }
    } finally {
      setLoadingData(false);
    }
  };

  const loadClientDetail = async (userId: number) => {
    setSelectedClientId(userId);
    setClientDetailLoading(true);
    setEditClientMode(false);
    try {
      const res = await apiRequest<ClientDetailPayload>(`/api/admin/clients/${userId}`, { token });
      setClientDetail(res);
      setEditName(res.client.fullName);
      setEditEmail(res.client.email);
      setEditPhone(res.client.phone);
      setEditCountry(res.client.country);
      setEditCountryCode(res.client.countryCode);
      setEditCashTag(res.client.cashTag || '');
      setEditDollarAccount(res.client.dollarAccount || '');
      setEditBitcoinAccount(res.client.bitcoinAccount || '');
      setEditTransferAccount(res.client.transferAccount || '');
      setQuickCashTag(res.client.cashTag || '');
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to load client profile.');
    } finally {
      setClientDetailLoading(false);
    }
  };

  const loadChatThread = async (userId: number, silent = false) => {
    setActiveChatUserId(userId);
    activeChatUserIdRef.current = userId;
    if (!silent) setChatThreadLoading(true);
    try {
      const res = await apiRequest<{
        client: ClientUser;
        messages: ChatMessageRecord[];
        threadState: { escalated: boolean; escalationReason: string | null };
        threads: ChatThreadSummary[];
      }>(`/api/admin/chats/${userId}`, { token });
      setActiveChatClient(res.client);
      setActiveChatMessages(res.messages);
      setActiveChatThreadState(res.threadState);
      setChatThreads(res.threads);
    } catch (err) {
      if (!silent) {
        setBannerError(err instanceof ApiError ? err.message : 'Unable to load client chat.');
      }
    } finally {
      if (!silent) setChatThreadLoading(false);
    }
  };

  const handleSendAdminChatReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChatUserId || !chatReplyInput.trim()) return;
    setChatReplyBusy(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{
        messages: ChatMessageRecord[];
        threadState: { escalated: boolean; escalationReason: string | null };
        threads: ChatThreadSummary[];
      }>(`/api/admin/chats/${activeChatUserId}/reply`, {
        method: 'POST',
        token,
        body: { message: chatReplyInput.trim() },
      });
      setActiveChatMessages(res.messages);
      setActiveChatThreadState(res.threadState);
      setChatThreads(res.threads);
      setChatReplyInput('');
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to send reply.');
    } finally {
      setChatReplyBusy(false);
    }
  };

  useEffect(() => {
    activeChatUserIdRef.current = activeChatUserId;
  }, [activeChatUserId]);

  useEffect(() => {
    selectedClientIdRef.current = selectedClientId;
  }, [selectedClientId]);

  useEffect(() => {
    const preventWindowDrop = (ev: DragEvent) => {
      ev.preventDefault();
    };
    window.addEventListener('dragover', preventWindowDrop);
    window.addEventListener('drop', preventWindowDrop);
    return () => {
      window.removeEventListener('dragover', preventWindowDrop);
      window.removeEventListener('drop', preventWindowDrop);
    };
  }, []);

  useEffect(() => {
    void loadAllAdminData();
    const disconnect = connectRealtimeSocket(token, (eventName) => {
      if (eventName === 'admin:sync') {
        void loadAllAdminData();
        if (selectedClientIdRef.current) {
          void loadClientDetail(selectedClientIdRef.current);
        }
        if (activeChatUserIdRef.current) {
          void loadChatThread(activeChatUserIdRef.current, true);
        }
      }
    });
    const pollTimer = window.setInterval(() => {
      if (isUsingServerlessBackend() && document.visibilityState === 'visible') {
        void loadAllAdminData();
        if (activeChatUserIdRef.current) {
          void loadChatThread(activeChatUserIdRef.current, true);
        }
      }
    }, 20_000);
    return () => {
      disconnect();
      window.clearInterval(pollTimer);
    };
  }, [token]);

  useEffect(() => {
    if (section === 'settings') {
      void loadGlobalSyncDiagnostics();
    }
  }, [section]);

  const filteredClients = useMemo(() => {
    if (!clientSearch.trim()) return clients;
    const q = clientSearch.trim().toLowerCase();
    return clients.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.clientCode.toLowerCase().includes(q)
    );
  }, [clients, clientSearch]);

  const filteredLoading = useMemo(() => {
    if (loadStatusFilter === 'all') return loadingRequests;
    return loadingRequests.filter((r) => r.status === loadStatusFilter);
  }, [loadingRequests, loadStatusFilter]);

  const filteredWithdrawals = useMemo(() => {
    if (wdStatusFilter === 'all') return withdrawalRequests;
    return withdrawalRequests.filter((r) => r.status === wdStatusFilter);
  }, [withdrawalRequests, wdStatusFilter]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (txTypeFilter !== 'all' && tx.transactionType !== txTypeFilter) return false;
      if (txStatusFilter !== 'all' && tx.status !== txStatusFilter) return false;
      if (txSearch.trim()) {
        const q = txSearch.trim().toLowerCase();
        const match =
          tx.reference.toLowerCase().includes(q) ||
          (tx.clientName || '').toLowerCase().includes(q) ||
          (tx.clientEmail || '').toLowerCase().includes(q) ||
          (tx.description || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [transactions, txTypeFilter, txStatusFilter, txSearch]);

  const executeStatusChange = async (
    kind: 'loading' | 'withdrawal',
    id: number,
    status: RequestStatus,
    reason = '',
    approvedAmount?: number
  ) => {
    setActionBusy(true);
    setBannerError(null);
    try {
      const endpoint =
        kind === 'loading'
          ? `/api/admin/loading-requests/${id}/status`
          : `/api/admin/withdrawal-requests/${id}/status`;
      const res = await apiRequest<{ ok?: boolean; emailSentTo?: string | null }>(endpoint, {
        method: 'POST',
        token,
        body: {
          status,
          reason,
          ...(kind === 'loading' && approvedAmount !== undefined ? { approvedAmount } : {}),
        },
      });
      setStatusPrompt(null);
      setStatusReason('');
      setInspectLoad(null);
      setInspectWithdrawal(null);
      setBannerSuccess(
        res.emailSentTo
          ? `Request updated to ${formatStatusLabel(status)}. Cash loading confirmation sent to ${res.emailSentTo}.`
          : `Request updated to ${formatStatusLabel(status)}.`
      );
      await loadAllAdminData();
      if (selectedClientId) {
        await loadClientDetail(selectedClientId);
      }
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Status update failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const executeWithdrawalReasonUpdate = async (id: number, reason: string) => {
    setActionBusy(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{ ok?: boolean; holdReason?: string }>(
        `/api/admin/withdrawal-requests/${id}/reason`,
        {
          method: 'PATCH',
          token,
          body: { reason: reason.trim() },
        }
      );
      setStatusPrompt(null);
      setStatusReason('');
      setInspectWithdrawal((prev) =>
        prev && prev.id === id ? { ...prev, holdReason: res.holdReason || reason.trim() } : prev
      );
      setBannerSuccess('Withdrawal reason updated and sent to client.');
      await loadAllAdminData();
      if (selectedClientId) {
        await loadClientDetail(selectedClientId);
      }
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to update withdrawal reason.');
    } finally {
      setActionBusy(false);
    }
  };

  const openEditWithdrawalReasonModal = (req: WithdrawalRequestRecord) => {
    setStatusReason(req.holdReason || FAILED_REASON_PRESETS[0]);
    setStatusPrompt({
      mode: 'edit_reason',
      kind: 'withdrawal',
      id: req.id,
      reference: req.reference,
      targetStatus: req.status === 'on_hold' ? 'on_hold' : req.status === 'declined' ? 'declined' : 'rejected',
      clientName: req.clientName || 'Client',
    });
  };

  const handleStatusButtonClick = (
    kind: 'loading' | 'withdrawal',
    id: number,
    reference: string,
    targetStatus: RequestStatus,
    clientName: string,
    amountCents?: number,
    customApprovedUsd?: number
  ) => {
    if (targetStatus === 'on_hold' || targetStatus === 'rejected' || targetStatus === 'declined') {
      setStatusReason(
        targetStatus === 'on_hold'
          ? ON_HOLD_REASON_PRESETS[0]
          : targetStatus === 'declined'
            ? 'Fund request declined by administrator.'
            : FAILED_REASON_PRESETS[0]
      );
      setStatusPrompt({ kind, id, reference, targetStatus, clientName });
    } else if (kind === 'loading' && targetStatus === 'successful') {
      const finalCents =
        customApprovedUsd !== undefined && Number.isFinite(customApprovedUsd) && customApprovedUsd >= 1
          ? Math.round(customApprovedUsd * 100)
          : amountCents || 0;
      setCashCreditConfirm({
        mode: 'loading_request',
        id,
        reference,
        clientName,
        amountCents: finalCents,
        approvedAmountUsd: customApprovedUsd,
      });
    } else {
      void executeStatusChange(kind, id, targetStatus, '', customApprovedUsd);
    }
  };

  const handleToggleClientStatus = async (userId: number, nextStatus: 'active' | 'suspended') => {
    setActionBusy(true);
    try {
      await apiRequest(`/api/admin/clients/${userId}/status`, {
        method: 'POST',
        token,
        body: { accountStatus: nextStatus },
      });
      setBannerSuccess(`Client account ${nextStatus === 'active' ? 'activated' : 'suspended'}.`);
      await loadAllAdminData();
      if (selectedClientId === userId) {
        await loadClientDetail(userId);
      }
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to change account status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveClientProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientId) return;
    setActionBusy(true);
    try {
      await apiRequest(`/api/admin/clients/${selectedClientId}`, {
        method: 'PATCH',
        token,
        body: {
          fullName: editName.trim(),
          email: editEmail.trim(),
          phone: editPhone.trim(),
          country: editCountry,
          countryCode: editCountryCode,
          cashTag: normalizeCashTagInput(editCashTag),
          dollarAccount: editDollarAccount.trim(),
          bitcoinAccount: editBitcoinAccount.trim(),
          transferAccount: editTransferAccount.trim(),
        },
      });
      setEditClientMode(false);
      setBannerSuccess('Client profile and $Cashtag updated.');
      await loadAllAdminData();
      await loadClientDetail(selectedClientId);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to update client profile.');
    } finally {
      setActionBusy(false);
    }
  };

  const normalizeCashTagInput = (val: string) => {
    const t = val.trim();
    if (!t) return '';
    return t.startsWith('$') ? t : `$${t}`;
  };

  const applyUpdatedClientCashTag = (updatedClient: ClientUser) => {
    setClients((prev) =>
      prev.map((c) => (c.id === updatedClient.id ? { ...c, cashTag: updatedClient.cashTag } : c))
    );
    setClientDetail((prev) =>
      prev && prev.client.id === updatedClient.id ? { ...prev, client: updatedClient } : prev
    );
    if (selectedClientId === updatedClient.id) {
      setQuickCashTag(updatedClient.cashTag || '');
      setEditCashTag(updatedClient.cashTag || '');
    }
  };

  const handleSaveQuickCashTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientId) return;
    setActionBusy(true);
    setBannerError(null);
    const nextTag = normalizeCashTagInput(quickCashTag);
    try {
      const res = await apiRequest<{ client: ClientUser }>(`/api/admin/clients/${selectedClientId}/cashtag`, {
        method: 'PATCH',
        token,
        body: { cashTag: nextTag },
      });
      if (res.client) {
        applyUpdatedClientCashTag(res.client);
      }
      setBannerSuccess(
        res.client?.cashTag
          ? `Client $Cashtag updated to ${res.client.cashTag}.`
          : 'Client $Cashtag cleared.'
      );
      void loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to update client $Cashtag.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveInlineCashTag = async (clientId: number, rawValue = inlineCashTagValue) => {
    setInlineCashTagSaving(true);
    setBannerError(null);
    const nextTag = normalizeCashTagInput(rawValue);
    try {
      const res = await apiRequest<{ client: ClientUser }>(`/api/admin/clients/${clientId}/cashtag`, {
        method: 'PATCH',
        token,
        body: { cashTag: nextTag },
      });
      if (res.client) {
        applyUpdatedClientCashTag(res.client);
      }
      setInlineCashTagClientId(null);
      setInlineCashTagValue('');
      setBannerSuccess(
        res.client?.cashTag
          ? `Client $Cashtag updated to ${res.client.cashTag}.`
          : 'Client $Cashtag cleared.'
      );
      void loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to update client $Cashtag.');
    } finally {
      setInlineCashTagSaving(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientId || !newNote.trim()) return;
    setActionBusy(true);
    try {
      await apiRequest(`/api/admin/clients/${selectedClientId}/notes`, {
        method: 'POST',
        token,
        body: { note: newNote.trim() },
      });
      setNewNote('');
      await loadClientDetail(selectedClientId);
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to save note.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleIssueAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientId) return;
    const amt = Number(adjAmount);
    if (!Number.isFinite(amt) || Math.abs(amt) < 0.01) {
      setBannerError('Enter a valid non-zero amount.');
      return;
    }
    setActionBusy(true);
    try {
      const res = await apiRequest<{ emailSentTo?: string | null }>(`/api/admin/clients/${selectedClientId}/adjustment`, {
        method: 'POST',
        token,
        body: {
          transactionType: adjType,
          amount: amt,
          description: adjDesc.trim(),
        },
      });
      setAdjAmount('');
      setAdjDesc('');
      setBannerSuccess(
        res.emailSentTo
          ? `Ledger adjustment recorded. Cash App confirmation sent to ${res.emailSentTo}.`
          : 'Ledger adjustment recorded.'
      );
      await loadAllAdminData();
      await loadClientDetail(selectedClientId);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Adjustment failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAskClientPayoutAccount = async (userId: number) => {
    setActionBusy(true);
    setBannerError(null);
    try {
      await apiRequest(`/api/admin/clients/${userId}/request-payout-account`, {
        method: 'POST',
        token,
        body: { prompt: payoutAskPrompt.trim() },
      });
      setBannerSuccess('Receiving account selection request sent to client.');
      await loadAllAdminData();
      await loadClientDetail(userId);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to send receiving account request.');
    } finally {
      setActionBusy(false);
    }
  };

  const executeAdminLoadToClient = async (
    clientId: number,
    targetAccount: PayoutAccountType,
    destinationDetails: string,
    description: string,
    parsedAmount: number,
    loadStatus: 'pending' | 'approved' | 'successful',
    source: 'dashboard' | 'drawer'
  ) => {
    if (source === 'dashboard') setDashLoadSubmitting(true);
    else setDrawerLoadSubmitting(true);
    setBannerError(null);

    try {
      const res = await apiRequest<{
        ok: boolean;
        reference: string;
        targetAccount: PayoutAccountType;
        status: 'pending' | 'approved' | 'successful';
        client: ClientUser;
        emailSentTo?: string;
        emailDelivered?: boolean;
      }>(`/api/admin/clients/${clientId}/load-account`, {
        method: 'POST',
        token,
        body: {
          targetAccount,
          amount: parsedAmount,
          destinationDetails: destinationDetails.trim(),
          description: description.trim(),
          status: loadStatus,
        },
      });
      const label =
        targetAccount === 'dollar'
          ? 'Dollar Account'
          : targetAccount === 'bitcoin'
            ? 'Bitcoin Account'
            : 'Cash App';
      setBannerSuccess(
        loadStatus === 'pending'
          ? `Loaded $${parsedAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} as PENDING to ${res.client.fullName}'s ${label} (${res.reference}) via Cash loading.`
          : loadStatus === 'approved'
            ? `Loaded $${parsedAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} as APPROVED to ${res.client.fullName}'s ${label} (${res.reference}) via Cash loading.`
            : `Approved & credited: $${parsedAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} has been credited to ${res.client.fullName}'s ${label} (${res.reference}). Notification sent to ${res.emailSentTo || res.client.email}.`
      );
      if (source === 'dashboard') {
        setDashLoadAmount('');
        setDashLoadDest('');
        setDashLoadNote('');
      } else {
        setDrawerLoadAmount('');
        setDrawerLoadDest('');
        setDrawerLoadNote('');
      }
      await loadAllAdminData();
      if (selectedClientId === clientId) {
        await loadClientDetail(clientId);
      }
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to load funds to client account.');
    } finally {
      if (source === 'dashboard') setDashLoadSubmitting(false);
      else setDrawerLoadSubmitting(false);
    }
  };

  const handleAdminLoadToClient = async (
    clientId: number,
    targetAccount: PayoutAccountType,
    amountStr: string,
    destinationDetails: string,
    description: string,
    loadStatus: 'pending' | 'approved' | 'successful',
    source: 'dashboard' | 'drawer',
    clientName?: string
  ) => {
    const parsedAmount = Number(amountStr);
    if (!clientId || !Number.isFinite(parsedAmount) || parsedAmount < 1) {
      setBannerError('Select a client and enter a valid USD amount of at least $1.00.');
      return;
    }

    if (loadStatus === 'successful') {
      const resolvedClient =
        clientName ||
        clients.find((c) => c.id === clientId)?.fullName ||
        clientDetail?.client.fullName ||
        'Client';
      setCashCreditConfirm({
        mode: 'direct_load',
        clientId,
        clientName: resolvedClient,
        targetAccount,
        amountStr,
        parsedAmount,
        destinationDetails,
        description,
        source,
      });
      return;
    }

    await executeAdminLoadToClient(
      clientId,
      targetAccount,
      destinationDetails,
      description,
      parsedAmount,
      loadStatus,
      source
    );
  };

  const handleSaveFeeSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const usd = Number(feeUsdInput);
    if (!Number.isFinite(usd) || usd < 0 || usd > 100000) {
      setBannerError('Enter a valid withdrawal fee in USD ($0 – $100,000).');
      return;
    }
    setFeeSaving(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{ feeSettings: PlatformFeeSettings }>('/api/admin/fee-settings', {
        method: 'PATCH',
        token,
        body: {
          withdrawalFeeUsd: usd,
          feeBitcoinWallet: feeBtcWalletInput.trim(),
          feeGiftCardInstructions: feeGiftInstructionsInput.trim(),
          adminContactEmail: adminContactEmailInput.trim(),
          adminContactHandle: adminContactHandleInput.trim(),
          adminContactNote: adminContactNoteInput.trim(),
        },
      });
      setFeeSettings(res.feeSettings);
      setFeeUsdInput(String(Number((res.feeSettings.withdrawalFeeCents / 100).toFixed(2))));
      setFeeBtcWalletInput(res.feeSettings.feeBitcoinWallet);
      setFeeGiftInstructionsInput(res.feeSettings.feeGiftCardInstructions);
      setAdminContactEmailInput(res.feeSettings.adminContactEmail);
      setAdminContactHandleInput(res.feeSettings.adminContactHandle);
      setAdminContactNoteInput(res.feeSettings.adminContactNote);
      setBannerSuccess('Withdrawal fee settings, Bitcoin payment wallet, and contact options updated.');
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to update withdrawal fee settings.');
    } finally {
      setFeeSaving(false);
    }
  };

  const handleFeePaymentDecision = async (id: number, status: 'verified' | 'rejected') => {
    setActionBusy(true);
    setBannerError(null);
    try {
      await apiRequest(`/api/admin/fee-payments/${id}/status`, {
        method: 'POST',
        token,
        body: { status, adminNote: (feeNoteById[id] || '').trim() },
      });
      setBannerSuccess(`Withdrawal fee payment marked ${status === 'rejected' ? 'Failed' : 'Verified'}.`);
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to update fee payment.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotifSending(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{ sentCount: number }>('/api/admin/notifications/send', {
        method: 'POST',
        token,
        body: {
          target: notifTarget,
          userId: notifTarget === 'user' ? notifUserId : undefined,
          title: notifTitle.trim(),
          message: notifMessage.trim(),
        },
      });
      setNotifTitle('');
      setNotifMessage('');
      setBannerSuccess(`Notification delivered to ${res.sentCount} client(s).`);
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to send notification.');
    } finally {
      setNotifSending(false);
    }
  };

  const handleAdminPasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPassErr(null);
    setAdminPassMsg(null);
    if (adminNewPass !== adminConfirmPass) {
      setAdminPassErr('New passwords do not match.');
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/settings/password', {
        method: 'POST',
        token,
        body: { currentPassword: adminCurrPass, newPassword: adminNewPass },
      });
      setAdminCurrPass('');
      setAdminNewPass('');
      setAdminConfirmPass('');
      setAdminPassMsg(res.message);
    } catch (err) {
      setAdminPassErr(err instanceof ApiError ? err.message : 'Unable to update admin password.');
    }
  };

  const loadGlobalSyncDiagnostics = async () => {
    setGlobalSyncLoading(true);
    setGlobalSyncErr(null);
    try {
      const info = await apiRequest<{
        health: { configured: boolean; connected: boolean; reason?: string };
        warnings: string[];
        localCounts: Record<string, number>;
        remoteCounts: Record<string, number>;
        runtime: 'serverless' | 'server';
        schemaSql: string;
      }>('/api/admin/global-sync', { token });
      setGlobalSyncInfo(info);
    } catch (err) {
      setGlobalSyncErr(err instanceof ApiError ? err.message : 'Unable to load global database status.');
    } finally {
      setGlobalSyncLoading(false);
    }
  };

  const handlePushLocalToGlobal = async () => {
    setGlobalSyncLoading(true);
    setGlobalSyncErr(null);
    setGlobalSyncMsg(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        warnings: string[];
        diagnostics: {
          health: { configured: boolean; connected: boolean; reason?: string };
          warnings: string[];
          localCounts: Record<string, number>;
          remoteCounts: Record<string, number>;
        };
        runtime: 'serverless' | 'server';
      }>('/api/admin/global-sync/push', {
        method: 'POST',
        token,
      });
      setGlobalSyncInfo((prev) => ({
        ...res.diagnostics,
        runtime: res.runtime,
        schemaSql: prev?.schemaSql || '',
      }));
      if (res.ok) {
        setGlobalSyncMsg(
          `Synced ${res.diagnostics.localCounts.users ?? clients.length} client(s) and all ledger records to your global Supabase database.`
        );
      } else {
        setGlobalSyncErr(res.warnings[0] || res.diagnostics.health.reason || 'Global push completed with warnings.');
      }
    } catch (err) {
      setGlobalSyncErr(err instanceof ApiError ? err.message : 'Failed to push records to Supabase.');
    } finally {
      setGlobalSyncLoading(false);
    }
  };

  const handleExportSnapshot = async () => {
    setGlobalSyncErr(null);
    setGlobalSyncMsg(null);
    setGlobalSyncLoading(true);
    try {
      const snapshot = await apiRequest<Record<string, unknown>>('/api/admin/global-sync/snapshot', { token });
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `cash-global-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setGlobalSyncMsg(
        `Exported ${Array.isArray(snapshot.users) ? snapshot.users.length : clients.length} client(s) & records. Import this file on your live deployed link under Settings -> Global Database Sync.`
      );
    } catch (err) {
      setGlobalSyncErr(err instanceof ApiError ? err.message : 'Unable to export client snapshot.');
    } finally {
      setGlobalSyncLoading(false);
    }
  };

  const handleImportSnapshotFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setGlobalSyncErr(null);
    setGlobalSyncMsg(null);
    setGlobalSyncLoading(true);
    try {
      const text = await file.text();
      const payload = JSON.parse(text) as Record<string, unknown>;
      const res = await apiRequest<{
        ok: boolean;
        importedClients: number;
        updatedClients: number;
        importedTransactions: number;
        importedLoadingRequests: number;
        importedWithdrawalRequests: number;
        supabaseSynced: boolean;
        warnings: string[];
        diagnostics: {
          health: { configured: boolean; connected: boolean; reason?: string };
          warnings: string[];
          localCounts: Record<string, number>;
          remoteCounts: Record<string, number>;
        };
      }>('/api/admin/global-sync/import', {
        method: 'POST',
        token,
        body: payload,
      });
      setGlobalSyncInfo((prev) => ({
        ...res.diagnostics,
        runtime: prev?.runtime || 'server',
        schemaSql: prev?.schemaSql || '',
      }));
      setGlobalSyncMsg(
        `Imported ${res.importedClients} new client(s), merged ${res.updatedClients}, and restored ${res.importedTransactions} transaction(s)${res.supabaseSynced ? ' (synced globally to Supabase).' : '.'}`
      );
      await loadAllAdminData();
    } catch (err) {
      setGlobalSyncErr(err instanceof ApiError ? err.message : 'Invalid snapshot file or import error.');
    } finally {
      setGlobalSyncLoading(false);
    }
  };

  const handleCopySchemaSql = async () => {
    if (!globalSyncInfo?.schemaSql) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(globalSyncInfo.schemaSql);
      }
      setCopiedSchemaSql(true);
      window.setTimeout(() => setCopiedSchemaSql(false), 2200);
    } catch {
      setCopiedSchemaSql(true);
    }
  };

  const handleGenerateRecoveryCode = async (target: { recoveryRequestId?: number; clientId?: number }) => {
    setActionBusy(true);
    setBannerError(null);
    setCopiedCode(false);
    try {
      const endpoint = target.recoveryRequestId
        ? `/api/admin/recovery-requests/${target.recoveryRequestId}/send-code`
        : `/api/admin/clients/${target.clientId}/recovery-code`;
      const res = await apiRequest<{
        code: string;
        email: string;
        clientName: string;
        expiresAt: string;
        emailDelivered?: boolean;
      }>(endpoint, {
        method: 'POST',
        token,
      });
      setDispatchedCode(res);
      setBannerSuccess(
        res.emailDelivered
          ? `6-digit recovery code emailed to ${res.email}.`
          : `6-digit recovery code generated for ${res.clientName} (${res.email}).`
      );
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to generate recovery code.');
    } finally {
      setActionBusy(false);
    }
  };

  const applyDemoImageFile = async (file: File) => {
    try {
      const dataUrl = await resizeDemoAvatarToDataUrl(file);
      setDemoAvatarDataUrl(dataUrl);
      setBannerError(null);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Invalid demo portrait image.');
    }
  };

  const handleDemoImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await applyDemoImageFile(file);
  };

  const handleDemoImageDrop = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDemoDragOver(false);
    const file = extractDroppedImageFile(e.dataTransfer);
    if (file) {
      await applyDemoImageFile(file);
      return;
    }
    try {
      const uriDataUrl = await processDroppedUriToDataUrl(e.dataTransfer, {
        mode: 'square',
        maxDim: 256,
        quality: 0.86,
      });
      if (uriDataUrl) {
        setDemoAvatarDataUrl(uriDataUrl);
      } else {
        setBannerError('Please drop a PNG, JPEG, or WebP portrait image.');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to process dropped portrait image.');
    }
  };

  const handleDemoImagePaste = async (e: React.ClipboardEvent<HTMLElement>) => {
    const file = extractClipboardImageFile(e.clipboardData);
    if (file) {
      e.preventDefault();
      await applyDemoImageFile(file);
    }
  };

  const handleSaveDemoActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionBusy(true);
    setBannerError(null);
    try {
      const payload = {
        clientName: demoClientName.trim(),
        cashTag: demoCashTag.trim(),
        message: demoMessage.trim(),
        avatarUrl: demoAvatarDataUrl ? undefined : demoAvatarPreset,
        avatarDataUrl: demoAvatarDataUrl || undefined,
        active: true,
      };
      if (editingDemoId !== null) {
        await apiRequest(`/api/admin/demo-activities/${editingDemoId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        setBannerSuccess('Daily demo activity item updated.');
      } else {
        await apiRequest('/api/admin/demo-activities', {
          method: 'POST',
          token,
          body: payload,
        });
        setBannerSuccess('Daily demo activity item published.');
      }
      setDemoClientName('');
      setDemoCashTag('');
      setDemoMessage('');
      setDemoAvatarDataUrl(null);
      setEditingDemoId(null);
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to save demo activity item.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleDemoActive = async (item: DemoActivityRecord) => {
    setActionBusy(true);
    try {
      await apiRequest(`/api/admin/demo-activities/${item.id}`, {
        method: 'PATCH',
        token,
        body: { active: !item.active },
      });
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to update demo activity status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteDemoActivity = async (id: number) => {
    setActionBusy(true);
    try {
      await apiRequest(`/api/admin/demo-activities/${id}`, {
        method: 'DELETE',
        token,
      });
      setBannerSuccess('Demo activity item removed.');
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to delete demo activity item.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRefreshDemoDaily = async () => {
    setActionBusy(true);
    try {
      await apiRequest('/api/admin/demo-activities/refresh-daily', {
        method: 'POST',
        token,
      });
      setBannerSuccess('Demo activity feed stamped with today’s date.');
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to refresh daily demo feed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevokeOtherAdminSessions = async () => {
    setActionBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/sessions/revoke-all', {
        method: 'POST',
        token,
      });
      setBannerSuccess(res.message);
      await loadAllAdminData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Failed to revoke sessions.');
    } finally {
      setActionBusy(false);
    }
  };

  const pendingRecoveryCount = useMemo(
    () => recoveryRequests.filter((r) => r.status === 'pending').length,
    [recoveryRequests]
  );

  const pendingFeePaymentCount = useMemo(
    () => feePayments.filter((p) => p.status === 'pending').length,
    [feePayments]
  );

  const unreadChatCount = useMemo(
    () => chatThreads.reduce((sum, t) => sum + (t.unreadCount || 0), 0),
    [chatThreads]
  );

  const escalatedChatThreads = useMemo(
    () => chatThreads.filter((t) => t.escalated || t.unreadCount > 0),
    [chatThreads]
  );

  const adminAlertCount = unreadChatCount + pendingFeePaymentCount + pendingRecoveryCount;

  const sidebarItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'clients', label: 'Clients', icon: Users },
    { id: 'chat', label: 'Live Chat', icon: Headphones, badge: unreadChatCount },
    { id: 'loading', label: 'Fund Requests', icon: PlusCircle },
    { id: 'withdrawals', label: 'Withdrawal Requests', icon: Download },
    { id: 'fees', label: 'Withdrawal Fees', icon: CreditCard, badge: pendingFeePaymentCount },
    { id: 'transactions', label: 'Transactions', icon: History },
    { id: 'recovery', label: 'Recovery Codes', icon: KeyRound, badge: pendingRecoveryCount },
    { id: 'demo', label: 'Demo Activity', icon: Activity },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'management', label: 'Management', icon: Briefcase },
    { id: 'audit', label: 'Audit Logs', icon: ClipboardList },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const selectSection = (id: AdminSection) => {
    setSection(id);
    setMobileNavOpen(false);
    setChatInboxOpen(false);
    if (id === 'chat' && !activeChatUserId && chatThreads.length > 0) {
      void loadChatThread(chatThreads[0].userId);
    }
  };

  return (
    <div className="min-h-screen flex bg-neutral-50 dark:bg-black text-neutral-950 dark:text-white transition-colors duration-200">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-neutral-200 dark:border-[#222222] bg-white dark:bg-[#0A0A0A] transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-neutral-200 dark:border-[#222222]">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-9 h-9 rounded-xl bg-[#00D632] flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5 text-black stroke-[2.75]" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="font-display font-extrabold text-sm leading-tight truncate">CASH Admin</p>
                <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] truncate">Control Portal</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#151515] cursor-pointer"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                title={item.label}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#00D632] text-black font-semibold'
                    : 'text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#151515]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                      active ? 'bg-black/15 text-black' : 'bg-[#00D632] text-black'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-neutral-200 dark:border-[#222222]">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-600 dark:text-[#FF4545] hover:bg-red-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-6 border-b border-neutral-200 dark:border-[#222222] bg-white/90 dark:bg-black/90 backdrop-blur-md sticky top-0 z-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((p) => !p)}
              className="lg:hidden p-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] cursor-pointer"
              aria-label="Toggle admin menu"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <Shield className="w-4 h-4 text-[#00D632] shrink-0" />
              <span className="font-display font-bold text-base truncate">
                {sidebarItems.find((i) => i.id === section)?.label || 'Admin'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 relative">
            <span className="hidden sm:inline text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
              Administrator
            </span>

            {/* Admin Notification Box (Live Chat Escalations & Alerts) */}
            <button
              type="button"
              onClick={() => setChatInboxOpen((prev) => !prev)}
              className="relative p-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-neutral-700 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white cursor-pointer"
              aria-label="Admin Notification Box"
              title="Live Chat & Admin Notification Box"
            >
              <Bell className="w-4 h-4" />
              {adminAlertCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#00D632] text-black text-[10px] font-mono font-bold flex items-center justify-center shadow">
                  {adminAlertCount}
                </span>
              )}
            </button>

            {chatInboxOpen && (
              <div className="absolute right-0 top-12 w-80 sm:w-96 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] shadow-2xl z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Headphones className="w-4 h-4 text-[#00D632]" />
                    <span className="text-xs font-bold">Admin Notification Box</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChatInboxOpen(false)}
                    className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-neutral-200 dark:divide-[#222222]">
                  {escalatedChatThreads.length === 0 && pendingFeePaymentCount === 0 && pendingRecoveryCount === 0 ? (
                    <div className="p-5 text-center text-xs text-neutral-500">
                      No unread live chat escalations or pending alerts.
                    </div>
                  ) : (
                    <>
                      {escalatedChatThreads.map((t) => (
                        <button
                          key={`inbox-chat-${t.userId}`}
                          type="button"
                          onClick={() => {
                            setChatInboxOpen(false);
                            setSection('chat');
                            void loadChatThread(t.userId);
                          }}
                          className="w-full p-3.5 text-left hover:bg-neutral-50 dark:hover:bg-[#151515] flex items-start justify-between gap-2.5 cursor-pointer"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold truncate">{t.clientName}</span>
                              {t.escalated && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-[#F5B942] text-[10px] font-semibold">
                                  Human Needed
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] truncate">
                              {t.lastMessage}
                            </p>
                          </div>
                          <div className="shrink-0 text-right space-y-1">
                            {t.unreadCount > 0 && (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-[#00D632] text-black text-[10px] font-mono font-bold">
                                {t.unreadCount} new
                              </span>
                            )}
                            <p className="text-[10px] font-mono text-neutral-400">Reply →</p>
                          </div>
                        </button>
                      ))}
                      {pendingFeePaymentCount > 0 && (
                        <button
                          type="button"
                          onClick={() => selectSection('fees')}
                          className="w-full p-3.5 text-left hover:bg-neutral-50 dark:hover:bg-[#151515] flex items-center justify-between text-xs cursor-pointer"
                        >
                          <span>Withdrawal Fee Submissions Pending</span>
                          <span className="font-mono font-bold text-amber-600 dark:text-[#F5B942]">
                            {pendingFeePaymentCount}
                          </span>
                        </button>
                      )}
                      {pendingRecoveryCount > 0 && (
                        <button
                          type="button"
                          onClick={() => selectSection('recovery')}
                          className="w-full p-3.5 text-left hover:bg-neutral-50 dark:hover:bg-[#151515] flex items-center justify-between text-xs cursor-pointer"
                        >
                          <span>Password Recovery Requests Pending</span>
                          <span className="font-mono font-bold text-amber-600 dark:text-[#F5B942]">
                            {pendingRecoveryCount}
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="px-4 py-2.5 border-t border-neutral-200 dark:border-[#222222] bg-neutral-50 dark:bg-[#121212]">
                  <button
                    type="button"
                    onClick={() => selectSection('chat')}
                    className="w-full text-center text-xs font-semibold text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                  >
                    Open Full Live Chat Inbox
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-neutral-700 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white cursor-pointer"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden p-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-red-600 dark:text-[#FF4545] cursor-pointer"
              aria-label="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Sliding Nav Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <motion.div
              initial={{ opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.18 }}
              className="lg:hidden border-b border-neutral-200 dark:border-[#222222] bg-white dark:bg-[#0A0A0A] px-4 py-3 grid grid-cols-2 gap-1.5"
            >
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectSection(item.id)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-[#00D632] text-black font-semibold'
                        : 'bg-neutral-50 dark:bg-[#151515] text-neutral-700 dark:text-[#A1A1A1]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {bannerError && (
            <div className="rounded-2xl p-3.5 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545] flex items-center justify-between gap-2">
              <span>{bannerError}</span>
              <button type="button" onClick={() => setBannerError(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {bannerSuccess && (
            <div className="rounded-2xl p-3.5 bg-[#00D632]/15 border border-[#00D632]/35 text-xs text-[#009924] dark:text-[#00D632] flex items-center justify-between gap-2">
              <span>{bannerSuccess}</span>
              <button type="button" onClick={() => setBannerSuccess(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loadingData && !overview ? (
            <div className="py-20 flex items-center justify-center gap-2 text-sm text-neutral-500 dark:text-[#A1A1A1]">
              <Loader2 className="w-5 h-5 animate-spin text-[#00D632]" />
              <span>Loading administrative console...</span>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              {/* OVERVIEW */}
              {section === 'overview' && overview && (
                <motion.div key="admin-overview" {...SLIDE_TRANSITION} className="space-y-6">
                  {/* 8 KPI Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[
                      { label: 'Total Registered Clients', value: String(overview.stats.totalClients) },
                      { label: 'Active Clients', value: String(overview.stats.activeClients), green: true },
                      { label: 'Total Loading Requests', value: String(overview.stats.totalLoadingRequests) },
                      { label: 'Pending Requests', value: String(overview.stats.pendingRequests), amber: true },
                      { label: 'Credited Transactions', value: String(overview.stats.successfulTransactions), green: true },
                      { label: 'Pending Withdrawals', value: String(overview.stats.pendingWithdrawals), amber: true },
                      { label: 'Total Loaded', value: formatCurrency(overview.stats.totalLoaded), green: true },
                      { label: 'Total Withdrawn', value: formatCurrency(overview.stats.totalWithdrawn) },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5"
                      >
                        <p className="text-xs text-neutral-500 dark:text-[#A1A1A1] mb-2">{stat.label}</p>
                        <p
                          className={`text-2xl font-bold font-mono tabular-nums ${
                            stat.green
                              ? 'text-[#009924] dark:text-[#00D632]'
                              : stat.amber
                                ? 'text-amber-600 dark:text-[#F5B942]'
                                : 'text-neutral-950 dark:text-white'
                          }`}
                        >
                          {stat.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Direct Load Money to Client Account (Dashboard Quick Load) */}
                  {(() => {
                    const selectedLoadClient =
                      clients.find((c) => c.id === dashLoadClientId) || clients[0] || null;
                    const acctOptions: Array<{
                      key: PayoutAccountType;
                      label: string;
                      icon: typeof DollarSign;
                      balance: number;
                      saved: string;
                    }> = [
                      {
                        key: 'dollar',
                        label: 'Dollar Account',
                        icon: DollarSign,
                        balance: selectedLoadClient?.balances.dollarBalance ?? 0,
                        saved: selectedLoadClient?.dollarAccount || 'Not set',
                      },
                      {
                        key: 'bitcoin',
                        label: 'Bitcoin Wallet',
                        icon: Bitcoin,
                        balance: selectedLoadClient?.balances.bitcoinBalance ?? 0,
                        saved: selectedLoadClient?.bitcoinAccount || 'Not set',
                      },
                      {
                        key: 'transfer',
                        label: 'Cash App',
                        icon: Wallet,
                        balance: selectedLoadClient?.balances.transferBalance ?? 0,
                        saved: selectedLoadClient?.transferAccount || 'Not set',
                      },
                    ];

                    return (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!selectedLoadClient) return;
                          void handleAdminLoadToClient(
                            selectedLoadClient.id,
                            dashLoadAccount,
                            dashLoadAmount,
                            dashLoadDest,
                            dashLoadNote,
                            dashLoadStatus,
                            'dashboard',
                            selectedLoadClient.fullName
                          );
                        }}
                        className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] flex items-center justify-center shrink-0">
                              <Wallet className="w-4 h-4" />
                            </div>
                            <div>
                              <h2 className="font-display text-sm sm:text-base font-bold">
                                Load Money to Client Account
                              </h2>
                              <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                                Admin-only deposit via Cash loading into a client&apos;s Dollar Account, Bitcoin Wallet, or Cash App.
                              </p>
                            </div>
                          </div>
                          {selectedLoadClient && (
                            <span className="text-xs font-mono text-[#009924] dark:text-[#00D632] tabular-nums">
                              Client Available: {formatCurrency(selectedLoadClient.balances.availableBalance)}
                            </span>
                          )}
                        </div>

                        {clients.length === 0 ? (
                          <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                            No registered clients available yet.
                          </p>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                              <div className="lg:col-span-5 space-y-1.5">
                                <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1]">
                                  Select Client
                                </label>
                                <select
                                  value={selectedLoadClient?.id || ''}
                                  onChange={(e) => setDashLoadClientId(Number(e.target.value))}
                                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs sm:text-sm focus:outline-none focus:border-[#00D632]"
                                >
                                  {clients.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.fullName} ({c.cashTag || c.clientCode}) — Avail:{' '}
                                      {formatCurrency(c.balances.availableBalance)}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="lg:col-span-7 space-y-1.5">
                                <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1]">
                                  Target Client Account
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  {acctOptions.map((opt) => {
                                    const Icon = opt.icon;
                                    const active = dashLoadAccount === opt.key;
                                    return (
                                      <button
                                        key={opt.key}
                                        type="button"
                                        onClick={() => setDashLoadAccount(opt.key)}
                                        className={`text-left rounded-xl p-3 border transition-colors min-w-0 cursor-pointer ${
                                          active
                                            ? 'bg-[#00D632] text-black border-[#00D632]'
                                            : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222] hover:border-[#00D632]'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-1.5">
                                          <span className="inline-flex items-center gap-1.5 text-xs font-bold truncate">
                                            <Icon className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">{opt.label}</span>
                                          </span>
                                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                                        </div>
                                        <p
                                          className={`text-xs font-mono font-bold tabular-nums mt-1 ${
                                            active ? 'text-black' : 'text-[#009924] dark:text-[#00D632]'
                                          }`}
                                        >
                                          {formatCurrency(opt.balance)}
                                        </p>
                                        <p
                                          className={`text-[10px] font-mono truncate mt-0.5 ${
                                            active ? 'text-black/75' : 'text-neutral-500 dark:text-[#A1A1A1]'
                                          }`}
                                        >
                                          {opt.saved}
                                        </p>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                              <div className="lg:col-span-2">
                                <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                                  Amount (USD)
                                </label>
                                <div className="relative">
                                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-neutral-500">
                                    $
                                  </span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="1"
                                    required
                                    value={dashLoadAmount}
                                    onChange={(e) => setDashLoadAmount(e.target.value)}
                                    placeholder="500.00"
                                    className="w-full pl-7 pr-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-mono focus:outline-none focus:border-[#00D632]"
                                  />
                                </div>
                              </div>

                              <div className="lg:col-span-3">
                                <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                                  Load Status
                                </label>
                                <select
                                  value={dashLoadStatus}
                                  onChange={(e) =>
                                    setDashLoadStatus(e.target.value as 'pending' | 'approved' | 'successful')
                                  }
                                  className="w-full px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs font-medium focus:outline-none focus:border-[#00D632]"
                                >
                                  <option value="successful">Credited (Approve or Decline)</option>
                                  <option value="approved">Approved</option>
                                  <option value="pending">Pending (Requires Withdrawal Fee)</option>
                                </select>
                              </div>

                              <div className="lg:col-span-3">
                                <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                                  Wallet / Account Details (Optional)
                                </label>
                                <input
                                  type="text"
                                  value={dashLoadDest}
                                  onChange={(e) => setDashLoadDest(e.target.value)}
                                  placeholder="Defaults to client's saved account"
                                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs font-mono focus:outline-none focus:border-[#00D632]"
                                />
                              </div>

                              <div className="lg:col-span-2">
                                <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                                  Note (Optional)
                                </label>
                                <input
                                  type="text"
                                  value={dashLoadNote}
                                  onChange={(e) => setDashLoadNote(e.target.value)}
                                  placeholder="Deposit note"
                                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                                />
                              </div>

                              <div className="lg:col-span-2">
                                <button
                                  type="submit"
                                  disabled={dashLoadSubmitting}
                                  className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs sm:text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                                >
                                  {dashLoadSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                  <span>Load Funds</span>
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </form>
                    );
                  })()}

                  {/* Standard Website Performance Bar Charts */}
                  {(() => {
                    const chartDays = overview.dailyChart || [];
                    const rawMaxCents = Math.max(
                      10000,
                      ...chartDays.map((d) => Math.max(d.loaded, d.withdrawn))
                    );
                    const maxVolumeDollars = Math.ceil(rawMaxCents / 100);
                    const yStep = Math.max(25, Math.ceil(maxVolumeDollars / 4 / 25) * 25);
                    const chartTopDollars = yStep * 4;
                    const chartTopCents = chartTopDollars * 100;
                    const yTicksDollars = [chartTopDollars, yStep * 3, yStep * 2, yStep, 0];

                    const sb = overview.statusBreakdown || {
                      pending: 0,
                      processing: 0,
                      approved: 0,
                      successful: 0,
                      on_hold: 0,
                      rejected: 0,
                      declined: 0,
                    };
                    const totalRequests =
                      sb.pending +
                      sb.processing +
                      (sb.approved || 0) +
                      sb.successful +
                      sb.on_hold +
                      sb.rejected +
                      (sb.declined || 0);

                    const siteBarMetrics = [
                      { key: 'clients', label: 'Clients', count: overview.stats.totalClients, color: '#00D632' },
                      { key: 'active', label: 'Active', count: overview.stats.activeClients, color: '#22C55E' },
                      { key: 'loads', label: 'Loads', count: overview.stats.totalLoadingRequests, color: '#38BDF8' },
                      { key: 'success', label: 'Credited', count: overview.stats.successfulTransactions, color: '#10B981' },
                      { key: 'withdraws', label: 'Pending WD', count: overview.stats.pendingWithdrawals, color: '#F5B942' },
                      { key: 'pending', label: 'Pending Req', count: overview.stats.pendingRequests, color: '#A855F7' },
                    ];
                    const maxSiteCount = Math.max(4, ...siteBarMetrics.map((m) => m.count));
                    const siteStep = Math.max(1, Math.ceil(maxSiteCount / 4));
                    const siteTop = siteStep * 4;
                    const siteTicks = [siteTop, siteStep * 3, siteStep * 2, siteStep, 0];

                    return (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                        {/* Left: 7-Day Website Cash Flow Bar Chart */}
                        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <BarChart3 className="w-4 h-4 text-[#00D632]" />
                              <div>
                                <h2 className="font-display text-sm font-semibold">
                                  7-Day Website Cash Flow Bar Chart
                                </h2>
                                <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                                  Daily deposits loaded vs client withdrawals across the platform
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-4 text-[11px] text-neutral-600 dark:text-[#A1A1A1]">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-sm bg-[#00D632]" />
                                Loaded
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" />
                                Withdrawn
                              </span>
                            </div>
                          </div>

                          <div className="flex items-stretch gap-3 pt-4">
                            {/* Y-Axis Scale */}
                            <div className="h-48 flex flex-col justify-between text-right pr-1 text-[10px] font-mono text-neutral-500 dark:text-[#A1A1A1] tabular-nums shrink-0 pb-1">
                              {yTicksDollars.map((tick) => (
                                <span key={tick}>
                                  {tick >= 1000 ? `$${(tick / 1000).toFixed(tick % 1000 === 0 ? 0 : 1)}k` : `$${tick}`}
                                </span>
                              ))}
                            </div>

                            {/* Bars + Horizontal Dashed Grid */}
                            <div className="flex-1 min-w-0">
                              <div className="relative h-48 border-l border-b border-neutral-300 dark:border-[#2A2A2A] px-2 flex items-end justify-between gap-1.5 sm:gap-2">
                                {/* Horizontal Gridlines */}
                                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                                  {[0, 1, 2, 3].map((row) => (
                                    <div
                                      key={row}
                                      className="w-full border-t border-dashed border-neutral-200 dark:border-[#1E1E1E]"
                                    />
                                  ))}
                                  <div />
                                </div>

                                {chartDays.map((point, idx) => {
                                  const loadedPct =
                                    point.loaded > 0 ? Math.max(4, Math.min(100, (point.loaded / chartTopCents) * 100)) : 2;
                                  const wdPct =
                                    point.withdrawn > 0 ? Math.max(4, Math.min(100, (point.withdrawn / chartTopCents) * 100)) : 2;
                                  const hovered = hoveredDayIndex === idx;
                                  return (
                                    <div
                                      key={point.date}
                                      onMouseEnter={() => setHoveredDayIndex(idx)}
                                      onMouseLeave={() => setHoveredDayIndex(null)}
                                      className="relative z-10 flex-1 h-full flex items-end justify-center gap-1 sm:gap-1.5 cursor-pointer"
                                    >
                                      {hovered && (
                                        <div className="absolute -top-2 left-1/2 -translate-x-1/2 -translate-y-full z-20 whitespace-nowrap rounded-xl bg-neutral-950 text-white border border-[#2A2A2A] px-2.5 py-1.5 text-[10px] font-mono shadow-xl pointer-events-none">
                                          <p className="font-semibold text-[#00D632]">{point.date}</p>
                                          <p>In: {formatCurrency(point.loaded)}</p>
                                          <p>Out: {formatCurrency(point.withdrawn)}</p>
                                          <p>Tx: {point.requests}</p>
                                        </div>
                                      )}
                                      <div
                                        className="w-2.5 sm:w-4 rounded-t-md bg-[#00D632] transition-all duration-300"
                                        style={{
                                          height: `${loadedPct}%`,
                                          opacity: point.loaded > 0 ? 1 : 0.22,
                                        }}
                                        title={`Loaded: ${formatCurrency(point.loaded)}`}
                                      />
                                      <div
                                        className="w-2.5 sm:w-4 rounded-t-md bg-sky-400 transition-all duration-300"
                                        style={{
                                          height: `${wdPct}%`,
                                          opacity: point.withdrawn > 0 ? 1 : 0.22,
                                        }}
                                        title={`Withdrawn: ${formatCurrency(point.withdrawn)}`}
                                      />
                                    </div>
                                  );
                                })}
                              </div>

                              <div className="flex items-center justify-between gap-1 sm:gap-2 pt-2 px-2 text-[10px] sm:text-[11px] font-mono text-neutral-500 dark:text-[#A1A1A1]">
                                {chartDays.map((point) => (
                                  <span key={point.date} className="flex-1 text-center truncate">
                                    {point.label}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Right: Website Activity & Status Bar Chart */}
                        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <h2 className="font-display text-sm font-semibold">
                                Website Performance Bar Chart
                              </h2>
                              <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                                Live platform growth &amp; operations counts
                              </p>
                            </div>
                            <span className="text-xs font-mono text-[#009924] dark:text-[#00D632] tabular-nums">
                              {totalRequests} req
                            </span>
                          </div>

                          <div className="flex items-stretch gap-2.5 pt-4">
                            <div className="h-44 flex flex-col justify-between text-right pr-1 text-[10px] font-mono text-neutral-500 dark:text-[#A1A1A1] tabular-nums shrink-0 pb-1">
                              {siteTicks.map((t) => (
                                <span key={t}>{t}</span>
                              ))}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="relative h-44 border-l border-b border-neutral-300 dark:border-[#2A2A2A] px-2 flex items-end justify-between gap-2">
                                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                                  {[0, 1, 2, 3].map((row) => (
                                    <div
                                      key={row}
                                      className="w-full border-t border-dashed border-neutral-200 dark:border-[#1E1E1E]"
                                    />
                                  ))}
                                  <div />
                                </div>

                                {siteBarMetrics.map((bar) => {
                                  const heightPct =
                                    bar.count > 0 ? Math.max(8, Math.min(100, (bar.count / siteTop) * 100)) : 3;
                                  return (
                                    <div
                                      key={bar.key}
                                      className="relative z-10 flex-1 h-full flex flex-col items-center justify-end gap-1"
                                    >
                                      <span className="text-[10px] font-mono font-bold text-neutral-700 dark:text-neutral-200 tabular-nums">
                                        {bar.count}
                                      </span>
                                      <div
                                        className="w-full max-w-[28px] rounded-t-md transition-all duration-300"
                                        style={{
                                          height: `${heightPct}%`,
                                          backgroundColor: bar.color,
                                          opacity: bar.count > 0 ? 1 : 0.25,
                                        }}
                                        title={`${bar.label}: ${bar.count}`}
                                      />
                                    </div>
                                  );
                                })}
                              </div>

                              <div className="flex items-center justify-between gap-1 pt-2 px-1 text-[10px] font-medium text-neutral-600 dark:text-[#A1A1A1]">
                                {siteBarMetrics.map((bar) => (
                                  <span key={bar.key} className="flex-1 text-center truncate">
                                    {bar.label}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-4 gap-2 pt-1 border-t border-neutral-200 dark:border-[#222222] text-[11px]">
                            <div className="font-mono text-neutral-600 dark:text-[#A1A1A1]">
                              Credited: <span className="text-[#009924] dark:text-[#00D632] font-bold">{sb.successful}</span>
                            </div>
                            <div className="font-mono text-neutral-600 dark:text-[#A1A1A1] text-center">
                              Approved: <span className="text-[#009924] dark:text-[#00D632] font-bold">{sb.approved || 0}</span>
                            </div>
                            <div className="font-mono text-neutral-600 dark:text-[#A1A1A1] text-center">
                              Pending: <span className="text-amber-600 dark:text-[#F5B942] font-bold">{sb.pending}</span>
                            </div>
                            <div className="font-mono text-neutral-600 dark:text-[#A1A1A1] text-right">
                              Hold/Decl: <span className="text-red-500 font-bold">{sb.on_hold + sb.rejected + (sb.declined || 0)}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Recent Activity Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Recently Registered Clients */}
                    <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                        <h2 className="font-display text-sm font-semibold">Recently Registered Clients</h2>
                        <button
                          type="button"
                          onClick={() => selectSection('clients')}
                          className="text-xs text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                        >
                          View all
                        </button>
                      </div>
                      <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                        {overview.recentClients.length === 0 ? (
                          <p className="p-6 text-xs text-neutral-500 text-center">No registered clients yet.</p>
                        ) : (
                          overview.recentClients.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => void loadClientDetail(c.id)}
                              className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-[#151515] cursor-pointer"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {c.avatarUrl && !brokenAvatars[c.avatarUrl] ? (
                                  <img
                                    src={c.avatarUrl}
                                    alt={c.fullName}
                                    referrerPolicy="no-referrer"
                                    onError={() => setBrokenAvatars((prev) => ({ ...prev, [c.avatarUrl!]: true }))}
                                    className="w-8 h-8 rounded-lg object-cover shrink-0 border border-neutral-200 dark:border-[#222222]"
                                  />
                                ) : (
                                  <div className="w-8 h-8 rounded-lg bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-xs font-bold flex items-center justify-center shrink-0">
                                    {c.fullName.slice(0, 2).toUpperCase()}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold truncate">{c.fullName}</p>
                                  <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] truncate flex items-center gap-1.5">
                                    <span className="truncate">{c.email}</span>
                                    <span>·</span>
                                    <CountryFlag country={c.country} size="sm" />
                                    <span>{c.country}</span>
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-mono font-semibold text-[#009924] dark:text-[#00D632] shrink-0">
                                {formatCurrency(c.balances.availableBalance)}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Recent Loading Requests */}
                    <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                        <h2 className="font-display text-sm font-semibold">Recent Loading Requests</h2>
                        <button
                          type="button"
                          onClick={() => selectSection('loading')}
                          className="text-xs text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                        >
                          Manage
                        </button>
                      </div>
                      <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                        {overview.recentLoading.length === 0 ? (
                          <p className="p-6 text-xs text-neutral-500 text-center">No loading requests yet.</p>
                        ) : (
                          overview.recentLoading.map((r) => (
                            <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold truncate">{r.clientName}</p>
                                <p className="text-[11px] font-mono text-neutral-500 dark:text-[#A1A1A1] truncate">
                                  {r.reference} · {formatDate(r.createdAt)}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-xs font-mono font-bold">{formatCurrency(r.amount)}</p>
                                <StatusBadge status={r.status} />
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Recent Withdrawal Requests */}
                    <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                        <h2 className="font-display text-sm font-semibold">Recent Withdrawal Requests</h2>
                        <button
                          type="button"
                          onClick={() => selectSection('withdrawals')}
                          className="text-xs text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                        >
                          Manage
                        </button>
                      </div>
                      <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                        {overview.recentWithdrawals.length === 0 ? (
                          <p className="p-6 text-xs text-neutral-500 text-center">No withdrawal requests yet.</p>
                        ) : (
                          overview.recentWithdrawals.map((r) => (
                            <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold truncate">{r.clientName}</p>
                                <p className="text-[11px] font-mono text-neutral-500 dark:text-[#A1A1A1] truncate">
                                  {r.payoutMethod} · {r.reference}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-xs font-mono font-bold">{formatCurrency(r.amount)}</p>
                                <StatusBadge status={r.status} />
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Recent Admin Actions & Transactions */}
                    <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                        <h2 className="font-display text-sm font-semibold">Recent Admin Activity</h2>
                        <button
                          type="button"
                          onClick={() => selectSection('audit')}
                          className="text-xs text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                        >
                          Audit logs
                        </button>
                      </div>
                      <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                        {overview.recentLogs.length === 0 ? (
                          <p className="p-6 text-xs text-neutral-500 text-center">No administrative actions recorded yet.</p>
                        ) : (
                          overview.recentLogs.slice(0, 6).map((log) => (
                            <div key={log.id} className="px-5 py-3 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[#009924] dark:text-[#00D632] font-mono">
                                  {log.action}
                                </span>
                                <span className="text-[11px] font-mono text-neutral-500">
                                  {formatDateTime(log.createdAt)}
                                </span>
                              </div>
                              <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">{log.details}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* CLIENTS */}
              {section === 'clients' && (
                <motion.div key="admin-clients" {...SLIDE_TRANSITION} className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={clientSearch}
                        onChange={(e) => setClientSearch(e.target.value)}
                        placeholder="Search clients by name, email, phone, or ID..."
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                      {filteredClients.length} client(s)
                    </span>
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                    {filteredClients.length === 0 ? (
                      <div className="p-10 text-center text-sm text-neutral-500 dark:text-[#A1A1A1]">
                        No registered clients match your search.
                      </div>
                    ) : (
                      <>
                        {/* Desktop Table */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-neutral-200 dark:border-[#222222] text-[11px] font-medium text-neutral-500 dark:text-[#A1A1A1]">
                                <th className="py-3.5 px-5">Client</th>
                                <th className="py-3.5 px-4">Phone &amp; Country</th>
                                <th className="py-3.5 px-4">Registered</th>
                                <th className="py-3.5 px-4">Status</th>
                                <th className="py-3.5 px-4 text-right">Available</th>
                                <th className="py-3.5 px-5 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-200 dark:divide-[#222222] text-xs">
                              {filteredClients.map((c) => (
                                <tr key={c.id} className="hover:bg-neutral-50 dark:hover:bg-[#151515]">
                                  <td className="py-3.5 px-5">
                                    <div className="flex items-center gap-3">
                                      {c.avatarUrl && !brokenAvatars[c.avatarUrl] ? (
                                        <img
                                          src={c.avatarUrl}
                                          alt={c.fullName}
                                          referrerPolicy="no-referrer"
                                          onError={() => setBrokenAvatars((prev) => ({ ...prev, [c.avatarUrl!]: true }))}
                                          className="w-8 h-8 rounded-lg object-cover shrink-0 border border-neutral-200 dark:border-[#222222]"
                                        />
                                      ) : (
                                        <div className="w-8 h-8 rounded-lg bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-xs font-bold flex items-center justify-center shrink-0">
                                          {c.fullName.slice(0, 2).toUpperCase()}
                                        </div>
                                      )}
                                      <div className="min-w-0">
                                        <p className="font-semibold text-neutral-950 dark:text-white">{c.fullName}</p>
                                        <p className="text-neutral-500 dark:text-[#A1A1A1]">
                                          {c.email} · <span className="font-mono">{c.clientCode}</span>
                                        </p>
                                        {inlineCashTagClientId === c.id ? (
                                          <div className="mt-1.5 flex items-center gap-1.5">
                                            <input
                                              type="text"
                                              autoFocus
                                              value={inlineCashTagValue}
                                              onChange={(e) => setInlineCashTagValue(e.target.value)}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  e.preventDefault();
                                                  void handleSaveInlineCashTag(c.id);
                                                } else if (e.key === 'Escape') {
                                                  setInlineCashTagClientId(null);
                                                }
                                              }}
                                              placeholder="$Cashtag"
                                              className="w-36 px-2 py-1 rounded-md bg-white dark:bg-[#0A0A0A] border border-[#00D632] text-[11px] font-mono focus:outline-none"
                                            />
                                            <button
                                              type="button"
                                              disabled={inlineCashTagSaving}
                                              onClick={() => void handleSaveInlineCashTag(c.id)}
                                              className="p-1 rounded-md bg-[#00D632] text-black hover:bg-[#00B92B] cursor-pointer disabled:opacity-50"
                                              title="Save $Cashtag"
                                            >
                                              <Check className="w-3 h-3" />
                                            </button>
                                            <button
                                              type="button"
                                              disabled={inlineCashTagSaving}
                                              onClick={() => setInlineCashTagClientId(null)}
                                              className="p-1 rounded-md bg-neutral-200 dark:bg-[#222222] text-neutral-700 dark:text-neutral-300 cursor-pointer"
                                              title="Cancel"
                                            >
                                              <X className="w-3 h-3" />
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="mt-1 flex items-center gap-1.5">
                                            <span
                                              className={`font-mono text-[11px] ${
                                                c.cashTag
                                                  ? 'font-semibold text-[#009924] dark:text-[#00D632]'
                                                  : 'text-neutral-400 dark:text-[#737373]'
                                              }`}
                                            >
                                              {c.cashTag || 'No $Cashtag'}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setInlineCashTagClientId(c.id);
                                                setInlineCashTagValue(c.cashTag || '');
                                              }}
                                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-[#1B1B1B] hover:border-[#00D632]/50 border border-neutral-200 dark:border-[#2A2A2A] text-[10px] font-medium text-neutral-700 dark:text-[#CCCCCC] hover:text-[#00D632] cursor-pointer"
                                              title="Edit client $Cashtag"
                                            >
                                              <Pencil className="w-2.5 h-2.5" />
                                              <span>{c.cashTag ? 'Edit' : 'Set Tag'}</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <p className="font-mono">{c.phone}</p>
                                    <p className="text-neutral-500 dark:text-[#A1A1A1] flex items-center gap-1.5 mt-0.5">
                                      <CountryFlag country={c.country} size="sm" />
                                      <span>{c.country}</span>
                                    </p>
                                  </td>
                                  <td className="py-3.5 px-4 font-mono text-neutral-500 dark:text-[#A1A1A1]">
                                    {formatDate(c.createdAt)}
                                  </td>
                                  <td className="py-3.5 px-4">
                                    {c.accountStatus === 'active' ? (
                                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#009924] dark:text-[#00D632]">
                                        <UserCheck className="w-3.5 h-3.5" /> Active
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-[#FF4545]">
                                        <UserX className="w-3.5 h-3.5" /> Suspended
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 text-right font-mono font-semibold tabular-nums">
                                    {formatCurrency(c.balances.availableBalance)}
                                  </td>
                                  <td className="py-3.5 px-5 text-right">
                                    <div className="inline-flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => void loadClientDetail(c.id)}
                                        className="px-3 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs cursor-pointer"
                                      >
                                        Profile
                                      </button>
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() =>
                                          void handleToggleClientStatus(
                                            c.id,
                                            c.accountStatus === 'active' ? 'suspended' : 'active'
                                          )
                                        }
                                        className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-medium cursor-pointer"
                                      >
                                        {c.accountStatus === 'active' ? 'Suspend' : 'Restore'}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Client Cards */}
                        <div className="md:hidden divide-y divide-neutral-200 dark:divide-[#222222]">
                          {filteredClients.map((c) => (
                            <div key={c.id} className="p-4 space-y-3">
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  {c.avatarUrl && !brokenAvatars[c.avatarUrl] ? (
                                    <img
                                      src={c.avatarUrl}
                                      alt={c.fullName}
                                      referrerPolicy="no-referrer"
                                      onError={() => setBrokenAvatars((prev) => ({ ...prev, [c.avatarUrl!]: true }))}
                                      className="w-10 h-10 rounded-xl object-cover shrink-0 border border-neutral-200 dark:border-[#222222]"
                                    />
                                  ) : (
                                    <div className="w-10 h-10 rounded-xl bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-xs font-bold flex items-center justify-center shrink-0">
                                      {c.fullName.slice(0, 2).toUpperCase()}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold truncate">{c.fullName}</p>
                                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1] truncate">
                                      {c.email}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-sm font-mono font-bold text-[#009924] dark:text-[#00D632] shrink-0">
                                  {formatCurrency(c.balances.availableBalance)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-[#A1A1A1]">
                                <span className="font-mono">{c.clientCode}</span>
                                {inlineCashTagClientId === c.id ? (
                                  <div className="flex items-center gap-1.5 w-full mt-1">
                                    <input
                                      type="text"
                                      autoFocus
                                      value={inlineCashTagValue}
                                      onChange={(e) => setInlineCashTagValue(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void handleSaveInlineCashTag(c.id);
                                        } else if (e.key === 'Escape') {
                                          setInlineCashTagClientId(null);
                                        }
                                      }}
                                      placeholder="$Cashtag"
                                      className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0A0A0A] border border-[#00D632] text-xs font-mono"
                                    />
                                    <button
                                      type="button"
                                      disabled={inlineCashTagSaving}
                                      onClick={() => void handleSaveInlineCashTag(c.id)}
                                      className="px-2.5 py-1 rounded-lg bg-[#00D632] text-black text-xs font-semibold cursor-pointer"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      disabled={inlineCashTagSaving}
                                      onClick={() => setInlineCashTagClientId(null)}
                                      className="px-2 py-1 rounded-lg bg-neutral-200 dark:bg-[#222222] text-xs cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineCashTagClientId(c.id);
                                      setInlineCashTagValue(c.cashTag || '');
                                    }}
                                    className="inline-flex items-center gap-1 font-mono font-semibold text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                                  >
                                    <span>{c.cashTag || '+ Set $Cashtag'}</span>
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                )}
                                <span className="font-mono">{c.phone}</span>
                                <span className="inline-flex items-center gap-1">
                                  <CountryFlag country={c.country} size="sm" />
                                  <span>{c.country}</span>
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => void loadClientDetail(c.id)}
                                  className="px-3 py-1.5 rounded-lg bg-[#00D632] text-black font-semibold text-xs cursor-pointer"
                                >
                                  Profile &amp; Accounts
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() =>
                                    void handleToggleClientStatus(
                                      c.id,
                                      c.accountStatus === 'active' ? 'suspended' : 'active'
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-medium cursor-pointer"
                                >
                                  {c.accountStatus === 'active' ? 'Suspend' : 'Restore'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </motion.div>
              )}

              {/* LOADING / FUND REQUESTS */}
              {section === 'loading' && (
                <motion.div key="admin-loading" {...SLIDE_TRANSITION} className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222]">
                      {(['all', 'pending', 'processing', 'approved', 'successful', 'on_hold', 'declined', 'rejected'] as const).map(
                        (st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setLoadStatusFilter(st)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                              loadStatusFilter === st
                                ? 'bg-[#00D632] text-black font-semibold'
                                : 'text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white'
                            }`}
                          >
                            {st === 'all' ? 'All' : formatStatusLabel(st)}
                          </button>
                        )
                      )}
                    </div>
                    <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                      {filteredLoading.length} request(s)
                    </span>
                  </div>

                  <div className="space-y-3">
                    {filteredLoading.length === 0 ? (
                      <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-10 text-center text-sm text-neutral-500">
                        No fund loading requests found.
                      </div>
                    ) : (
                      filteredLoading.map((req) => {
                        const rawEdit = approvedAmounts[req.id] ?? (req.amount / 100).toFixed(2);
                        const parsedApprovedUsd = Number(rawEdit);
                        const validApprovedUsd =
                          Number.isFinite(parsedApprovedUsd) && parsedApprovedUsd >= 1
                            ? parsedApprovedUsd
                            : undefined;

                        return (
                          <div
                            key={req.id}
                            className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-3">
                                <span className="text-lg font-bold font-mono tabular-nums">
                                  {formatCurrency(req.amount)}
                                </span>
                                <StatusBadge status={req.status} />
                                <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                                  {req.reference}
                                </span>
                              </div>
                              <p className="text-xs font-medium">
                                {req.clientName} ({req.clientCode}) · {req.clientEmail} · {req.clientPhone}
                              </p>
                              <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                                Submitted {formatDateTime(req.createdAt)}
                                {req.targetAccount
                                  ? ` · Account: ${
                                      req.targetAccount === 'dollar'
                                        ? 'Dollar Account'
                                        : req.targetAccount === 'bitcoin'
                                          ? 'Bitcoin Wallet'
                                          : 'Cash App'
                                    }`
                                  : ''}
                                {req.cashTag ? ` · Tag: ${req.cashTag}` : ''}
                                {req.paymentReference ? ` · Ref: ${req.paymentReference}` : ''}
                              </p>
                              {req.holdReason && (
                                <p className="text-xs text-red-600 dark:text-[#FF4545] break-words">
                                  Reason: {req.holdReason}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <div className="flex items-center gap-1.5 rounded-lg bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] px-2.5 py-1">
                                <span className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] whitespace-nowrap">
                                  Approve $
                                </span>
                                <input
                                  type="number"
                                  min="1"
                                  step="0.01"
                                  value={rawEdit}
                                  onChange={(e) =>
                                    setApprovedAmounts((prev) => ({
                                      ...prev,
                                      [req.id]: e.target.value,
                                    }))
                                  }
                                  aria-label={`Custom approval amount for ${req.reference}`}
                                  className="w-24 bg-transparent text-xs font-mono font-semibold text-neutral-900 dark:text-white focus:outline-none"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => setInspectLoad(req)}
                                className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-medium cursor-pointer"
                              >
                                View Details
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy || !validApprovedUsd}
                                onClick={() =>
                                  handleStatusButtonClick(
                                    'loading',
                                    req.id,
                                    req.reference,
                                    'approved',
                                    req.clientName || 'Client',
                                    req.amount,
                                    validApprovedUsd
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Approved
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy || !validApprovedUsd}
                                onClick={() =>
                                  handleStatusButtonClick(
                                    'loading',
                                    req.id,
                                    req.reference,
                                    'successful',
                                    req.clientName || 'Client',
                                    req.amount,
                                    validApprovedUsd
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Credited
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() =>
                                  handleStatusButtonClick(
                                    'loading',
                                    req.id,
                                    req.reference,
                                    'on_hold',
                                    req.clientName || 'Client'
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-orange-500/15 text-orange-600 dark:text-[#FF9800] text-xs font-semibold cursor-pointer"
                              >
                                On Hold
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() =>
                                  handleStatusButtonClick(
                                    'loading',
                                    req.id,
                                    req.reference,
                                    'declined',
                                    req.clientName || 'Client'
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-red-500/15 text-red-600 dark:text-[#FF4545] text-xs font-semibold cursor-pointer"
                              >
                                Declined
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() =>
                                  handleStatusButtonClick(
                                    'loading',
                                    req.id,
                                    req.reference,
                                    'rejected',
                                    req.clientName || 'Client'
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-red-500/15 text-red-600 dark:text-[#FF4545] text-xs font-semibold cursor-pointer"
                              >
                                Rejected
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              )}

              {/* WITHDRAWAL REQUESTS */}
              {section === 'withdrawals' && (
                <motion.div key="admin-withdrawals" {...SLIDE_TRANSITION} className="space-y-5">
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 text-xs">
                      <p className="font-semibold text-neutral-950 dark:text-white">
                        Active Withdrawal Fee:{' '}
                        <span className="font-mono text-[#009924] dark:text-[#00D632]">
                          {formatCurrency(feeSettings?.withdrawalFeeCents ?? 25000)}
                        </span>
                        {pendingFeePaymentCount > 0 && (
                          <span className="ml-2 text-amber-600 dark:text-[#F5B942] font-semibold">
                            · {pendingFeePaymentCount} fee submission(s) awaiting verification
                          </span>
                        )}
                      </p>
                      <p className="text-neutral-500 dark:text-[#A1A1A1]">
                        Bitcoin Fee Wallet:{' '}
                        <span className="font-mono">
                          {feeSettings?.feeBitcoinWallet || 'Not configured yet (clients can contact admin)'}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectSection('fees')}
                      className="px-3.5 py-2 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black text-xs font-semibold cursor-pointer"
                    >
                      Configure Fee &amp; Verify Payments
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222]">
                      {(['all', 'pending', 'processing', 'approved', 'successful', 'on_hold', 'declined', 'rejected'] as const).map(
                        (st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setWdStatusFilter(st)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                              wdStatusFilter === st
                                ? 'bg-[#00D632] text-black font-semibold'
                                : 'text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white'
                            }`}
                          >
                            {st === 'all' ? 'All' : formatStatusLabel(st)}
                          </button>
                        )
                      )}
                    </div>
                    <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                      {filteredWithdrawals.length} withdrawal(s)
                    </span>
                  </div>

                  <div className="space-y-3">
                    {filteredWithdrawals.length === 0 ? (
                      <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-10 text-center text-sm text-neutral-500">
                        No withdrawal requests found.
                      </div>
                    ) : (
                      filteredWithdrawals.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-3">
                              <span className="text-lg font-bold font-mono tabular-nums">
                                {formatCurrency(req.amount)}
                              </span>
                              <StatusBadge status={req.status} />
                              <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                                {req.reference}
                              </span>
                            </div>
                            <p className="text-xs font-medium">
                              {req.clientName} ({req.clientCode}) · {req.clientEmail} · {req.clientPhone}
                            </p>
                            <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                              {req.payoutMethod}: <span className="font-mono">{req.payoutDetails}</span> · Submitted{' '}
                              {formatDateTime(req.createdAt)}
                            </p>
                            {req.holdReason ? (
                              <p
                                className={`text-xs font-medium break-words ${
                                  req.status === 'rejected' || req.status === 'declined'
                                    ? 'text-red-600 dark:text-[#FF4545]'
                                    : 'text-orange-600 dark:text-[#FF9800]'
                                }`}
                              >
                                {req.status === 'declined'
                                  ? 'Declined Reason: '
                                  : req.status === 'rejected'
                                    ? 'Rejected Reason: '
                                    : 'Reason: '}
                                {req.holdReason}
                              </p>
                            ) : (
                              (req.status === 'rejected' || req.status === 'declined' || req.status === 'on_hold') && (
                                <p className="text-xs text-red-500/80 italic">
                                  No reason added yet — click Add Reason.
                                </p>
                              )
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setInspectWithdrawal(req)}
                              className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-medium cursor-pointer"
                            >
                              View Details
                            </button>
                            {(req.status === 'rejected' || req.status === 'declined' || req.status === 'on_hold') && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => openEditWithdrawalReasonModal(req)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-black text-xs font-semibold cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>{req.holdReason ? 'Edit Reason' : 'Add Reason'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleStatusButtonClick(
                                  'withdrawal',
                                  req.id,
                                  req.reference,
                                  'processing',
                                  req.clientName || 'Client'
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 text-xs font-semibold cursor-pointer"
                            >
                              Processing
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleStatusButtonClick(
                                  'withdrawal',
                                  req.id,
                                  req.reference,
                                  'approved',
                                  req.clientName || 'Client'
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-xs font-semibold cursor-pointer"
                            >
                              Approved
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleStatusButtonClick(
                                  'withdrawal',
                                  req.id,
                                  req.reference,
                                  'successful',
                                  req.clientName || 'Client'
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black text-xs font-semibold cursor-pointer"
                            >
                              Credited
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleStatusButtonClick(
                                  'withdrawal',
                                  req.id,
                                  req.reference,
                                  'on_hold',
                                  req.clientName || 'Client'
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-orange-500/15 text-orange-600 dark:text-[#FF9800] text-xs font-semibold cursor-pointer"
                            >
                              On Hold
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleStatusButtonClick(
                                  'withdrawal',
                                  req.id,
                                  req.reference,
                                  'declined',
                                  req.clientName || 'Client'
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-red-500/15 text-red-600 dark:text-[#FF4545] text-xs font-semibold cursor-pointer"
                            >
                              Declined
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleStatusButtonClick(
                                  'withdrawal',
                                  req.id,
                                  req.reference,
                                  'rejected',
                                  req.clientName || 'Client'
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-red-500/15 text-red-600 dark:text-[#FF4545] text-xs font-semibold cursor-pointer"
                            >
                              Rejected
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </motion.div>
              )}

              {/* WITHDRAWAL FEES, BITCOIN WALLET & CLIENT PAYMENT INQUIRIES */}
              {section === 'fees' && (
                <motion.div key="admin-fees" {...SLIDE_TRANSITION} className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Card 1: Fee & Bitcoin / Contact Configuration */}
                    <form
                      onSubmit={handleSaveFeeSettings}
                      className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 space-y-4"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] flex items-center justify-center shrink-0">
                          <CreditCard className="w-4 h-4" />
                        </div>
                        <div>
                          <h2 className="font-display text-base font-bold">
                            Withdrawal Fee &amp; Payment Settings
                          </h2>
                          <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                            Edit the required withdrawal fee, Bitcoin payment wallet, Gift Card instructions, and Admin contact info.
                          </p>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Withdrawal Fee (USD)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-neutral-500">
                            $
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={feeUsdInput}
                            onChange={(e) => setFeeUsdInput(e.target.value)}
                            placeholder="250"
                            className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-mono focus:outline-none focus:border-[#00D632]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Bitcoin Wallet Address (Where Clients Pay Fee)
                        </label>
                        <input
                          type="text"
                          value={feeBtcWalletInput}
                          onChange={(e) => setFeeBtcWalletInput(e.target.value)}
                          placeholder="bc1q... Bitcoin wallet address for withdrawal fee"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs font-mono focus:outline-none focus:border-[#00D632]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Gift Card Payment Instructions
                        </label>
                        <textarea
                          rows={2}
                          value={feeGiftInstructionsInput}
                          onChange={(e) => setFeeGiftInstructionsInput(e.target.value)}
                          placeholder="Accepted gift cards (e.g. Apple, Steam, Razer Gold, Amazon) and submission notes..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                            Admin Contact Email
                          </label>
                          <input
                            type="text"
                            value={adminContactEmailInput}
                            onChange={(e) => setAdminContactEmailInput(e.target.value)}
                            placeholder="support@example.com"
                            className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                            Direct Handle (WhatsApp / Telegram)
                          </label>
                          <input
                            type="text"
                            value={adminContactHandleInput}
                            onChange={(e) => setAdminContactHandleInput(e.target.value)}
                            placeholder="@CashAdmin or +1..."
                            className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Contact &amp; Payment Note Shown to Clients
                        </label>
                        <textarea
                          rows={2}
                          value={adminContactNoteInput}
                          onChange={(e) => setAdminContactNoteInput(e.target.value)}
                          placeholder="Instructions shown when clients open Contact Admin or Pending fee popup..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={feeSaving}
                        className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {feeSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>Save Fee &amp; Wallet Settings</span>
                      </button>
                    </form>

                    {/* Card 2 & 3: Client Fee Payments & Payment Inquiries */}
                    <div className="lg:col-span-7 space-y-6">
                      <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                        <div className="px-5 py-4 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between gap-2">
                          <h3 className="font-display text-sm font-bold">
                            Client Withdrawal Fee Payments ({feePayments.length})
                          </h3>
                          {pendingFeePaymentCount > 0 && (
                            <span className="text-xs font-mono font-semibold text-amber-600 dark:text-[#F5B942]">
                              {pendingFeePaymentCount} Pending
                            </span>
                          )}
                        </div>
                        {feePayments.length === 0 ? (
                          <div className="p-8 text-center text-xs text-neutral-500">
                            No client withdrawal fee submissions yet.
                          </div>
                        ) : (
                          <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                            {feePayments.map((fp) => (
                              <div key={fp.id} className="p-4 space-y-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-bold font-mono tabular-nums">
                                        {formatCurrency(fp.amountCents)}
                                      </span>
                                      <span className="text-xs font-semibold text-neutral-800 dark:text-white">
                                        {fp.paymentMethod === 'cash_app'
                                          ? 'Cash App'
                                          : fp.paymentMethod === 'bitcoin'
                                            ? 'Bitcoin'
                                            : fp.giftCardBrand || 'Gift Card'}
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold capitalize ${
                                          fp.status === 'verified'
                                            ? 'bg-[#00D632]/15 text-[#009924] dark:text-[#00D632]'
                                            : fp.status === 'rejected'
                                              ? 'bg-red-500/15 text-red-600 dark:text-[#FF4545]'
                                              : 'bg-amber-500/15 text-amber-700 dark:text-[#F5B942]'
                                        }`}
                                      >
                                        {fp.status === 'rejected' ? 'failed' : fp.status}
                                      </span>
                                    </div>
                                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                                      {fp.clientName || 'Client'} ({fp.clientCode || `#${fp.userId}`}) ·{' '}
                                      {fp.clientEmail}
                                    </p>
                                  </div>
                                  <span className="text-[11px] font-mono text-neutral-500">
                                    {formatDateTime(fp.createdAt)}
                                  </span>
                                </div>

                                <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-mono break-all space-y-2.5">
                                  <p>{fp.paymentDetails}</p>
                                  {fp.giftCardImageUrl && (
                                    <div className="pt-1 space-y-1.5">
                                      <p className="font-sans text-[11px] font-semibold text-[#009924] dark:text-[#00D632]">
                                        Snapped Gift Card Photo:
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => setInspectGiftCardUrl(fp.giftCardImageUrl)}
                                        className="block rounded-xl overflow-hidden border border-neutral-200 dark:border-[#2A2A2A] hover:border-[#00D632] transition-colors cursor-pointer"
                                        title="Click to enlarge gift card photo"
                                      >
                                        <img
                                          src={fp.giftCardImageUrl}
                                          alt="Client gift card upload"
                                          className="max-h-48 w-auto object-contain bg-black/5"
                                        />
                                      </button>
                                    </div>
                                  )}
                                  {fp.withdrawalRequestId ? (
                                    <p className="font-sans text-neutral-500 dark:text-[#A1A1A1] mt-1">
                                      Linked withdrawal ID: #{fp.withdrawalRequestId}
                                    </p>
                                  ) : null}
                                </div>

                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={feeNoteById[fp.id] ?? fp.adminNote ?? ''}
                                    onChange={(e) =>
                                      setFeeNoteById((prev) => ({ ...prev, [fp.id]: e.target.value }))
                                    }
                                    placeholder="Optional verification or decline note..."
                                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs"
                                  />
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={() => void handleFeePaymentDecision(fp.id, 'verified')}
                                      className="px-3 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      Verify Fee Paid
                                    </button>
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={() => void handleFeePaymentDecision(fp.id, 'rejected')}
                                      className="px-3 py-1.5 rounded-lg bg-red-500/15 text-red-600 dark:text-[#FF4545] text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      Failed
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                        <div className="px-5 py-4 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <MessageSquare className="w-4 h-4 text-[#00D632]" />
                            <h3 className="font-display text-sm font-bold">
                              Client Messages &amp; Withdrawal Requests ({contactInquiries.length})
                            </h3>
                          </div>
                        </div>
                        {contactInquiries.length === 0 ? (
                          <div className="p-8 text-center text-xs text-neutral-500">
                            No client messages or withdrawal requests yet.
                          </div>
                        ) : (
                          <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                            {contactInquiries.map((inq) => (
                              <div key={inq.id} className="p-4 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-xs">
                                    <span className="font-semibold">{inq.clientName || 'Client'}</span>{' '}
                                    <span className="font-mono text-neutral-500">
                                      ({inq.clientCode || `#${inq.userId}`})
                                    </span>{' '}
                                    · Subject:{' '}
                                    <span className="font-semibold text-[#009924] dark:text-[#00D632]">
                                      {inq.subject}
                                    </span>
                                  </div>
                                  <span className="text-[11px] font-mono text-neutral-500">
                                    {formatDateTime(inq.createdAt)}
                                  </span>
                                </div>
                                <p className="text-xs text-neutral-700 dark:text-[#E5E5E5] break-words">
                                  {inq.message}
                                </p>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void loadClientDetail(inq.userId)}
                                    className="px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-[11px] font-medium cursor-pointer"
                                  >
                                    Open Client Profile
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNotifTarget('user');
                                      setNotifUserId(inq.userId);
                                      setNotifTitle('Withdrawal Fee Payment Instructions');
                                      selectSection('notifications');
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-[11px] font-semibold cursor-pointer"
                                  >
                                    Send Direct Reply
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* TRANSACTIONS */}
              {section === 'transactions' && (
                <motion.div key="admin-transactions" {...SLIDE_TRANSITION} className="space-y-5">
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="relative">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={txSearch}
                        onChange={(e) => setTxSearch(e.target.value)}
                        placeholder="Search client, reference, description..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <select
                      value={txTypeFilter}
                      onChange={(e) => setTxTypeFilter(e.target.value as 'all' | TransactionType)}
                      className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                    >
                      <option value="all">All Types</option>
                      <option value="funds_loaded">Funds Loaded</option>
                      <option value="withdrawal">Withdrawal</option>
                      <option value="adjustment">Adjustment</option>
                      <option value="refund">Refund</option>
                    </select>
                    <select
                      value={txStatusFilter}
                      onChange={(e) => setTxStatusFilter(e.target.value as 'all' | RequestStatus)}
                      className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                    >
                      <option value="all">All Statuses</option>
                      <option value="successful">Credited</option>
                      <option value="approved">Approved</option>
                      <option value="pending">Pending</option>
                      <option value="processing">Processing</option>
                      <option value="on_hold">On Hold</option>
                      <option value="declined">Declined</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                    {filteredTransactions.length === 0 ? (
                      <div className="p-10 text-center text-sm text-neutral-500">No transactions match filters.</div>
                    ) : (
                      <>
                        {/* Desktop Table */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-neutral-200 dark:border-[#222222] text-[11px] font-medium text-neutral-500 dark:text-[#A1A1A1]">
                                <th className="py-3.5 px-5">Client</th>
                                <th className="py-3.5 px-4">Type</th>
                                <th className="py-3.5 px-4">Channel</th>
                                <th className="py-3.5 px-4">Ref / ID</th>
                                <th className="py-3.5 px-4">Date</th>
                                <th className="py-3.5 px-4">Status</th>
                                <th className="py-3.5 px-5 text-right">Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-200 dark:divide-[#222222] text-xs">
                              {filteredTransactions.map((tx) => (
                                <tr key={tx.id} className="hover:bg-neutral-50 dark:hover:bg-[#151515]">
                                  <td className="py-3.5 px-5">
                                    <p className="font-semibold text-neutral-950 dark:text-white whitespace-nowrap">
                                      {tx.clientName || 'Client'}
                                    </p>
                                    <p className="text-[11px] text-neutral-500">
                                      {tx.transactionType === 'withdrawal'
                                        ? 'Withdrew amount'
                                        : tx.clientEmail}
                                    </p>
                                  </td>
                                  <td className="py-3.5 px-4 whitespace-nowrap">
                                    {formatTransactionType(tx.transactionType)}
                                  </td>
                                  <td className="py-3.5 px-4 text-[#009924] dark:text-[#00D632] font-medium whitespace-nowrap">
                                    {tx.channel || 'Cash loading'}
                                  </td>
                                  <td className="py-3.5 px-4 font-mono whitespace-nowrap">
                                    {tx.reference} <span className="text-neutral-500">#{tx.id}</span>
                                  </td>
                                  <td className="py-3.5 px-4 font-mono text-neutral-500 whitespace-nowrap">
                                    {formatDateTime(tx.createdAt)}
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <StatusBadge status={tx.status} />
                                  </td>
                                  <td className="py-3.5 px-5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                    {tx.transactionType === 'withdrawal' || tx.amount < 0 ? '-' : '+'}
                                    {formatCurrency(Math.abs(tx.amount))}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Transaction Cards */}
                        <div className="md:hidden divide-y divide-neutral-200 dark:divide-[#222222]">
                          {filteredTransactions.map((tx) => (
                            <div key={tx.id} className="p-4 space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold break-words">
                                    {tx.transactionType === 'withdrawal'
                                      ? `Withdrawn by ${tx.clientName || 'Client'}`
                                      : `${formatTransactionType(tx.transactionType)} · ${tx.clientName || 'Client'}`}
                                  </p>
                                  <p className="text-xs font-medium text-[#009924] dark:text-[#00D632] mt-0.5">
                                    {tx.channel || 'Cash loading'}
                                  </p>
                                </div>
                                <span className="text-sm font-mono font-bold tabular-nums shrink-0">
                                  {tx.transactionType === 'withdrawal' || tx.amount < 0 ? '-' : '+'}
                                  {formatCurrency(Math.abs(tx.amount))}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-mono text-neutral-500">
                                  {tx.reference} · #{tx.id}
                                </span>
                                <StatusBadge status={tx.status} />
                              </div>
                              <p className="text-xs text-neutral-500">{formatDateTime(tx.createdAt)}</p>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </motion.div>
              )}

              {/* PASSWORD RECOVERY CODES (ADMIN -> CLIENT EMAIL DISPATCH) */}
              {section === 'recovery' && (
                <motion.div key="admin-recovery" {...SLIDE_TRANSITION} className="space-y-5">
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-lg font-bold">Client Password Recovery Requests</h2>
                      <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                        Generate a 6-digit verification code for any client request and send it to their registered email address.
                      </p>
                    </div>
                    <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                      {recoveryRequests.length} total · {pendingRecoveryCount} pending
                    </span>
                  </div>

                  <div className="space-y-3">
                    {recoveryRequests.length === 0 ? (
                      <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-10 text-center text-sm text-neutral-500 dark:text-[#A1A1A1]">
                        No client password recovery requests yet. You can also generate a code anytime from any client&apos;s Profile.
                      </div>
                    ) : (
                      recoveryRequests.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="font-semibold text-sm">{req.clientName}</span>
                              <span className="text-xs font-mono text-neutral-500">({req.clientCode})</span>
                              <span
                                className={`text-[11px] font-semibold uppercase tracking-wide ${
                                  req.status === 'pending'
                                    ? 'text-amber-600 dark:text-[#F5B942]'
                                    : req.status === 'code_sent'
                                      ? 'text-sky-600 dark:text-sky-400'
                                      : 'text-[#009924] dark:text-[#00D632]'
                                }`}
                              >
                                {req.status === 'pending'
                                  ? 'Pending Dispatch'
                                  : req.status === 'code_sent'
                                    ? 'Code Sent'
                                    : 'Completed'}
                              </span>
                            </div>
                            <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                              Email: <span className="font-mono text-neutral-900 dark:text-white">{req.email}</span> · Requested{' '}
                              {formatDateTime(req.createdAt)}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void loadClientDetail(req.userId)}
                              className="px-3 py-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-medium cursor-pointer"
                            >
                              Client Profile
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleGenerateRecoveryCode({ recoveryRequestId: req.id })}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs cursor-pointer disabled:opacity-50"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>{req.status === 'pending' ? 'Generate & Email Code' : 'Issue New Code'}</span>
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </motion.div>
              )}

              {/* DAILY DEMO ACTIVITY MANAGER */}
              {section === 'demo' && (
                <motion.div key="admin-demo" {...SLIDE_TRANSITION} className="space-y-6">
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-lg font-bold">Daily Demo Activity Feed</h2>
                      <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                        Update the live client portrait feed shown on the authentication screen every day.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleRefreshDemoDaily()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Stamp All for Today</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <form
                      onSubmit={handleSaveDemoActivity}
                      className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-sm font-bold">
                          {editingDemoId !== null ? `Edit Demo Entry #${editingDemoId}` : 'Publish Daily Activity'}
                        </h3>
                        {editingDemoId !== null && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDemoId(null);
                              setDemoClientName('');
                              setDemoCashTag('');
                              setDemoMessage('');
                              setDemoAvatarDataUrl(null);
                            }}
                            className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                          >
                            Cancel edit
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Client Display Name
                        </label>
                        <input
                          type="text"
                          required
                          value={demoClientName}
                          onChange={(e) => setDemoClientName(e.target.value)}
                          placeholder="e.g. David Johnson"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Masked $Cashtag (USA Cash App) or BTC Tag (Any Country)
                        </label>
                        <input
                          type="text"
                          value={demoCashTag}
                          onChange={(e) => setDemoCashTag(e.target.value)}
                          placeholder="e.g. $DavidJ*** (USA) or BTC:bc1q*** (Any Country)"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-mono focus:outline-none focus:border-[#00D632]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Daily Activity Message
                        </label>
                        <input
                          type="text"
                          required
                          value={demoMessage}
                          onChange={(e) => setDemoMessage(e.target.value)}
                          placeholder="e.g. David Johnson (United States) just withdrew $5,000 via Cash App."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                        />
                      </div>

                      <div
                        onDragEnter={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDemoDragOver(true);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDemoDragOver(true);
                        }}
                        onDragLeave={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                          setDemoDragOver(false);
                        }}
                        onDrop={(e) => void handleDemoImageDrop(e)}
                        onPaste={(e) => void handleDemoImagePaste(e)}
                        className={`space-y-2 rounded-xl p-3 border-2 transition-all ${
                          demoDragOver
                            ? 'border-dashed border-[#00D632] bg-[#00D632]/10'
                            : 'border-dashed border-neutral-300 dark:border-[#2A2A2A] bg-neutral-50/50 dark:bg-[#101010]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1]">
                            Client Portrait Icon (Drop or Select)
                          </label>
                          <span className="text-[10px] font-mono text-[#009924] dark:text-[#00D632]">
                            {demoDragOver ? 'Drop image now' : 'Drag & drop ready'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          {DEMO_PORTRAIT_PRESETS.map((preset) => {
                            const selected = !demoAvatarDataUrl && demoAvatarPreset === preset.url;
                            return (
                              <button
                                key={preset.url}
                                type="button"
                                onClick={() => {
                                  setDemoAvatarDataUrl(null);
                                  setDemoAvatarPreset(preset.url);
                                }}
                                className={`p-0.5 rounded-xl border-2 transition-all cursor-pointer ${
                                  selected ? 'border-[#00D632]' : 'border-transparent opacity-70 hover:opacity-100'
                                }`}
                                title={preset.label}
                              >
                                <img
                                  src={preset.url}
                                  alt={preset.label}
                                  referrerPolicy="no-referrer"
                                  className="w-11 h-11 rounded-lg object-cover"
                                />
                              </button>
                            );
                          })}

                          <input
                            ref={demoFileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/*"
                            onChange={handleDemoImagePick}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => demoFileInputRef.current?.click()}
                            className="h-12 px-3 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-dashed border-neutral-300 dark:border-[#333333] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[#00D632] cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5 text-[#00D632]" />
                            <span>{demoAvatarDataUrl ? 'Custom Selected' : 'Upload or Drop'}</span>
                          </button>
                        </div>
                        {demoAvatarDataUrl && (
                          <div className="flex items-center gap-2 pt-1">
                            <img
                              src={demoAvatarDataUrl}
                              alt="Uploaded demo client portrait"
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-lg object-cover border border-[#00D632]"
                            />
                            <button
                              type="button"
                              onClick={() => setDemoAvatarDataUrl(null)}
                              className="text-xs text-red-500 hover:underline cursor-pointer"
                            >
                              Clear custom photo
                            </button>
                          </div>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm disabled:opacity-50 cursor-pointer"
                      >
                        {editingDemoId !== null ? 'Update Daily Entry' : 'Add to Daily Feed'}
                      </button>
                    </form>

                    <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] divide-y divide-neutral-200 dark:divide-[#222222] overflow-hidden">
                      <div className="px-5 py-3.5 flex items-center justify-between">
                        <h3 className="font-display text-sm font-semibold">
                          Scheduled Client Feed ({demoActivities.length})
                        </h3>
                        <span className="text-[11px] font-mono text-neutral-500">
                          Auto-updated daily
                        </span>
                      </div>
                      {demoActivities.length === 0 ? (
                        <div className="p-8 text-center text-xs text-neutral-500">
                          No demo activity items configured.
                        </div>
                      ) : (
                        demoActivities.map((item) => (
                          <div
                            key={item.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={item.avatarUrl}
                                alt={item.clientName}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const img = e.currentTarget;
                                  if (!img.dataset.fallbackApplied) {
                                    img.dataset.fallbackApplied = '1';
                                    img.src = DEMO_PORTRAIT_PRESETS[0].url;
                                  }
                                }}
                                className="w-11 h-11 rounded-full object-cover border border-neutral-200 dark:border-[#2A2A2A] shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold truncate">{item.clientName}</p>
                                  {item.cashTag && (
                                    <span className="text-[11px] font-mono text-[#009924] dark:text-[#00D632]">
                                      {item.cashTag}
                                    </span>
                                  )}
                                  <span className="text-[11px] font-mono text-neutral-500">
                                    {item.activityDate}
                                  </span>
                                </div>
                                <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] truncate">
                                  {item.message}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleToggleDemoActive(item)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                  item.active
                                    ? 'bg-[#00D632]/15 text-[#009924] dark:text-[#00D632]'
                                    : 'bg-neutral-100 dark:bg-[#151515] text-neutral-500'
                                }`}
                              >
                                {item.active ? 'Visible' : 'Hidden'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDemoId(item.id);
                                  setDemoClientName(item.clientName);
                                  setDemoCashTag(item.cashTag || '');
                                  setDemoMessage(item.message);
                                  setDemoAvatarPreset(item.avatarUrl);
                                  setDemoAvatarDataUrl(null);
                                }}
                                className="p-2 rounded-lg bg-neutral-100 dark:bg-[#151515] hover:text-[#00D632] cursor-pointer"
                                title="Edit item"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleDeleteDemoActivity(item.id)}
                                className="p-2 rounded-lg bg-red-500/10 text-red-600 dark:text-[#FF4545] cursor-pointer"
                                title="Delete item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </motion.div>
              )}

              {/* ADMIN LIVE CHAT INBOX & HUMAN AGENT REPLIES */}
              {section === 'chat' && (
                <motion.div key="admin-chat" {...SLIDE_TRANSITION} className="space-y-5">
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] flex items-center justify-center shrink-0">
                        <Headphones className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="font-display text-lg font-bold">Client Live Chat Support Inbox</h2>
                        <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                          AI assists clients first and escalates here when a Human Support Agent is needed. Reply directly to any client below.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void loadAllAdminData();
                        if (activeChatUserId) void loadChatThread(activeChatUserId, true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-semibold cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refresh Chats</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Left: Thread List */}
                    <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                      <div className="px-4 py-3 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                        <h3 className="font-display text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-[#A1A1A1]">
                          Conversations ({chatThreads.length})
                        </h3>
                        {unreadChatCount > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-[#00D632] text-black text-[10px] font-mono font-bold">
                            {unreadChatCount} unread
                          </span>
                        )}
                      </div>
                      <div className="max-h-[520px] overflow-y-auto divide-y divide-neutral-200 dark:divide-[#222222]">
                        {chatThreads.length === 0 ? (
                          <div className="p-8 text-center text-xs text-neutral-500">
                            No client chat threads yet.
                          </div>
                        ) : (
                          chatThreads.map((t) => {
                            const selected = activeChatUserId === t.userId;
                            return (
                              <button
                                key={t.userId}
                                type="button"
                                onClick={() => void loadChatThread(t.userId)}
                                className={`w-full p-4 text-left transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-[#00D632]/12 border-l-2 border-l-[#00D632]'
                                    : 'hover:bg-neutral-50 dark:hover:bg-[#151515]'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {t.clientAvatarUrl && !brokenAvatars[t.clientAvatarUrl] ? (
                                      <img
                                        src={t.clientAvatarUrl}
                                        alt={t.clientName}
                                        referrerPolicy="no-referrer"
                                        onError={() => setBrokenAvatars((prev) => ({ ...prev, [t.clientAvatarUrl!]: true }))}
                                        className="w-8 h-8 rounded-full object-cover border border-[#00D632]/50 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-8 h-8 rounded-full bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-[10px] font-bold flex items-center justify-center shrink-0">
                                        {t.clientName.slice(0, 2).toUpperCase()}
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold truncate text-neutral-950 dark:text-white">
                                        {t.clientName}
                                      </p>
                                      <p className="text-[10px] font-mono text-neutral-500 truncate">
                                        {t.clientCode} · {t.clientEmail}
                                      </p>
                                    </div>
                                  </div>
                                  {t.unreadCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#00D632] text-black text-[10px] font-mono font-bold shrink-0">
                                      {t.unreadCount}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] truncate mt-1.5">
                                  {t.lastMessage}
                                </p>
                                <div className="flex items-center justify-between gap-2 mt-2">
                                  {t.escalated ? (
                                    <span className="text-[10px] font-semibold text-amber-600 dark:text-[#F5B942]">
                                      Human Agent Connected
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-neutral-500">Leo AI Active</span>
                                  )}
                                  <span className="text-[10px] font-mono text-neutral-400">
                                    {formatDateTime(t.updatedAt)}
                                  </span>
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Right: Active Conversation */}
                    <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden flex flex-col min-h-[520px]">
                      {!activeChatUserId ? (
                        <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2 text-neutral-500">
                          <MessageSquare className="w-8 h-8 text-[#00D632]" />
                          <p className="text-sm font-semibold text-neutral-800 dark:text-white">
                            Select a client conversation
                          </p>
                          <p className="text-xs max-w-sm">
                            Choose any client on the left or from the Notification Box to inspect Leo AI chat records and send a human reply.
                          </p>
                        </div>
                      ) : chatThreadLoading ? (
                        <div className="flex-1 flex items-center justify-center gap-2 text-xs text-neutral-500">
                          <Loader2 className="w-4 h-4 animate-spin text-[#00D632]" />
                          <span>Loading client messages...</span>
                        </div>
                      ) : (
                        <>
                          <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-[#222222] flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {activeChatClient?.avatarUrl && !brokenAvatars[activeChatClient.avatarUrl] ? (
                                <img
                                  src={activeChatClient.avatarUrl}
                                  alt={activeChatClient.fullName}
                                  referrerPolicy="no-referrer"
                                  onError={() => setBrokenAvatars((prev) => ({ ...prev, [activeChatClient.avatarUrl!]: true }))}
                                  className="w-9 h-9 rounded-full object-cover border border-[#00D632]/60 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-xs font-bold flex items-center justify-center shrink-0">
                                  {(activeChatClient?.fullName || 'CL').slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <h3 className="font-display text-sm font-bold truncate">
                                    {activeChatClient?.fullName || `Client #${activeChatUserId}`}
                                  </h3>
                                  {activeChatThreadState?.escalated && (
                                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-[#F5B942] text-[10px] font-semibold">
                                      Escalated to Human
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] truncate">
                                  {activeChatClient?.clientCode} · Email Record: {activeChatClient?.email}
                                  {activeChatThreadState?.escalationReason
                                    ? ` · ${activeChatThreadState.escalationReason}`
                                    : ''}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void loadClientDetail(activeChatUserId)}
                              className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-medium cursor-pointer"
                            >
                              View Client Profile
                            </button>
                          </div>

                          <div className="flex-1 p-5 space-y-3 overflow-y-auto max-h-[380px] bg-neutral-50/50 dark:bg-[#050505]">
                            {activeChatMessages.length === 0 ? (
                              <p className="text-xs text-neutral-500 text-center py-8">
                                No messages in this thread yet. Send a greeting below to assist this client.
                              </p>
                            ) : (
                              activeChatMessages.map((msg) => {
                                const isAdminMsg = msg.senderRole === 'admin';
                                const isAiMsg = msg.senderRole === 'ai';
                                const isSystemMsg = msg.senderRole === 'system';
                                if (isSystemMsg) {
                                  return (
                                    <div key={msg.id} className="text-center">
                                      <span className="inline-block px-3 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-[#F5B942] text-[11px] font-medium">
                                        {msg.message}
                                      </span>
                                    </div>
                                  );
                                }
                                return (
                                  <div
                                    key={msg.id}
                                    className={`flex items-end gap-2 ${isAdminMsg ? 'justify-end' : 'justify-start'}`}
                                  >
                                    {!isAdminMsg && (
                                      isAiMsg ? (
                                        <img
                                          src="/src/assets/images/leo_ai_avatar_1796466418270.jpg"
                                          alt="Leo"
                                          referrerPolicy="no-referrer"
                                          className="w-7 h-7 rounded-full object-cover border border-[#00D632] shrink-0"
                                        />
                                      ) : activeChatClient?.avatarUrl && !brokenAvatars[activeChatClient.avatarUrl] ? (
                                        <img
                                          src={activeChatClient.avatarUrl}
                                          alt={activeChatClient.fullName}
                                          referrerPolicy="no-referrer"
                                          onError={() => setBrokenAvatars((prev) => ({ ...prev, [activeChatClient.avatarUrl!]: true }))}
                                          className="w-7 h-7 rounded-full object-cover border border-neutral-300 dark:border-[#333333] shrink-0"
                                        />
                                      ) : (
                                        <div className="w-7 h-7 rounded-full bg-neutral-200 dark:bg-[#1E1E1E] text-[10px] font-bold flex items-center justify-center shrink-0">
                                          {(activeChatClient?.fullName || 'CL').slice(0, 2).toUpperCase()}
                                        </div>
                                      )
                                    )}
                                    <div className={`flex flex-col max-w-[82%] ${isAdminMsg ? 'items-end' : 'items-start'}`}>
                                      <span className="text-[10px] font-mono text-neutral-500 mb-1">
                                        {isAiMsg ? 'Leo' : msg.senderName} · {formatDateTime(msg.createdAt)}
                                      </span>
                                      <div
                                        className={`rounded-2xl px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                                          isAdminMsg
                                            ? 'bg-[#00D632] text-black font-medium'
                                            : isAiMsg
                                              ? 'bg-neutral-200/80 dark:bg-[#1B1B1B] text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-[#2A2A2A]'
                                              : 'bg-white dark:bg-[#121212] text-neutral-950 dark:text-white border border-neutral-200 dark:border-[#222222]'
                                        }`}
                                      >
                                        {msg.message}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>

                          <form
                            onSubmit={handleSendAdminChatReply}
                            className="p-4 border-t border-neutral-200 dark:border-[#222222] flex items-center gap-2.5 bg-white dark:bg-[#0A0A0A]"
                          >
                            <input
                              type="text"
                              required
                              value={chatReplyInput}
                              onChange={(e) => setChatReplyInput(e.target.value)}
                              placeholder="Write your human agent reply to this client..."
                              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                            />
                            <button
                              type="submit"
                              disabled={chatReplyBusy || !chatReplyInput.trim()}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs disabled:opacity-50 cursor-pointer shrink-0"
                            >
                              {chatReplyBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              <span>Send Reply</span>
                            </button>
                          </form>
                        </>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}

              {/* NOTIFICATIONS */}
              {section === 'notifications' && (
                <motion.div key="admin-notifications" {...SLIDE_TRANSITION} className="max-w-2xl">
                  <form
                    onSubmit={handleSendNotification}
                    className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4"
                  >
                    <h2 className="font-display text-lg font-bold">Send Client Notification</h2>
                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                      Broadcast a platform announcement to all clients or send a direct in-app message to an individual client.
                    </p>

                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-neutral-100 dark:bg-[#151515]">
                      <button
                        type="button"
                        onClick={() => setNotifTarget('all')}
                        className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                          notifTarget === 'all' ? 'bg-[#00D632] text-black' : 'text-neutral-600 dark:text-[#A1A1A1]'
                        }`}
                      >
                        All Registered Clients
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifTarget('user')}
                        className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                          notifTarget === 'user' ? 'bg-[#00D632] text-black' : 'text-neutral-600 dark:text-[#A1A1A1]'
                        }`}
                      >
                        Individual Client
                      </button>
                    </div>

                    {notifTarget === 'user' && (
                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                          Select Client
                        </label>
                        <select
                          value={notifUserId}
                          onChange={(e) => setNotifUserId(Number(e.target.value))}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                        >
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.fullName} ({c.email})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Notification Title
                      </label>
                      <input
                        type="text"
                        required
                        value={notifTitle}
                        onChange={(e) => setNotifTitle(e.target.value)}
                        placeholder="Important Account Update"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Message
                      </label>
                      <textarea
                        rows={4}
                        required
                        value={notifMessage}
                        onChange={(e) => setNotifMessage(e.target.value)}
                        placeholder="Write your announcement or direct message..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={notifSending || (notifTarget === 'user' && clients.length === 0)}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {notifSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      <span>{notifSending ? 'Sending...' : 'Deliver Notification'}</span>
                    </button>
                  </form>
                </motion.div>
              )}

              {/* MANAGEMENT HUB */}
              {section === 'management' && (
                <motion.div key="admin-management" {...SLIDE_TRANSITION} className="space-y-5">
                  <div>
                    <h2 className="font-display text-xl font-bold">System Management Console</h2>
                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                      Unified workspace across Client, Balance, Loading, Withdrawal, Transaction, Notification, Account, and Audit operations.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222]">
                    {(
                      [
                        { id: 'balances', label: 'Balance Management' },
                        { id: 'clients', label: 'Client Management' },
                        { id: 'loading', label: 'Loading Management' },
                        { id: 'withdrawals', label: 'Withdrawal Management' },
                        { id: 'transactions', label: 'Transaction Management' },
                        { id: 'notifications', label: 'Notification Management' },
                        { id: 'accounts', label: 'Account Management' },
                        { id: 'audit', label: 'Audit Logs' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMgmtTab(tab.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                          mgmtTab === tab.id
                            ? 'bg-[#00D632] text-black font-semibold'
                            : 'text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {mgmtTab === 'balances' && (
                    <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                      <div className="px-4 sm:px-5 py-4 border-b border-neutral-200 dark:border-[#222222]">
                        <h3 className="font-display text-sm font-semibold">
                          Verified Ledger Balances (Calculated Server-Side)
                        </h3>
                      </div>
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-neutral-200 dark:border-[#222222] text-[11px] text-neutral-500">
                              <th className="py-3 px-5">Client</th>
                              <th className="py-3 px-4 text-right">Available</th>
                              <th className="py-3 px-4 text-right">Pending Loads</th>
                              <th className="py-3 px-4 text-right">Total Loaded</th>
                              <th className="py-3 px-4 text-right">Total Withdrawn</th>
                              <th className="py-3 px-5 text-right">Adjust</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-200 dark:divide-[#222222]">
                            {clients.map((c) => (
                              <tr key={c.id}>
                                <td className="py-3 px-5 font-medium">
                                  {c.fullName} <span className="font-mono text-neutral-500">({c.clientCode})</span>
                                </td>
                                <td className="py-3 px-4 text-right font-mono font-bold text-[#009924] dark:text-[#00D632]">
                                  {formatCurrency(c.balances.availableBalance)}
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-amber-600 dark:text-[#F5B942]">
                                  {formatCurrency(c.balances.pendingBalance)}
                                </td>
                                <td className="py-3 px-4 text-right font-mono">
                                  {formatCurrency(c.balances.totalLoaded)}
                                </td>
                                <td className="py-3 px-4 text-right font-mono">
                                  {formatCurrency(c.balances.totalWithdrawn)}
                                </td>
                                <td className="py-3 px-5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => void loadClientDetail(c.id)}
                                    className="px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-[#151515] hover:text-[#00D632] font-medium cursor-pointer"
                                  >
                                    Manage
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Balance Cards */}
                      <div className="md:hidden divide-y divide-neutral-200 dark:divide-[#222222]">
                        {clients.map((c) => (
                          <div key={c.id} className="p-4 space-y-2.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold truncate">{c.fullName}</p>
                                <p className="font-mono text-[11px] text-neutral-500">{c.clientCode}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void loadClientDetail(c.id)}
                                className="px-2.5 py-1 rounded-lg bg-[#00D632] text-black font-semibold shrink-0 cursor-pointer"
                              >
                                Manage
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <p className="text-[11px] text-neutral-500">Available</p>
                                <p className="font-mono font-bold text-[#009924] dark:text-[#00D632]">
                                  {formatCurrency(c.balances.availableBalance)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[11px] text-neutral-500">Pending Loads</p>
                                <p className="font-mono font-semibold text-amber-600 dark:text-[#F5B942]">
                                  {formatCurrency(c.balances.pendingBalance)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[11px] text-neutral-500">Total Loaded</p>
                                <p className="font-mono">{formatCurrency(c.balances.totalLoaded)}</p>
                              </div>
                              <div>
                                <p className="text-[11px] text-neutral-500">Total Withdrawn</p>
                                <p className="font-mono">{formatCurrency(c.balances.totalWithdrawn)}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {mgmtTab === 'accounts' && (
                    <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] divide-y divide-neutral-200 dark:divide-[#222222]">
                      {clients.map((c) => (
                        <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold">
                              {c.fullName} <span className="text-xs font-mono text-neutral-500">({c.clientCode})</span>
                            </p>
                            <p className="text-xs text-neutral-500">
                              {c.email} · Status: {c.accountStatus}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void loadClientDetail(c.id)}
                              className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] text-xs font-medium cursor-pointer"
                            >
                              View Profile & Notes
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleClientStatus(
                                  c.id,
                                  c.accountStatus === 'active' ? 'suspended' : 'active'
                                )
                              }
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                c.accountStatus === 'active'
                                  ? 'bg-red-500/15 text-red-600 dark:text-[#FF4545]'
                                  : 'bg-[#00D632] text-black'
                              }`}
                            >
                              {c.accountStatus === 'active' ? 'Suspend Account' : 'Activate Account'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {mgmtTab !== 'balances' && mgmtTab !== 'accounts' && (
                    <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h3 className="font-display text-base font-semibold capitalize">
                          {mgmtTab} Operations
                        </h3>
                        <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                          Open the dedicated {mgmtTab} workspace to inspect records, approve requests, and export logs.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => selectSection(mgmtTab as AdminSection)}
                        className="px-4 py-2 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs cursor-pointer"
                      >
                        Open {mgmtTab} Workspace
                      </button>
                    </div>
                  )}
                </motion.div>
              )}

              {/* AUDIT LOGS */}
              {section === 'audit' && (
                <motion.div
                  key="admin-audit"
                  {...SLIDE_TRANSITION}
                  className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold">Administrative Audit Logs</h2>
                    <span className="text-xs font-mono text-neutral-500">{auditLogs.length} entries</span>
                  </div>
                  {auditLogs.length === 0 ? (
                    <div className="p-10 text-center text-sm text-neutral-500">No audit entries recorded yet.</div>
                  ) : (
                    <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                      {auditLogs.map((log) => (
                        <div key={log.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono font-semibold text-[#009924] dark:text-[#00D632]">
                                {log.action}
                              </span>
                              <span className="text-xs text-neutral-500">by {log.adminEmail}</span>
                            </div>
                            <p className="text-xs text-neutral-700 dark:text-[#E5E5E5] mt-0.5">{log.details}</p>
                          </div>
                          <span className="text-[11px] font-mono text-neutral-500 shrink-0">
                            {formatDateTime(log.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}

              {/* SETTINGS & SECURITY */}
              {section === 'settings' && (
                <motion.div key="admin-settings" {...SLIDE_TRANSITION} className="max-w-2xl space-y-6">
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-3">
                    <h2 className="font-display text-lg font-bold">Administrator Profile</h2>
                    <div className="text-xs space-y-2">
                      <div className="flex justify-between">
                        <span className="text-neutral-500 dark:text-[#A1A1A1]">Access Mode</span>
                        <span className="font-mono font-medium">Password-Only Administrator</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-neutral-500 dark:text-[#A1A1A1]">Role</span>
                        <span className="font-mono font-medium">{admin.role}</span>
                      </div>
                    </div>
                  </div>

                  {/* Global Database Sync & Client Snapshot Transfer */}
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Database className="w-4 h-4 text-[#00D632]" />
                        <h3 className="font-display text-base font-bold">Global Database Sync (Supabase &amp; Snapshot)</h3>
                      </div>
                      <button
                        type="button"
                        disabled={globalSyncLoading}
                        onClick={() => void loadGlobalSyncDiagnostics()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${globalSyncLoading ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                      </button>
                    </div>

                    {globalSyncErr && (
                      <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                        {globalSyncErr}
                      </div>
                    )}
                    {globalSyncMsg && (
                      <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                        {globalSyncMsg}
                      </div>
                    )}

                    {globalSyncInfo && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-center">
                          <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                            <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Supabase Link</p>
                            <p
                              className={`text-xs font-bold mt-1 ${
                                globalSyncInfo.health.connected
                                  ? 'text-[#009924] dark:text-[#00D632]'
                                  : 'text-amber-600 dark:text-[#F5B942]'
                              }`}
                            >
                              {globalSyncInfo.health.connected
                                ? 'Connected Globally'
                                : globalSyncInfo.health.configured
                                  ? 'Schema / Key Issue'
                                  : 'Local Only'}
                            </p>
                          </div>
                          <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                            <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Clients Here</p>
                            <p className="text-lg font-bold font-mono tabular-nums mt-0.5">
                              {globalSyncInfo.localCounts.users ?? clients.length}
                            </p>
                          </div>
                          <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] col-span-2 sm:col-span-1">
                            <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Clients in Supabase</p>
                            <p className="text-lg font-bold font-mono tabular-nums mt-0.5 text-[#009924] dark:text-[#00D632]">
                              {globalSyncInfo.health.configured
                                ? (globalSyncInfo.remoteCounts.users ?? 0) >= 0
                                  ? globalSyncInfo.remoteCounts.users ?? 0
                                  : 'Missing Table'
                                : '—'}
                            </p>
                          </div>
                        </div>

                        {!globalSyncInfo.health.connected && (
                          <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-[#F5B942] leading-relaxed">
                            {globalSyncInfo.health.configured
                              ? globalSyncInfo.health.reason
                              : 'This preview environment does not have SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set, so records here stay local until you export & import a Snapshot to your live Vercel link (or add your Supabase server keys).'}
                          </div>
                        )}

                        {globalSyncInfo.warnings.length > 0 && (
                          <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-[#F5B942] space-y-1">
                            {globalSyncInfo.warnings.slice(0, 4).map((w, idx) => (
                              <p key={idx}>{w}</p>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={globalSyncLoading || !globalSyncInfo?.health.configured}
                        onClick={() => void handlePushLocalToGlobal()}
                        className="py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${globalSyncLoading ? 'animate-spin' : ''}`} />
                        <span>Push Records to Supabase</span>
                      </button>

                      <button
                        type="button"
                        disabled={globalSyncLoading || !globalSyncInfo?.schemaSql}
                        onClick={() => void handleCopySchemaSql()}
                        className="py-2.5 px-4 rounded-xl bg-neutral-100 dark:bg-[#151515] hover:border-[#00D632] border border-neutral-200 dark:border-[#222222] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                      >
                        {copiedSchemaSql ? <Check className="w-3.5 h-3.5 text-[#00D632]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedSchemaSql ? 'Copied SQL Script' : 'Copy Supabase Schema SQL'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={globalSyncLoading}
                        onClick={() => void handleExportSnapshot()}
                        className="py-2.5 px-4 rounded-xl bg-neutral-100 dark:bg-[#151515] hover:border-[#00D632] border border-neutral-200 dark:border-[#222222] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export All Clients Snapshot</span>
                      </button>

                      <input
                        ref={snapshotInputRef}
                        type="file"
                        accept="application/json,.json"
                        onChange={(e) => void handleImportSnapshotFile(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={globalSyncLoading}
                        onClick={() => snapshotInputRef.current?.click()}
                        className="py-2.5 px-4 rounded-xl bg-neutral-100 dark:bg-[#151515] hover:border-[#00D632] border border-neutral-200 dark:border-[#222222] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Import &amp; Merge Snapshot</span>
                      </button>
                    </div>
                  </div>

                  {/* Active Sessions & Brute-Force Lockout Protection */}
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-[#00D632]" />
                        <h3 className="font-display text-base font-bold">Session &amp; Access Security</h3>
                      </div>
                      <span className="text-[11px] font-mono text-[#009924] dark:text-[#00D632]">
                        Protected
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                        <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Admin Sessions</p>
                        <p className="text-lg font-bold font-mono tabular-nums mt-0.5">
                          {securitySummary?.activeAdminSessions ?? 1}
                        </p>
                      </div>
                      <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                        <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Client Sessions</p>
                        <p className="text-lg font-bold font-mono tabular-nums mt-0.5">
                          {securitySummary?.activeClientSessions ?? 0}
                        </p>
                      </div>
                      <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                        <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">IP Lockouts</p>
                        <p className="text-lg font-bold font-mono tabular-nums mt-0.5 text-amber-600 dark:text-[#F5B942]">
                          {securitySummary?.lockoutsActive ?? 0}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                      Administrator sign-in enforces 5-attempt IP lockouts, cryptographic session tokens, and audit logging.
                    </p>

                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleRevokeOtherAdminSessions()}
                      className="w-full py-2.5 px-4 rounded-xl bg-neutral-100 dark:bg-[#151515] hover:border-red-500/40 border border-neutral-200 dark:border-[#222222] text-xs font-semibold text-neutral-800 dark:text-white transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Sign Out All Other Admin Sessions
                    </button>
                  </div>

                  {admin.id !== null && (
                    <form
                      onSubmit={handleAdminPasswordUpdate}
                      className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4"
                    >
                      <h3 className="font-display text-base font-bold">Rotate Admin Password</h3>
                      {adminPassErr && (
                        <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                          {adminPassErr}
                        </div>
                      )}
                      {adminPassMsg && (
                        <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                          {adminPassMsg}
                        </div>
                      )}
                      <input
                        type="password"
                        required
                        value={adminCurrPass}
                        onChange={(e) => setAdminCurrPass(e.target.value)}
                        placeholder="Current admin password"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                      />
                      <input
                        type="password"
                        required
                        value={adminNewPass}
                        onChange={(e) => setAdminNewPass(e.target.value)}
                        placeholder="New admin password (min 8 chars, letters & numbers)"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                      />
                      <input
                        type="password"
                        required
                        value={adminConfirmPass}
                        onChange={(e) => setAdminConfirmPass(e.target.value)}
                        placeholder="Confirm new admin password"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                      />
                      <button
                        type="submit"
                        className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm cursor-pointer"
                      >
                        Update Admin Password
                      </button>
                    </form>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* CLIENT PROFILE SLIDING DRAWER */}
      <AnimatePresence>
        {selectedClientId !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="w-full max-w-3xl h-full overflow-y-auto bg-white dark:bg-[#0A0A0A] border-l border-neutral-200 dark:border-[#222222] p-4 sm:p-6 space-y-6 shadow-2xl"
            >
              {clientDetailLoading || !clientDetail ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sm text-neutral-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#00D632]" />
                  <span>Loading client profile...</span>
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-neutral-200 dark:border-[#222222] pb-4">
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                      {clientDetail.client.avatarUrl && !brokenAvatars[clientDetail.client.avatarUrl] ? (
                        <img
                          src={clientDetail.client.avatarUrl}
                          alt={clientDetail.client.fullName}
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenAvatars((prev) => ({ ...prev, [clientDetail.client.avatarUrl!]: true }))}
                          className="w-12 h-12 rounded-xl object-cover shrink-0 border border-neutral-200 dark:border-[#222222]"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] text-sm font-bold flex items-center justify-center shrink-0">
                          {clientDetail.client.fullName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-mono text-neutral-500">{clientDetail.client.clientCode}</p>
                          {clientDetail.client.cashTag && (
                            <span className="text-xs font-mono font-semibold text-[#009924] dark:text-[#00D632]">
                              {clientDetail.client.cashTag}
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-lg sm:text-xl font-bold break-words">
                          {clientDetail.client.fullName}
                        </h3>
                        <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] flex flex-wrap items-center gap-x-1.5 gap-y-1 break-all">
                          <span>{clientDetail.client.email} · {clientDetail.client.phone} ·</span>
                          <CountryFlag country={clientDetail.client.country} size="sm" />
                          <span>{clientDetail.client.country} · Registered {formatDate(clientDetail.client.createdAt)}</span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClientId(null);
                        setClientDetail(null);
                      }}
                      className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white shrink-0 cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Balance summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] min-w-0">
                      <p className="text-[11px] text-neutral-500">Available Balance</p>
                      <p className="text-base sm:text-lg font-bold font-mono text-[#009924] dark:text-[#00D632] break-words">
                        {formatCurrency(clientDetail.balances.availableBalance)}
                      </p>
                    </div>
                    <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] min-w-0">
                      <p className="text-[11px] text-neutral-500">Pending Balance</p>
                      <p className="text-base sm:text-lg font-bold font-mono text-amber-600 dark:text-[#F5B942] break-words">
                        {formatCurrency(clientDetail.balances.pendingBalance)}
                      </p>
                    </div>
                    <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] min-w-0">
                      <p className="text-[11px] text-neutral-500">Total Loaded</p>
                      <p className="text-base sm:text-lg font-bold font-mono break-words">
                        {formatCurrency(clientDetail.balances.totalLoaded)}
                      </p>
                    </div>
                    <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] min-w-0">
                      <p className="text-[11px] text-neutral-500">Account Status</p>
                      <p className="text-sm font-semibold capitalize mt-1">
                        {clientDetail.client.accountStatus}
                      </p>
                    </div>
                  </div>

                  {/* Client 3 Receiving Accounts + Admin Ask Account Choice */}
                  <div className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-800 dark:text-white">
                          Client Receiving Accounts (Dollar · Bitcoin · Transfer)
                        </h4>
                        <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] mt-0.5">
                          Ask the client which account they want to use to receive payment, or inspect their saved selection.
                        </p>
                      </div>
                      {clientDetail.client.payoutChoiceRequested ? (
                        <span className="text-[11px] font-semibold text-amber-600 dark:text-[#F5B942]">
                          Awaiting client selection
                        </span>
                      ) : clientDetail.client.preferredPayoutAccount ? (
                        <span className="text-[11px] font-semibold text-[#009924] dark:text-[#00D632]">
                          Selected:{' '}
                          {clientDetail.client.preferredPayoutAccount === 'dollar'
                            ? 'Dollar Account'
                            : clientDetail.client.preferredPayoutAccount === 'bitcoin'
                              ? 'Bitcoin Account'
                              : 'Cash App'}
                        </span>
                      ) : (
                        <span className="text-[11px] text-neutral-500">No preference chosen yet</span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {(
                        [
                          {
                            key: 'dollar' as const,
                            label: 'Dollar Account',
                            val: clientDetail.client.dollarAccount,
                            balance: clientDetail.balances.dollarBalance,
                            icon: DollarSign,
                          },
                          {
                            key: 'bitcoin' as const,
                            label: 'Bitcoin Account',
                            val: clientDetail.client.bitcoinAccount,
                            balance: clientDetail.balances.bitcoinBalance,
                            icon: Bitcoin,
                          },
                          {
                            key: 'transfer' as const,
                            label: 'Cash App',
                            val: clientDetail.client.transferAccount,
                            balance: clientDetail.balances.transferBalance,
                            icon: Wallet,
                          },
                        ]
                      ).map((acc) => {
                        const Icon = acc.icon;
                        const selected = clientDetail.client.preferredPayoutAccount === acc.key;
                        return (
                          <div
                            key={acc.key}
                            className={`rounded-lg p-3 border min-w-0 ${
                              selected
                                ? 'bg-[#00D632]/12 border-[#00D632]'
                                : 'bg-white dark:bg-[#0A0A0A] border-neutral-200 dark:border-[#222222]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                                <Icon className="w-3.5 h-3.5 text-[#00D632] shrink-0" />
                                <span>{acc.label}</span>
                              </span>
                              {selected && (
                                <span className="text-[10px] font-bold text-[#009924] dark:text-[#00D632]">
                                  Selected
                                </span>
                              )}
                            </div>
                            <p className="text-sm font-bold font-mono tabular-nums text-[#009924] dark:text-[#00D632] mb-1">
                              {formatCurrency(acc.balance)}
                            </p>
                            <p className="text-[11px] font-mono text-neutral-600 dark:text-[#A1A1A1] break-all">
                              {acc.val || 'Not provided'}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={payoutAskPrompt}
                        onChange={(e) => setPayoutAskPrompt(e.target.value)}
                        placeholder="Message asking client which receiving account to use..."
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                      />
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleAskClientPayoutAccount(clientDetail.client.id)}
                        className="px-3.5 py-2 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        Ask Client Receiving Account
                      </button>
                    </div>

                    {/* Quick Admin $Cashtag Editor */}
                    <form
                      onSubmit={handleSaveQuickCashTag}
                      className="pt-3 border-t border-neutral-200 dark:border-[#222222] flex flex-col sm:flex-row sm:items-end gap-2"
                    >
                      <div className="flex-1 min-w-0">
                        <label className="block text-[11px] font-semibold text-neutral-700 dark:text-[#A1A1A1] mb-1">
                          Client $Cashtag (Admin Editable)
                        </label>
                        <input
                          type="text"
                          value={quickCashTag}
                          onChange={(e) => setQuickCashTag(e.target.value)}
                          placeholder="$ClientTag"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="px-3.5 py-2 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        Update $Cashtag
                      </button>
                    </form>

                    {/* Direct Load Funds to Client's Chosen Account inside Profile Drawer */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleAdminLoadToClient(
                          clientDetail.client.id,
                          drawerLoadAccount,
                          drawerLoadAmount,
                          drawerLoadDest,
                          drawerLoadNote,
                          drawerLoadStatus,
                          'drawer',
                          clientDetail.client.fullName
                        );
                      }}
                      className="pt-3 border-t border-neutral-200 dark:border-[#222222] space-y-2.5"
                    >
                      <h5 className="text-xs font-bold text-neutral-800 dark:text-white flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5 text-[#00D632]" />
                        <span>Load Money into {clientDetail.client.fullName}&apos;s Account (Cash loading)</span>
                      </h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        <select
                          value={drawerLoadAccount}
                          onChange={(e) => setDrawerLoadAccount(e.target.value as PayoutAccountType)}
                          className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                        >
                          <option value="dollar">Dollar Account</option>
                          <option value="bitcoin">Bitcoin Wallet</option>
                          <option value="transfer">Cash App</option>
                        </select>
                        <select
                          value={drawerLoadStatus}
                          onChange={(e) =>
                            setDrawerLoadStatus(e.target.value as 'pending' | 'approved' | 'successful')
                          }
                          className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                        >
                          <option value="successful">Credited (Approve or Decline)</option>
                          <option value="approved">Approved</option>
                          <option value="pending">Pending (Requires Fee)</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          required
                          value={drawerLoadAmount}
                          onChange={(e) => setDrawerLoadAmount(e.target.value)}
                          placeholder="Amount USD (e.g. 250.00)"
                          className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={drawerLoadDest}
                          onChange={(e) => setDrawerLoadDest(e.target.value)}
                          placeholder="Wallet / Account override (optional)"
                          className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={drawerLoadNote}
                          onChange={(e) => setDrawerLoadNote(e.target.value)}
                          placeholder="Optional load description / note..."
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                        />
                        <button
                          type="submit"
                          disabled={drawerLoadSubmitting}
                          className="px-4 py-2 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {drawerLoadSubmitting ? 'Loading...' : 'Load Funds Now'}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Quick Admin Profile Actions */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setEditClientMode((m) => !m)}
                      className="px-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-medium cursor-pointer"
                    >
                      {editClientMode ? 'Cancel Edit' : 'Edit Permitted Info'}
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleGenerateRecoveryCode({ clientId: clientDetail.client.id })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-[#00D632]/50 text-xs font-medium cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#00D632]" />
                      <span>Send Recovery Code</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        void handleToggleClientStatus(
                          clientDetail.client.id,
                          clientDetail.client.accountStatus === 'active' ? 'suspended' : 'active'
                        )
                      }
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                        clientDetail.client.accountStatus === 'active'
                          ? 'bg-red-500/15 text-red-600 dark:text-[#FF4545]'
                          : 'bg-[#00D632] text-black'
                      }`}
                    >
                      {clientDetail.client.accountStatus === 'active' ? 'Suspend Account' : 'Activate / Restore Account'}
                    </button>
                  </div>

                  {editClientMode && (
                    <form
                      onSubmit={handleSaveClientProfile}
                      className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] grid grid-cols-1 sm:grid-cols-2 gap-3"
                    >
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Full Name"
                        className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                      />
                      <input
                        type="email"
                        required
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        placeholder="Email"
                        className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                      />
                      <CountrySelect
                        value={editCountry}
                        matchBy="name"
                        onChange={(found) => {
                          setEditCountry(found.name);
                          setEditCountryCode(found.dialCode);
                        }}
                      />
                      <input
                        type="text"
                        required
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="Phone"
                        className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                      />
                      <div className="sm:col-span-2 space-y-2">
                        <label className="text-[11px] font-medium text-neutral-500 dark:text-[#A1A1A1]">Account & Payout Details ($Cashtag, Cash App, Bitcoin, Dollar)</label>
                        <input
                          type="text"
                          value={editCashTag}
                          onChange={(e) => setEditCashTag(e.target.value)}
                          placeholder="$Cashtag (e.g. $DavidCash)"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={editTransferAccount}
                          onChange={(e) => setEditTransferAccount(e.target.value)}
                          placeholder="Cash App / Transfer Account"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={editBitcoinAccount}
                          onChange={(e) => setEditBitcoinAccount(e.target.value)}
                          placeholder="Bitcoin Wallet Address"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={editDollarAccount}
                          onChange={(e) => setEditDollarAccount(e.target.value)}
                          placeholder="Dollar Account / Bank Details"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2 flex justify-end">
                        <button
                          type="submit"
                          disabled={actionBusy}
                          className="px-4 py-2 rounded-lg bg-[#00D632] text-black font-semibold text-xs cursor-pointer"
                        >
                          Save Changes
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Balance Adjustment / Refund & Admin Notes */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <form
                      onSubmit={handleIssueAdjustment}
                      className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-3"
                    >
                      <h4 className="text-xs font-semibold">Issue Verified Adjustment / Refund</h4>
                      <div className="flex gap-2">
                        <select
                          value={adjType}
                          onChange={(e) => setAdjType(e.target.value as 'adjustment' | 'refund')}
                          className="px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                        >
                          <option value="adjustment">Adjustment</option>
                          <option value="refund">Refund</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={adjAmount}
                          onChange={(e) => setAdjAmount(e.target.value)}
                          placeholder="Amount (e.g. 50.00)"
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono"
                        />
                      </div>
                      <input
                        type="text"
                        required
                        value={adjDesc}
                        onChange={(e) => setAdjDesc(e.target.value)}
                        placeholder="Reason for adjustment or refund"
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                      />
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="w-full py-2 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs cursor-pointer"
                      >
                        Record Ledger Entry
                      </button>
                    </form>

                    <div className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-3">
                      <h4 className="text-xs font-semibold">Administrative Notes</h4>
                      <form onSubmit={handleAddNote} className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={newNote}
                          onChange={(e) => setNewNote(e.target.value)}
                          placeholder="Add internal note..."
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs"
                        />
                        <button
                          type="submit"
                          disabled={actionBusy}
                          className="px-3 py-2 rounded-lg bg-[#00D632] text-black font-semibold text-xs shrink-0 cursor-pointer"
                        >
                          Add
                        </button>
                      </form>
                      <div className="max-h-32 overflow-y-auto space-y-2">
                        {clientDetail.notes.length === 0 ? (
                          <p className="text-xs text-neutral-500">No administrative notes yet.</p>
                        ) : (
                          clientDetail.notes.map((n) => (
                            <div key={n.id} className="text-xs border-b border-neutral-200 dark:border-[#222222] pb-1.5">
                              <p className="break-words">{n.note}</p>
                              <p className="text-[10px] font-mono text-neutral-500">
                                {n.adminEmail} · {formatDateTime(n.createdAt)}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  {/* History Tabs inside Profile */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold">
                      Verified Transaction History ({clientDetail.transactions.length}) · Loading Requests (
                      {clientDetail.loadingRequests.length}) · Withdrawals ({clientDetail.withdrawalRequests.length})
                    </h4>
                    <div className="max-h-56 overflow-y-auto rounded-xl border border-neutral-200 dark:border-[#222222] divide-y divide-neutral-200 dark:divide-[#222222]">
                      {clientDetail.transactions.length === 0 ? (
                        <p className="p-4 text-xs text-neutral-500">No transaction records for this client.</p>
                      ) : (
                        clientDetail.transactions.map((tx) => (
                          <div key={tx.id} className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold break-words">
                                {tx.transactionType === 'withdrawal'
                                  ? `Withdrawn by ${tx.clientName || clientDetail.client.fullName}`
                                  : `${formatTransactionType(tx.transactionType)} · ${tx.clientName || clientDetail.client.fullName}`}{' '}
                                <span className="font-mono font-normal text-neutral-500">({tx.reference})</span>
                              </p>
                              <p className="text-[11px] font-medium text-[#009924] dark:text-[#00D632]">
                                {tx.channel || 'Cash loading'}
                              </p>
                              <p className="text-[11px] text-neutral-500">{formatDateTime(tx.createdAt)}</p>
                            </div>
                            <div className="text-right shrink-0 space-y-0.5">
                              <p className="font-mono font-bold tabular-nums">
                                {tx.transactionType === 'withdrawal' || tx.amount < 0 ? '-' : '+'}
                                {formatCurrency(Math.abs(tx.amount))}
                              </p>
                              <StatusBadge status={tx.status} />
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* INSPECT LOADING REQUEST MODAL */}
      <AnimatePresence>
        {inspectLoad && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold">Loading Request Details</h3>
                <button type="button" onClick={() => setInspectLoad(null)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Client</dt>
                  <dd className="font-medium">{inspectLoad.clientName} ({inspectLoad.clientCode})</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Email</dt>
                  <dd>{inspectLoad.clientEmail}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Phone</dt>
                  <dd className="font-mono">{inspectLoad.clientPhone}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Amount</dt>
                  <dd className="font-mono font-bold">{formatCurrency(inspectLoad.amount)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Reference</dt>
                  <dd className="font-mono">{inspectLoad.reference}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Cash Tag</dt>
                  <dd className="font-mono">{inspectLoad.cashTag || '—'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Payment Ref</dt>
                  <dd className="font-mono">{inspectLoad.paymentReference || '—'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Status</dt>
                  <dd><StatusBadge status={inspectLoad.status} /></dd>
                </div>
                {inspectLoad.description && (
                  <div className="pt-2 border-t border-neutral-200 dark:border-[#222222]">
                    <dt className="text-neutral-500 mb-1">Description</dt>
                    <dd>{inspectLoad.description}</dd>
                  </div>
                )}
              </dl>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* INSPECT WITHDRAWAL REQUEST MODAL */}
      <AnimatePresence>
        {inspectWithdrawal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold">Withdrawal Details</h3>
                <button type="button" onClick={() => setInspectWithdrawal(null)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Client</dt>
                  <dd className="font-medium">{inspectWithdrawal.clientName} ({inspectWithdrawal.clientCode})</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Email</dt>
                  <dd>{inspectWithdrawal.clientEmail}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Phone</dt>
                  <dd className="font-mono">{inspectWithdrawal.clientPhone}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Amount</dt>
                  <dd className="font-mono font-bold">{formatCurrency(inspectWithdrawal.amount)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Payout Method</dt>
                  <dd>{inspectWithdrawal.payoutMethod}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500">Payout Info</dt>
                  <dd className="font-mono text-right break-all">{inspectWithdrawal.payoutDetails}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Transaction ID</dt>
                  <dd className="font-mono">{inspectWithdrawal.reference}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Status</dt>
                  <dd><StatusBadge status={inspectWithdrawal.status} /></dd>
                </div>
                {(inspectWithdrawal.status === 'rejected' ||
                  inspectWithdrawal.status === 'declined' ||
                  inspectWithdrawal.status === 'on_hold' ||
                  inspectWithdrawal.holdReason) && (
                  <div className="pt-2 border-t border-neutral-200 dark:border-[#222222] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-neutral-500">Admin Reason</dt>
                      <button
                        type="button"
                        onClick={() => {
                          const target = inspectWithdrawal;
                          setInspectWithdrawal(null);
                          openEditWithdrawalReasonModal(target);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{inspectWithdrawal.holdReason ? 'Edit Reason' : 'Add Reason'}</span>
                      </button>
                    </div>
                    <dd
                      className={
                        inspectWithdrawal.holdReason
                          ? inspectWithdrawal.status === 'rejected' || inspectWithdrawal.status === 'declined'
                            ? 'text-red-600 dark:text-[#FF4545]'
                            : 'text-orange-600 dark:text-[#FF9800]'
                          : 'text-neutral-500 italic'
                      }
                    >
                      {inspectWithdrawal.holdReason || 'No reason recorded yet.'}
                    </dd>
                  </div>
                )}
              </dl>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* CASH LOADING CREDITED APPROVAL / DECLINE CONFIRMATION MODAL */}
      <AnimatePresence>
        {cashCreditConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00D632]/15 border border-[#00D632]/30 flex items-center justify-center">
                    <Wallet className="w-4 h-4 text-[#00D632]" />
                  </div>
                  <h3 className="font-display text-base font-bold">
                    Confirm Cash Loading Credit
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCashCreditConfirm(null)}
                  className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                  aria-label="Close confirmation"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-500">Client</span>
                  <span className="font-semibold">{cashCreditConfirm.clientName}</span>
                </div>
                {cashCreditConfirm.mode === 'direct_load' ? (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500">Account</span>
                      <span className="font-medium">
                        {cashCreditConfirm.targetAccount === 'dollar'
                          ? 'Dollar Account'
                          : cashCreditConfirm.targetAccount === 'bitcoin'
                            ? 'Bitcoin Wallet'
                            : 'Cash App'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500">Amount</span>
                      <span className="font-mono font-bold text-[#009924] dark:text-[#00D632] tabular-nums">
                        ${cashCreditConfirm.parsedAmount.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </div>
                    {cashCreditConfirm.destinationDetails && (
                      <div className="flex justify-between gap-2">
                        <span className="text-neutral-500">Details</span>
                        <span className="font-mono truncate max-w-[220px]">
                          {cashCreditConfirm.destinationDetails}
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500">Reference</span>
                      <span className="font-mono">{cashCreditConfirm.reference}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500">Amount</span>
                      <span className="font-mono font-bold text-[#009924] dark:text-[#00D632] tabular-nums">
                        {formatCurrency(cashCreditConfirm.amountCents)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] leading-relaxed">
                Choose <span className="font-semibold text-[#009924] dark:text-[#00D632]">Approved</span> to write this Cash loading deposit as{' '}
                <span className="font-semibold">Credited</span>, or choose{' '}
                <span className="font-semibold text-red-600 dark:text-[#FF4545]">Declined</span> to reject crediting.
              </p>

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={actionBusy || dashLoadSubmitting || drawerLoadSubmitting}
                  onClick={() => {
                    const current = cashCreditConfirm;
                    setCashCreditConfirm(null);
                    if (current.mode === 'direct_load') {
                      setBannerError('Cash loading declined — deposit was not written as Credited.');
                    } else {
                      setStatusReason('Fund request declined by administrator.');
                      setStatusPrompt({
                        kind: 'loading',
                        id: current.id,
                        reference: current.reference,
                        targetStatus: 'declined',
                        clientName: current.clientName,
                      });
                    }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-[#FF4545] font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  Declined
                </button>
                <button
                  type="button"
                  disabled={actionBusy || dashLoadSubmitting || drawerLoadSubmitting}
                  onClick={() => {
                    const current = cashCreditConfirm;
                    setCashCreditConfirm(null);
                    if (current.mode === 'direct_load') {
                      void executeAdminLoadToClient(
                        current.clientId,
                        current.targetAccount,
                        current.destinationDetails,
                        current.description,
                        current.parsedAmount,
                        'successful',
                        current.source
                      );
                    } else {
                      void executeStatusChange(
                        'loading',
                        current.id,
                        'successful',
                        '',
                        current.approvedAmountUsd
                      );
                    }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  Approved
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ON HOLD / DECLINED / REJECTED REASON MODAL */}
      <AnimatePresence>
        {statusPrompt && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4"
            >
              <h3 className="font-display text-lg font-bold">
                {statusPrompt.mode === 'edit_reason'
                  ? statusPrompt.targetStatus === 'on_hold'
                    ? 'Edit / Add On-Hold Reason'
                    : `Edit / Add ${formatStatusLabel(statusPrompt.targetStatus)} Reason`
                  : statusPrompt.targetStatus === 'on_hold'
                    ? 'Place Request On Hold'
                    : statusPrompt.targetStatus === 'declined'
                      ? 'Decline Request'
                      : 'Reject Request'}
              </h3>
              <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                Select or type the reason for {statusPrompt.clientName} ({statusPrompt.reference}). The client will see this reason in their account details and notifications.
              </p>
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-neutral-500 dark:text-[#A1A1A1]">
                  Quick Reasons
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(statusPrompt.targetStatus === 'on_hold'
                    ? ON_HOLD_REASON_PRESETS
                    : FAILED_REASON_PRESETS
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setStatusReason(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer text-left ${
                        statusReason === preset
                          ? statusPrompt.targetStatus === 'on_hold'
                            ? 'bg-orange-500/15 border-orange-500/40 text-orange-600 dark:text-[#FF9800]'
                            : 'bg-red-500/15 border-red-500/40 text-red-600 dark:text-[#FF4545]'
                          : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222] text-neutral-700 dark:text-[#D4D4D4] hover:border-[#00D632]/50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                required
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder={
                  statusPrompt.targetStatus === 'on_hold'
                    ? 'Enter clear explanation...'
                    : 'e.g. Account verification or details incomplete'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
              />
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setStatusPrompt(null)}
                  className="flex-1 py-2.5 rounded-xl bg-neutral-100 dark:bg-[#151515] text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={actionBusy || !statusReason.trim()}
                  onClick={() => {
                    if (statusPrompt.mode === 'edit_reason') {
                      void executeWithdrawalReasonUpdate(statusPrompt.id, statusReason.trim());
                    } else {
                      void executeStatusChange(
                        statusPrompt.kind,
                        statusPrompt.id,
                        statusPrompt.targetStatus,
                        statusReason.trim()
                      );
                    }
                  }}
                  className={`flex-1 py-2.5 rounded-xl font-semibold text-xs disabled:opacity-50 cursor-pointer ${
                    statusPrompt.targetStatus === 'rejected' || statusPrompt.targetStatus === 'declined'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-[#00D632] hover:bg-[#00B92B] text-black'
                  }`}
                >
                  {statusPrompt.mode === 'edit_reason'
                    ? 'Save Reason'
                    : statusPrompt.targetStatus === 'declined'
                      ? 'Confirm Declined'
                      : statusPrompt.targetStatus === 'rejected'
                        ? 'Confirm Rejected'
                        : 'Confirm On Hold'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* RECOVERY CODE DISPATCH MODAL */}
      <AnimatePresence>
        {dispatchedCode && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00D632]/15 border border-[#00D632]/30 flex items-center justify-center">
                    <KeyRound className="w-4 h-4 text-[#00D632]" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold">Recovery Code Generated</h3>
                    <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                      Send this 6-digit code to {dispatchedCode.clientName}
                    </p>
                  </div>
                </div>
                <button type="button" onClick={() => setDispatchedCode(null)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-center space-y-2">
                <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                  Recipient Email: <span className="font-mono text-neutral-900 dark:text-white">{dispatchedCode.email}</span>
                </p>
                <div className="font-mono text-3xl font-extrabold tracking-[0.3em] text-[#009924] dark:text-[#00D632] py-1">
                  {dispatchedCode.code}
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                  Valid until {formatDateTime(dispatchedCode.expiresAt)}
                </p>
                {dispatchedCode.emailDelivered ? (
                  <p className="text-[11px] font-semibold text-[#009924] dark:text-[#00D632]">
                    Email automatically dispatched to {dispatchedCode.email}.
                  </p>
                ) : (
                  <p className="text-[11px] text-amber-600 dark:text-[#F5B942]">
                    Click &ldquo;Send to Client Email&rdquo; below to open your email app with the code pre-filled.
                  </p>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(dispatchedCode.code);
                    setCopiedCode(true);
                  }}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-[#00D632]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied Code' : 'Copy Code'}</span>
                </button>
                <a
                  href={`mailto:${encodeURIComponent(dispatchedCode.email)}?subject=${encodeURIComponent(
                    'CASH Account Password Recovery Code'
                  )}&body=${encodeURIComponent(
                    `Hello ${dispatchedCode.clientName},\n\nYour 6-digit CASH password recovery verification code is: ${dispatchedCode.code}\n\nEnter this code in the Recovery tab on CASH to set a new password. This code expires in 30 minutes.\n`
                  )}`}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Send to Client Email</span>
                </a>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* GIFT CARD PHOTO LIGHTBOX MODAL */}
      <AnimatePresence>
        {inspectGiftCardUrl && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
            onClick={() => setInspectGiftCardUrl(null)}
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl rounded-2xl bg-[#0A0A0A] border border-[#222222] p-4 space-y-3 shadow-2xl"
            >
              <div className="flex items-center justify-between text-white">
                <h3 className="font-display text-sm font-bold">Snapped Gift Card Photo</h3>
                <button
                  type="button"
                  onClick={() => setInspectGiftCardUrl(null)}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-white cursor-pointer"
                  aria-label="Close gift card photo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="rounded-xl overflow-hidden bg-black flex items-center justify-center">
                <img
                  src={inspectGiftCardUrl}
                  alt="Client gift card full view"
                  className="max-h-[75vh] w-auto object-contain"
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
