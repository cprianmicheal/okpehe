import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { DemoActivityRecord } from '../shared/types';
import { apiRequest } from '../lib/api';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const SEEN_NAMES_STORAGE_KEY = 'cash_weekly_demo_names_v1';

const AVATAR_POOL = [
  '/src/assets/images/demo_client_david_1796140184345.jpg',
  '/src/assets/images/demo_client_sarah_1796140185469.jpg',
  '/src/assets/images/demo_client_michael_1796140186893.jpg',
  '/src/assets/images/demo_client_james_1796140185970.jpg',
];

const GLOBAL_TESTIMONIAL_PROFILES: Array<{ name: string; country: string; amount: string }> = [
  { name: 'David Johnson', country: 'United States', amount: '$5,000' },
  { name: 'Sarah Williams', country: 'Canada', amount: '$3,500' },
  { name: 'Michael Brown', country: 'United Kingdom', amount: '$7,000' },
  { name: 'James Wilson', country: 'Australia', amount: '$2,800' },
  { name: 'Mateo Alvarez', country: 'Spain', amount: '$10,000' },
  { name: 'Yuki Takahashi', country: 'Japan', amount: '$15,000' },
  { name: 'Amara Okafor', country: 'Nigeria', amount: '$5,000' },
  { name: 'Liam O’Connor', country: 'Ireland', amount: '$3,500' },
  { name: 'Priya Nair', country: 'India', amount: '$20,000' },
  { name: 'Lars Lindqvist', country: 'Sweden', amount: '$7,000' },
  { name: 'Sofia Rossi', country: 'Italy', amount: '$10,000' },
  { name: 'Tariq Al-Mansoor', country: 'UAE', amount: '$25,000' },
  { name: 'Chloe Dubois', country: 'France', amount: '$3,500' },
  { name: 'Diego Morales', country: 'Mexico', amount: '$5,000' },
  { name: 'Nadia Hassan', country: 'Egypt', amount: '$7,000' },
  { name: 'Henrik Nielsen', country: 'Denmark', amount: '$15,000' },
  { name: 'Mei-Ling Chen', country: 'Singapore', amount: '$10,000' },
  { name: 'Gabriel Santos', country: 'Brazil', amount: '$5,000' },
  { name: 'Kwame Mensah', country: 'Ghana', amount: '$3,500' },
  { name: 'Elena Petrova', country: 'Bulgaria', amount: '$7,000' },
  { name: 'Noah Van Der Berg', country: 'Netherlands', amount: '$20,000' },
  { name: 'Amina Diallo', country: 'Senegal', amount: '$2,000' },
  { name: 'Lucas Weber', country: 'Germany', amount: '$10,000' },
  { name: 'Hana Kim', country: 'South Korea', amount: '$15,000' },
  { name: 'Rafael Costa', country: 'Portugal', amount: '$5,000' },
  { name: 'Zainab Farah', country: 'Kenya', amount: '$3,500' },
  { name: 'Oliver Campbell', country: 'New Zealand', amount: '$7,000' },
  { name: 'Camila Rojas', country: 'Colombia', amount: '$10,000' },
  { name: 'Soren Bakke', country: 'Norway', amount: '$25,000' },
  { name: 'Fatima Zahra', country: 'Morocco', amount: '$5,000' },
  { name: 'Arjun Patel', country: 'India', amount: '$15,000' },
  { name: 'Isabelle Tremblay', country: 'Canada', amount: '$7,000' },
  { name: 'Nikos Papadopoulos', country: 'Greece', amount: '$3,500' },
  { name: 'Thabo Mokoena', country: 'South Africa', amount: '$10,000' },
  { name: 'Hannah Fischer', country: 'Austria', amount: '$2,000' },
  { name: 'Emre Yilmaz', country: 'Turkey', amount: '$5,000' },
  { name: 'Lucia Fernandez', country: 'Argentina', amount: '$7,000' },
  { name: 'Daniel Novak', country: 'Czechia', amount: '$10,000' },
  { name: 'Aaliyah Brooks', country: 'United States', amount: '$30,000' },
  { name: 'Kofi Boateng', country: 'Ghana', amount: '$5,000' },
  { name: 'Mikkel Jensen', country: 'Denmark', amount: '$3,500' },
  { name: 'Noor Al-Hashimi', country: 'Jordan', amount: '$15,000' },
  { name: 'Claire Laurent', country: 'Belgium', amount: '$7,000' },
  { name: 'Marco Bianchi', country: 'Switzerland', amount: '$20,000' },
  { name: 'Siti Nurhaliza', country: 'Malaysia', amount: '$5,000' },
  { name: 'Tunde Adeyemi', country: 'Nigeria', amount: '$10,000' },
  { name: 'Ananya Sharma', country: 'India', amount: '$3,500' },
  { name: 'Ethan MacLeod', country: 'Scotland', amount: '$7,000' },
  { name: 'Valeria Cruz', country: 'Peru', amount: '$5,000' },
  { name: 'Piotr Kowalski', country: 'Poland', amount: '$15,000' },
  { name: 'Rina Sato', country: 'Japan', amount: '$10,000' },
  { name: 'Omar El-Sayed', country: 'Egypt', amount: '$2,000' },
  { name: 'Freja Holm', country: 'Sweden', amount: '$7,000' },
  { name: 'Santiago Herrera', country: 'Chile', amount: '$25,000' },
  { name: 'Maya Lin', country: 'Taiwan', amount: '$10,000' },
  { name: 'Chidi Nwosu', country: 'Nigeria', amount: '$5,000' },
  { name: 'Klara Horvat', country: 'Croatia', amount: '$3,500' },
  { name: 'Benoit Moreau', country: 'France', amount: '$15,000' },
  { name: 'Leila Haddad', country: 'Lebanon', amount: '$7,000' },
  { name: 'Jonas Vestergaard', country: 'Norway', amount: '$10,000' },
  { name: 'Beatriz Almeida', country: 'Brazil', amount: '$5,000' },
  { name: 'Samuel Kiprop', country: 'Kenya', amount: '$3,500' },
  { name: 'Tessa Van Dijk', country: 'Netherlands', amount: '$20,000' },
  { name: 'Darius Varga', country: 'Hungary', amount: '$7,000' },
  { name: 'Yuna Park', country: 'South Korea', amount: '$10,000' },
  { name: 'Hassan Raza', country: 'Pakistan', amount: '$5,000' },
  { name: 'Bianca Popescu', country: 'Romania', amount: '$3,500' },
  { name: 'Owen Gallagher', country: 'Ireland', amount: '$15,000' },
  { name: 'Nadia Benali', country: 'Tunisia', amount: '$7,000' },
  { name: 'Victor Mendoza', country: 'Ecuador', amount: '$10,000' },
  { name: 'Katrina Lind', country: 'Finland', amount: '$2,000' },
  { name: 'Ibrahim Konate', country: 'Ivory Coast', amount: '$5,000' },
  { name: 'Sofia Morales', country: 'Colombia', amount: '$7,000' },
  { name: 'Andrei Ivanov', country: 'Estonia', amount: '$15,000' },
  { name: 'Grace Mwangi', country: 'Kenya', amount: '$10,000' },
  { name: 'Felipe Oliveira', country: 'Portugal', amount: '$3,500' },
  { name: 'Amina Bello', country: 'Nigeria', amount: '$25,000' },
  { name: 'Henrik Solberg', country: 'Norway', amount: '$5,000' },
  { name: 'Jasmine Nguyen', country: 'Vietnam', amount: '$7,000' },
  { name: 'Carlos Mendoza', country: 'Panama', amount: '$10,000' },
  { name: 'Mireille Laurent', country: 'France', amount: '$3,500' },
  { name: 'Rohan Mehta', country: 'India', amount: '$20,000' },
  { name: 'Tatiana Kovalenko', country: 'Ukraine', amount: '$5,000' },
  { name: 'khalid Al-Zahrani', country: 'Saudi Arabia', amount: '$30,000' },
  { name: 'Nia Williams', country: 'Wales', amount: '$7,000' },
  { name: 'Pedro Castillo', country: 'Peru', amount: '$3,500' },
  { name: 'Sana Mir', country: 'Pakistan', amount: '$10,000' },
  { name: 'Julian Becker', country: 'Germany', amount: '$5,000' },
  { name: 'Zoe Papadakis', country: 'Greece', amount: '$15,000' },
  { name: 'Kagiso Maseko', country: 'Botswana', amount: '$7,000' },
  { name: 'Helena Silva', country: 'Brazil', amount: '$10,000' },
  { name: 'Derrick Thompson', country: 'Jamaica', amount: '$3,500' },
  { name: 'Aiko Kobayashi', country: 'Japan', amount: '$5,000' },
  { name: 'Roman Kaczmarek', country: 'Poland', amount: '$7,000' },
  { name: 'Farah Al-Jazeera', country: 'Qatar', amount: '$20,000' },
  { name: 'Ines Garcia', country: 'Spain', amount: '$10,000' },
  { name: 'Kwabena Owusu', country: 'Ghana', amount: '$3,500' },
  { name: 'Nadine Richter', country: 'Switzerland', amount: '$15,000' },
  { name: 'Caleb Fraser', country: 'Australia', amount: '$5,000' },
  { name: 'Malik Diop', country: 'Senegal', amount: '$7,000' },
];

function buildGlobalPool(): DemoActivityRecord[] {
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  return GLOBAL_TESTIMONIAL_PROFILES.map((p, idx) => {
    const clean = p.name.replace(/[^A-Za-z0-9]/g, '');
    const prefix = clean.slice(0, Math.min(6, Math.max(3, clean.length))) || 'Client';
    return {
      id: 1000 + idx,
      clientName: p.name,
      cashTag: `$${prefix}***`,
      avatarUrl: AVATAR_POOL[idx % AVATAR_POOL.length],
      message: `${p.name} (${p.country}) just withdrew ${p.amount} from their account.`,
      activityDate: today,
      active: true,
      sortOrder: idx,
      updatedAt: now,
    };
  });
}

function readWeeklySeenNames(): Record<string, number> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(SEEN_NAMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const cutoff = Date.now() - SEVEN_DAYS_MS;
    const pruned: Record<string, number> = {};
    for (const [key, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && ts > cutoff) {
        pruned[key] = ts;
      }
    }
    return pruned;
  } catch {
    return {};
  }
}

function markNameSeenThisWeek(name: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const seen = readWeeklySeenNames();
    seen[name.trim().toLowerCase()] = Date.now();
    window.localStorage.setItem(SEEN_NAMES_STORAGE_KEY, JSON.stringify(seen));
  } catch {
    // ignore quota errors
  }
}

function pickNextWeeklyUniqueDemo(pool: DemoActivityRecord[], currentName?: string): DemoActivityRecord {
  const seen = readWeeklySeenNames();
  const available = pool.filter((item) => {
    const key = item.clientName.trim().toLowerCase();
    return !seen[key] && key !== (currentName || '').trim().toLowerCase();
  });

  if (available.length > 0) {
    const picked = available[Math.floor(Math.random() * available.length)];
    markNameSeenThisWeek(picked.clientName);
    return picked;
  }

  // Only reached if every name in the 100+ pool has been exhausted inside 7 days:
  // pick the oldest-seen item so it still maximizes spacing without crashing.
  const sortedByOldest = [...pool].sort((a, b) => {
    const tsA = seen[a.clientName.trim().toLowerCase()] || 0;
    const tsB = seen[b.clientName.trim().toLowerCase()] || 0;
    return tsA - tsB;
  });
  const picked = sortedByOldest[0] || pool[0];
  if (picked) markNameSeenThisWeek(picked.clientName);
  return picked;
}

function formatIncompleteCashtag(cashTag?: string, clientName?: string): string {
  const raw = (cashTag || '').trim();
  if (raw) {
    const withDollar = raw.startsWith('$') ? raw : `$${raw}`;
    if (withDollar.includes('*') || withDollar.includes('•')) {
      return withDollar;
    }
    const body = withDollar.slice(1);
    const visible = body.slice(0, Math.min(6, Math.max(3, Math.ceil(body.length / 2))));
    return `$${visible}***`;
  }
  const cleanName = (clientName || 'Client').replace(/[^A-Za-z0-9]/g, '');
  const prefix = cleanName.slice(0, Math.min(6, Math.max(3, cleanName.length))) || 'User';
  return `$${prefix}***`;
}

interface DemoActivityPopupProps {
  bottomOffsetClass?: string;
  refreshKey?: number;
}

export function DemoActivityPopup({
  bottomOffsetClass = 'bottom-4',
  refreshKey = 0,
}: DemoActivityPopupProps) {
  const [pool, setPool] = useState<DemoActivityRecord[]>(() => buildGlobalPool());
  const [activeDemo, setActiveDemo] = useState<DemoActivityRecord>(() => pickNextWeeklyUniqueDemo(buildGlobalPool()));
  const [rotationCount, setRotationCount] = useState(0);
  const [demoDismissed, setDemoDismissed] = useState(false);

  const loadDemoActivities = useCallback(async () => {
    const globalPool = buildGlobalPool();
    try {
      const res = await apiRequest<{ activities: DemoActivityRecord[] }>('/api/public/demo-activities');
      if (res.activities && res.activities.length > 0) {
        const merged = [...res.activities];
        const existingNames = new Set(res.activities.map((a) => a.clientName.trim().toLowerCase()));
        for (const gp of globalPool) {
          if (!existingNames.has(gp.clientName.trim().toLowerCase())) {
            merged.push(gp);
          }
        }
        setPool(merged);
        return;
      }
    } catch {
      // Keep global pool
    }
    setPool(globalPool);
  }, []);

  useEffect(() => {
    void loadDemoActivities();
  }, [loadDemoActivities, refreshKey]);

  useEffect(() => {
    const handleStaticSync = () => {
      void loadDemoActivities();
    };
    window.addEventListener('cash:static-sync', handleStaticSync);
    return () => {
      window.removeEventListener('cash:static-sync', handleStaticSync);
    };
  }, [loadDemoActivities]);

  useEffect(() => {
    if (demoDismissed) return;
    const timer = window.setInterval(() => {
      setActiveDemo((prev) => pickNextWeeklyUniqueDemo(pool, prev?.clientName));
      setRotationCount((c) => c + 1);
      void loadDemoActivities();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [demoDismissed, pool, loadDemoActivities]);

  return (
    <AnimatePresence mode="wait">
      {!demoDismissed && activeDemo && (
        <motion.div
          key={`${activeDemo.id}-${rotationCount}`}
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.28 }}
          className={`fixed ${bottomOffsetClass} right-4 left-4 sm:left-auto sm:w-96 z-20 rounded-2xl bg-white/95 dark:bg-[#0A0A0A]/95 backdrop-blur-md border border-neutral-200 dark:border-[#222222] shadow-2xl p-3.5 flex items-center gap-3.5`}
          role="status"
          aria-live="polite"
        >
          <div className="relative w-11 h-11 rounded-xl overflow-hidden bg-[#00D632]/15 border border-[#00D632]/30 shrink-0">
            <img
              src={activeDemo.avatarUrl}
              alt={activeDemo.clientName}
              referrerPolicy="no-referrer"
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.dataset.fallbackApplied) {
                  img.dataset.fallbackApplied = '1';
                  img.src = AVATAR_POOL[0];
                }
              }}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-mono text-neutral-500 dark:text-[#A1A1A1] truncate">
              Verified withdrawal · {activeDemo.activityDate}
            </p>
            <p className="text-xs font-medium leading-snug text-neutral-900 dark:text-[#F5F5F5] mt-0.5 break-words">
              {activeDemo.message}
            </p>
            <p className="text-[11px] font-mono text-neutral-600 dark:text-[#A1A1A1] mt-1 truncate">
              Cashtag:{' '}
              <span className="font-semibold text-[#009924] dark:text-[#00D632]">
                {formatIncompleteCashtag(activeDemo.cashTag, activeDemo.clientName)}
              </span>{' '}
              · Acct ••••
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDemoDismissed(true)}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 dark:text-[#A1A1A1] dark:hover:text-white transition-colors shrink-0 cursor-pointer"
            aria-label="Dismiss testimonial popup"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
