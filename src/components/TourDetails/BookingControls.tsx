import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { PricingTier, TourPackage } from '../../types';
import { cn } from '../../lib/utils';

export function toLocalYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function getLocalTodayYMD(): string {
  return toLocalYMD(new Date());
}

export function getLocalTomorrowYMD(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return toLocalYMD(d);
}

export function parseLocalYMD(ymd: string): Date | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatReadableDate(ymd: string): string {
  const d = parseLocalYMD(ymd);
  if (!d) return 'Select date';
  const today = getLocalTodayYMD();
  const tomorrow = getLocalTomorrowYMD();
  const shortMonthDay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (ymd === today) return `Today, ${shortMonthDay}`;
  if (ymd === tomorrow) return `Tomorrow, ${shortMonthDay}`;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatParticipantSummary(adults: number, children: number): string {
  const safeAdults = Math.max(1, Number(adults) || 1);
  const safeChildren = Math.max(0, Number(children) || 0);
  const adultPart = `${safeAdults} ${safeAdults === 1 ? 'Adult' : 'Adults'}`;
  if (safeChildren === 0) return adultPart;
  const childPart = `${safeChildren} ${safeChildren === 1 ? 'Child' : 'Children'}`;
  return `${adultPart}, ${childPart}`;
}

export function getTimePeriodLabel(slot: string): string {
  const trimmed = String(slot || '').trim();
  const match = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return 'Start time';
  let hour = Number(match[1]);
  const meridiem = (match[3] || '').toLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  if (hour < 8) return 'Early';
  if (hour < 12) return 'Morning';
  if (hour < 14) return 'Midday';
  if (hour < 17) return 'Afternoon';
  return 'Evening';
}

export interface TieredQuoteResult {
  adultRate: number;
  childRate: number;
  total: number;
  adultTierIndex: number;
  childTierIndex: number;
  lowestMinParticipants: number;
  meetsMinimum: boolean;
  sortedTiers: PricingTier[];
}

export function calculateTieredPackageQuote(
  pkg: TourPackage | null | undefined,
  adults: number,
  children: number,
  fallbackPrice: number
): TieredQuoteResult {
  const safeAdults = Math.max(1, Number(adults) || 1);
  const safeChildren = Math.max(0, Number(children) || 0);
  const rawTiers = Array.isArray(pkg?.tiers)
    ? pkg!.tiers.filter((t) => t && Number.isFinite(Number(t.minParticipants)))
    : [];

  const sortedTiers: PricingTier[] =
    rawTiers.length > 0
      ? [...rawTiers].sort(
          (a, b) => (Number(a.minParticipants) || 1) - (Number(b.minParticipants) || 1)
        )
      : [
          {
            minParticipants: 1,
            maxParticipants: 99,
            adultPrice: fallbackPrice,
            childPrice: fallbackPrice,
          },
        ];

  const lowestMinParticipants = Math.max(1, Number(sortedTiers[0]?.minParticipants) || 1);
  const meetsMinimum = safeAdults + safeChildren >= lowestMinParticipants;

  const findTierIndex = (count: number) => {
    const exact = sortedTiers.findIndex((t) => {
      const min = Math.max(1, Number(t.minParticipants) || 1);
      const max = Math.max(min, Number(t.maxParticipants) || min);
      return count >= min && count <= max;
    });
    if (exact >= 0) return exact;
    return count < lowestMinParticipants ? 0 : sortedTiers.length - 1;
  };

  const adultTierIndex = findTierIndex(safeAdults);
  const childTierIndex = safeChildren > 0 ? findTierIndex(safeChildren) : adultTierIndex;

  const adultTier = sortedTiers[adultTierIndex];
  const childTier = sortedTiers[childTierIndex];

  const adultRate = Math.max(0, Number(adultTier?.adultPrice) || fallbackPrice || 0);
  const rawChildPrice = Number(childTier?.childPrice);
  const childRate =
    Number.isFinite(rawChildPrice) && rawChildPrice >= 0 ? rawChildPrice : adultRate;

  const total = Math.round((adultRate * safeAdults + childRate * safeChildren) * 100) / 100;

  return {
    adultRate,
    childRate,
    total,
    adultTierIndex,
    childTierIndex,
    lowestMinParticipants,
    meetsMinimum,
    sortedTiers,
  };
}

interface ModernDatePickerProps {
  value: string;
  onChange: (ymd: string) => void;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onAfterSelect?: () => void;
  label?: string;
  compact?: boolean;
  align?: 'left' | 'right';
  highlightPrompt?: boolean;
  className?: string;
}

export const ModernDatePicker: React.FC<ModernDatePickerProps> = ({
  value,
  onChange,
  isOpen: controlledOpen,
  onOpenChange,
  onAfterSelect,
  label = 'Date',
  compact = false,
  align = 'left',
  highlightPrompt = false,
  className,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const todayYMD = useMemo(() => getLocalTodayYMD(), []);

  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const parsed = parseLocalYMD(value);
    return parsed ? new Date(parsed.getFullYear(), parsed.getMonth(), 1) : new Date();
  });

  useEffect(() => {
    if (isOpen) {
      const parsed = parseLocalYMD(value);
      if (parsed) {
        setViewMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
      }
    }
  }, [isOpen, value]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const quickShortcuts = useMemo(() => {
    const now = new Date();
    return [1, 2, 3].map((offset) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      return {
        ymd: toLocalYMD(d),
        label:
          offset === 1
            ? 'Tomorrow'
            : d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' }),
      };
    });
  }, []);

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const now = new Date();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();
  const firstDayOffset = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const handlePickDate = (ymd: string) => {
    onChange(ymd);
    setOpen(false);
    if (onAfterSelect) {
      window.setTimeout(() => {
        onAfterSelect();
      }, 60);
    }
  };

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={cn(
          'w-full text-left rounded-xl border transition-all flex items-center justify-between gap-2.5 cursor-pointer bg-white',
          compact ? 'min-h-[46px] px-3 py-2' : 'min-h-[54px] px-3.5 py-2.5',
          isOpen || highlightPrompt
            ? 'border-[var(--theme-primary)] ring-2 ring-[var(--theme-primary)]/15'
            : 'border-neutral-200 hover:border-neutral-400'
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={cn(
              'rounded-lg flex items-center justify-center shrink-0 transition-colors bg-neutral-100',
              compact ? 'h-8 w-8' : 'h-9 w-9',
              isOpen || highlightPrompt ? 'text-[var(--theme-primary)]' : 'text-[var(--theme-ink)]'
            )}
          >
            <Calendar className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="block text-[11px] font-medium text-neutral-500 leading-tight">
              {label}
            </span>
            <span
              className={cn(
                'block text-sm font-semibold leading-snug truncate tabular-nums',
                value ? 'text-[var(--theme-ink)]' : 'text-neutral-500'
              )}
            >
              {value ? formatReadableDate(value) : 'Choose a date'}
            </span>
          </div>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-neutral-400 shrink-0 transition-transform duration-200',
            isOpen && 'rotate-180 text-[var(--theme-primary)]'
          )}
        />
      </button>

      <AnimatePresence>
        {isOpen && (
          <>
            {/* Mobile Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-[1px] sm:hidden"
            />
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.99 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              role="dialog"
              aria-label="Choose tour date"
              className={cn(
                'fixed inset-x-0 bottom-0 z-[121] rounded-t-3xl border-t border-neutral-200 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3.5 sm:absolute sm:inset-auto sm:top-[calc(100%+8px)] sm:z-[60] sm:w-[min(320px,calc(100vw-2rem))] sm:rounded-2xl sm:border sm:p-4 sm:shadow-[0_18px_46px_rgba(15,23,42,0.12)]',
                align === 'right' ? 'sm:right-0' : 'sm:left-0'
              )}
            >
              {/* Mobile Sheet Header */}
              <div className="flex items-center justify-between pb-2 border-b border-neutral-100 sm:hidden">
                <span className="text-sm font-bold text-[var(--theme-ink)]">Select tour date</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close calendar"
                  className="h-8 w-8 rounded-full bg-neutral-100 flex items-center justify-center text-[var(--theme-ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Quick Next-Day Shortcuts */}
              <div className="grid grid-cols-3 gap-1.5">
              {quickShortcuts.map((shortcut) => {
                const active = value === shortcut.ymd;
                return (
                  <button
                    key={shortcut.ymd}
                    type="button"
                    onClick={() => handlePickDate(shortcut.ymd)}
                    className={cn(
                      'min-h-[34px] px-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap tabular-nums cursor-pointer',
                      active
                        ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white'
                        : 'border-neutral-200 bg-white text-[var(--theme-ink)] hover:border-neutral-400 hover:bg-neutral-50'
                    )}
                  >
                    {shortcut.label}
                  </button>
                );
              })}
            </div>

            {/* Month Header */}
            <div className="flex items-center justify-between pt-0.5">
              <button
                type="button"
                disabled={isCurrentMonth}
                onClick={() => setViewMonth(new Date(year, month - 1, 1))}
                aria-label="Previous month"
                className="h-8 w-8 rounded-lg border border-neutral-200 flex items-center justify-center text-[var(--theme-ink)] hover:bg-neutral-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <span className="text-sm font-bold text-[var(--theme-ink)] tracking-tight">
                {viewMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
              </span>

              <button
                type="button"
                onClick={() => setViewMonth(new Date(year, month + 1, 1))}
                aria-label="Next month"
                className="h-8 w-8 rounded-lg border border-neutral-200 flex items-center justify-center text-[var(--theme-ink)] hover:bg-neutral-50 transition-colors cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Weekday Labels */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                <span
                  key={day}
                  className="text-[11px] font-medium text-neutral-400 py-1 select-none"
                >
                  {day}
                </span>
              ))}
            </div>

            {/* Day Grid */}
            <div className="grid grid-cols-7 gap-1 tabular-nums">
              {Array.from({ length: firstDayOffset }).map((_, i) => (
                <div key={`pad-${i}`} className="h-9" />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const dayNum = idx + 1;
                const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(
                  dayNum
                ).padStart(2, '0')}`;
                const isPast = ymd < todayYMD;
                const isSelected = value === ymd;
                const isToday = ymd === todayYMD;

                return (
                  <button
                    key={ymd}
                    type="button"
                    disabled={isPast}
                    onClick={() => handlePickDate(ymd)}
                    aria-label={formatReadableDate(ymd)}
                    aria-pressed={isSelected}
                    className={cn(
                      'relative h-9 w-full rounded-lg text-xs font-semibold flex items-center justify-center transition-all',
                      isPast && 'text-neutral-300 cursor-not-allowed',
                      !isPast &&
                        !isSelected &&
                        'text-[var(--theme-ink)] hover:bg-neutral-100 cursor-pointer',
                      isSelected &&
                        'bg-[var(--theme-primary)] text-white font-bold shadow-xs cursor-pointer',
                      isToday && !isSelected && 'ring-1 ring-inset ring-neutral-300 font-bold'
                    )}
                  >
                    {dayNum}
                    {isToday && !isSelected && (
                      <span
                        className="absolute bottom-1 h-1 w-1 rounded-full bg-[var(--theme-primary)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};

interface ModernParticipantPickerProps {
  adults: number;
  childrenCount: number;
  onChangeAdults: (count: number) => void;
  onChangeChildren: (count: number) => void;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  label?: string;
  compact?: boolean;
  align?: 'left' | 'right';
  onDone?: () => void;
  className?: string;
}

export const ModernParticipantPicker: React.FC<ModernParticipantPickerProps> = ({
  adults,
  childrenCount,
  onChangeAdults,
  onChangeChildren,
  isOpen: controlledOpen,
  onOpenChange,
  label = 'Participants',
  compact = false,
  align = 'left',
  onDone,
  className,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const totalGuests = Math.max(1, adults) + Math.max(0, childrenCount);

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={cn(
          'w-full text-left rounded-xl border transition-all flex items-center justify-between gap-2.5 cursor-pointer bg-white',
          compact ? 'min-h-[46px] px-3 py-2' : 'min-h-[54px] px-3.5 py-2.5',
          isOpen
            ? 'border-[var(--theme-primary)] ring-2 ring-[var(--theme-primary)]/15'
            : 'border-neutral-200 hover:border-neutral-400'
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={cn(
              'rounded-lg flex items-center justify-center shrink-0 transition-colors bg-neutral-100',
              compact ? 'h-8 w-8' : 'h-9 w-9',
              isOpen ? 'text-[var(--theme-primary)]' : 'text-[var(--theme-ink)]'
            )}
          >
            <Users className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="block text-[11px] font-medium text-neutral-500 leading-tight">
              {label}
            </span>
            <span className="block text-sm font-semibold text-[var(--theme-ink)] leading-snug truncate tabular-nums">
              {formatParticipantSummary(adults, childrenCount)}
            </span>
          </div>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-neutral-400 shrink-0 transition-transform duration-200',
            isOpen && 'rotate-180 text-[var(--theme-primary)]'
          )}
        />
      </button>

      <AnimatePresence>
        {isOpen && (
          <>
            {/* Mobile Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-[1px] sm:hidden"
            />
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.99 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              role="dialog"
              aria-label="Select participants"
              className={cn(
                'fixed inset-x-0 bottom-0 z-[121] rounded-t-3xl border-t border-neutral-200 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3 sm:absolute sm:inset-auto sm:top-[calc(100%+8px)] sm:z-[60] sm:w-[min(320px,calc(100vw-2rem))] sm:rounded-2xl sm:border sm:p-4 sm:shadow-[0_18px_46px_rgba(15,23,42,0.12)]',
                align === 'right' ? 'sm:right-0' : 'sm:left-0'
              )}
            >
              {/* Mobile Sheet Header */}
              <div className="flex items-center justify-between pb-2 border-b border-neutral-100 sm:hidden">
                <span className="text-sm font-bold text-[var(--theme-ink)]">Participants</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close participants selector"
                  className="h-8 w-8 rounded-full bg-neutral-100 flex items-center justify-center text-[var(--theme-ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Adult Row */}
              <div className="flex items-center justify-between gap-3 py-1">
              <div>
                <p className="text-sm font-semibold text-[var(--theme-ink)] leading-tight">Adult</p>
                <p className="text-xs text-neutral-500 mt-0.5">Age 12+</p>
              </div>
              <div className="inline-flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onChangeAdults(Math.max(1, adults - 1))}
                  disabled={adults <= 1}
                  aria-label="Decrease adults"
                  className="h-9 w-9 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-7 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                  {adults}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeAdults(Math.min(30, adults + 1))}
                  disabled={adults >= 30}
                  aria-label="Increase adults"
                  className="h-9 w-9 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="border-t border-neutral-100" />

            {/* Children Row */}
            <div className="flex items-center justify-between gap-3 py-1">
              <div>
                <p className="text-sm font-semibold text-[var(--theme-ink)] leading-tight">
                  Children
                </p>
                <p className="text-xs text-neutral-500 mt-0.5">Age 3–11</p>
              </div>
              <div className="inline-flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onChangeChildren(Math.max(0, childrenCount - 1))}
                  disabled={childrenCount <= 0}
                  aria-label="Decrease children"
                  className="h-9 w-9 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-7 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                  {childrenCount}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeChildren(Math.min(20, childrenCount + 1))}
                  disabled={childrenCount >= 20}
                  aria-label="Increase children"
                  className="h-9 w-9 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Popover Footer */}
            <div className="pt-2.5 border-t border-neutral-100 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-neutral-500 tabular-nums">
                Total: <strong className="text-[var(--theme-ink)]">{totalGuests}</strong>{' '}
                {totalGuests === 1 ? 'traveler' : 'travelers'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onDone?.();
                }}
                className="min-h-[36px] px-4 rounded-lg bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Done
              </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};

interface ModernTimePickerProps {
  slots: string[];
  value: string;
  onChange: (slot: string) => void;
  title?: string;
  subtitle?: string;
  className?: string;
}

export const ModernTimePicker: React.FC<ModernTimePickerProps> = ({
  slots,
  value,
  onChange,
  title = 'Select start time',
  subtitle,
  className,
}) => {
  if (!slots || slots.length === 0) return null;

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="h-4 w-4 text-neutral-500 shrink-0" />
          <span className="text-xs sm:text-sm font-bold text-[var(--theme-ink)]">{title}</span>
          {subtitle && (
            <span className="text-xs text-neutral-500 hidden sm:inline truncate">
              · {subtitle}
            </span>
          )}
        </div>
        {value && (
          <span className="text-xs font-semibold text-[var(--theme-primary-text,var(--theme-primary))] tabular-nums whitespace-nowrap">
            {value} · {getTimePeriodLabel(value)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
        {slots.map((slot) => {
          const isSelected = value === slot;
          const period = getTimePeriodLabel(slot);
          return (
            <button
              key={slot}
              type="button"
              onClick={() => onChange(slot)}
              aria-pressed={isSelected}
              className={cn(
                'relative min-h-[50px] px-3 py-2 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer bg-white',
                isSelected
                  ? 'border-2 border-[var(--theme-primary)] shadow-xs'
                  : 'border-neutral-200 hover:border-neutral-400 hover:bg-neutral-50'
              )}
            >
              <div className="min-w-0">
                <span
                  className={cn(
                    'block text-sm font-bold leading-tight tabular-nums whitespace-nowrap',
                    isSelected
                      ? 'text-[var(--theme-primary-text,var(--theme-primary))]'
                      : 'text-[var(--theme-ink)]'
                  )}
                >
                  {slot}
                </span>
                <span className="block text-[11px] leading-tight mt-0.5 text-neutral-500">
                  {period}
                </span>
              </div>
              <span
                className={cn(
                  'h-4 w-4 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                  isSelected
                    ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white'
                    : 'border-neutral-300 bg-white'
                )}
              >
                {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

interface AvailabilityPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  date: string;
  onChangeDate: (ymd: string) => void;
  adults: number;
  childrenCount: number;
  onChangeAdults: (count: number) => void;
  onChangeChildren: (count: number) => void;
  onComplete: () => void;
  initialStep?: 'date' | 'participants';
  confirmLabel?: string;
  helperText?: string;
}

export const AvailabilityPickerModal: React.FC<AvailabilityPickerModalProps> = ({
  isOpen,
  onClose,
  date,
  onChangeDate,
  adults,
  childrenCount,
  onChangeAdults,
  onChangeChildren,
  onComplete,
  initialStep = 'date',
  confirmLabel = 'Check availability',
  helperText,
}) => {
  const [step, setStep] = useState<'date' | 'participants'>(initialStep);
  const todayYMD = useMemo(() => getLocalTodayYMD(), []);
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const parsed = parseLocalYMD(date);
    return parsed ? new Date(parsed.getFullYear(), parsed.getMonth(), 1) : new Date();
  });

  useEffect(() => {
    if (!isOpen) return;
    setStep(initialStep);
    const parsed = parseLocalYMD(date);
    if (parsed) {
      setViewMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
    }
  }, [isOpen, initialStep]);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onEsc);
    };
  }, [isOpen, onClose]);

  const quickShortcuts = useMemo(() => {
    const now = new Date();
    return [1, 2, 3].map((offset) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      return {
        ymd: toLocalYMD(d),
        label:
          offset === 1
            ? 'Tomorrow'
            : d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' }),
      };
    });
  }, []);

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const now = new Date();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();
  const firstDayOffset = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalGuests = Math.max(1, adults) + Math.max(0, childrenCount);

  const handlePickDate = (ymd: string) => {
    onChangeDate(ymd);
    window.setTimeout(() => {
      setStep('participants');
    }, 90);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Choose tour date and participants"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 28 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
          >
            {/* Header + 2-Step Tabs */}
            <div className="px-5 pt-4 pb-3 border-b border-neutral-100 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[var(--theme-ink)]">
                    {step === 'date' ? 'Select tour date' : 'Select participants'}
                  </h3>
                  {helperText && (
                    <p className="text-xs text-neutral-500 mt-0.5">{helperText}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close date and participant selector"
                  className="h-8 w-8 rounded-full bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center text-[var(--theme-ink)] transition-colors cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Clean 2-Step Progress Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-neutral-100">
                <button
                  type="button"
                  onClick={() => setStep('date')}
                  className={cn(
                    'min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate',
                    step === 'date'
                      ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                      : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                  )}
                >
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{date ? formatReadableDate(date) : '1. Date'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep('participants')}
                  className={cn(
                    'min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate',
                    step === 'participants'
                      ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                      : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                  )}
                >
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {formatParticipantSummary(adults, childrenCount)}
                  </span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5">
              {step === 'date' ? (
                <div className="space-y-4">
                  {/* Quick Next-Day Shortcuts */}
                  <div className="grid grid-cols-3 gap-2">
                    {quickShortcuts.map((shortcut) => {
                      const active = date === shortcut.ymd;
                      return (
                        <button
                          key={shortcut.ymd}
                          type="button"
                          onClick={() => handlePickDate(shortcut.ymd)}
                          className={cn(
                            'min-h-[38px] px-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap tabular-nums cursor-pointer',
                            active
                              ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white'
                              : 'border-neutral-200 bg-white text-[var(--theme-ink)] hover:border-neutral-400 hover:bg-neutral-50'
                          )}
                        >
                          {shortcut.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Month Header */}
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      disabled={isCurrentMonth}
                      onClick={() => setViewMonth(new Date(year, month - 1, 1))}
                      aria-label="Previous month"
                      className="h-9 w-9 rounded-lg border border-neutral-200 flex items-center justify-center text-[var(--theme-ink)] hover:bg-neutral-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="text-sm font-bold text-[var(--theme-ink)]">
                      {viewMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewMonth(new Date(year, month + 1, 1))}
                      aria-label="Next month"
                      className="h-9 w-9 rounded-lg border border-neutral-200 flex items-center justify-center text-[var(--theme-ink)] hover:bg-neutral-50 transition-colors cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Weekday Labels */}
                  <div className="grid grid-cols-7 gap-1 text-center">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                      <span key={day} className="text-[11px] font-medium text-neutral-400 py-1">
                        {day}
                      </span>
                    ))}
                  </div>

                  {/* Day Grid */}
                  <div className="grid grid-cols-7 gap-1 tabular-nums">
                    {Array.from({ length: firstDayOffset }).map((_, i) => (
                      <div key={`pad-${i}`} className="h-10" />
                    ))}
                    {Array.from({ length: daysInMonth }).map((_, idx) => {
                      const dayNum = idx + 1;
                      const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(
                        dayNum
                      ).padStart(2, '0')}`;
                      const isPast = ymd < todayYMD;
                      const isSelected = date === ymd;
                      const isToday = ymd === todayYMD;

                      return (
                        <button
                          key={ymd}
                          type="button"
                          disabled={isPast}
                          onClick={() => handlePickDate(ymd)}
                          aria-label={formatReadableDate(ymd)}
                          aria-pressed={isSelected}
                          className={cn(
                            'relative h-10 w-full rounded-xl text-sm font-semibold flex items-center justify-center transition-all',
                            isPast && 'text-neutral-300 cursor-not-allowed',
                            !isPast &&
                              !isSelected &&
                              'text-[var(--theme-ink)] hover:bg-neutral-100 cursor-pointer',
                            isSelected &&
                              'bg-[var(--theme-primary)] text-white font-bold shadow-xs cursor-pointer',
                            isToday && !isSelected && 'ring-1 ring-inset ring-neutral-300 font-bold'
                          )}
                        >
                          {dayNum}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Adult Row */}
                  <div className="flex items-center justify-between gap-3 py-1">
                    <div>
                      <p className="text-sm font-semibold text-[var(--theme-ink)] leading-tight">
                        Adult
                      </p>
                      <p className="text-xs text-neutral-500 mt-0.5">Age 12+</p>
                    </div>
                    <div className="inline-flex items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onChangeAdults(Math.max(1, adults - 1))}
                        disabled={adults <= 1}
                        aria-label="Decrease adults"
                        className="h-10 w-10 rounded-xl border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-7 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                        {adults}
                      </span>
                      <button
                        type="button"
                        onClick={() => onChangeAdults(Math.min(30, adults + 1))}
                        disabled={adults >= 30}
                        aria-label="Increase adults"
                        className="h-10 w-10 rounded-xl border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-neutral-100" />

                  {/* Children Row */}
                  <div className="flex items-center justify-between gap-3 py-1">
                    <div>
                      <p className="text-sm font-semibold text-[var(--theme-ink)] leading-tight">
                        Children
                      </p>
                      <p className="text-xs text-neutral-500 mt-0.5">Age 3–11</p>
                    </div>
                    <div className="inline-flex items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onChangeChildren(Math.max(0, childrenCount - 1))}
                        disabled={childrenCount <= 0}
                        aria-label="Decrease children"
                        className="h-10 w-10 rounded-xl border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-7 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                        {childrenCount}
                      </span>
                      <button
                        type="button"
                        onClick={() => onChangeChildren(Math.min(20, childrenCount + 1))}
                        disabled={childrenCount >= 20}
                        aria-label="Increase children"
                        className="h-10 w-10 rounded-xl border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {!date && (
                    <button
                      type="button"
                      onClick={() => setStep('date')}
                      className="w-full rounded-xl border border-[var(--theme-primary)] bg-white px-3.5 py-2.5 text-xs font-semibold text-[var(--theme-primary-text,var(--theme-primary))] flex items-center justify-between cursor-pointer"
                    >
                      <span>Please pick a tour date first</span>
                      <span>Choose date →</span>
                    </button>
                  )}

                  <div className="pt-2 space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!date) {
                          setStep('date');
                          return;
                        }
                        onClose();
                        onComplete();
                      }}
                      className="w-full min-h-[48px] rounded-full bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white text-sm font-bold transition-colors cursor-pointer"
                    >
                      {date ? confirmLabel : 'Select date first'}
                    </button>
                    <p className="text-[11px] text-center text-neutral-500 tabular-nums">
                      {date ? `${formatReadableDate(date)} · ` : ''}
                      {totalGuests} {totalGuests === 1 ? 'traveler' : 'travelers'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
