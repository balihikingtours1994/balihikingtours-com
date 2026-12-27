import React, { useState } from 'react';
import {
  PlusCircle,
  MinusCircle,
  Copy,
  Trash2,
  ChevronDown,
  MapPin,
  ArrowUp,
  ArrowDown,
  FileText,
  CheckCircle2,
  XCircle,
  Clock,
  Info,
  DollarSign,
  Plus,
  Users,
  User,
  SlidersHorizontal,
  Car,
  Bus,
  Ticket,
  Layers,
  ExternalLink,
} from 'lucide-react';
import {
  TourPackage,
  PackageItineraryStep,
  ImportantInfoSection,
  BookingModelType,
  SingleTandemPricing,
  SingleTandemTier,
  TransferMode,
} from '../../types';
import {
  DEFAULT_SINGLE_TANDEM_PRICING,
  DEFAULT_SINGLE_TANDEM_TIERS,
  normalizeSingleTandemPricing,
  getPackageStartingPriceInfo,
  formatPersonRangeLabel,
} from '../../lib/pricingUtils';
import {
  DEFAULT_BASE_VEHICLE_PRIVATE,
  DEFAULT_BASE_VEHICLE_SHARED,
  DEFAULT_PICKUP_COVERAGE,
  buildMultiDestinationPresetPackages,
  buildSingleDestinationPresetPackages,
  getPackageLogisticsInfo,
  parseMeetingPointField,
  resolvePackageTransferMode,
} from '../../lib/packageLogistics';
import R2ImageUploader from './R2ImageUploader';
import PackageSectionCopyBar from './PackageSectionCopyBar';
import { cn } from '../../lib/utils';

interface PackageBuilderProps {
  packages: TourPackage[];
  onChange: (packages: TourPackage[]) => void;
  tourBookingModel?: BookingModelType;
  onTourBookingModelChange?: (model: BookingModelType) => void;
  tourMeetingPoint?: string;
  openMediaGallery?: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

const DEFAULT_STANDARD_TIERS = [
  { minParticipants: 4, maxParticipants: 99, adultPrice: 65, childPrice: 65 },
  { minParticipants: 3, maxParticipants: 3, adultPrice: 75, childPrice: 75 },
  { minParticipants: 2, maxParticipants: 2, adultPrice: 85, childPrice: 85 },
  { minParticipants: 1, maxParticipants: 1, adultPrice: 120, childPrice: 120 },
];

function formatAdminTierLabel(min: number, max: number): string {
  if (min === 1 && max === 1) return 'Solo Traveler';
  if (min === max) return `Group of ${min} (Price Per Person)`;
  if (max >= 20) return `Group of ${min}+ (Price Per Person)`;
  return `Group of ${min}–${max} (Price Per Person)`;
}

const createEmptyPackage = (defaultModel: BookingModelType = 'tiered'): TourPackage => ({
  id: `pkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  description: '',
  details: '',
  bookingModel: defaultModel,
  singleTandem: { ...DEFAULT_SINGLE_TANDEM_PRICING },
  transferMode: 'private_transfer',
  meetingPointType: 'Pick up Location',
  pickupCoverage: DEFAULT_PICKUP_COVERAGE,
  baseVehicleLabel: DEFAULT_BASE_VEHICLE_PRIVATE,
  allowTransportUpgrade: true,
  allowExtendedItinerary: true,
  allowAddOns: true,
  inclusions: [],
  exclusions: [],
  itinerary: [],
  importantInfo: '',
  importantInfoSections: [],
  meetingPoint: '',
  meetingPointMapUrl: '',
  tiers: DEFAULT_STANDARD_TIERS.map((t) => ({ ...t })),
});

const createEmptyStep = (stepNumber: number): PackageItineraryStep => ({
  id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  stepNumber,
  time: '',
  title: '',
  description: '',
  locationNote: '',
  image: '',
});

const BOOKING_MODEL_OPTIONS: {
  id: BookingModelType;
  label: string;
  shortDesc: string;
}[] = [
  {
    id: 'tiered',
    label: 'Group Tiered',
    shortDesc: 'Per-person rates by group size (Solo, 2, 3, 4+)',
  },
  {
    id: 'single_tandem',
    label: 'Tandem with Tier Price',
    shortDesc: 'Tiered per-person rates for Single & Tandem by group size',
  },
  {
    id: 'both',
    label: 'Both (Switcher)',
    shortDesc: 'Let travelers switch between Group Tiered and Tandem with Tier Price',
  },
];

export default function PackageBuilder({
  packages,
  onChange,
  tourBookingModel = 'tiered',
  onTourBookingModelChange,
  tourMeetingPoint = '',
  openMediaGallery,
}: PackageBuilderProps) {
  const [expandedIndexes, setExpandedIndexes] = useState<number[]>(packages.length > 0 ? [0] : []);
  const [pendingPreset, setPendingPreset] = useState<'single' | 'multi' | null>(null);

  const applyQuickPreset = (preset: 'single' | 'multi', mode: 'replace' | 'append') => {
    const generated =
      preset === 'single'
        ? buildSingleDestinationPresetPackages(tourMeetingPoint)
        : buildMultiDestinationPresetPackages(tourMeetingPoint);
    const synced = generated.map((p) => ({
      ...p,
      bookingModel: tourBookingModel || 'tiered',
      singleTandem:
        tourBookingModel === 'single_tandem' || tourBookingModel === 'both'
          ? {
              ...DEFAULT_SINGLE_TANDEM_PRICING,
              tiers: DEFAULT_SINGLE_TANDEM_TIERS.map((t) => ({ ...t })),
            }
          : undefined,
    }));
    const next = mode === 'replace' ? synced : [...packages, ...synced];
    onChange(next);
    setExpandedIndexes(mode === 'replace' ? [0] : [packages.length]);
    setPendingPreset(null);
  };

  const handlePresetClick = (preset: 'single' | 'multi') => {
    if (packages.length === 0) {
      applyQuickPreset(preset, 'replace');
    } else {
      setPendingPreset(pendingPreset === preset ? null : preset);
    }
  };

  const copyTiersToAllPackages = (sourceIdx: number) => {
    const sourceTiers = (packages[sourceIdx]?.tiers || []).map((t) => ({ ...t }));
    if (sourceTiers.length === 0) return;
    onChange(
      packages.map((p, idx) =>
        idx === sourceIdx ? p : { ...p, tiers: sourceTiers.map((t) => ({ ...t })) }
      )
    );
  };

  const toggleExpand = (idx: number) => {
    setExpandedIndexes((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  const updatePackage = (idx: number, updated: TourPackage) => {
    const next = [...packages];
    next[idx] = updated;
    onChange(next);
  };

  const addPackage = () => {
    const next = [...packages, createEmptyPackage(tourBookingModel)];
    onChange(next);
    setExpandedIndexes((prev) => [...prev, next.length - 1]);
  };

  const applyModelToAllPackages = (model: BookingModelType) => {
    if (onTourBookingModelChange) {
      onTourBookingModelChange(model);
    }
    if (packages.length > 0) {
      const next = packages.map((pkg) => ({
        ...pkg,
        bookingModel: model,
        singleTandem: pkg.singleTandem
          ? {
              ...pkg.singleTandem,
              tiers: pkg.singleTandem.tiers
                ? pkg.singleTandem.tiers.map((t) => ({ ...t }))
                : DEFAULT_SINGLE_TANDEM_TIERS.map((t) => ({ ...t })),
            }
          : {
              ...DEFAULT_SINGLE_TANDEM_PRICING,
              tiers: DEFAULT_SINGLE_TANDEM_TIERS.map((t) => ({ ...t })),
            },
      }));
      onChange(next);
    }
  };

  const clonePackage = (idx: number) => {
    const source = packages[idx];
    const cloned: TourPackage = {
      ...source,
      id: `pkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${source.name || 'Package'} (Copy)`,
      bookingModel: source.bookingModel || tourBookingModel,
      singleTandem: source.singleTandem
        ? {
            ...source.singleTandem,
            tiers: source.singleTandem.tiers
              ? source.singleTandem.tiers.map((t) => ({ ...t }))
              : undefined,
          }
        : {
            ...DEFAULT_SINGLE_TANDEM_PRICING,
            tiers: DEFAULT_SINGLE_TANDEM_TIERS.map((t) => ({ ...t })),
          },
      tiers: (source.tiers || []).map((t) => ({ ...t })),
      inclusions: [...(source.inclusions || [])],
      exclusions: [...(source.exclusions || [])],
      itinerary: (source.itinerary || []).map((s) => ({ ...s, id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` })),
      importantInfoSections: (source.importantInfoSections || []).map((sec) => ({
        title: sec.title,
        content: [...(sec.content || [])],
      })),
    };
    const next = [...packages];
    next.splice(idx + 1, 0, cloned);
    onChange(next);
    setExpandedIndexes((prev) => [...prev.map((i) => (i > idx ? i + 1 : i)), idx + 1]);
  };

  const movePackage = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= packages.length) return;
    const next = [...packages];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(next);
    setExpandedIndexes((prev) =>
      prev.map((i) => (i === idx ? target : i === target ? idx : i))
    );
  };

  const removePackage = (idx: number) => {
    const next = packages.filter((_, i) => i !== idx);
    onChange(next);
    setExpandedIndexes((prev) =>
      prev.filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i))
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E4DDD0]">
        <div>
          <h3 className="text-xl font-semibold text-[#15231C] tracking-tight">
            Tour Packages &amp; Booking Models
          </h3>
          <p className="text-sm text-[#5A6760] mt-1">
            Configure Group Tiered (per person) pricing, Single / Tandem booking options, or enable both with a frontend switcher.
          </p>
        </div>
        <button
          type="button"
          onClick={addPackage}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-[8px] bg-[#163326] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E4433] transition-colors shrink-0 whitespace-nowrap"
        >
          <PlusCircle className="h-4 w-4" />
          <span>Add Package</span>
        </button>
      </div>

      {/* Tour-Level Booking Model Switcher */}
      <div className="rounded-[10px] border border-[#E4DDD0] bg-[#FAF7F2] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-[#163326]">
              <SlidersHorizontal className="h-4 w-4 text-[#B86B1E]" />
              <span className="text-sm font-bold">Default Booking Model Switcher</span>
            </div>
            <p className="text-xs text-[#163326]/65">
              Switch between the existing Group Tiered model and the Single / Tandem model, or enable both so customers can switch on the booking sheet.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-[8px] bg-white border border-[#E4DDD0] self-start md:self-center overflow-x-auto max-w-full">
            {BOOKING_MODEL_OPTIONS.map((opt) => {
              const active = tourBookingModel === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    if (onTourBookingModelChange) {
                      onTourBookingModelChange(opt.id);
                    }
                  }}
                  className={cn(
                    'min-h-[36px] px-3.5 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                    active
                      ? 'bg-[#163326] text-white'
                      : 'text-[#163326]/70 hover:text-[#163326] hover:bg-[#FAF7F2]'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {packages.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E4DDD0]/80">
            <span className="text-xs text-[#163326]/70">
              {BOOKING_MODEL_OPTIONS.find((o) => o.id === tourBookingModel)?.shortDesc}
            </span>
            <button
              type="button"
              onClick={() => applyModelToAllPackages(tourBookingModel)}
              className="text-xs font-semibold text-[#B86B1E] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Apply &ldquo;{BOOKING_MODEL_OPTIONS.find((o) => o.id === tourBookingModel)?.label}&rdquo; to all {packages.length} {packages.length === 1 ? 'package' : 'packages'}
            </button>
          </div>
        )}
      </div>

      {/* Quick Package Presets (Single vs Multi-Destination with Multi-Tier Pricing) */}
      <div className="rounded-[10px] border border-[#E4DDD0] bg-white p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-[#15231C]">
              <Layers className="h-4 w-4 text-[#B86B1E]" />
              <span className="text-sm font-bold">Quick Package Templates (Multi-Tier Pricing Ready)</span>
            </div>
            <p className="text-xs text-[#5A6760]">
              Generate structured packages with Meeting Point / Pickup switches, Ticket toggles, and multi-tier group pricing in one click.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handlePresetClick('single')}
              className={cn(
                'inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-[8px] border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                pendingPreset === 'single'
                  ? 'border-[#163326] bg-[#163326] text-white'
                  : 'border-[#D8CFC0] bg-[#FAF7F2] text-[#163326] hover:border-[#163326]'
              )}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Single Destination (3 Pkgs)</span>
            </button>
            <button
              type="button"
              onClick={() => handlePresetClick('multi')}
              className={cn(
                'inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-[8px] border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                pendingPreset === 'multi'
                  ? 'border-[#163326] bg-[#163326] text-white'
                  : 'border-[#D8CFC0] bg-[#FAF7F2] text-[#163326] hover:border-[#163326]'
              )}
            >
              <Car className="h-3.5 w-3.5" />
              <span>Multi-Destination (4 Pkgs)</span>
            </button>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-xs text-[#5A6760] pt-1">
          <div className="rounded-[8px] bg-[#FAF7F2] border border-[#EFE8DC] px-3.5 py-2.5">
            <span className="font-bold text-[#15231C] block">Single Destination (Rafting, Trekking, ATV)</span>
            <span>Meet on Location · Shared Transfer · Private Hotel/Villa Pickup</span>
          </div>
          <div className="rounded-[8px] bg-[#FAF7F2] border border-[#EFE8DC] px-3.5 py-2.5">
            <span className="font-bold text-[#15231C] block">Multi-Destination (Full-Day Sightseeing)</span>
            <span>Group (No Tickets) · Group (With Tickets) · Private (No Tickets) · Private (With Tickets)</span>
          </div>
        </div>

        {pendingPreset && (
          <div className="rounded-[8px] border border-[#E85D1A]/30 bg-[#FFF7F2] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs font-medium text-[#15231C]">
              You already have <strong>{packages.length}</strong> {packages.length === 1 ? 'package' : 'packages'}. Load the{' '}
              <strong>{pendingPreset === 'single' ? 'Single Destination (3)' : 'Multi-Destination (4)'}</strong> template by appending or replacing?
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => applyQuickPreset(pendingPreset, 'append')}
                className="px-3 py-1.5 rounded-[6px] bg-[#163326] text-white text-xs font-semibold hover:bg-[#1E4433] cursor-pointer whitespace-nowrap"
              >
                Append Packages
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset(pendingPreset, 'replace')}
                className="px-3 py-1.5 rounded-[6px] border border-[#E85D1A] bg-white text-[#E85D1A] text-xs font-semibold hover:bg-[#FFF4EC] cursor-pointer whitespace-nowrap"
              >
                Replace Existing
              </button>
              <button
                type="button"
                onClick={() => setPendingPreset(null)}
                className="px-2.5 py-1.5 text-xs font-semibold text-[#5A6760] hover:text-[#15231C] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {packages.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[#D8CFC0] bg-[#FAF7F2] p-10 text-center space-y-3">
          <p className="text-base font-semibold text-[#163326]">No packages configured yet</p>
          <p className="text-sm text-[#163326]/65 max-w-md mx-auto">
            Create at least one package with tiered group pricing or Single / Tandem options, inclusions, itinerary stops, and important notes.
          </p>
          <button
            type="button"
            onClick={addPackage}
            className="inline-flex items-center gap-2 min-h-[44px] rounded-[8px] bg-[#163326] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E4534] transition-colors whitespace-nowrap"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Create First Package</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {packages.map((pkg, pIdx) => {
            const isExpanded = expandedIndexes.includes(pIdx);
            const pkgModel: BookingModelType = pkg.bookingModel || tourBookingModel || 'tiered';
            const stPricing: SingleTandemPricing = normalizeSingleTandemPricing(pkg.singleTandem);
            const startingInfo = getPackageStartingPriceInfo(pkg, 0, { bookingModel: tourBookingModel });
            const itineraryCount = (pkg.itinerary || []).length;
            const inclusionCount = (pkg.inclusions || []).filter((l) => l.trim() !== '').length;
            const modelDisplayLabel =
              pkgModel === 'single_tandem'
                ? 'Tandem with Tier Price'
                : pkgModel === 'both'
                ? 'Tiered + Tandem Tier'
                : 'Group Tiered';

            return (
              <div
                key={pkg.id || pIdx}
                className="rounded-[10px] border border-[#E4DDD0] bg-white overflow-hidden transition-colors"
              >
                {/* Accordion Header */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleExpand(pIdx)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleExpand(pIdx);
                    }
                  }}
                  className="p-5 bg-[#FAF7F2] border-b border-[#E4DDD0] flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:bg-[#F3EDE2]/70 transition-colors"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={cn(
                        'h-10 w-10 rounded-[8px] flex items-center justify-center font-bold text-sm shrink-0 transition-colors tabular-nums',
                        isExpanded
                          ? 'bg-[#163326] text-white'
                          : 'bg-white text-[#163326] border border-[#E4DDD0]'
                      )}
                    >
                      {pIdx + 1}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-[#163326] text-base leading-snug break-words">
                        {pkg.name?.trim() || `Untitled Package ${pIdx + 1}`}
                      </h4>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#163326]/65 mt-1 tabular-nums">
                        {(() => {
                          const logInfo = getPackageLogisticsInfo(pkg);
                          return (
                            <>
                              <span className="font-semibold text-[#163326]">
                                {logInfo.transferShortLabel}
                              </span>
                              {logInfo.ticketLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{logInfo.ticketLabel}</span>
                                </>
                              )}
                            </>
                          );
                        })()}
                        <span aria-hidden="true">·</span>
                        <span>{modelDisplayLabel}</span>
                        <span aria-hidden="true">·</span>
                        {pkgModel === 'single_tandem' ? (
                          <span>
                            {stPricing.tiers?.length || 0} tiers
                            {stPricing.singleEnabled && stPricing.singlePrice > 0
                              ? ` · ${stPricing.singleLabel} from $${stPricing.singlePrice}`
                              : ''}
                            {stPricing.tandemEnabled && stPricing.tandemPrice > 0
                              ? ` · ${stPricing.tandemLabel} from $${stPricing.tandemPrice}`
                              : ''}
                          </span>
                        ) : (
                          <span>{pkg.tiers?.length || 0} tiers</span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{itineraryCount} stops</span>
                        <span aria-hidden="true">·</span>
                        <span>{inclusionCount} inclusions</span>
                        {startingInfo.price > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#B86B1E]">
                              From ${startingInfo.price} {startingInfo.unitLabel}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                    <button
                      type="button"
                      disabled={pIdx === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        movePackage(pIdx, -1);
                      }}
                      className="h-10 w-10 flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-white text-[#163326] hover:bg-[#F3EDE2] disabled:opacity-30 transition-colors"
                      title="Move Package Up"
                      aria-label="Move package up"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={pIdx === packages.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        movePackage(pIdx, 1);
                      }}
                      className="h-10 w-10 flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-white text-[#163326] hover:bg-[#F3EDE2] disabled:opacity-30 transition-colors"
                      title="Move Package Down"
                      aria-label="Move package down"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        clonePackage(pIdx);
                      }}
                      className="h-10 w-10 flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-white text-[#B86B1E] hover:bg-amber-50 transition-colors"
                      title="Duplicate Package"
                      aria-label="Duplicate package"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removePackage(pIdx);
                      }}
                      className="h-10 w-10 flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors"
                      title="Delete Package"
                      aria-label="Delete package"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <div className="w-px h-6 bg-[#E4DDD0] mx-1" />
                    <ChevronDown
                      className={cn(
                        'h-5 w-5 text-[#163326]/70 transition-transform duration-200',
                        isExpanded && 'rotate-180'
                      )}
                    />
                  </div>
                </div>

                {isExpanded && (
                  <div className="p-6 md:p-8 space-y-10">
                    {packages.length > 1 && (
                      <PackageSectionCopyBar
                        packages={packages}
                        currentIndex={pIdx}
                        onApplyPackages={(nextPackages) => onChange(nextPackages)}
                      />
                    )}

                    {/* 1. Title & Description */}
                    <section className="space-y-4">
                      <div className="flex items-center gap-2 text-[#163326]">
                        <FileText className="h-4 w-4 text-[#B86B1E]" />
                        <h5 className="text-sm font-bold tracking-wide">1. Package Title & Description</h5>
                      </div>

                      <div className="space-y-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#163326]">
                            Full Package Title <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={pkg.name}
                            onChange={(e) => updatePackage(pIdx, { ...pkg, name: e.target.value })}
                            placeholder="e.g. Full-Day Private Ubud Cultural Sanctuary, Rice Terraces & Waterfall Experience"
                            className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-4 py-3 text-sm font-semibold text-[#163326] focus:border-[#163326] focus:outline-none"
                          />
                          <p className="text-xs text-[#163326]/60">
                            Displayed in full on the Tour Single Page slider and detail modal without truncation.
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#163326]">
                            Package Description
                          </label>
                          <textarea
                            rows={4}
                            value={pkg.description ?? pkg.details ?? ''}
                            onChange={(e) =>
                              updatePackage(pIdx, {
                                ...pkg,
                                description: e.target.value,
                                details: e.target.value,
                              })
                            }
                            placeholder="Describe what makes this package distinct, ideal group type, pacing, and key highlights..."
                            className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-4 py-3 text-sm text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                          />
                        </div>
                      </div>
                    </section>

                    {/* 2. Logistics, Meeting Point / Pickup & Tickets */}
                    {(() => {
                      const activeTransferMode: TransferMode = resolvePackageTransferMode(pkg);
                      const parsedMp = parseMeetingPointField(pkg.meetingPoint, pkg.meetingPointMapUrl);
                      const allowUpgrade =
                        typeof pkg.allowTransportUpgrade === 'boolean'
                          ? pkg.allowTransportUpgrade
                          : activeTransferMode !== 'meet_on_location';
                      const allowExtended =
                        typeof pkg.allowExtendedItinerary === 'boolean'
                          ? pkg.allowExtendedItinerary
                          : true;
                      const allowExtras =
                        typeof pkg.allowAddOns === 'boolean'
                          ? pkg.allowAddOns
                          : true;

                      const handleTransferModeChange = (nextMode: TransferMode) => {
                        updatePackage(pIdx, {
                          ...pkg,
                          transferMode: nextMode,
                          meetingPointType:
                            nextMode === 'private_transfer' ? 'Pick up Location' : 'Meeting Point',
                          allowTransportUpgrade: nextMode !== 'meet_on_location',
                          pickupCoverage:
                            nextMode === 'private_transfer'
                              ? pkg.pickupCoverage || DEFAULT_PICKUP_COVERAGE
                              : pkg.pickupCoverage,
                          baseVehicleLabel:
                            nextMode === 'private_transfer'
                              ? pkg.baseVehicleLabel || DEFAULT_BASE_VEHICLE_PRIVATE
                              : nextMode === 'shared_transfer'
                              ? pkg.baseVehicleLabel || DEFAULT_BASE_VEHICLE_SHARED
                              : '',
                        });
                      };

                      return (
                        <section className="space-y-5 pt-6 border-t border-[#E4DDD0]">
                          <div className="flex items-center gap-2 text-[#163326]">
                            <MapPin className="h-4 w-4 text-[#B86B1E]" />
                            <h5 className="text-sm font-bold tracking-wide">
                              2. Logistics, Meeting Point / Pickup &amp; Entrance Tickets
                            </h5>
                          </div>

                          {/* Transfer / Arrival Mode Segmented Switch */}
                          <div className="space-y-2">
                            <label className="text-xs font-semibold text-[#5A6760] block">
                              Transfer &amp; Arrival Type
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 rounded-[10px] bg-[#FAF7F2] border border-[#E4DDD0]">
                              {[
                                {
                                  id: 'meet_on_location' as TransferMode,
                                  label: 'Meet on Location',
                                  sub: 'Own transport · Meeting Point',
                                  icon: MapPin,
                                },
                                {
                                  id: 'shared_transfer' as TransferMode,
                                  label: 'Shared Transfer',
                                  sub: 'Group shuttle · Meeting Point',
                                  icon: Bus,
                                },
                                {
                                  id: 'private_transfer' as TransferMode,
                                  label: 'Private Transfer',
                                  sub: 'Hotel, Villa & Airport Pickup',
                                  icon: Car,
                                },
                              ].map((modeOpt) => {
                                const IconComp = modeOpt.icon;
                                const isActive = activeTransferMode === modeOpt.id;
                                return (
                                  <button
                                    key={modeOpt.id}
                                    type="button"
                                    onClick={() => handleTransferModeChange(modeOpt.id)}
                                    className={cn(
                                      'text-left rounded-[8px] px-3.5 py-2.5 transition-colors flex items-start gap-2.5 cursor-pointer',
                                      isActive
                                        ? 'bg-[#163326] text-white'
                                        : 'bg-white/70 text-[#15231C] hover:bg-white border border-transparent hover:border-[#D8CFC0]'
                                    )}
                                  >
                                    <IconComp
                                      className={cn(
                                        'h-4 w-4 shrink-0 mt-0.5',
                                        isActive ? 'text-[#F5B971]' : 'text-[#B86B1E]'
                                      )}
                                    />
                                    <div className="min-w-0">
                                      <span className="text-xs font-bold block leading-snug">
                                        {modeOpt.label}
                                      </span>
                                      <span
                                        className={cn(
                                          'text-[11px] block mt-0.5',
                                          isActive ? 'text-white/75' : 'text-[#6B7871]'
                                        )}
                                      >
                                        {modeOpt.sub}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Dynamic Meeting Point vs Pickup Location Fields */}
                          {activeTransferMode === 'private_transfer' ? (
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-[10px] border border-[#E4DDD0] bg-[#FAF7F2]/50 p-4">
                              <div className="md:col-span-7 space-y-1.5">
                                <label className="text-xs font-semibold text-[#163326] block">
                                  Pickup Location Coverage (Shown on Tour Details &amp; Checkout)
                                </label>
                                <input
                                  type="text"
                                  value={pkg.pickupCoverage || ''}
                                  onChange={(e) =>
                                    updatePackage(pIdx, {
                                      ...pkg,
                                      pickupCoverage: e.target.value,
                                      meetingPoint: e.target.value,
                                      meetingPointType: 'Pick up Location',
                                    })
                                  }
                                  placeholder={DEFAULT_PICKUP_COVERAGE}
                                  className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                                />
                              </div>
                              <div className="md:col-span-5 space-y-1.5">
                                <label className="text-xs font-semibold text-[#163326] block">
                                  Included Base Vehicle
                                </label>
                                <input
                                  type="text"
                                  value={pkg.baseVehicleLabel || ''}
                                  onChange={(e) =>
                                    updatePackage(pIdx, {
                                      ...pkg,
                                      baseVehicleLabel: e.target.value,
                                    })
                                  }
                                  placeholder={DEFAULT_BASE_VEHICLE_PRIVATE}
                                  className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-[10px] border border-[#E4DDD0] bg-[#FAF7F2]/50 p-4">
                              <div className="md:col-span-5 space-y-1.5">
                                <label className="text-xs font-semibold text-[#163326] block">
                                  Meeting Point Name / Address
                                </label>
                                <input
                                  type="text"
                                  value={parsedMp.title}
                                  onChange={(e) =>
                                    updatePackage(pIdx, {
                                      ...pkg,
                                      meetingPoint: e.target.value,
                                      meetingPointMapUrl: parsedMp.mapUrl,
                                      meetingPointType: 'Meeting Point',
                                    })
                                  }
                                  placeholder="e.g. Ayung River Rafting Basecamp, Ubud"
                                  className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:outline-none"
                                />
                              </div>
                              <div className="md:col-span-4 space-y-1.5">
                                <label className="text-xs font-semibold text-[#163326] flex items-center justify-between">
                                  <span>Google Maps Link</span>
                                  {parsedMp.mapUrl && (
                                    <a
                                      href={parsedMp.mapUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B86B1E] hover:underline"
                                    >
                                      Test <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                </label>
                                <input
                                  type="url"
                                  value={parsedMp.mapUrl}
                                  onChange={(e) =>
                                    updatePackage(pIdx, {
                                      ...pkg,
                                      meetingPoint: parsedMp.title,
                                      meetingPointMapUrl: e.target.value,
                                      meetingPointType: 'Meeting Point',
                                    })
                                  }
                                  placeholder="https://maps.app.goo.gl/..."
                                  className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                                />
                              </div>
                              {activeTransferMode === 'shared_transfer' && (
                                <div className="md:col-span-3 space-y-1.5">
                                  <label className="text-xs font-semibold text-[#163326] block">
                                    Base Shuttle Vehicle
                                  </label>
                                  <input
                                    type="text"
                                    value={pkg.baseVehicleLabel || ''}
                                    onChange={(e) =>
                                      updatePackage(pIdx, {
                                        ...pkg,
                                        baseVehicleLabel: e.target.value,
                                      })
                                    }
                                    placeholder={DEFAULT_BASE_VEHICLE_SHARED}
                                    className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          {/* Entrance Tickets Switch & Vehicle Upgrade Toggle */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                            <div className="space-y-1.5">
                              <label className="text-xs font-semibold text-[#5A6760] flex items-center gap-1.5">
                                <Ticket className="h-3.5 w-3.5 text-[#B86B1E]" />
                                Entrance Tickets Status
                              </label>
                              <div className="grid grid-cols-3 gap-1 p-1 rounded-[8px] bg-[#FAF7F2] border border-[#E4DDD0]">
                                {[
                                  { val: undefined, label: 'Not Specified' },
                                  { val: true, label: 'Included' },
                                  { val: false, label: 'Pay on Site' },
                                ].map((tOpt) => {
                                  const isSelected = pkg.ticketsIncluded === tOpt.val;
                                  return (
                                    <button
                                      key={String(tOpt.val)}
                                      type="button"
                                      onClick={() =>
                                        updatePackage(pIdx, {
                                          ...pkg,
                                          ticketsIncluded: tOpt.val,
                                        })
                                      }
                                      className={cn(
                                        'py-2 px-2 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                                        isSelected
                                          ? 'bg-[#163326] text-white'
                                          : 'text-[#5A6760] hover:text-[#15231C] hover:bg-white'
                                      )}
                                    >
                                      {tOpt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="space-y-2 md:col-span-2 pt-2 border-t border-[#EFE8DC]">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                <span className="text-xs font-semibold text-[#5A6760]">
                                  Allowed Checkout Upgrades &amp; Extras for This Package
                                </span>
                                <span className="text-[11px] text-[#7D8881]">
                                  Control which optional tour upgrades guests can add with this package
                                </span>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                <label
                                  className={cn(
                                    'flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 cursor-pointer select-none transition-colors',
                                    allowExtras
                                      ? 'border-[#163326]/30 bg-[#F3F7F4]'
                                      : 'border-[#E4DDD0] bg-[#FAF7F2]/50 hover:border-[#D0C6B6]'
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    checked={allowExtras}
                                    onChange={(e) =>
                                      updatePackage(pIdx, {
                                        ...pkg,
                                        allowAddOns: e.target.checked,
                                      })
                                    }
                                    className="mt-0.5 h-4 w-4 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
                                  />
                                  <span className="text-xs text-[#5A6760] leading-snug">
                                    <strong className="text-[#15231C] block">
                                      Add-ons &amp; Extras
                                    </strong>
                                    Lunch, photographer, gear, and extra activities.
                                  </span>
                                </label>

                                <label
                                  className={cn(
                                    'flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 cursor-pointer select-none transition-colors',
                                    allowExtended
                                      ? 'border-[#163326]/30 bg-[#F3F7F4]'
                                      : 'border-[#E4DDD0] bg-[#FAF7F2]/50 hover:border-[#D0C6B6]'
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    checked={allowExtended}
                                    onChange={(e) =>
                                      updatePackage(pIdx, {
                                        ...pkg,
                                        allowExtendedItinerary: e.target.checked,
                                      })
                                    }
                                    className="mt-0.5 h-4 w-4 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
                                  />
                                  <span className="text-xs text-[#5A6760] leading-snug">
                                    <strong className="text-[#15231C] block">
                                      Extended Itinerary
                                    </strong>
                                    Optional extra destinations along the route.
                                  </span>
                                </label>

                                <label
                                  className={cn(
                                    'flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 cursor-pointer select-none transition-colors',
                                    allowUpgrade
                                      ? 'border-[#163326]/30 bg-[#F3F7F4]'
                                      : 'border-[#E4DDD0] bg-[#FAF7F2]/50 hover:border-[#D0C6B6]'
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    checked={allowUpgrade}
                                    onChange={(e) =>
                                      updatePackage(pIdx, {
                                        ...pkg,
                                        allowTransportUpgrade: e.target.checked,
                                      })
                                    }
                                    className="mt-0.5 h-4 w-4 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
                                  />
                                  <span className="text-xs text-[#5A6760] leading-snug">
                                    <strong className="text-[#15231C] block">
                                      Transport Upgrade
                                    </strong>
                                    {activeTransferMode === 'meet_on_location'
                                      ? 'Usually OFF for Meet on Location packages.'
                                      : 'Vehicle upgrades (Innova, HiAce, Alphard).'}
                                  </span>
                                </label>
                              </div>
                            </div>
                          </div>
                        </section>
                      );
                    })()}

                    {/* 3. Booking Model Switcher & Multi-Tier Pricing */}
                    <section className="space-y-5 pt-6 border-t border-[#E4DDD0]">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-[#163326]">
                          <DollarSign className="h-4 w-4 text-[#B86B1E]" />
                          <h5 className="text-sm font-bold tracking-wide">3. Booking Model &amp; Multi-Tier Pricing</h5>
                        </div>

                        {/* Per-Package Booking Model Switcher */}
                        <div className="inline-flex items-center gap-1 p-1 rounded-[8px] bg-[#FAF7F2] border border-[#E4DDD0] self-start lg:self-center overflow-x-auto max-w-full">
                          {BOOKING_MODEL_OPTIONS.map((opt) => {
                            const active = pkgModel === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  updatePackage(pIdx, {
                                    ...pkg,
                                    bookingModel: opt.id,
                                    singleTandem: pkg.singleTandem
                                      ? { ...pkg.singleTandem }
                                      : { ...DEFAULT_SINGLE_TANDEM_PRICING },
                                  })
                                }
                                className={cn(
                                  'min-h-[34px] px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                                  active
                                    ? 'bg-[#163326] text-white'
                                    : 'text-[#163326]/70 hover:text-[#163326] hover:bg-white'
                                )}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Tandem with Tier Price Editor */}
                      {(pkgModel === 'single_tandem' || pkgModel === 'both') && (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <h6 className="text-xs font-bold text-[#163326]">
                                Tandem with Tier Price (Price Per Person)
                              </h6>
                              <p className="text-xs text-[#163326]/65 mt-0.5">
                                Set per-person rates for Single and Tandem by number of persons. Leave a cell empty to mark it unavailable (—), such as Tandem for 1 person.
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  updatePackage(pIdx, {
                                    ...pkg,
                                    singleTandem: normalizeSingleTandemPricing({
                                      ...stPricing,
                                      tiers: DEFAULT_SINGLE_TANDEM_TIERS.map((t) => ({ ...t })),
                                    }),
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-[8px] bg-white border border-[#D8CFC0] text-xs font-semibold text-[#163326] hover:bg-[#FAF7F2] transition-colors whitespace-nowrap"
                              >
                                <span>Reset to 1 / 2–4 / 5–10 / 11+ Preset</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const existingTiers = stPricing.tiers || [];
                                  const lastTier = existingTiers[existingTiers.length - 1];
                                  const nextMin = lastTier ? lastTier.maxParticipants + 1 : 1;
                                  const nextMax = nextMin >= 11 ? 99 : nextMin + 3;
                                  const nextTiers: SingleTandemTier[] = [
                                    ...existingTiers,
                                    {
                                      minParticipants: nextMin,
                                      maxParticipants: nextMax,
                                      singlePrice: lastTier?.singlePrice ?? 35,
                                      tandemPrice: nextMin === 1 ? null : (lastTier?.tandemPrice ?? 25),
                                    },
                                  ];
                                  updatePackage(pIdx, {
                                    ...pkg,
                                    singleTandem: normalizeSingleTandemPricing({
                                      ...stPricing,
                                      tiers: nextTiers,
                                    }),
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-[8px] bg-[#FAF7F2] border border-[#D8CFC0] text-xs font-semibold text-[#163326] hover:bg-[#F3EDE2] transition-colors whitespace-nowrap"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Add Tier</span>
                              </button>
                            </div>
                          </div>

                          {/* Compact Option Enable & Custom Label Controls */}
                          <div className="grid sm:grid-cols-2 gap-3">
                            <div className="rounded-[8px] border border-[#E4DDD0] bg-[#FAF7F2]/60 px-3.5 py-2.5 flex items-center gap-3">
                              <User className="h-4 w-4 text-[#B86B1E] shrink-0" />
                              <input
                                type="text"
                                disabled={!stPricing.singleEnabled}
                                value={stPricing.singleLabel || ''}
                                onChange={(e) =>
                                  updatePackage(pIdx, {
                                    ...pkg,
                                    singleTandem: {
                                      ...stPricing,
                                      singleLabel: e.target.value,
                                    },
                                  })
                                }
                                placeholder="Single"
                                className="flex-1 min-w-0 rounded-[6px] border border-[#D8CFC0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#163326] focus:border-[#163326] focus:outline-none disabled:opacity-50"
                              />
                              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none shrink-0">
                                <input
                                  type="checkbox"
                                  checked={stPricing.singleEnabled}
                                  onChange={(e) =>
                                    updatePackage(pIdx, {
                                      ...pkg,
                                      singleTandem: {
                                        ...stPricing,
                                        singleEnabled: e.target.checked,
                                      },
                                    })
                                  }
                                  className="h-4 w-4 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
                                />
                                <span className="text-xs font-semibold text-[#163326]">Enabled</span>
                              </label>
                            </div>

                            <div className="rounded-[8px] border border-[#E4DDD0] bg-[#FAF7F2]/60 px-3.5 py-2.5 flex items-center gap-3">
                              <Users className="h-4 w-4 text-[#B86B1E] shrink-0" />
                              <input
                                type="text"
                                disabled={!stPricing.tandemEnabled}
                                value={stPricing.tandemLabel || ''}
                                onChange={(e) =>
                                  updatePackage(pIdx, {
                                    ...pkg,
                                    singleTandem: {
                                      ...stPricing,
                                      tandemLabel: e.target.value,
                                    },
                                  })
                                }
                                placeholder="Tandem"
                                className="flex-1 min-w-0 rounded-[6px] border border-[#D8CFC0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#163326] focus:border-[#163326] focus:outline-none disabled:opacity-50"
                              />
                              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none shrink-0">
                                <input
                                  type="checkbox"
                                  checked={stPricing.tandemEnabled}
                                  onChange={(e) =>
                                    updatePackage(pIdx, {
                                      ...pkg,
                                      singleTandem: {
                                        ...stPricing,
                                        tandemEnabled: e.target.checked,
                                      },
                                    })
                                  }
                                  className="h-4 w-4 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
                                />
                                <span className="text-xs font-semibold text-[#163326]">Enabled</span>
                              </label>
                            </div>
                          </div>

                          {!stPricing.singleEnabled && !stPricing.tandemEnabled && (
                            <div className="rounded-[8px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                              Enable at least one option (Single or Tandem) so travelers can book this package.
                            </div>
                          )}

                          {/* Tiered Single & Tandem Price Table */}
                          <div className="overflow-x-auto rounded-[10px] border border-[#E4DDD0]">
                            <table className="w-full text-left text-sm min-w-[600px]">
                              <thead className="bg-[#FAF7F2] text-xs font-semibold text-[#163326]/75 border-b border-[#E4DDD0]">
                                <tr>
                                  <th className="px-4 py-3">No. of Persons</th>
                                  <th className="px-3 py-3">Min</th>
                                  <th className="px-3 py-3">Max</th>
                                  <th className="px-4 py-3">
                                    {stPricing.singleLabel || 'Single'} price/person (USD)
                                  </th>
                                  <th className="px-4 py-3">
                                    {stPricing.tandemLabel || 'Tandem'} price/person (USD)
                                  </th>
                                  <th className="px-4 py-3 text-right">Remove</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E4DDD0] tabular-nums">
                                {(stPricing.tiers || []).map((tier, tIdx) => {
                                  const invalidRange = tier.minParticipants > tier.maxParticipants;
                                  const rangeLabel = formatPersonRangeLabel(
                                    tier.minParticipants,
                                    tier.maxParticipants
                                  );
                                  const updateStTier = (patch: Partial<SingleTandemTier>) => {
                                    const nextTiers = (stPricing.tiers || []).map((row, idx) =>
                                      idx === tIdx ? { ...row, ...patch } : row
                                    );
                                    updatePackage(pIdx, {
                                      ...pkg,
                                      singleTandem: normalizeSingleTandemPricing({
                                        ...stPricing,
                                        tiers: nextTiers,
                                      }),
                                    });
                                  };

                                  return (
                                    <tr key={tIdx} className={cn('bg-white', invalidRange && 'bg-rose-50/40')}>
                                      <td className="px-4 py-3 font-bold text-[#15231C]">
                                        {rangeLabel}
                                      </td>
                                      <td className="px-3 py-3">
                                        <input
                                          type="number"
                                          min={1}
                                          value={tier.minParticipants}
                                          onChange={(e) => {
                                            const newMin = Math.max(1, Number(e.target.value) || 1);
                                            updateStTier({
                                              minParticipants: newMin,
                                              maxParticipants: Math.max(newMin, tier.maxParticipants),
                                            });
                                          }}
                                          className="w-16 rounded-lg border border-[#D8CFC0] px-2 py-2 text-sm font-semibold text-center text-[#163326] focus:border-[#B86B1E] focus:outline-none"
                                        />
                                      </td>
                                      <td className="px-3 py-3">
                                        <input
                                          type="number"
                                          min={1}
                                          value={tier.maxParticipants}
                                          onChange={(e) => {
                                            updateStTier({
                                              maxParticipants: Math.max(1, Number(e.target.value) || 1),
                                            });
                                          }}
                                          className="w-16 rounded-lg border border-[#D8CFC0] px-2 py-2 text-sm font-semibold text-center text-[#163326] focus:border-[#B86B1E] focus:outline-none"
                                        />
                                        {invalidRange && (
                                          <p className="text-[11px] text-rose-700 mt-1">Max ≥ Min</p>
                                        )}
                                      </td>
                                      <td className="px-4 py-3">
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.01"
                                          disabled={!stPricing.singleEnabled}
                                          placeholder="—"
                                          value={tier.singlePrice ?? ''}
                                          onChange={(e) => {
                                            const raw = e.target.value.trim();
                                            updateStTier({
                                              singlePrice: raw === '' ? null : Math.max(0, Number(raw) || 0),
                                            });
                                          }}
                                          className="w-28 rounded-lg border border-[#D8CFC0] px-3 py-2 text-sm font-bold text-[#B86B1E] focus:border-[#B86B1E] focus:outline-none disabled:bg-[#FAF7F2] disabled:text-[#163326]/40"
                                        />
                                      </td>
                                      <td className="px-4 py-3">
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.01"
                                          disabled={!stPricing.tandemEnabled}
                                          placeholder="—"
                                          value={tier.tandemPrice ?? ''}
                                          onChange={(e) => {
                                            const raw = e.target.value.trim();
                                            updateStTier({
                                              tandemPrice: raw === '' ? null : Math.max(0, Number(raw) || 0),
                                            });
                                          }}
                                          className="w-28 rounded-lg border border-[#D8CFC0] px-3 py-2 text-sm font-bold text-[#B86B1E] focus:border-[#B86B1E] focus:outline-none disabled:bg-[#FAF7F2] disabled:text-[#163326]/40"
                                        />
                                      </td>
                                      <td className="px-4 py-3 text-right">
                                        <button
                                          type="button"
                                          disabled={(stPricing.tiers || []).length <= 1}
                                          onClick={() => {
                                            const nextTiers = (stPricing.tiers || []).filter(
                                              (_, i) => i !== tIdx
                                            );
                                            updatePackage(pIdx, {
                                              ...pkg,
                                              singleTandem: normalizeSingleTandemPricing({
                                                ...stPricing,
                                                tiers: nextTiers,
                                              }),
                                            });
                                          }}
                                          className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-30 transition-colors"
                                          title="Remove Tier"
                                          aria-label="Remove tier"
                                        >
                                          <MinusCircle className="h-4 w-4" />
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Existing Group Tiered Pricing Table */}
                      {(pkgModel === 'tiered' || pkgModel === 'both') && (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <h6 className="text-xs font-bold text-[#163326]">
                              Group Tier Pricing (Price Per Person)
                            </h6>
                            <div className="flex flex-wrap items-center gap-2">
                              {packages.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => copyTiersToAllPackages(pIdx)}
                                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-[8px] bg-white border border-[#D8CFC0] text-xs font-semibold text-[#B86B1E] hover:bg-[#FAF7F2] transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>Copy Tiers to All Packages</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  updatePackage(pIdx, {
                                    ...pkg,
                                    tiers: DEFAULT_STANDARD_TIERS.map((t) => ({ ...t })),
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-[8px] bg-white border border-[#D8CFC0] text-xs font-semibold text-[#163326] hover:bg-[#FAF7F2] transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <span>Reset to Solo / 2 / 3 / 4+ Preset</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const lastTier = pkg.tiers?.[pkg.tiers.length - 1];
                                  const nextMin = lastTier ? lastTier.maxParticipants + 1 : 1;
                                  const nextMax = nextMin;
                                  updatePackage(pIdx, {
                                    ...pkg,
                                    tiers: [
                                      ...(pkg.tiers || []),
                                      {
                                        minParticipants: nextMin,
                                        maxParticipants: nextMax,
                                        adultPrice: lastTier?.adultPrice || 0,
                                        childPrice: lastTier?.adultPrice || 0,
                                      },
                                    ],
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-[8px] bg-[#FAF7F2] border border-[#D8CFC0] text-xs font-semibold text-[#163326] hover:bg-[#F3EDE2] transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Add Tier</span>
                              </button>
                            </div>
                          </div>

                          <div className="overflow-x-auto rounded-[10px] border border-[#E4DDD0]">
                            <table className="w-full text-left text-sm min-w-[520px]">
                              <thead className="bg-[#FAF7F2] text-xs font-semibold text-[#163326]/75 border-b border-[#E4DDD0]">
                                <tr>
                                  <th className="px-4 py-3">Customer Display Label</th>
                                  <th className="px-4 py-3">Min Pax</th>
                                  <th className="px-4 py-3">Max Pax</th>
                                  <th className="px-4 py-3">Price Per Person (USD)</th>
                                  <th className="px-4 py-3 text-right">Remove</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E4DDD0] tabular-nums">
                                {(pkg.tiers || []).map((tier, tIdx) => {
                                  const invalidRange = tier.minParticipants > tier.maxParticipants;
                                  const label = formatAdminTierLabel(
                                    Number(tier.minParticipants) || 1,
                                    Number(tier.maxParticipants) || 1
                                  );
                                  return (
                                    <tr key={tIdx} className={cn('bg-white', invalidRange && 'bg-rose-50/40')}>
                                      <td className="px-4 py-3 font-semibold text-[#15231C]">
                                        {label}
                                      </td>
                                      <td className="px-4 py-3">
                                        <input
                                          type="number"
                                          min={1}
                                          value={tier.minParticipants}
                                          onChange={(e) => {
                                            const tiers = [...(pkg.tiers || [])];
                                            const newMin = Math.max(1, Number(e.target.value));
                                            tiers[tIdx] = {
                                              ...tier,
                                              minParticipants: newMin,
                                              maxParticipants: Math.max(newMin, tier.maxParticipants),
                                            };
                                            updatePackage(pIdx, { ...pkg, tiers });
                                          }}
                                          className="w-20 rounded-lg border border-[#D8CFC0] px-2.5 py-2 text-sm font-semibold text-center text-[#163326] focus:border-[#B86B1E] focus:outline-none"
                                        />
                                      </td>
                                      <td className="px-4 py-3">
                                        <input
                                          type="number"
                                          min={1}
                                          value={tier.maxParticipants}
                                          onChange={(e) => {
                                            const tiers = [...(pkg.tiers || [])];
                                            tiers[tIdx] = { ...tier, maxParticipants: Math.max(1, Number(e.target.value)) };
                                            updatePackage(pIdx, { ...pkg, tiers });
                                          }}
                                          className="w-20 rounded-lg border border-[#D8CFC0] px-2.5 py-2 text-sm font-semibold text-center text-[#163326] focus:border-[#B86B1E] focus:outline-none"
                                        />
                                        {invalidRange && (
                                          <p className="text-[11px] text-rose-700 mt-1">Max must be ≥ Min</p>
                                        )}
                                      </td>
                                      <td className="px-4 py-3">
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.01"
                                          value={tier.adultPrice}
                                          onChange={(e) => {
                                            const price = Math.max(0, Number(e.target.value));
                                            const tiers = [...(pkg.tiers || [])];
                                            tiers[tIdx] = { ...tier, adultPrice: price, childPrice: price };
                                            updatePackage(pIdx, { ...pkg, tiers });
                                          }}
                                          className="w-32 rounded-lg border border-[#D8CFC0] px-3 py-2 text-sm font-bold text-[#B86B1E] focus:border-[#B86B1E] focus:outline-none"
                                        />
                                      </td>
                                      <td className="px-4 py-3 text-right">
                                        <button
                                          type="button"
                                          disabled={(pkg.tiers || []).length <= 1}
                                          onClick={() => {
                                            const tiers = (pkg.tiers || []).filter((_, i) => i !== tIdx);
                                            updatePackage(pIdx, { ...pkg, tiers });
                                          }}
                                          className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-30 transition-colors"
                                          aria-label="Remove pricing tier"
                                        >
                                          <MinusCircle className="h-4 w-4" />
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* 3. Inclusion & Exclusion */}
                    <section className="space-y-4 pt-6 border-t border-[#E4DDD0]">
                      <div className="grid md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                          <label className="flex items-center gap-2 text-sm font-bold text-[#163326]">
                            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                            <span>3a. Package Inclusions (one per line)</span>
                          </label>
                          <textarea
                            rows={6}
                            value={(pkg.inclusions || []).join('\n')}
                            onChange={(e) =>
                              updatePackage(pIdx, { ...pkg, inclusions: e.target.value.split('\n') })
                            }
                            placeholder={'Private air-conditioned vehicle & English-speaking driver\nAll temple & waterfall entrance tickets\nBottled mineral water & cold towels'}
                            className="w-full rounded-[8px] border border-[#D8CFC0] bg-[#FAF7F2]/50 p-4 text-sm text-[#15231C] leading-relaxed focus:border-[#163326] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div className="space-y-2">
                          <label className="flex items-center gap-2 text-sm font-bold text-[#163326]">
                            <XCircle className="h-4 w-4 text-rose-700" />
                            <span>3b. Package Exclusions (one per line)</span>
                          </label>
                          <textarea
                            rows={6}
                            value={(pkg.exclusions || []).join('\n')}
                            onChange={(e) =>
                              updatePackage(pIdx, { ...pkg, exclusions: e.target.value.split('\n') })
                            }
                            placeholder={'Personal expenses & souvenirs\nOptional lunch or specialty coffee tastings\nGratuities for driver/guide'}
                            className="w-full rounded-[8px] border border-[#D8CFC0] bg-[#FAF7F2]/50 p-4 text-sm text-[#15231C] leading-relaxed focus:border-[#163326] focus:bg-white focus:outline-none"
                          />
                        </div>
                      </div>
                    </section>

                    {/* 4. Package Itinerary with Compressed Firebase Image Upload */}
                    <section className="space-y-5 pt-6 border-t border-[#E4DDD0]">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-[#163326]">
                            <Clock className="h-4 w-4 text-[#B86B1E]" />
                            <h5 className="text-sm font-bold tracking-wide">
                              4. Package Itinerary with Compressed Firebase Images
                            </h5>
                          </div>
                          <p className="text-xs text-[#163326]/65 mt-1">
                            Add stop-by-stop timeline entries specific to this package. Uploaded photos are automatically compressed to WebP before saving to Firebase.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const steps = pkg.itinerary || [];
                            updatePackage(pIdx, {
                              ...pkg,
                              itinerary: [...steps, createEmptyStep(steps.length + 1)],
                            });
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-[8px] bg-[#163326] text-white text-xs font-semibold hover:bg-[#1E4534] transition-colors shrink-0"
                        >
                          <PlusCircle className="h-3.5 w-3.5" />
                          <span>Add Itinerary Stop</span>
                        </button>
                      </div>

                      {(pkg.itinerary || []).length === 0 ? (
                        <div className="rounded-[10px] border border-dashed border-[#D8CFC0] bg-[#FAF7F2] p-6 text-center text-xs text-[#163326]/70">
                          No package-specific itinerary stops yet. Click <strong>Add Itinerary Stop</strong> to build a visual schedule with photos for this package.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {(pkg.itinerary || []).map((step, sIdx) => (
                            <div
                              key={step.id || sIdx}
                              className="rounded-[10px] border border-[#E4DDD0] bg-[#FAF7F2]/60 p-5 space-y-4"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                  <span className="h-7 w-7 rounded-[6px] bg-[#163326] text-white text-xs font-bold flex items-center justify-center tabular-nums">
                                    {sIdx + 1}
                                  </span>
                                  <span className="text-sm font-bold text-[#163326]">
                                    Stop {sIdx + 1}{step.title ? ` — ${step.title}` : ''}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={sIdx === 0}
                                    onClick={() => {
                                      const steps = [...(pkg.itinerary || [])];
                                      [steps[sIdx], steps[sIdx - 1]] = [steps[sIdx - 1], steps[sIdx]];
                                      updatePackage(pIdx, {
                                        ...pkg,
                                        itinerary: steps.map((st, idx) => ({ ...st, stepNumber: idx + 1 })),
                                      });
                                    }}
                                    className="h-9 w-9 flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-white text-[#163326] disabled:opacity-30"
                                    aria-label="Move stop up"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={sIdx === (pkg.itinerary || []).length - 1}
                                    onClick={() => {
                                      const steps = [...(pkg.itinerary || [])];
                                      [steps[sIdx], steps[sIdx + 1]] = [steps[sIdx + 1], steps[sIdx]];
                                      updatePackage(pIdx, {
                                        ...pkg,
                                        itinerary: steps.map((st, idx) => ({ ...st, stepNumber: idx + 1 })),
                                      });
                                    }}
                                    className="h-9 w-9 flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-white text-[#163326] disabled:opacity-30"
                                    aria-label="Move stop down"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const steps = (pkg.itinerary || [])
                                        .filter((_, i) => i !== sIdx)
                                        .map((st, idx) => ({ ...st, stepNumber: idx + 1 }));
                                      updatePackage(pIdx, { ...pkg, itinerary: steps });
                                    }}
                                    className="h-9 w-9 flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                    aria-label="Remove stop"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div className="grid md:grid-cols-3 gap-4">
                                <div className="space-y-1">
                                  <label className="text-xs font-semibold text-[#163326]">Time / Duration</label>
                                  <input
                                    type="text"
                                    value={step.time || ''}
                                    onChange={(e) => {
                                      const steps = [...(pkg.itinerary || [])];
                                      steps[sIdx] = { ...step, time: e.target.value };
                                      updatePackage(pIdx, { ...pkg, itinerary: steps });
                                    }}
                                    placeholder="e.g. 08:30 AM · 90 mins"
                                    className="w-full rounded-lg border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#B86B1E] focus:outline-none"
                                  />
                                </div>
                                <div className="md:col-span-2 space-y-1">
                                  <label className="text-xs font-semibold text-[#163326]">Stop Title</label>
                                  <input
                                    type="text"
                                    value={step.title}
                                    onChange={(e) => {
                                      const steps = [...(pkg.itinerary || [])];
                                      steps[sIdx] = { ...step, title: e.target.value };
                                      updatePackage(pIdx, { ...pkg, itinerary: steps });
                                    }}
                                    placeholder="e.g. Tirta Empul Sacred Water Temple"
                                    className="w-full rounded-lg border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#163326] focus:border-[#B86B1E] focus:outline-none"
                                  />
                                </div>
                              </div>

                              <div className="grid md:grid-cols-2 gap-4 items-start">
                                <div className="space-y-3">
                                  <div className="space-y-1">
                                    <label className="text-xs font-semibold text-[#163326]">Location / Pickup Note (optional)</label>
                                    <input
                                      type="text"
                                      value={step.locationNote || ''}
                                      onChange={(e) => {
                                        const steps = [...(pkg.itinerary || [])];
                                        steps[sIdx] = { ...step, locationNote: e.target.value };
                                        updatePackage(pIdx, { ...pkg, itinerary: steps });
                                      }}
                                      placeholder="e.g. Tampaksiring, Gianyar"
                                      className="w-full rounded-lg border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#B86B1E] focus:outline-none"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-xs font-semibold text-[#163326]">Stop Description</label>
                                    <textarea
                                      rows={4}
                                      value={step.description}
                                      onChange={(e) => {
                                        const steps = [...(pkg.itinerary || [])];
                                        steps[sIdx] = { ...step, description: e.target.value };
                                        updatePackage(pIdx, { ...pkg, itinerary: steps });
                                      }}
                                      placeholder="Describe what travelers will experience at this stop..."
                                      className="w-full rounded-lg border border-[#D8CFC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] leading-relaxed focus:border-[#B86B1E] focus:outline-none"
                                    />
                                  </div>
                                </div>

                                <R2ImageUploader
                                  label="Stop Image"
                                  profile="itinerary"
                                  aspectRatio="standard"
                                  value={step.image || ''}
                                  onChange={(url) => {
                                    const steps = [...(pkg.itinerary || [])];
                                    steps[sIdx] = { ...step, image: url };
                                    updatePackage(pIdx, { ...pkg, itinerary: steps });
                                  }}
                                  onOpenGallery={
                                    openMediaGallery
                                      ? () =>
                                          openMediaGallery((urls) => {
                                            if (!urls[0]) return;
                                            const steps = [...(pkg.itinerary || [])];
                                            steps[sIdx] = { ...step, image: urls[0] };
                                            updatePackage(pIdx, { ...pkg, itinerary: steps });
                                          }, false)
                                      : undefined
                                  }
                                  helperText="Auto-compressed WebP saved to your Media Library"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* 5. Important Information for This Package */}
                    <section className="space-y-5 pt-6 border-t border-[#E4DDD0]">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-[#163326]">
                          <Info className="h-4 w-4 text-[#B86B1E]" />
                          <h5 className="text-sm font-bold tracking-wide">
                            5. Important Information for This Package
                          </h5>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const sections: ImportantInfoSection[] = [
                              ...(pkg.importantInfoSections || []),
                              { title: 'What to Bring', content: [''] },
                            ];
                            updatePackage(pIdx, { ...pkg, importantInfoSections: sections });
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#FAF7F2] border border-[#D8CFC0] text-xs font-semibold text-[#163326] hover:bg-[#F3EDE2] transition-colors shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add Info Subsection</span>
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-[#163326]">
                          Package Policy & Important Notes
                        </label>
                        <textarea
                          rows={4}
                          value={pkg.importantInfo || ''}
                          onChange={(e) =>
                            updatePackage(pIdx, { ...pkg, importantInfo: e.target.value })
                          }
                          placeholder="e.g. Modest dress required for temple entry (sarongs provided). Free cancellation up to 24 hours prior to departure."
                          className="w-full rounded-[8px] border border-[#D8CFC0] bg-white px-4 py-3 text-sm text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                        />
                      </div>

                      {(pkg.importantInfoSections || []).length > 0 && (
                        <div className="grid md:grid-cols-2 gap-4">
                          {(pkg.importantInfoSections || []).map((section, secIdx) => (
                            <div
                              key={secIdx}
                              className="rounded-[10px] border border-[#E4DDD0] bg-[#FAF7F2]/60 p-4 space-y-3"
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={section.title}
                                  onChange={(e) => {
                                    const nextSec = [...(pkg.importantInfoSections || [])];
                                    nextSec[secIdx] = { ...section, title: e.target.value };
                                    updatePackage(pIdx, { ...pkg, importantInfoSections: nextSec });
                                  }}
                                  placeholder="Subsection title (e.g. Know Before You Go)"
                                  className="flex-1 rounded-[8px] border border-[#D8CFC0] bg-white px-3 py-2 text-sm font-semibold text-[#163326] focus:border-[#163326] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextSec = (pkg.importantInfoSections || []).filter((_, i) => i !== secIdx);
                                    updatePackage(pIdx, { ...pkg, importantInfoSections: nextSec });
                                  }}
                                  className="h-9 w-9 flex items-center justify-center rounded-[8px] text-rose-600 hover:bg-rose-50"
                                  aria-label="Remove subsection"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                              <textarea
                                rows={4}
                                value={(section.content || []).join('\n')}
                                onChange={(e) => {
                                  const nextSec = [...(pkg.importantInfoSections || [])];
                                  nextSec[secIdx] = { ...section, content: e.target.value.split('\n') };
                                  updatePackage(pIdx, { ...pkg, importantInfoSections: nextSec });
                                }}
                                placeholder="One bullet point per line..."
                                className="w-full rounded-[8px] border border-[#D8CFC0] bg-white p-3 text-xs text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
