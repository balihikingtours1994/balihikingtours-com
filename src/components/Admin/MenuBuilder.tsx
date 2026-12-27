import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Columns,
  ExternalLink,
  Layout,
  Link2,
  Loader2,
  Menu,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { doc, getDoc, setDoc, db } from '../../lib/convexDb';
import { FooterMenuColumn, MenuLinkItem, SiteMenuConfig, SiteSettings } from '../../types';
import {
  BUILTIN_ROUTE_PRESETS,
  DEFAULT_FOOTER_COLUMNS,
  DEFAULT_HEADER_LINKS,
  defaultMenuConfig,
  normalizeMenuConfig,
  sanitizeMenuUrl,
} from '../../lib/menuDefaults';
import { cn } from '../../lib/utils';

export default function MenuBuilder() {
  const [activeTab, setActiveTab] = useState<'header' | 'footer'>('header');
  const [config, setConfig] = useState<SiteMenuConfig>(defaultMenuConfig);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'settings', 'general'));
        if (active && snap.exists()) {
          const data = snap.data() as Partial<SiteSettings>;
          setConfig(normalizeMenuConfig(data.menuConfig));
        }
      } catch (err) {
        console.error('[MenuBuilder] Failed to load menu config:', err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const persistConfig = async (nextConfig: SiteMenuConfig, successMessage: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const sanitized = normalizeMenuConfig(nextConfig);
      await setDoc(doc(db, 'settings', 'general'), { menuConfig: sanitized }, { merge: true });
      setConfig(sanitized);
      setFeedback({ type: 'success', text: successMessage });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to save menu configuration.' });
    } finally {
      setSaving(false);
    }
  };

  // --- Header Menu Handlers ---
  const updateHeaderLinks = (links: MenuLinkItem[]) => {
    setConfig((prev) => ({ ...prev, useCustomHeader: true, headerLinks: links }));
  };

  const addHeaderLink = (preset?: { label: string; url: string }) => {
    const newItem: MenuLinkItem = {
      id: `hdr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: preset?.label || 'New Link',
      url: preset?.url || '/tours',
      openInNewTab: false,
      highlight: false,
    };
    updateHeaderLinks([...config.headerLinks, newItem]);
  };

  const updateHeaderLinkField = (id: string, patch: Partial<MenuLinkItem>) => {
    updateHeaderLinks(
      config.headerLinks.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const moveHeaderLink = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= config.headerLinks.length) return;
    const copy = [...config.headerLinks];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    updateHeaderLinks(copy);
  };

  const removeHeaderLink = (id: string) => {
    updateHeaderLinks(config.headerLinks.filter((item) => item.id !== id));
  };

  const resetHeaderToDefault = async () => {
    const next: SiteMenuConfig = {
      ...config,
      useCustomHeader: false,
      headerLinks: DEFAULT_HEADER_LINKS.map((l) => ({ ...l })),
    };
    await persistConfig(next, 'Header menu reset to default.');
  };

  // --- Footer Menu Handlers ---
  const updateFooterColumns = (columns: FooterMenuColumn[]) => {
    setConfig((prev) => ({ ...prev, useCustomFooter: true, footerColumns: columns }));
  };

  const addFooterColumn = () => {
    if (config.footerColumns.length >= 4) return;
    const newCol: FooterMenuColumn = {
      id: `ftr-col-${Date.now()}`,
      title: 'Quick Links',
      links: [{ id: `ftr-lnk-${Date.now()}`, label: 'All Tours', url: '/tours' }],
    };
    updateFooterColumns([...config.footerColumns, newCol]);
  };

  const updateFooterColumnTitle = (colId: string, title: string) => {
    updateFooterColumns(
      config.footerColumns.map((col) => (col.id === colId ? { ...col, title } : col))
    );
  };

  const removeFooterColumn = (colId: string) => {
    if (config.footerColumns.length <= 1) return;
    updateFooterColumns(config.footerColumns.filter((col) => col.id !== colId));
  };

  const moveFooterColumn = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= config.footerColumns.length) return;
    const copy = [...config.footerColumns];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    updateFooterColumns(copy);
  };

  const addFooterLink = (colId: string, preset?: { label: string; url: string }) => {
    const newLink: MenuLinkItem = {
      id: `ftr-lnk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: preset?.label || 'New Link',
      url: preset?.url || '/about',
      openInNewTab: false,
    };
    updateFooterColumns(
      config.footerColumns.map((col) =>
        col.id === colId ? { ...col, links: [...col.links, newLink] } : col
      )
    );
  };

  const updateFooterLinkField = (colId: string, linkId: string, patch: Partial<MenuLinkItem>) => {
    updateFooterColumns(
      config.footerColumns.map((col) =>
        col.id === colId
          ? {
              ...col,
              links: col.links.map((l) => (l.id === linkId ? { ...l, ...patch } : l)),
            }
          : col
      )
    );
  };

  const moveFooterLink = (colId: string, index: number, direction: -1 | 1) => {
    updateFooterColumns(
      config.footerColumns.map((col) => {
        if (col.id !== colId) return col;
        const target = index + direction;
        if (target < 0 || target >= col.links.length) return col;
        const copy = [...col.links];
        const [removed] = copy.splice(index, 1);
        copy.splice(target, 0, removed);
        return { ...col, links: copy };
      })
    );
  };

  const removeFooterLink = (colId: string, linkId: string) => {
    updateFooterColumns(
      config.footerColumns.map((col) =>
        col.id === colId ? { ...col, links: col.links.filter((l) => l.id !== linkId) } : col
      )
    );
  };

  const resetFooterToDefault = async () => {
    const next: SiteMenuConfig = {
      ...config,
      useCustomFooter: false,
      footerColumns: DEFAULT_FOOTER_COLUMNS.map((c) => ({
        ...c,
        links: c.links.map((l) => ({ ...l })),
      })),
    };
    await persistConfig(next, 'Footer menu reset to default.');
  };

  const resetAllMenusToDefault = async () => {
    const next: SiteMenuConfig = {
      useCustomHeader: false,
      headerLinks: DEFAULT_HEADER_LINKS.map((l) => ({ ...l })),
      useCustomFooter: false,
      footerColumns: DEFAULT_FOOTER_COLUMNS.map((c) => ({
        ...c,
        links: c.links.map((l) => ({ ...l })),
      })),
    };
    await persistConfig(next, 'Both header and footer menus reset to default.');
  };

  if (loading) {
    return (
      <div className="h-64 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#163326]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Unified Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#15231C] tracking-tight">Menu Builder</h1>
          <p className="text-sm text-[#5A6760] mt-1">
            Customize your storefront header navigation and footer link columns, or reset to the default structure at any time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={resetAllMenusToDefault}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] text-xs font-semibold text-[#15231C] hover:border-[#163326] transition-colors disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset All to Default
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => persistConfig(config, 'Menu configuration saved and live on storefront.')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] bg-[#163326] text-white text-xs font-semibold hover:bg-[#1E4433] transition-colors disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Menus
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={cn(
            'rounded-[10px] border px-4 py-3 text-sm font-medium flex items-center gap-2.5',
            feedback.type === 'success'
              ? 'bg-[#163326]/[0.06] border-[#163326]/20 text-[#163326]'
              : 'bg-red-50 border-red-200 text-red-700'
          )}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-white border border-[#E6DDD0]">
        <button
          type="button"
          onClick={() => setActiveTab('header')}
          className={cn(
            'inline-flex items-center gap-2 px-4 py-2 rounded-[8px] text-sm font-semibold transition-colors',
            activeTab === 'header'
              ? 'bg-[#163326] text-white'
              : 'text-[#5A6760] hover:text-[#163326]'
          )}
        >
          <Menu className="h-4 w-4" /> Header Menu
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('footer')}
          className={cn(
            'inline-flex items-center gap-2 px-4 py-2 rounded-[8px] text-sm font-semibold transition-colors',
            activeTab === 'footer'
              ? 'bg-[#163326] text-white'
              : 'text-[#5A6760] hover:text-[#163326]'
          )}
        >
          <Columns className="h-4 w-4" /> Footer Menu
        </button>
      </div>

      {/* HEADER MENU EDITOR */}
      {activeTab === 'header' && (
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#EFE8DC] pb-4">
            <div>
              <h3 className="text-base font-semibold text-[#15231C]">
                Header Navigation Mode
              </h3>
              <p className="text-xs text-[#5A6760] mt-0.5">
                {config.useCustomHeader
                  ? 'Using your custom header menu links below.'
                  : 'Currently using the default storefront navigation.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0]">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, useCustomHeader: false }))}
                  className={cn(
                    'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors',
                    !config.useCustomHeader
                      ? 'bg-[#163326] text-white'
                      : 'text-[#5A6760] hover:text-[#163326]'
                  )}
                >
                  Default Menu
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, useCustomHeader: true }))}
                  className={cn(
                    'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors',
                    config.useCustomHeader
                      ? 'bg-[#B86B1E] text-white'
                      : 'text-[#5A6760] hover:text-[#163326]'
                  )}
                >
                  Custom Menu
                </button>
              </div>
              <button
                type="button"
                onClick={resetHeaderToDefault}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] text-xs font-semibold text-[#15231C] hover:border-[#163326]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Header
              </button>
            </div>
          </div>

          {/* Live Header Preview */}
          <div className="rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] p-4 space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5A6760]">
              Live Header Preview
            </span>
            <div className="bg-white rounded-[8px] border border-[#E6DDD0] px-5 py-3 flex flex-wrap items-center justify-between gap-4">
              <span className="font-semibold text-[#15231C] text-base">Brand Logo</span>
              <div className="flex flex-wrap items-center gap-5">
                {(config.useCustomHeader ? config.headerLinks : DEFAULT_HEADER_LINKS).map((item) => (
                  <span
                    key={item.id}
                    className={cn(
                      'text-xs font-semibold inline-flex items-center gap-1',
                      item.highlight ? 'text-[#B86B1E]' : 'text-[#15231C]'
                    )}
                  >
                    {item.highlight && <Sparkles className="h-3 w-3" />}
                    {item.label}
                    {item.openInNewTab && <ExternalLink className="h-3 w-3 opacity-60" />}
                  </span>
                ))}
              </div>
              <span className="text-xs font-semibold px-3 py-1.5 rounded-[6px] bg-[#163326] text-white">
                Account
              </span>
            </div>
          </div>

          {/* Quick-Add Built-In Pages */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#5A6760] flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5 text-[#B86B1E]" /> Quick-Add Built-In Page
            </label>
            <div className="flex flex-wrap gap-2">
              {BUILTIN_ROUTE_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => addHeaderLink(preset)}
                  className="px-3 py-1.5 rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] hover:border-[#163326] hover:bg-white text-xs font-medium text-[#15231C] transition-colors"
                >
                  + {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => addHeaderLink({ label: 'Custom Link', url: 'https://' })}
                className="px-3 py-1.5 rounded-[6px] border border-[#B86B1E]/40 bg-[#B86B1E]/[0.06] hover:bg-[#B86B1E]/10 text-xs font-semibold text-[#B86B1E] transition-colors"
              >
                + Custom URL
              </button>
            </div>
          </div>

          {/* Header Links List */}
          <div className="space-y-3">
            {config.headerLinks.map((item, idx) => (
              <div
                key={item.id}
                className="rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2]/60 p-3.5 flex flex-col lg:flex-row lg:items-center gap-3"
              >
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveHeaderLink(idx, -1)}
                    className="p-1.5 rounded-[6px] border border-[#E6DDD0] bg-white text-[#5A6760] hover:text-[#163326] disabled:opacity-30"
                    title="Move up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === config.headerLinks.length - 1}
                    onClick={() => moveHeaderLink(idx, 1)}
                    className="p-1.5 rounded-[6px] border border-[#E6DDD0] bg-white text-[#5A6760] hover:text-[#163326] disabled:opacity-30"
                    title="Move down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A6760] mb-1">
                      Menu Label
                    </label>
                    <input
                      type="text"
                      value={item.label}
                      onChange={(e) => updateHeaderLinkField(item.id, { label: e.target.value })}
                      placeholder="e.g. Private Tours"
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A6760] mb-1">
                      Destination URL
                    </label>
                    <input
                      type="text"
                      value={item.url}
                      onChange={(e) => updateHeaderLinkField(item.id, { url: e.target.value })}
                      onBlur={(e) =>
                        updateHeaderLinkField(item.id, { url: sanitizeMenuUrl(e.target.value) })
                      }
                      placeholder="/tours or https://..."
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-white px-3 py-2 text-sm font-mono text-[#15231C] focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0 pt-1 lg:pt-4">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A6760] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(item.highlight)}
                      onChange={(e) => updateHeaderLinkField(item.id, { highlight: e.target.checked })}
                      className="rounded border-[#E6DDD0] accent-[#B86B1E]"
                    />
                    Accent
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A6760] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(item.openInNewTab)}
                      onChange={(e) =>
                        updateHeaderLinkField(item.id, { openInNewTab: e.target.checked })
                      }
                      className="rounded border-[#E6DDD0] accent-[#163326]"
                    />
                    New Tab
                  </label>
                  <button
                    type="button"
                    onClick={() => removeHeaderLink(item.id)}
                    className="p-2 rounded-[8px] border border-red-200 bg-white text-red-600 hover:bg-red-50 transition-colors"
                    title="Delete link"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}

            {config.headerLinks.length === 0 && (
              <div className="rounded-[10px] border border-dashed border-[#E6DDD0] p-8 text-center text-sm text-[#5A6760]">
                No custom header links yet. Add a built-in page above or click Reset Header.
              </div>
            )}
          </div>
        </div>
      )}

      {/* FOOTER MENU EDITOR */}
      {activeTab === 'footer' && (
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#EFE8DC] pb-4">
            <div>
              <h3 className="text-base font-semibold text-[#15231C]">
                Footer Navigation Columns
              </h3>
              <p className="text-xs text-[#5A6760] mt-0.5">
                {config.useCustomFooter
                  ? 'Using your custom footer columns below (up to 4 columns).'
                  : 'Currently using the default storefront footer columns.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0]">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, useCustomFooter: false }))}
                  className={cn(
                    'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors',
                    !config.useCustomFooter
                      ? 'bg-[#163326] text-white'
                      : 'text-[#5A6760] hover:text-[#163326]'
                  )}
                >
                  Default Footer
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, useCustomFooter: true }))}
                  className={cn(
                    'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors',
                    config.useCustomFooter
                      ? 'bg-[#B86B1E] text-white'
                      : 'text-[#5A6760] hover:text-[#163326]'
                  )}
                >
                  Custom Footer
                </button>
              </div>
              <button
                type="button"
                disabled={config.footerColumns.length >= 4}
                onClick={addFooterColumn}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#163326] text-white text-xs font-semibold hover:bg-[#1E4433] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> Add Column
              </button>
              <button
                type="button"
                onClick={resetFooterToDefault}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] text-xs font-semibold text-[#15231C] hover:border-[#163326]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Footer
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {config.footerColumns.map((col, colIdx) => (
              <div
                key={col.id}
                className="rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2]/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#E6DDD0] pb-3">
                  <div className="flex items-center gap-2 flex-1">
                    <Layout className="h-4 w-4 text-[#B86B1E] shrink-0" />
                    <input
                      type="text"
                      value={col.title}
                      onChange={(e) => updateFooterColumnTitle(col.id, e.target.value)}
                      placeholder="Column heading"
                      className="w-full rounded-[6px] border border-[#E6DDD0] bg-white px-3 py-1.5 text-sm font-semibold text-[#163326] focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={colIdx === 0}
                      onClick={() => moveFooterColumn(colIdx, -1)}
                      className="p-1.5 rounded-[6px] border border-[#E6DDD0] bg-white text-[#5A6760] hover:text-[#163326] disabled:opacity-30"
                      title="Move column left/up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={colIdx === config.footerColumns.length - 1}
                      onClick={() => moveFooterColumn(colIdx, 1)}
                      className="p-1.5 rounded-[6px] border border-[#E6DDD0] bg-white text-[#5A6760] hover:text-[#163326] disabled:opacity-30"
                      title="Move column right/down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={config.footerColumns.length <= 1}
                      onClick={() => removeFooterColumn(col.id)}
                      className="p-1.5 rounded-[6px] border border-red-200 bg-white text-red-600 hover:bg-red-50 disabled:opacity-30"
                      title="Remove column"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {col.links.map((link, lIdx) => (
                    <div
                      key={link.id}
                      className="rounded-[8px] border border-[#E6DDD0] bg-white p-2.5 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={link.label}
                          onChange={(e) =>
                            updateFooterLinkField(col.id, link.id, { label: e.target.value })
                          }
                          placeholder="Label"
                          className="rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#15231C] focus:bg-white focus:border-[#163326] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={link.url}
                          onChange={(e) =>
                            updateFooterLinkField(col.id, link.id, { url: e.target.value })
                          }
                          onBlur={(e) =>
                            updateFooterLinkField(col.id, link.id, {
                              url: sanitizeMenuUrl(e.target.value),
                            })
                          }
                          placeholder="/path or https://..."
                          className="rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-mono text-[#15231C] focus:bg-white focus:border-[#163326] focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5A6760] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(link.openInNewTab)}
                            onChange={(e) =>
                              updateFooterLinkField(col.id, link.id, {
                                openInNewTab: e.target.checked,
                              })
                            }
                            className="rounded border-[#E6DDD0] accent-[#163326]"
                          />
                          Open in new tab
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={lIdx === 0}
                            onClick={() => moveFooterLink(col.id, lIdx, -1)}
                            className="p-1 rounded border border-[#E6DDD0] text-[#5A6760] hover:text-[#163326] disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={lIdx === col.links.length - 1}
                            onClick={() => moveFooterLink(col.id, lIdx, 1)}
                            className="p-1 rounded border border-[#E6DDD0] text-[#5A6760] hover:text-[#163326] disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFooterLink(col.id, link.id)}
                            className="p-1 rounded border border-red-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => addFooterLink(col.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#163326] hover:border-[#163326]"
                  >
                    <Link2 className="h-3.5 w-3.5 text-[#B86B1E]" /> Add Link
                  </button>
                  <select
                    value=""
                    onChange={(e) => {
                      const preset = BUILTIN_ROUTE_PRESETS.find((p) => p.url === e.target.value);
                      if (preset) addFooterLink(col.id, preset);
                    }}
                    className="rounded-[6px] border border-[#E6DDD0] bg-white px-2.5 py-1.5 text-xs text-[#5A6760] focus:border-[#163326] focus:outline-none"
                  >
                    <option value="">+ Insert built-in page...</option>
                    {BUILTIN_ROUTE_PRESETS.map((p) => (
                      <option key={p.url} value={p.url}>
                        {p.label} ({p.url})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
