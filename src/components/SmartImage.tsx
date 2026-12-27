import { useState, useEffect, useRef } from 'react';
import { ImageIcon } from 'lucide-react';
import { cn, sanitizeImageUrl } from '../lib/utils';
import { getCloudflareImageUrl, type CloudflareTransformOptions } from '../lib/cloudflare-images';
import { isFirestoreMediaRef, resolveFirebaseMediaUrl } from '../lib/r2Media';

interface SmartImageProps extends CloudflareTransformOptions {
  src?: string;
  alt: string;
  className?: string;
  containerClassName?: string;
  aspectRatio?: 'square' | 'video' | 'portrait' | 'wide' | 'auto' | 'standard';
  objectFit?: 'cover' | 'contain' | 'fill';
  /** Mark as LCP / highest-priority image (eager load, fetchPriority="high", zero fade-in delay). */
  priority?: boolean;
  /** Eager above-the-fold image (e.g. header logo) without competing for fetchPriority="high". */
  eager?: boolean;
  /** Optional explicit intrinsic HTML width/height attributes for layout stability. */
  imgWidth?: number;
  imgHeight?: number;
}

const optimizeMediaUrl = (url: string, transformOpts?: CloudflareTransformOptions): string => {
  if (!url) return url;
  if (
    url.startsWith('data:') ||
    url.startsWith('blob:') ||
    url.includes('/cdn-cgi/image/')
  ) {
    return url;
  }
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/')) {
    const [prefix, rest] = url.split('/image/upload/');
    if (rest && !rest.startsWith('f_auto') && !rest.startsWith('q_auto')) {
      return `${prefix}/image/upload/f_auto,q_auto/${rest}`;
    }
    return url;
  }
  if (transformOpts && (transformOpts.width || transformOpts.height || transformOpts.quality)) {
    return getCloudflareImageUrl(url, transformOpts);
  }
  return url;
};

const isDirectMediaSource = (url: string) => {
  if (!url) return true;
  return (
    url.startsWith('/') ||
    url.startsWith('data:') ||
    url.startsWith('blob:') ||
    url.includes('.r2.dev') ||
    url.includes('.r2.cloudflarestorage.com') ||
    url.includes('/api/media/') ||
    url.includes('res.cloudinary.com') ||
    url.includes('firebasestorage.googleapis.com') ||
    url.includes('storage.googleapis.com') ||
    url.includes('googleusercontent.com') ||
    url.includes('localhost') ||
    url.includes('127.0.0.1')
  );
};

export default function SmartImage({
  src,
  alt,
  className,
  containerClassName,
  aspectRatio = 'standard',
  objectFit = 'cover',
  priority = false,
  eager = false,
  imgWidth,
  imgHeight,
  width,
  height,
  quality,
  format,
  fit,
}: SmartImageProps) {
  const isImmediatePaint = priority || eager;
  const initialResolved =
    src && !isFirestoreMediaRef(src)
      ? optimizeMediaUrl(sanitizeImageUrl(src), { width, height, quality, format, fit })
      : undefined;

  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(initialResolved);
  const [fallbackStep, setFallbackStep] = useState(0);
  const [isLoaded, setIsLoaded] = useState<boolean>(() => Boolean(isImmediatePaint && initialResolved));
  const [error, setError] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const prevSrcRef = useRef<string | undefined>(src);

  useEffect(() => {
    let active = true;
    const srcChanged = prevSrcRef.current !== src;
    prevSrcRef.current = src;

    if (!src) {
      setResolvedSrc(undefined);
      setIsLoaded(false);
      setError(false);
      setFallbackStep(0);
      return;
    }

    if (isFirestoreMediaRef(src)) {
      setIsLoaded(false);
      setError(false);
      setFallbackStep(0);
      resolveFirebaseMediaUrl(src).then((dataUrl) => {
        if (!active) return;
        if (dataUrl) {
          setResolvedSrc(dataUrl);
        } else {
          setResolvedSrc(undefined);
          setError(true);
        }
      });
    } else {
      const cleaned = optimizeMediaUrl(sanitizeImageUrl(src), { width, height, quality, format, fit });
      setResolvedSrc((prev) => (prev === cleaned ? prev : cleaned));
      if (srcChanged) {
        setError(false);
        setFallbackStep(0);
        setIsLoaded(isImmediatePaint);
      }
    }

    return () => {
      active = false;
    };
  }, [src, width, height, quality, format, fit, isImmediatePaint]);

  useEffect(() => {
    if (!resolvedSrc) return;
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setIsLoaded(true);
    }
  }, [resolvedSrc]);

  const handleImageError = () => {
    if (!src || isFirestoreMediaRef(src)) {
      setError(true);
      return;
    }
    const rawClean = sanitizeImageUrl(src);

    if (fallbackStep === 0 && resolvedSrc && rawClean && resolvedSrc !== rawClean) {
      setFallbackStep(1);
      setResolvedSrc(rawClean);
      return;
    }

    if (
      fallbackStep <= 1 &&
      rawClean &&
      /^https?:\/\//i.test(rawClean) &&
      !rawClean.includes('/api/image-proxy') &&
      !isDirectMediaSource(rawClean)
    ) {
      setFallbackStep(2);
      setResolvedSrc(`/api/image-proxy?url=${encodeURIComponent(rawClean)}`);
      return;
    }

    setError(true);
  };

  const aspectClasses = {
    square: 'aspect-square',
    video: 'aspect-video',
    portrait: 'aspect-[3/4]',
    wide: 'aspect-[21/9]',
    auto: 'h-full w-full',
    standard: 'aspect-[4/3]',
  };

  if (!src || (error && !resolvedSrc)) {
    return (
      <div
        className={cn(
          'relative overflow-hidden bg-[#F3EDE2] flex flex-col items-center justify-center text-[#163326]/50 p-4 text-center border border-[#E4DDD0]',
          aspectRatio === 'auto' ? 'h-full w-full' : aspectClasses[aspectRatio],
          containerClassName
        )}
      >
        <ImageIcon className="h-6 w-6 mb-2 opacity-60" aria-hidden="true" />
        <span className="text-xs font-medium tracking-wide text-[#163326]/65">
          {alt ? alt : 'Media pending upload'}
        </span>
      </div>
    );
  }

  const showPlaceholder = !isImmediatePaint && !isLoaded && !error;

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-[#F3EDE2]',
        aspectRatio === 'auto' ? 'h-full w-full' : aspectClasses[aspectRatio],
        containerClassName
      )}
    >
      {showPlaceholder && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-10 flex items-center justify-center bg-[#F3EDE2] pointer-events-none"
        >
          <div className="w-full h-full animate-pulse bg-[#EAE2D3] flex items-center justify-center">
            <ImageIcon className="h-7 w-7 text-[#163326]/20" aria-hidden="true" />
          </div>
        </div>
      )}

      {error ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#F3EDE2] text-[#163326]/55 p-4 text-center">
          <ImageIcon className="h-6 w-6 mb-2 opacity-60" aria-hidden="true" />
          <span className="text-xs font-medium">Image unavailable</span>
        </div>
      ) : resolvedSrc ? (
        <img
          ref={imgRef}
          src={resolvedSrc}
          alt={alt}
          width={imgWidth}
          height={imgHeight}
          onLoad={() => setIsLoaded(true)}
          onError={handleImageError}
          className={cn(
            'w-full h-full',
            objectFit === 'cover' ? 'object-cover' : objectFit === 'contain' ? 'object-contain' : 'object-fill',
            isImmediatePaint
              ? 'opacity-100'
              : cn('transition-opacity duration-300', isLoaded ? 'opacity-100' : 'opacity-0'),
            className
          )}
          loading={isImmediatePaint ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : eager ? 'auto' : 'low'}
          decoding={priority ? 'sync' : 'async'}
          referrerPolicy="no-referrer"
        />
      ) : null}
    </div>
  );
}
