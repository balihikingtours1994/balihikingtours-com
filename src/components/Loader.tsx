import { useEffect } from 'react';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME, DEFAULT_BRAND_TAGLINE } from '../lib/brandDefaults';
import SmartImage from './SmartImage';
import { scrollPageToTop } from './ScrollToTop';

export default function Loader({ fullScreen = true }: { fullScreen?: boolean }) {
  const { settings, hydrated } = useSettings();
  const hasResolvedBrand =
    hydrated && Boolean(settings?.siteName && settings.siteName !== DEFAULT_BRAND_NAME);
  const siteName = hasResolvedBrand ? settings!.siteName : '';
  const tagline = hasResolvedBrand
    ? settings?.companyProfile?.tagline || DEFAULT_BRAND_TAGLINE
    : '';

  useEffect(() => {
    if (!fullScreen) return;
    return () => {
      if (typeof window !== 'undefined' && !window.location.hash) {
        scrollPageToTop();
        window.requestAnimationFrame(() => {
          if (!window.location.hash) scrollPageToTop();
        });
      }
    };
  }, [fullScreen]);

  return (
    <div
      className={
        fullScreen
          ? 'fixed inset-0 z-[999] flex flex-col items-center justify-center bg-[#FAF7F2] px-6'
          : 'flex flex-col items-center justify-center p-12'
      }
    >
      <div className="flex flex-col items-center text-center space-y-4">
        {settings?.logoURL ? (
          <div className="h-12 w-44 flex items-center justify-center">
            <SmartImage
              src={settings.logoURL}
              alt={siteName || 'Loading'}
              aspectRatio="auto"
              containerClassName="h-full w-auto bg-transparent mix-blend-multiply"
              className="h-full w-auto object-contain"
              priority
            />
          </div>
        ) : siteName ? (
          <p className="text-2xl sm:text-3xl font-bold font-serif tracking-tight text-[#163326]">
            {siteName}
          </p>
        ) : null}

        <div className="h-6 w-6 rounded-full border-2 border-[#E6DDD0] border-t-[#B86B1E] animate-spin" />

        {tagline ? (
          <p className="text-[11px] font-semibold text-[#5A6760] uppercase tracking-[0.18em]">
            {tagline}
          </p>
        ) : null}
      </div>
    </div>
  );
}
