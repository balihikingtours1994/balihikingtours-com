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
  Sparkles,
} from 'lucide-react';
import type { AddOn, AddOnCategory, AddOnUnit } from '../../types';
import { ADDON_CATEGORY_LABELS } from '../../lib/packageLogistics';
import { uploadImage } from '../../lib/r2Media';
import { cn } from '../../lib/utils';
import SmartImage from '../SmartImage';

interface TourAddOnsManagerProps {
  items: AddOn[];
  onChange: (next: AddOn[]) => void;
  formatPrice: (amount: number) => string;
  openMediaGallery?: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

const UNIT_OPTIONS: { value: AddOnUnit; label: string }[] = [
  { value: 'per person', label: 'Per Person' },
  { value: 'per booking', label: 'Per Booking' },
  { value: 'per item', label: 'Per Item' },
  { value: 'per car', label: 'Per Vehicle' },
];

const CATEGORY_OPTIONS: { value: AddOnCategory; label: string }[] = [
  { value: 'photo', label: 'Photo & Video' },
  { value: 'food', label: 'Food & Lunch' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'experience', label: 'Experience' },
  { value: 'other', label: 'Other Extra' },
];

const EMPTY_DRAFT = (): {
  id: string;
  name: string;
  category: AddOnCategory;
  description: string;
  image: string;
  price: string;
  unit: AddOnUnit;
} => ({
  id: '',
  name: '',
  category: 'other',
  description: '',
  image: '',
  price: '',
  unit: 'per person',
});

export function formatAddOnUnitLabel(unit?: string): string {
  if (unit === 'per car') return 'per vehicle';
  if (unit === 'per booking') return 'per booking';
  if (unit === 'per item') return 'per item';
  return 'per person';
}

export default function TourAddOnsManager({
  items,
  onChange,
  formatPrice,
  openMediaGallery,
}: TourAddOnsManagerProps) {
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
      name: target.name || '',
      category: target.category || 'other',
      description: target.description || '',
      image: target.image || '',
      price: String(target.price ?? 0),
      unit: (target.unit as AddOnUnit) || 'per person',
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
    const trimmedName = draft.name.trim();
    const trimmedImage = draft.image.trim();
    const trimmedDescription = draft.description.trim();
    const numericPrice = Number(draft.price);

    if (!trimmedName) {
      setErrorMsg('Please enter an extra / add-on name.');
      return;
    }
    if (draft.price === '' || Number.isNaN(numericPrice) || numericPrice < 0) {
      setErrorMsg('Please enter a valid price (0 or higher).');
      return;
    }

    const nextAddon: AddOn = {
      id:
        draft.id ||
        `tour_addon_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      category: draft.category,
      description: trimmedDescription,
      image: trimmedImage,
      price: numericPrice,
      unit: draft.unit,
      scope: 'tour',
    };

    if (editingIndex !== null && editingIndex >= 0 && editingIndex < items.length) {
      const updated = [...items];
      updated[editingIndex] = nextAddon;
      onChange(updated);
    } else {
      onChange([...items, nextAddon]);
    }

    closeForm();
  };

  const handleDelete = (index: number) => {
    const updated = items.filter((_, idx) => idx !== index);
    onChange(updated);
    if (editingIndex === index) {
      closeForm();
    }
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
      <div className="bg-[#FAF7F2] p-5 rounded-[10px] border border-[#E6DDD0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-[8px] bg-white border border-[#E6DDD0] flex items-center justify-center text-[#163326] shrink-0">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h4 className="font-bold text-[#15231C] text-base tracking-tight">
              Tour Extras &amp; Bookable Add-Ons
            </h4>
            <p className="text-xs text-[#5A6760] mt-0.5">
              Create bookable extras directly on this tour (e.g., Photographer, Lunch, GoPro / Equipment) and display them in Checkout.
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
            Add Extra / Add-On
          </button>
        )}
      </div>

      {/* Inline Add / Edit Form */}
      {isFormOpen && (
        <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#D8CEC0] space-y-5">
          <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3.5">
            <div>
              <h5 className="font-bold text-[#15231C] text-sm">
                {editingIndex !== null ? 'Edit Tour Extra' : 'New Tour Extra / Add-On'}
              </h5>
              <p className="text-xs text-[#6B7871] mt-0.5">
                Displayed to guests under Optional Extras during Checkout Step 2.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Close extra form"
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

          <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr] gap-5 items-start">
            {/* Optional Image Column */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#5A6760] block">
                Thumbnail <span className="font-normal text-[#8E9B94]">(optional)</span>
              </label>
              <div className="relative aspect-[4/3] w-full rounded-[8px] border border-dashed border-[#D8CEC0] bg-[#FAF7F2] overflow-hidden flex flex-col items-center justify-center">
                {draft.image ? (
                  <>
                    <SmartImage
                      src={draft.image}
                      alt={draft.name || 'Extra preview'}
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
                    className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-3 text-center hover:bg-[#F3EDE2]/60 transition-colors cursor-pointer"
                  >
                    {isUploading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#E85D1A]" />
                    ) : (
                      <Upload className="h-5 w-5 text-[#6B7871]" />
                    )}
                    <span className="text-xs font-semibold text-[#15231C]">
                      {isUploading ? 'Uploading...' : 'Upload Image'}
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
                    Extra Name <span className="text-[#E85D1A]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Professional Photographer, Buffet Lunch, GoPro Rental"
                    value={draft.name}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setDraft((prev) => ({ ...prev, name: e.target.value }));
                    }}
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2.5 text-sm font-medium text-[#15231C] placeholder:text-[#8E9B94] focus:border-[#163326] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Category
                  </label>
                  <select
                    value={draft.category}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, category: e.target.value as AddOnCategory }))
                    }
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:outline-none"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">
                    Price (USD) <span className="text-[#E85D1A]">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="18"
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
                  Pricing Unit
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0]">
                  {UNIT_OPTIONS.map((opt) => {
                    const active = draft.unit === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, unit: opt.value }))}
                        className={cn(
                          'py-2 px-2.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                          active
                            ? 'bg-[#163326] text-white'
                            : 'text-[#5A6760] hover:text-[#15231C] hover:bg-white'
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760] block">
                  Description <span className="font-normal text-[#8E9B94]">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="Short detail guests see at checkout (e.g. 50 edited digital photos delivered via Google Drive)..."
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
                  {editingIndex !== null ? 'Save Extra' : 'Add Extra'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Tour Extras Grid */}
      {items.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item, idx) => (
            <div
              key={item.id || idx}
              className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden flex flex-col justify-between"
            >
              <div className="p-4 flex items-start gap-3">
                {item.image ? (
                  <div className="h-14 w-14 rounded-[8px] overflow-hidden border border-[#EFE8DC] bg-[#FAF7F2] shrink-0">
                    <SmartImage
                      src={item.image}
                      alt={item.name}
                      aspectRatio="auto"
                      objectFit="cover"
                      containerClassName="w-full h-full"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-11 w-11 rounded-[8px] bg-[#FAF7F2] border border-[#EFE8DC] flex items-center justify-center text-[#B86B1E] shrink-0">
                    <Sparkles className="h-4 w-4" />
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <h5 className="font-bold text-sm text-[#15231C] leading-snug">
                    {item.name}
                  </h5>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
                    <span className="font-bold text-[#E85D1A]">
                      {formatPrice(item.price)}
                    </span>
                    <span className="text-[#6B7871]">
                      / {formatAddOnUnitLabel(item.unit)}
                    </span>
                    {item.category && (
                      <>
                        <span className="text-[#D8CEC0]">·</span>
                        <span className="text-[#5A6760]">
                          {ADDON_CATEGORY_LABELS[item.category] || 'Extra'}
                        </span>
                      </>
                    )}
                  </div>
                  {item.description && (
                    <p className="text-xs text-[#5A6760] leading-relaxed line-clamp-2">
                      {item.description}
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#15231C] hover:border-[#E85D1A] hover:text-[#E85D1A] transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(idx)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-xs font-semibold text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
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
              No tour-specific extras yet
            </p>
            <p className="text-xs text-[#6B7871] mt-1">
              Click &ldquo;Add Extra / Add-On&rdquo; above to add photographer, lunch, equipment, or other bookable extras right on this tour.
            </p>
          </div>
        )
      )}
    </div>
  );
}
