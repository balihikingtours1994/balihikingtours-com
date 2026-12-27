import React, { useState, useEffect } from 'react';
import { doc, getDoc, setDoc } from '../../lib/convexDb';
import { db } from '../../lib/convexDb';
import {
  SiteSettings,
  CompanyProfile,
  HeroSlide,
  HomePageHeadings,
  FrontPageSectionCopy,
} from '../../types';
import {
  defaultSettings,
  defaultCompanyProfile,
  defaultHomePageHeadings,
} from '../../lib/SettingsContext';
import { DEFAULT_BRAND_NAME, DEFAULT_BRAND_EMAIL } from '../../lib/brandDefaults';
import R2ImageUploader from './R2ImageUploader';
import ThemePresetStudio from './ThemePresetStudio';
import { ensureEmailSafeLogoPng, isEmailUnsafeLogoUrl } from '../../lib/r2Media';
import {
  Save,
  Globe,
  Palette,
  Mail,
  Phone,
  MapPin,
  Type,
  Search,
  Loader2,
  Check,
  Video,
  Instagram,
  Facebook,
  Twitter,
  Music2,
  Bot,
  Trash2,
  ArrowUp,
  ArrowDown,
  Plus,
  Building2,
  Image as ImageIcon,
  Clock,
  ShieldCheck,
  AlertCircle,
  Compass,
} from 'lucide-react';
import { cn } from '../../lib/utils';

type SettingsTab = 'company' | 'branding' | 'hero' | 'theme_seo';

const TAB_ITEMS: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'company', label: 'Company Profile', icon: Building2 },
  { id: 'branding', label: 'Branding & Contact', icon: Globe },
  { id: 'hero', label: 'Hero & Front Page Headings', icon: ImageIcon },
  { id: 'theme_seo', label: 'Design Presets & SEO', icon: Palette },
];

interface GeneralSettingsProps {
  openMediaGallery?: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

export default function GeneralSettings({ openMediaGallery }: GeneralSettingsProps = {}) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('company');
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    async function fetchSettings() {
      try {
        const docRef = doc(db, 'settings', 'general');
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          const raw = snap.data() as Partial<SiteSettings>;
          const mergedCompany: CompanyProfile = {
            ...defaultCompanyProfile,
            ...(raw.companyProfile || {}),
            stats: raw.companyProfile?.stats || defaultCompanyProfile.stats,
            values: raw.companyProfile?.values || defaultCompanyProfile.values,
          };

          // Hydrate heroSlides from legacy heroImages if heroSlides doesn't exist yet
          let heroSlides: HeroSlide[] = raw.heroSlides || [];
          if (heroSlides.length === 0 && raw.heroImages && raw.heroImages.length > 0) {
            heroSlides = raw.heroImages
              .filter((img) => img && !img.includes('ibb.co') && !img.includes('unsplash.com'))
              .map((img, idx) => ({
                id: `slide-${idx + 1}`,
                image: img,
                imageUrl: img,
                badge: mergedCompany.tagline,
                title: mergedCompany.heroHeadline,
                subtitle: '',
                description: mergedCompany.heroSubheadline,
                ctaText: 'Explore Experiences',
                ctaLink: '/tours',
              }));
          }

          const rawHeadings: Partial<HomePageHeadings> = raw.homePageHeadings || {};
          const mergedHeadings: HomePageHeadings = {
            featuredTours: {
              ...defaultHomePageHeadings.featuredTours,
              ...(rawHeadings.featuredTours || {}),
            },
            guestFavorites: {
              ...defaultHomePageHeadings.guestFavorites,
              ...(rawHeadings.guestFavorites || {}),
            },
            values: {
              ...defaultHomePageHeadings.values,
              ...(rawHeadings.values || {}),
            },
            reviews: {
              ...defaultHomePageHeadings.reviews,
              ...(rawHeadings.reviews || {}),
            },
            journal: {
              ...defaultHomePageHeadings.journal,
              ...(rawHeadings.journal || {}),
            },
            spotlight: {
              ...defaultHomePageHeadings.spotlight,
              ...(rawHeadings.spotlight || {}),
            },
          };

          setSettings({
            ...defaultSettings,
            ...raw,
            companyProfile: mergedCompany,
            homePageHeadings: mergedHeadings,
            heroSlides,
          });
        } else {
          setSettings({
            ...defaultSettings,
            companyProfile: defaultCompanyProfile,
            homePageHeadings: defaultHomePageHeadings,
            heroSlides: [],
          });
        }
      } catch (err) {
        console.error('Error loading general settings:', err);
        setSettings({
          ...defaultSettings,
          companyProfile: defaultCompanyProfile,
          homePageHeadings: defaultHomePageHeadings,
          heroSlides: [],
        });
      } finally {
        setLoading(false);
      }
    }
    fetchSettings();
  }, []);

  const updateCompany = (patch: Partial<CompanyProfile>) => {
    setSettings((s) => {
      if (!s) return null;
      const prevCp = {
        ...defaultCompanyProfile,
        ...(s.companyProfile || {}),
      };
      const nextCp: CompanyProfile = {
        ...prevCp,
        ...patch,
      };

      const LEGACY_HERO_TITLES = new Set([
        'Discover Bali at an Unhurried Pace',
        defaultCompanyProfile.heroHeadline,
        prevCp.heroHeadline,
      ]);
      const LEGACY_HERO_SUBTITLES = new Set([
        'Handcrafted private tours, highland cultural immersions, and coastal journeys led by local Balinese specialists.',
        defaultCompanyProfile.heroSubheadline,
        prevCp.heroSubheadline,
      ]);
      const LEGACY_HERO_BADGES = new Set([
        'Curated Private Journeys Across Bali',
        defaultCompanyProfile.tagline,
        prevCp.tagline,
      ]);

      // Keep heroSlides synced when Master Hero Headline / Subtitle / Tagline is edited
      const syncedSlides = (s.heroSlides || []).map((sl) => {
        const nextSlide = { ...sl };
        if (
          patch.heroHeadline !== undefined &&
          (!sl.title || LEGACY_HERO_TITLES.has(sl.title.trim()))
        ) {
          nextSlide.title = patch.heroHeadline;
        }
        if (
          patch.heroSubheadline !== undefined &&
          (!sl.description || LEGACY_HERO_SUBTITLES.has((sl.description || '').trim()))
        ) {
          nextSlide.description = patch.heroSubheadline;
        }
        if (
          patch.tagline !== undefined &&
          (!sl.badge || LEGACY_HERO_BADGES.has((sl.badge || '').trim()))
        ) {
          nextSlide.badge = patch.tagline;
        }
        return nextSlide;
      });

      return {
        ...s,
        companyProfile: nextCp,
        heroSlides: syncedSlides,
      };
    });
  };

  const updateHeroSlides = (slides: HeroSlide[]) => {
    const normalized = slides.map((sl) => {
      const img = sl.image || sl.imageUrl || '';
      return {
        ...sl,
        image: img,
        imageUrl: img,
        title: sl.title ?? '',
        badge: sl.badge ?? '',
        description: sl.description ?? '',
      };
    });
    const imageList = normalized.map((sl) => sl.image || '').filter(Boolean);
    setSettings((s) =>
      s
        ? {
            ...s,
            heroSlides: normalized,
            heroImages: imageList,
            heroImage: imageList[0] || '',
          }
        : null
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMessage(null);

    try {
      const cleanedSlides = (settings.heroSlides || [])
        .map((sl) => {
          const img = sl.image || sl.imageUrl || '';
          return {
            ...sl,
            image: img,
            imageUrl: img,
            title: sl.title ?? '',
            badge: sl.badge ?? '',
            description: sl.description ?? '',
          };
        })
        .filter((sl) => sl.image || (sl.title || '').trim() || (sl.description || '').trim());
      const imageList = cleanedSlides.map((sl) => sl.image || '').filter(Boolean);

      const rawLogo = String(settings.logoURL || '').trim();
      let emailLogoURL = String(settings.emailLogoURL || '').trim();
      let emailLogoSourceURL = String(settings.emailLogoSourceURL || '').trim();
      if (!rawLogo) {
        emailLogoURL = '';
        emailLogoSourceURL = '';
      } else if (!isEmailUnsafeLogoUrl(rawLogo)) {
        emailLogoURL = rawLogo;
        emailLogoSourceURL = rawLogo;
      } else if (!emailLogoURL || isEmailUnsafeLogoUrl(emailLogoURL) || emailLogoSourceURL !== rawLogo) {
        const converted = await ensureEmailSafeLogoPng(rawLogo);
        if (converted) {
          emailLogoURL = converted;
          emailLogoSourceURL = rawLogo;
        }
      }

      const payload: SiteSettings = {
        ...settings,
        emailLogoURL,
        emailLogoSourceURL,
        heroSlides: cleanedSlides,
        heroImages: imageList,
        heroImage: imageList[0] || '',
      };

      await setDoc(doc(db, 'settings', 'general'), payload, { merge: true });
      if (emailLogoURL) {
        await setDoc(
          doc(db, 'settings', 'email_public'),
          { emailLogoURL, updatedAt: new Date().toISOString() },
          { merge: true }
        ).catch(() => {});
      }
      // Immediately clear server/edge SEO & AI catalog caches so updated OG tags go live right away
      fetch('/api/admin/invalidate-seo-cache', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => {});
      setSettings(payload);
      setMessage({
        type: 'success',
        text: `${payload.siteName || DEFAULT_BRAND_NAME} settings and Company Profile saved.`,
      });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="h-64 flex items-center justify-center">
        <Loader2 className="animate-spin h-8 w-8 text-[#163326]" />
      </div>
    );
  }

  const cp = settings.companyProfile || defaultCompanyProfile;
  const slides = settings.heroSlides || [];
  const homeHeadings: HomePageHeadings = {
    ...defaultHomePageHeadings,
    ...(settings.homePageHeadings || {}),
  };

  const updateHomeSectionCopy = (
    sectionKey: keyof HomePageHeadings,
    patch: Partial<FrontPageSectionCopy>
  ) => {
    setSettings((s) => {
      if (!s) return null;
      const currentHeadings = s.homePageHeadings || defaultHomePageHeadings;
      const currentSection = currentHeadings[sectionKey] || defaultHomePageHeadings[sectionKey] || {};
      const nextHeadings: HomePageHeadings = {
        ...defaultHomePageHeadings,
        ...currentHeadings,
        [sectionKey]: {
          ...currentSection,
          ...patch,
        },
      };

      const nextCompany =
        sectionKey === 'values' && patch.heading !== undefined
          ? {
              ...defaultCompanyProfile,
              ...(s.companyProfile || {}),
              aboutStoryTitle: patch.heading,
              storyTitle: patch.heading,
            }
          : s.companyProfile;

      return {
        ...s,
        homePageHeadings: nextHeadings,
        companyProfile: nextCompany,
      };
    });
  };

  const renderFrontPageHeadingsCard = () => {
    const sections: Array<{
      key: keyof HomePageHeadings;
      title: string;
      description: string;
      showCta?: boolean;
      headingFallback?: string;
    }> = [
      {
        key: 'featuredTours',
        title: '1. Curated Collection / Featured Tours Section',
        description: 'Main tour showcase grid right below the hero banner.',
        showCta: true,
      },
      {
        key: 'guestFavorites',
        title: '2. Guest Favorites / Highest Rated Section',
        description: 'Top-rated experiences row shown on the front page.',
      },
      {
        key: 'values',
        title: '3. Why Travel With Us / Core Values Section',
        description: 'Supports {{siteName}} placeholder in the eyebrow or heading.',
        headingFallback: cp.aboutStoryTitle,
      },
      {
        key: 'reviews',
        title: '4. Verified Guest Reviews Section',
        description: 'Testimonial cards section header on the front page.',
      },
      {
        key: 'journal',
        title: '5. Travel Journal / Blog Stories Section',
        description: 'Latest articles and travel guides section on the front page.',
        showCta: true,
      },
      {
        key: 'spotlight',
        title: '6. Bento Spotlight Section (Apple Keynote Layout)',
        description: 'Used when an Apple Keynote design preset is active.',
      },
    ];

    return (
      <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
        <div className="border-b border-[#EFE8DC] pb-3.5">
          <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
            <Type className="h-4 w-4 text-[#B86B1E]" />
            Front Page Section Headings &amp; Subheadings
          </h3>
          <p className="text-xs text-[#5A6760] mt-0.5">
            Customize every heading, eyebrow label, subheading, and button text displayed across the front page. You can also use <code className="bg-[#FAF7F2] px-1 py-0.5 rounded text-[#163326]">{'{{siteName}}'}</code> to dynamically insert your brand name.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {sections.map((sec) => {
            const copy = homeHeadings[sec.key] || defaultHomePageHeadings[sec.key] || {};
            const defaults = defaultHomePageHeadings[sec.key] || {};
            return (
              <div
                key={sec.key}
                className="rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] p-4 space-y-3.5"
              >
                <div>
                  <h4 className="text-sm font-bold text-[#163326]">{sec.title}</h4>
                  <p className="text-xs text-[#5A6760]">{sec.description}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#5A6760]">
                      Eyebrow / Top Label
                    </label>
                    <input
                      type="text"
                      value={copy.eyebrow ?? ''}
                      onChange={(e) =>
                        updateHomeSectionCopy(sec.key, { eyebrow: e.target.value })
                      }
                      placeholder={defaults.eyebrow || 'Section Eyebrow'}
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#5A6760]">
                      Section Heading
                    </label>
                    <input
                      type="text"
                      value={
                        sec.key === 'values'
                          ? copy.heading || sec.headingFallback || ''
                          : copy.heading ?? ''
                      }
                      onChange={(e) =>
                        updateHomeSectionCopy(sec.key, { heading: e.target.value })
                      }
                      placeholder={
                        sec.headingFallback || defaults.heading || 'Section Heading'
                      }
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none"
                    />
                  </div>

                  <div className={cn('space-y-1', sec.showCta ? 'md:col-span-1' : 'md:col-span-2')}>
                    <label className="text-xs font-semibold text-[#5A6760]">
                      Section Subheading / Description
                    </label>
                    <input
                      type="text"
                      value={copy.subheading ?? ''}
                      onChange={(e) =>
                        updateHomeSectionCopy(sec.key, { subheading: e.target.value })
                      }
                      placeholder={
                        defaults.subheading || 'Optional subheading displayed below the heading...'
                      }
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm text-[#3C4B43] focus:border-[#163326] focus:outline-none"
                    />
                  </div>

                  {sec.showCta && (
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#5A6760]">
                        Button Label
                      </label>
                      <input
                        type="text"
                        value={copy.ctaLabel ?? ''}
                        onChange={(e) =>
                          updateHomeSectionCopy(sec.key, { ctaLabel: e.target.value })
                        }
                        placeholder={defaults.ctaLabel || 'View All'}
                        className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const currentFilterMode = settings.homeFilterMode === 'locationZone' ? 'locationZone' : 'category';

  const renderHomeFilterModeCard = () => (
    <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-4">
      <div className="border-b border-[#EFE8DC] pb-3.5">
        <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
          <Compass className="h-4 w-4 text-[#B86B1E]" />
          Homepage Discovery Filter Bar
        </h3>
        <p className="text-xs text-[#5A6760] mt-0.5">
          Choose whether the interactive filter tabs on your homepage filter tours by Category or by Destination / Location Zone.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <button
          type="button"
          onClick={() => setSettings((s) => (s ? { ...s, homeFilterMode: 'category' } : null))}
          className={cn(
            'text-left p-4 rounded-[10px] border-2 transition-all cursor-pointer flex items-start gap-3',
            currentFilterMode === 'category'
              ? 'border-[#163326] bg-[#EEF4F0]'
              : 'border-[#E6DDD0] bg-[#FAF7F2] hover:border-[#163326]/40'
          )}
        >
          <div
            className={cn(
              'h-9 w-9 rounded-[8px] flex items-center justify-center shrink-0',
              currentFilterMode === 'category'
                ? 'bg-[#163326] text-white'
                : 'bg-white border border-[#E6DDD0] text-[#163326]'
            )}
          >
            <Compass className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-[#15231C]">Filter by Category</span>
              {currentFilterMode === 'category' && (
                <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#163326] px-2 py-0.5 text-[10px] font-semibold text-white">
                  <Check className="h-3 w-3" /> Active
                </span>
              )}
            </div>
            <p className="text-xs text-[#5A6760] mt-1 leading-relaxed">
              Shows your tour categories (e.g. Culture, Adventure, Islands, Waterfalls) in the homepage filter bar.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSettings((s) => (s ? { ...s, homeFilterMode: 'locationZone' } : null))}
          className={cn(
            'text-left p-4 rounded-[10px] border-2 transition-all cursor-pointer flex items-start gap-3',
            currentFilterMode === 'locationZone'
              ? 'border-[#163326] bg-[#EEF4F0]'
              : 'border-[#E6DDD0] bg-[#FAF7F2] hover:border-[#163326]/40'
          )}
        >
          <div
            className={cn(
              'h-9 w-9 rounded-[8px] flex items-center justify-center shrink-0',
              currentFilterMode === 'locationZone'
                ? 'bg-[#163326] text-white'
                : 'bg-white border border-[#E6DDD0] text-[#163326]'
            )}
          >
            <MapPin className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-[#15231C]">Filter by Location Zone</span>
              {currentFilterMode === 'locationZone' && (
                <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#163326] px-2 py-0.5 text-[10px] font-semibold text-white">
                  <Check className="h-3 w-3" /> Active
                </span>
              )}
            </div>
            <p className="text-xs text-[#5A6760] mt-1 leading-relaxed">
              Shows your Destination / Location Zones (e.g. Ubud, Uluwatu, Nusa Penida, Kintamani) in the homepage filter bar.
            </p>
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-5xl pb-20">
      {/* Unified Page Header & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#15231C] tracking-tight">Site Settings &amp; Company Profile</h1>
          <p className="text-sm text-[#5A6760] mt-1">
            Dynamically power {settings.siteName || DEFAULT_BRAND_NAME} branding, story, media slides, and SEO from one place.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 px-5 py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-sm hover:bg-[#1E4433] transition-colors disabled:opacity-50 shrink-0 cursor-pointer whitespace-nowrap"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          <span>{saving ? 'Saving...' : 'Save All Changes'}</span>
        </button>
      </div>

      {message && (
        <div
          role="status"
          className={cn(
            'p-4 rounded-[10px] flex items-center gap-3 border text-sm font-medium',
            message.type === 'success'
              ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]'
              : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'
          )}
        >
          {message.type === 'success' ? <Check className="h-5 w-5 shrink-0" /> : <AlertCircle className="h-5 w-5 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#E6DDD0] pb-3">
        {TAB_ITEMS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex min-h-[42px] items-center gap-2 rounded-[8px] px-4 py-2 text-sm font-semibold transition-colors',
                active
                  ? 'bg-[#163326] text-white'
                  : 'bg-white border border-[#E6DDD0] text-[#3C4B43] hover:border-[#163326]'
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: COMPANY PROFILE */}
      {activeTab === 'company' && (
        <div className="space-y-6">
          {/* Identity & Hero Messaging */}
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
            <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
              <Building2 className="h-4 w-4 text-[#B86B1E]" />
              Company Identity &amp; Editorial Headlines
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Brand Tagline</label>
                <input
                  type="text"
                  value={cp.tagline}
                  onChange={(e) => updateCompany({ tagline: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  placeholder="Curated Private Tours & Local Experiences"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Legal Company Name</label>
                <input
                  type="text"
                  value={cp.legalName}
                  onChange={(e) => updateCompany({ legalName: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  placeholder={`${DEFAULT_BRAND_NAME} Travel & Experiences`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Tourism License / Registration #</label>
                <input
                  type="text"
                  value={cp.licenseNumber || ''}
                  onChange={(e) => updateCompany({ licenseNumber: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  placeholder="Optional license number"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Founded Year</label>
                  <input
                    type="text"
                    value={cp.foundedYear || ''}
                    onChange={(e) => updateCompany({ foundedYear: e.target.value })}
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none tabular-nums"
                    placeholder="2024"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Operating Hours</label>
                  <input
                    type="text"
                    value={cp.operatingHours || ''}
                    onChange={(e) => updateCompany({ operatingHours: e.target.value })}
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                    placeholder="Daily, 08:00 – 20:00 (Local Time)"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Homepage Hero Headline</label>
                <input
                  type="text"
                  value={cp.heroHeadline}
                  onChange={(e) => updateCompany({ heroHeadline: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Footer Short Bio</label>
                <input
                  type="text"
                  value={cp.shortBio}
                  onChange={(e) => updateCompany({ shortBio: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Homepage Hero Subheadline</label>
              <textarea
                rows={2}
                value={cp.heroSubheadline}
                onChange={(e) => updateCompany({ heroSubheadline: e.target.value })}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* All Front Page Section Headings & Subheadings */}
          {renderFrontPageHeadingsCard()}

          {/* About Story, Mission & Vision */}
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
            <h3 className="text-base font-semibold text-[#15231C] border-b border-[#EFE8DC] pb-3">
              About Us Story, Mission &amp; Vision
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">About Story Heading</label>
              <input
                type="text"
                value={cp.aboutStoryTitle || cp.storyTitle || ''}
                onChange={(e) => updateCompany({ aboutStoryTitle: e.target.value, storyTitle: e.target.value })}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">About Story Content</label>
              <textarea
                rows={4}
                value={cp.aboutStory || cp.storyContent || ''}
                onChange={(e) => updateCompany({ aboutStory: e.target.value, storyContent: e.target.value })}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Mission</label>
                <textarea
                  rows={3}
                  value={cp.mission}
                  onChange={(e) => updateCompany({ mission: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Vision</label>
                <textarea
                  rows={3}
                  value={cp.vision}
                  onChange={(e) => updateCompany({ vision: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-2">
              <R2ImageUploader
                label="About Page Featured Photo"
                value={cp.aboutHeroImage || ''}
                profile="hero"
                aspectRatio="video"
                helperText="Displayed on the About Us page. Compressed automatically to WebP."
                onChange={(url) => updateCompany({ aboutHeroImage: url })}
                onOpenGallery={
                  openMediaGallery
                    ? () =>
                        openMediaGallery((urls) => {
                          if (urls[0]) updateCompany({ aboutHeroImage: urls[0] });
                        }, false)
                    : undefined
                }
              />
            </div>
          </div>

          {/* Key Company Stats */}
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-4">
            <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3">
              <h3 className="text-base font-semibold text-[#15231C]">Trust Metrics &amp; Stats</h3>
              <button
                type="button"
                onClick={() => updateCompany({ stats: [...(cp.stats || []), { label: '', value: '' }] })}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] px-4 py-2 text-xs font-semibold text-[#163326] hover:border-[#163326]"
              >
                <Plus className="h-3.5 w-3.5" /> Add Metric
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(cp.stats || []).map((stat, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] p-3">
                  <input
                    type="text"
                    value={stat.value}
                    onChange={(e) => {
                      const next = [...(cp.stats || [])];
                      next[idx] = { ...stat, value: e.target.value };
                      updateCompany({ stats: next });
                    }}
                    placeholder="4.9/5"
                    className="w-24 rounded-[8px] border border-[#E6DDD0] bg-white px-3 py-2 text-sm font-bold text-[#163326] tabular-nums"
                  />
                  <input
                    type="text"
                    value={stat.label}
                    onChange={(e) => {
                      const next = [...(cp.stats || [])];
                      next[idx] = { ...stat, label: e.target.value };
                      updateCompany({ stats: next });
                    }}
                    placeholder="Verified Rating"
                    className="flex-1 rounded-[8px] border border-[#E6DDD0] bg-white px-3 py-2 text-sm text-[#15231C]"
                  />
                  <button
                    type="button"
                    aria-label="Remove metric"
                    onClick={() => updateCompany({ stats: (cp.stats || []).filter((_, i) => i !== idx) })}
                    className="p-2 text-rose-600 hover:bg-rose-50 rounded-[8px]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Core Values */}
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-4">
            <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3">
              <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#B86B1E]" /> Core Values
              </h3>
              <button
                type="button"
                onClick={() => updateCompany({ values: [...(cp.values || []), { title: '', description: '' }] })}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] px-4 py-2 text-xs font-semibold text-[#163326] hover:border-[#163326]"
              >
                <Plus className="h-3.5 w-3.5" /> Add Value
              </button>
            </div>
            <div className="space-y-3">
              {(cp.values || []).map((val, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] p-3.5 items-start">
                  <input
                    type="text"
                    value={val.title}
                    onChange={(e) => {
                      const next = [...(cp.values || [])];
                      next[idx] = { ...val, title: e.target.value };
                      updateCompany({ values: next });
                    }}
                    placeholder="Value Title"
                    className="md:col-span-4 rounded-[8px] border border-[#E6DDD0] bg-white px-3 py-2 text-sm font-semibold text-[#15231C]"
                  />
                  <input
                    type="text"
                    value={val.description}
                    onChange={(e) => {
                      const next = [...(cp.values || [])];
                      next[idx] = { ...val, description: e.target.value };
                      updateCompany({ values: next });
                    }}
                    placeholder="Short description..."
                    className="md:col-span-7 rounded-[8px] border border-[#E6DDD0] bg-white px-3 py-2 text-sm text-[#3C4B43]"
                  />
                  <div className="md:col-span-1 flex justify-end">
                    <button
                      type="button"
                      aria-label="Remove value"
                      onClick={() => updateCompany({ values: (cp.values || []).filter((_, i) => i !== idx) })}
                      className="p-2 text-rose-600 hover:bg-rose-50 rounded-[8px]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BRANDING & CONTACT */}
      {activeTab === 'branding' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
            <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
              <Globe className="h-4 w-4 text-[#B86B1E]" /> Brand Assets
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Site Name</label>
              <input
                type="text"
                value={settings.siteName}
                onChange={(e) => setSettings((s) => (s ? { ...s, siteName: e.target.value } : null))}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                placeholder={DEFAULT_BRAND_NAME}
              />
            </div>

            <R2ImageUploader
              label="Brand Logo"
              value={settings.logoURL || ''}
              profile="logo"
              compact
              helperText="Transparent PNG recommended (preserved cleanly for web & emails)."
              onChange={(url) => setSettings((s) => (s ? { ...s, logoURL: url } : null))}
              onOpenGallery={
                openMediaGallery
                  ? () =>
                      openMediaGallery((urls) => {
                        if (urls[0]) setSettings((s) => (s ? { ...s, logoURL: urls[0] } : null));
                      }, false)
                  : undefined
              }
            />

            <R2ImageUploader
              label="Browser Favicon"
              value={settings.faviconURL || ''}
              profile="logo"
              compact
              helperText="Square icon (128×128+)."
              onChange={(url) => setSettings((s) => (s ? { ...s, faviconURL: url } : null))}
              onOpenGallery={
                openMediaGallery
                  ? () =>
                      openMediaGallery((urls) => {
                        if (urls[0]) setSettings((s) => (s ? { ...s, faviconURL: urls[0] } : null));
                      }, false)
                  : undefined
              }
            />
          </div>

          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-4">
            <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
              <Mail className="h-4 w-4 text-[#B86B1E]" /> Contact &amp; Office Details
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Support Email</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="email"
                  value={settings.supportEmail}
                  onChange={(e) => setSettings((s) => (s ? { ...s, supportEmail: e.target.value } : null))}
                  placeholder={DEFAULT_BRAND_EMAIL}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Support Phone</label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="text"
                  value={settings.supportPhone}
                  onChange={(e) => setSettings((s) => (s ? { ...s, supportPhone: e.target.value } : null))}
                  placeholder="+1 (555) 010-2000"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">WhatsApp Concierge Number</label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="text"
                  value={settings.whatsappNumber}
                  onChange={(e) => setSettings((s) => (s ? { ...s, whatsappNumber: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                  placeholder="+1..."
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Office Address</label>
              <div className="relative">
                <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="text"
                  value={settings.officeAddress}
                  onChange={(e) => setSettings((s) => (s ? { ...s, officeAddress: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Office Map Embed URL (Optional)</label>
              <input
                type="text"
                value={cp.mapEmbedUrl || ''}
                onChange={(e) => updateCompany({ mapEmbedUrl: e.target.value })}
                placeholder="https://www.openstreetmap.org/export/embed.html?..."
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C]"
              />
            </div>
          </div>

          {/* Social Links */}
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] md:col-span-2 space-y-4">
            <h3 className="text-base font-semibold text-[#15231C] border-b border-[#EFE8DC] pb-3">
              Social Channels
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="relative">
                <Instagram className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="text"
                  value={settings.instagramUrl || ''}
                  onChange={(e) => setSettings((s) => (s ? { ...s, instagramUrl: e.target.value } : null))}
                  placeholder="https://instagram.com/yourtoursite"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                />
              </div>
              <div className="relative">
                <Facebook className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="text"
                  value={settings.facebookUrl || ''}
                  onChange={(e) => setSettings((s) => (s ? { ...s, facebookUrl: e.target.value } : null))}
                  placeholder="https://facebook.com/yourtoursite"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                />
              </div>
              <div className="relative">
                <Twitter className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="text"
                  value={settings.twitterUrl || ''}
                  onChange={(e) => setSettings((s) => (s ? { ...s, twitterUrl: e.target.value } : null))}
                  placeholder="https://x.com/yourtoursite"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                />
              </div>
              <div className="relative">
                <Music2 className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                <input
                  type="text"
                  value={settings.tiktokUrl || ''}
                  onChange={(e) => setSettings((s) => (s ? { ...s, tiktokUrl: e.target.value } : null))}
                  placeholder="https://tiktok.com/@yourtoursite"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-10 pr-4 py-2.5 text-sm text-[#15231C]"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: HERO SLIDESHOW */}
      {activeTab === 'hero' && (
        <div className="space-y-6">
          {/* Master Hero Title, Eyebrow & Subtitle (Default for all slides) */}
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#EFE8DC] pb-4">
              <div>
                <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
                  <Type className="h-4 w-4 text-[#B86B1E]" />
                  Master Hero Title &amp; Subtitle
                </h3>
                <p className="text-xs text-[#5A6760] mt-0.5">
                  This is your main homepage Hero Title, Eyebrow, and Subtitle. Individual slides below can optionally override these fields or leave them blank to use this master text.
                </p>
              </div>
              {slides.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    updateHeroSlides(
                      slides.map((sl) => ({
                        ...sl,
                        badge: cp.tagline || '',
                        title: cp.heroHeadline || '',
                        description: cp.heroSubheadline || '',
                      }))
                    );
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] border border-[#163326] bg-[#FAF7F2] px-3.5 py-2 text-xs font-semibold text-[#163326] hover:bg-[#163326] hover:text-white transition-colors shrink-0"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Apply Master Text to All Slides</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Master Hero Eyebrow / Top Label
                </label>
                <input
                  type="text"
                  value={cp.tagline || ''}
                  onChange={(e) => updateCompany({ tagline: e.target.value })}
                  placeholder="Curated Private Tours & Local Experiences"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Master Hero Title / Main Headline
                </label>
                <input
                  type="text"
                  value={cp.heroHeadline || ''}
                  onChange={(e) => updateCompany({ heroHeadline: e.target.value })}
                  placeholder="Enter your homepage hero title..."
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Master Hero Subtitle / Description
                </label>
                <textarea
                  rows={2}
                  value={cp.heroSubheadline || ''}
                  onChange={(e) => updateCompany({ heroSubheadline: e.target.value })}
                  placeholder="Enter your homepage hero subtitle..."
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Homepage Discovery Filter Mode (Category vs Location Zone) */}
          {renderHomeFilterModeCard()}

          {/* All Front Page Section Headings & Subheadings */}
          {renderFrontPageHeadingsCard()}

          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#EFE8DC] pb-4">
              <div>
                <h3 className="text-base font-semibold text-[#15231C]">Homepage Hero Slideshow</h3>
                <p className="text-xs text-[#5A6760] mt-0.5">
                  Upload slides directly with automatic WebP compression. Leave a slide&apos;s Headline or Description blank to automatically display the Master Hero Title &amp; Subtitle above.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateHeroSlides([
                    ...slides,
                    {
                      id: `slide-${Date.now()}`,
                      image: '',
                      imageUrl: '',
                      badge: cp.tagline || settings.siteName || DEFAULT_BRAND_NAME,
                      title: cp.heroHeadline || '',
                      subtitle: '',
                      description: cp.heroSubheadline || '',
                      ctaText: 'Explore Experiences',
                      ctaLink: '/tours',
                    },
                  ])
                }
                className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] bg-[#163326] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E4433] shrink-0"
              >
                <Plus className="h-4 w-4" /> Add Hero Slide
              </button>
            </div>

            {slides.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-[#D8CEC0] bg-[#FAF7F2] py-12 px-6 text-center">
                <ImageIcon className="h-9 w-9 mx-auto text-[#9AA39E]" />
                <p className="mt-3 text-sm font-semibold text-[#15231C]">No Hero Slides Uploaded Yet</p>
                <p className="mt-1 text-xs text-[#5A6760] max-w-md mx-auto">
                  The storefront will display a clean typographic hero powered by your Company Profile until you add hero slides here.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {slides.map((slide, idx) => (
                  <div
                    key={slide.id || idx}
                    className="rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-[#E6DDD0] pb-3">
                      <span className="text-xs font-bold text-[#163326] tabular-nums">
                        Slide {idx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => {
                            const next = [...slides];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            updateHeroSlides(next);
                          }}
                          aria-label="Move slide up"
                          className="h-9 w-9 flex items-center justify-center rounded-[8px] bg-white border border-[#E6DDD0] text-[#3C4B43] disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === slides.length - 1}
                          onClick={() => {
                            const next = [...slides];
                            [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                            updateHeroSlides(next);
                          }}
                          aria-label="Move slide down"
                          className="h-9 w-9 flex items-center justify-center rounded-[8px] bg-white border border-[#E6DDD0] text-[#3C4B43] disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateHeroSlides(slides.filter((_, i) => i !== idx))}
                          aria-label="Delete slide"
                          className="h-9 w-9 flex items-center justify-center rounded-[8px] bg-rose-50 text-rose-700 hover:bg-rose-100 ml-1"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <div className="lg:col-span-5">
                        <R2ImageUploader
                          label="Slide Photo"
                          value={slide.image || slide.imageUrl || ''}
                          profile="hero"
                          aspectRatio="video"
                          onChange={(url) => {
                            const next = [...slides];
                            next[idx] = { ...slide, image: url, imageUrl: url };
                            updateHeroSlides(next);
                          }}
                          onOpenGallery={
                            openMediaGallery
                              ? () =>
                                  openMediaGallery((urls) => {
                                    if (!urls[0]) return;
                                    const next = [...slides];
                                    next[idx] = { ...slide, image: urls[0], imageUrl: urls[0] };
                                    updateHeroSlides(next);
                                  }, false)
                              : undefined
                          }
                        />
                      </div>

                      <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#5A6760]">Eyebrow / Label</label>
                          <input
                            type="text"
                            value={slide.badge ?? ''}
                            onChange={(e) => {
                              const next = [...slides];
                              next[idx] = { ...slide, badge: e.target.value };
                              updateHeroSlides(next);
                            }}
                            placeholder={cp.tagline || 'Featured Destination'}
                            className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm text-[#15231C]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#5A6760]">Headline (Slide Title)</label>
                          <input
                            type="text"
                            value={slide.title ?? ''}
                            onChange={(e) => {
                              const next = [...slides];
                              next[idx] = { ...slide, title: e.target.value };
                              updateHeroSlides(next);
                            }}
                            placeholder={cp.heroHeadline || 'Discover Your Destination Beyond the Ordinary'}
                            className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm font-semibold text-[#15231C]"
                          />
                        </div>
                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-xs font-semibold text-[#5A6760]">Description (Slide Subtitle)</label>
                          <textarea
                            rows={2}
                            value={slide.description ?? ''}
                            onChange={(e) => {
                              const next = [...slides];
                              next[idx] = { ...slide, description: e.target.value };
                              updateHeroSlides(next);
                            }}
                            placeholder={cp.heroSubheadline || 'Short editorial subtitle displayed on this hero slide...'}
                            className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm text-[#3C4B43]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#5A6760]">CTA Label</label>
                          <input
                            type="text"
                            value={slide.ctaText || ''}
                            onChange={(e) => {
                              const next = [...slides];
                              next[idx] = { ...slide, ctaText: e.target.value };
                              updateHeroSlides(next);
                            }}
                            placeholder="Explore Experiences"
                            className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm text-[#15231C]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#5A6760]">CTA Route</label>
                          <input
                            type="text"
                            value={slide.ctaLink || ''}
                            onChange={(e) => {
                              const next = [...slides];
                              next[idx] = { ...slide, ctaLink: e.target.value };
                              updateHeroSlides(next);
                            }}
                            placeholder="/tours"
                            className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-sm text-[#15231C]"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Optional YouTube Background */}
          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-3">
            <h3 className="text-base font-bold text-[#163326] flex items-center gap-2">
              <Video className="h-4 w-4 text-[#B86B1E]" /> Optional Hero YouTube Ambient Video
            </h3>
            <input
              type="text"
              value={settings.heroYoutubeUrl || ''}
              onChange={(e) => setSettings((s) => (s ? { ...s, heroYoutubeUrl: e.target.value } : null))}
              placeholder="https://www.youtube.com/watch?v=... (leave empty to use hero slides or typographic hero)"
              className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C]"
            />
          </div>
        </div>
      )}

      {/* TAB 4: DESIGN PRESETS, FONTS, COLORS & SEO */}
      {activeTab === 'theme_seo' && (
        <div className="space-y-6">
          <ThemePresetStudio
            settings={settings}
            onChange={(patch) => setSettings((s) => (s ? { ...s, ...patch } : null))}
          />

          {/* Homepage Discovery Filter Mode (Category vs Location Zone) */}
          {renderHomeFilterModeCard()}

          <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
            <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
              <Search className="h-4 w-4 text-[#B86B1E]" /> SEO &amp; Social Sharing
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Default Meta Title</label>
                <input
                  type="text"
                  value={settings.metaTitle || ''}
                  onChange={(e) => setSettings((s) => (s ? { ...s, metaTitle: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Home Title Format</label>
                <input
                  type="text"
                  value={settings.homeTitleFormat || '{{siteName}} — Curated Private Tours & Local Experiences'}
                  onChange={(e) => setSettings((s) => (s ? { ...s, homeTitleFormat: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Tour Title Format</label>
                <input
                  type="text"
                  value={settings.tourTitleFormat || '{{title}} | {{siteName}}'}
                  onChange={(e) => setSettings((s) => (s ? { ...s, tourTitleFormat: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Page Title Format</label>
                <input
                  type="text"
                  value={settings.pageTitleFormat || '{{title}} | {{siteName}}'}
                  onChange={(e) => setSettings((s) => (s ? { ...s, pageTitleFormat: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm font-mono"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Meta Description</label>
                <textarea
                  rows={3}
                  value={settings.siteDescription}
                  onChange={(e) => setSettings((s) => (s ? { ...s, siteDescription: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Keywords</label>
                <input
                  type="text"
                  value={settings.siteKeywords}
                  onChange={(e) => setSettings((s) => (s ? { ...s, siteKeywords: e.target.value } : null))}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm"
                />
              </div>
            </div>

            <R2ImageUploader
              label="Default Social Sharing (OG) Image"
              value={settings.ogImage || ''}
              profile="hero"
              aspectRatio="video"
              helperText="Recommended 1200×630 landscape photo."
              onChange={(url) => setSettings((s) => (s ? { ...s, ogImage: url } : null))}
              onOpenGallery={
                openMediaGallery
                  ? () =>
                      openMediaGallery((urls) => {
                        if (urls[0]) setSettings((s) => (s ? { ...s, ogImage: urls[0] } : null));
                      }, false)
                  : undefined
              }
            />

            <div className="flex items-center justify-between rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] p-4">
              <div className="flex items-center gap-3">
                <Bot className="h-5 w-5 text-[#163326]" />
                <div>
                  <span className="block text-sm font-semibold text-[#15231C]">AI &amp; Search Crawler Indexing</span>
                  <span className="block text-xs text-[#5A6760]">Allow search and generative engines to index tour listings.</span>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settings.allowAICrawlers)}
                onClick={() => setSettings((s) => (s ? { ...s, allowAICrawlers: !s.allowAICrawlers } : null))}
                className={cn(
                  'relative inline-flex h-7 w-12 items-center rounded-[10px] transition-colors',
                  settings.allowAICrawlers ? 'bg-[#163326]' : 'bg-[#D8CEC0]'
                )}
              >
                <span
                  className={cn(
                    'inline-block h-5 w-5 transform rounded-[6px] bg-white transition-transform',
                    settings.allowAICrawlers ? 'translate-x-6' : 'translate-x-1'
                  )}
                />
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
