import { useEffect, useState } from 'react';

interface CurrencyParticle {
  id: number;
  kind: 'bill' | 'btc' | 'usd';
  startX: number;
  driftX: number;
  delay: number;
  duration: number;
  scale: number;
  rotateStart: number;
  rotateEnd: number;
}

const PARTICLES: CurrencyParticle[] = [
  { id: 1, kind: 'bill', startX: 6, driftX: 48, delay: 0, duration: 15, scale: 0.9, rotateStart: -16, rotateEnd: 18 },
  { id: 2, kind: 'btc', startX: 16, driftX: -34, delay: 2.2, duration: 13, scale: 0.85, rotateStart: 0, rotateEnd: 260 },
  { id: 3, kind: 'usd', startX: 28, driftX: 42, delay: 4.5, duration: 14, scale: 0.8, rotateStart: -20, rotateEnd: 200 },
  { id: 4, kind: 'bill', startX: 40, driftX: -52, delay: 1.4, duration: 16, scale: 1.0, rotateStart: 12, rotateEnd: -22 },
  { id: 5, kind: 'btc', startX: 54, driftX: 56, delay: 3.1, duration: 14.5, scale: 0.95, rotateStart: 10, rotateEnd: -240 },
  { id: 6, kind: 'bill', startX: 66, driftX: -40, delay: 6.2, duration: 15.5, scale: 0.88, rotateStart: -14, rotateEnd: 14 },
  { id: 7, kind: 'usd', startX: 78, driftX: 38, delay: 0.8, duration: 13.5, scale: 0.92, rotateStart: 0, rotateEnd: 210 },
  { id: 8, kind: 'bill', startX: 89, driftX: -46, delay: 3.9, duration: 15, scale: 0.86, rotateStart: 18, rotateEnd: -16 },
  { id: 9, kind: 'btc', startX: 94, driftX: -30, delay: 5.5, duration: 14, scale: 0.82, rotateStart: -30, rotateEnd: 190 },
  { id: 10, kind: 'usd', startX: 10, driftX: 36, delay: 7.4, duration: 15.2, scale: 0.78, rotateStart: 15, rotateEnd: -180 },
  { id: 11, kind: 'bill', startX: 48, driftX: 64, delay: 8.6, duration: 16.5, scale: 0.92, rotateStart: -10, rotateEnd: 22 },
  { id: 12, kind: 'btc', startX: 72, driftX: -58, delay: 9.8, duration: 14.8, scale: 0.88, rotateStart: 0, rotateEnd: -220 },
];

export function HomepageSpreadingMoneyLayer() {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-[1] overflow-hidden select-none"
      aria-hidden="true"
    >
      <style>{`
        @keyframes cashSpreadFall {
          0% {
            transform: translate3d(0, -14vh, 0) rotate(var(--r-start)) scale(var(--p-scale));
            opacity: 0;
          }
          10% {
            opacity: 0.42;
          }
          85% {
            opacity: 0.32;
          }
          100% {
            transform: translate3d(var(--drift-x), 112vh, 0) rotate(var(--r-end)) scale(var(--p-scale));
            opacity: 0;
          }
        }
        .cash-spread-item {
          position: absolute;
          top: -8%;
          will-change: transform, opacity;
          animation-name: cashSpreadFall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .cash-spread-item {
            animation: none;
            opacity: 0.14;
            top: 18%;
          }
        }
      `}</style>

      {PARTICLES.map((p) => (
        <div
          key={p.id}
          className="cash-spread-item"
          style={
            {
              left: `${p.startX}%`,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              '--drift-x': `${p.driftX}px`,
              '--p-scale': p.scale,
              '--r-start': `${p.rotateStart}deg`,
              '--r-end': `${p.rotateEnd}deg`,
            } as React.CSSProperties
          }
        >
          {p.kind === 'bill' ? (
            <div className="w-20 h-10 rounded-md bg-gradient-to-br from-emerald-800/80 via-emerald-900/85 to-emerald-950/90 border border-[#00D632]/45 shadow-[0_4px_16px_rgba(0,214,50,0.18)] flex items-center justify-between px-2 text-[#69FF8D]">
              <span className="font-mono text-[9px] font-bold tracking-tight">100</span>
              <span className="w-5 h-5 rounded-full border border-[#00D632]/50 bg-[#00D632]/15 flex items-center justify-center font-bold text-[10px]">
                $
              </span>
              <span className="font-mono text-[9px] font-bold tracking-tight">USD</span>
            </div>
          ) : p.kind === 'btc' ? (
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-300/85 via-amber-500/85 to-amber-700/85 border border-amber-200/60 shadow-[0_4px_14px_rgba(245,185,66,0.25)] flex items-center justify-center text-black font-extrabold text-sm">
              ₿
            </div>
          ) : (
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#3EFF6E]/80 via-[#00D632]/80 to-[#007B1D]/85 border border-emerald-200/50 shadow-[0_4px_14px_rgba(0,214,50,0.22)] flex items-center justify-center text-black font-extrabold text-sm">
              $
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function LiveCountingMoneyStrip() {
  const [usdVolumeCents, setUsdVolumeCents] = useState(148_265_040);
  const [btcSats, setBtcSats] = useState(1_842_350_000);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setUsdVolumeCents((prev) => prev + Math.floor(850 + Math.random() * 4250));
      setBtcSats((prev) => prev + Math.floor(12_000 + Math.random() * 45_000));
    }, 650);

    return () => window.clearInterval(timer);
  }, []);

  const formattedUsd = (usdVolumeCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const formattedBtc = (btcSats / 100_000_000).toFixed(4);

  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm text-neutral-700 dark:text-[#A1A1A1]">
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className="font-medium text-neutral-500 dark:text-[#A1A1A1]">Dollar Flow</span>
        <span className="font-mono font-bold tabular-nums text-[#009924] dark:text-[#00D632]">
          {formattedUsd}
        </span>
      </div>
      <span className="hidden sm:inline text-neutral-300 dark:text-[#333333]" aria-hidden="true">
        ·
      </span>
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className="font-medium text-neutral-500 dark:text-[#A1A1A1]">Bitcoin Flow</span>
        <span className="font-mono font-bold tabular-nums text-amber-600 dark:text-[#F5B942]">
          ₿ {formattedBtc}
        </span>
      </div>
    </div>
  );
}
