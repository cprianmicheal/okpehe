import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, Sparkles } from 'lucide-react';
import {
  evaluatePasswordStrength,
  generateStrongPassword,
  type PasswordContext,
} from '../shared/passwordPolicy';

interface PasswordSuggesterProps {
  visible: boolean;
  currentValue: string;
  context?: PasswordContext;
  onApply: (suggestedPassword: string) => void;
}

export function PasswordSuggester({
  visible,
  currentValue,
  context,
  onApply,
}: PasswordSuggesterProps) {
  const [suggested, setSuggested] = useState<string>(() => generateStrongPassword(context));
  const [copied, setCopied] = useState(false);

  // Ensure the suggested password never accidentally overlaps newly typed email/name/phone
  useEffect(() => {
    setSuggested((prev) => {
      if (!prev || !evaluatePasswordStrength(prev, context).isValid) {
        return generateStrongPassword(context);
      }
      return prev;
    });
  }, [context?.email, context?.fullName, context?.phone]);

  if (!visible) return null;

  const isApplied = currentValue.length > 0 && currentValue === suggested;

  const handleRegenerate = () => {
    const next = generateStrongPassword(context);
    setSuggested(next);
    setCopied(false);
  };

  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(suggested);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
    }
  };

  return (
    <div className="mt-2 rounded-xl p-2.5 sm:p-3 bg-[#00D632]/[0.07] dark:bg-[#00D632]/[0.08] border border-[#00D632]/35 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#009924] dark:text-[#00D632]">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>Suggested Strong Password</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/80 dark:bg-black/60 border border-neutral-200 dark:border-[#262626] text-[10px] font-semibold text-neutral-700 dark:text-neutral-200 hover:border-[#00D632] cursor-pointer"
            title="Copy suggested password"
          >
            {copied ? <Check className="w-3 h-3 text-[#00D632]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleRegenerate}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/80 dark:bg-black/60 border border-neutral-200 dark:border-[#262626] text-[10px] font-semibold text-neutral-700 dark:text-neutral-200 hover:border-[#00D632] cursor-pointer"
            title="Generate another strong password"
          >
            <RefreshCw className="w-3 h-3" />
            <span>New</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-black border border-neutral-200 dark:border-[#222222] text-xs font-mono font-bold tracking-wide text-neutral-950 dark:text-white select-all">
          {suggested}
        </code>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onApply(suggested)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black text-[11px] font-bold transition-colors cursor-pointer shrink-0"
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>{isApplied ? 'Applied' : 'Use Suggested'}</span>
        </button>
      </div>
    </div>
  );
}
