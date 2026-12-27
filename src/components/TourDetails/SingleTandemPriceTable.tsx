import React from 'react';
import { SingleTandemPricing } from '../../types';
import { formatPersonRangeLabel, normalizeSingleTandemPricing } from '../../lib/pricingUtils';
import FormattedPrice from '../FormattedPrice';
import { cn } from '../../lib/utils';

interface SingleTandemPriceTableProps {
  config?: Partial<SingleTandemPricing> | null;
  activeTierIndex?: number;
  compact?: boolean;
  className?: string;
}

export default function SingleTandemPriceTable({
  config,
  activeTierIndex = -1,
  compact = false,
  className,
}: SingleTandemPriceTableProps) {
  const normalized = normalizeSingleTandemPricing(config);
  const tiers = normalized.tiers || [];

  if (tiers.length === 0 || (!normalized.singleEnabled && !normalized.tandemEnabled)) {
    return null;
  }

  const singleLabel = normalized.singleLabel || 'Single';
  const tandemLabel = normalized.tandemLabel || 'Tandem';

  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-neutral-200 bg-white',
        className
      )}
    >
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-neutral-50 border-b border-neutral-200">
            <th
              className={cn(
                'font-semibold text-neutral-600',
                compact ? 'px-2.5 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs'
              )}
            >
              No. of Persons
            </th>
            {normalized.singleEnabled && (
              <th
                className={cn(
                  'text-right font-semibold text-neutral-600',
                  compact ? 'px-2.5 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs'
                )}
              >
                {singleLabel}
                <span className="block font-normal text-[10px] text-neutral-400">
                  price / person
                </span>
              </th>
            )}
            {normalized.tandemEnabled && (
              <th
                className={cn(
                  'text-right font-semibold text-neutral-600',
                  compact ? 'px-2.5 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs'
                )}
              >
                {tandemLabel}
                <span className="block font-normal text-[10px] text-neutral-400">
                  price / person
                </span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 tabular-nums">
          {tiers.map((tier, idx) => {
            const isActive = idx === activeTierIndex;
            const rangeText = formatPersonRangeLabel(tier.minParticipants, tier.maxParticipants);
            return (
              <tr
                key={`${tier.minParticipants}-${tier.maxParticipants}-${idx}`}
                className={cn(
                  'transition-colors',
                  isActive ? 'bg-neutral-50' : 'bg-white'
                )}
              >
                <td
                  className={cn(
                    'font-semibold',
                    compact ? 'px-2.5 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm',
                    isActive
                      ? 'text-[var(--theme-primary-text,var(--theme-primary))]'
                      : 'text-[var(--theme-ink)]'
                  )}
                >
                  {rangeText}
                </td>
                {normalized.singleEnabled && (
                  <td
                    className={cn(
                      'text-right font-bold',
                      compact ? 'px-2.5 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm',
                      tier.singlePrice !== null
                        ? isActive
                          ? 'text-[var(--theme-primary-text,var(--theme-primary))]'
                          : 'text-[var(--theme-ink)]'
                        : 'text-neutral-300 font-normal'
                    )}
                  >
                    {tier.singlePrice !== null ? (
                      <FormattedPrice amount={tier.singlePrice} />
                    ) : (
                      '—'
                    )}
                  </td>
                )}
                {normalized.tandemEnabled && (
                  <td
                    className={cn(
                      'text-right font-bold',
                      compact ? 'px-2.5 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm',
                      tier.tandemPrice !== null
                        ? isActive
                          ? 'text-[var(--theme-primary-text,var(--theme-primary))]'
                          : 'text-[var(--theme-ink)]'
                        : 'text-neutral-300 font-normal'
                    )}
                  >
                    {tier.tandemPrice !== null ? (
                      <FormattedPrice amount={tier.tandemPrice} />
                    ) : (
                      '—'
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
