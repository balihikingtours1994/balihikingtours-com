import React, { useState, useRef, type ChangeEvent } from 'react';
import {
  Plus,
  Trash2,
  Pencil,
  Upload,
  Loader2,
  Image as ImageIcon,
  X,
  Car,
  Users,
  CheckCircle2,
} from 'lucide-react';
import type { TransportOption } from '../../types';
import { uploadImage } from '../../lib/r2Media';
import { cn } from '../../lib/utils';
import SmartImage from '../SmartImage';

interface TourTransportUpgradesManagerProps {
  customTransports: TransportOption[];
  onChangeCustomTransports: (next: TransportOption[]) => void;
  globalTransports: TransportOption[];
  selectedGlobalIds: string[];
  onChangeSelectedGlobalIds: (nextIds: string[]) => void;
  formatPrice: (amount: number) => string;
  openMediaGallery?: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

const EMPTY_VEHICLE_DRAFT = () => ({
  id: '',
  name: '',
  maxCapacity: '5',
  price: '',
  priceType: 'per_car' as 'per_car' | 'per_person',
  description: '',
  image: '',
  upgradesToPrivate: true,
});

export default function TourTransportUpgradesManager({
  customTransports,
  onChangeCustomTransports,
  globalTransports,
  selectedGlobalIds,
  onChangeSelectedGlobalIds,
  formatPrice,
  openMediaGallery,
}: TourTransportUpgradesManagerProps) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState(EMPTY_VEHICLE_DRAFT());
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Filter out legacy 'meet' free items from the global fleet list so only real vehicle upgrades appear
  const upgradeableGlobalFleet = globalTransports.filter((t) => t.type !== 'meet');

  const openCreateForm = () => {
    setEditingIndex(null);
    setDraft(EMPTY_VEHICLE_DRAFT());
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const openEditForm = (idx: number) => {
    const target = customTransports[idx];
    if (!target) return;
    setEditingIndex(idx);
    setDraft({
      id: target.id,
      name: target.name || '',
      maxCapacity: String(target.maxCapacity || 5),
      price: String(target.price ?? 0),
      priceType: target.priceType === 'per_person' ? 'per_person' : 'per_car',
      description: target.description || '',
      image: target.image || '',
      upgradesToPrivate: target.upgradesToPrivate !== false,
    });
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingIndex(null);
    setDraft(EMPTY_VEHICLE_DRAFT());
    setErrorMsg(null);
  };

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setErrorMsg(null);
    try {
      const uploadedUrl = await uploadImage(file, 'general');
      setDraft((prev) => ({ ...prev, image: uploadedUrl }));
    } catch (err: any) {
      setErrorMsg(`Upload failed: ${err?.message || 'Try again.'}`);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveDraft = () => {
    const trimmedName = draft.name.trim();
    const numericCap = Math.max(1, Math.floor(Number(draft.maxCapacity) || 0));
    const numericPrice = Number(draft.price);

    if (!trimmedName) {
      setErrorMsg('Please enter a vehicle type or name (e.g. Toyota Innova Reborn).');
      return;
    }
    if (!numericCap || numericCap < 1) {
      setErrorMsg('Please enter a valid passenger capacity (at least 1).');
      return;
    }
    if (draft.price === '' || Number.isNaN(numericPrice) || numericPrice < 0) {
      setErrorMsg('Please enter a valid upgrade price (0 or higher).');
      return;
    }

    const nextOption: TransportOption = {
      id:
        draft.id ||
        `tour_veh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      type: 'private',
      carType: trimmedName,
      maxCapacity: numericCap,
      price: numericPrice,
      priceType: draft.priceType,
      description: draft.description.trim(),
      image: draft.image.trim(),
      upgradesToPrivate: draft.upgradesToPrivate,
      isUpgrade: true,
    };

    if (editingIndex !== null && editingIndex >= 0 && editingIndex < customTransports.length) {
      const updated = [...customTransports];
      updated[editingIndex] = nextOption;
      onChangeCustomTransports(updated);
    } else {
      onChangeCustomTransports([...customTransports, nextOption]);
    }
    closeForm();
  };

  const toggleGlobalVehicle = (id: string) => {
    if (selectedGlobalIds.includes(id)) {
      onChangeSelectedGlobalIds(selectedGlobalIds.filter((item) => item !== id));
    } else {
      onChangeSelectedGlobalIds([...selectedGlobalIds, id]);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="bg-[#FAF7F2] p-5 rounded-[10px] border border-[#E6DDD0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-[8px] bg-white border border-[#E6DDD0] flex items-center justify-center text-[#163326] shrink-0">
            <Car className="h-5 w-5" />
          </div>
          <div>
            <h4 className="font-bold text-[#15231C] text-base tracking-tight">
              Optional Vehicle Upgrades
            </h4>
            <p className="text-xs text-[#5A6760] mt-0.5">
              Base transfer mode (Meet on Location, Shared, or Private Pickup) is set per Package. Configure optional vehicle upgrades here with capacity and surcharge—auto-filtered by group size at checkout.
            </p>
          </div>
        </div>

        {!isFormOpen && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center justify-center gap-2 bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Vehicle Upgrade
          </button>
        )}
      </div>

      {/* Inline Tour-Specific Vehicle Upgrade Form */}
      {isFormOpen && (
        <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#D8CEC0] space-y-5">
          <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3.5">
            <div>
              <h5 className="font-bold text-[#15231C] text-sm">
                {editingIndex !== null ? 'Edit Vehicle Upgrade' : 'New Vehicle Upgrade'}
              </h5>
              <p className="text-xs text-[#6B7871] mt-0.5">
                Enter the upgrade surcharge above the package&rsquo;s included base transport.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="h-8 w-8 rounded-[8px] border border-[#E6DDD0] flex items-center justify-center text-[#5A6760] hover:text-[#15231C] cursor-pointer"
              aria-label="Close vehicle form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-[8px] bg-[#FDF2F2] border border-[#F2D5D3] px-4 py-2.5 text-xs font-semibold text-[#9E3B33]">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[190px_1fr] gap-5 items-start">
            {/* Optional Vehicle Image */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#5A6760] block">
                Photo <span className="font-normal text-[#8E9B94]">(optional)</span>
              </label>
              <div className="relative aspect-[16/10] w-full rounded-[8px] border border-dashed border-[#D8CEC0] bg-[#FAF7F2] overflow-hidden flex flex-col items-center justify-center">
                {draft.image ? (
                  <>
                    <SmartImage
                      src={draft.image}
                      alt={draft.name || 'Vehicle preview'}
                      aspectRatio="auto"
                      objectFit="cover"
                      containerClassName="w-full h-full"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/45 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-[6px] bg-white text-[#15231C] text-xs font-semibold cursor-pointer"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, image: '' }))}
                        className="px-2.5 py-1 rounded-[6px] bg-red-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="w-full h-full flex flex-col items-center justify-center gap-1 p-3 hover:bg-[#F3EDE2]/60 transition-colors cursor-pointer"
                  >
                    {isUploading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#E85D1A]" />
                    ) : (
                      <Upload className="h-4 w-4 text-[#6B7871]" />
                    )}
                    <span className="text-xs font-semibold text-[#15231C]">
                      {isUploading ? 'Uploading...' : 'Upload Photo'}
                    </span>
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageFileChange}
                  className="hidden"
                />
              </div>
              {openMediaGallery && (
                <button
                  type="button"
                  onClick={() =>
                    openMediaGallery((urls) => {
                      if (urls[0]) setDraft((prev) => ({ ...prev, image: urls[0] }));
                    }, false)
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-[#D8CEC0] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#163326] cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-[#B86B1E]" />
                  Media Gallery
                </button>
              )}
            </div>

            {/* 4 Core Fields + Optional Notes */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-5 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Vehicle Type / Name <span className="text-[#E85D1A]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Toyota Innova Reborn"
                    value={draft.name}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, name: e.target.value }));
                    }}
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Max Pax <span className="text-[#E85D1A]">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    placeholder="5"
                    value={draft.maxCapacity}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, maxCapacity: e.target.value }));
                    }}
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2.5 text-sm font-semibold text-[#15231C] tabular-nums focus:border-[#163326] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Upgrade ($) <span className="text-[#E85D1A]">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="35"
                    value={draft.price}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, price: e.target.value }));
                    }}
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2.5 text-sm font-semibold text-[#15231C] tabular-nums focus:border-[#163326] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Pricing Unit
                  </label>
                  <select
                    value={draft.priceType}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        priceType: e.target.value === 'per_person' ? 'per_person' : 'per_car',
                      }))
                    }
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2.5 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none"
                  >
                    <option value="per_car">Per Vehicle</option>
                    <option value="per_person">Per Person</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Short Comfort Note <span className="font-normal text-[#8E9B94]">(optional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Spacious captain seats, extra luggage room, bottled water"
                    value={draft.description}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, description: e.target.value }))
                    }
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2 text-xs text-[#15231C] focus:border-[#163326] focus:outline-none"
                  />
                </div>

                <label className="flex items-start gap-2.5 pt-4 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={draft.upgradesToPrivate}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, upgradesToPrivate: e.target.checked }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-[#D8CEC0] text-[#163326] focus:ring-[#163326]"
                  />
                  <span className="text-xs text-[#5A6760] leading-snug">
                    <strong className="text-[#15231C]">Private door-to-door pickup</strong> — if chosen on a Shared package, collects guest&rsquo;s hotel/villa pickup address.
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeForm}
                  className="px-4 py-2 rounded-[8px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#5A6760] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={isUploading}
                  className="px-5 py-2 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {editingIndex !== null ? 'Save Vehicle' : 'Add Vehicle'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tour-Specific Vehicle Upgrades List */}
      {customTransports.length > 0 && (
        <div className="space-y-3">
          <h5 className="text-xs font-bold uppercase tracking-wider text-[#64756B]">
            Tour-Specific Vehicle Upgrades ({customTransports.length})
          </h5>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {customTransports.map((veh, idx) => (
              <div
                key={veh.id || idx}
                className="bg-white rounded-[10px] border border-[#E6DDD0] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  {veh.image ? (
                    <div className="h-12 w-16 rounded-[6px] overflow-hidden border border-[#E6DDD0] bg-[#FAF7F2] shrink-0">
                      <SmartImage
                        src={veh.image}
                        alt={veh.name}
                        aspectRatio="auto"
                        objectFit="cover"
                        containerClassName="w-full h-full"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="h-10 w-10 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] flex items-center justify-center text-[#163326] shrink-0">
                      <Car className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm text-[#15231C] leading-snug truncate">
                      {veh.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs mt-0.5 tabular-nums">
                      <span className="font-bold text-[#E85D1A]">
                        +{formatPrice(veh.price)} / {veh.priceType === 'per_person' ? 'person' : 'vehicle'}
                      </span>
                      <span className="text-[#D8CEC0]">·</span>
                      <span className="inline-flex items-center gap-1 text-[#5A6760] font-medium">
                        <Users className="h-3 w-3" />
                        Up to {veh.maxCapacity || 4} pax
                      </span>
                    </div>
                    {veh.description && (
                      <p className="text-xs text-[#6B7871] mt-1 line-clamp-2">{veh.description}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#EFE8DC]">
                  <button
                    type="button"
                    onClick={() => openEditForm(idx)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#15231C] hover:border-[#E85D1A] hover:text-[#E85D1A] cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeCustomTransports(customTransports.filter((_, i) => i !== idx))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Attach Reusable Global Fleet Upgrades */}
      <div className="space-y-3 pt-2 border-t border-[#E6DDD0]">
        <div>
          <h5 className="text-xs font-bold uppercase tracking-wider text-[#64756B]">
            Attach Reusable Fleet Upgrades ({selectedGlobalIds.length} selected)
          </h5>
          <p className="text-xs text-[#6B7871] mt-0.5">
            Click any fleet vehicle below to offer it as an optional upgrade on this tour.
          </p>
        </div>

        {upgradeableGlobalFleet.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {upgradeableGlobalFleet.map((t) => {
              const isSelected = selectedGlobalIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleGlobalVehicle(t.id)}
                  className={cn(
                    'text-left p-4 rounded-[10px] border transition-colors flex items-start gap-3 cursor-pointer',
                    isSelected
                      ? 'border-[#163326] bg-[#FAF7F2] ring-1 ring-[#163326]/15'
                      : 'border-[#E6DDD0] bg-white hover:border-[#C9BFA9]'
                  )}
                >
                  <div
                    className={cn(
                      'h-5 w-5 rounded-[5px] border flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                      isSelected ? 'bg-[#163326] border-[#163326] text-white' : 'border-[#CFC5B4] bg-white'
                    )}
                  >
                    {isSelected && <CheckCircle2 className="h-3.5 w-3.5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm text-[#15231C] leading-snug truncate">
                      {t.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs mt-1 tabular-nums">
                      <span className="font-bold text-[#E85D1A]">
                        +{formatPrice(t.price)} / {t.priceType === 'per_person' ? 'person' : 'vehicle'}
                      </span>
                      {t.maxCapacity && (
                        <>
                          <span className="text-[#D8CEC0]">·</span>
                          <span className="text-[#5A6760] font-medium">
                            Up to {t.maxCapacity} pax
                          </span>
                        </>
                      )}
                    </div>
                    {t.description && (
                      <p className="text-xs text-[#6B7871] mt-1 line-clamp-1">{t.description}</p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="py-6 px-4 text-center rounded-[10px] border border-dashed border-[#D8CEC0] bg-white text-xs text-[#6B7871]">
            No reusable fleet upgrades yet. Add tour-specific upgrades above or create reusable vehicles in <strong>Global Transports</strong>.
          </div>
        )}
      </div>
    </div>
  );
}
