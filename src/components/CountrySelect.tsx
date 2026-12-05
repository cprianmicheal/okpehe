import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { COUNTRIES, type CountryOption } from '../shared/countries';
import { CountryFlag } from './CountryFlag';

interface CountrySelectProps {
  value: string; // country code (e.g. 'US') or country name
  onChange: (country: CountryOption) => void;
  matchBy?: 'code' | 'name';
}

export function CountrySelect({ value, onChange, matchBy = 'code' }: CountrySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selected = useMemo(() => {
    const found = COUNTRIES.find((c) =>
      matchBy === 'code' ? c.code === value : c.name.toLowerCase() === value.toLowerCase()
    );
    return found || COUNTRIES[0];
  }, [value, matchBy]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-[#151515] border border-neutral-300 dark:border-[#222222] text-sm text-neutral-950 dark:text-white flex items-center justify-between gap-3 focus:outline-none focus:border-[#00D632] cursor-pointer"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <CountryFlag country={selected.code} size="md" />
          <span className="truncate font-medium">{selected.name}</span>
          <span className="text-xs font-mono text-neutral-500 dark:text-[#A1A1A1] shrink-0">
            ({selected.dialCode})
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 text-neutral-500 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl bg-white dark:bg-[#121212] border border-neutral-200 dark:border-[#2A2A2A] shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-neutral-200 dark:border-[#222222]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search country or dialing code..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-neutral-50 dark:bg-[#1A1A1A] border border-neutral-200 dark:border-[#262626] text-xs text-neutral-950 dark:text-white focus:outline-none focus:border-[#00D632]"
              />
            </div>
          </div>

          <ul role="listbox" className="max-h-56 overflow-y-auto divide-y divide-neutral-100 dark:divide-[#1C1C1C]">
            {filtered.length === 0 ? (
              <li className="px-3.5 py-4 text-center text-xs text-neutral-500">No countries found.</li>
            ) : (
              filtered.map((country) => {
                const isSelected = country.code === selected.code;
                return (
                  <li key={country.code}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(country);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#00D632]/15 text-[#009924] dark:text-[#00D632] font-semibold'
                          : 'text-neutral-900 dark:text-white hover:bg-neutral-50 dark:hover:bg-[#1B1B1B]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <CountryFlag country={country.code} size="sm" />
                        <span className="truncate">{country.name}</span>
                      </span>
                      <span className="font-mono text-neutral-500 dark:text-[#A1A1A1] shrink-0">
                        {country.dialCode}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
