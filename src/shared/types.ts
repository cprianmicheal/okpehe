export type AccountStatus = 'active' | 'suspended';

export type RequestStatus = 'pending' | 'processing' | 'approved' | 'successful' | 'on_hold' | 'rejected' | 'declined';

export type TransactionType = 'funds_loaded' | 'withdrawal' | 'adjustment' | 'refund';

export type PayoutAccountType = 'dollar' | 'bitcoin' | 'transfer';

export type PayoutMethod =
  | 'Cash App'
  | 'Bank Transfer'
  | 'Wire Transfer'
  | 'Bitcoin';

export interface UserBalances {
  availableBalance: number;
  pendingBalance: number;
  pendingWithdrawals: number;
  totalLoaded: number;
  totalWithdrawn: number;
  dollarBalance: number;
  bitcoinBalance: number;
  transferBalance: number;
}

export interface ClientUser {
  id: number;
  clientCode: string;
  fullName: string;
  email: string;
  phone: string;
  country: string;
  countryCode: string;
  cashTag: string;
  avatarUrl: string | null;
  accountStatus: AccountStatus;
  notifyEmail: boolean;
  notifyInApp: boolean;
  notifySecurity: boolean;
  dollarAccount: string;
  bitcoinAccount: string;
  transferAccount: string;
  preferredPayoutAccount: PayoutAccountType | null;
  payoutChoiceRequested: boolean;
  payoutChoicePrompt: string | null;
  payoutChoiceUpdatedAt: string | null;
  createdAt: string;
}

export interface PlatformFeeSettings {
  withdrawalFeeCents: number;
  feeBitcoinWallet: string;
  feeGiftCardInstructions: string;
  adminContactEmail: string;
  adminContactHandle: string;
  adminContactNote: string;
  updatedAt: string;
}

export type FeePaymentMethod = 'cash_app' | 'bitcoin' | 'gift_card';
export type FeePaymentStatus = 'pending' | 'verified' | 'rejected';

export interface WithdrawalFeePaymentRecord {
  id: number;
  userId: number;
  clientName?: string;
  clientCode?: string;
  clientEmail?: string;
  withdrawalRequestId: number | null;
  amountCents: number;
  paymentMethod: FeePaymentMethod;
  giftCardBrand: string | null;
  giftCardImageUrl: string | null;
  paymentDetails: string;
  status: FeePaymentStatus;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminContactInquiryRecord {
  id: number;
  userId: number;
  clientName?: string;
  clientCode?: string;
  clientEmail?: string;
  subject: string;
  message: string;
  createdAt: string;
}

export interface PasswordRecoveryRequestRecord {
  id: number;
  userId: number;
  clientName: string;
  clientCode: string;
  email: string;
  status: 'pending' | 'code_sent' | 'completed';
  dispatchedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DemoActivityRecord {
  id: number;
  clientName: string;
  cashTag?: string;
  avatarUrl: string;
  message: string;
  activityDate: string;
  active: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface DailyChartPoint {
  date: string;
  label: string;
  loaded: number;
  withdrawn: number;
  requests: number;
}

export interface StatusBreakdown {
  pending: number;
  processing: number;
  approved: number;
  successful: number;
  on_hold: number;
  rejected: number;
  declined?: number;
}

export interface TransactionRecord {
  id: number;
  userId: number;
  clientName?: string;
  clientCode?: string;
  clientEmail?: string;
  transactionType: TransactionType;
  channel: string;
  targetAccount?: PayoutAccountType | null;
  amount: number;
  status: RequestStatus;
  reference: string;
  description: string | null;
  holdReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoadingRequestRecord {
  id: number;
  userId: number;
  clientName?: string;
  clientCode?: string;
  clientEmail?: string;
  clientPhone?: string;
  amount: number;
  cashTag: string | null;
  paymentReference: string | null;
  targetAccount?: PayoutAccountType | null;
  reference: string;
  status: RequestStatus;
  description: string | null;
  holdReason: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WithdrawalRequestRecord {
  id: number;
  userId: number;
  clientName?: string;
  clientCode?: string;
  clientEmail?: string;
  clientPhone?: string;
  amount: number;
  payoutMethod: string;
  payoutDetails: string;
  reference: string;
  status: RequestStatus;
  holdReason: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: number;
  userId: number;
  title: string;
  message: string;
  category: string;
  readStatus: boolean;
  createdAt: string;
}

export interface AdminUser {
  id: number;
  email: string;
  role: string;
  createdAt: string;
}

export interface AdminActivityLogRecord {
  id: number;
  adminId: number | null;
  adminEmail: string;
  action: string;
  targetUserId: number | null;
  targetUserName?: string | null;
  details: string;
  createdAt: string;
}

export interface AccountNoteRecord {
  id: number;
  userId: number;
  adminId: number | null;
  adminEmail: string;
  note: string;
  createdAt: string;
}

export interface ClientWithBalances extends ClientUser {
  balances: UserBalances;
  loadingCount: number;
  withdrawalCount: number;
  transactionCount: number;
}

export interface AdminOverviewStats {
  totalClients: number;
  activeClients: number;
  totalLoadingRequests: number;
  pendingRequests: number;
  successfulTransactions: number;
  pendingWithdrawals: number;
  totalLoaded: number;
  totalWithdrawn: number;
}

export type ChatSenderRole = 'client' | 'ai' | 'admin' | 'system';

export interface ChatMessageRecord {
  id: number;
  userId: number;
  clientEmail?: string;
  senderRole: ChatSenderRole;
  senderName: string;
  message: string;
  escalated: boolean;
  readByAdmin: boolean;
  readByClient: boolean;
  createdAt: string;
}

export interface ChatThreadSummary {
  userId: number;
  clientName: string;
  clientCode: string;
  clientEmail: string;
  clientAvatarUrl?: string | null;
  escalated: boolean;
  escalationReason: string | null;
  unreadCount: number;
  lastMessage: string;
  lastSenderRole: ChatSenderRole;
  updatedAt: string;
}
