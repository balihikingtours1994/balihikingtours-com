import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Check, ArrowRightLeft } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface CopyablePackageLike {
  id?: string;
  name: string;
  description?: string;
  details?: string;
  itinerary?: Array<{
    id?: string;
    day?: number;
    stepNumber?: number;
    time?: string;
    title: string;
    description?: string;
    locationNote?: string;
    image?: string;
  }>;
  inclusions?: string[];
  exclusions?: string[];
  importantInfo?: string;
  importantInfoSections?: Array<{
    title: string;
    content: string[];
  }>;
}

export interface PackageSectionCopySelection {
  itinerary: boolean;
  inclusions: boolean;
  exclusions: boolean;
  importantInfo: boolean;
  description: boolean;
}

export const DEFAULT_COPY_SELECTION: PackageSectionCopySelection = {
  itinerary: true,
  inclusions: true,
  exclusions: false,
  importantInfo: true,
  description: true,
};

export function applyCopiedPackageSections<T extends CopyablePackageLike>(
  source: T,
  target: T,
  sections: PackageSectionCopySelection
): T {
  const next: T = { ...target };

  if (sections.description) {
    const desc = source.description ?? source.details ?? '';
    next.description = desc;
    next.details = desc;
  }

  if (sections.itinerary) {
    const stamp = Date.now();
    next.itinerary = (source.itinerary || []).map((step, idx) => ({
      ...step,
      id: `step_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      stepNumber: idx + 1,
    }));
  }

  if (sections.inclusions) {
    next.inclusions = [...(source.inclusions || [])];
  }

  if (sections.exclusions) {
    next.exclusions = [...(source.exclusions || [])];
  }

  if (sections.importantInfo) {
    next.importantInfo = source.importantInfo || '';
    next.importantInfoSections = (source.importantInfoSections || []).map((sec) => ({
      title: sec.title,
      content: [...(sec.content || [])],
    }));
  }

  return next;
}

interface PackageSectionCopyBarProps<T extends CopyablePackageLike> {
  packages: T[];
  currentIndex: number;
  onApplyPackages: (nextPackages: T[], summary: string) => void;
  compact?: boolean;
}

const ALL_OTHERS_VALUE = '__ALL_OTHER_PACKAGES__';

const SECTION_OPTIONS: Array<{
  key: keyof PackageSectionCopySelection;
  label: string;
}> = [
  { key: 'itinerary', label: 'Itinerary' },
  { key: 'inclusions', label: 'Inclusions' },
  { key: 'importantInfo', label: 'Important Info' },
  { key: 'description', label: 'Description' },
  { key: 'exclusions', label: 'Exclusions' },
];

export default function PackageSectionCopyBar<T extends CopyablePackageLike>({
  packages,
  currentIndex,
  onApplyPackages,
  compact = false,
}: PackageSectionCopyBarProps<T>) {
  const otherPackages = useMemo(
    () =>
      packages
        .map((pkg, idx) => ({
          idx,
          label: `${idx + 1}. ${pkg.name?.trim() || `Package ${idx + 1}`}`,
        }))
        .filter((item) => item.idx !== currentIndex),
    [packages, currentIndex]
  );

  const [direction, setDirection] = useState<'from' | 'to'>('from');
  const [selectedTarget, setSelectedTarget] = useState<string>('');
  const [selection, setSelection] = useState<PackageSectionCopySelection>(DEFAULT_COPY_SELECTION);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Keep selected peer package valid whenever package list, currentIndex, or direction changes
  useEffect(() => {
    if (otherPackages.length === 0) return;
    const isAllSelected = direction === 'to' && selectedTarget === ALL_OTHERS_VALUE;
    const existsInOthers = otherPackages.some((item) => String(item.idx) === selectedTarget);
    if (!isAllSelected && !existsInOthers) {
      setSelectedTarget(String(otherPackages[0].idx));
    }
  }, [otherPackages, direction, selectedTarget]);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = setTimeout(() => setStatusMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [statusMessage]);

  if (otherPackages.length === 0) return null;

  const selectedLabels = SECTION_OPTIONS.filter((opt) => selection[opt.key]).map(
    (opt) => opt.label
  );
  const hasAnySection = selectedLabels.length > 0;

  const handleToggleSection = (key: keyof PackageSectionCopySelection) => {
    setSelection((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleApply = () => {
    if (!hasAnySection) return;
    const currentPkg = packages[currentIndex];
    if (!currentPkg) return;

    const sectionSummary = selectedLabels.join(', ');

    if (direction === 'from') {
      const sourceIdx = Number(selectedTarget);
      const sourcePkg = packages[sourceIdx];
      if (!Number.isInteger(sourceIdx) || !sourcePkg || sourceIdx === currentIndex) return;

      const next = packages.map((pkg, idx) =>
        idx === currentIndex ? applyCopiedPackageSections(sourcePkg, pkg, selection) : pkg
      );
      const sourceName = sourcePkg.name?.trim() || `Package ${sourceIdx + 1}`;
      const msg = `Copied ${sectionSummary} from "${sourceName}" into this package.`;
      setStatusMessage(msg);
      onApplyPackages(next, msg);
      return;
    }

    // direction === 'to'
    if (selectedTarget === ALL_OTHERS_VALUE) {
      const next = packages.map((pkg, idx) =>
        idx === currentIndex ? pkg : applyCopiedPackageSections(currentPkg, pkg, selection)
      );
      const count = otherPackages.length;
      const msg = `Copied ${sectionSummary} to ${count} other package${count === 1 ? '' : 's'}.`;
      setStatusMessage(msg);
      onApplyPackages(next, msg);
      return;
    }

    const targetIdx = Number(selectedTarget);
    const targetPkg = packages[targetIdx];
    if (!Number.isInteger(targetIdx) || !targetPkg || targetIdx === currentIndex) return;

    const next = packages.map((pkg, idx) =>
      idx === targetIdx ? applyCopiedPackageSections(currentPkg, pkg, selection) : pkg
    );
    const targetName = targetPkg.name?.trim() || `Package ${targetIdx + 1}`;
    const msg = `Copied ${sectionSummary} into "${targetName}".`;
    setStatusMessage(msg);
    onApplyPackages(next, msg);
  };

  return (
    <div
      className={cn(
        'rounded-[10px] border border-[#E4DDD0] bg-[#FAF7F2] space-y-3',
        compact ? 'p-3.5' : 'p-4'
      )}
    >
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#163326] whitespace-nowrap">
            <ArrowRightLeft className="h-3.5 w-3.5 text-[#B86B1E]" />
            Copy Sections
          </span>

          <select
            aria-label="Copy direction"
            value={direction}
            onChange={(e) => setDirection(e.target.value as 'from' | 'to')}
            className="rounded-[8px] border border-[#D8CFC0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#163326] focus:border-[#163326] focus:outline-none"
          >
            <option value="from">Copy from</option>
            <option value="to">Copy to</option>
          </select>

          <select
            aria-label={direction === 'from' ? 'Source package' : 'Target package'}
            value={selectedTarget}
            onChange={(e) => setSelectedTarget(e.target.value)}
            className="rounded-[8px] border border-[#D8CFC0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#15231C] max-w-[260px] sm:max-w-[320px] truncate focus:border-[#163326] focus:outline-none"
          >
            {direction === 'to' && otherPackages.length > 1 && (
              <option value={ALL_OTHERS_VALUE}>
                All other packages ({otherPackages.length})
              </option>
            )}
            {otherPackages.map((item) => (
              <option key={item.idx} value={String(item.idx)}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={!hasAnySection}
          onClick={handleApply}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer self-start xl:self-auto"
        >
          <Copy className="h-3.5 w-3.5" />
          <span>
            {direction === 'from' ? 'Copy into This Package' : 'Copy to Selected'}
          </span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-[#E6DDD0]/80">
        {SECTION_OPTIONS.map((opt) => (
          <label
            key={opt.key}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15231C] cursor-pointer select-none"
          >
            <input
              type="checkbox"
              checked={selection[opt.key]}
              onChange={() => handleToggleSection(opt.key)}
              className="rounded border-[#C8BFB0] text-[#163326] focus:ring-[#163326]"
            />
            <span>{opt.label}</span>
          </label>
        ))}

        {statusMessage && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 xl:ml-auto">
            <Check className="h-3.5 w-3.5 shrink-0" />
            {statusMessage}
          </span>
        )}
      </div>
    </div>
  );
}
