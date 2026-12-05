import { AlertTriangle, CheckCircle2, Clock, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import type { RequestStatus } from '../shared/types';
import { formatStatusLabel } from '../lib/format';

interface StatusBadgeProps {
  status: RequestStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  switch (status) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#009924] dark:text-[#00D632] whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>{formatStatusLabel(status)}</span>
        </span>
      );
    case 'successful':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#009924] dark:text-[#00D632] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{formatStatusLabel(status)}</span>
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-[#F5B942] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{formatStatusLabel(status)}</span>
        </span>
      );
    case 'processing':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 whitespace-nowrap">
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
          <span>{formatStatusLabel(status)}</span>
        </span>
      );
    case 'on_hold':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-600 dark:text-[#FF9800] whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{formatStatusLabel(status)}</span>
        </span>
      );
    case 'rejected':
    case 'declined':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-[#FF4545] whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{formatStatusLabel(status)}</span>
        </span>
      );
  }
}
