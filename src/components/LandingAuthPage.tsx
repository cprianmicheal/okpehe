import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Copy,
  DollarSign,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { COUNTRIES } from '../shared/countries';
import { evaluatePasswordStrength } from '../shared/passwordPolicy';
import { apiRequest, ApiError } from '../lib/api';
import { CountryFlag } from './CountryFlag';
import { CountrySelect } from './CountrySelect';
import { DemoActivityPopup } from './DemoActivityPopup';
import { HomepageSpreadingMoneyLayer, LiveCountingMoneyStrip } from './HomepageMoneyMotion';
import { PasswordSuggester } from './PasswordSuggester';
import type {
  ChatMessageRecord,
  ClientUser,
  LoadingRequestRecord,
  NotificationRecord,
  PlatformFeeSettings,
  TransactionRecord,
  UserBalances,
  WithdrawalFeePaymentRecord,
  WithdrawalRequestRecord,
} from '../shared/types';

export interface ClientAuthPayload {
  token: string;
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

interface LandingAuthPageProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onClientAuthenticated: (payload: ClientAuthPayload) => void;
}

type AuthTab = 'signup' | 'signin' | 'recovery';

export function LandingAuthPage({
  theme,
  onToggleTheme,
  onClientAuthenticated,
}: LandingAuthPageProps) {
  const [activeTab, setActiveTab] = useState<AuthTab>('signup');

  // Sign Up state
  const [fullName, setFullName] = useState('');
  const [selectedCountryCode, setSelectedCountryCode] = useState('US');
  const [phone, setPhone] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSignupPass, setShowSignupPass] = useState(false);
  const [signupLoading, setSignupLoading] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);
  const [signupSuccess, setSignupSuccess] = useState<string | null>(null);
  const [signupStage, setSignupStage] = useState<'form' | 'verify'>('form');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [verificationCodeInput, setVerificationCodeInput] = useState('');
  const [verificationExpiresAt, setVerificationExpiresAt] = useState<number | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [verificationEmailDelivered, setVerificationEmailDelivered] = useState(false);
  const [verificationPreviewCode, setVerificationPreviewCode] = useState<string | null>(null);
  const [copiedSignupCode, setCopiedSignupCode] = useState(false);

  // Sign In state
  const [signinEmail, setSigninEmail] = useState('');
  const [signinPassword, setSigninPassword] = useState('');
  const [showSigninPass, setShowSigninPass] = useState(false);
  const [signinLoading, setSigninLoading] = useState(false);
  const [signinError, setSigninError] = useState<string | null>(null);

  // Recovery state (supports both Automated instant code & Admin dispatch, with frontend Copy & Paste)
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNewPass, setRecoveryNewPass] = useState('');
  const [recoveryConfirmPass, setRecoveryConfirmPass] = useState('');
  const [recoveryStage, setRecoveryStage] = useState<'request' | 'reset'>('request');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryAutoCode, setRecoveryAutoCode] = useState<string | null>(null);
  const [recoveryCodeExpiresAt, setRecoveryCodeExpiresAt] = useState<string | null>(null);
  const [recoveryAwaitingAdmin, setRecoveryAwaitingAdmin] = useState(false);
  const [copiedRecoveryCode, setCopiedRecoveryCode] = useState(false);
  const [checkingAdminCode, setCheckingAdminCode] = useState(false);
  const [showRecoveryPass, setShowRecoveryPass] = useState(false);
  const [signupPassFocused, setSignupPassFocused] = useState(false);
  const [recoveryPassFocused, setRecoveryPassFocused] = useState(false);

  const selectedCountry = useMemo(
    () => COUNTRIES.find((c) => c.code === selectedCountryCode) || COUNTRIES[0],
    [selectedCountryCode]
  );

  const signupPasswordEval = useMemo(
    () =>
      evaluatePasswordStrength(signupPassword, {
        email: signupEmail,
        fullName,
        phone,
      }),
    [signupPassword, signupEmail, fullName, phone]
  );

  const recoveryPasswordEval = useMemo(
    () => evaluatePasswordStrength(recoveryNewPass, { email: recoveryEmail }),
    [recoveryNewPass, recoveryEmail]
  );

  useEffect(() => {
    if (activeTab !== 'signup' || signupStage !== 'verify' || !verificationExpiresAt) {
      return;
    }
    const updateRemaining = () => {
      const diff = Math.max(0, Math.ceil((verificationExpiresAt - Date.now()) / 1000));
      setSecondsRemaining(diff);
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 500);
    return () => window.clearInterval(timer);
  }, [activeTab, signupStage, verificationExpiresAt]);

  const requestSignupVerificationCode = async () => {
    setSignupError(null);
    setSignupSuccess(null);

    if (fullName.trim().length < 2) {
      setSignupError('Please enter your full name.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 6) {
      setSignupError('Please enter a valid phone number.');
      return;
    }
    if (!signupPasswordEval.isValid) {
      setSignupError(signupPasswordEval.errorMessage || 'Your password is weak.');
      return;
    }
    if (signupPassword !== confirmPassword) {
      setSignupError('Passwords do not match.');
      return;
    }

    setSignupLoading(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        email: string;
        expiresAt: string;
        expiresInSeconds?: number;
        emailDelivered?: boolean;
        previewCode?: string | null;
      }>('/api/auth/register/request-code', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          country: selectedCountry.name,
          countryCode: selectedCountry.dialCode,
          phone: phone.trim(),
          email: signupEmail.trim(),
          password: signupPassword,
        },
      });
      const expiresMs = new Date(res.expiresAt).getTime();
      setVerificationEmail(res.email);
      setVerificationExpiresAt(Number.isFinite(expiresMs) ? expiresMs : Date.now() + 60_000);
      setSecondsRemaining(res.expiresInSeconds || 60);
      setVerificationEmailDelivered(Boolean(res.emailDelivered));
      setVerificationPreviewCode(res.previewCode || null);
      setVerificationCodeInput('');
      setCopiedSignupCode(false);
      setSignupStage('verify');
    } catch (err) {
      setSignupError(err instanceof ApiError ? err.message : 'Unable to send verification code.');
    } finally {
      setSignupLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestSignupVerificationCode();
  };

  const handleVerifyAndOpenAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupError(null);
    setSignupSuccess(null);
    const cleaned = verificationCodeInput.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setSignupError('Please paste or enter the 6-digit verification code sent to your email.');
      return;
    }
    if (secondsRemaining <= 0) {
      setSignupError('Your 1-minute code has expired. Click Resend Code to generate a fresh code.');
      return;
    }

    setSignupLoading(true);
    try {
      const payload = await apiRequest<ClientAuthPayload>('/api/auth/register/verify', {
        method: 'POST',
        body: {
          email: verificationEmail || signupEmail.trim().toLowerCase(),
          code: cleaned,
        },
      });
      setSignupSuccess('Email verified! Opening your new CASH account...');
      window.setTimeout(() => {
        onClientAuthenticated(payload);
      }, 400);
    } catch (err) {
      setSignupError(err instanceof ApiError ? err.message : 'Unable to verify code and create account.');
    } finally {
      setSignupLoading(false);
    }
  };

  const handleCopySignupCode = async () => {
    if (!verificationPreviewCode) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(verificationPreviewCode);
      }
      setCopiedSignupCode(true);
      window.setTimeout(() => setCopiedSignupCode(false), 2000);
    } catch {
      setCopiedSignupCode(true);
    }
  };

  const handlePasteSignupCode = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = (await navigator.clipboard.readText()).replace(/\D/g, '').slice(0, 6);
        if (text) {
          setVerificationCodeInput(text);
          return;
        }
      }
    } catch {
      // fallback below if previewCode is available
    }
    if (verificationPreviewCode) {
      setVerificationCodeInput(verificationPreviewCode);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigninError(null);
    setSigninLoading(true);
    try {
      const payload = await apiRequest<ClientAuthPayload>('/api/auth/login', {
        method: 'POST',
        body: {
          email: signinEmail.trim(),
          password: signinPassword,
        },
      });
      onClientAuthenticated(payload);
    } catch (err) {
      setSigninError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setSigninLoading(false);
    }
  };

  const triggerRecoveryRequest = async (mode: 'auto' | 'admin') => {
    const trimmedEmail = recoveryEmail.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setRecoveryError('Please enter your registered email address.');
      return;
    }
    setRecoveryError(null);
    setRecoveryMessage(null);
    setCopiedRecoveryCode(false);
    setRecoveryLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        code?: string | null;
        expiresAt?: string | null;
        awaitingAdmin?: boolean;
      }>('/api/auth/recovery/request', {
        method: 'POST',
        body: { email: trimmedEmail, mode },
      });
      setRecoveryMessage(res.message);
      if (res.code) {
        setRecoveryAutoCode(res.code);
        setRecoveryCodeExpiresAt(res.expiresAt || null);
        setRecoveryAwaitingAdmin(false);
      } else {
        setRecoveryAutoCode(null);
        setRecoveryCodeExpiresAt(null);
        setRecoveryAwaitingAdmin(true);
      }
      setRecoveryStage('reset');
    } catch (err) {
      setRecoveryError(err instanceof ApiError ? err.message : 'Unable to process recovery request.');
    } finally {
      setRecoveryLoading(false);
    }
  };

  const handleRecoveryRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    await triggerRecoveryRequest('auto');
  };

  const checkAdminRecoveryCode = async (silent = false) => {
    const trimmedEmail = recoveryEmail.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) return;
    if (!silent) setCheckingAdminCode(true);
    try {
      const res = await apiRequest<{ code: string | null; expiresAt: string | null }>(
        '/api/auth/recovery/check',
        {
          method: 'POST',
          body: { email: trimmedEmail },
        }
      );
      if (res.code) {
        setRecoveryAutoCode(res.code);
        setRecoveryCodeExpiresAt(res.expiresAt || null);
        setRecoveryAwaitingAdmin(false);
        setRecoveryMessage(
          'Your 6-digit recovery code from Admin is ready below. Copy and paste it to reset your password.'
        );
      } else if (!silent) {
        setRecoveryMessage('Waiting for administrator dispatch. You can also click Send Code Automatically anytime.');
      }
    } catch {
      // ignore silent check errors
    } finally {
      if (!silent) setCheckingAdminCode(false);
    }
  };

  useEffect(() => {
    if (
      activeTab !== 'recovery' ||
      !recoveryAwaitingAdmin ||
      recoveryAutoCode ||
      !recoveryEmail.trim().includes('@')
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void checkAdminRecoveryCode(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activeTab, recoveryAwaitingAdmin, recoveryAutoCode, recoveryEmail]);

  const handleCopyRecoveryCode = async () => {
    if (!recoveryAutoCode) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(recoveryAutoCode);
      }
      setCopiedRecoveryCode(true);
      window.setTimeout(() => setCopiedRecoveryCode(false), 2200);
    } catch {
      setCopiedRecoveryCode(true);
    }
  };

  const handlePasteRecoveryCode = async () => {
    if (recoveryAutoCode) {
      setRecoveryCode(recoveryAutoCode);
      setRecoveryStage('reset');
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = (await navigator.clipboard.readText()).replace(/\D/g, '').slice(0, 6);
        if (text) {
          setRecoveryCode(text);
          setRecoveryStage('reset');
        }
      }
    } catch {
      // ignore clipboard permission issues
    }
  };

  const handleRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);
    setRecoveryMessage(null);
    if (!recoveryPasswordEval.isValid) {
      setRecoveryError(recoveryPasswordEval.errorMessage || 'Your password is weak.');
      return;
    }
    if (recoveryNewPass !== recoveryConfirmPass) {
      setRecoveryError('New passwords do not match.');
      return;
    }
    setRecoveryLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/recovery/reset', {
        method: 'POST',
        body: {
          email: recoveryEmail.trim(),
          code: recoveryCode.trim(),
          newPassword: recoveryNewPass,
        },
      });
      setRecoveryMessage(res.message);
      setRecoveryCode('');
      setRecoveryNewPass('');
      setRecoveryConfirmPass('');
      setRecoveryAutoCode(null);
      setRecoveryCodeExpiresAt(null);
      setRecoveryAwaitingAdmin(false);
      setRecoveryStage('request');
    } catch (err) {
      setRecoveryError(err instanceof ApiError ? err.message : 'Password reset failed.');
    } finally {
      setRecoveryLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col bg-neutral-50 dark:bg-black text-neutral-950 dark:text-white transition-colors duration-200 overflow-x-hidden">
      {/* Currency Background Image Layer */}
      <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
        <img
          src="/src/assets/images/currency_auth_backdrop_1796140184363.jpg"
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-35 dark:opacity-35 scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-white/90 via-white/80 to-neutral-100/95 dark:from-black/80 dark:via-black/72 dark:to-black/95" />
      </div>

      {/* Spreading / Counting Money Ambient Layer */}
      <HomepageSpreadingMoneyLayer />

      {/* Header */}
      <header className="relative z-20 w-full border-b border-neutral-200/80 dark:border-[#222222] bg-white/85 dark:bg-black/80 backdrop-blur-md sticky top-0">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-[#00D632] flex items-center justify-center shadow-[0_0_20px_rgba(0,214,50,0.3)]">
              <DollarSign className="w-5 h-5 text-black stroke-[2.75]" />
            </div>
            <span className="font-display font-extrabold text-base sm:text-lg tracking-tight whitespace-nowrap">
              CASH
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 sm:p-2.5 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-neutral-700 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex flex-col items-center px-3.5 sm:px-6 pt-8 sm:pt-14 pb-28 sm:pb-24">
        {/* Hero Section */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-2xl text-center flex flex-col items-center mb-7 sm:mb-9"
        >
          <div className="w-22 h-22 sm:w-28 sm:h-28 rounded-full bg-[#00D632] flex items-center justify-center shadow-[0_0_64px_rgba(0,214,50,0.38)] mb-5 sm:mb-6">
            <span className="font-display font-extrabold text-xl sm:text-3xl tracking-tight text-black">
              CASH
            </span>
          </div>

          <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight leading-tight text-neutral-950 dark:text-white [text-wrap:balance] mb-2.5 sm:mb-3 px-1">
            Cash loading
          </h1>
          <p className="text-sm sm:text-base text-neutral-700 dark:text-[#A1A1A1] max-w-lg leading-relaxed px-1">
            Sign up or sign in to access your account balance, loaded funds, transaction history and withdrawals.
          </p>

          <LiveCountingMoneyStrip />
        </motion.section>

        {/* Authentication Card */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.05 }}
          className="w-full max-w-md rounded-2xl bg-white/95 dark:bg-[#0A0A0A]/95 backdrop-blur-md border border-neutral-200 dark:border-[#222222] shadow-2xl p-5 sm:p-7"
        >
          {/* Three Navigation Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] mb-6">
            {(
              [
                { id: 'signup', label: 'Sign Up' },
                { id: 'signin', label: 'Sign In' },
                { id: 'recovery', label: 'Recovery' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSignupError(null);
                    setSigninError(null);
                    setRecoveryError(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#00D632] text-black shadow-sm'
                      : 'text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            {activeTab === 'signup' && signupStage === 'form' && (
              <motion.form
                key="signup-form"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 6 }}
                transition={{ duration: 0.16 }}
                onSubmit={handleSignUp}
                className="space-y-4"
              >
                {signupError && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {signupError}
                  </div>
                )}
                {signupSuccess && (
                  <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632] flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{signupSuccess}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Select Country
                  </label>
                  <CountrySelect
                    value={selectedCountryCode}
                    matchBy="code"
                    onChange={(country) => setSelectedCountryCode(country.code)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Phone Number
                  </label>
                  <div className="flex items-stretch rounded-xl overflow-hidden border border-neutral-300 dark:border-[#222222] focus-within:border-[#00D632] bg-neutral-50 dark:bg-[#151515]">
                    <div className="px-3 flex items-center gap-2 bg-neutral-100 dark:bg-[#1D1D1D] border-r border-neutral-300 dark:border-[#222222] text-xs font-mono font-medium text-neutral-800 dark:text-white shrink-0">
                      <CountryFlag country={selectedCountry.code} size="sm" />
                      <span>{selectedCountry.dialCode}</span>
                    </div>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Enter phone number"
                      className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="Enter your email address"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showSignupPass ? 'text' : 'password'}
                      required
                      value={signupPassword}
                      onFocus={() => setSignupPassFocused(true)}
                      onBlur={() => setSignupPassFocused(false)}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignupPass((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-800 dark:text-[#A1A1A1] dark:hover:text-white cursor-pointer"
                      aria-label={showSignupPass ? 'Hide password' : 'Show password'}
                    >
                      {showSignupPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                    Requires 8+ characters, uppercase &amp; lowercase letters, a digit, and a special character.
                  </p>
                  <PasswordSuggester
                    visible={signupPassFocused || signupPassword.length > 0}
                    currentValue={signupPassword}
                    context={{ email: signupEmail, fullName, phone }}
                    onApply={(pw) => {
                      setSignupPassword(pw);
                      setConfirmPassword(pw);
                      setShowSignupPass(true);
                    }}
                  />
                  {signupPassword.length > 0 && (
                    <div className="mt-2.5 rounded-xl p-3 bg-neutral-100/90 dark:bg-[#121212] border border-neutral-200 dark:border-[#222222] space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <span className="text-neutral-600 dark:text-[#A1A1A1]">Password strength</span>
                        <span
                          className={
                            signupPasswordEval.strength === 'strong'
                              ? 'text-[#009924] dark:text-[#00D632]'
                              : signupPasswordEval.strength === 'fair'
                                ? 'text-amber-600 dark:text-[#F5B942]'
                                : 'text-red-600 dark:text-[#FF4545]'
                          }
                        >
                          {signupPasswordEval.strength === 'strong'
                            ? 'Strong'
                            : signupPasswordEval.strength === 'fair'
                              ? 'Fair — Weak'
                              : 'Weak'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-neutral-200 dark:bg-[#222222] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            signupPasswordEval.strength === 'strong'
                              ? 'bg-[#00D632]'
                              : signupPasswordEval.strength === 'fair'
                                ? 'bg-[#F5B942]'
                                : 'bg-[#FF4545]'
                          }`}
                          style={{ width: `${Math.max(12, signupPasswordEval.score)}%` }}
                        />
                      </div>
                      {!signupPasswordEval.isValid && signupPasswordEval.errorMessage && (
                        <p className="text-[11px] font-medium text-red-600 dark:text-[#FF4545] leading-snug">
                          {signupPasswordEval.errorMessage}
                        </p>
                      )}
                      <ul className="grid grid-cols-1 gap-1 pt-0.5">
                        {signupPasswordEval.checks.map((rule) => (
                          <li
                            key={rule.id}
                            className={`flex items-center gap-1.5 text-[11px] ${
                              rule.passed
                                ? 'text-[#009924] dark:text-[#00D632]'
                                : 'text-neutral-500 dark:text-[#888888]'
                            }`}
                          >
                            <CheckCircle2
                              className={`w-3 h-3 shrink-0 ${
                                rule.passed ? 'opacity-100' : 'opacity-35'
                              }`}
                            />
                            <span>{rule.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    type={showSignupPass ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={signupLoading}
                  className="w-full py-3 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {signupLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Mail className="w-4 h-4" />
                  )}
                  <span>{signupLoading ? 'Sending Verification Code...' : 'Continue & Send Email Code'}</span>
                </button>
              </motion.form>
            )}

            {activeTab === 'signup' && signupStage === 'verify' && (
              <motion.form
                key="signup-verify"
                initial={{ opacity: 0, x: 6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
                transition={{ duration: 0.16 }}
                onSubmit={handleVerifyAndOpenAccount}
                className="space-y-4"
              >
                {signupError && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {signupError}
                  </div>
                )}
                {signupSuccess && (
                  <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632] flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{signupSuccess}</span>
                  </div>
                )}

                {/* Cash App ($) Icon Verification Prompt */}
                <div className="rounded-2xl p-4 bg-[#00D632]/10 border border-[#00D632]/40 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[#00D632] flex items-center justify-center shadow-[0_0_24px_rgba(0,214,50,0.35)] shrink-0">
                      <DollarSign className="w-6 h-6 text-black stroke-[2.75]" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-neutral-950 dark:text-white">
                          CASH Verification Code Sent
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-mono font-bold tabular-nums ${
                            secondsRemaining > 15
                              ? 'text-[#009924] dark:text-[#00D632]'
                              : secondsRemaining > 0
                                ? 'text-amber-600 dark:text-[#F5B942]'
                                : 'text-red-600 dark:text-[#FF4545]'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          <span>
                            {secondsRemaining > 0
                              ? `0:${String(secondsRemaining).padStart(2, '0')}`
                              : 'Expired'}
                          </span>
                        </span>
                      </div>
                      <p className="text-xs text-neutral-700 dark:text-neutral-200 leading-relaxed">
                        Paste the 6-digit verification code sent to your email address:{' '}
                        <span className="font-mono font-bold text-[#009924] dark:text-[#00D632] break-all">
                          {verificationEmail}
                        </span>
                        . This code expires in 1 minute.
                      </p>
                    </div>
                  </div>

                  {!verificationEmailDelivered && verificationPreviewCode && (
                    <div className="rounded-xl p-3 bg-white dark:bg-black border border-neutral-200 dark:border-[#222222] space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-[#A1A1A1]">
                        <span>Email preview mode · Copy &amp; paste before timer ends</span>
                        <span className="font-mono font-semibold text-[#009924] dark:text-[#00D632]">60s</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          data-testid="signup-preview-code"
                          className="font-mono text-xl font-extrabold tracking-[0.26em] text-neutral-950 dark:text-white select-all tabular-nums"
                        >
                          {verificationPreviewCode}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleCopySignupCode()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#1A1A1A] border border-neutral-200 dark:border-[#2A2A2A] text-[11px] font-semibold cursor-pointer"
                          >
                            {copiedSignupCode ? (
                              <Check className="w-3.5 h-3.5 text-[#00D632]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedSignupCode ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setVerificationCodeInput(verificationPreviewCode)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black text-[11px] font-bold cursor-pointer"
                          >
                            <ClipboardPaste className="w-3.5 h-3.5" />
                            <span>Paste</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1]">
                      Paste 6-Digit Email Verification Code
                    </label>
                    <button
                      type="button"
                      onClick={() => void handlePasteSignupCode()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      <span>Paste Code</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    value={verificationCodeInput}
                    onChange={(e) => setVerificationCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full px-3.5 py-3 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-center text-xl font-mono font-bold tracking-[0.35em] text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={signupLoading || secondsRemaining <= 0 || verificationCodeInput.length !== 6}
                  className="w-full py-3 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {signupLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ArrowRight className="w-4 h-4" />
                  )}
                  <span>{signupLoading ? 'Opening Account...' : 'Verify Code & Open Account'}</span>
                </button>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={signupLoading}
                    onClick={() => void requestSignupVerificationCode()}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#009924] dark:text-[#00D632] hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${signupLoading ? 'animate-spin' : ''}`} />
                    <span>Resend Code (1 min)</span>
                  </button>
                  <button
                    type="button"
                    disabled={signupLoading}
                    onClick={() => {
                      setSignupStage('form');
                      setSignupError(null);
                    }}
                    className="text-xs text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                  >
                    Edit Info
                  </button>
                </div>
              </motion.form>
            )}

            {activeTab === 'signin' && (
              <motion.form
                key="signin-form"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 6 }}
                transition={{ duration: 0.16 }}
                onSubmit={handleSignIn}
                className="space-y-4"
              >
                {signinError && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {signinError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={signinEmail}
                    onChange={(e) => setSigninEmail(e.target.value)}
                    placeholder="Enter your email address"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showSigninPass ? 'text' : 'password'}
                      required
                      value={signinPassword}
                      onChange={(e) => setSigninPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSigninPass((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-800 dark:text-[#A1A1A1] dark:hover:text-white cursor-pointer"
                      aria-label={showSigninPass ? 'Hide password' : 'Show password'}
                    >
                      {showSigninPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('recovery');
                      setRecoveryEmail(signinEmail);
                    }}
                    className="text-xs font-medium text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={signinLoading}
                  className="w-full py-3 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {signinLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                  <span>{signinLoading ? 'Signing In...' : 'Sign In'}</span>
                </button>
              </motion.form>
            )}

            {activeTab === 'recovery' && (
              <motion.div
                key="recovery-form"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 6 }}
                transition={{ duration: 0.16 }}
                className="space-y-4"
              >
                {recoveryError && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {recoveryError}
                  </div>
                )}
                {recoveryMessage && (
                  <div className="rounded-xl p-3 bg-[#00D632]/15 border border-[#00D632]/40 text-xs text-[#009924] dark:text-[#00D632]">
                    {recoveryMessage}
                  </div>
                )}

                {recoveryAutoCode && (
                  <div className="rounded-xl p-3.5 bg-neutral-100 dark:bg-[#121212] border border-[#00D632]/45 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#009924] dark:text-[#00D632]">
                        Verification Code Ready
                      </span>
                      {recoveryCodeExpiresAt && (
                        <span className="text-[10px] font-mono text-neutral-500 dark:text-[#A1A1A1]">
                          Valid 30m
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-black border border-neutral-200 dark:border-[#222222] px-3 py-2">
                      <span
                        data-testid="recovery-visible-code"
                        className="font-mono text-xl sm:text-2xl font-extrabold tracking-[0.26em] text-neutral-950 dark:text-white select-all tabular-nums"
                      >
                        {recoveryAutoCode}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyRecoveryCode()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#1A1A1A] hover:border-[#00D632] border border-neutral-200 dark:border-[#2A2A2A] text-[11px] font-semibold cursor-pointer"
                        >
                          {copiedRecoveryCode ? (
                            <Check className="w-3.5 h-3.5 text-[#00D632]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedRecoveryCode ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePasteRecoveryCode()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00D632] hover:bg-[#00B92B] text-black text-[11px] font-bold cursor-pointer"
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          <span>Paste</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {!recoveryAutoCode && recoveryAwaitingAdmin && (
                  <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
                    <p className="text-[11px] text-amber-700 dark:text-[#F5B942] leading-snug">
                      Waiting for admin dispatch. The 6-digit code will appear automatically here once sent.
                    </p>
                    <button
                      type="button"
                      disabled={checkingAdminCode}
                      onClick={() => void checkAdminRecoveryCode(false)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-[11px] font-semibold text-amber-800 dark:text-[#F5B942] shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${checkingAdminCode ? 'animate-spin' : ''}`} />
                      <span>Check</span>
                    </button>
                  </div>
                )}

                {recoveryStage === 'request' ? (
                  <form onSubmit={handleRecoveryRequest} className="space-y-4">
                    <p className="text-xs text-neutral-600 dark:text-[#A1A1A1] leading-relaxed">
                      Enter your registered email address to receive your 6-digit recovery code automatically on-screen for copy &amp; paste, or request dispatch from an administrator.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Registered Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={recoveryEmail}
                        onChange={(e) => setRecoveryEmail(e.target.value)}
                        placeholder="Enter your email address"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={recoveryLoading}
                      className="w-full py-3 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {recoveryLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{recoveryLoading ? 'Generating Code...' : 'Send Recovery Code (Auto)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={recoveryLoading}
                      onClick={() => void triggerRecoveryRequest('admin')}
                      className="w-full py-2.5 px-4 rounded-xl bg-neutral-100 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] hover:border-[#00D632] text-neutral-800 dark:text-white font-medium text-xs sm:text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Request Code from Admin</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecoveryStage('reset')}
                      className="w-full text-xs text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                    >
                      Already have a verification code? Enter it here
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleRecoveryReset} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={recoveryEmail}
                        onChange={(e) => setRecoveryEmail(e.target.value)}
                        placeholder="Enter your email address"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1]">
                          6-Digit Verification Code
                        </label>
                        {recoveryAutoCode && (
                          <button
                            type="button"
                            onClick={() => void handlePasteRecoveryCode()}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#009924] dark:text-[#00D632] hover:underline cursor-pointer"
                          >
                            <ClipboardPaste className="w-3 h-3" />
                            <span>Paste Code</span>
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm font-mono tracking-widest text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        New Password
                      </label>
                      <div className="relative">
                        <input
                          type={showRecoveryPass ? 'text' : 'password'}
                          required
                          value={recoveryNewPass}
                          onFocus={() => setRecoveryPassFocused(true)}
                          onBlur={() => setRecoveryPassFocused(false)}
                          onChange={(e) => setRecoveryNewPass(e.target.value)}
                          placeholder="8+ chars, uppercase, digit & special symbol"
                          className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRecoveryPass((p) => !p)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-800 dark:text-[#A1A1A1] dark:hover:text-white cursor-pointer"
                          aria-label={showRecoveryPass ? 'Hide password' : 'Show password'}
                        >
                          {showRecoveryPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <PasswordSuggester
                        visible={recoveryPassFocused || recoveryNewPass.length > 0}
                        currentValue={recoveryNewPass}
                        context={{ email: recoveryEmail }}
                        onApply={(pw) => {
                          setRecoveryNewPass(pw);
                          setRecoveryConfirmPass(pw);
                          setShowRecoveryPass(true);
                        }}
                      />
                      {recoveryNewPass.length > 0 && !recoveryPasswordEval.isValid && recoveryPasswordEval.errorMessage && (
                        <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-[#FF4545] leading-snug">
                          {recoveryPasswordEval.errorMessage}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                        Confirm New Password
                      </label>
                      <input
                        type={showRecoveryPass ? 'text' : 'password'}
                        required
                        value={recoveryConfirmPass}
                        onChange={(e) => setRecoveryConfirmPass(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={recoveryLoading}
                      className="w-full py-3 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {recoveryLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{recoveryLoading ? 'Updating Password...' : 'Reset Password'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecoveryStage('request')}
                      className="w-full text-xs text-neutral-600 dark:text-[#A1A1A1] hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                    >
                      Request a new code
                    </button>
                  </form>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      </main>

      {/* Live Pop-up Testimonial (rotates every 45 seconds, Cashtag shown with incomplete client details) */}
      <DemoActivityPopup bottomOffsetClass="bottom-4" />
    </div>
  );
}
