import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { DemoActivityRecord } from '../shared/types';
import { apiRequest } from '../lib/api';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const SEEN_NAMES_STORAGE_KEY = 'cash_weekly_demo_names_v2';

const AVATAR_POOL = [
  '/src/assets/images/demo_client_david_1796140184345.jpg',
  '/src/assets/images/demo_client_sarah_1796140185469.jpg',
  '/src/assets/images/demo_client_michael_1796140186893.jpg',
  '/src/assets/images/demo_client_james_1796140185970.jpg',
];

interface TestimonialProfile {
  name: string;
  country: string;
  amount: string;
  method: 'cash_app' | 'bitcoin';
  maskedTag: string;
}

// Cash App testimonials are exclusively from clients in the United States.
// Bitcoin testimonials include clients from any country worldwide.
const GLOBAL_TESTIMONIAL_PROFILES: TestimonialProfile[] = [
  // USA Cash App Clients
  { name: 'David Johnson', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$DavidJ***' },
  { name: 'Sarah Williams', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$SarahW***' },
  { name: 'Michael Brown', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$MichB***' },
  { name: 'James Wilson', country: 'United States', amount: '$2,800', method: 'cash_app', maskedTag: '$JamesW***' },
  { name: 'Aaliyah Brooks', country: 'United States', amount: '$30,000', method: 'cash_app', maskedTag: '$AaliyB***' },
  { name: 'Marcus Thompson', country: 'United States', amount: '$10,000', method: 'cash_app', maskedTag: '$MarcuT***' },
  { name: 'Emily Robinson', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$EmilyR***' },
  { name: 'Tyler Mitchell', country: 'United States', amount: '$15,000', method: 'cash_app', maskedTag: '$TylerM***' },
  { name: 'Hannah Green', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$HannaG***' },
  { name: 'Jordan Parker', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$JordaP***' },
  { name: 'Madison King', country: 'United States', amount: '$20,000', method: 'cash_app', maskedTag: '$MadisK***' },
  { name: 'Brandon Lewis', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$BrandL***' },
  { name: 'Ashley Carter', country: 'United States', amount: '$2,000', method: 'cash_app', maskedTag: '$AshleC***' },
  { name: 'Derrick Harris', country: 'United States', amount: '$25,000', method: 'cash_app', maskedTag: '$DerriH***' },
  { name: 'Brianna Adams', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$BrianA***' },
  { name: 'Kevin Turner', country: 'United States', amount: '$10,000', method: 'cash_app', maskedTag: '$KevinT***' },
  { name: 'Destiny Walker', country: 'United States', amount: '$15,000', method: 'cash_app', maskedTag: '$DestiW***' },
  { name: 'Caleb Foster', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$CalebF***' },
  { name: 'Kayla Nelson', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$KaylaN***' },
  { name: 'Trevor Bennett', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$TrevoB***' },
  { name: 'Jasmine Wright', country: 'United States', amount: '$10,000', method: 'cash_app', maskedTag: '$JasmiW***' },
  { name: 'Austin Hayes', country: 'United States', amount: '$20,000', method: 'cash_app', maskedTag: '$AustiH***' },
  { name: 'Lauren Phillips', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$LaureP***' },
  { name: 'Isaiah Collins', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$IsaiaC***' },
  { name: 'Savannah Reed', country: 'United States', amount: '$15,000', method: 'cash_app', maskedTag: '$SavanR***' },
  { name: 'CameronPrice', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$CamerP***' },
  { name: 'Morgan Bryant', country: 'United States', amount: '$2,000', method: 'cash_app', maskedTag: '$MorgaB***' },
  { name: 'Malik Jenkins', country: 'United States', amount: '$25,000', method: 'cash_app', maskedTag: '$MalikJ***' },
  { name: 'Sydney Powell', country: 'United States', amount: '$10,000', method: 'cash_app', maskedTag: '$SydneP***' },
  { name: 'Nathan Perry', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$NathaP***' },
  { name: 'Brielle Howard', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$BrielH***' },
  { name: 'Devin Ross', country: 'United States', amount: '$15,000', method: 'cash_app', maskedTag: '$DevinR***' },
  { name: 'Chloe Simmons', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$ChloeS***' },
  { name: 'Logan Griffin', country: 'United States', amount: '$10,000', method: 'cash_app', maskedTag: '$LoganG***' },
  { name: 'Taylor Coleman', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$TayloC***' },
  { name: 'Elijah Ward', country: 'United States', amount: '$30,000', method: 'cash_app', maskedTag: '$ElijaW***' },
  { name: 'Sierra Murphy', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$SierrM***' },
  { name: 'Andre Washington', country: 'United States', amount: '$20,000', method: 'cash_app', maskedTag: '$AndreW***' },
  { name: 'Haley Rogers', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$HaleyR***' },
  { name: 'Xavier Bell', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$XavieB***' },
  { name: 'Brooke Richardson', country: 'United States', amount: '$10,000', method: 'cash_app', maskedTag: '$BrookR***' },
  { name: 'Dante Cooper', country: 'United States', amount: '$15,000', method: 'cash_app', maskedTag: '$DanteC***' },
  { name: 'Victoria Cox', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$VictoC***' },
  { name: 'Hunter Bailey', country: 'United States', amount: '$2,000', method: 'cash_app', maskedTag: '$HunteB***' },
  { name: 'Maya Rivera', country: 'United States', amount: '$25,000', method: 'cash_app', maskedTag: '$MayaR***' },
  { name: 'Garrett Long', country: 'United States', amount: '$5,000', method: 'cash_app', maskedTag: '$GarreL***' },
  { name: 'Kendra Sanders', country: 'United States', amount: '$7,000', method: 'cash_app', maskedTag: '$KendrS***' },
  { name: 'Blake Hughes', country: 'United States', amount: '$10,000', method: 'cash_app', maskedTag: '$BlakeH***' },
  { name: 'Paige Patterson', country: 'United States', amount: '$3,500', method: 'cash_app', maskedTag: '$PaigeP***' },
  { name: 'Damon Flores', country: 'United States', amount: '$15,000', method: 'cash_app', maskedTag: '$DamonF***' },

  // Global Bitcoin Clients (Any Country)
  { name: 'Mateo Alvarez', country: 'Spain', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q4a***' },
  { name: 'Yuki Takahashi', country: 'Japan', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q9k***' },
  { name: 'Amara Okafor', country: 'Nigeria', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q7m***' },
  { name: 'Liam O’Connor', country: 'Ireland', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q2n***' },
  { name: 'Priya Nair', country: 'India', amount: '$20,000', method: 'bitcoin', maskedTag: 'bc1q8p***' },
  { name: 'Lars Lindqvist', country: 'Sweden', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q3r***' },
  { name: 'Sofia Rossi', country: 'Italy', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q5t***' },
  { name: 'Tariq Al-Mansoor', country: 'UAE', amount: '$25,000', method: 'bitcoin', maskedTag: 'bc1q6v***' },
  { name: 'Chloe Dubois', country: 'France', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q1w***' },
  { name: 'Diego Morales', country: 'Mexico', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q9x***' },
  { name: 'Nadia Hassan', country: 'Egypt', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q4z***' },
  { name: 'Henrik Nielsen', country: 'Denmark', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q7c***' },
  { name: 'Mei-Ling Chen', country: 'Singapore', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q2d***' },
  { name: 'Gabriel Santos', country: 'Brazil', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q8f***' },
  { name: 'Kwame Mensah', country: 'Ghana', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q3g***' },
  { name: 'Elena Petrova', country: 'Bulgaria', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q5h***' },
  { name: 'Noah Van Der Berg', country: 'Netherlands', amount: '$20,000', method: 'bitcoin', maskedTag: 'bc1q6j***' },
  { name: 'Amina Diallo', country: 'Senegal', amount: '$2,000', method: 'bitcoin', maskedTag: 'bc1q1k***' },
  { name: 'Lucas Weber', country: 'Germany', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q9m***' },
  { name: 'Hana Kim', country: 'South Korea', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q4n***' },
  { name: 'Rafael Costa', country: 'Portugal', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q7p***' },
  { name: 'Zainab Farah', country: 'Kenya', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q2q***' },
  { name: 'Oliver Campbell', country: 'New Zealand', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q8r***' },
  { name: 'Camila Rojas', country: 'Colombia', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q3s***' },
  { name: 'Soren Bakke', country: 'Norway', amount: '$25,000', method: 'bitcoin', maskedTag: 'bc1q5u***' },
  { name: 'Fatima Zahra', country: 'Morocco', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q6w***' },
  { name: 'Arjun Patel', country: 'India', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q1y***' },
  { name: 'Isabelle Tremblay', country: 'Canada', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q9z***' },
  { name: 'Nikos Papadopoulos', country: 'Greece', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q4b***' },
  { name: 'Thabo Mokoena', country: 'South Africa', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q7d***' },
  { name: 'Hannah Fischer', country: 'Austria', amount: '$2,000', method: 'bitcoin', maskedTag: 'bc1q2f***' },
  { name: 'Emre Yilmaz', country: 'Turkey', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q8g***' },
  { name: 'Lucia Fernandez', country: 'Argentina', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q3h***' },
  { name: 'Daniel Novak', country: 'Czechia', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q5j***' },
  { name: 'Kofi Boateng', country: 'Ghana', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q6k***' },
  { name: 'Mikkel Jensen', country: 'Denmark', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q1l***' },
  { name: 'Noor Al-Hashimi', country: 'Jordan', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q9n***' },
  { name: 'Claire Laurent', country: 'Belgium', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q4p***' },
  { name: 'Marco Bianchi', country: 'Switzerland', amount: '$20,000', method: 'bitcoin', maskedTag: 'bc1q7r***' },
  { name: 'Siti Nurhaliza', country: 'Malaysia', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q2s***' },
  { name: 'Tunde Adeyemi', country: 'Nigeria', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q8t***' },
  { name: 'Ethan MacLeod', country: 'United Kingdom', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q3v***' },
  { name: 'Valeria Cruz', country: 'Peru', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q5w***' },
  { name: 'Piotr Kowalski', country: 'Poland', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q6x***' },
  { name: 'Rina Sato', country: 'Japan', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q1z***' },
  { name: 'Omar El-Sayed', country: 'Egypt', amount: '$2,000', method: 'bitcoin', maskedTag: 'bc1q9b***' },
  { name: 'Freja Holm', country: 'Sweden', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q4c***' },
  { name: 'Santiago Herrera', country: 'Chile', amount: '$25,000', method: 'bitcoin', maskedTag: 'bc1q7e***' },
  { name: 'Maya Lin', country: 'Taiwan', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q2g***' },
  { name: 'Klara Horvat', country: 'Croatia', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q8h***' },
  { name: 'Benoit Moreau', country: 'France', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q3j***' },
  { name: 'Leila Haddad', country: 'Lebanon', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q5k***' },
  { name: 'Jonas Vestergaard', country: 'Norway', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q6m***' },
  { name: 'Beatriz Almeida', country: 'Brazil', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q1n***' },
  { name: 'Samuel Kiprop', country: 'Kenya', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q9p***' },
  { name: 'Tessa Van Dijk', country: 'Netherlands', amount: '$20,000', method: 'bitcoin', maskedTag: 'bc1q4q***' },
  { name: 'Yuna Park', country: 'South Korea', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q7s***' },
  { name: 'Hassan Raza', country: 'Pakistan', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q2u***' },
  { name: 'Owen Gallagher', country: 'Ireland', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q8w***' },
  { name: 'Victor Mendoza', country: 'Ecuador', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q3y***' },
  { name: 'Katrina Lind', country: 'Finland', amount: '$2,000', method: 'bitcoin', maskedTag: 'bc1q5a***' },
  { name: 'Grace Mwangi', country: 'Kenya', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q6c***' },
  { name: 'Felipe Oliveira', country: 'Portugal', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q1e***' },
  { name: 'Jasmine Nguyen', country: 'Vietnam', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q9g***' },
  { name: 'Rohan Mehta', country: 'India', amount: '$20,000', method: 'bitcoin', maskedTag: 'bc1q4i***' },
  { name: 'Khalid Al-Zahrani', country: 'Saudi Arabia', amount: '$30,000', method: 'bitcoin', maskedTag: 'bc1q7k***' },
  { name: 'Julian Becker', country: 'Germany', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q2m***' },
  { name: 'Zoe Papadakis', country: 'Greece', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q8p***' },
  { name: 'Helena Silva', country: 'Brazil', amount: '$10,000', method: 'bitcoin', maskedTag: 'bc1q3r***' },
  { name: 'Derrick Thompson', country: 'Jamaica', amount: '$3,500', method: 'bitcoin', maskedTag: 'bc1q5t***' },
  { name: 'Aiko Kobayashi', country: 'Japan', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q6v***' },
  { name: 'Nadine Richter', country: 'Switzerland', amount: '$15,000', method: 'bitcoin', maskedTag: 'bc1q1x***' },
  { name: 'Liam Fraser', country: 'Australia', amount: '$5,000', method: 'bitcoin', maskedTag: 'bc1q9z***' },
  { name: 'Malik Diop', country: 'Senegal', amount: '$7,000', method: 'bitcoin', maskedTag: 'bc1q4d***' },
];

function buildGlobalPool(): DemoActivityRecord[] {
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  return GLOBAL_TESTIMONIAL_PROFILES.map((p, idx) => {
    const cleanName = p.name.replace(/([a-z])([A-Z])/g, '$1 $2');
    const isBitcoin = p.method === 'bitcoin';
    return {
      id: 1000 + idx,
      clientName: cleanName,
      cashTag: isBitcoin ? `BTC:${p.maskedTag}` : p.maskedTag,
      avatarUrl: AVATAR_POOL[idx % AVATAR_POOL.length],
      message: isBitcoin
        ? `${cleanName} (${p.country}) just withdrew ${p.amount} via Bitcoin.`
        : `${cleanName} (United States) just withdrew ${p.amount} via Cash App.`,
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

  const sortedByOldest = [...pool].sort((a, b) => {
    const tsA = seen[a.clientName.trim().toLowerCase()] || 0;
    const tsB = seen[b.clientName.trim().toLowerCase()] || 0;
    return tsA - tsB;
  });
  const picked = sortedByOldest[0] || pool[0];
  if (picked) markNameSeenThisWeek(picked.clientName);
  return picked;
}

function detectTestimonialMethod(item: DemoActivityRecord): 'bitcoin' | 'cash_app' {
  const tag = (item.cashTag || '').trim();
  const msg = (item.message || '').trim();
  if (
    /^btc:/i.test(tag) ||
    /^bc1/i.test(tag) ||
    /^[13][a-km-zA-HJ-NP-Z1-9]{4,}/.test(tag) ||
    /\b(bitcoin|btc)\b/i.test(msg)
  ) {
    return 'bitcoin';
  }
  return 'cash_app';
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

function formatIncompleteBitcoinTag(cashTag?: string): string {
  const raw = (cashTag || '').trim().replace(/^btc:/i, '').trim();
  if (raw) {
    if (raw.includes('*') || raw.includes('•')) return raw;
    const visible = raw.slice(0, Math.min(6, Math.max(4, Math.ceil(raw.length / 2))));
    return `${visible}***`;
  }
  return 'bc1q•••***';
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

  const method = activeDemo ? detectTestimonialMethod(activeDemo) : 'cash_app';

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
              {method === 'bitcoin'
                ? `Verified Bitcoin payout · ${activeDemo.activityDate}`
                : `Verified Cash App payout · USA · ${activeDemo.activityDate}`}
            </p>
            <p className="text-xs font-medium leading-snug text-neutral-900 dark:text-[#F5F5F5] mt-0.5 break-words">
              {activeDemo.message}
            </p>
            <p className="text-[11px] font-mono text-neutral-600 dark:text-[#A1A1A1] mt-1 truncate">
              {method === 'bitcoin' ? (
                <>
                  Bitcoin Wallet:{' '}
                  <span className="font-semibold text-[#009924] dark:text-[#00D632]">
                    {formatIncompleteBitcoinTag(activeDemo.cashTag)}
                  </span>{' '}
                  · Global
                </>
              ) : (
                <>
                  Cash App (USA):{' '}
                  <span className="font-semibold text-[#009924] dark:text-[#00D632]">
                    {formatIncompleteCashtag(activeDemo.cashTag, activeDemo.clientName)}
                  </span>{' '}
                  · Acct ••••
                </>
              )}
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
