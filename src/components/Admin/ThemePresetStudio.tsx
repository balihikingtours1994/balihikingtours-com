import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  LayoutTemplate,
  Link2,
  MapPin,
  Monitor,
  Palette,
  RotateCcw,
  Search,
  Smartphone,
  Star,
  Type,
  Sliders,
  SlidersHorizontal,
} from 'lucide-react';
import { SiteSettings } from '../../types';
import { DEFAULT_BRAND_NAME } from '../../lib/brandDefaults';
import {
  BODY_FONT_OPTIONS,
  CURATED_COLOR_SWATCHES,
  DESIGN_PRESETS,
  DesignPreset,
  DesignPresetId,
  HEADING_FONT_OPTIONS,
  HERO_STYLE_OPTIONS,
  HeroStyleId,
  PresetCategory,
  SEARCH_BAR_STYLE_OPTIONS,
  SearchBarStyleId,
  getDesignPresetById,
  resolveFontStack,
} from '../../lib/designPresets';
import { resolveViewportTheme } from '../../lib/SettingsContext';
import { cn } from '../../lib/utils';

interface ThemePresetStudioProps {
  settings: SiteSettings;
  onChange: (patch: Partial<SiteSettings>) => void;
}

const CATEGORIES: ('All' | PresetCategory)[] = [
  'All',
  'Original',
  'Travel Marketplace',
  'Apple Inspired',
  'Editorial Luxury',
  'Joyful Design',
];

export default function ThemePresetStudio({ settings, onChange }: ThemePresetStudioProps) {
  const [selectedCategory, setSelectedCategory] = useState<'All' | PresetCategory>('All');
  const [editingDevice, setEditingDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');

  const desktopPresetId: DesignPresetId = settings.designPreset || 'default';
  const desktopPreset = getDesignPresetById(desktopPresetId);

  const isMobileSynced =
    !settings.mobileDesignPreset || settings.mobileDesignPreset === 'same-as-desktop';
  const effectiveMobilePresetId: DesignPresetId = isMobileSynced
    ? desktopPresetId
    : (settings.mobileDesignPreset as DesignPresetId);
  const effectiveMobilePreset = getDesignPresetById(effectiveMobilePresetId);

  // Theme currently being EDITED (Preset grid + Hero/Search + Color/Font/Corner customizer)
  const editingTheme = resolveViewportTheme(settings, editingDevice === 'mobile');
  const editingTargetPresetId =
    editingDevice === 'desktop' ? desktopPresetId : effectiveMobilePresetId;

  // Theme currently being PREVIEWED in the Live Preview box
  const previewTheme = resolveViewportTheme(settings, previewDevice === 'mobile');
  const activePreset = previewTheme.preset;
  const effectivePrimary = previewTheme.primaryColor;
  const effectiveSecondary = previewTheme.secondaryColor;
  const effectiveBg = previewTheme.backgroundColor;
  const effectiveSurface = previewTheme.surfaceColor;
  const effectiveInk = previewTheme.inkColor;
  const effectiveNavBg = previewTheme.navBgColor;
  const effectiveNavText = previewTheme.navTextColor;
  const effectiveHeadingFont = previewTheme.headingFont;
  const effectiveBodyFont = previewTheme.bodyFont;
  const effectiveBtnRadius = previewTheme.buttonRadius;
  const effectiveCardRadius = previewTheme.cardRadius;

  // Dynamically load preview fonts in Admin so both Desktop and Mobile previews render accurately
  useEffect(() => {
    const families: string[] = [];
    const seen = new Set<string>();
    const addFont = (f?: string) => {
      if (!f || f === 'System Apple' || seen.has(f)) return;
      seen.add(f);
      families.push(`family=${f.trim().replace(/\s+/g, '+')}:wght@400;500;600;700`);
    };
    addFont(previewTheme.headingFont);
    addFont(previewTheme.bodyFont);
    addFont(editingTheme.headingFont);
    addFont(editingTheme.bodyFont);
    if (families.length === 0) return;

    const previewLinkId = 'admin-theme-preview-fonts';
    let link = document.getElementById(previewLinkId) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = previewLinkId;
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    const href = `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`;
    if (link.href !== href) {
      link.href = href;
    }
  }, [
    previewTheme.headingFont,
    previewTheme.bodyFont,
    editingTheme.headingFont,
    editingTheme.bodyFont,
  ]);

  const handleSwitchEditingDevice = (device: 'desktop' | 'mobile') => {
    setEditingDevice(device);
    setPreviewDevice(device);
  };

  const handleSelectPreset = (preset: DesignPreset) => {
    if (editingDevice === 'desktop') {
      onChange({
        designPreset: preset.id,
        primaryColor: preset.colors.primary,
        secondaryColor: preset.colors.secondary,
        backgroundColor: preset.colors.background,
        surfaceColor: preset.colors.surface,
        textColor: preset.colors.ink,
        navBgColor: '',
        navTextColor: '',
        headingFont: preset.fonts.heading,
        bodyFont: preset.fonts.body,
        buttonRadius: 'default',
        cardRadius: 'default',
        heroStyle: 'preset',
        searchBarStyle: 'preset',
      });
    } else {
      onChange({
        mobileDesignPreset: preset.id,
        mobilePrimaryColor: preset.colors.primary,
        mobileSecondaryColor: preset.colors.secondary,
        mobileBackgroundColor: preset.colors.background,
        mobileSurfaceColor: preset.colors.surface,
        mobileTextColor: preset.colors.ink,
        mobileNavBgColor: '',
        mobileNavTextColor: '',
        mobileHeadingFont: preset.fonts.heading,
        mobileBodyFont: preset.fonts.body,
        mobileButtonRadius: 'default',
        mobileCardRadius: 'default',
        mobileHeroStyle: 'preset',
        mobileSearchBarStyle: 'preset',
      });
    }
  };

  const handleMatchMobileToDesktop = () => {
    onChange({
      mobileDesignPreset: 'same-as-desktop',
      mobilePrimaryColor: '',
      mobileSecondaryColor: '',
      mobileBackgroundColor: '',
      mobileSurfaceColor: '',
      mobileTextColor: '',
      mobileNavBgColor: '',
      mobileNavTextColor: '',
      mobileHeadingFont: '',
      mobileBodyFont: '',
      mobileButtonRadius: 'default',
      mobileCardRadius: 'default',
      mobileHeroStyle: 'preset',
      mobileSearchBarStyle: 'preset',
    });
  };

  const handleResetToOriginal = () => {
    const orig = DESIGN_PRESETS[0];
    handleSelectPreset(orig);
  };

  const updateDeviceCustomization = (patch: {
    primaryColor?: string;
    secondaryColor?: string;
    backgroundColor?: string;
    surfaceColor?: string;
    textColor?: string;
    navBgColor?: string;
    navTextColor?: string;
    headingFont?: string;
    bodyFont?: string;
    buttonRadius?: 'default' | 'pill' | 'rounded' | 'sharp';
    cardRadius?: 'default' | 'soft' | 'modern' | 'crisp';
    heroStyle?: HeroStyleId;
    searchBarStyle?: SearchBarStyleId;
  }) => {
    if (editingDevice === 'desktop') {
      onChange(patch);
      return;
    }

    // When customizing Mobile while synced with Desktop, promote Mobile into its own config
    const basePatch: Partial<SiteSettings> = isMobileSynced
      ? {
          mobileDesignPreset: desktopPresetId,
          mobilePrimaryColor: editingTheme.primaryColor,
          mobileSecondaryColor: editingTheme.secondaryColor,
          mobileBackgroundColor: editingTheme.backgroundColor,
          mobileSurfaceColor: editingTheme.surfaceColor,
          mobileTextColor: editingTheme.inkColor,
          mobileNavBgColor: settings.navBgColor || '',
          mobileNavTextColor: settings.navTextColor || '',
          mobileHeadingFont: editingTheme.headingFont,
          mobileBodyFont: editingTheme.bodyFont,
          mobileButtonRadius: settings.buttonRadius || 'default',
          mobileCardRadius: settings.cardRadius || 'default',
          mobileHeroStyle: settings.heroStyle || 'preset',
          mobileSearchBarStyle: settings.searchBarStyle || 'preset',
        }
      : {};

    if (patch.primaryColor !== undefined) basePatch.mobilePrimaryColor = patch.primaryColor;
    if (patch.secondaryColor !== undefined) basePatch.mobileSecondaryColor = patch.secondaryColor;
    if (patch.backgroundColor !== undefined) basePatch.mobileBackgroundColor = patch.backgroundColor;
    if (patch.surfaceColor !== undefined) basePatch.mobileSurfaceColor = patch.surfaceColor;
    if (patch.textColor !== undefined) basePatch.mobileTextColor = patch.textColor;
    if (patch.navBgColor !== undefined) basePatch.mobileNavBgColor = patch.navBgColor;
    if (patch.navTextColor !== undefined) basePatch.mobileNavTextColor = patch.navTextColor;
    if (patch.headingFont !== undefined) basePatch.mobileHeadingFont = patch.headingFont;
    if (patch.bodyFont !== undefined) basePatch.mobileBodyFont = patch.bodyFont;
    if (patch.buttonRadius !== undefined) basePatch.mobileButtonRadius = patch.buttonRadius;
    if (patch.cardRadius !== undefined) basePatch.mobileCardRadius = patch.cardRadius;
    if (patch.heroStyle !== undefined) basePatch.mobileHeroStyle = patch.heroStyle;
    if (patch.searchBarStyle !== undefined) basePatch.mobileSearchBarStyle = patch.searchBarStyle;

    onChange(basePatch);
  };

  const filteredPresets =
    selectedCategory === 'All'
      ? DESIGN_PRESETS
      : DESIGN_PRESETS.filter((p) => p.category === selectedCategory);

  const headingFontIsCustom = !HEADING_FONT_OPTIONS.some((f) => f.value === editingTheme.headingFont);
  const bodyFontIsCustom = !BODY_FONT_OPTIONS.some((f) => f.value === editingTheme.bodyFont);
  const activeEditingBtnRadius =
    editingDevice === 'desktop'
      ? settings.buttonRadius || 'default'
      : isMobileSynced
      ? settings.buttonRadius || 'default'
      : settings.mobileButtonRadius || 'default';
  const activeEditingCardRadius =
    editingDevice === 'desktop'
      ? settings.cardRadius || 'default'
      : isMobileSynced
      ? settings.cardRadius || 'default'
      : settings.mobileCardRadius || 'default';
  const activeEditingHeroStyle: HeroStyleId = editingTheme.heroStyle || 'preset';
  const activeEditingSearchBarStyle: SearchBarStyleId = editingTheme.searchBarStyle || 'preset';
  const activePreviewHeroOption =
    HERO_STYLE_OPTIONS.find((h) => h.id === (previewTheme.heroStyle || 'preset')) ||
    HERO_STYLE_OPTIONS[0];
  const activePreviewSearchOption =
    SEARCH_BAR_STYLE_OPTIONS.find((s) => s.id === (previewTheme.searchBarStyle || 'preset')) ||
    SEARCH_BAR_STYLE_OPTIONS[0];

  return (
    <div className="space-y-6">
      {/* 1. Design Preset Selector */}
      <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFE8DC] pb-4">
          <div>
            <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
              <Palette className="h-4 w-4 text-[#B86B1E]" /> Independent Desktop &amp; Mobile Design Themes
            </h3>
            <p className="text-xs text-[#5A6760] mt-0.5">
              Choose one design preset for <strong>Desktop (&ge;768px)</strong> and a different preset for <strong>Mobile (&lt;768px)</strong> — or keep them matched. Click <strong>Save Settings</strong> to publish.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetToOriginal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] text-xs font-semibold text-[#163326] transition-colors shrink-0 self-start sm:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset {editingDevice === 'desktop' ? 'Desktop' : 'Mobile'} to Original
          </button>
        </div>

        {/* Target Device Switcher: Edit Desktop Preset #1 vs Mobile Preset #2 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleSwitchEditingDevice('desktop')}
            className={cn(
              'text-left rounded-[10px] border-2 p-3.5 transition-all flex items-center justify-between gap-3 cursor-pointer',
              editingDevice === 'desktop'
                ? 'border-[#163326] bg-[#163326]/[0.04]'
                : 'border-[#E6DDD0] bg-[#FAF7F2]/60 hover:border-[#163326]/40'
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  'h-10 w-10 rounded-[8px] flex items-center justify-center shrink-0',
                  editingDevice === 'desktop'
                    ? 'bg-[#163326] text-white'
                    : 'bg-white border border-[#E6DDD0] text-[#163326]'
                )}
              >
                <Monitor className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#5A6760]">
                  Editing Desktop Design (&ge;768px)
                </p>
                <p className="text-sm font-bold text-[#15231C] truncate">
                  {desktopPreset.name}
                </p>
              </div>
            </div>
            <span
              className={cn(
                'px-2.5 py-1 rounded-[6px] text-[10px] font-bold shrink-0',
                editingDevice === 'desktop'
                  ? 'bg-[#163326] text-white'
                  : 'bg-white text-[#5A6760] border border-[#E6DDD0]'
              )}
            >
              {editingDevice === 'desktop' ? 'Editing' : 'Switch'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchEditingDevice('mobile')}
            className={cn(
              'text-left rounded-[10px] border-2 p-3.5 transition-all flex items-center justify-between gap-3 cursor-pointer',
              editingDevice === 'mobile'
                ? 'border-[#B86B1E] bg-[#B86B1E]/[0.05]'
                : 'border-[#E6DDD0] bg-[#FAF7F2]/60 hover:border-[#B86B1E]/40'
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  'h-10 w-10 rounded-[8px] flex items-center justify-center shrink-0',
                  editingDevice === 'mobile'
                    ? 'bg-[#B86B1E] text-white'
                    : 'bg-white border border-[#E6DDD0] text-[#B86B1E]'
                )}
              >
                <Smartphone className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#5A6760]">
                  Editing Mobile Design (&lt;768px)
                </p>
                <p className="text-sm font-bold text-[#15231C] truncate">
                  {isMobileSynced
                    ? `Matches Desktop (${desktopPreset.name})`
                    : effectiveMobilePreset.name}
                </p>
              </div>
            </div>
            <span
              className={cn(
                'px-2.5 py-1 rounded-[6px] text-[10px] font-bold shrink-0',
                editingDevice === 'mobile'
                  ? 'bg-[#B86B1E] text-white'
                  : 'bg-white text-[#5A6760] border border-[#E6DDD0]'
              )}
            >
              {editingDevice === 'mobile' ? 'Editing' : 'Switch'}
            </span>
          </button>
        </div>

        {/* Mobile Sync Notice / Quick Sync Action */}
        {editingDevice === 'mobile' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-xs">
            <span className="text-[#3C4B43]">
              {isMobileSynced ? (
                <>
                  Mobile currently mirrors your Desktop theme (<strong>{desktopPreset.name}</strong>). Click any preset card below to assign a separate Mobile theme.
                </>
              ) : (
                <>
                  Mobile has its own independent design (<strong>{effectiveMobilePreset.name}</strong>), separate from Desktop (<strong>{desktopPreset.name}</strong>).
                </>
              )}
            </span>
            {!isMobileSynced && (
              <button
                type="button"
                onClick={handleMatchMobileToDesktop}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] bg-white hover:bg-[#F3EDE2] text-xs font-semibold text-[#163326] transition-colors shrink-0"
              >
                <Link2 className="h-3.5 w-3.5" /> Match Desktop Theme
              </button>
            )}
          </div>
        )}

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#FAF7F2] rounded-[10px] border border-[#EFE8DC]">
          {CATEGORIES.map((cat) => {
            const count =
              cat === 'All'
                ? DESIGN_PRESETS.length
                : DESIGN_PRESETS.filter((p) => p.category === cat).length;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={cn(
                  'px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-all whitespace-nowrap',
                  active
                    ? 'bg-white text-[#163326] border border-[#E6DDD0]'
                    : 'text-[#5A6760] hover:text-[#163326]'
                )}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>

        {/* Preset Visual Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPresets.map((preset) => {
            const isDesktopActive = desktopPresetId === preset.id;
            const isMobileActive = effectiveMobilePresetId === preset.id;
            const isSelectedForTarget = editingTargetPresetId === preset.id;
            const tpl = preset.layoutTemplate;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={cn(
                  'text-left rounded-[10px] border-2 p-3.5 transition-all flex flex-col justify-between gap-3 group cursor-pointer',
                  isSelectedForTarget
                    ? editingDevice === 'mobile'
                      ? 'border-[#B86B1E] bg-[#FAF7F2]/60 ring-2 ring-[#B86B1E]/15'
                      : 'border-[#163326] bg-[#FAF7F2]/60 ring-2 ring-[#163326]/10'
                    : 'border-[#E6DDD0] bg-white hover:border-[#B86B1E]/60'
                )}
              >
                <div className="space-y-3 w-full">
                  {/* Layout-Specific Mini Wireframe Thumbnail */}
                  <div
                    className="rounded-[8px] overflow-hidden border p-2.5 space-y-2 transition-transform group-hover:scale-[1.01] h-[106px] flex flex-col justify-between"
                    style={{
                      backgroundColor: preset.colors.background,
                      borderColor: preset.colors.border,
                    }}
                  >
                    {tpl === 'airbnb' && (
                      <>
                        {/* Floating Pill Search + Icon Tabs */}
                        <div
                          className="rounded-full border px-2 py-1 flex items-center justify-between"
                          style={{ backgroundColor: preset.colors.card, borderColor: preset.colors.border }}
                        >
                          <div className="h-1.5 w-16 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.7 }} />
                          <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: preset.colors.primary }} />
                        </div>
                        <div className="flex items-center gap-2 border-b pb-1" style={{ borderColor: preset.colors.border }}>
                          {[0, 1, 2, 3].map((n) => (
                            <div key={n} className="flex flex-col items-center gap-0.5">
                              <div className="h-2 w-2 rounded-sm" style={{ backgroundColor: n === 0 ? preset.colors.ink : preset.colors.muted, opacity: n === 0 ? 0.9 : 0.4 }} />
                              <div className="h-0.5 w-4 rounded-full" style={{ backgroundColor: n === 0 ? preset.colors.ink : 'transparent' }} />
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[0, 1, 2].map((n) => (
                            <div key={n} className="space-y-1">
                              <div className="h-7 rounded-md" style={{ backgroundColor: preset.colors.surface }} />
                              <div className="h-1 w-3/4 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.65 }} />
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {tpl === 'getyourguide' && (
                      <>
                        <div
                          className="rounded-lg p-2 space-y-1.5"
                          style={{ backgroundColor: preset.colors.secondary }}
                        >
                          <div className="h-1.5 w-20 rounded-full bg-white/90" />
                          <div className="flex items-center gap-1 bg-white rounded-full p-0.5 pl-2">
                            <div className="h-1 w-14 rounded-full bg-gray-300" />
                            <div className="h-3 w-7 rounded-full ml-auto" style={{ backgroundColor: preset.colors.primary }} />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[0, 1].map((n) => (
                            <div
                              key={n}
                              className="rounded-md border p-1 flex items-center gap-1.5"
                              style={{ backgroundColor: preset.colors.card, borderColor: preset.colors.border }}
                            >
                              <div className="h-6 w-7 rounded-sm shrink-0" style={{ backgroundColor: preset.colors.surface }} />
                              <div className="space-y-1 flex-1">
                                <div className="h-1.5 w-full rounded-full" style={{ backgroundColor: preset.colors.secondary, opacity: 0.75 }} />
                                <div className="h-1 w-2/3 rounded-full" style={{ backgroundColor: preset.colors.primary }} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {tpl === 'klook' && (
                      <>
                        <div className="rounded-lg h-8 relative overflow-hidden p-1.5 flex items-end" style={{ backgroundColor: preset.colors.secondary }}>
                          <div className="h-1.5 w-16 rounded-full bg-white/90" />
                          <span className="ml-auto px-1.5 py-0.5 rounded text-[7px] font-bold text-white" style={{ backgroundColor: preset.colors.primary }}>
                            DEALS
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 px-0.5">
                          {['#FFEDD5', '#D1FAE5', '#E0F2FE', '#FEF3C7'].map((bg, idx) => (
                            <div key={idx} className="h-4 w-4 rounded-md" style={{ backgroundColor: idx === 0 ? preset.colors.primary : bg }} />
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[0, 1].map((n) => (
                            <div
                              key={n}
                              className="rounded-lg border p-1 flex items-center justify-between"
                              style={{ backgroundColor: preset.colors.card, borderColor: preset.colors.border }}
                            >
                              <div className="h-1.5 w-10 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.7 }} />
                              <div className="h-2 w-4 rounded" style={{ backgroundColor: preset.colors.primary }} />
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {tpl === 'apple' && (
                      <>
                        {/* Centered Apple Keynote + Bento + Floating Pill Dock */}
                        <div className="text-center space-y-1">
                          <div className="h-2 w-24 rounded-full mx-auto" style={{ backgroundColor: preset.colors.ink, opacity: 0.9 }} />
                          <div className="flex items-center justify-center gap-1">
                            <span className="h-2.5 w-9 rounded-full" style={{ backgroundColor: preset.colors.primary }} />
                            <span className="h-2.5 w-7 rounded-full border" style={{ borderColor: preset.colors.border }} />
                          </div>
                        </div>
                        <div className="grid grid-cols-12 gap-1.5">
                          <div className="col-span-7 h-8 rounded-lg border" style={{ backgroundColor: preset.colors.surface, borderColor: preset.colors.border }} />
                          <div className="col-span-5 h-8 rounded-lg border" style={{ backgroundColor: preset.colors.card, borderColor: preset.colors.border }} />
                        </div>
                        <div
                          className="mx-auto w-24 h-2.5 rounded-full border flex items-center justify-around px-1"
                          style={{ backgroundColor: preset.colors.card, borderColor: preset.colors.border }}
                        >
                          <span className="h-1.5 w-4 rounded-full" style={{ backgroundColor: preset.colors.primary }} />
                          <span className="h-1 w-2 rounded-full" style={{ backgroundColor: preset.colors.muted }} />
                          <span className="h-1 w-2 rounded-full" style={{ backgroundColor: preset.colors.muted }} />
                        </div>
                      </>
                    )}

                    {tpl === 'editorial' && (
                      <>
                        {/* Asymmetric 50/50 Luxury Split Hero + Tall Portrait Cards */}
                        <div className="grid grid-cols-12 gap-2 items-center flex-1">
                          <div className="col-span-6 space-y-1.5">
                            <div className="h-1 w-10 rounded-full" style={{ backgroundColor: preset.colors.primary }} />
                            <div className="h-2 w-full rounded-sm" style={{ backgroundColor: preset.colors.ink, opacity: 0.85 }} />
                            <div className="h-2 w-3/4 rounded-sm" style={{ backgroundColor: preset.colors.ink, opacity: 0.6 }} />
                            <div className="h-3 w-11 rounded-sm mt-1" style={{ backgroundColor: preset.colors.secondary }} />
                          </div>
                          <div
                            className="col-span-6 h-full rounded-sm border"
                            style={{ backgroundColor: preset.colors.surface, borderColor: preset.colors.border }}
                          />
                        </div>
                        <div className="border-t pt-1 flex items-center justify-between" style={{ borderColor: preset.colors.border }}>
                          <div className="h-1 w-8" style={{ backgroundColor: preset.colors.ink }} />
                          <div className="h-1 w-6" style={{ backgroundColor: preset.colors.muted, opacity: 0.5 }} />
                          <div className="h-1 w-6" style={{ backgroundColor: preset.colors.muted, opacity: 0.5 }} />
                        </div>
                      </>
                    )}

                    {tpl === 'joyful' && (
                      <>
                        {/* Borderless sunlit header + two-tone bold bars + dashed line */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-3 w-3 rounded-full shrink-0"
                              style={{
                                background: `linear-gradient(135deg, ${preset.colors.primary}, #FFD57A)`,
                              }}
                            />
                            <div className="h-1.5 w-12 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.85 }} />
                          </div>
                          <span
                            className="px-2 py-0.5 rounded-full text-[7px] font-bold text-white"
                            style={{ backgroundColor: preset.colors.primary }}
                          >
                            Joyful
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center gap-1">
                            <div className="h-2 w-10 rounded-full" style={{ backgroundColor: preset.colors.muted, opacity: 0.65 }} />
                            <div className="h-2 w-14 rounded-full" style={{ backgroundColor: preset.colors.ink }} />
                          </div>
                          <div className="h-1 w-24 rounded-full" style={{ backgroundColor: preset.colors.muted, opacity: 0.45 }} />
                        </div>
                        <div className="border-t border-dashed pt-1.5 flex items-center gap-2" style={{ borderColor: preset.colors.border }}>
                          <span className="h-3 w-3 rounded-full" style={{ backgroundColor: '#FFD57A' }} />
                          <span className="h-1.5 w-8 rounded-full" style={{ backgroundColor: preset.colors.muted, opacity: 0.6 }} />
                          <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: preset.colors.ink }} />
                        </div>
                      </>
                    )}

                    {tpl === 'voyager' && (
                      <>
                        {/* Personal Greeting + Pill Search + Rounded Banner + Category Squares + Split Card */}
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-3.5 w-3.5 rounded-full shrink-0"
                              style={{ backgroundColor: preset.colors.primary }}
                            />
                            <div className="space-y-0.5">
                              <div className="h-1.5 w-12 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.85 }} />
                              <div className="h-1 w-9 rounded-full" style={{ backgroundColor: preset.colors.muted, opacity: 0.5 }} />
                            </div>
                          </div>
                          <span
                            className="h-3.5 w-3.5 rounded-full border"
                            style={{ backgroundColor: preset.colors.surface, borderColor: preset.colors.border }}
                          />
                        </div>
                        <div
                          className="rounded-full px-2 py-0.5 flex items-center justify-between border"
                          style={{ backgroundColor: preset.colors.surface, borderColor: preset.colors.border }}
                        >
                          <div className="h-1 w-14 rounded-full" style={{ backgroundColor: preset.colors.muted, opacity: 0.55 }} />
                          <div className="h-1.5 w-2 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.6 }} />
                        </div>
                        <div
                          className="rounded-lg p-1.5 flex items-center justify-between border"
                          style={{ backgroundColor: preset.colors.surface, borderColor: preset.colors.border }}
                        >
                          <div className="space-y-1">
                            <div className="h-1.5 w-14 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.85 }} />
                            <span
                              className="inline-block h-2.5 w-9 rounded-full"
                              style={{ backgroundColor: preset.colors.primary }}
                            />
                          </div>
                          <div className="h-6 w-10 rounded-md" style={{ backgroundColor: preset.colors.border }} />
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          {[0, 1, 2, 3, 4].map((n) => (
                            <div
                              key={n}
                              className="h-3.5 rounded-md"
                              style={{ backgroundColor: n === 0 ? preset.colors.primary : preset.colors.surface }}
                            />
                          ))}
                        </div>
                      </>
                    )}

                    {tpl === 'original' && (
                      <>
                        <div className="h-2 rounded-sm w-full" style={{ backgroundColor: preset.colors.secondary }} />
                        <div className="flex items-center justify-between gap-2 pb-1 border-b" style={{ borderColor: preset.colors.border }}>
                          <span className="text-[9px] font-bold truncate" style={{ color: preset.colors.ink }}>
                            {settings.siteName || DEFAULT_BRAND_NAME}
                          </span>
                          <span className="h-2 w-6 rounded-full" style={{ backgroundColor: preset.colors.primary }} />
                        </div>
                        <div
                          className="p-1.5 border flex items-center justify-between gap-2 rounded-lg"
                          style={{ backgroundColor: preset.colors.card, borderColor: preset.colors.border }}
                        >
                          <div className="space-y-1 flex-1">
                            <div className="h-1.5 w-3/4 rounded-full" style={{ backgroundColor: preset.colors.ink, opacity: 0.85 }} />
                            <div className="h-1 w-1/2 rounded-full" style={{ backgroundColor: preset.colors.muted, opacity: 0.55 }} />
                          </div>
                          <span
                            className="px-2 py-0.5 text-[8px] font-bold text-white rounded-full"
                            style={{ backgroundColor: preset.colors.primary }}
                          >
                            Book
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Preset Title, Desktop/Mobile Active Badges & Summary */}
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-bold text-[#15231C] leading-snug">
                        {preset.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {isDesktopActive && (
                          <span
                            title="Active on Desktop"
                            className="inline-flex items-center gap-1 rounded-full bg-[#163326] px-2 py-0.5 text-[10px] font-bold text-white"
                          >
                            <Monitor className="h-2.5 w-2.5" /> Desktop
                          </span>
                        )}
                        {isMobileActive && (
                          <span
                            title="Active on Mobile"
                            className="inline-flex items-center gap-1 rounded-full bg-[#B86B1E] px-2 py-0.5 text-[10px] font-bold text-white"
                          >
                            <Smartphone className="h-2.5 w-2.5" /> Mobile
                          </span>
                        )}
                        {!isDesktopActive && !isMobileActive && isSelectedForTarget && (
                          <span className="h-5 w-5 rounded-full bg-[#163326] text-white flex items-center justify-center shrink-0">
                            <Check className="h-3 w-3 stroke-[3]" />
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="inline-block rounded-md bg-[#F3EDE2] px-2 py-0.5 text-[10px] font-bold text-[#163326]">
                      {preset.layoutBadge}
                    </span>
                    <p className="text-[11px] font-medium text-[#5A6760] leading-relaxed">
                      {preset.layoutSummary}
                    </p>
                  </div>
                </div>

                {/* Color Swatches & Font Pair Footer */}
                <div className="pt-2.5 border-t border-[#EFE8DC] flex items-center justify-between gap-2 w-full">
                  <div className="flex items-center gap-1">
                    {[
                      preset.colors.primary,
                      preset.colors.secondary,
                      preset.colors.background,
                      preset.colors.surface,
                    ].map((hex, idx) => (
                      <span
                        key={idx}
                        className="h-3.5 w-3.5 rounded-full border border-black/15"
                        style={{ backgroundColor: hex }}
                        title={hex}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] font-medium text-[#6B7871] truncate">
                    {preset.fonts.heading}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1B. Independent Hero Design & Search Bar Selector (Desktop vs Mobile) */}
      <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#E6DDD0] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8DC] pb-3.5">
          <div>
            <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
              <LayoutTemplate className="h-4 w-4 text-[#B86B1E]" /> Choose{' '}
              {editingDevice === 'desktop' ? 'Desktop' : 'Mobile'} Hero Design &amp; Search Bar
            </h3>
            <p className="text-xs text-[#5A6760] mt-0.5">
              Mix and match any Hero architecture and Search Bar style for{' '}
              <strong>
                {editingDevice === 'desktop' ? 'Desktop (>=768px)' : 'Mobile (<768px)'}
              </strong>{' '}
              without altering your other device.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[#FAF7F2] border border-[#E6DDD0]">
            <button
              type="button"
              onClick={() => handleSwitchEditingDevice('desktop')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors',
                editingDevice === 'desktop'
                  ? 'bg-[#163326] text-white'
                  : 'text-[#5A6760] hover:text-[#163326]'
              )}
            >
              <Monitor className="h-3.5 w-3.5" /> Desktop
            </button>
            <button
              type="button"
              onClick={() => handleSwitchEditingDevice('mobile')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors',
                editingDevice === 'mobile'
                  ? 'bg-[#B86B1E] text-white'
                  : 'text-[#5A6760] hover:text-[#163326]'
              )}
            >
              <Smartphone className="h-3.5 w-3.5" /> Mobile
            </button>
          </div>
        </div>

        {/* Hero Layout Options Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-[#163326] flex items-center gap-1.5">
              <LayoutTemplate className="h-3.5 w-3.5 text-[#B86B1E]" /> Hero Layout Architecture (
              {editingDevice === 'desktop' ? 'Desktop' : 'Mobile'})
            </label>
            {activeEditingHeroStyle !== 'preset' && (
              <button
                type="button"
                onClick={() => updateDeviceCustomization({ heroStyle: 'preset' })}
                className="text-[11px] font-semibold text-[#B86B1E] hover:underline"
              >
                Use Preset Default Hero
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {HERO_STYLE_OPTIONS.map((heroOpt) => {
              const selected = activeEditingHeroStyle === heroOpt.id;
              return (
                <button
                  key={heroOpt.id}
                  type="button"
                  onClick={() => updateDeviceCustomization({ heroStyle: heroOpt.id })}
                  className={cn(
                    'text-left rounded-[10px] border-2 p-3.5 transition-all flex flex-col justify-between gap-2 cursor-pointer',
                    selected
                      ? editingDevice === 'mobile'
                        ? 'border-[#B86B1E] bg-[#B86B1E]/[0.05]'
                        : 'border-[#163326] bg-[#163326]/[0.04]'
                      : 'border-[#E6DDD0] bg-[#FAF7F2]/50 hover:border-[#B86B1E]/60 hover:bg-white'
                  )}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-[#15231C] leading-snug">
                        {heroOpt.name}
                      </span>
                      {selected && (
                        <span
                          className={cn(
                            'h-4 w-4 rounded-[6px] text-white flex items-center justify-center shrink-0',
                            editingDevice === 'mobile' ? 'bg-[#B86B1E]' : 'bg-[#163326]'
                          )}
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <span className="inline-block rounded bg-white border border-[#E6DDD0] px-1.5 py-0.5 text-[10px] font-bold text-[#163326]">
                      {heroOpt.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A6760] leading-relaxed">
                    {heroOpt.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Search Bar Options Grid */}
        <div className="space-y-3 pt-4 border-t border-[#EFE8DC]">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-[#163326] flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-[#B86B1E]" /> Search Bar Design (
              {editingDevice === 'desktop' ? 'Desktop' : 'Mobile'})
            </label>
            {activeEditingSearchBarStyle !== 'preset' && (
              <button
                type="button"
                onClick={() => updateDeviceCustomization({ searchBarStyle: 'preset' })}
                className="text-[11px] font-semibold text-[#B86B1E] hover:underline"
              >
                Use Preset Default Search
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {SEARCH_BAR_STYLE_OPTIONS.map((searchOpt) => {
              const selected = activeEditingSearchBarStyle === searchOpt.id;
              return (
                <button
                  key={searchOpt.id}
                  type="button"
                  onClick={() => updateDeviceCustomization({ searchBarStyle: searchOpt.id })}
                  className={cn(
                    'text-left rounded-[10px] border-2 p-3 transition-all flex flex-col justify-between gap-1.5 cursor-pointer',
                    selected
                      ? editingDevice === 'mobile'
                        ? 'border-[#B86B1E] bg-[#B86B1E]/[0.05]'
                        : 'border-[#163326] bg-[#163326]/[0.04]'
                      : 'border-[#E6DDD0] bg-[#FAF7F2]/50 hover:border-[#B86B1E]/60 hover:bg-white'
                  )}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-[#15231C] leading-snug">
                        {searchOpt.name}
                      </span>
                      {selected && (
                        <span
                          className={cn(
                            'h-4 w-4 rounded-[6px] text-white flex items-center justify-center shrink-0',
                            editingDevice === 'mobile' ? 'bg-[#B86B1E]' : 'bg-[#163326]'
                          )}
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <span className="inline-block rounded bg-white border border-[#E6DDD0] px-1.5 py-0.5 text-[10px] font-bold text-[#163326]">
                      {searchOpt.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A6760] leading-relaxed">
                    {searchOpt.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Live Structural Desktop & Mobile Preview */}
      <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#E6DDD0] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8DC] pb-3">
          <div>
            <h3 className="text-base font-bold text-[#163326]">
              Live {previewDevice === 'desktop' ? 'Desktop' : 'Mobile'} Layout &amp; Theme Preview
            </h3>
            <p className="text-xs text-[#5A6760]">
              {previewDevice === 'desktop' ? 'Desktop theme' : 'Mobile theme'}:{' '}
              <strong className="text-[#15231C]">{activePreset.name}</strong> · Hero:{' '}
              <strong className="text-[#15231C]">{activePreviewHeroOption.name}</strong> · Search:{' '}
              <strong className="text-[#15231C]">{activePreviewSearchOption.name}</strong> ·{' '}
              {effectiveHeadingFont} / {effectiveBodyFont}
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[#FAF7F2] border border-[#E6DDD0]">
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors',
                previewDevice === 'mobile'
                  ? 'bg-white text-[#163326] border border-[#E6DDD0]'
                  : 'text-[#5A6760] hover:text-[#163326]'
              )}
            >
              <Smartphone className="h-3.5 w-3.5" /> Mobile
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors',
                previewDevice === 'desktop'
                  ? 'bg-white text-[#163326] border border-[#E6DDD0]'
                  : 'text-[#5A6760] hover:text-[#163326]'
              )}
            >
              <Monitor className="h-3.5 w-3.5" /> Desktop
            </button>
          </div>
        </div>

        {/* Simulated Storefront Viewport Showing Real Layout Template Differences */}
        <div className="flex justify-center bg-[#F3EDE2]/60 rounded-[10px] p-4 sm:p-6 border border-[#EFE8DC]">
          <div
            data-storefront-preview="true"
            className={cn(
              'w-full overflow-hidden border transition-all duration-300 flex flex-col justify-between rounded-[10px]',
              previewDevice === 'mobile' ? 'max-w-[340px]' : 'max-w-3xl'
            )}
            style={{
              backgroundColor: effectiveBg,
              color: effectiveInk,
              borderColor: activePreset.colors.border,
              fontFamily: resolveFontStack(effectiveBodyFont, 'sans'),
            }}
          >
            <div>
              {/* Optional Top Utility Strip for Original / GYG / Klook on Desktop */}
              {previewDevice === 'desktop' &&
                (activePreset.layoutTemplate === 'original' || activePreset.layoutTemplate === 'getyourguide') && (
                  <div
                    className="px-4 py-1.5 text-[10px] text-white/90 flex items-center justify-between"
                    style={{ backgroundColor: effectiveSecondary }}
                  >
                    <span>Private Bali Concierge · 24/7 Support</span>
                    <span>USD · Track Booking</span>
                  </div>
                )}

              {/* Preview Top Navigation Bar (Hidden on Voyager Mobile since Greeting Bar leads the screen) */}
              {!(previewDevice === 'mobile' && activePreset.layoutTemplate === 'voyager') && (
                <div
                  className="px-4 py-3 flex items-center justify-between border-b"
                  style={{
                    backgroundColor: previewTheme.hasCustomNavColor
                      ? effectiveNavBg
                      : activePreset.isDark
                      ? 'rgba(22, 24, 29, 0.92)'
                      : activePreset.shape.headerStyle === 'glass'
                      ? 'rgba(255,255,255,0.82)'
                      : activePreset.colors.card,
                    borderColor: previewTheme.isNavDark ? 'rgba(255,255,255,0.14)' : activePreset.colors.border,
                  }}
                >
                  <span
                    className="text-sm font-bold"
                    style={{
                      color: previewTheme.hasCustomNavColor ? effectiveNavText : effectiveInk,
                      fontFamily: resolveFontStack(effectiveHeadingFont, 'serif'),
                    }}
                  >
                    {settings.siteName || DEFAULT_BRAND_NAME}
                  </span>
                  {previewDevice === 'desktop' && (
                    <div
                      className={cn(
                        'flex items-center gap-4 text-[11px] font-medium',
                        activePreset.layoutTemplate === 'editorial' && 'uppercase tracking-widest text-[10px]'
                      )}
                      style={{
                        color: previewTheme.hasCustomNavColor ? effectiveNavText : activePreset.colors.muted,
                      }}
                    >
                      <span>Tours</span>
                      <span>Planner</span>
                      <span>Journal</span>
                    </div>
                  )}
                  <span
                    className="px-3 py-1 text-[11px] font-bold text-white"
                    style={{
                      backgroundColor: effectivePrimary,
                      borderRadius: effectiveBtnRadius,
                    }}
                  >
                    Sign In
                  </span>
                </div>
              )}

              {/* TEMPLATE-SPECIFIC LIVE BODY */}
              {activePreset.layoutTemplate === 'airbnb' ? (
                <div className="p-4 space-y-4">
                  {/* Floating Pill Search */}
                  <div
                    className="rounded-full border p-1 pl-3.5 flex items-center justify-between shadow-sm"
                    style={{ backgroundColor: activePreset.colors.card, borderColor: activePreset.colors.border }}
                  >
                    <span className="text-[11px]" style={{ color: activePreset.colors.muted }}>
                      Where in Bali? · Any date
                    </span>
                    <span
                      className="h-6 w-6 rounded-full text-white flex items-center justify-center shrink-0"
                      style={{ backgroundColor: effectivePrimary }}
                    >
                      <Search className="h-3 w-3" />
                    </span>
                  </div>
                  {/* Icon-Tab Bar */}
                  <div className="flex items-center gap-4 border-b pb-2 text-[11px] font-semibold" style={{ borderColor: activePreset.colors.border }}>
                    <span className="pb-1 border-b-2" style={{ borderColor: effectiveInk, color: effectiveInk }}>All Categories</span>
                    <span style={{ color: activePreset.colors.muted }}>Temples</span>
                    <span style={{ color: activePreset.colors.muted }}>Waterfalls</span>
                    <span style={{ color: activePreset.colors.muted }}>Adventure</span>
                  </div>
                  {/* Borderless Square Photo Cards */}
                  <div className={cn('grid gap-3', previewDevice === 'desktop' ? 'grid-cols-3' : 'grid-cols-2')}>
                    {['Ubud Jungle Swing', 'Nusa Penida Cliff', 'Mount Batur Dawn'].slice(0, previewDevice === 'desktop' ? 3 : 2).map((t, i) => (
                      <div key={t} className="space-y-1.5">
                        <div
                          className="aspect-square relative p-2 flex items-start justify-between"
                          style={{ backgroundColor: effectiveSurface, borderRadius: effectiveCardRadius }}
                        >
                          <span className="rounded-full bg-white/95 px-2 py-0.5 text-[9px] font-bold text-[#222222]">
                            Guest favorite
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span className="truncate">{t}</span>
                          <span className="inline-flex items-center gap-0.5 shrink-0">
                            <Star
                              className="h-2.5 w-2.5 fill-current"
                              style={{ color: effectivePrimary }}
                            />{' '}
                            4.9
                          </span>
                        </div>
                        <p className="text-[11px] font-bold tabular-nums">
                          ${75 + i * 20} <span className="font-normal" style={{ color: activePreset.colors.muted }}>per guest</span>
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : activePreset.layoutTemplate === 'getyourguide' ? (
                <div className="space-y-3 pb-4">
                  {/* Maritime Search Hero + Trust Strip */}
                  <div className="p-4 text-white space-y-2.5" style={{ backgroundColor: effectiveSecondary }}>
                    <h4
                      className="text-base sm:text-lg font-extrabold leading-tight"
                      style={{ fontFamily: resolveFontStack(effectiveHeadingFont, 'sans') }}
                    >
                      Unforgettable Private Bali Excursions
                    </h4>
                    <div className="rounded-full bg-white p-1 pl-3 flex items-center justify-between">
                      <span className="text-[11px] text-gray-500">Where are you going?</span>
                      <span
                        className="h-6 w-6 rounded-full text-white flex items-center justify-center shrink-0"
                        style={{ backgroundColor: effectivePrimary }}
                      >
                        <Search className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                  <div className="px-4 flex items-center justify-between text-[10px] font-semibold" style={{ color: effectiveSecondary }}>
                    <span>✓ Free cancellation</span>
                    <span>✓ Verified local guides</span>
                  </div>
                  <div className={cn('px-4 grid gap-3', previewDevice === 'desktop' ? 'grid-cols-2' : 'grid-cols-1')}>
                    {['Ubud Sacred Waterfalls & Rice Terrace', 'Nusa Penida West Coast Day Trip'].map((t, i) => (
                      <div
                        key={t}
                        className="border p-3 space-y-1.5"
                        style={{ backgroundColor: activePreset.colors.card, borderColor: activePreset.colors.border, borderRadius: effectiveCardRadius }}
                      >
                        <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: activePreset.colors.muted }}>
                          GUIDED ACTIVITY · 9 HOURS
                        </p>
                        <p className="text-xs font-bold" style={{ color: effectiveSecondary }}>{t}</p>
                        <div className="flex items-center justify-between pt-1.5 border-t text-[11px]" style={{ borderColor: activePreset.colors.border }}>
                          <span className="font-bold text-amber-500">★ 4.9 (128)</span>
                          <span className="font-extrabold" style={{ color: effectiveSecondary }}>From ${70 + i * 25}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : activePreset.layoutTemplate === 'klook' ? (
                <div className="p-3.5 space-y-3">
                  <div className="rounded-xl p-3.5 text-white space-y-1" style={{ backgroundColor: effectiveSecondary }}>
                    <span className="px-2 py-0.5 rounded text-[9px] font-bold text-white" style={{ backgroundColor: effectivePrimary }}>
                      Instant Deals
                    </span>
                    <h4 className="text-sm font-extrabold" style={{ fontFamily: resolveFontStack(effectiveHeadingFont, 'sans') }}>
                      Discover Bali Like a Local
                    </h4>
                  </div>
                  {/* Colorful App Category Tiles */}
                  <div className="flex items-center justify-around gap-2">
                    {['All', 'Ubud', 'Islands', 'Culture'].map((label, idx) => (
                      <div key={label} className="flex flex-col items-center gap-1">
                        <div
                          className="h-8 w-8 rounded-xl"
                          style={{ backgroundColor: idx === 0 ? effectivePrimary : effectiveSurface }}
                        />
                        <span className="text-[9px] font-bold">{label}</span>
                      </div>
                    ))}
                  </div>
                  {/* 2-Column Mobile App Grid */}
                  <div className={cn('grid gap-2.5', previewDevice === 'desktop' ? 'grid-cols-3' : 'grid-cols-2')}>
                    {['Ubud Swing & Waterfall', 'Penida Snorkeling', 'Uluwatu Kecak'].slice(0, previewDevice === 'desktop' ? 3 : 2).map((t, i) => (
                      <div
                        key={t}
                        className="border overflow-hidden"
                        style={{ backgroundColor: activePreset.colors.card, borderColor: activePreset.colors.border, borderRadius: effectiveCardRadius }}
                      >
                        <div className="h-14 p-1.5" style={{ backgroundColor: effectiveSurface }}>
                          <span className="px-1.5 py-0.5 rounded text-[8px] font-bold text-white" style={{ backgroundColor: effectivePrimary }}>
                            Bestseller
                          </span>
                        </div>
                        <div className="p-2 space-y-1">
                          <p className="text-[11px] font-bold line-clamp-1">{t}</p>
                          <p className="text-[10px] font-bold" style={{ color: effectivePrimary }}>★ 4.9 · From ${65 + i * 15}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : activePreset.layoutTemplate === 'apple' ? (
                <div className="p-5 space-y-4">
                  {/* Centered Apple Keynote Hero */}
                  <div className="text-center space-y-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: effectivePrimary }}>
                      {settings.siteName || DEFAULT_BRAND_NAME}
                    </p>
                    <h4
                      className={cn('font-bold tracking-tight leading-tight', previewDevice === 'mobile' ? 'text-xl' : 'text-2xl')}
                      style={{ fontFamily: resolveFontStack(effectiveHeadingFont, 'sans') }}
                    >
                      Bali, thoughtfully curated.
                    </h4>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <span
                        className="px-3.5 py-1 text-[10px] font-semibold text-white"
                        style={{ backgroundColor: effectivePrimary, borderRadius: effectiveBtnRadius }}
                      >
                        Explore Experiences
                      </span>
                      <span
                        className="px-3 py-1 text-[10px] font-semibold border"
                        style={{ borderColor: activePreset.colors.border, borderRadius: effectiveBtnRadius }}
                      >
                        Plan Trip
                      </span>
                    </div>
                  </div>
                  {/* Apple Bento Spotlight Grid */}
                  <div className={cn('grid gap-3', previewDevice === 'desktop' ? 'grid-cols-12' : 'grid-cols-1')}>
                    <div
                      className={cn('p-3.5 border space-y-1.5', previewDevice === 'desktop' && 'col-span-7')}
                      style={{ backgroundColor: effectiveSurface, borderColor: activePreset.colors.border, borderRadius: effectiveCardRadius }}
                    >
                      <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: effectivePrimary }}>
                        Signature Bento Spotlight
                      </span>
                      <p className="text-xs font-bold">Ubud Sacred Waterfalls &amp; Terraces</p>
                      <p className="text-[11px] font-bold">From $75</p>
                    </div>
                    <div
                      className={cn('p-3.5 border space-y-1', previewDevice === 'desktop' && 'col-span-5')}
                      style={{ backgroundColor: activePreset.colors.card, borderColor: activePreset.colors.border, borderRadius: effectiveCardRadius }}
                    >
                      <span className="text-[9px] font-semibold uppercase" style={{ color: activePreset.colors.muted }}>
                        Nusa Penida
                      </span>
                      <p className="text-xs font-bold">Private Island Charter</p>
                      <p className="text-[11px] font-bold" style={{ color: effectivePrimary }}>From $95 →</p>
                    </div>
                  </div>
                </div>
              ) : activePreset.layoutTemplate === 'editorial' ? (
                <div className="p-5 space-y-4">
                  {/* Asymmetric Luxury Magazine Split */}
                  <div className={cn('grid gap-4 items-center', previewDevice === 'desktop' ? 'grid-cols-12' : 'grid-cols-1')}>
                    <div className={cn('space-y-2', previewDevice === 'desktop' && 'col-span-6')}>
                      <p className="text-[9px] font-semibold uppercase tracking-[0.22em]" style={{ color: effectivePrimary }}>
                        Private Island Journeys
                      </p>
                      <h4
                        className="text-xl font-serif font-medium leading-tight"
                        style={{ fontFamily: resolveFontStack(effectiveHeadingFont, 'serif') }}
                      >
                        Quiet sanctuaries across sacred Bali.
                      </h4>
                      <span
                        className="inline-block px-3.5 py-1.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-white"
                        style={{ backgroundColor: effectiveSecondary, borderRadius: effectiveBtnRadius }}
                      >
                        Discover Journeys
                      </span>
                    </div>
                    <div
                      className={cn('aspect-[4/3] border', previewDevice === 'desktop' && 'col-span-6')}
                      style={{ backgroundColor: effectiveSurface, borderColor: activePreset.colors.border, borderRadius: effectiveCardRadius }}
                    />
                  </div>
                  {/* Hairline Editorial Index */}
                  <div className="pt-2 border-t flex items-center justify-between text-[9px] uppercase tracking-[0.16em]" style={{ borderColor: activePreset.colors.border }}>
                    <span className="font-bold">01. Collection</span>
                    <span style={{ color: activePreset.colors.muted }}>All · Ubud · Coast · Heritage</span>
                  </div>
                </div>
              ) : activePreset.layoutTemplate === 'joyful' ? (
                /* JOYFUL BORDERLESS EDITORIAL PREVIEW (Day-to-Day inspired) */
                <div className={cn('p-5 space-y-4', previewDevice === 'desktop' && 'p-6')}>
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: activePreset.colors.muted }}>
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: effectivePrimary }}
                      />
                      <span>Curated in Bali</span>
                    </div>
                    <h4
                      className={cn('font-extrabold leading-[1.12] tracking-tight', previewDevice === 'mobile' ? 'text-xl' : 'text-2xl')}
                      style={{ fontFamily: resolveFontStack(effectiveHeadingFont, 'sans') }}
                    >
                      <span style={{ color: activePreset.colors.muted }}>Every Bali day, </span>
                      <span style={{ color: effectiveInk }}>unforgettably yours.</span>
                    </h4>
                  </div>

                  <div className="border-t border-dashed pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3" style={{ borderColor: activePreset.colors.border }}>
                    <div className="space-y-1">
                      <span className="inline-block text-sm">✨</span>
                      <p className="text-xs font-extrabold leading-snug">
                        <span style={{ color: activePreset.colors.muted }}>Only </span>
                        <span style={{ color: effectiveInk }}>handpicked routes.</span>
                      </p>
                      <p className="text-[11px]" style={{ color: activePreset.colors.muted }}>
                        Zero rigid templates — just warm hosts and hidden waterfalls.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <span className="inline-block text-sm">🌙</span>
                      <p className="text-xs font-extrabold leading-snug">
                        <span style={{ color: activePreset.colors.muted }}>No clutter, </span>
                        <span style={{ color: effectiveInk }}>just pure island joy.</span>
                      </p>
                      <p className="text-[11px]" style={{ color: activePreset.colors.muted }}>
                        Sunrise volcanoes, forest swings, and effortless private rides.
                      </p>
                    </div>
                  </div>
                </div>
              ) : activePreset.layoutTemplate === 'voyager' ? (
                /* VOYAGER MOBILE APP UX PREVIEW */
                <div className="p-3.5 sm:p-4 space-y-3.5">
                  {/* Personal Greeting Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-8 w-8 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: effectivePrimary }}
                      >
                        B
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold truncate">
                          Welcome to {settings.siteName || DEFAULT_BRAND_NAME}
                        </p>
                        <p className="text-[10px]" style={{ color: activePreset.colors.muted }}>
                          Find your next Bali adventure
                        </p>
                      </div>
                    </div>
                    <span
                      className="h-7 w-7 rounded-full border flex items-center justify-center shrink-0"
                      style={{ backgroundColor: effectiveSurface, borderColor: activePreset.colors.border }}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                    </span>
                  </div>

                  {/* Pill Search Bar */}
                  <div
                    className="rounded-full border px-3 py-1.5 flex items-center justify-between"
                    style={{ backgroundColor: effectiveSurface, borderColor: activePreset.colors.border }}
                  >
                    <span className="inline-flex items-center gap-1.5 text-[10px]" style={{ color: activePreset.colors.muted }}>
                      <Search className="h-3 w-3" /> Where in Bali are you exploring?
                    </span>
                    <SlidersHorizontal className="h-3 w-3 opacity-60" />
                  </div>

                  {/* Rounded Hero Promo Card */}
                  <div
                    className="p-3.5 border flex items-center justify-between gap-3"
                    style={{
                      background: `linear-gradient(100deg, ${effectiveSurface} 0%, ${activePreset.colors.border} 100%)`,
                      borderColor: activePreset.colors.border,
                      borderRadius: effectiveCardRadius,
                    }}
                  >
                    <div className="space-y-1.5 max-w-[68%]">
                      <h4
                        className="text-sm font-extrabold leading-tight"
                        style={{ fontFamily: resolveFontStack(effectiveHeadingFont, 'sans') }}
                      >
                        Discover Amazing Bali Tours
                      </h4>
                      <p className="text-[10px]" style={{ color: activePreset.colors.muted }}>
                        Book your next private Bali trip with ease
                      </p>
                      <span
                        className="inline-flex items-center gap-1 px-3 py-1 text-[10px] font-bold text-white"
                        style={{ backgroundColor: effectivePrimary, borderRadius: effectiveBtnRadius }}
                      >
                        Explore <ArrowRight className="h-2.5 w-2.5" />
                      </span>
                    </div>
                  </div>

                  {/* Explore by Category Tiles */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span>Explore by Category</span>
                      <span className="text-[9px] font-semibold" style={{ color: activePreset.colors.muted }}>
                        See all &gt;
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {['All', 'Ubud', 'Islands', 'Temples', 'Nature'].map((cat, idx) => (
                        <div
                          key={cat}
                          className="rounded-xl py-2 px-1 text-center border text-[9px] font-semibold"
                          style={{
                            backgroundColor: idx === 0 ? effectivePrimary : effectiveSurface,
                            color: idx === 0 ? '#FFFFFF' : effectiveInk,
                            borderColor: idx === 0 ? effectivePrimary : activePreset.colors.border,
                          }}
                        >
                          {cat}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Recommended for You Horizontal Split Card */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span>Recommended for You</span>
                      <span className="text-[9px] font-semibold" style={{ color: activePreset.colors.muted }}>
                        See all &gt;
                      </span>
                    </div>
                    <div
                      className="p-2 border flex items-stretch gap-2.5 shadow-xs"
                      style={{
                        backgroundColor: activePreset.colors.card,
                        borderColor: activePreset.colors.border,
                        borderRadius: effectiveCardRadius,
                      }}
                    >
                      <div
                        className="w-[42%] min-h-[72px] rounded-xl shrink-0"
                        style={{ backgroundColor: effectiveSurface }}
                      />
                      <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                        <div>
                          <p className="text-[11px] font-bold truncate">Ubud Waterfall &amp; Terraces</p>
                          <p className="text-[9px] flex items-center gap-0.5" style={{ color: activePreset.colors.muted }}>
                            <MapPin className="h-2.5 w-2.5" /> Ubud, Bali
                          </p>
                          <p className="text-[9px] font-semibold mt-0.5 text-amber-500">★ 4.9 (128 reviews)</p>
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-xs font-extrabold">
                            $65 <span className="text-[9px] font-normal" style={{ color: activePreset.colors.muted }}>/ person</span>
                          </span>
                          <span
                            className="h-6 w-6 rounded-full text-white flex items-center justify-center shrink-0"
                            style={{ backgroundColor: effectivePrimary }}
                          >
                            <ArrowRight className="h-3 w-3" />
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Popular Destinations 3-Up */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span>Popular Destinations</span>
                      <span className="text-[9px] font-semibold" style={{ color: activePreset.colors.muted }}>
                        See all &gt;
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { name: 'Ubud', count: '12 tours' },
                        { name: 'Nusa Penida', count: '8 tours' },
                        { name: 'Uluwatu', count: '6 tours' },
                      ].map((d) => (
                        <div
                          key={d.name}
                          className="aspect-[4/4.2] rounded-xl p-2 flex flex-col justify-end text-white"
                          style={{
                            background: `linear-gradient(180deg, ${effectiveSecondary}88 0%, ${effectivePrimary}EE 100%)`,
                          }}
                        >
                          <p className="text-[10px] font-bold truncate">{d.name}</p>
                          <p className="text-[8px] text-white/80">{d.count}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* ORIGINAL BALITRAVA PREVIEW */
                <div className={cn('p-4 space-y-4', previewDevice === 'desktop' && 'p-6')}>
                  <div className="space-y-1">
                    <h4
                      className={cn('font-bold leading-tight', previewDevice === 'mobile' ? 'text-lg' : 'text-2xl')}
                      style={{
                        color: effectiveInk,
                        fontFamily: resolveFontStack(effectiveHeadingFont, 'serif'),
                      }}
                    >
                      Ubud Waterfall &amp; Rice Terrace Private Tour
                    </h4>
                    <p className="text-xs" style={{ color: activePreset.colors.muted }}>
                      4.9 (128 reviews) · Ubud, Bali · 9 hours
                    </p>
                  </div>
                  <div
                    className="p-3.5 border space-y-1.5"
                    style={{
                      backgroundColor: effectiveSurface,
                      borderColor: activePreset.colors.border,
                      borderRadius: effectiveCardRadius,
                    }}
                  >
                    <p className="text-xs font-bold" style={{ color: effectiveInk }}>Highlights</p>
                    <p className="text-xs leading-relaxed" style={{ color: activePreset.colors.muted }}>
                      Private air-conditioned transport with local Balinese host, hidden waterfalls, and Tegallalang terraces.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Simulated Mobile Bottom Navigation Bar */}
            {previewDevice === 'mobile' && (
              <div className={cn(activePreset.layoutTemplate === 'apple' ? 'p-3 pt-1' : 'pt-1')}>
                <div
                  className={cn(
                    'flex items-center justify-around px-2 py-2 text-[9px] font-semibold border-t',
                    activePreset.layoutTemplate === 'apple' && 'rounded-full border shadow-md'
                  )}
                  style={{
                    backgroundColor: activePreset.isDark ? '#181A20' : activePreset.colors.card,
                    borderColor: activePreset.colors.border,
                  }}
                >
                  {(activePreset.layoutTemplate === 'voyager'
                    ? ['Home', 'Tours', 'My Trips', 'Profile']
                    : ['Explore', 'Inspire', 'Plan', 'Account']
                  ).map((tab, idx) => (
                    <span
                      key={tab}
                      className={cn(
                        'px-2.5 py-1 transition-colors flex flex-col items-center gap-0.5',
                        activePreset.layoutTemplate === 'apple' && idx === 0 && 'rounded-full text-white'
                      )}
                      style={
                        idx === 0
                          ? activePreset.layoutTemplate === 'apple'
                            ? { backgroundColor: effectivePrimary }
                            : { color: effectivePrimary }
                          : { color: activePreset.colors.muted }
                      }
                    >
                      <span>{tab}</span>
                      {activePreset.layoutTemplate === 'voyager' && idx === 0 && (
                        <span
                          className="h-[2px] w-7 rounded-full"
                          style={{ backgroundColor: effectivePrimary }}
                        />
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Custom Colors & Typography Controls (Targets Selected Device: Desktop or Mobile) */}
      <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#E6DDD0] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8DC] pb-3">
          <div>
            <h3 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#B86B1E]" /> Customize{' '}
              {editingDevice === 'desktop' ? 'Desktop' : 'Mobile'} Colors, Fonts &amp; Corners
            </h3>
            <p className="text-xs text-[#5A6760] mt-0.5">
              Fine-tuning{' '}
              <strong>
                {editingDevice === 'desktop' ? desktopPreset.name : effectiveMobilePreset.name}
              </strong>{' '}
              for <strong>{editingDevice === 'desktop' ? 'Desktop (>=768px)' : 'Mobile (<768px)'}</strong>.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[#FAF7F2] border border-[#E6DDD0]">
            <button
              type="button"
              onClick={() => handleSwitchEditingDevice('desktop')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors',
                editingDevice === 'desktop'
                  ? 'bg-[#163326] text-white'
                  : 'text-[#5A6760] hover:text-[#163326]'
              )}
            >
              <Monitor className="h-3.5 w-3.5" /> Desktop
            </button>
            <button
              type="button"
              onClick={() => handleSwitchEditingDevice('mobile')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors',
                editingDevice === 'mobile'
                  ? 'bg-[#B86B1E] text-white'
                  : 'text-[#5A6760] hover:text-[#163326]'
              )}
            >
              <Smartphone className="h-3.5 w-3.5" /> Mobile
            </button>
          </div>
        </div>

        {/* Quick Color Palette Swatches */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-[#5A6760]">Quick Color Palettes</label>
          <div className="flex flex-wrap gap-2">
            {CURATED_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch.name}
                type="button"
                onClick={() =>
                  updateDeviceCustomization({
                    primaryColor: swatch.primary,
                    secondaryColor: swatch.secondary,
                    backgroundColor: swatch.background,
                    surfaceColor: swatch.surface,
                  })
                }
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:border-[#163326] text-xs font-medium text-[#15231C] transition-colors"
              >
                <span className="flex items-center -space-x-1">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white"
                    style={{ backgroundColor: swatch.primary }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white"
                    style={{ backgroundColor: swatch.secondary }}
                  />
                </span>
                <span>{swatch.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Color Pickers Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#5A6760]">Primary Accent</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={editingTheme.primaryColor}
                onChange={(e) => updateDeviceCustomization({ primaryColor: e.target.value })}
                className="h-10 w-10 rounded-[8px] border border-[#E6DDD0] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={editingTheme.primaryColor}
                onChange={(e) => updateDeviceCustomization({ primaryColor: e.target.value })}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-mono uppercase"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#5A6760]">Secondary Brand</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={editingTheme.secondaryColor}
                onChange={(e) => updateDeviceCustomization({ secondaryColor: e.target.value })}
                className="h-10 w-10 rounded-[8px] border border-[#E6DDD0] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={editingTheme.secondaryColor}
                onChange={(e) => updateDeviceCustomization({ secondaryColor: e.target.value })}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-mono uppercase"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#5A6760]">Page Background</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={editingTheme.backgroundColor}
                onChange={(e) => updateDeviceCustomization({ backgroundColor: e.target.value })}
                className="h-10 w-10 rounded-[8px] border border-[#E6DDD0] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={editingTheme.backgroundColor}
                onChange={(e) => updateDeviceCustomization({ backgroundColor: e.target.value })}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-mono uppercase"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#5A6760]">Surface / Highlight</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={editingTheme.surfaceColor}
                onChange={(e) => updateDeviceCustomization({ surfaceColor: e.target.value })}
                className="h-10 w-10 rounded-[8px] border border-[#E6DDD0] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={editingTheme.surfaceColor}
                onChange={(e) => updateDeviceCustomization({ surfaceColor: e.target.value })}
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-mono uppercase"
              />
            </div>
          </div>
        </div>

        {/* Navigation Bar Color Controls */}
        <div className="pt-4 border-t border-[#EFE8DC] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="text-xs font-bold text-[#163326]">Navigation Bar Color</label>
              <p className="text-[11px] text-[#5A6760]">
                Customize the storefront top navigation bar background and link text color (text auto-contrasts if left blank).
              </p>
            </div>
            {editingTheme.hasCustomNavColor && (
              <button
                type="button"
                onClick={() => updateDeviceCustomization({ navBgColor: '', navTextColor: '' })}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B86B1E] hover:underline"
              >
                <RotateCcw className="h-3 w-3" /> Reset Nav Color
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { label: 'Ivory Default', bg: '#FAF7F2', text: '#15231C' },
              { label: 'Pure White', bg: '#FFFFFF', text: '#15231C' },
              { label: 'Deep Jungle', bg: '#163326', text: '#FAF7F2' },
              { label: 'Warm Sand', bg: '#F3EDE2', text: '#15231C' },
              { label: 'Charcoal Obsidian', bg: '#181A1F', text: '#FAF7F2' },
              { label: 'Terracotta Accent', bg: '#B86B1E', text: '#FFFFFF' },
            ].map((presetNav) => (
              <button
                key={presetNav.label}
                type="button"
                onClick={() =>
                  updateDeviceCustomization({
                    navBgColor: presetNav.bg,
                    navTextColor: presetNav.text,
                  })
                }
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:border-[#163326] text-xs font-medium text-[#15231C] transition-colors"
              >
                <span
                  className="h-3.5 w-3.5 rounded-full border border-black/15"
                  style={{ backgroundColor: presetNav.bg }}
                />
                <span>{presetNav.label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Nav Bar Background</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={editingTheme.navBgColor}
                  onChange={(e) => updateDeviceCustomization({ navBgColor: e.target.value })}
                  className="h-10 w-10 rounded-[8px] border border-[#E6DDD0] cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  value={editingTheme.navBgColor}
                  onChange={(e) => updateDeviceCustomization({ navBgColor: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-mono uppercase"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">Nav Bar Text &amp; Links</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={editingTheme.navTextColor}
                  onChange={(e) => updateDeviceCustomization({ navTextColor: e.target.value })}
                  className="h-10 w-10 rounded-[8px] border border-[#E6DDD0] cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  value={editingTheme.navTextColor}
                  onChange={(e) => updateDeviceCustomization({ navTextColor: e.target.value })}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-mono uppercase"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Font Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#EFE8DC]">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#5A6760] flex items-center gap-1.5">
              <Type className="h-3.5 w-3.5 text-[#B86B1E]" /> Display Heading Font
            </label>
            <select
              value={headingFontIsCustom ? '__custom__' : editingTheme.headingFont}
              onChange={(e) => {
                if (e.target.value !== '__custom__') {
                  updateDeviceCustomization({ headingFont: e.target.value });
                }
              }}
              className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm font-semibold text-[#15231C]"
            >
              {HEADING_FONT_OPTIONS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
              {headingFontIsCustom && (
                <option value="__custom__">Custom: {editingTheme.headingFont}</option>
              )}
            </select>
            <input
              type="text"
              placeholder="Or type any Google Font name (e.g. Syne)"
              value={editingTheme.headingFont}
              onChange={(e) => updateDeviceCustomization({ headingFont: e.target.value })}
              className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-xs text-[#15231C]"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#5A6760] flex items-center gap-1.5">
              <Type className="h-3.5 w-3.5 text-[#B86B1E]" /> Body Text Font
            </label>
            <select
              value={bodyFontIsCustom ? '__custom__' : editingTheme.bodyFont}
              onChange={(e) => {
                if (e.target.value !== '__custom__') {
                  updateDeviceCustomization({ bodyFont: e.target.value });
                }
              }}
              className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm font-semibold text-[#15231C]"
            >
              {BODY_FONT_OPTIONS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
              {bodyFontIsCustom && <option value="__custom__">Custom: {editingTheme.bodyFont}</option>}
            </select>
            <input
              type="text"
              placeholder="Or type any Google Font name (e.g. Inter)"
              value={editingTheme.bodyFont}
              onChange={(e) => updateDeviceCustomization({ bodyFont: e.target.value })}
              className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3.5 py-2 text-xs text-[#15231C]"
            />
          </div>
        </div>

        {/* Button & Card Radius Overrides */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#EFE8DC]">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#5A6760]">Button Corner Style</label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'default', label: 'Preset' },
                  { id: 'pill', label: 'Pill' },
                  { id: 'rounded', label: 'Rounded' },
                  { id: 'sharp', label: 'Sharp' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateDeviceCustomization({ buttonRadius: opt.id })}
                  className={cn(
                    'py-2 rounded-[8px] text-xs font-semibold border transition-colors',
                    activeEditingBtnRadius === opt.id
                      ? 'bg-[#163326] text-white border-[#163326]'
                      : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0] hover:border-[#163326]'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#5A6760]">Card Corner Style</label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'default', label: 'Preset' },
                  { id: 'soft', label: 'Soft' },
                  { id: 'modern', label: 'Modern' },
                  { id: 'crisp', label: 'Crisp' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateDeviceCustomization({ cardRadius: opt.id })}
                  className={cn(
                    'py-2 rounded-[8px] text-xs font-semibold border transition-colors',
                    activeEditingCardRadius === opt.id
                      ? 'bg-[#163326] text-white border-[#163326]'
                      : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0] hover:border-[#163326]'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
