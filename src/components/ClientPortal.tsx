import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  Bitcoin,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  DollarSign,
  Download,
  Eye,
  EyeOff,
  FileText,
  History,
  Home,
  LayoutDashboard,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  Search,
  Send,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  User,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { findCountryByNameOrCode } from '../shared/countries';
import { evaluatePasswordStrength } from '../shared/passwordPolicy';
import { PasswordSuggester } from './PasswordSuggester';
import type {
  ChatMessageRecord,
  ClientUser,
  FeePaymentMethod,
  LoadingRequestRecord,
  NotificationRecord,
  PayoutAccountType,
  PayoutMethod,
  PlatformFeeSettings,
  RequestStatus,
  TransactionRecord,
  TransactionType,
  UserBalances,
  WithdrawalFeePaymentRecord,
  WithdrawalRequestRecord,
} from '../shared/types';
import {
  apiRequest,
  ApiError,
  connectRealtimeSocket,
  isUsingServerlessBackend,
  NetworkOfflineError,
  saveOfflineDashboardCache,
} from '../lib/api';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatStatusLabel,
  formatTime,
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
import { DemoActivityPopup } from './DemoActivityPopup';
import { StatusBadge } from './StatusBadge';

type ClientPage =
  | 'dashboard'
  | 'load'
  | 'withdraw'
  | 'transactions'
  | 'notifications'
  | 'settings'
  | 'request_funds'
  | 'live_chat';

const FUND_REQUEST_PRESETS = [2000, 3500, 5000, 7000, 10000, 15000, 20000, 25000, 30000];

const GIFT_CARD_BRANDS = [
  'Apple Gift Card',
  'Razer Gold',
  'Steam Wallet Card',
  'Visa / Mastercard Prepaid',
  'Amazon Gift Card',
  'Sephora / Target',
  'Other Gift Card',
];

const CURRENCY_USD_RATES: Record<string, { code: string; symbol: string; perUsd: number }> = {
  USD: { code: 'USD', symbol: '$', perUsd: 1 },
  GBP: { code: 'GBP', symbol: '£', perUsd: 0.79 },
  NGN: { code: 'NGN', symbol: '₦', perUsd: 1580 },
  CAD: { code: 'CAD', symbol: 'C$', perUsd: 1.38 },
  GHS: { code: 'GHS', symbol: '₵', perUsd: 15.6 },
  ZAR: { code: 'ZAR', symbol: 'R', perUsd: 18.1 },
  AUD: { code: 'AUD', symbol: 'A$', perUsd: 1.53 },
  EUR: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  INR: { code: 'INR', symbol: '₹', perUsd: 84.2 },
  KES: { code: 'KES', symbol: 'KSh', perUsd: 129 },
  AED: { code: 'AED', symbol: 'AED', perUsd: 3.67 },
  BRL: { code: 'BRL', symbol: 'R$', perUsd: 5.75 },
  JPY: { code: 'JPY', symbol: '¥', perUsd: 152 },
  CNY: { code: 'CNY', symbol: '¥', perUsd: 7.22 },
  MXN: { code: 'MXN', symbol: 'MX$', perUsd: 19.9 },
  SGD: { code: 'SGD', symbol: 'S$', perUsd: 1.34 },
  KRW: { code: 'KRW', symbol: '₩', perUsd: 1380 },
  CHF: { code: 'CHF', symbol: 'CHF', perUsd: 0.88 },
};

function formatFeeWholeOrCents(cents: number): string {
  const safe = Math.max(0, Math.round(cents));
  if (safe % 100 === 0) {
    return `$${(safe / 100).toLocaleString('en-US')}`;
  }
  return `$${(safe / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface ClientDashboardData {
  user: ClientUser;
  balances: UserBalances;
  transactions: TransactionRecord[];
  loadingRequests: LoadingRequestRecord[];
  withdrawalRequests: WithdrawalRequestRecord[];
  notifications: NotificationRecord[];
  feeSettings?: PlatformFeeSettings;
  feePayments?: WithdrawalFeePaymentRecord[];
  chatMessages?: ChatMessageRecord[];
  chatState?: { escalated: boolean; escalationReason: string | null };
}

interface ClientPortalProps {
  token: string;
  initialData: ClientDashboardData;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onLogout: () => void;
}

const PAYOUT_METHODS: PayoutMethod[] = [
  'Cash App',
  'Bank Transfer',
  'Wire Transfer',
  'Bitcoin',
];

const RECEIVING_ACCOUNTS_META: Array<{
  key: PayoutAccountType;
  label: string;
  methodName: PayoutMethod;
  placeholder: string;
  hint: string;
  icon: typeof DollarSign;
}> = [
  {
    key: 'dollar',
    label: 'Dollar Account',
    methodName: 'Cash App',
    placeholder: 'e.g. USD Account / $Cashtag / Routing & Account #',
    hint: 'Direct USD payout account or $Cashtag',
    icon: DollarSign,
  },
  {
    key: 'bitcoin',
    label: 'Bitcoin Account',
    methodName: 'Bitcoin',
    placeholder: 'e.g. bc1q... BTC Wallet Address',
    hint: 'Verified Bitcoin (BTC) receiving wallet address',
    icon: Bitcoin,
  },
  {
    key: 'transfer',
    label: 'Cash App',
    methodName: 'Cash App',
    placeholder: 'e.g. $YourCashtag, Cash App phone or email',
    hint: 'Direct Cash App receiving tag or handle',
    icon: Wallet,
  },
];

function formatTargetAccountLabel(acct?: PayoutAccountType | null): string | null {
  if (acct === 'dollar') return 'Dollar Account';
  if (acct === 'bitcoin') return 'Bitcoin Account';
  if (acct === 'transfer') return 'Cash App';
  return null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

async function cropAvatarToDataUrl(file: File): Promise<string> {
  return processImageFileToDataUrl(file, {
    mode: 'square',
    maxDim: 256,
    quality: 0.86,
    maxBase64Bytes: 750_000,
  });
}

async function processGiftCardPhotoToDataUrl(file: File): Promise<string> {
  return processImageFileToDataUrl(file, {
    mode: 'contain',
    maxDim: 1024,
    quality: 0.84,
    maxBase64Bytes: 1_100_000,
  });
}

type FeeOptionKey = 'cash_app' | 'gift_card' | 'slip_address' | 'bitcoin';

export function ClientPortal({
  token,
  initialData,
  theme,
  onToggleTheme,
  onLogout,
}: ClientPortalProps) {
  const [data, setData] = useState<ClientDashboardData>(initialData);
  const [activePage, setActivePage] = useState<ClientPage>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Currency Exchange preview state (loading is admin-only)
  const [exchangeCountryName, setExchangeCountryName] = useState(initialData.user.country);
  const [exchangeUsdPreview, setExchangeUsdPreview] = useState('250');

  // Withdraw state
  const [wdStep, setWdStep] = useState<'form' | 'review' | 'confirmed'>('form');
  const [wdAmount, setWdAmount] = useState('');
  const [wdMethod, setWdMethod] = useState<PayoutMethod>('Cash App');
  const [wdDetails, setWdDetails] = useState('');
  const [wdSubmitting, setWdSubmitting] = useState(false);
  const [wdError, setWdError] = useState<string | null>(null);
  const [wdConfirmation, setWdConfirmation] = useState<WithdrawalRequestRecord | null>(null);

  // Withdrawal Fee Payment & Request Modal state
  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [feeOption, setFeeOption] = useState<FeeOptionKey>('cash_app');
  const [feeModalContext, setFeeModalContext] = useState<{
    reference?: string;
    amount?: number;
    withdrawalRequestId?: number | null;
  } | null>(null);
  const [feeGiftBrand, setFeeGiftBrand] = useState(GIFT_CARD_BRANDS[0]);
  const [feeGiftImageUrl, setFeeGiftImageUrl] = useState('');
  const [feePayDetails, setFeePayDetails] = useState('');
  const [feeSlipNote, setFeeSlipNote] = useState('');
  const [feePaySubmitting, setFeePaySubmitting] = useState(false);
  const [feeReqSending, setFeeReqSending] = useState(false);
  const [feePayMsg, setFeePayMsg] = useState<string | null>(null);
  const [feePayErr, setFeePayErr] = useState<string | null>(null);
  const [copiedFeeWallet, setCopiedFeeWallet] = useState(false);

  // Transaction filters
  const [txSearch, setTxSearch] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | RequestStatus>('all');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | TransactionType>('all');
  const [txDateFrom, setTxDateFrom] = useState('');
  const [txDateTo, setTxDateTo] = useState('');

  // Account Settings state
  const [settingsName, setSettingsName] = useState(initialData.user.fullName);
  const [settingsEmail, setSettingsEmail] = useState(initialData.user.email);
  const [settingsCountryName, setSettingsCountryName] = useState(initialData.user.country);
  const [settingsCountryDial, setSettingsCountryDial] = useState(initialData.user.countryCode);
  const [settingsPhone, setSettingsPhone] = useState(initialData.user.phone);
  const [notifyEmail, setNotifyEmail] = useState(initialData.user.notifyEmail);
  const [notifyInApp, setNotifyInApp] = useState(initialData.user.notifyInApp);
  const [notifySecurity, setNotifySecurity] = useState(initialData.user.notifySecurity);
  const [settingsVerifyPassword, setSettingsVerifyPassword] = useState('');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [settingsErr, setSettingsErr] = useState<string | null>(null);

  // Password Change state
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [showPassFields, setShowPassFields] = useState(false);
  const [passSaving, setPassSaving] = useState(false);
  const [passMsg, setPassMsg] = useState<string | null>(null);
  const [passErr, setPassErr] = useState<string | null>(null);
  const [newPassFocused, setNewPassFocused] = useState(false);

  // Receiving accounts (Dollar, Bitcoin, Transfer)
  const [dollarAccount, setDollarAccount] = useState(initialData.user.dollarAccount || '');
  const [bitcoinAccount, setBitcoinAccount] = useState(initialData.user.bitcoinAccount || '');
  const [transferAccount, setTransferAccount] = useState(initialData.user.transferAccount || '');
  const [preferredPayoutAccount, setPreferredPayoutAccount] = useState<PayoutAccountType | null>(
    initialData.user.preferredPayoutAccount
  );
  const [accountsSaving, setAccountsSaving] = useState(false);
  const [accountsMsg, setAccountsMsg] = useState<string | null>(null);
  const [accountsErr, setAccountsErr] = useState<string | null>(null);

  // Avatar & Gift Card drag-and-drop upload state
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<string | null>(null);
  const [avatarErr, setAvatarErr] = useState<string | null>(null);
  const [avatarDragOver, setAvatarDragOver] = useState(false);
  const [giftDragOver, setGiftDragOver] = useState(false);
  const [brokenAvatarUrl, setBrokenAvatarUrl] = useState<string | null>(null);
  const [demoRefreshKey, setDemoRefreshKey] = useState(0);

  // Offline status
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));

  // Request Fund state
  const [rfAmount, setRfAmount] = useState<number>(5000);
  const [rfTargetAccount, setRfTargetAccount] = useState<PayoutAccountType>('dollar');
  const [rfNote, setRfNote] = useState('');
  const [rfSubmitting, setRfSubmitting] = useState(false);
  const [rfMsg, setRfMsg] = useState<string | null>(null);
  const [rfErr, setRfErr] = useState<string | null>(null);

  // Live Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessageRecord[]>(initialData.chatMessages || []);
  const [chatState, setChatState] = useState<{ escalated: boolean; escalationReason: string | null }>(
    initialData.chatState || { escalated: false, escalationReason: null }
  );
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatErr, setChatErr] = useState<string | null>(null);
  const [chatRecordSaving, setChatRecordSaving] = useState(false);
  const [chatRecordMsg, setChatRecordMsg] = useState<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const applyDashboardUpdate = (next: ClientDashboardData) => {
    setData(next);
    if (next.chatMessages) setChatMessages(next.chatMessages);
    if (next.chatState) setChatState(next.chatState);
    saveOfflineDashboardCache(next);
  };

  const refreshDashboard = async () => {
    try {
      const fresh = await apiRequest<ClientDashboardData>('/api/client/dashboard', { token });
      applyDashboardUpdate(fresh);
      setIsOffline(false);
      setSyncError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onLogout();
      } else if (err instanceof NetworkOfflineError) {
        setIsOffline(true);
      } else {
        setSyncError('Unable to refresh dashboard data.');
      }
    }
  };

  useEffect(() => {
    saveOfflineDashboardCache(data);
  }, [data]);

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      void refreshDashboard();
    };
    const preventWindowDrop = (ev: DragEvent) => {
      ev.preventDefault();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('dragover', preventWindowDrop);
    window.addEventListener('drop', preventWindowDrop);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('dragover', preventWindowDrop);
      window.removeEventListener('drop', preventWindowDrop);
    };
  }, [token]);

  useEffect(() => {
    const disconnect = connectRealtimeSocket(token, (eventName) => {
      if (eventName === 'client:sync') {
        void refreshDashboard();
        setDemoRefreshKey((prev) => prev + 1);
      }
    });
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && (isUsingServerlessBackend() || activePage === 'live_chat')) {
        void refreshDashboard();
        setDemoRefreshKey((prev) => prev + 1);
      }
    }, activePage === 'live_chat' ? 8_000 : 20_000);
    return () => {
      disconnect();
      window.clearInterval(pollTimer);
    };
  }, [token, activePage]);

  useEffect(() => {
    setSettingsName(data.user.fullName);
    setSettingsEmail(data.user.email);
    setSettingsCountryName(data.user.country);
    setSettingsCountryDial(data.user.countryCode);
    setSettingsPhone(data.user.phone);
    setNotifyEmail(data.user.notifyEmail);
    setNotifyInApp(data.user.notifyInApp);
    setNotifySecurity(data.user.notifySecurity);
    setDollarAccount(data.user.dollarAccount || '');
    setBitcoinAccount(data.user.bitcoinAccount || '');
    setTransferAccount(data.user.transferAccount || '');
    setPreferredPayoutAccount(data.user.preferredPayoutAccount);
  }, [data.user]);

  const unreadCount = useMemo(
    () => data.notifications.filter((n) => !n.readStatus).length,
    [data.notifications]
  );

  const filteredTransactions = useMemo(() => {
    return data.transactions.filter((tx) => {
      if (txStatusFilter !== 'all' && tx.status !== txStatusFilter) return false;
      if (txTypeFilter !== 'all' && tx.transactionType !== txTypeFilter) return false;
      if (txDateFrom) {
        const txDay = tx.createdAt.slice(0, 10);
        if (txDay < txDateFrom) return false;
      }
      if (txDateTo) {
        const txDay = tx.createdAt.slice(0, 10);
        if (txDay > txDateTo) return false;
      }
      if (txSearch.trim()) {
        const q = txSearch.trim().toLowerCase();
        const matchRef = tx.reference.toLowerCase().includes(q);
        const matchDesc = (tx.description || '').toLowerCase().includes(q);
        const matchId = String(tx.id).includes(q);
        if (!matchRef && !matchDesc && !matchId) return false;
      }
      return true;
    });
  }, [data.transactions, txStatusFilter, txTypeFilter, txDateFrom, txDateTo, txSearch]);

  const feeSettings: PlatformFeeSettings = data.feeSettings || {
    withdrawalFeeCents: 25000,
    feeBitcoinWallet: '',
    feeGiftCardInstructions:
      'Pay with Apple, Razer Gold, Steam, or Visa gift card and submit the card brand and code/PIN below.',
    adminContactEmail: '',
    adminContactHandle: '',
    adminContactNote:
      'Contact the administrator to confirm Bitcoin wallet or gift card payment details for your withdrawal fee.',
    updatedAt: '',
  };
  const feePayments = data.feePayments || [];
  const feeAmountText = formatFeeWholeOrCents(feeSettings.withdrawalFeeCents);
  const hasWithdrawnMoney = data.withdrawalRequests.length > 0 || wdStep === 'confirmed';

  const openWithdrawalFeeModal = (opts?: {
    option?: FeeOptionKey;
    reference?: string;
    amount?: number;
    withdrawalRequestId?: number | null;
  }) => {
    setFeePayErr(null);
    setFeePayMsg(null);
    setCopiedFeeWallet(false);
    setFeeOption(opts?.option || 'cash_app');
    setFeeModalContext(
      opts
        ? {
            reference: opts.reference,
            amount: opts.amount,
            withdrawalRequestId: opts.withdrawalRequestId ?? null,
          }
        : null
    );
    setFeeModalOpen(true);
  };

  const applyGiftCardImageFile = async (file: File) => {
    setFeePayErr(null);
    try {
      const dataUrl = await processGiftCardPhotoToDataUrl(file);
      setFeeGiftImageUrl(dataUrl);
    } catch (err) {
      setFeePayErr(err instanceof Error ? err.message : 'Unable to attach gift card image.');
    }
  };

  const handleGiftCardFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await applyGiftCardImageFile(file);
  };

  const handleGiftCardDrop = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setGiftDragOver(false);
    setFeePayErr(null);
    const file = extractDroppedImageFile(e.dataTransfer);
    if (file) {
      await applyGiftCardImageFile(file);
      return;
    }
    try {
      const uriDataUrl = await processDroppedUriToDataUrl(e.dataTransfer, {
        mode: 'contain',
        maxDim: 1024,
        quality: 0.84,
      });
      if (uriDataUrl) {
        setFeeGiftImageUrl(uriDataUrl);
      } else {
        setFeePayErr('Drop a valid image file (PNG, JPEG, WebP, or photo).');
      }
    } catch (err) {
      setFeePayErr(err instanceof Error ? err.message : 'Unable to process dropped gift card image.');
    }
  };

  const handleGiftCardPaste = async (e: React.ClipboardEvent<HTMLElement>) => {
    const file = extractClipboardImageFile(e.clipboardData);
    if (file) {
      e.preventDefault();
      await applyGiftCardImageFile(file);
    }
  };

  const handleSubmitFeePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeePayErr(null);
    setFeePayMsg(null);

    if (feeOption !== 'cash_app' && feeOption !== 'gift_card' && feeOption !== 'bitcoin') {
      return;
    }

    const method: FeePaymentMethod = feeOption;
    if (method === 'gift_card') {
      if (!feeGiftImageUrl && feePayDetails.trim().length < 4) {
        setFeePayErr('Please snap a photo of your gift card or enter the card code / PIN.');
        return;
      }
    } else if (feePayDetails.trim().length < 3) {
      setFeePayErr(
        method === 'cash_app'
          ? 'Please enter your Cash App $Cashtag or payment reference.'
          : 'Please enter your Bitcoin transaction reference (TXID).'
      );
      return;
    }

    setFeePaySubmitting(true);
    try {
      const res = await apiRequest<{
        feePayment: WithdrawalFeePaymentRecord;
        dashboard: ClientDashboardData;
      }>('/api/client/withdrawal-fee-payments', {
        method: 'POST',
        token,
        body: {
          paymentMethod: method,
          giftCardBrand: method === 'gift_card' ? feeGiftBrand : '',
          giftCardImageUrl: method === 'gift_card' ? feeGiftImageUrl : '',
          paymentDetails: feePayDetails.trim(),
          withdrawalRequestId: feeModalContext?.withdrawalRequestId ?? null,
        },
      });
      setData(res.dashboard);
      setFeePayDetails('');
      setFeeGiftImageUrl('');
      const label = method === 'cash_app' ? 'Cash App' : method === 'bitcoin' ? 'Bitcoin' : feeGiftBrand;
      setFeePayMsg(
        `Your ${label} withdrawal fee payment${hasWithdrawnMoney ? ` (${feeAmountText})` : ''} has been submitted for verification.`
      );
    } catch (err) {
      setFeePayErr(err instanceof ApiError ? err.message : 'Unable to submit fee payment.');
    } finally {
      setFeePaySubmitting(false);
    }
  };

  const sendFeeDestinationRequest = async (subject: string, message: string, successText: string) => {
    setFeePayErr(null);
    setFeePayMsg(null);
    setFeeReqSending(true);
    try {
      const refNote = feeModalContext?.reference ? ` (Ref ${feeModalContext.reference})` : '';
      const res = await apiRequest<{
        feeSettings: PlatformFeeSettings;
        dashboard: ClientDashboardData;
      }>('/api/client/contact-admin', {
        method: 'POST',
        token,
        body: {
          subject: `${subject}${refNote}`,
          message: `${message}${refNote}`,
        },
      });
      setData(res.dashboard);
      setFeeSlipNote('');
      setFeePayMsg(successText);
    } catch (err) {
      setFeePayErr(err instanceof ApiError ? err.message : 'Unable to send request.');
    } finally {
      setFeeReqSending(false);
    }
  };

  const handleWithdrawReview = (e: React.FormEvent) => {
    e.preventDefault();
    setWdError(null);
    const parsedAmount = Number(wdAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 1) {
      setWdError('Minimum withdrawal amount is $1.00.');
      return;
    }
    const cents = Math.round(parsedAmount * 100);
    if (cents > data.balances.availableBalance) {
      setWdError(
        `Requested amount exceeds your available balance (${formatCurrency(data.balances.availableBalance)}).`
      );
      return;
    }
    if (wdDetails.trim().length < 3) {
      setWdError('Please enter your payout destination details.');
      return;
    }
    setWdStep('review');
  };

  const handleWithdrawSubmit = async () => {
    setWdError(null);
    setWdSubmitting(true);
    try {
      const res = await apiRequest<{
        withdrawalRequest: WithdrawalRequestRecord;
        dashboard: ClientDashboardData;
      }>('/api/client/withdrawals', {
        method: 'POST',
        token,
        body: {
          amount: Number(wdAmount),
          payoutMethod: wdMethod,
          payoutDetails: wdDetails.trim(),
        },
      });
      setData(res.dashboard);
      setWdConfirmation(res.withdrawalRequest);
      setWdStep('confirmed');
      setWdAmount('');
      setWdDetails('');
    } catch (err) {
      setWdError(err instanceof ApiError ? err.message : 'Unable to submit withdrawal request.');
      setWdStep('form');
    } finally {
      setWdSubmitting(false);
    }
  };

  const markNotificationsRead = async (notificationId?: number) => {
    try {
      const updated = await apiRequest<ClientDashboardData>('/api/client/notifications/read', {
        method: 'POST',
        token,
        body: notificationId ? { notificationId } : {},
      });
      setData(updated);
    } catch {
      // ignore
    }
  };

  const sensitiveProfileChanged =
    settingsName.trim() !== data.user.fullName ||
    settingsEmail.trim().toLowerCase() !== data.user.email.toLowerCase() ||
    settingsPhone.trim() !== data.user.phone ||
    settingsCountryName !== data.user.country;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsErr(null);
    setSettingsMsg(null);
    if (sensitiveProfileChanged && !settingsVerifyPassword) {
      setSettingsErr('Please enter your current password to verify profile or contact changes.');
      return;
    }
    setSettingsSaving(true);
    try {
      const updated = await apiRequest<ClientDashboardData>('/api/client/settings', {
        method: 'PATCH',
        token,
        body: {
          fullName: settingsName.trim(),
          email: settingsEmail.trim(),
          phone: settingsPhone.trim(),
          country: settingsCountryName,
          countryCode: settingsCountryDial,
          notifyEmail,
          notifyInApp,
          notifySecurity,
          currentPassword: settingsVerifyPassword || undefined,
        },
      });
      setData(updated);
      setSettingsVerifyPassword('');
      setSettingsMsg('Account settings saved successfully.');
    } catch (err) {
      setSettingsErr(err instanceof ApiError ? err.message : 'Unable to update account settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassErr(null);
    setPassMsg(null);
    const pwEval = evaluatePasswordStrength(newPass, {
      email: data.user.email,
      fullName: data.user.fullName,
      phone: data.user.phone,
    });
    if (!pwEval.isValid) {
      setPassErr(pwEval.errorMessage || 'Your password is weak.');
      return;
    }
    if (newPass !== confirmNewPass) {
      setPassErr('New passwords do not match.');
      return;
    }
    setPassSaving(true);
    try {
      const res = await apiRequest<{ message: string; dashboard: ClientDashboardData }>(
        '/api/client/settings/password',
        {
          method: 'POST',
          token,
          body: {
            currentPassword: currPass,
            newPassword: newPass,
          },
        }
      );
      setData(res.dashboard);
      setCurrPass('');
      setNewPass('');
      setConfirmNewPass('');
      setPassMsg(res.message);
    } catch (err) {
      setPassErr(err instanceof ApiError ? err.message : 'Unable to update password.');
    } finally {
      setPassSaving(false);
    }
  };

  const uploadAvatarDataUrl = async (imageDataUrl: string) => {
    const previousAvatar = data.user.avatarUrl;
    setBrokenAvatarUrl(null);
    // Instant optimistic preview so dragged/selected photos show with zero delay
    setData((prev) => ({
      ...prev,
      user: { ...prev.user, avatarUrl: imageDataUrl },
    }));
    setAvatarMsg('Profile photo updated.');
    setAvatarBusy(true);
    try {
      const updated = await apiRequest<ClientDashboardData>('/api/client/avatar', {
        method: 'POST',
        token,
        body: { imageDataUrl },
      });
      applyDashboardUpdate(updated);
    } catch (err) {
      setData((prev) => ({
        ...prev,
        user: { ...prev.user, avatarUrl: previousAvatar },
      }));
      setAvatarMsg(null);
      setAvatarErr(err instanceof Error ? err.message : 'Unable to upload profile image.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const uploadAvatarFile = async (file: File) => {
    setAvatarErr(null);
    setAvatarMsg(null);
    try {
      const imageDataUrl = await cropAvatarToDataUrl(file);
      await uploadAvatarDataUrl(imageDataUrl);
    } catch (err) {
      setAvatarErr(err instanceof Error ? err.message : 'Unable to upload profile image.');
    }
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadAvatarFile(file);
  };

  const handleAvatarDrop = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setAvatarDragOver(false);
    if (data.user.accountStatus === 'suspended') return;
    setAvatarErr(null);
    setAvatarMsg(null);
    const file = extractDroppedImageFile(e.dataTransfer);
    if (file) {
      await uploadAvatarFile(file);
      return;
    }
    try {
      const uriDataUrl = await processDroppedUriToDataUrl(e.dataTransfer, {
        mode: 'square',
        maxDim: 256,
        quality: 0.86,
      });
      if (uriDataUrl) {
        await uploadAvatarDataUrl(uriDataUrl);
      } else {
        setAvatarErr('Please drop a PNG, JPEG, or WebP image file.');
      }
    } catch (err) {
      setAvatarErr(err instanceof Error ? err.message : 'Unable to read dropped image.');
    }
  };

  const handleAvatarPaste = async (e: React.ClipboardEvent<HTMLElement>) => {
    if (data.user.accountStatus === 'suspended') return;
    const file = extractClipboardImageFile(e.clipboardData);
    if (file) {
      e.preventDefault();
      await uploadAvatarFile(file);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarErr(null);
    setAvatarMsg(null);
    setBrokenAvatarUrl(null);
    setAvatarBusy(true);
    try {
      const updated = await apiRequest<ClientDashboardData>('/api/client/avatar', {
        method: 'DELETE',
        token,
      });
      applyDashboardUpdate(updated);
      setAvatarMsg('Profile photo removed.');
    } catch (err) {
      setAvatarErr(err instanceof ApiError ? err.message : 'Unable to remove profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSavePayoutAccounts = async (
    overridePreferred?: PayoutAccountType,
    e?: React.FormEvent
  ) => {
    if (e) e.preventDefault();
    setAccountsErr(null);
    setAccountsMsg(null);
    const chosen = overridePreferred !== undefined ? overridePreferred : preferredPayoutAccount;
    setAccountsSaving(true);
    try {
      const updated = await apiRequest<ClientDashboardData>('/api/client/payout-accounts', {
        method: 'POST',
        token,
        body: {
          dollarAccount: dollarAccount.trim(),
          bitcoinAccount: bitcoinAccount.trim(),
          transferAccount: transferAccount.trim(),
          preferredPayoutAccount: chosen,
        },
      });
      setData(updated);
      setPreferredPayoutAccount(updated.user.preferredPayoutAccount);
      const chosenLabel =
        chosen === 'dollar'
          ? 'Dollar Account'
          : chosen === 'bitcoin'
            ? 'Bitcoin Account'
            : chosen === 'transfer'
              ? 'Cash App'
              : null;
      setAccountsMsg(
        chosenLabel
          ? `Saved! ${chosenLabel} is selected as your receiving payment account.`
          : 'Receiving account details saved.'
      );
    } catch (err) {
      setAccountsErr(err instanceof ApiError ? err.message : 'Unable to save receiving accounts.');
    } finally {
      setAccountsSaving(false);
    }
  };

  const handleSubmitFundRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setRfErr(null);
    setRfMsg(null);
    setRfSubmitting(true);
    try {
      const res = await apiRequest<{
        loadingRequest: LoadingRequestRecord;
        dashboard: ClientDashboardData;
      }>('/api/client/loading-requests', {
        method: 'POST',
        token,
        body: {
          amount: rfAmount,
          targetAccount: rfTargetAccount,
          description: rfNote.trim(),
        },
      });
      applyDashboardUpdate(res.dashboard);
      setRfNote('');
      setRfMsg(
        `Fund request for $${rfAmount.toLocaleString('en-US')} (${res.loadingRequest.reference}) has been submitted for administrator approval.`
      );
    } catch (err) {
      setRfErr(err instanceof ApiError || err instanceof NetworkOfflineError ? err.message : 'Unable to submit fund request.');
    } finally {
      setRfSubmitting(false);
    }
  };

  const sendChatText = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || chatSending) return;
    setChatErr(null);
    setChatRecordMsg(null);
    setChatSending(true);
    try {
      const res = await apiRequest<{
        messages: ChatMessageRecord[];
        threadState: { escalated: boolean; escalationReason: string | null };
      }>('/api/client/chat', {
        method: 'POST',
        token,
        body: { message: text },
      });
      setChatMessages(res.messages);
      setChatState(res.threadState);
      setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setChatInput(text);
      setChatErr(err instanceof ApiError || err instanceof NetworkOfflineError ? err.message : 'Unable to send chat message.');
    } finally {
      setChatSending(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || chatSending) return;
    setChatInput('');
    await sendChatText(text);
  };

  const handleSaveChatRecordToEmail = async () => {
    if (chatRecordSaving) return;
    setChatErr(null);
    setChatRecordMsg(null);
    setChatRecordSaving(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        email: string;
        emailDelivered: boolean;
        messageCount: number;
      }>('/api/client/chat/email-record', {
        method: 'POST',
        token,
      });
      setChatRecordMsg(
        res.emailDelivered
          ? `Conversation & account record (${res.messageCount} messages) emailed and saved to ${res.email}.`
          : `Conversation & account record (${res.messageCount} messages) linked and saved under ${res.email}.`
      );
      void refreshDashboard();
    } catch (err) {
      setChatErr(err instanceof ApiError || err instanceof NetworkOfflineError ? err.message : 'Unable to save chat record.');
    } finally {
      setChatRecordSaving(false);
    }
  };

  const handleEscalateChat = async () => {
    setChatErr(null);
    setChatSending(true);
    try {
      const res = await apiRequest<{
        messages: ChatMessageRecord[];
        threadState: { escalated: boolean; escalationReason: string | null };
      }>('/api/client/chat/escalate', {
        method: 'POST',
        token,
        body: { reason: 'Client requested to speak with a human agent' },
      });
      setChatMessages(res.messages);
      setChatState(res.threadState);
      setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setChatErr(err instanceof ApiError || err instanceof NetworkOfflineError ? err.message : 'Unable to connect to a human agent.');
    } finally {
      setChatSending(false);
    }
  };

  useEffect(() => {
    if (activePage === 'live_chat') {
      void apiRequest<{
        messages: ChatMessageRecord[];
        threadState: { escalated: boolean; escalationReason: string | null };
      }>('/api/client/chat', { token })
        .then((res) => {
          setChatMessages(res.messages);
          setChatState(res.threadState);
        })
        .catch(() => {});
    }
  }, [activePage, token]);

  const unreadChatCount = useMemo(
    () => chatMessages.filter((m) => m.senderRole === 'admin' && !m.readByClient).length,
    [chatMessages]
  );

  const navItems: Array<{ id: ClientPage; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Home', icon: Home },
    { id: 'transactions', label: 'History', icon: History },
    { id: 'load', label: 'Currency', icon: Coins },
    { id: 'withdraw', label: 'Withdraw', icon: Download },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'settings', label: 'Profile', icon: User },
    { id: 'request_funds', label: 'Request Fund', icon: DollarSign },
    { id: 'live_chat', label: 'Live Chat', icon: MessageSquare },
  ];

  const exchangeCountryObj = useMemo(
    () => findCountryByNameOrCode(exchangeCountryName),
    [exchangeCountryName]
  );
  const exchangeRate = CURRENCY_USD_RATES[exchangeCountryObj.currency || 'USD'] || CURRENCY_USD_RATES.USD;
  const parsedPreviewUsd = Math.max(0, Number(exchangeUsdPreview) || 0);
  const estimatedLocalValue = parsedPreviewUsd * exchangeRate.perUsd;

  const navigate = (page: ClientPage) => {
    setActivePage(page);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 dark:bg-black text-neutral-950 dark:text-white transition-colors duration-200">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 dark:border-[#222222] bg-white/90 dark:bg-black/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((p) => !p)}
              className="lg:hidden p-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-neutral-800 dark:text-white cursor-pointer"
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => navigate('dashboard')}
              className="flex items-center gap-2.5 shrink-0 cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-[#00D632] flex items-center justify-center shadow-[0_0_20px_rgba(0,214,50,0.28)]">
                <DollarSign className="w-5 h-5 text-black stroke-[2.75]" />
              </div>
              <span className="font-display font-extrabold text-lg tracking-tight whitespace-nowrap">
                CASH
              </span>
            </button>
          </div>

          <nav className="hidden lg:flex items-center gap-1">
            {navItems.map((item) => {
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`px-3.5 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#00D632]/15 text-[#009924] dark:text-[#00D632]'
                      : 'text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#151515]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('notifications')}
              className="relative p-2.5 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-neutral-700 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white transition-colors cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-[#00D632] text-black text-[10px] font-bold font-mono flex items-center justify-center">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2.5 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-neutral-700 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white transition-colors cursor-pointer"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => navigate('settings')}
              className="flex items-center gap-2 p-1 pr-2.5 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-[#00D632]/50 transition-colors cursor-pointer"
              title="Account Settings & Profile Photo"
            >
              {data.user.avatarUrl && data.user.avatarUrl !== brokenAvatarUrl ? (
                <img
                  src={data.user.avatarUrl}
                  alt={data.user.fullName}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenAvatarUrl(data.user.avatarUrl || null)}
                  className="w-7 h-7 rounded-lg object-cover"
                />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-[#00D632]/20 text-[#009924] dark:text-[#00D632] text-xs font-bold flex items-center justify-center">
                  {getInitials(data.user.fullName)}
                </div>
              )}
              <span className="hidden sm:inline text-xs font-medium max-w-28 truncate">
                {data.user.fullName.split(' ')[0]}
              </span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-red-500/40 text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] hover:text-red-600 dark:hover:text-[#FF4545] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="lg:hidden border-t border-neutral-200 dark:border-[#222222] bg-white dark:bg-[#0A0A0A] px-4 py-3 space-y-1"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#00D632] text-black'
                        : 'text-neutral-700 dark:text-[#A1A1A1] hover:bg-neutral-100 dark:hover:bg-[#151515]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-black/15">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Main Viewport */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-7 sm:pt-9 pb-24">
        {data.user.accountStatus === 'suspended' && (
          <div className="mb-6 rounded-2xl p-4 bg-red-500/10 border border-red-500/30 text-sm text-red-600 dark:text-[#FF4545]">
            Your account is currently suspended. Financial requests are disabled until an administrator restores your account.
          </div>
        )}

        {isOffline && (
          <div className="mb-6 rounded-2xl p-3.5 bg-amber-500/12 border border-amber-500/40 text-xs text-amber-800 dark:text-[#F5B942] flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-medium">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>Network connection lost — retaining your saved account balance and history offline. Updates will sync when back online.</span>
            </span>
            <button type="button" onClick={refreshDashboard} className="underline font-semibold shrink-0 cursor-pointer">
              Retry
            </button>
          </div>
        )}

        {syncError && !isOffline && (
          <div className="mb-6 rounded-2xl p-3.5 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-[#F5B942] flex items-center justify-between">
            <span>{syncError}</span>
            <button type="button" onClick={refreshDashboard} className="underline font-semibold cursor-pointer">
              Retry
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* 1. DASHBOARD */}
          {activePage === 'dashboard' && (
            <motion.div
              key="client-dashboard"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="space-y-8"
            >
              {/* Welcome Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
                  <button
                    type="button"
                    onClick={() => navigate('settings')}
                    className="relative group shrink-0 cursor-pointer"
                    title="Update profile picture"
                  >
                    {data.user.avatarUrl && data.user.avatarUrl !== brokenAvatarUrl ? (
                      <img
                        src={data.user.avatarUrl}
                        alt={data.user.fullName}
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenAvatarUrl(data.user.avatarUrl || null)}
                        className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl object-cover border border-neutral-200 dark:border-[#222222]"
                      />
                    ) : (
                      <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-[#00D632]/15 border border-[#00D632]/30 flex items-center justify-center font-display font-bold text-base sm:text-lg text-[#009924] dark:text-[#00D632]">
                        {getInitials(data.user.fullName)}
                      </div>
                    )}
                    <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-lg bg-[#00D632] text-black flex items-center justify-center shadow">
                      <Camera className="w-3.5 h-3.5" />
                    </span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-neutral-500 dark:text-[#A1A1A1] mb-1">
                      <span className="truncate">Account {data.user.clientCode}</span>
                      {data.user.cashTag && (
                        <>
                          <span>·</span>
                          <span className="text-[#009924] dark:text-[#00D632] font-semibold">
                            {data.user.cashTag}
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span className="inline-flex items-center gap-1.5 font-sans">
                        <CountryFlag country={data.user.country} size="sm" />
                        <span>{data.user.country}</span>
                      </span>
                    </div>
                    <h1 className="font-display text-xl sm:text-3xl font-bold tracking-tight leading-snug break-words">
                      Welcome back, {data.user.fullName}
                    </h1>
                    <p className="text-xs sm:text-sm text-neutral-600 dark:text-[#A1A1A1] mt-1 leading-relaxed">
                      Manage your Cash loading balance, receiving accounts, withdrawals and transaction history.
                    </p>
                  </div>
                </div>
              </div>

              {/* Admin Payout Account Selection Prompt */}
              {data.user.payoutChoiceRequested && (
                <section className="rounded-2xl bg-[#00D632]/10 dark:bg-[#00D632]/10 border border-[#00D632]/45 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#009924] dark:text-[#00D632]">
                        Admin Request · Choose Receiving Account
                      </p>
                      <p className="text-sm font-medium text-neutral-900 dark:text-white mt-1 break-words leading-relaxed">
                        {data.user.payoutChoicePrompt ||
                          'Which account would you like to use to receive your payment? Choose Dollar Account, Bitcoin Account, or Cash App.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('settings')}
                      className="self-start sm:self-center text-xs font-semibold text-[#009924] dark:text-[#00D632] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Edit account details
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {RECEIVING_ACCOUNTS_META.map((acct) => {
                      const Icon = acct.icon;
                      const savedVal =
                        acct.key === 'dollar'
                          ? dollarAccount
                          : acct.key === 'bitcoin'
                            ? bitcoinAccount
                            : transferAccount;
                      const acctBal =
                        acct.key === 'dollar'
                          ? data.balances.dollarBalance
                          : acct.key === 'bitcoin'
                            ? data.balances.bitcoinBalance
                            : data.balances.transferBalance;
                      const isChosen = data.user.preferredPayoutAccount === acct.key;
                      return (
                        <button
                          key={acct.key}
                          type="button"
                          disabled={accountsSaving}
                          onClick={() => void handleSavePayoutAccounts(acct.key)}
                          className={`text-left rounded-xl p-3.5 border transition-all cursor-pointer disabled:opacity-60 ${
                            isChosen
                              ? 'bg-[#00D632] text-black border-[#00D632]'
                              : 'bg-white dark:bg-[#0A0A0A] border-neutral-200 dark:border-[#222222] hover:border-[#00D632]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                              <Icon className="w-3.5 h-3.5 shrink-0" />
                              <span>{acct.label}</span>
                            </span>
                            {isChosen && <Check className="w-4 h-4 shrink-0" />}
                          </div>
                          <p
                            className={`text-sm font-bold font-mono tabular-nums mb-0.5 ${
                              isChosen ? 'text-black' : 'text-[#009924] dark:text-[#00D632]'
                            }`}
                          >
                            {formatCurrency(acctBal)}
                          </p>
                          <p
                            className={`text-[11px] font-mono truncate ${
                              isChosen ? 'text-black/80' : 'text-neutral-500 dark:text-[#A1A1A1]'
                            }`}
                          >
                            {savedVal.trim() || 'Click to select account'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Premium Green-and-Black Balance Card */}
              <motion.section
                initial={{ opacity: 0, scale: 0.99 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.25 }}
                className="relative overflow-hidden rounded-3xl bg-[#0A0A0A] text-white border border-[#222222] p-5 sm:p-8 shadow-2xl"
              >
                <div
                  className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#00D632]/20 blur-3xl"
                  aria-hidden="true"
                />
                <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-6 border-b border-white/10">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#A1A1A1] mb-2">
                      <Wallet className="w-4 h-4 text-[#00D632] shrink-0" />
                      <span>Available Balance</span>
                    </div>
                    <div className="font-display font-extrabold text-3xl sm:text-4xl lg:text-5xl tracking-tight font-mono tabular-nums text-white break-words">
                      {formatCurrency(data.balances.availableBalance)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('withdraw')}
                      className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Withdraw Funds
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('transactions')}
                      className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#151515] hover:bg-[#1E1E1E] border border-[#2A2A2A] text-white font-medium text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap"
                    >
                      View Transactions
                    </button>
                  </div>
                </div>

                <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 pt-5 sm:pt-6">
                  <button
                    type="button"
                    onClick={() => openWithdrawalFeeModal()}
                    className="min-w-0 text-left group rounded-xl p-2 -m-2 hover:bg-white/5 transition-colors cursor-pointer"
                    title="Click Pending for withdrawal fee instructions"
                  >
                    <p className="text-xs text-[#A1A1A1] mb-1 flex items-center gap-1.5">
                      <span>Pending Balance</span>
                      <span className="text-[10px] font-semibold text-[#F5B942] underline underline-offset-2">
                        Pending · View fee instructions
                      </span>
                    </p>
                    <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-[#F5B942] break-words">
                      {formatCurrency(data.balances.pendingBalance)}
                    </p>
                  </button>
                  <div className="min-w-0">
                    <p className="text-xs text-[#A1A1A1] mb-1">Total Loaded</p>
                    <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-[#00D632] break-words">
                      {formatCurrency(data.balances.totalLoaded)}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-[#A1A1A1] mb-1">Total Withdrawn</p>
                    <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-white break-words">
                      {formatCurrency(data.balances.totalWithdrawn)}
                    </p>
                  </div>
                </div>
              </motion.section>

              {/* Account Payout & Approval Summary */}
              <motion.section
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.1 }}
                className="rounded-2xl bg-white dark:bg-[#121212] border border-neutral-200 dark:border-[#222222] p-5 sm:p-6 shadow-sm"
              >
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-neutral-100 dark:border-[#1E1E1E]">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-bold text-neutral-900 dark:text-white">
                      Payout & Approval Summary
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                      Overview of approved payouts, amounts withdrawn, and remaining balance.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#181818] border border-neutral-200 dark:border-[#222222]">
                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1] mb-1">Amount Withdrawn</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
                      {formatCurrency(data.balances.totalWithdrawn)}
                    </p>
                  </div>
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#181818] border border-neutral-200 dark:border-[#222222]">
                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1] mb-1">Approved & Paid to Account</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-[#009924] dark:text-[#00D632]">
                      {formatCurrency(data.balances.totalLoaded)}
                    </p>
                  </div>
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#181818] border border-neutral-200 dark:border-[#222222]">
                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1] mb-1">Remaining Available Balance</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-[#009924] dark:text-[#00D632]">
                      {formatCurrency(data.balances.availableBalance)}
                    </p>
                  </div>
                </div>
              </motion.section>

              {/* Quick Action Grid */}
              <section>
                <h2 className="font-display text-base font-semibold mb-4 text-neutral-900 dark:text-white">
                  Quick Actions
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    {
                      id: 'load' as const,
                      title: 'Currency & Deposits',
                      desc: 'Convert currency & view admin-loaded funds',
                      icon: ArrowLeftRight,
                    },
                    {
                      id: 'withdraw' as const,
                      title: 'Withdraw',
                      desc: 'Request payout & pay withdrawal fee',
                      icon: Download,
                    },
                    {
                      id: 'transactions' as const,
                      title: 'Transaction History',
                      desc: 'Filter and inspect every record',
                      icon: History,
                    },
                    {
                      id: 'settings' as const,
                      title: 'Profile & Security',
                      desc: 'Photo, country flag, phone & password',
                      icon: User,
                    },
                  ].map((action) => {
                    const Icon = action.icon;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        onClick={() => navigate(action.id)}
                        className="text-left rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] hover:border-[#00D632]/60 p-5 transition-all group cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[#00D632]/15 border border-[#00D632]/25 flex items-center justify-center mb-4 group-hover:bg-[#00D632] transition-colors">
                          <Icon className="w-5 h-5 text-[#009924] dark:text-[#00D632] group-hover:text-black transition-colors" />
                        </div>
                        <h3 className="font-display font-semibold text-sm text-neutral-950 dark:text-white mb-1">
                          {action.title}
                        </h3>
                        <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] leading-relaxed">
                          {action.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Receiving Accounts Overview (Dollar, Bitcoin, Transfer) */}
              <section className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold">Payment Receiving Accounts</h2>
                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                      Dollar Account, Bitcoin Account &amp; Cash App linked to your profile
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('settings')}
                    className="text-xs font-semibold text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                  >
                    Manage accounts
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {RECEIVING_ACCOUNTS_META.map((acct) => {
                    const Icon = acct.icon;
                    const value =
                      acct.key === 'dollar'
                        ? data.user.dollarAccount
                        : acct.key === 'bitcoin'
                          ? data.user.bitcoinAccount
                          : data.user.transferAccount;
                    const acctBalance =
                      acct.key === 'dollar'
                        ? data.balances.dollarBalance
                        : acct.key === 'bitcoin'
                          ? data.balances.bitcoinBalance
                          : data.balances.transferBalance;
                    const isPreferred = data.user.preferredPayoutAccount === acct.key;
                    return (
                      <div
                        key={acct.key}
                        className={`rounded-xl p-4 border min-w-0 space-y-1.5 ${
                          isPreferred
                            ? 'bg-[#00D632]/10 border-[#00D632]/50'
                            : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
                            <Icon className="w-3.5 h-3.5 text-[#00D632] shrink-0" />
                            <span className="truncate">{acct.label}</span>
                          </span>
                          {isPreferred && (
                            <span className="text-[10px] font-semibold text-[#009924] dark:text-[#00D632] shrink-0">
                              Preferred
                            </span>
                          )}
                        </div>
                        <p className="text-lg font-bold font-mono tabular-nums text-[#009924] dark:text-[#00D632]">
                          {formatCurrency(acctBalance)}
                        </p>
                        <p className="text-xs font-mono text-neutral-600 dark:text-[#A1A1A1] break-all">
                          {value || 'Not added yet'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Recent Transactions */}
              <section className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                <div className="px-4 sm:px-6 py-4 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold">Recent Activity</h2>
                  <button
                    type="button"
                    onClick={() => navigate('transactions')}
                    className="text-xs font-medium text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer shrink-0"
                  >
                    View all
                  </button>
                </div>
                {data.transactions.length === 0 ? (
                  <div className="p-8 sm:p-10 text-center">
                    <p className="text-sm text-neutral-600 dark:text-[#A1A1A1] mb-4">
                      No transactions yet. Funds loaded by an administrator will appear here once credited.
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate('settings')}
                      className="px-4 py-2 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs transition-colors cursor-pointer"
                    >
                      Manage Receiving Accounts
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                    {data.transactions.slice(0, 5).map((tx) => {
                      const actorName = tx.clientName || data.user.fullName;
                      const channelName = tx.channel || 'Cash loading';
                      const acctLabel = formatTargetAccountLabel(tx.targetAccount);
                      return (
                        <div
                          key={tx.id}
                          onClick={() => setSelectedTx(tx)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedTx(tx);
                            }
                          }}
                          className="w-full px-4 sm:px-6 py-4 flex items-start sm:items-center justify-between gap-3 sm:gap-4 hover:bg-neutral-50 dark:hover:bg-[#151515] transition-colors text-left cursor-pointer"
                        >
                          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                            <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                              {tx.transactionType === 'withdrawal' ? (
                                <ArrowUpRight className="w-4 h-4 text-neutral-700 dark:text-[#A1A1A1]" />
                              ) : (
                                <ArrowDownLeft className="w-4 h-4 text-[#009924] dark:text-[#00D632]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-neutral-950 dark:text-white break-words">
                                {formatTransactionType(tx.transactionType)} · {actorName}
                              </p>
                              <p className="text-xs text-[#009924] dark:text-[#00D632] truncate">
                                {channelName}
                                {acctLabel ? ` · ${acctLabel}` : ''}
                              </p>
                              <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] truncate font-mono">
                                {tx.reference} · {formatDate(tx.createdAt)}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0 space-y-1">
                            <p className="text-sm font-semibold font-mono tabular-nums text-neutral-950 dark:text-white">
                              {tx.transactionType === 'withdrawal' ? '-' : '+'}
                              {formatCurrency(Math.abs(tx.amount))}
                            </p>
                            {tx.status === 'pending' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openWithdrawalFeeModal({ reference: tx.reference, amount: tx.amount });
                                }}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-amber-500/15 transition-colors cursor-pointer"
                                title="Click Pending for withdrawal fee instructions"
                              >
                                <StatusBadge status="pending" />
                              </button>
                            ) : (
                              <StatusBadge status={tx.status} />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </motion.div>
          )}

          {/* 2. CURRENCY EXCHANGE & ADMIN-LOADED FUNDS (NO CLIENT LOADING REQUESTS) */}
          {activePage === 'load' && (
            <motion.div
              key="client-load"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="space-y-6"
            >
              {/* Currency Exchange Rate Preview Calculator */}
              <section className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div>
                    <h1 className="font-display text-xl font-bold flex items-center gap-2">
                      <ArrowLeftRight className="w-5 h-5 text-[#00D632]" />
                      <span>Currency Exchange &amp; Loaded Funds</span>
                    </h1>
                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-0.5">
                      Convert USD to local currency rates and review funds loaded to your account by an administrator.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-[#009924] dark:text-[#00D632] tabular-nums">
                    1 USD ≈ {exchangeRate.perUsd.toLocaleString()} {exchangeRate.code}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Region Currency (Flag)
                    </label>
                    <CountrySelect
                      value={exchangeCountryName}
                      matchBy="name"
                      onChange={(c) => setExchangeCountryName(c.name)}
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Amount (USD)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-neutral-500">
                        $
                      </span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={exchangeUsdPreview}
                        onChange={(e) => setExchangeUsdPreview(e.target.value)}
                        className="w-full pl-7 pr-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-mono focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Local Equivalent
                    </label>
                    <div className="px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] flex items-center justify-between gap-2 text-sm font-mono font-bold tabular-nums">
                      <span className="flex items-center gap-2 truncate">
                        <CountryFlag country={exchangeCountryObj.code} size="sm" />
                        <span>
                          {exchangeRate.symbol}{' '}
                          {estimatedLocalValue.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      </span>
                      <span className="text-[11px] text-neutral-500">{exchangeRate.code}</span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Admin-Only Loading Policy + Loaded Money History */}
              <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                <div className="px-5 sm:px-6 py-4 border-b border-neutral-200 dark:border-[#222222] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold">Funds Loaded to Your Account</h2>
                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1] mt-0.5">
                      Account loading is managed exclusively by administrators via Cash loading. Click any{' '}
                      <span className="text-amber-600 dark:text-[#F5B942] font-semibold">Pending</span> status to view withdrawal fee payment instructions.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                    {data.loadingRequests.length} total
                  </span>
                </div>
                {data.loadingRequests.length === 0 ? (
                  <div className="p-10 text-center text-sm text-neutral-500 dark:text-[#A1A1A1]">
                    No funds have been loaded to your account yet. Contact your administrator for Cash loading updates.
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                    {data.loadingRequests.map((req) => (
                      <div key={req.id} className="p-5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-base font-bold font-mono tabular-nums">
                              {formatCurrency(req.amount)}
                            </p>
                            <p className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                              {req.reference} · Cash loading · {formatDateTime(req.createdAt)}
                            </p>
                          </div>
                          {req.status === 'pending' ? (
                            <button
                              type="button"
                              onClick={() =>
                                openWithdrawalFeeModal({
                                  reference: req.reference,
                                  amount: req.amount,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/12 border border-amber-500/35 hover:bg-amber-500/20 transition-colors cursor-pointer"
                            >
                              <StatusBadge status="pending" />
                              <span className="text-[11px] font-medium text-amber-700 dark:text-[#F5B942]">
                                · Click for fee info
                              </span>
                            </button>
                          ) : (
                            <StatusBadge status={req.status} />
                          )}
                        </div>
                        {(req.cashTag || req.paymentReference || req.description) && (
                          <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                            {[req.cashTag, req.paymentReference, req.description].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        {req.status === 'pending' && (
                          <p className="text-xs text-amber-700 dark:text-[#F5B942]">
                            Pending release —{' '}
                            <button
                              type="button"
                              onClick={() =>
                                openWithdrawalFeeModal({
                                  reference: req.reference,
                                  amount: req.amount,
                                })
                              }
                              className="underline font-semibold cursor-pointer"
                            >
                              {hasWithdrawnMoney
                                ? `pay ${feeAmountText} withdrawal fee to complete processing`
                                : 'click to view withdrawal fee payment options'}
                            </button>
                            .
                          </p>
                        )}
                        {req.holdReason && (
                          <div className="rounded-xl p-3 bg-orange-500/10 border border-orange-500/25 text-xs text-orange-700 dark:text-[#FF9800]">
                            Admin note: {req.holdReason}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* 3. WITHDRAW */}
          {activePage === 'withdraw' && (
            <motion.div
              key="client-withdraw"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h1 className="font-display text-lg sm:text-xl font-bold">Request Withdrawal</h1>
                  <span className="text-xs font-mono text-[#009924] dark:text-[#00D632]">
                    Available: {formatCurrency(data.balances.availableBalance)}
                  </span>
                </div>

                {wdError && (
                  <div className="mb-4 rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {wdError}
                  </div>
                )}

                {wdStep === 'form' && (
                  <form onSubmit={handleWithdrawReview} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Withdrawal Amount (USD)
                      </label>
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-neutral-500">
                          $
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          required
                          value={wdAmount}
                          onChange={(e) => setWdAmount(e.target.value)}
                          placeholder="0.00"
                          className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-mono text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Receiving Account / Payout Method
                      </label>
                      <select
                        value={wdMethod}
                        onChange={(e) => {
                          const nextMethod = e.target.value as PayoutMethod;
                          setWdMethod(nextMethod);
                          if (nextMethod === 'Cash App' && (data.user.transferAccount || data.user.dollarAccount || data.user.cashTag)) {
                            setWdDetails(data.user.transferAccount || data.user.dollarAccount || data.user.cashTag);
                          } else if (nextMethod === 'Bitcoin' && data.user.bitcoinAccount) {
                            setWdDetails(data.user.bitcoinAccount);
                          } else if (
                            (nextMethod === 'Bank Transfer' || nextMethod === 'Wire Transfer') &&
                            data.user.dollarAccount
                          ) {
                            setWdDetails(data.user.dollarAccount);
                          }
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                      >
                        {PAYOUT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Payout Information
                      </label>
                      <input
                        type="text"
                        required
                        value={wdDetails}
                        onChange={(e) => setWdDetails(e.target.value)}
                        placeholder={
                          wdMethod === 'Bitcoin'
                            ? 'Enter BTC wallet address'
                            : wdMethod === 'Bank Transfer'
                              ? 'Enter bank name & account number'
                              : wdMethod === 'Wire Transfer'
                                ? 'Enter wire routing / SWIFT & account number'
                                : 'Enter destination $cashtag'
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={data.user.accountStatus === 'suspended'}
                      className="w-full py-3 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Review Withdrawal
                    </button>
                  </form>
                )}

                {wdStep === 'review' && (
                  <div className="space-y-4">
                    <div className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-2.5 text-sm">
                      <div className="flex justify-between">
                        <span className="text-neutral-600 dark:text-[#A1A1A1]">Amount</span>
                        <span className="font-mono font-bold">
                          {formatCurrency(Math.round(Number(wdAmount) * 100))}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-neutral-600 dark:text-[#A1A1A1]">Method</span>
                        <span className="font-medium">{wdMethod}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-neutral-600 dark:text-[#A1A1A1]">Destination</span>
                        <span className="font-mono text-right break-all">{wdDetails}</span>
                      </div>
                    </div>

                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                      Funds will be reserved while your withdrawal awaits verification and payout processing.
                    </p>

                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setWdStep('form')}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-medium cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={wdSubmitting}
                        onClick={handleWithdrawSubmit}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {wdSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>Submit Request</span>
                      </button>
                    </div>
                  </div>
                )}

                {wdStep === 'confirmed' && wdConfirmation && (
                  <div className="space-y-4">
                    <div className="rounded-2xl p-5 bg-[#00D632]/15 border border-[#00D632]/40 space-y-2">
                      <div className="flex items-center gap-2 text-[#009924] dark:text-[#00D632] font-semibold">
                        <CheckCircle2 className="w-5 h-5" />
                        <span>Withdrawal Request Submitted</span>
                      </div>
                      <p className="text-xs text-neutral-700 dark:text-neutral-200 leading-relaxed">
                        Transaction ID <span className="font-mono font-bold">{wdConfirmation.reference}</span> for{' '}
                        <span className="font-mono font-bold">{formatCurrency(wdConfirmation.amount)}</span> is now{' '}
                        <strong>Pending</strong>.
                      </p>
                    </div>

                    <div className="rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-[#051409] via-[#0B2813] to-[#11391C] border border-[#00D632]/75 shadow-[0_0_28px_rgba(0,214,50,0.22)] text-white space-y-3">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-[#00D632]/20 border border-[#00D632]/50 flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-5 h-5 text-[#00D632]" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-[11px] font-mono uppercase tracking-wider text-[#00D632] font-bold">
                            Withdrawal Fee Notice
                          </p>
                          <p className="text-xs sm:text-sm font-semibold text-white leading-relaxed">
                            A withdrawal fee 250 dolar is required to facilitate the approval and releases of your pending payment.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openWithdrawalFeeModal({
                            option: 'cash_app',
                            reference: wdConfirmation.reference,
                            amount: wdConfirmation.amount,
                            withdrawalRequestId: wdConfirmation.id,
                          })
                        }
                        className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                      >
                        Select Withdrawal Fee Payment Option
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setWdStep('form');
                        setWdConfirmation(null);
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-medium cursor-pointer"
                    >
                      Submit Another Withdrawal
                    </button>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 space-y-6">
              <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                <div className="px-6 py-4 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold">Withdrawal Requests</h2>
                  <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                    {data.withdrawalRequests.length} total
                  </span>
                </div>
                {data.withdrawalRequests.length === 0 ? (
                  <div className="p-10 text-center text-sm text-neutral-500 dark:text-[#A1A1A1]">
                    No withdrawal requests submitted yet.
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                    {data.withdrawalRequests.map((req) => (
                      <div key={req.id} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-base font-bold font-mono tabular-nums">
                              {formatCurrency(req.amount)}
                            </p>
                            <p className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                              {req.reference} · {req.payoutMethod} · {formatDateTime(req.createdAt)}
                            </p>
                          </div>
                          {req.status === 'pending' ? (
                            <button
                              type="button"
                              onClick={() =>
                                openWithdrawalFeeModal({
                                  option: 'cash_app',
                                  reference: req.reference,
                                  amount: req.amount,
                                  withdrawalRequestId: req.id,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 bg-[#00D632]/15 border border-[#00D632]/45 hover:bg-[#00D632]/25 cursor-pointer"
                            >
                              <StatusBadge status="pending" />
                            </button>
                          ) : (
                            <StatusBadge status={req.status} />
                          )}
                        </div>
                        <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                          Destination: <span className="font-mono">{req.payoutDetails}</span>
                        </p>
                        {req.status === 'pending' && (
                          <div className="rounded-xl p-3.5 bg-gradient-to-r from-[#06180B] via-[#0B2914] to-[#0F351A] border border-[#00D632]/65 text-white flex flex-wrap items-center justify-between gap-3 shadow-[0_0_20px_rgba(0,214,50,0.16)]">
                            <span className="text-xs font-medium leading-relaxed">
                              A withdrawal fee 250 dolar is required to facilitate the approval and releases of your pending payment.
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                openWithdrawalFeeModal({
                                  option: 'cash_app',
                                  reference: req.reference,
                                  amount: req.amount,
                                  withdrawalRequestId: req.id,
                                })
                              }
                              className="px-3 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black text-xs font-bold cursor-pointer shrink-0"
                            >
                              Pay Fee Now
                            </button>
                          </div>
                        )}
                        {req.status === 'on_hold' && (
                          <div className="rounded-xl p-3 bg-orange-500/10 border border-orange-500/25 text-xs text-orange-700 dark:text-[#FF9800]">
                            On Hold: {req.holdReason || 'Placed on hold by administrator.'}
                          </div>
                        )}
                        {(req.status === 'rejected' || req.status === 'declined') && (
                          <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/25 text-xs text-red-600 dark:text-[#FF4545]">
                            {req.status === 'declined' ? 'Declined' : 'Rejected'}: {req.holdReason || 'Request not accepted.'} Reserved funds have been returned to your available balance.
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Submitted Fee Payments Status */}
              {feePayments.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                  <div className="px-6 py-4 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold">Withdrawal Fee Submissions</h2>
                    <span className="text-xs font-mono text-neutral-500">{feePayments.length}</span>
                  </div>
                  <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                    {feePayments.map((fp) => (
                      <div key={fp.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3 min-w-0">
                          {fp.giftCardImageUrl && (
                            <img
                              src={fp.giftCardImageUrl}
                              alt="Snapped gift card"
                              className="w-12 h-9 rounded-lg object-cover border border-neutral-200 dark:border-[#222222] shrink-0"
                            />
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold">
                              {fp.paymentMethod === 'cash_app'
                                ? 'Cash App'
                                : fp.paymentMethod === 'bitcoin'
                                  ? 'Bitcoin'
                                  : fp.giftCardBrand || 'Gift Card'}{' '}
                              · <span className="font-mono">{formatFeeWholeOrCents(fp.amountCents)}</span>
                            </p>
                            <p className="font-mono text-[11px] text-neutral-500 truncate max-w-md">
                              {fp.paymentDetails}
                            </p>
                            {fp.adminNote && (
                              <p className="text-[11px] text-neutral-600 dark:text-[#A1A1A1]">
                                Note: {fp.adminNote}
                              </p>
                            )}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-lg font-semibold capitalize ${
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
                    ))}
                  </div>
                </div>
              )}
              </div>
            </motion.div>
          )}

          {/* 4. TRANSACTION HISTORY */}
          {activePage === 'transactions' && (
            <motion.div
              key="client-transactions"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="space-y-5"
            >
              <div>
                <h1 className="font-display text-2xl font-bold">Transaction History</h1>
                <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                  Search and filter all loading, withdrawal, adjustment, and refund records.
                </p>
              </div>

              {/* Filters */}
              <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="relative lg:col-span-2">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Search reference, ID, or description"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <select
                  value={txStatusFilter}
                  onChange={(e) => setTxStatusFilter(e.target.value as 'all' | RequestStatus)}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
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

                <select
                  value={txTypeFilter}
                  onChange={(e) => setTxTypeFilter(e.target.value as 'all' | TransactionType)}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                >
                  <option value="all">All Types</option>
                  <option value="funds_loaded">Funds Loaded</option>
                  <option value="withdrawal">Withdrawal</option>
                  <option value="adjustment">Adjustment</option>
                  <option value="refund">Refund</option>
                </select>

                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={txDateFrom}
                    onChange={(e) => setTxDateFrom(e.target.value)}
                    aria-label="From date"
                    className="w-full px-2.5 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                  />
                  <input
                    type="date"
                    value={txDateTo}
                    onChange={(e) => setTxDateTo(e.target.value)}
                    aria-label="To date"
                    className="w-full px-2.5 py-2 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                  />
                </div>
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                {filteredTransactions.length === 0 ? (
                  <div className="p-10 text-center text-sm text-neutral-500 dark:text-[#A1A1A1]">
                    No transactions match the current filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-[#222222] text-[11px] font-medium text-neutral-500 dark:text-[#A1A1A1]">
                          <th className="py-3.5 px-5">Client</th>
                          <th className="py-3.5 px-4">Type</th>
                          <th className="py-3.5 px-4">Channel</th>
                          <th className="py-3.5 px-4">Reference</th>
                          <th className="py-3.5 px-4">Date &amp; Time</th>
                          <th className="py-3.5 px-4">Status</th>
                          <th className="py-3.5 px-5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-[#222222] text-xs">
                        {filteredTransactions.map((tx) => {
                          const clientDisplay = tx.clientName || data.user.fullName;
                          const channelDisplay = tx.channel || 'Cash loading';
                          const acctLabel = formatTargetAccountLabel(tx.targetAccount);
                          return (
                            <tr
                              key={tx.id}
                              onClick={() => setSelectedTx(tx)}
                              className="hover:bg-neutral-50 dark:hover:bg-[#151515] transition-colors cursor-pointer"
                            >
                              <td className="py-3.5 px-5">
                                <p className="font-semibold text-neutral-950 dark:text-white whitespace-nowrap">
                                  {clientDisplay}
                                </p>
                                {tx.transactionType === 'withdrawal' && (
                                  <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                                    Withdrew amount
                                  </p>
                                )}
                              </td>
                              <td className="py-3.5 px-4 font-medium whitespace-nowrap">
                                <span>{formatTransactionType(tx.transactionType)}</span>
                                {acctLabel && (
                                  <p className="text-[11px] font-mono text-neutral-500 dark:text-[#A1A1A1]">
                                    {acctLabel}
                                  </p>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-[#009924] dark:text-[#00D632] font-medium whitespace-nowrap">
                                {channelDisplay}
                              </td>
                              <td className="py-3.5 px-4 font-mono whitespace-nowrap">{tx.reference}</td>
                              <td className="py-3.5 px-4 font-mono text-neutral-500 dark:text-[#A1A1A1] whitespace-nowrap">
                                {formatDate(tx.createdAt)} · {formatTime(tx.createdAt)}
                              </td>
                              <td className="py-3.5 px-4">
                                {tx.status === 'pending' ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openWithdrawalFeeModal({ reference: tx.reference, amount: tx.amount });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 bg-amber-500/12 hover:bg-amber-500/20 cursor-pointer"
                                    title="Click Pending for withdrawal fee instructions"
                                  >
                                    <StatusBadge status="pending" />
                                  </button>
                                ) : (
                                  <StatusBadge status={tx.status} />
                                )}
                              </td>
                              <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                {tx.transactionType === 'withdrawal' || tx.amount < 0 ? '-' : '+'}
                                {formatCurrency(Math.abs(tx.amount))}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden space-y-3">
                {filteredTransactions.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-8 text-center text-sm text-neutral-500">
                    No transactions match the current filters.
                  </div>
                ) : (
                  filteredTransactions.map((tx) => {
                    const clientDisplay = tx.clientName || data.user.fullName;
                    const channelDisplay = tx.channel || 'Cash loading';
                    const acctLabel = formatTargetAccountLabel(tx.targetAccount);
                    return (
                      <div
                        key={tx.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedTx(tx)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedTx(tx);
                          }
                        }}
                        className="w-full text-left rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-4 space-y-2 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold break-words">
                              {tx.transactionType === 'withdrawal'
                                ? `Withdrawn by ${clientDisplay}`
                                : `${formatTransactionType(tx.transactionType)} · ${clientDisplay}`}
                            </p>
                            <p className="text-xs font-medium text-[#009924] dark:text-[#00D632] mt-0.5">
                              {channelDisplay}
                              {acctLabel ? ` · ${acctLabel}` : ''}
                            </p>
                          </div>
                          <span className="text-sm font-mono font-bold tabular-nums shrink-0">
                            {tx.transactionType === 'withdrawal' || tx.amount < 0 ? '-' : '+'}
                            {formatCurrency(Math.abs(tx.amount))}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                            {tx.reference} · #{tx.id}
                          </span>
                          {tx.status === 'pending' ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openWithdrawalFeeModal({ reference: tx.reference, amount: tx.amount });
                              }}
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 bg-amber-500/12 hover:bg-amber-500/20 cursor-pointer"
                              title="Tap Pending for withdrawal fee instructions"
                            >
                              <StatusBadge status="pending" />
                            </button>
                          ) : (
                            <StatusBadge status={tx.status} />
                          )}
                        </div>
                        <p className="text-xs text-neutral-500 dark:text-[#A1A1A1]">
                          {formatDateTime(tx.createdAt)}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}

          {/* 5. NOTIFICATIONS */}
          {activePage === 'notifications' && (
            <motion.div
              key="client-notifications"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="max-w-3xl space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-bold">Notifications</h1>
                  <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                    Real-time updates on your account, loading requests, withdrawals, and admin notices.
                  </p>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markNotificationsRead()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-[#00D632]/50 text-xs font-medium cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5 text-[#00D632]" />
                    <span>Mark all as read</span>
                  </button>
                )}
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] divide-y divide-neutral-200 dark:divide-[#222222] overflow-hidden">
                {data.notifications.length === 0 ? (
                  <div className="p-10 text-center text-sm text-neutral-500 dark:text-[#A1A1A1]">
                    You have no notifications yet.
                  </div>
                ) : (
                  data.notifications.map((n) => {
                    const isCashEmail = n.category === 'loading_email';
                    return (
                      <div
                        key={n.id}
                        className={`p-5 flex items-start justify-between gap-4 ${
                          !n.readStatus ? 'bg-[#00D632]/[0.04]' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          {isCashEmail && (
                            <div
                              className="w-10 h-10 rounded-xl bg-[#00D632] flex items-center justify-center shadow-[0_0_16px_rgba(0,214,50,0.28)] shrink-0 mt-0.5"
                              aria-label="Cash App Logo"
                            >
                              <DollarSign className="w-5 h-5 text-black stroke-[2.75]" />
                            </div>
                          )}
                          <div className="space-y-1 min-w-0">
                            {isCashEmail && (
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#009924] dark:text-[#00D632]">
                                Cash App Email Receipt · To: {data.user.email}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-neutral-950 dark:text-white">
                                {n.title}
                              </h3>
                              {!n.readStatus && (
                                <span className="text-[11px] font-semibold text-[#009924] dark:text-[#00D632]">
                                  New
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] leading-relaxed break-words">
                              {n.message}
                            </p>
                            <p className="text-[11px] font-mono text-neutral-500">
                              {formatDateTime(n.createdAt)}
                            </p>
                          </div>
                        </div>
                        {!n.readStatus && (
                          <button
                            type="button"
                            onClick={() => markNotificationsRead(n.id)}
                            className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#151515] text-[11px] font-medium hover:text-[#00D632] shrink-0 cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}

          {/* 6. ACCOUNT SETTINGS */}
          {activePage === 'settings' && (
            <motion.div
              key="client-settings"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="space-y-6"
            >
              {/* Profile Picture Card (Drag & Drop + Click Upload) */}
              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setAvatarDragOver(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setAvatarDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  setAvatarDragOver(false);
                }}
                onDrop={(e) => void handleAvatarDrop(e)}
                onPaste={(e) => void handleAvatarPaste(e)}
                className={`rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5 border-2 transition-all ${
                  avatarDragOver
                    ? 'bg-[#00D632]/10 border-dashed border-[#00D632] shadow-[0_0_24px_rgba(0,214,50,0.2)]'
                    : 'bg-white dark:bg-[#0A0A0A] border-neutral-200 dark:border-[#222222]'
                }`}
              >
                <div className="flex items-center gap-4">
                  {data.user.avatarUrl && data.user.avatarUrl !== brokenAvatarUrl ? (
                    <img
                      src={data.user.avatarUrl}
                      alt={data.user.fullName}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenAvatarUrl(data.user.avatarUrl || null)}
                      className="w-16 h-16 rounded-2xl object-cover border border-neutral-200 dark:border-[#222222] shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-[#00D632]/15 border border-[#00D632]/30 flex items-center justify-center font-display font-bold text-xl text-[#009924] dark:text-[#00D632] shrink-0">
                      {getInitials(data.user.fullName)}
                    </div>
                  )}
                  <div>
                    <h1 className="font-display text-lg font-bold">Profile Photo</h1>
                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-0.5">
                      {avatarDragOver
                        ? 'Release to upload your photo immediately...'
                        : 'Drag & drop, paste, or upload a PNG, JPEG, or WebP picture for your CASH account.'}
                    </p>
                    {avatarErr && (
                      <p className="text-xs text-red-600 dark:text-[#FF4545] mt-1.5">{avatarErr}</p>
                    )}
                    {avatarMsg && (
                      <p className="text-xs text-[#009924] dark:text-[#00D632] mt-1.5">{avatarMsg}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/*"
                    onChange={handleAvatarSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={avatarBusy || data.user.accountStatus === 'suspended'}
                    onClick={() => avatarInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {avatarBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                    <span>{data.user.avatarUrl ? 'Change Photo' : 'Upload or Drop Photo'}</span>
                  </button>
                  {data.user.avatarUrl && data.user.avatarUrl !== brokenAvatarUrl && (
                    <button
                      type="button"
                      disabled={avatarBusy || data.user.accountStatus === 'suspended'}
                      onClick={handleAvatarRemove}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-red-500/40 text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] hover:text-red-600 dark:hover:text-[#FF4545] transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>

              {/* All-Features Hub & Balances Inside Profile */}
              <section className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold">
                      Account Balances &amp; All Features
                    </h2>
                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                      Inspect all funded receiving account balances and launch any CASH service from your profile.
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-[#009924] dark:text-[#00D632] tabular-nums">
                    Total Available: {formatCurrency(data.balances.availableBalance)}
                  </span>
                </div>

                {/* Live Per-Account Balance Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                    <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Available Balance</p>
                    <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#009924] dark:text-[#00D632] mt-0.5">
                      {formatCurrency(data.balances.availableBalance)}
                    </p>
                  </div>
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                    <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Dollar Account</p>
                    <p className="text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5">
                      {formatCurrency(data.balances.dollarBalance)}
                    </p>
                  </div>
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                    <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Bitcoin Wallet</p>
                    <p className="text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5">
                      {formatCurrency(data.balances.bitcoinBalance)}
                    </p>
                  </div>
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222]">
                    <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">Cash App</p>
                    <p className="text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5">
                      {formatCurrency(data.balances.transferBalance)}
                    </p>
                  </div>
                </div>

                {/* Quick Feature Launcher Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      id: 'load' as const,
                      title: 'Currency & Loaded Funds',
                      subtitle: 'Convert currency & inspect deposits',
                      icon: Coins,
                    },
                    {
                      id: 'withdraw' as const,
                      title: 'Withdraw Funds',
                      subtitle: `Avail: ${formatCurrency(data.balances.availableBalance)}`,
                      icon: Download,
                    },
                    {
                      id: 'transactions' as const,
                      title: 'Transaction History',
                      subtitle: `${data.transactions.length} ledger record(s)`,
                      icon: History,
                    },
                    {
                      id: 'notifications' as const,
                      title: 'Notifications',
                      subtitle: unreadCount > 0 ? `${unreadCount} unread alert(s)` : 'All alerts read',
                      icon: Bell,
                    },
                  ].map((feat) => {
                    const Icon = feat.icon;
                    return (
                      <button
                        key={feat.id}
                        type="button"
                        onClick={() => navigate(feat.id)}
                        className="text-left rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-[#00D632] transition-colors flex items-center justify-between gap-2.5 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{feat.title}</p>
                            <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] truncate">
                              {feat.subtitle}
                            </p>
                          </div>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-neutral-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Three Receiving Accounts (Dollar Account, Bitcoin Account, Cash App) */}
              <form
                onSubmit={(e) => void handleSavePayoutAccounts(undefined, e)}
                className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-display text-lg sm:text-xl font-bold">
                        Receiving Accounts (Dollar · Bitcoin · Cash App)
                      </h2>
                      <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                        Save your Dollar Account, Bitcoin Account, and Cash App details and choose which account you will use to receive payment.
                      </p>
                      <p className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1] mt-1">
                        Assigned $Cashtag (Admin Managed):{' '}
                        <span className="font-semibold text-[#009924] dark:text-[#00D632]">
                          {data.user.cashTag || 'Not assigned yet'}
                        </span>
                      </p>
                    </div>
                  {data.user.preferredPayoutAccount && (
                    <span className="self-start sm:self-center text-xs font-semibold text-[#009924] dark:text-[#00D632] whitespace-nowrap">
                      Active:{' '}
                      {data.user.preferredPayoutAccount === 'dollar'
                        ? 'Dollar Account'
                        : data.user.preferredPayoutAccount === 'bitcoin'
                          ? 'Bitcoin Account'
                          : 'Cash App'}
                    </span>
                  )}
                </div>

                {data.user.payoutChoiceRequested && (
                  <div className="rounded-xl p-3.5 bg-[#00D632]/12 border border-[#00D632]/40 text-xs text-neutral-900 dark:text-white leading-relaxed">
                    <strong className="text-[#009924] dark:text-[#00D632]">Admin Request:</strong>{' '}
                    {data.user.payoutChoicePrompt ||
                      'Please select which account (Dollar Account, Bitcoin Account, or Cash App) you want to use to receive your payment.'}
                  </div>
                )}

                {accountsErr && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {accountsErr}
                  </div>
                )}
                {accountsMsg && (
                  <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                    {accountsMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {RECEIVING_ACCOUNTS_META.map((acct) => {
                    const Icon = acct.icon;
                    const value =
                      acct.key === 'dollar'
                        ? dollarAccount
                        : acct.key === 'bitcoin'
                          ? bitcoinAccount
                          : transferAccount;
                    const acctBal =
                      acct.key === 'dollar'
                        ? data.balances.dollarBalance
                        : acct.key === 'bitcoin'
                          ? data.balances.bitcoinBalance
                          : data.balances.transferBalance;
                    const setValue =
                      acct.key === 'dollar'
                        ? setDollarAccount
                        : acct.key === 'bitcoin'
                          ? setBitcoinAccount
                          : setTransferAccount;
                    const selected = preferredPayoutAccount === acct.key;
                    return (
                      <div
                        key={acct.key}
                        className={`rounded-2xl p-4 border space-y-3 transition-colors min-w-0 ${
                          selected
                            ? 'border-[#00D632] bg-[#00D632]/[0.06]'
                            : 'border-neutral-200 dark:border-[#222222] bg-neutral-50 dark:bg-[#151515]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] flex items-center justify-center shrink-0">
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold truncate">{acct.label}</p>
                              <p className="text-[11px] text-neutral-500 dark:text-[#A1A1A1] truncate">
                                {acct.hint}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222]">
                          <span className="text-neutral-500 dark:text-[#A1A1A1]">Funded Balance</span>
                          <span className="font-mono font-bold tabular-nums text-[#009924] dark:text-[#00D632]">
                            {formatCurrency(acctBal)}
                          </span>
                        </div>

                        <input
                          type="text"
                          value={value}
                          onChange={(e) => setValue(e.target.value)}
                          placeholder={acct.placeholder}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#222222] text-xs font-mono text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                        />

                        <button
                          type="button"
                          onClick={() => setPreferredPayoutAccount(acct.key)}
                          className={`w-full py-2 px-3 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                            selected
                              ? 'bg-[#00D632] text-black'
                              : 'bg-white dark:bg-[#0A0A0A] border border-neutral-300 dark:border-[#2A2A2A] text-neutral-700 dark:text-[#A1A1A1] hover:border-[#00D632]'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                          <span>{selected ? 'Selected to Receive Payment' : `Use ${acct.label}`}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={accountsSaving || data.user.accountStatus === 'suspended'}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs sm:text-sm transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {accountsSaving ? 'Saving Receiving Accounts...' : 'Save Receiving Accounts & Choice'}
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* Profile & Preferences */}
              <form
                onSubmit={handleSaveSettings}
                className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4"
              >
                <h2 className="font-display text-xl font-bold">Account Settings</h2>
                <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                  Manage your personal profile, country, contact phone, and notification preferences.
                </p>

                {settingsErr && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {settingsErr}
                  </div>
                )}
                {settingsMsg && (
                  <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                    {settingsMsg}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={settingsName}
                    onChange={(e) => setSettingsName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={settingsEmail}
                    onChange={(e) => setSettingsEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Country
                    </label>
                    <CountrySelect
                      value={settingsCountryName}
                      matchBy="name"
                      onChange={(found) => {
                        setSettingsCountryName(found.name);
                        setSettingsCountryDial(found.dialCode);
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Phone Number
                    </label>
                    <div className="flex items-stretch rounded-xl overflow-hidden border border-neutral-300 dark:border-[#222222] bg-neutral-50 dark:bg-[#151515] focus-within:border-[#00D632]">
                      <span className="px-3 flex items-center gap-1.5 text-xs font-mono font-semibold text-neutral-600 dark:text-[#A1A1A1] bg-neutral-100 dark:bg-[#1C1C1C] border-r border-neutral-300 dark:border-[#222222] shrink-0">
                        <CountryFlag country={settingsCountryName} size="sm" />
                        <span>{settingsCountryDial}</span>
                      </span>
                      <input
                        type="tel"
                        required
                        value={settingsPhone}
                        onChange={(e) => setSettingsPhone(e.target.value)}
                        className="w-full px-3 py-2.5 bg-transparent text-sm font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2 space-y-2.5 border-t border-neutral-200 dark:border-[#222222]">
                  <p className="text-xs font-semibold text-neutral-800 dark:text-white">
                    Notification Preferences
                  </p>
                  <label className="flex items-center justify-between text-xs text-neutral-700 dark:text-[#A1A1A1] cursor-pointer">
                    <span>In-app transaction & status alerts</span>
                    <input
                      type="checkbox"
                      checked={notifyInApp}
                      onChange={(e) => setNotifyInApp(e.target.checked)}
                      className="accent-[#00D632] w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-neutral-700 dark:text-[#A1A1A1] cursor-pointer">
                    <span>Email account & payout updates</span>
                    <input
                      type="checkbox"
                      checked={notifyEmail}
                      onChange={(e) => setNotifyEmail(e.target.checked)}
                      className="accent-[#00D632] w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-neutral-700 dark:text-[#A1A1A1] cursor-pointer">
                    <span>Security & sign-in alerts</span>
                    <input
                      type="checkbox"
                      checked={notifySecurity}
                      onChange={(e) => setNotifySecurity(e.target.checked)}
                      className="accent-[#00D632] w-4 h-4"
                    />
                  </label>
                </div>

                {sensitiveProfileChanged && (
                  <div className="pt-2 border-t border-neutral-200 dark:border-[#222222]">
                    <label className="block text-xs font-medium text-amber-700 dark:text-[#F5B942] mb-1.5">
                      Verify Current Password to Apply Profile Changes
                    </label>
                    <input
                      type="password"
                      required
                      value={settingsVerifyPassword}
                      onChange={(e) => setSettingsVerifyPassword(e.target.value)}
                      placeholder="Enter your current password"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-amber-500/40 text-sm focus:outline-none focus:border-[#00D632]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={settingsSaving}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {settingsSaving ? 'Saving...' : 'Save Account Settings'}
                </button>
              </form>

              {/* Change Password */}
              <form
                onSubmit={handleChangePassword}
                className="rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-4"
              >
                <h2 className="font-display text-xl font-bold">Change Password</h2>
                <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                  Update your password regularly to keep your CASH account secure.
                </p>

                {passErr && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {passErr}
                  </div>
                )}
                {passMsg && (
                  <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                    {passMsg}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassFields ? 'text' : 'password'}
                      required
                      value={currPass}
                      onChange={(e) => setCurrPass(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassFields((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 cursor-pointer"
                      aria-label="Toggle password visibility"
                    >
                      {showPassFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    New Password
                  </label>
                  <input
                    type={showPassFields ? 'text' : 'password'}
                    required
                    value={newPass}
                    onFocus={() => setNewPassFocused(true)}
                    onBlur={() => setNewPassFocused(false)}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="8+ chars, uppercase, lowercase, digit & special character"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                  />
                  <PasswordSuggester
                    visible={newPassFocused || newPass.length > 0}
                    currentValue={newPass}
                    context={{
                      email: data.user.email,
                      fullName: data.user.fullName,
                      phone: data.user.phone,
                    }}
                    onApply={(pw) => {
                      setNewPass(pw);
                      setConfirmNewPass(pw);
                      setShowPassFields(true);
                    }}
                  />
                  {newPass.length > 0 && (() => {
                    const pwEval = evaluatePasswordStrength(newPass, {
                      email: data.user.email,
                      fullName: data.user.fullName,
                      phone: data.user.phone,
                    });
                    return !pwEval.isValid && pwEval.errorMessage ? (
                      <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-[#FF4545] leading-snug">
                        {pwEval.errorMessage}
                      </p>
                    ) : pwEval.isValid ? (
                      <p className="mt-1.5 text-[11px] font-semibold text-[#009924] dark:text-[#00D632]">
                        Strong password verified.
                      </p>
                    ) : null;
                  })()}
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    type={showPassFields ? 'text' : 'password'}
                    required
                    value={confirmNewPass}
                    onChange={(e) => setConfirmNewPass(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={passSaving}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {passSaving ? 'Updating Password...' : 'Update Password'}
                </button>
              </form>
              </div>
            </motion.div>
          )}

          {/* 7. REQUEST FUND */}
          {activePage === 'request_funds' && (
            <motion.div
              key="client-request-funds"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              <form
                onSubmit={handleSubmitFundRequest}
                className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 sm:p-6 space-y-5"
              >
                <div>
                  <h1 className="font-display text-xl font-bold">Request Fund</h1>
                  <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-1">
                    Select the fund amount you would like ready for withdrawal. An administrator can review and approve the amount for your account.
                  </p>
                </div>

                {rfErr && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {rfErr}
                  </div>
                )}
                {rfMsg && (
                  <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                    {rfMsg}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-2">
                    Select Amount Ready for Withdrawal ($)
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {FUND_REQUEST_PRESETS.map((preset) => {
                      const active = rfAmount === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setRfAmount(preset)}
                          className={`py-3 px-2 rounded-xl border font-mono text-sm font-bold tabular-nums transition-all cursor-pointer ${
                            active
                              ? 'bg-[#00D632] text-black border-[#00D632] shadow-[0_0_18px_rgba(0,214,50,0.3)]'
                              : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222] text-neutral-900 dark:text-white hover:border-[#00D632]/60'
                          }`}
                        >
                          ${preset.toLocaleString('en-US')}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Receiving Account
                  </label>
                  <select
                    value={rfTargetAccount}
                    onChange={(e) => setRfTargetAccount(e.target.value as PayoutAccountType)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                  >
                    <option value="dollar">Dollar Account</option>
                    <option value="transfer">Cash App</option>
                    <option value="bitcoin">Bitcoin Account</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Optional Note
                  </label>
                  <input
                    type="text"
                    value={rfNote}
                    onChange={(e) => setRfNote(e.target.value)}
                    placeholder="Optional purpose or payout note"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={rfSubmitting || data.user.accountStatus === 'suspended' || isOffline}
                  className="w-full py-3 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-bold text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {rfSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {rfSubmitting ? 'Submitting Request...' : `Request $${rfAmount.toLocaleString('en-US')}`}
                  </span>
                </button>
              </form>

              <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden">
                <div className="px-6 py-4 border-b border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold">Your Fund Requests</h2>
                  <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                    {data.loadingRequests.length} total
                  </span>
                </div>
                {data.loadingRequests.length === 0 ? (
                  <div className="p-10 text-center text-sm text-neutral-500 dark:text-[#A1A1A1]">
                    No fund requests submitted yet. Choose an amount on the left to submit a request.
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-[#222222]">
                    {data.loadingRequests.map((req) => (
                      <div key={req.id} className="p-5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-base font-bold font-mono tabular-nums">
                              {formatCurrency(req.amount)}
                            </p>
                            <p className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                              {req.reference} · {formatTargetAccountLabel(req.targetAccount) || 'Dollar Account'} · {formatDateTime(req.createdAt)}
                            </p>
                          </div>
                          <StatusBadge status={req.status} />
                        </div>
                        {req.status === 'approved' && (
                          <div className="rounded-xl p-3 bg-[#00D632]/12 border border-[#00D632]/35 text-xs text-[#009924] dark:text-[#00D632] font-medium">
                            Accepted &amp; Approved for {formatCurrency(req.amount)} — queued for final credit.
                          </div>
                        )}
                        {req.status === 'successful' && (
                          <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632] font-medium">
                            {formatFeeWholeOrCents(req.amount)} has been credited to your account balance.
                          </div>
                        )}
                        {(req.status === 'rejected' || req.status === 'declined') && (
                          <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                            {req.status === 'declined' ? 'Declined' : 'Rejected'}: {req.holdReason || 'Request was not accepted by the administrator.'}
                          </div>
                        )}
                        {req.status === 'on_hold' && (
                          <div className="rounded-xl p-3 bg-orange-500/10 border border-orange-500/25 text-xs text-orange-700 dark:text-[#FF9800]">
                            On Hold: {req.holdReason || 'Placed on hold by administrator.'}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* 8. LIVE CHAT (AI + HUMAN SUPPORT AGENT) */}
          {activePage === 'live_chat' && (
            <motion.div
              key="client-live-chat"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="max-w-3xl mx-auto rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] overflow-hidden shadow-xl flex flex-col h-[70vh] min-h-[460px]"
            >
              <div className="px-5 py-4 border-b border-neutral-200 dark:border-[#222222] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {chatState.escalated ? (
                    <div className="w-11 h-11 rounded-full bg-blue-600/15 border border-blue-500/40 flex items-center justify-center text-blue-500 shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                  ) : (
                    <img
                      src="/src/assets/images/leo_ai_avatar_1796466418270.jpg"
                      alt="Leo AI Advisor"
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full object-cover border-2 border-[#00D632] shadow-sm shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <h1 className="font-display text-base font-bold truncate">
                      {chatState.escalated ? 'Human Support Agent' : 'Leo · CASH Support Advisor'}
                    </h1>
                    <p className="text-xs text-neutral-500 dark:text-[#A1A1A1] truncate">
                      {chatState.escalated
                        ? `Connected to human support · Records saved to ${data.user.email}`
                        : `Records connected to ${data.user.email} · Sensitive advisor & human transfer`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={chatRecordSaving || isOffline}
                    onClick={() => void handleSaveChatRecordToEmail()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-[#00D632] text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {chatRecordSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5 text-[#00D632]" />}
                    <span>Save to Email</span>
                  </button>
                  {!chatState.escalated && (
                    <button
                      type="button"
                      disabled={chatSending || isOffline}
                      onClick={handleEscalateChat}
                      className="px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] hover:border-[#00D632] text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Connect to Human Agent
                    </button>
                  )}
                </div>
              </div>

              {chatRecordMsg && (
                <div className="px-5 py-2.5 bg-[#00D632]/12 border-b border-[#00D632]/30 text-xs text-[#009924] dark:text-[#00D632] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{chatRecordMsg}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setChatRecordMsg(null)}
                    className="opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-5 space-y-3.5 bg-neutral-50/60 dark:bg-black/40">
                {chatMessages.length === 0 ? (
                  <div className="flex items-start gap-2.5 max-w-md">
                    <img
                      src="/src/assets/images/leo_ai_avatar_1796466418270.jpg"
                      alt="Leo"
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-[#00D632] shrink-0 mt-0.5"
                    />
                    <div className="rounded-2xl rounded-tl-sm p-4 bg-white dark:bg-[#121212] border border-neutral-200 dark:border-[#222222] text-xs text-neutral-600 dark:text-[#A1A1A1] space-y-1.5">
                      <p className="font-semibold text-neutral-900 dark:text-white flex items-center gap-1.5">
                        <span>Leo</span>
                        <span className="text-[10px] font-mono text-[#009924] dark:text-[#00D632]">
                          · Linked to {data.user.email}
                        </span>
                      </p>
                      <p className="leading-relaxed">
                        Hello {data.user.fullName.split(' ')[0]}! I&apos;m Leo, your CASH advisor. Everything we talk about is saved to your email record ({data.user.email}). Ask me about your balance, Request Fund, or withdrawals — and let me know anytime if you&apos;re satisfied or need a human agent.
                      </p>
                    </div>
                  </div>
                ) : (
                  chatMessages.map((msg) => {
                    const isClient = msg.senderRole === 'client';
                    const isAdmin = msg.senderRole === 'admin';
                    const isSystem = msg.senderRole === 'system';
                    if (isSystem) {
                      return (
                        <div key={msg.id} className="flex justify-center">
                          <div className="max-w-md rounded-xl px-4 py-2 bg-amber-500/12 border border-amber-500/30 text-[11px] text-amber-700 dark:text-[#F5B942] text-center font-medium">
                            {msg.message}
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={msg.id} className={`flex items-end gap-2.5 ${isClient ? 'justify-end' : 'justify-start'}`}>
                        {!isClient && (
                          isAdmin ? (
                            <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 border border-blue-400">
                              <User className="w-4 h-4" />
                            </div>
                          ) : (
                            <img
                              src="/src/assets/images/leo_ai_avatar_1796466418270.jpg"
                              alt={msg.senderName || 'Leo'}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-full object-cover border border-[#00D632] shrink-0"
                            />
                          )
                        )}
                        <div
                          className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-xs space-y-1 ${
                            isClient
                              ? 'bg-[#00D632] text-black font-medium rounded-br-sm'
                              : isAdmin
                                ? 'bg-blue-600 text-white rounded-bl-sm'
                                : 'bg-white dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-neutral-900 dark:text-neutral-100 rounded-bl-sm'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 text-[10px] opacity-80 font-mono">
                            <span className="font-bold">{msg.senderRole === 'ai' ? 'Leo' : msg.senderName}</span>
                            <span>{formatTime(msg.createdAt)}</span>
                          </div>
                          <p className="leading-relaxed whitespace-pre-wrap break-words">{msg.message}</p>
                        </div>
                        {isClient && (
                          data.user.avatarUrl && data.user.avatarUrl !== brokenAvatarUrl ? (
                            <img
                              src={data.user.avatarUrl}
                              alt={data.user.fullName}
                              referrerPolicy="no-referrer"
                              onError={() => setBrokenAvatarUrl(data.user.avatarUrl || null)}
                              className="w-8 h-8 rounded-full object-cover border border-[#00D632] shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-[#00D632]/20 border border-[#00D632]/50 text-[#009924] dark:text-[#00D632] text-[10px] font-bold flex items-center justify-center shrink-0">
                              {getInitials(data.user.fullName)}
                            </div>
                          )
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={chatBottomRef} />
              </div>

              {!chatState.escalated && chatMessages.some((m) => m.senderRole === 'ai') && (
                <div className="px-4 py-2 border-t border-neutral-200/70 dark:border-[#1E1E1E] bg-neutral-50/80 dark:bg-[#0D0D0D] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                    Are you satisfied with Leo&apos;s answer?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={chatSending || isOffline}
                      onClick={() => void sendChatText("Yes, I'm satisfied with your answer, Leo. Thank you!")}
                      className="px-2.5 py-1 rounded-lg bg-[#00D632]/15 border border-[#00D632]/40 text-[11px] font-semibold text-[#009924] dark:text-[#00D632] hover:bg-[#00D632]/25 cursor-pointer disabled:opacity-50"
                    >
                      Yes, I&apos;m satisfied
                    </button>
                    <button
                      type="button"
                      disabled={chatSending || isOffline}
                      onClick={handleEscalateChat}
                      className="px-2.5 py-1 rounded-lg bg-neutral-200/70 dark:bg-[#1A1A1A] border border-neutral-300 dark:border-[#2C2C2C] text-[11px] font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#00D632] cursor-pointer disabled:opacity-50"
                    >
                      Still need help — Connect Human
                    </button>
                  </div>
                </div>
              )}

              {chatErr && (
                <div className="px-5 py-2.5 bg-red-500/10 border-t border-red-500/30 text-xs text-red-600 dark:text-[#FF4545] flex flex-wrap items-center justify-between gap-2">
                  <span>{chatErr}</span>
                  {!chatState.escalated && (
                    <button
                      type="button"
                      onClick={handleEscalateChat}
                      className="underline font-semibold cursor-pointer"
                    >
                      Connect to Human Agent
                    </button>
                  )}
                </div>
              )}

              <form
                onSubmit={handleSendChat}
                className="p-4 border-t border-neutral-200 dark:border-[#222222] bg-white dark:bg-[#0A0A0A] flex items-center gap-2.5"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  disabled={chatSending || data.user.accountStatus === 'suspended' || isOffline}
                  placeholder={
                    chatState.escalated
                      ? 'Send a message to Human Support Agent...'
                      : 'Ask Leo a question (saved to your email)...'
                  }
                  className="flex-1 px-4 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm focus:outline-none focus:border-[#00D632]"
                />
                <button
                  type="submit"
                  disabled={chatSending || !chatInput.trim() || data.user.accountStatus === 'suspended' || isOffline}
                  className="px-4 py-2.5 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-bold text-xs sm:text-sm disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {chatSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>Send</span>
                </button>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Floating Live Chat Shortcut */}
      {activePage !== 'live_chat' && (
        <button
          type="button"
          onClick={() => navigate('live_chat')}
          className="fixed bottom-20 left-4 z-20 inline-flex items-center gap-2 pl-2 pr-4 py-2 rounded-2xl bg-[#0A0A0A] dark:bg-[#00D632] text-white dark:text-black border border-[#00D632]/50 shadow-2xl text-xs font-bold hover:scale-[1.02] transition-transform cursor-pointer"
        >
          <img
            src="/src/assets/images/leo_ai_avatar_1796466418270.jpg"
            alt="Leo"
            referrerPolicy="no-referrer"
            className="w-6 h-6 rounded-full object-cover border border-[#00D632] dark:border-black/40"
          />
          <span>{chatState.escalated ? 'Human Chat' : 'Chat with Leo'}</span>
          {unreadChatCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-mono">
              {unreadChatCount}
            </span>
          )}
        </button>
      )}

      {/* Post-Login Four-Icon Bottom Application Navigation Bar */}
      <nav
        aria-label="Primary app navigation"
        className="fixed bottom-0 inset-x-0 z-30 h-16 border-t border-neutral-200 dark:border-[#222222] bg-white/95 dark:bg-[#0A0A0A]/95 backdrop-blur-md"
      >
        <div className="max-w-lg mx-auto h-full px-3 grid grid-cols-4 gap-1">
          {(
            [
              { id: 'dashboard', label: 'Home', icon: Home },
              { id: 'transactions', label: 'History', icon: History },
              { id: 'load', label: 'Currency', icon: Coins },
              { id: 'settings', label: 'Profile', icon: User },
            ] as const
          ).map((dockItem) => {
            const Icon = dockItem.icon;
            const active = activePage === dockItem.id;
            return (
              <button
                key={dockItem.id}
                type="button"
                onClick={() => navigate(dockItem.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl transition-colors cursor-pointer ${
                  active
                    ? 'text-[#009924] dark:text-[#00D632]'
                    : 'text-neutral-500 dark:text-[#A1A1A1] hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-semibold whitespace-nowrap">{dockItem.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Transaction Detail Modal */}
      <AnimatePresence>
        {selectedTx && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-6 space-y-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1]">
                    Transaction #{selectedTx.id}
                  </p>
                  <h3 className="font-display text-lg font-bold">
                    {formatTransactionType(selectedTx.transactionType)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTx(null)}
                  className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] flex items-center justify-between">
                <span className="text-2xl font-bold font-mono tabular-nums">
                  {selectedTx.transactionType === 'withdrawal' || selectedTx.amount < 0 ? '-' : '+'}
                  {formatCurrency(Math.abs(selectedTx.amount))}
                </span>
                <StatusBadge status={selectedTx.status} />
              </div>

              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500 dark:text-[#A1A1A1]">Client</dt>
                  <dd className="font-semibold text-right break-words">
                    {selectedTx.clientName || data.user.fullName}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500 dark:text-[#A1A1A1]">Channel</dt>
                  <dd className="font-medium text-[#009924] dark:text-[#00D632] text-right">
                    {selectedTx.channel || 'Cash loading'}
                  </dd>
                </div>
                {formatTargetAccountLabel(selectedTx.targetAccount) && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-neutral-500 dark:text-[#A1A1A1]">Account</dt>
                    <dd className="font-semibold text-right">
                      {formatTargetAccountLabel(selectedTx.targetAccount)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500 dark:text-[#A1A1A1]">Reference Number</dt>
                  <dd className="font-mono font-medium text-right">{selectedTx.reference}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500 dark:text-[#A1A1A1]">Date &amp; Time</dt>
                  <dd className="font-mono text-right">{formatDateTime(selectedTx.createdAt)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500 dark:text-[#A1A1A1]">Last Updated</dt>
                  <dd className="font-mono text-right">{formatDateTime(selectedTx.updatedAt)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-neutral-500 dark:text-[#A1A1A1]">Description</dt>
                  <dd className="text-right break-words">{selectedTx.description || '—'}</dd>
                </div>
              </dl>

              {selectedTx.status === 'pending' && (
                <div className="rounded-xl p-4 bg-gradient-to-br from-[#051409] via-[#0B2813] to-[#11391C] border border-[#00D632]/70 text-xs text-white space-y-2.5 shadow-[0_0_22px_rgba(0,214,50,0.18)]">
                  <div className="flex items-start gap-2">
                    <Clock className="w-4 h-4 text-[#00D632] shrink-0 mt-0.5" />
                    <span>
                      {selectedTx.transactionType === 'withdrawal' || hasWithdrawnMoney
                        ? `A withdrawal fee 250 dolar is required to facilitate the approval and releases of your pending payment.`
                        : 'Withdrawal fee payment options apply once a withdrawal request is submitted.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const ref = selectedTx.reference;
                      const amt = selectedTx.amount;
                      setSelectedTx(null);
                      openWithdrawalFeeModal({ reference: ref, amount: amt });
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black font-bold text-xs cursor-pointer"
                  >
                    Open Payment Options
                  </button>
                </div>
              )}

              {selectedTx.holdReason && (
                <div className="rounded-xl p-3 bg-orange-500/10 border border-orange-500/25 text-xs text-orange-700 dark:text-[#FF9800]">
                  <strong>Explanation:</strong> {selectedTx.holdReason}
                </div>
              )}

              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="w-full py-2.5 rounded-xl bg-neutral-100 dark:bg-[#151515] hover:bg-neutral-200 dark:hover:bg-[#1D1D1D] text-xs font-semibold cursor-pointer"
              >
                Close Details
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Withdrawal Fee Direct Payment & Request Options Modal */}
      <AnimatePresence>
        {feeModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] p-5 sm:p-6 space-y-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00D632]/15 border border-[#00D632]/35 text-[#00D632] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold">Withdrawal Fee Payment Options</h3>
                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] mt-0.5">
                      {hasWithdrawnMoney ? (
                        <>
                          Required Fee:{' '}
                          <span className="font-mono font-bold text-[#009924] dark:text-[#00D632]">
                            {feeAmountText}
                          </span>
                          {feeModalContext?.reference ? ` · Ref ${feeModalContext.reference}` : ''}
                        </>
                      ) : (
                        <>Select a payment method or request destination details below</>
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFeeModalOpen(false)}
                  className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                  aria-label="Close fee options"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {hasWithdrawnMoney && (
                <div className="rounded-xl p-4 bg-gradient-to-br from-[#051409] via-[#0B2813] to-[#11391C] border border-[#00D632]/70 text-xs text-white leading-relaxed shadow-[0_0_20px_rgba(0,214,50,0.16)]">
                  A withdrawal fee 250 dolar is required to facilitate the approval and releases of your pending payment. Choose an option below to submit payment or request payment details.
                </div>
              )}

              {/* Direct Payment & Request Options Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setFeeOption('cash_app');
                    setFeePayErr(null);
                    setFeePayMsg(null);
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    feeOption === 'cash_app'
                      ? 'bg-[#00D632]/15 border-[#00D632] text-neutral-950 dark:text-white'
                      : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222] text-neutral-600 dark:text-[#A1A1A1]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Wallet className="w-4 h-4 text-[#00D632] shrink-0" />
                    <span>Cash App</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-0.5">Pay or request tag</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeeOption('gift_card');
                    setFeePayErr(null);
                    setFeePayMsg(null);
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    feeOption === 'gift_card'
                      ? 'bg-[#00D632]/15 border-[#00D632] text-neutral-950 dark:text-white'
                      : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222] text-neutral-600 dark:text-[#A1A1A1]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Camera className="w-4 h-4 text-[#00D632] shrink-0" />
                    <span>Gift Card</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-0.5">Snap photo or code</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeeOption('slip_address');
                    setFeePayErr(null);
                    setFeePayMsg(null);
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    feeOption === 'slip_address'
                      ? 'bg-[#00D632]/15 border-[#00D632] text-neutral-950 dark:text-white'
                      : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222] text-neutral-600 dark:text-[#A1A1A1]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <MapPin className="w-4 h-4 text-[#00D632] shrink-0" />
                    <span>Withdrawal Slip Address</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-0.5">Request slip address</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeeOption('bitcoin');
                    setFeePayErr(null);
                    setFeePayMsg(null);
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    feeOption === 'bitcoin'
                      ? 'bg-[#00D632]/15 border-[#00D632] text-neutral-950 dark:text-white'
                      : 'bg-neutral-50 dark:bg-[#151515] border-neutral-200 dark:border-[#222222] text-neutral-600 dark:text-[#A1A1A1]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Bitcoin className="w-4 h-4 text-[#00D632] shrink-0" />
                    <span>Bitcoin Wallet</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-0.5">Request BTC wallet / pay</p>
                </button>
              </div>

              {/* Cash App Option */}
              {feeOption === 'cash_app' && (
                <div className="space-y-4">
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-2.5 text-xs">
                    <p className="text-neutral-700 dark:text-[#E5E5E5] leading-relaxed">
                      Need the Cash App tag for your withdrawal fee payment? Send an instant request or submit your payment reference below.
                    </p>
                    <button
                      type="button"
                      disabled={feeReqSending}
                      onClick={() =>
                        void sendFeeDestinationRequest(
                          'Request Cash App Payment Tag',
                          `Client ${data.user.fullName} (${data.user.clientCode}) requested Cash App payment details for the withdrawal fee.`,
                          'Your Cash App payment request has been sent.'
                        )
                      }
                      className="w-full py-2.5 px-3 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {feeReqSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Request Cash App Payment Tag</span>
                    </button>
                  </div>

                  <form onSubmit={handleSubmitFeePayment} className="space-y-3 pt-1 border-t border-neutral-200 dark:border-[#222222]">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Or Submit Cash App Reference / Sender $Cashtag
                      </label>
                      <input
                        type="text"
                        required
                        value={feePayDetails}
                        onChange={(e) => setFeePayDetails(e.target.value)}
                        placeholder="Enter $cashtag or Cash App transaction reference"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs font-mono focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={feePaySubmitting || data.user.accountStatus === 'suspended'}
                      className="w-full py-2.5 px-4 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-black font-semibold text-xs disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {feePaySubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Submit Cash App Fee Reference</span>
                    </button>
                  </form>
                </div>
              )}

              {/* Gift Card Option (Snap Photo + Code) */}
              {feeOption === 'gift_card' && (
                <form onSubmit={handleSubmitFeePayment} className="space-y-3.5">
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs text-neutral-700 dark:text-[#A1A1A1] leading-relaxed">
                    {feeSettings.feeGiftCardInstructions ||
                      'Snap a clear photo of your gift card or enter the card brand and code/PIN below.'}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Gift Card Type / Brand
                    </label>
                    <select
                      value={feeGiftBrand}
                      onChange={(e) => setFeeGiftBrand(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                    >
                      {GIFT_CARD_BRANDS.map((brand) => (
                        <option key={brand} value={brand}>
                          {brand}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setGiftDragOver(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setGiftDragOver(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                      setGiftDragOver(false);
                    }}
                    onDrop={(e) => void handleGiftCardDrop(e)}
                    onPaste={(e) => void handleGiftCardPaste(e)}
                    className={`space-y-2.5 rounded-xl p-3 border-2 transition-all ${
                      giftDragOver
                        ? 'border-dashed border-[#00D632] bg-[#00D632]/10'
                        : 'border-dashed border-neutral-300 dark:border-[#2A2A2A] bg-neutral-50/60 dark:bg-[#111111]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1]">
                        Snap or Drag &amp; Drop Gift Card Photo
                      </label>
                      <span className="text-[10px] font-mono text-[#009924] dark:text-[#00D632]">
                        {giftDragOver ? 'Drop image now' : 'Drop or click'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="py-2.5 px-3 rounded-xl bg-[#00D632]/15 hover:bg-[#00D632]/25 border border-[#00D632]/50 text-[#009924] dark:text-[#00D632] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer">
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>Snap Gift Card</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleGiftCardFilePick}
                          className="hidden"
                        />
                      </label>
                      <label className="py-2.5 px-3 rounded-xl bg-neutral-100 dark:bg-[#151515] hover:bg-neutral-200 dark:hover:bg-[#1E1E1E] border border-neutral-300 dark:border-[#222222] text-xs font-medium flex items-center justify-center gap-2 cursor-pointer">
                        <Upload className="w-4 h-4 shrink-0" />
                        <span>Choose Image</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/*"
                          onChange={handleGiftCardFilePick}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {feeGiftImageUrl && (
                      <div className="relative rounded-xl overflow-hidden border border-[#00D632]/50 bg-neutral-100 dark:bg-[#151515] p-2">
                        <img
                          src={feeGiftImageUrl}
                          alt="Snapped gift card preview"
                          referrerPolicy="no-referrer"
                          className="w-full max-h-44 object-contain rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => setFeeGiftImageUrl('')}
                          className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-[#FF4545] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove photo</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Gift Card Code &amp; PIN {feeGiftImageUrl ? '(Optional when photo attached)' : ''}
                    </label>
                    <input
                      type="text"
                      required={!feeGiftImageUrl}
                      value={feePayDetails}
                      onChange={(e) => setFeePayDetails(e.target.value)}
                      placeholder="Enter gift card redemption code / PIN"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs font-mono focus:outline-none focus:border-[#00D632]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={feePaySubmitting || data.user.accountStatus === 'suspended'}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs sm:text-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {feePaySubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {feePaySubmitting
                        ? 'Submitting Gift Card...'
                        : hasWithdrawnMoney
                          ? `Submit Gift Card (${feeAmountText})`
                          : 'Submit Gift Card'}
                    </span>
                  </button>
                </form>
              )}

              {/* Request Address for Withdrawal Slip Option */}
              {feeOption === 'slip_address' && (
                <div className="space-y-3.5">
                  <div className="rounded-xl p-4 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-neutral-900 dark:text-white">
                      <FileText className="w-4 h-4 text-[#00D632]" />
                      <span>Request Address for Withdrawal Slip</span>
                    </div>
                    <p className="text-neutral-600 dark:text-[#A1A1A1] leading-relaxed">
                      Submit a request to receive the official address for your withdrawal slip processing.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                      Optional Note
                    </label>
                    <input
                      type="text"
                      value={feeSlipNote}
                      onChange={(e) => setFeeSlipNote(e.target.value)}
                      placeholder="Any preferred slip details (optional)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs focus:outline-none focus:border-[#00D632]"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={feeReqSending}
                    onClick={() =>
                      void sendFeeDestinationRequest(
                        'Request Address for Withdrawal Slip',
                        `Client ${data.user.fullName} (${data.user.clientCode}) requested the address for their withdrawal slip.${feeSlipNote.trim() ? ` Note: ${feeSlipNote.trim()}` : ''}`,
                        'Your request for a withdrawal slip address has been sent.'
                      )
                    }
                    className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs sm:text-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {feeReqSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>Request Address for Withdrawal Slip</span>
                  </button>
                </div>
              )}

              {/* Request Bitcoin Wallet / Pay BTC Option */}
              {feeOption === 'bitcoin' && (
                <div className="space-y-4">
                  <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                        Bitcoin Payment Wallet
                      </span>
                      {hasWithdrawnMoney && (
                        <span className="text-xs font-mono font-bold text-[#009924] dark:text-[#00D632]">
                          {feeAmountText} USD in BTC
                        </span>
                      )}
                    </div>
                    {feeSettings.feeBitcoinWallet ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg p-2.5 bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222]">
                        <span className="text-xs font-mono break-all text-neutral-900 dark:text-white">
                          {feeSettings.feeBitcoinWallet}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(feeSettings.feeBitcoinWallet);
                            setCopiedFeeWallet(true);
                            setTimeout(() => setCopiedFeeWallet(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#00D632] text-black font-semibold text-[11px] shrink-0 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedFeeWallet ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    ) : null}

                    <button
                      type="button"
                      disabled={feeReqSending}
                      onClick={() =>
                        void sendFeeDestinationRequest(
                          'Request Bitcoin Wallet',
                          `Client ${data.user.fullName} (${data.user.clientCode}) requested a Bitcoin wallet address for withdrawal fee payment.`,
                          'Your Bitcoin wallet request has been sent.'
                        )
                      }
                      className="w-full py-2.5 px-3 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {feeReqSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bitcoin className="w-3.5 h-3.5" />}
                      <span>Request Bitcoin Wallet</span>
                    </button>
                  </div>

                  <form onSubmit={handleSubmitFeePayment} className="space-y-3 pt-1 border-t border-neutral-200 dark:border-[#222222]">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Or Submit Bitcoin Transaction Hash (TXID)
                      </label>
                      <input
                        type="text"
                        required
                        value={feePayDetails}
                        onChange={(e) => setFeePayDetails(e.target.value)}
                        placeholder="Paste BTC TXID or payment confirmation reference"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-xs font-mono focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={feePaySubmitting || data.user.accountStatus === 'suspended'}
                      className="w-full py-2.5 px-4 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-black font-semibold text-xs disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {feePaySubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Submit Bitcoin TXID</span>
                    </button>
                  </form>
                </div>
              )}

              {feePayErr && (
                <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                  {feePayErr}
                </div>
              )}
              {feePayMsg && (
                <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                  {feePayMsg}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Live Pop-up Testimonial while logged in (rotates every 45 seconds above bottom nav) */}
      <DemoActivityPopup bottomOffsetClass="bottom-20" refreshKey={demoRefreshKey} />
    </div>
  );
}
