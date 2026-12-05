import type { RequestStatus, TransactionType } from '../shared/types';

export function formatCurrency(cents: number): string {
  const value = (cents || 0) / 100;
  return value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateTime(iso: string): string {
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

export function formatTransactionType(type: TransactionType): string {
  switch (type) {
    case 'funds_loaded':
      return 'Funds Loaded';
    case 'withdrawal':
      return 'Withdrawal';
    case 'adjustment':
      return 'Adjustment';
    case 'refund':
      return 'Refund';
  }
}

export function formatStatusLabel(status: RequestStatus): string {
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
