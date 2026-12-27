import React, { useRef, useState } from 'react';
import { Upload, Loader2, Trash2, CheckCircle2, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { uploadImageToR2, type ImageUploadProfile, type R2UploadResult } from '../../lib/r2Media';
import SmartImage from '../SmartImage';
import { cn } from '../../lib/utils';

interface R2ImageUploaderProps {
  value?: string;
  onChange: (url: string, meta?: R2UploadResult) => void;
  onOpenGallery?: () => void;
  profile?: ImageUploadProfile;
  label?: string;
  helperText?: string;
  aspectRatio?: 'square' | 'video' | 'standard' | 'wide' | 'auto';
  compact?: boolean;
  className?: string;
}

export default function R2ImageUploader({
  value,
  onChange,
  onOpenGallery,
  profile = 'general',
  label,
  helperText,
  aspectRatio = 'standard',
  compact = false,
  className,
}: R2ImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastMeta, setLastMeta] = useState<R2UploadResult | null>(null);

  const handleFileChange = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose a valid image file (JPG, PNG, WebP).');
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const result = await uploadImageToR2(file, profile);
      setLastMeta(result);
      onChange(result.url, result);
    } catch (err: any) {
      console.error('[R2ImageUploader] Upload failed:', err);
      setError(err?.message || 'Upload failed. Please try a smaller image or verify permissions.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className={cn('space-y-2', className)}>
      {label && (
        <label className="block text-xs font-semibold tracking-wide text-[#163326]">
          {label}
        </label>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleFileChange(e.target.files?.[0])}
      />

      {value ? (
        <div
          className={cn(
            'rounded-[10px] border border-[#E4DDD0] bg-[#FAF7F2] overflow-hidden',
            compact ? 'flex items-center gap-3 p-2.5' : 'p-3 space-y-3'
          )}
        >
          <div
            className={cn(
              'overflow-hidden rounded-[8px] border border-[#E4DDD0] bg-[#F3EDE2] shrink-0',
              compact ? 'w-24 h-16' : 'w-full max-w-sm'
            )}
          >
            <SmartImage
              src={value}
              alt={label || 'Uploaded image preview'}
              aspectRatio={compact ? 'auto' : aspectRatio}
              className="w-full h-full object-cover"
            />
          </div>

          <div className={cn('flex-1 min-w-0', compact ? 'space-y-1.5' : 'space-y-2')}>
            {lastMeta && (
              <div className="flex items-center gap-1.5 text-xs text-[#163326] font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                <span className="tabular-nums">
                  Compressed {lastMeta.originalSizeKb} KB → {lastMeta.compressedSizeKb} KB WebP
                  {lastMeta.percentSaved > 0 ? ` (-${lastMeta.percentSaved}%)` : ''}
                </span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-[8px] bg-white border border-[#D8CFC0] text-xs font-semibold text-[#163326] hover:bg-[#F3EDE2] transition-colors disabled:opacity-50 cursor-pointer"
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                <span>{uploading ? 'Compressing & Uploading…' : 'Replace Image'}</span>
              </button>
              {onOpenGallery && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={onOpenGallery}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-[8px] bg-[#163326] text-xs font-semibold text-white hover:bg-[#1E4433] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>Choose from Gallery</span>
                </button>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => {
                  setLastMeta(null);
                  setError(null);
                  onChange('');
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-[8px] bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remove</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            'w-full rounded-[10px] border border-dashed border-[#D8CFC0] bg-[#FAF7F2] flex flex-col items-center justify-center text-center',
            compact ? 'py-5 px-4' : 'py-7 px-6'
          )}
        >
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="flex flex-col items-center justify-center cursor-pointer disabled:opacity-60 group"
          >
            <div className="h-10 w-10 rounded-[8px] bg-white border border-[#E4DDD0] group-hover:border-[#B86B1E] flex items-center justify-center text-[#163326] mb-2.5 transition-colors">
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin text-[#B86B1E]" />
              ) : (
                <Upload className="h-5 w-5 text-[#B86B1E]" />
              )}
            </div>
            <p className="text-sm font-semibold text-[#163326]">
              {uploading ? 'Compressing & saving to Media Library…' : 'Upload image'}
            </p>
            <p className="text-xs text-[#163326]/65 mt-1">
              {helperText || 'Automatically compressed to WebP and saved in your Media Library'}
            </p>
          </button>

          {onOpenGallery && (
            <button
              type="button"
              disabled={uploading}
              onClick={onOpenGallery}
              className="mt-3.5 inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-[8px] bg-white border border-[#D8CFC0] hover:border-[#163326] text-xs font-semibold text-[#163326] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <ImageIcon className="h-3.5 w-3.5 text-[#B86B1E]" />
              <span>Choose from Gallery</span>
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          <ImageIcon className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
