import React, { useState, useRef, type ChangeEvent } from 'react';
import {
  Plus,
  Trash2,
  Pencil,
  Upload,
  Loader2,
  Image as ImageIcon,
  X,
  ArrowUp,
  ArrowDown,
  Route,
  Clock,
} from 'lucide-react';
import type { ExtendedItineraryStop } from '../../types';
import { uploadImage } from '../../lib/r2Media';
import { cn } from '../../lib/utils';
import SmartImage from '../SmartImage';

interface ExtendedItineraryManagerProps {
  items: ExtendedItineraryStop[];
  onChange: (next: ExtendedItineraryStop[]) => void;
  maxStops?: number;
  onMaxStopsChange?: (maxStops: number | undefined) => void;
  formatPrice: (amount: number) => string;
  openMediaGallery?: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

const EMPTY_DRAFT = () => ({
  id: '',
  title: '',
  description: '',
  extraDuration: '+1.5 hrs',
  price: '',
  unit: 'per_booking' as 'per_person' | 'per_booking',
  image: '',
});

export default function ExtendedItineraryManager({
  items,
  onChange,
  maxStops,
  onMaxStopsChange,
  formatPrice,
  openMediaGallery,
}: ExtendedItineraryManagerProps) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState(EMPTY_DRAFT());
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const openCreateForm = () => {
    setEditingIndex(null);
    setDraft(EMPTY_DRAFT());
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const openEditForm = (index: number) => {
    const target = items[index];
    if (!target) return;
    setEditingIndex(index);
    setDraft({
      id: target.id,
      title: target.title || '',
      description: target.description || '',
      extraDuration: target.extraDuration || '',
      price: String(target.price ?? 0),
      unit: target.unit === 'per_person' ? 'per_person' : 'per_booking',
      image: target.image || '',
    });
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingIndex(null);
    setDraft(EMPTY_DRAFT());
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
      setErrorMsg(
        `Image upload failed: ${err?.message || 'Please check your connection and try again.'}`
      );
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveDraft = () => {
    const trimmedTitle = draft.title.trim();
    const numericPrice = Number(draft.price);

    if (!trimmedTitle) {
      setErrorMsg('Please enter an extra stop or destination title.');
      return;
    }
    if (draft.price === '' || Number.isNaN(numericPrice) || numericPrice < 0) {
      setErrorMsg('Please enter a valid additional price (0 or higher).');
      return;
    }

    const nextStop: ExtendedItineraryStop = {
      id:
        draft.id ||
        `ext_stop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: trimmedTitle,
      description: draft.description.trim(),
      extraDuration: draft.extraDuration.trim(),
      price: numericPrice,
      unit: draft.unit,
      image: draft.image.trim(),
    };

    if (editingIndex !== null && editingIndex >= 0 && editingIndex < items.length) {
      const updated = [...items];
      updated[editingIndex] = nextStop;
      onChange(updated);
    } else {
      onChange([...items, nextStop]);
    }
    closeForm();
  };

  const handleDelete = (index: number) => {
    onChange(items.filter((_, idx) => idx !== index));
    if (editingIndex === index) closeForm();
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= items.length) return;
    const updated = [...items];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, moved);
    onChange(updated);
  };

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="bg-[#FAF7F2] p-5 rounded-[10px] border border-[#E6DDD0] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-[8px] bg-white border border-[#E6DDD0] flex items-center justify-center text-[#163326] shrink-0">
            <Route className="h-5 w-5" />
          </div>
          <div>
            <h4 className="font-bold text-[#15231C] text-base tracking-tight">
              Extended Itinerary (Optional Extra Stops)
            </h4>
            <p className="text-xs text-[#5A6760] mt-0.5">
              Let guests add 1 or 2 nearby destinations for an extra charge during checkout. Shown separately from service extras.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onMaxStopsChange && (
            <label className="flex items-center gap-2 text-xs font-semibold text-[#5A6760] bg-white border border-[#E6DDD0] rounded-[8px] px-3 py-2">
              <span className="whitespace-nowrap">Max extra stops:</span>
              <select
                value={maxStops && maxStops > 0 ? String(maxStops) : '0'}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onMaxStopsChange(val > 0 ? val : undefined);
                }}
                className="bg-transparent font-bold text-[#15231C] focus:outline-none cursor-pointer"
              >
                <option value="0">Unlimited</option>
                <option value="1">Up to 1 stop</option>
                <option value="2">Up to 2 stops</option>
                <option value="3">Up to 3 stops</option>
                <option value="4">Up to 4 stops</option>
              </select>
            </label>
          )}

          {!isFormOpen && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center justify-center gap-2 bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Extra Stop
            </button>
          )}
        </div>
      </div>

      {/* Inline Add / Edit Form */}
      {isFormOpen && (
        <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#D8CEC0] space-y-5">
          <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3.5">
            <div>
              <h5 className="font-bold text-[#15231C] text-sm">
                {editingIndex !== null ? 'Edit Extra Stop' : 'New Extra Destination Stop'}
              </h5>
              <p className="text-xs text-[#6B7871] mt-0.5">
                Guests can check off this stop under &ldquo;Extend Your Itinerary&rdquo; in Checkout Step 2.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Close extra stop form"
              className="h-8 w-8 rounded-[8px] border border-[#E6DDD0] flex items-center justify-center text-[#5A6760] hover:text-[#15231C] hover:bg-[#FAF7F2] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-[8px] bg-[#FDF2F2] border border-[#F2D5D3] px-4 py-2.5 text-xs font-semibold text-[#9E3B33]">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[210px_1fr] gap-5 items-start">
            {/* Optional Image Column */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#5A6760] block">
                Photo <span className="font-normal text-[#8E9B94]">(optional)</span>
              </label>
              <div className="relative aspect-[16/10] w-full rounded-[8px] border border-dashed border-[#D8CEC0] bg-[#FAF7F2] overflow-hidden flex flex-col items-center justify-center">
                {draft.image ? (
                  <>
                    <SmartImage
                      src={draft.image}
                      alt={draft.title || 'Extra stop preview'}
                      aspectRatio="auto"
                      objectFit="cover"
                      containerClassName="w-full h-full"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/45 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploading}
                        className="px-2.5 py-1.5 rounded-[6px] bg-white text-[#15231C] text-xs font-semibold cursor-pointer"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, image: '' }))}
                        className="px-2.5 py-1.5 rounded-[6px] bg-red-600 text-white text-xs font-semibold cursor-pointer"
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
                    className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-3 text-center hover:bg-[#F3EDE2]/60 transition-colors cursor-pointer"
                  >
                    {isUploading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#E85D1A]" />
                    ) : (
                      <Upload className="h-5 w-5 text-[#6B7871]" />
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
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-[#D8CEC0] bg-[#FAF7F2] hover:border-[#163326] px-3 py-1.5 text-xs font-semibold text-[#163326] transition-colors cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-[#B86B1E]" />
                  Media Gallery
                </button>
              )}

              <input
                type="url"
                placeholder="Or paste image URL..."
                value={draft.image}
                onChange={(e) => setDraft((prev) => ({ ...prev, image: e.target.value }))}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-2.5 py-1.5 text-xs text-[#15231C] placeholder:text-[#8E9B94] focus:border-[#163326] focus:outline-none"
              />
            </div>

            {/* Fields Column */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-6 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Destination / Stop Name <span className="text-[#E85D1A]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Tegenungan Waterfall Visit"
                    value={draft.title}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, title: e.target.value }));
                    }}
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2.5 text-sm font-medium text-[#15231C] placeholder:text-[#8E9B94] focus:border-[#163326] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Extra Duration
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. +1.5 hrs"
                    value={draft.extraDuration}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, extraDuration: e.target.value }))
                    }
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2.5 text-sm font-medium text-[#15231C] placeholder:text-[#8E9B94] focus:border-[#163326] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Extra Charge (USD) <span className="text-[#E85D1A]">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="20"
                    value={draft.price}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, price: e.target.value }));
                    }}
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2.5 text-sm font-semibold text-[#15231C] tabular-nums placeholder:text-[#8E9B94] focus:border-[#163326] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760] block">
                  Pricing Basis
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] max-w-md">
                  {[
                    { value: 'per_booking' as const, label: 'Per Booking (Flat Rate)' },
                    { value: 'per_person' as const, label: 'Per Person' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, unit: opt.value }))}
                      className={cn(
                        'py-2 px-3 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                        draft.unit === opt.value
                          ? 'bg-[#163326] text-white'
                          : 'text-[#5A6760] hover:text-[#15231C] hover:bg-white'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760] block">
                  Short Description
                </label>
                <textarea
                  rows={2}
                  placeholder="Describe what's included in this extra stop (e.g. driver detour + waiting time, entrance ticket status)..."
                  value={draft.description}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, description: e.target.value }))
                  }
                  className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2 text-sm text-[#15231C] placeholder:text-[#8E9B94] focus:border-[#163326] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeForm}
                  className="px-4 py-2 rounded-[8px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#5A6760] hover:text-[#15231C] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={isUploading}
                  className="px-5 py-2 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {editingIndex !== null ? 'Save Stop' : 'Add Stop'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Extra Stops Grid */}
      {items.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((stop, idx) => (
            <div
              key={stop.id || idx}
              className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden flex flex-col justify-between"
            >
              <div>
                {stop.image && (
                  <div className="aspect-[16/9] w-full bg-[#FAF7F2] border-b border-[#EFE8DC] overflow-hidden">
                    <SmartImage
                      src={stop.image}
                      alt={stop.title}
                      aspectRatio="auto"
                      objectFit="cover"
                      containerClassName="w-full h-full"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="p-4 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h5 className="font-bold text-sm text-[#15231C] leading-snug">
                      {stop.title}
                    </h5>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                    <span className="font-bold text-[#E85D1A]">
                      +{formatPrice(stop.price)}
                    </span>
                    <span className="text-[#6B7871]">
                      / {stop.unit === 'per_person' ? 'person' : 'booking'}
                    </span>
                    {stop.extraDuration && (
                      <>
                        <span className="text-[#D8CEC0]">·</span>
                        <span className="inline-flex items-center gap-1 text-[#5A6760] font-medium">
                          <Clock className="h-3 w-3" />
                          {stop.extraDuration}
                        </span>
                      </>
                    )}
                  </div>
                  {stop.description && (
                    <p className="text-xs text-[#5A6760] leading-relaxed line-clamp-2 pt-0.5">
                      {stop.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="px-4 py-2.5 border-t border-[#EFE8DC] bg-[#FAF7F2]/50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleMove(idx, -1)}
                    disabled={idx === 0}
                    title="Move earlier"
                    className="h-7 w-7 rounded-[6px] border border-[#E6DDD0] bg-white flex items-center justify-center text-[#5A6760] hover:text-[#15231C] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(idx, 1)}
                    disabled={idx === items.length - 1}
                    title="Move later"
                    className="h-7 w-7 rounded-[6px] border border-[#E6DDD0] bg-white flex items-center justify-center text-[#5A6760] hover:text-[#15231C] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditForm(idx)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#15231C] hover:border-[#E85D1A] hover:text-[#E85D1A] transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(idx)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E6DDD0] bg-white text-xs font-semibold text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        !isFormOpen && (
          <div className="py-8 px-6 text-center rounded-[10px] border border-dashed border-[#D8CEC0] bg-white">
            <p className="text-sm font-semibold text-[#15231C]">
              No extended itinerary stops configured
            </p>
            <p className="text-xs text-[#6B7871] mt-1">
              Click &ldquo;Add Extra Stop&rdquo; above to offer optional extra places (e.g., waterfall, coffee plantation, sunset temple) for an extra fee.
            </p>
          </div>
        )
      )}
    </div>
  );
}
