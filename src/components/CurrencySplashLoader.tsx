import { useEffect } from 'react';
import { Bitcoin, DollarSign } from 'lucide-react';
import { motion } from 'motion/react';

interface CurrencySplashLoaderProps {
  onComplete: () => void;
}

const BITCOIN_COIN_IMG = '/src/assets/images/real_bitcoin_coin_1796153458616.jpg';
const DOLLAR_COIN_IMG = '/src/assets/images/real_dollar_coin_1796153460252.jpg';
const MERGED_SEAL_IMG = '/src/assets/images/real_cash_merged_seal_1796153460486.jpg';

export function CurrencySplashLoader({ onComplete }: CurrencySplashLoaderProps) {
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReduced ? 800 : 2700;
    const timer = window.setTimeout(() => {
      onComplete();
    }, duration);
    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.02 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black text-white px-6 overflow-hidden select-none"
      role="status"
      aria-label="Loading CASH – Cash loading"
    >
      {/* Ambient emerald & warm gold currency glow */}
      <div
        className="pointer-events-none absolute w-96 h-96 rounded-full bg-[#00D632]/15 blur-3xl"
        aria-hidden="true"
      />

      {/* Rolling & Merging Real-Money Currency Stage */}
      <div className="relative w-80 sm:w-96 h-40 flex items-center justify-center mb-8">
        <div
          className="absolute inset-x-8 h-px bg-gradient-to-r from-amber-400/25 via-[#00D632]/45 to-emerald-400/25"
          aria-hidden="true"
        />

        {/* Left Real Gold Bitcoin Coin rolling & turning inward */}
        <motion.div
          initial={{ x: -130, rotate: -720, scale: 0.88, opacity: 1 }}
          animate={{
            x: [-130, -44, 0, 0],
            rotate: [-720, -180, 0, 0],
            scale: [0.88, 1.04, 0.85, 0],
            opacity: [1, 1, 0.92, 0],
          }}
          transition={{ duration: 1.6, times: [0, 0.55, 0.84, 1], ease: 'easeInOut' }}
          className="absolute w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden shadow-[0_0_38px_rgba(245,185,66,0.45)] bg-gradient-to-br from-amber-300 via-amber-500 to-amber-700 flex items-center justify-center"
        >
          <img
            src={BITCOIN_COIN_IMG}
            alt="Gold Bitcoin coin"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="w-full h-full object-cover scale-110"
          />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none -z-10">
            <Bitcoin className="w-11 h-11 text-black stroke-[2.4]" />
          </div>
        </motion.div>

        {/* Right Real US Dollar Coin rolling & turning inward */}
        <motion.div
          initial={{ x: 130, rotate: 720, scale: 0.88, opacity: 1 }}
          animate={{
            x: [130, 44, 0, 0],
            rotate: [720, 180, 0, 0],
            scale: [0.88, 1.04, 0.85, 0],
            opacity: [1, 1, 0.92, 0],
          }}
          transition={{ duration: 1.6, times: [0, 0.55, 0.84, 1], ease: 'easeInOut' }}
          className="absolute w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden shadow-[0_0_38px_rgba(0,214,50,0.48)] bg-gradient-to-br from-[#2BFF5D] via-[#00D632] to-[#008E21] flex items-center justify-center"
        >
          <img
            src={DOLLAR_COIN_IMG}
            alt="United States Dollar currency medallion"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="w-full h-full object-cover scale-110"
          />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none -z-10">
            <DollarSign className="w-11 h-11 text-black stroke-[2.7]" />
          </div>
        </motion.div>

        {/* Merge Shockwave Ring */}
        <motion.div
          initial={{ scale: 0.35, opacity: 0 }}
          animate={{ scale: [0.35, 1.5, 1.9], opacity: [0, 0.75, 0] }}
          transition={{ delay: 1.32, duration: 0.8, ease: 'easeOut' }}
          className="absolute w-28 h-28 rounded-full border-2 border-[#00D632]"
          aria-hidden="true"
        />

        {/* Unified Merged Real-Money USD + BTC Medallion */}
        <motion.div
          initial={{ scale: 0.2, opacity: 0, rotate: -180 }}
          animate={{ scale: [0.2, 1.1, 1], opacity: [0, 1, 1], rotate: [-180, 8, 0] }}
          transition={{ delay: 1.35, duration: 0.72, ease: 'easeOut' }}
          className="relative z-10 w-32 h-32 sm:w-36 sm:h-36 rounded-full overflow-hidden shadow-[0_0_72px_rgba(0,214,50,0.52)] border border-amber-300/35 bg-[#00D632] flex flex-col items-center justify-center"
        >
          <img
            src={MERGED_SEAL_IMG}
            alt="CASH Unified Dollar and Bitcoin Currency Seal"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="w-full h-full object-cover scale-110"
          />
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none -z-10">
            <div className="flex items-center justify-center gap-0.5 text-black">
              <DollarSign className="w-6 h-6 stroke-[2.8]" />
              <Bitcoin className="w-6 h-6 stroke-[2.6]" />
            </div>
            <span className="font-display font-extrabold text-base tracking-tight text-black mt-0.5">
              CASH
            </span>
          </div>
        </motion.div>
      </div>

      {/* Brand Title & Progress Bar */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.15 }}
        className="text-center space-y-3 max-w-xs w-full"
      >
        <div>
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white">
            CASH · Cash loading
          </h1>
          <p className="text-xs text-[#A1A1A1] mt-1">
            Preparing your Dollar, Bitcoin &amp; Transfer ledger...
          </p>
        </div>

        <div className="h-1.5 w-full rounded-full bg-[#151515] border border-[#222222] overflow-hidden">
          <motion.div
            initial={{ width: '0%' }}
            animate={{ width: '100%' }}
            transition={{ duration: 2.5, ease: 'easeInOut' }}
            className="h-full rounded-full bg-[#00D632]"
          />
        </div>
      </motion.div>
    </motion.div>
  );
}
