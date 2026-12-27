import React, { useState, useEffect } from 'react';
import { Pencil, X, Save, Loader2, Check } from 'lucide-react';
import { doc, getDoc, setDoc, db } from '../../lib/convexDb';
import {
  useSettings,
  defaultCompanyProfile,
  defaultHomePageHeadings,
  defaultSettings,
} from '../../lib/SettingsContext';
import { useAuth } from '../../lib/AuthContext';
import {
  CompanyProfile,
  HeroSlide,
  HomePageHeadings,
  FrontPageSectionCopy,
  SiteSettings,
} from '../../types';

interface InlineHeroEditorTriggerProps {
  currentSlideIndex: number;
  activeSlide?: HeroSlide;
  cp: CompanyProfile;
  variant?: 'dark-overlay' | 'light-surface';
}

export function InlineHeroEditorTrigger({
  currentSlideIndex,
  activeSlide,
  cp,
  variant = 'dark-overlay',
}: InlineHeroEditorTriggerProps) {
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resolvedTitle =
    activeSlide?.title?.trim() || cp.heroHeadline || defaultCompanyProfile.heroHeadline;
  const resolvedBadge =
    activeSlide?.badge?.trim() || cp.tagline || defaultCompanyProfile.tagline;
  const resolvedSubtitle =
    activeSlide?.description?.trim() ||
    activeSlide?.subtitle?.trim() ||
    cp.heroSubheadline ||
    defaultCompanyProfile.heroSubheadline;
  const resolvedCtaText = activeSlide?.ctaText?.trim() || 'Explore Experiences';
  const resolvedCtaLink = activeSlide?.ctaLink?.trim() || '/tours';

  const [badge, setBadge] = useState(resolvedBadge);
  const [title, setTitle] = useState(resolvedTitle);
  const [description, setDescription] = useState(resolvedSubtitle);
  const [ctaText, setCtaText] = useState(resolvedCtaText);
  const [ctaLink, setCtaLink] = useState(resolvedCtaLink);
  const [applyToAllSlides, setApplyToAllSlides] = useState(true);

  useEffect(() => {
    if (open) {
      setBadge(resolvedBadge);
      setTitle(resolvedTitle);
      setDescription(resolvedSubtitle);
      setCtaText(resolvedCtaText);
      setCtaLink(resolvedCtaLink);
      setErrorMsg(null);
      setSavedSuccess(false);
    }
  }, [
    open,
    currentSlideIndex,
    resolvedBadge,
    resolvedTitle,
    resolvedSubtitle,
    resolvedCtaText,
    resolvedCtaLink,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSavedSuccess(false);

    try {
      const docRef = doc(db, 'settings', 'general');
      const snap = await getDoc(docRef);
      const raw = snap.exists()
        ? (snap.data() as Partial<SiteSettings>)
        : settings || defaultSettings;

      const existingCompany: CompanyProfile = {
        ...defaultCompanyProfile,
        ...(raw.companyProfile || settings?.companyProfile || {}),
      };

      const existingSlides: HeroSlide[] = Array.isArray(raw.heroSlides)
        ? [...raw.heroSlides]
        : Array.isArray(settings?.heroSlides)
        ? [...settings.heroSlides]
        : [];

      const trimmedTitle = title.trim();
      const trimmedBadge = badge.trim();
      const trimmedDesc = description.trim();

      const updatedCompany: CompanyProfile = {
        ...existingCompany,
        ...(applyToAllSlides || existingSlides.length === 0
          ? {
              heroHeadline: trimmedTitle || existingCompany.heroHeadline,
              tagline: trimmedBadge || existingCompany.tagline,
              heroSubheadline: trimmedDesc || existingCompany.heroSubheadline,
            }
          : {}),
      };

      const updatedSlides = existingSlides.map((sl, idx) => {
        if (applyToAllSlides || idx === currentSlideIndex) {
          return {
            ...sl,
            badge: trimmedBadge,
            title: trimmedTitle,
            description: trimmedDesc,
            ctaText: ctaText.trim() || sl.ctaText || 'Explore Experiences',
            ctaLink: ctaLink.trim() || sl.ctaLink || '/tours',
          };
        }
        return sl;
      });

      const payload: Partial<SiteSettings> = {
        ...raw,
        companyProfile: updatedCompany,
        heroSlides: updatedSlides,
      };

      await setDoc(docRef, payload, { merge: true });
      setSavedSuccess(true);
      setTimeout(() => {
        setOpen(false);
        setSavedSuccess(false);
      }, 500);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save hero text.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Edit Hero Title & Subtitle"
        className={
          variant === 'dark-overlay'
            ? 'inline-flex items-center gap-1.5 rounded-[6px] border border-white/30 bg-black/45 backdrop-blur-md px-3 py-1.5 text-xs font-semibold text-white hover:bg-black/65 transition-colors'
            : 'inline-flex items-center gap-1.5 rounded-[6px] border border-[#E6DDD0] bg-white/95 px-3 py-1.5 text-xs font-semibold text-[#163326] shadow-sm hover:border-[#163326] transition-colors'
        }
      >
        <Pencil className="h-3.5 w-3.5 text-[#E6B87A]" />
        <span>Edit Hero Text</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 text-left"
          onClick={() => !saving && setOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-[10px] border border-[#E6DDD0] bg-white p-6 text-[#15231C] shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3.5">
              <div>
                <h3 className="text-lg font-bold text-[#163326] font-serif">
                  Edit Homepage Hero Title &amp; Text
                </h3>
                <p className="text-xs text-[#5A6760] mt-0.5">
                  Editing Slide {currentSlideIndex + 1} · Changes save directly to your live site settings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-8 w-8 rounded-[6px] flex items-center justify-center text-[#5A6760] hover:bg-[#FAF7F2] hover:text-[#15231C]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Eyebrow / Top Label
                </label>
                <input
                  type="text"
                  value={badge}
                  onChange={(e) => setBadge(e.target.value)}
                  placeholder="Curated Private Journeys"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Hero Title / Main Headline
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter your homepage hero title..."
                  required
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Hero Subtitle / Description
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Enter your homepage hero subtitle..."
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Primary Button Text</label>
                  <input
                    type="text"
                    value={ctaText}
                    onChange={(e) => setCtaText(e.target.value)}
                    placeholder="Explore Experiences"
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Primary Button Link</label>
                  <input
                    type="text"
                    value={ctaLink}
                    onChange={(e) => setCtaLink(e.target.value)}
                    placeholder="/tours"
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToAllSlides}
                  onChange={(e) => setApplyToAllSlides(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D0C6B8] text-[#163326] focus:ring-[#163326]"
                />
                <span className="text-xs text-[#3C4B43] leading-relaxed">
                  <strong className="text-[#15231C]">
                    Apply to all hero slides &amp; master Hero Headline
                  </strong>
                  <br />
                  Uncheck if you only want to customize Slide {currentSlideIndex + 1}.
                </span>
              </label>

              {errorMsg && (
                <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-[6px] px-3 py-2">
                  {errorMsg}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EFE8DC]">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={saving}
                  className="rounded-[8px] border border-[#E6DDD0] bg-white px-4 py-2 text-xs font-semibold text-[#3C4B43] hover:bg-[#FAF7F2]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#163326] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E4433] disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : savedSuccess ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>{saving ? 'Saving...' : savedSuccess ? 'Saved!' : 'Save Hero Text'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================================
// INLINE FRONT-PAGE SECTION HEADING & SUBHEADING EDITOR (FOR ADMIN USERS)
// ============================================================================

export type HomeSectionKey = keyof HomePageHeadings;

interface InlineSectionHeadingEditorProps {
  sectionKey: HomeSectionKey;
  sectionLabel: string;
  currentEyebrow?: string;
  currentHeading?: string;
  currentSubheading?: string;
  currentCtaLabel?: string;
  showCtaField?: boolean;
  syncAboutStoryTitle?: boolean;
  variant?: 'dark-overlay' | 'light-surface';
}

export function InlineSectionHeadingEditor({
  sectionKey,
  sectionLabel,
  currentEyebrow = '',
  currentHeading = '',
  currentSubheading = '',
  currentCtaLabel = '',
  showCtaField = false,
  syncAboutStoryTitle = false,
  variant = 'light-surface',
}: InlineSectionHeadingEditorProps) {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const isAdmin = profile?.role === 'admin' || profile?.role === 'superadmin';

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [eyebrow, setEyebrow] = useState(currentEyebrow);
  const [heading, setHeading] = useState(currentHeading);
  const [subheading, setSubheading] = useState(currentSubheading);
  const [ctaLabel, setCtaLabel] = useState(currentCtaLabel);

  useEffect(() => {
    if (open) {
      setEyebrow(currentEyebrow);
      setHeading(currentHeading);
      setSubheading(currentSubheading);
      setCtaLabel(currentCtaLabel);
      setErrorMsg(null);
      setSavedSuccess(false);
    }
  }, [open, currentEyebrow, currentHeading, currentSubheading, currentCtaLabel]);

  if (!isAdmin) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSavedSuccess(false);

    try {
      const docRef = doc(db, 'settings', 'general');
      const snap = await getDoc(docRef);
      const raw = snap.exists()
        ? (snap.data() as Partial<SiteSettings>)
        : settings || defaultSettings;

      const existingHeadings: HomePageHeadings = {
        ...defaultHomePageHeadings,
        ...(raw.homePageHeadings || settings?.homePageHeadings || {}),
      };

      const nextSectionCopy: FrontPageSectionCopy = {
        ...(existingHeadings[sectionKey] || {}),
        eyebrow: eyebrow.trim(),
        heading: heading.trim(),
        subheading: subheading.trim(),
        ...(showCtaField ? { ctaLabel: ctaLabel.trim() } : {}),
      };

      const nextHeadings: HomePageHeadings = {
        ...existingHeadings,
        [sectionKey]: nextSectionCopy,
      };

      const existingCompany: CompanyProfile = {
        ...defaultCompanyProfile,
        ...(raw.companyProfile || settings?.companyProfile || {}),
      };

      const updatedCompany: CompanyProfile =
        syncAboutStoryTitle && heading.trim()
          ? {
              ...existingCompany,
              aboutStoryTitle: heading.trim(),
              storyTitle: heading.trim(),
            }
          : existingCompany;

      const payload: Partial<SiteSettings> = {
        ...raw,
        homePageHeadings: nextHeadings,
        companyProfile: updatedCompany,
      };

      await setDoc(docRef, payload, { merge: true });
      setSavedSuccess(true);
      setTimeout(() => {
        setOpen(false);
        setSavedSuccess(false);
      }, 450);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save section headings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Edit ${sectionLabel} Heading & Subheading`}
        className={
          variant === 'dark-overlay'
            ? 'inline-flex items-center gap-1.5 rounded-[6px] border border-white/30 bg-black/45 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-black/65 transition-colors'
            : 'inline-flex items-center gap-1.5 rounded-[6px] border border-[#E6DDD0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#163326] shadow-xs hover:border-[#163326] transition-colors'
        }
      >
        <Pencil className="h-3 w-3 text-[#B86B1E]" />
        <span>Edit Heading</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 text-left"
          onClick={() => !saving && setOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-[10px] border border-[#E6DDD0] bg-white p-6 text-[#15231C] shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3.5">
              <div>
                <h3 className="text-lg font-bold text-[#163326] font-serif">
                  Edit {sectionLabel}
                </h3>
                <p className="text-xs text-[#5A6760] mt-0.5">
                  Customize the eyebrow, heading, and subheading for this front-page section.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-8 w-8 rounded-[6px] flex items-center justify-center text-[#5A6760] hover:bg-[#FAF7F2] hover:text-[#15231C]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Eyebrow / Top Label
                </label>
                <input
                  type="text"
                  value={eyebrow}
                  onChange={(e) => setEyebrow(e.target.value)}
                  placeholder="e.g. Curated Collection"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Section Heading
                </label>
                <input
                  type="text"
                  value={heading}
                  onChange={(e) => setHeading(e.target.value)}
                  placeholder="Enter section heading..."
                  required
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Section Subheading / Description
                </label>
                <textarea
                  rows={3}
                  value={subheading}
                  onChange={(e) => setSubheading(e.target.value)}
                  placeholder="Optional subheading displayed below the heading..."
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              {showCtaField && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">
                    Action Button Label
                  </label>
                  <input
                    type="text"
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value)}
                    placeholder="View All Experiences"
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              {errorMsg && (
                <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-[6px] px-3 py-2">
                  {errorMsg}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EFE8DC]">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={saving}
                  className="rounded-[8px] border border-[#E6DDD0] bg-white px-4 py-2 text-xs font-semibold text-[#3C4B43] hover:bg-[#FAF7F2]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#163326] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E4433] disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : savedSuccess ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>{saving ? 'Saving...' : savedSuccess ? 'Saved!' : 'Save Heading'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
