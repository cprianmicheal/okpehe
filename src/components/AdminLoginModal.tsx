import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Shield, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiRequest, ApiError } from '../lib/api';

interface AdminLoginModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, admin: { id: number | null; email: string; role: string }) => void;
}

export function AdminLoginModal({ open, onClose, onAuthenticated }: AdminLoginModalProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [configured, setConfigured] = useState(true);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setStatusLoading(true);
    apiRequest<{ configured: boolean; envManaged: boolean }>('/api/admin/status')
      .then((res) => {
        setConfigured(res.configured);
      })
      .catch((err) => {
        setConfigured(true);
        if (err instanceof ApiError && err.status === 404) {
          setError(err.message);
        }
      })
      .finally(() => setStatusLoading(false));
  }, [open]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token: string;
        admin: { id: number | null; email: string; role: string };
      }>('/api/admin/login', {
        method: 'POST',
        body: { password },
      });
      onAuthenticated(res.token, res.admin);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in as administrator.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 4) {
      setError('Administrator password must be at least 4 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token: string;
        admin: { id: number | null; email: string; role: string };
      }>('/api/admin/setup', {
        method: 'POST',
        body: { password },
      });
      onAuthenticated(res.token, res.admin);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete admin setup.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0A0A] border border-neutral-200 dark:border-[#222222] shadow-2xl p-6"
          >
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#00D632]/15 border border-[#00D632]/30 flex items-center justify-center">
                  <Shield className="w-5 h-5 text-[#00B92B] dark:text-[#00D632]" />
                </div>
                <div>
                  <h2 id="admin-modal-title" className="text-lg font-bold text-neutral-950 dark:text-white">
                    {configured ? 'Admin Access' : 'Claim Admin Access'}
                  </h2>
                  <p className="text-xs text-neutral-600 dark:text-[#A1A1A1]">
                    {configured
                      ? 'Enter administrator password to continue'
                      : 'Set your password-only administrator access'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-[#A1A1A1] dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#151515] transition-colors cursor-pointer"
                aria-label="Close admin login"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {statusLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-neutral-500 dark:text-[#A1A1A1]">
                <Loader2 className="w-4 h-4 animate-spin text-[#00D632]" />
                <span>Checking admin security status...</span>
              </div>
            ) : !configured ? (
              <form onSubmit={handleInitialSetup} className="space-y-4">
                <div className="rounded-xl p-3.5 bg-neutral-100 dark:bg-[#151515] border border-neutral-200 dark:border-[#222222] text-xs text-neutral-700 dark:text-[#A1A1A1] leading-relaxed">
                  No administrator password has been set yet. Create your administrator password below—no email is required for admin access.
                </div>

                {error && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Admin Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoFocus
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter admin password"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-800 dark:text-[#A1A1A1] dark:hover:text-white cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Confirm Admin Password
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter admin password"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  <span>{submitting ? 'Securing Admin Access...' : 'Set Password & Enter Dashboard'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                {error && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-[#FF4545]">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-[#A1A1A1] mb-1.5">
                    Admin Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoFocus
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter administrator password"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#00D632]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-800 dark:text-[#A1A1A1] dark:hover:text-white cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00D632] hover:bg-[#00B92B] text-black font-semibold text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
                  <span>{submitting ? 'Verifying...' : 'Unlock Admin Dashboard'}</span>
                </button>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
