import React, { useMemo, useState } from 'react';
import {
  AlignLeft,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  LayoutList,
  Loader2,
  Mail,
  Minus,
  Monitor,
  MousePointerClick,
  Plus,
  QrCode,
  Receipt,
  RotateCcw,
  Save,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { auth, db, doc, setDoc } from '../../lib/convexDb';
import { ensureEmailSafeLogoPng, isEmailUnsafeLogoUrl } from '../../lib/r2Media';
import type {
  CommunicationSettings,
  EmailBlockType,
  EmailBookingDetailFields,
  EmailTemplate,
  EmailTemplateBlock,
  EmailTemplateVisualConfig,
} from '../../types';
import {
  DEFAULT_BOOKING_DETAIL_FIELDS,
  EDITABLE_EMAIL_TEMPLATE_CATALOG,
  EMAIL_MERGE_TAGS,
  createNewVisualBlock,
  getDefaultVisualTemplate,
  renderVisualEmailHtml,
  resolveVisualTemplateForType,
} from '../../services/email/visualTemplateEngine';

interface EmailTemplateEditorProps {
  settings: CommunicationSettings;
  onChange: (nextTemplates: Record<string, EmailTemplate>) => void;
  onSaveToDatabase: (nextTemplates: Record<string, EmailTemplate>) => Promise<void>;
  siteSettings?: {
    siteName?: string;
    logo?: string;
    logoURL?: string;
    emailLogoURL?: string;
    primaryColor?: string;
    supportEmail?: string;
    supportPhone?: string;
    bankName?: string;
    accountNumber?: string;
    accountHolder?: string;
    swiftCode?: string;
    bankInstructions?: string;
  } | null;
  saving?: boolean;
}

const ACCENT_PRESETS = [
  { label: 'Forest', value: '#163326' },
  { label: 'Terracotta', value: '#E85D1A' },
  { label: 'Slate', value: '#0F172A' },
  { label: 'Ocean', value: '#1D4ED8' },
  { label: 'Emerald', value: '#047857' },
  { label: 'Amber', value: '#9A3412' },
];

const BLOCK_META: Record<
  EmailBlockType,
  { label: string; description: string; icon: React.ComponentType<{ className?: string }> }
> = {
  greeting: { label: 'Greeting Line', description: 'Opening salutation', icon: Mail },
  intro_text: { label: 'Intro Message', description: 'Main email paragraph', icon: AlignLeft },
  booking_details: { label: 'Booking Details', description: 'Key-value reservation summary', icon: LayoutList },
  price_breakdown: { label: 'Price Breakdown', description: 'Line items, total & payment status', icon: Receipt },
  cta_button: { label: 'Primary Button', description: 'Main call-to-action button', icon: MousePointerClick },
  payment_instructions: { label: 'Payment Instructions', description: 'Pay on Arrival / Bank Transfer details', icon: CreditCard },
  voucher_card: { label: 'Digital Ticket Voucher', description: 'Booking card with scannable QR code', icon: QrCode },
  important_note: { label: 'Important Note', description: 'Highlighted arrival or policy box', icon: AlertTriangle },
  custom_text: { label: 'Custom Text Block', description: 'Heading + custom paragraph', icon: FileText },
  custom_callout: { label: 'Highlight Callout', description: 'Styled info or promo box', icon: Sparkles },
  custom_button: { label: 'Secondary Button', description: 'Additional outline action link', icon: MousePointerClick },
  divider: { label: 'Horizontal Divider', description: 'Clean separator rule', icon: Minus },
};

const BOOKING_FIELD_OPTIONS: Array<{ key: keyof EmailBookingDetailFields; label: string }> = [
  { key: 'tour', label: 'Tour Title' },
  { key: 'package', label: 'Package' },
  { key: 'bookingId', label: 'Booking Reference' },
  { key: 'date', label: 'Tour Date' },
  { key: 'time', label: 'Start Time' },
  { key: 'guests', label: 'Travelers' },
  { key: 'customerName', label: 'Lead Guest' },
  { key: 'email', label: 'Guest Email' },
  { key: 'phone', label: 'Phone / WhatsApp' },
  { key: 'transport', label: 'Transportation' },
  { key: 'pickupAddress', label: 'Pickup / Meeting Point' },
  { key: 'guide', label: 'Assigned Guide' },
  { key: 'supplier', label: 'Supplier / Operator' },
];

const ADDABLE_BLOCKS: EmailBlockType[] = [
  'custom_text',
  'custom_callout',
  'custom_button',
  'divider',
  'booking_details',
  'price_breakdown',
  'payment_instructions',
  'voucher_card',
  'important_note',
  'cta_button',
  'greeting',
  'intro_text',
];

export const EmailTemplateEditor: React.FC<EmailTemplateEditorProps> = ({
  settings,
  onChange,
  onSaveToDatabase,
  siteSettings,
  saving = false,
}) => {
  const [audienceFilter, setAudienceFilter] = useState<'guest' | 'admin' | 'supplier'>('guest');
  const [selectedKey, setSelectedKey] = useState<string>('booking_pending');
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
  const [showAddBlockMenu, setShowAddBlockMenu] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [samplePaymentMode, setSamplePaymentMode] = useState<'pay_on_arrival' | 'bank_transfer' | 'paid'>('pay_on_arrival');
  const [headerPanelOpen, setHeaderPanelOpen] = useState(true);

  const [dbSaveState, setDbSaveState] = useState<{ status: 'idle' | 'saving' | 'saved' | 'error'; message?: string }>({
    status: 'idle',
  });
  const [sampleSendState, setSampleSendState] = useState<{ status: 'idle' | 'sending' | 'sent' | 'error'; message?: string }>({
    status: 'idle',
  });

  const brandAccent = siteSettings?.primaryColor || '#163326';
  const filteredCatalog = useMemo(
    () => EDITABLE_EMAIL_TEMPLATE_CATALOG.filter((item) => item.audience === audienceFilter),
    [audienceFilter]
  );

  const activeMeta = useMemo(
    () =>
      EDITABLE_EMAIL_TEMPLATE_CATALOG.find((item) => item.key === selectedKey) ||
      EDITABLE_EMAIL_TEMPLATE_CATALOG[0],
    [selectedKey]
  );

  const currentTemplate: EmailTemplate = useMemo(
    () => resolveVisualTemplateForType(selectedKey, settings.templates, brandAccent),
    [selectedKey, settings.templates, brandAccent]
  );

  const currentVisual: EmailTemplateVisualConfig = useMemo(() => {
    if (currentTemplate.visual && Array.isArray(currentTemplate.visual.blocks)) {
      return currentTemplate.visual;
    }
    return getDefaultVisualTemplate(selectedKey, brandAccent).visual!;
  }, [currentTemplate, selectedKey, brandAccent]);

  const isCustomized = Boolean(settings.templates?.[selectedKey]?.visual);

  const commitTemplateUpdate = (updater: (prev: EmailTemplate) => EmailTemplate) => {
    const nextTpl = updater(currentTemplate);
    const nextMap: Record<string, EmailTemplate> = {
      ...(settings.templates || {}),
      [selectedKey]: nextTpl,
    };
    onChange(nextMap);
    if (dbSaveState.status === 'saved' || dbSaveState.status === 'error') {
      setDbSaveState({ status: 'idle' });
    }
  };

  const updateVisual = (patch: Partial<EmailTemplateVisualConfig>) => {
    commitTemplateUpdate((prev) => ({
      ...prev,
      visual: {
        ...currentVisual,
        ...patch,
      },
    }));
  };

  const updateBlocks = (nextBlocks: EmailTemplateBlock[]) => {
    updateVisual({ blocks: nextBlocks });
  };

  const updateSingleBlock = (blockId: string, patch: Partial<EmailTemplateBlock>) => {
    updateBlocks(
      currentVisual.blocks.map((blk) => (blk.id === blockId ? { ...blk, ...patch } : blk))
    );
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= currentVisual.blocks.length) return;
    const copy = [...currentVisual.blocks];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    updateBlocks(copy);
  };

  const removeBlock = (blockId: string) => {
    updateBlocks(currentVisual.blocks.filter((blk) => blk.id !== blockId));
    if (expandedBlockId === blockId) {
      setExpandedBlockId(null);
    }
  };

  const addBlock = (type: EmailBlockType) => {
    const created = createNewVisualBlock(type);
    updateBlocks([...currentVisual.blocks, created]);
    setExpandedBlockId(created.id);
    setShowAddBlockMenu(false);
  };

  const handleAudienceSwitch = (nextAudience: 'guest' | 'admin' | 'supplier') => {
    setAudienceFilter(nextAudience);
    const first = EDITABLE_EMAIL_TEMPLATE_CATALOG.find((item) => item.audience === nextAudience);
    if (first) {
      setSelectedKey(first.key);
      setExpandedBlockId(null);
    }
  };

  const handleResetToDefault = () => {
    const freshDefault = getDefaultVisualTemplate(selectedKey, brandAccent);
    const nextMap: Record<string, EmailTemplate> = {
      ...(settings.templates || {}),
      [selectedKey]: freshDefault,
    };
    onChange(nextMap);
    setExpandedBlockId(null);
    setDbSaveState({ status: 'idle' });
  };

  const handleSaveTemplates = async () => {
    setDbSaveState({ status: 'saving' });
    try {
      const nextMap: Record<string, EmailTemplate> = {
        ...(settings.templates || {}),
        [selectedKey]: currentTemplate,
      };
      onChange(nextMap);
      await onSaveToDatabase(nextMap);
      setDbSaveState({ status: 'saved', message: 'Saved & synced to database' });
      setTimeout(() => {
        setDbSaveState((prev) => (prev.status === 'saved' ? { status: 'idle' } : prev));
      }, 4500);
    } catch (err: any) {
      setDbSaveState({
        status: 'error',
        message: err?.message || 'Failed to save template to database',
      });
    }
  };

  // Sample booking & live HTML preview using the EXACT same renderer as production
  const livePreview = useMemo(() => {
    const siteName = siteSettings?.siteName || settings.senderName || 'Tour Operator';
    const supportEmail = siteSettings?.supportEmail || settings.senderEmail || 'support@example.com';
    const supportPhone = siteSettings?.supportPhone || '+62 812-0000-0000';
    const appUrl =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://example.com';

    const sampleBooking = {
      id: '335714FA9012',
      tourTitle: 'Discover The Best of Ubud: All-Inclusive and Private Guided Tour',
      packageName: 'English Guide - No Ticket/Lunch',
      date: '2026-12-12',
      time: '07:00',
      status: samplePaymentMode === 'paid' ? 'confirmed' : 'pending',
      paymentStatus: samplePaymentMode === 'paid' ? 'paid' : 'pending',
      paymentMethod: samplePaymentMode === 'paid' ? 'credit_card' : samplePaymentMode,
      participants: { adults: 4, children: 0 },
      pricingBreakdown: { adultRate: 25.96, childRate: 18, packageTotal: 103.84 },
      selectedTransport: { type: 'meet', name: 'Own Transport' },
      transportTotal: 0,
      selectedAddOns: [],
      discountAmount: 0,
      totalAmount: 103.84,
      assignedGuideName: 'I Made Surya',
      assignedGuideWhatsapp: '+62 812-3456-7890',
      customerData: {
        fullName: 'I Kadek Didi',
        email: 'guest@example.com',
        phone: '+62 851-0076-4800',
        pickupAddress: 'Ubud Palace Central Meeting Point',
      },
    };

    const resolvedPreviewLogo =
      siteSettings?.emailLogoURL || siteSettings?.logoURL || siteSettings?.logo || '';

    const previewConfig = {
      siteName,
      senderName: settings.senderName || siteName,
      senderEmail: settings.senderEmail || supportEmail,
      supportEmail,
      supportPhone,
      logo: resolvedPreviewLogo,
      emailLogoURL: siteSettings?.emailLogoURL || undefined,
      primaryColor: brandAccent,
      bankName: siteSettings?.bankName || 'Sample Bank',
      accountNumber: siteSettings?.accountNumber || '0000-0000-00',
      accountHolder: siteSettings?.accountHolder || siteName,
      swiftCode: siteSettings?.swiftCode || 'SAMPLEXX',
      bankInstructions:
        siteSettings?.bankInstructions ||
        'Please share your transfer receipt via WhatsApp so our team can confirm your voucher immediately.',
    };

    const placeholders: Record<string, string> = {
      '{{customerName}}': sampleBooking.customerData.fullName,
      '{{bookingId}}': sampleBooking.id.substring(0, 8).toUpperCase(),
      '{{tourTitle}}': sampleBooking.tourTitle,
      '{{packageName}}': sampleBooking.packageName,
      '{{date}}': 'Saturday, December 12, 2026',
      '{{time}}': sampleBooking.time,
      '{{guests}}': '4 Adults',
      '{{totalAmount}}': '$103.84',
      '{{paymentMethod}}':
        samplePaymentMode === 'pay_on_arrival'
          ? 'Pay on Arrival'
          : samplePaymentMode === 'bank_transfer'
          ? 'Bank Transfer'
          : 'Credit Card',
      '{{pickupAddress}}': sampleBooking.customerData.pickupAddress,
      '{{siteName}}': siteName,
      '{{supportPhone}}': supportPhone,
      '{{guideName}}': sampleBooking.assignedGuideName,
      '{{guideWhatsapp}}': sampleBooking.assignedGuideWhatsapp,
      '{{supplierName}}': 'Ubud Local Experiences',
      '{{supplierCommission}}': '$15.58',
      '{{supplierEarnings}}': '$88.26',
      '{{appUrl}}': appUrl,
      '{{viewBookingUrl}}': `${appUrl}/booking-confirmation/${sampleBooking.id}`,
      '{{whatsappLink}}': `https://wa.me/${supportPhone.replace(/\D/g, '')}`,
    };

    return renderVisualEmailHtml({
      type: selectedKey,
      template: currentTemplate,
      booking: sampleBooking,
      config: previewConfig,
      placeholders,
      appUrl,
      supplierName: 'Ubud Local Experiences',
      supplierPhone: '+62 813-9900-1122',
      supplierEmail: 'partner@ubudlocal.com',
    });
  }, [currentTemplate, selectedKey, samplePaymentMode, settings, siteSettings, brandAccent]);

  const handleSendSampleEmail = async () => {
    const targetEmail = (settings.adminNotificationEmail || siteSettings?.supportEmail || '').trim();
    if (!targetEmail) {
      setSampleSendState({
        status: 'error',
        message: 'Set an Admin Notification Email above before sending a sample.',
      });
      return;
    }
    setSampleSendState({ status: 'sending' });
    try {
      let sampleHtml = livePreview.html;
      const rawBrandLogo = String(siteSettings?.logoURL || siteSettings?.logo || '').trim();
      let safeEmailLogo = String(siteSettings?.emailLogoURL || '').trim();
      if ((!safeEmailLogo || isEmailUnsafeLogoUrl(safeEmailLogo)) && rawBrandLogo && isEmailUnsafeLogoUrl(rawBrandLogo)) {
        const converted = await ensureEmailSafeLogoPng(rawBrandLogo);
        if (converted) {
          safeEmailLogo = converted;
          try {
            await setDoc(doc(db, 'settings', 'general'), { emailLogoURL: converted, emailLogoSourceURL: rawBrandLogo }, { merge: true });
            await setDoc(doc(db, 'settings', 'email_public'), { emailLogoURL: converted, updatedAt: new Date().toISOString() }, { merge: true });
          } catch {
            // Optional persistence
          }
          const origin = typeof window !== 'undefined' ? window.location.origin.replace(/\/$/, '') : '';
          const oldAbs = rawBrandLogo.startsWith('/') && origin ? `${origin}${rawBrandLogo}` : rawBrandLogo;
          const newAbs = converted.startsWith('/') && origin ? `${origin}${converted}` : converted;
          sampleHtml = sampleHtml.split(oldAbs).join(newAbs).split(rawBrandLogo).join(newAbs);
        }
      }

      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
      const res = await fetch('/api/send-email', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          to: targetEmail,
          type: 'test',
          subject: `[Sample] ${livePreview.subject}`,
          html: sampleHtml,
          ...(safeEmailLogo ? { extraInfo: { emailLogoUrl: safeEmailLogo } } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) {
        throw new Error(data?.error || 'Could not send sample email');
      }
      setSampleSendState({ status: 'sent', message: `Sample sent to ${targetEmail}` });
      setTimeout(() => {
        setSampleSendState((prev) => (prev.status === 'sent' ? { status: 'idle' } : prev));
      }, 5000);
    } catch (err: any) {
      setSampleSendState({
        status: 'error',
        message: err?.message || 'Failed to send sample email',
      });
    }
  };

  const appendMergeTag = (
    currentText: string | undefined,
    tag: string,
    setter: (val: string) => void
  ) => {
    const base = currentText || '';
    const spacer = base && !base.endsWith(' ') && !base.endsWith('\n') ? ' ' : '';
    setter(`${base}${spacer}${tag}`);
  };

  return (
    <section className="bg-white rounded-[10px] border border-neutral-200 overflow-hidden">
      {/* Top Editor Header & Actions */}
      <div className="px-6 py-5 border-b border-neutral-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-neutral-900 tracking-tight">
            Visual Email Template Editor
          </h3>
          <p className="text-sm text-neutral-500 mt-0.5">
            Add, remove, reorder, and style email sections. Changes sync directly to your database and live emails.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetToDefault}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-200 bg-white text-xs font-semibold text-neutral-700 hover:bg-neutral-50 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Default
          </button>

          <button
            type="button"
            onClick={handleSendSampleEmail}
            disabled={sampleSendState.status === 'sending'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-200 bg-white text-xs font-semibold text-neutral-800 hover:bg-neutral-50 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {sampleSendState.status === 'sending' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Send Sample
          </button>

          <button
            type="button"
            onClick={handleSaveTemplates}
            disabled={dbSaveState.status === 'saving' || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-neutral-900 text-white text-xs font-semibold hover:bg-neutral-800 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {dbSaveState.status === 'saving' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : dbSaveState.status === 'saved' ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {dbSaveState.status === 'saving'
              ? 'Saving...'
              : dbSaveState.status === 'saved'
              ? 'Synced to DB'
              : 'Save Template'}
          </button>
        </div>
      </div>

      {/* Inline Status Feedback */}
      {(dbSaveState.message || sampleSendState.message) && (
        <div className="px-6 py-2.5 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center gap-4 text-xs">
          {dbSaveState.message && (
            <span
              className={
                dbSaveState.status === 'error'
                  ? 'text-red-600 font-semibold'
                  : 'text-emerald-700 font-semibold'
              }
            >
              {dbSaveState.message}
            </span>
          )}
          {sampleSendState.message && (
            <span
              className={
                sampleSendState.status === 'error'
                  ? 'text-red-600 font-semibold'
                  : 'text-neutral-700 font-semibold'
              }
            >
              {sampleSendState.message}
            </span>
          )}
        </div>
      )}

      {/* Template Selector Bar */}
      <div className="px-6 py-4 bg-neutral-50/70 border-b border-neutral-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          {/* Audience Segmented Control */}
          <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5 self-start shrink-0">
            {(
              [
                { id: 'guest', label: 'Guest' },
                { id: 'admin', label: 'Admin' },
                { id: 'supplier', label: 'Supplier' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleAudienceSwitch(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  audienceFilter === tab.id
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Template Dropdown */}
          <div className="flex-1 min-w-0 max-w-md">
            <select
              value={selectedKey}
              onChange={(e) => {
                setSelectedKey(e.target.value);
                setExpandedBlockId(null);
              }}
              aria-label="Select email template"
              className="w-full h-9 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-900 focus:outline-none focus:border-neutral-900"
            >
              {filteredCatalog.map((tpl) => (
                <option key={tpl.key} value={tpl.key}>
                  {tpl.label}
                </option>
              ))}
            </select>
          </div>

          <span className="text-xs text-neutral-500 hidden xl:inline truncate">
            {activeMeta.description}
          </span>
        </div>

        {/* Template Active Toggle */}
        <div className="flex items-center gap-4 shrink-0">
          {isCustomized && (
            <span className="text-xs font-medium text-neutral-500">Custom layout</span>
          )}
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <span className="text-xs font-semibold text-neutral-700 whitespace-nowrap">
              {currentTemplate.enabled ? 'Email Enabled' : 'Email Disabled'}
            </span>
            <input
              type="checkbox"
              checked={currentTemplate.enabled}
              onChange={(e) =>
                commitTemplateUpdate((prev) => ({
                  ...prev,
                  enabled: e.target.checked,
                }))
              }
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-neutral-200 peer-checked:bg-neutral-900 rounded-full relative transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-4" />
          </label>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12">
        {/* LEFT COLUMN: Controls & Visual Block Stack */}
        <div className="xl:col-span-6 border-b xl:border-b-0 xl:border-r border-neutral-200 p-6 space-y-6 bg-white">
          {/* 1. Header, Subject & Branding */}
          <div className="rounded-lg border border-neutral-200">
            <button
              type="button"
              onClick={() => setHeaderPanelOpen((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-neutral-50 transition-colors"
            >
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-neutral-900">
                  Header, Subject &amp; Style
                </div>
                <div className="text-xs text-neutral-500 mt-0.5 truncate max-w-md">
                  {currentTemplate.subject}
                </div>
              </div>
              {headerPanelOpen ? (
                <ChevronUp className="h-4 w-4 text-neutral-500 shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 text-neutral-500 shrink-0" />
              )}
            </button>

            {headerPanelOpen && (
              <div className="px-4 pb-4 pt-3 border-t border-neutral-200 space-y-4">
                {/* Subject Line */}
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                    Email Subject Line
                  </label>
                  <input
                    type="text"
                    value={currentTemplate.subject}
                    onChange={(e) =>
                      commitTemplateUpdate((prev) => ({ ...prev, subject: e.target.value }))
                    }
                    className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                    placeholder="Booking Confirmed: {{tourTitle}} (#{{bookingId}})"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {EMAIL_MERGE_TAGS.slice(0, 6).map((item) => (
                      <button
                        key={item.tag}
                        type="button"
                        onClick={() =>
                          appendMergeTag(currentTemplate.subject, item.tag, (val) =>
                            commitTemplateUpdate((prev) => ({ ...prev, subject: val }))
                          )
                        }
                        className="px-2 py-0.5 rounded border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-[11px] font-mono text-neutral-700 transition-colors"
                      >
                        + {item.tag}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Header Title & Subtitle */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                      Header Title
                    </label>
                    <input
                      type="text"
                      value={currentVisual.headerTitle}
                      onChange={(e) => updateVisual({ headerTitle: e.target.value })}
                      className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                      Header Subtitle
                    </label>
                    <input
                      type="text"
                      value={currentVisual.headerSubtitle}
                      onChange={(e) => updateVisual({ headerSubtitle: e.target.value })}
                      className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                    />
                  </div>
                </div>

                {/* Accent Color */}
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                    Accent Color
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((preset) => {
                      const active =
                        (currentVisual.accentColor || '').toLowerCase() ===
                        preset.value.toLowerCase();
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => updateVisual({ accentColor: preset.value })}
                          title={preset.label}
                          className={`h-7 w-7 rounded-md border flex items-center justify-center transition-transform ${
                            active
                              ? 'border-neutral-900 ring-2 ring-neutral-900/20 scale-105'
                              : 'border-neutral-200 hover:scale-105'
                          }`}
                          style={{ backgroundColor: preset.value }}
                        >
                          {active && <Check className="h-3.5 w-3.5 text-white" />}
                        </button>
                      );
                    })}
                    <input
                      type="text"
                      value={currentVisual.accentColor || ''}
                      onChange={(e) => updateVisual({ accentColor: e.target.value })}
                      placeholder="#163326"
                      className="w-24 h-7 rounded-md border border-neutral-200 px-2 text-xs font-mono text-neutral-800 focus:outline-none focus:border-neutral-900"
                    />
                  </div>
                </div>

                {/* Display Toggles */}
                <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentVisual.showLogo !== false}
                      onChange={(e) => updateVisual({ showLogo: e.target.checked })}
                      className="rounded border-neutral-300 text-neutral-900 focus:ring-0"
                    />
                    Show Brand Logo
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentVisual.showReferenceBadge !== false}
                      onChange={(e) => updateVisual({ showReferenceBadge: e.target.checked })}
                      className="rounded border-neutral-300 text-neutral-900 focus:ring-0"
                    />
                    Show Reference ID
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentVisual.showFooterSupport !== false}
                      onChange={(e) => updateVisual({ showFooterSupport: e.target.checked })}
                      className="rounded border-neutral-300 text-neutral-900 focus:ring-0"
                    />
                    Show Support Footer
                  </label>
                </div>

                {/* Footer Note */}
                {currentVisual.showFooterSupport !== false && (
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                      Footer Note (Optional)
                    </label>
                    <input
                      type="text"
                      value={currentVisual.footerNote || ''}
                      onChange={(e) => updateVisual({ footerNote: e.target.value })}
                      placeholder="Reply to this email or message us on WhatsApp anytime."
                      className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs text-neutral-800 focus:outline-none focus:border-neutral-900"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Email Sections / Visual Block Stack */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-900">
                  Email Sections ({currentVisual.blocks.length})
                </h4>
                <p className="text-xs text-neutral-500">
                  Click any section to edit copy, fields, or remove it from the email.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddBlockMenu((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-900 bg-neutral-900 text-white text-xs font-semibold hover:bg-neutral-800 transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Section
              </button>
            </div>

            {/* Add Block Tray */}
            {showAddBlockMenu && (
              <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-neutral-700">
                    Choose a section to insert
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddBlockMenu(false)}
                    className="text-xs text-neutral-500 hover:text-neutral-900"
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ADDABLE_BLOCKS.map((blockType) => {
                    const meta = BLOCK_META[blockType];
                    const Icon = meta.icon;
                    return (
                      <button
                        key={blockType}
                        type="button"
                        onClick={() => addBlock(blockType)}
                        className="flex items-start gap-2 p-2.5 rounded-md border border-neutral-200 bg-white hover:border-neutral-900 text-left transition-colors"
                      >
                        <Icon className="h-4 w-4 text-neutral-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-neutral-900 truncate">
                            {meta.label}
                          </div>
                          <div className="text-[11px] text-neutral-500 line-clamp-1">
                            {meta.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Block Stack List */}
            {currentVisual.blocks.length === 0 ? (
              <div className="rounded-lg border border-dashed border-neutral-300 p-8 text-center">
                <p className="text-sm font-medium text-neutral-700">No sections in this email yet</p>
                <p className="text-xs text-neutral-500 mt-1">
                  Click &ldquo;Add Section&rdquo; above or &ldquo;Reset Default&rdquo; to restore the standard layout.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {currentVisual.blocks.map((block, index) => {
                  const meta = BLOCK_META[block.type] || BLOCK_META.custom_text;
                  const Icon = meta.icon;
                  const isExpanded = expandedBlockId === block.id;
                  const isHidden = block.enabled === false;
                  const previewSnippet =
                    block.label || block.buttonText || block.text || meta.description;

                  return (
                    <div
                      key={block.id}
                      className={`rounded-lg border transition-colors ${
                        isExpanded
                          ? 'border-neutral-900 bg-white'
                          : isHidden
                          ? 'border-neutral-200 bg-neutral-50/70 opacity-65'
                          : 'border-neutral-200 bg-white hover:border-neutral-300'
                      }`}
                    >
                      {/* Block Row Header */}
                      <div className="px-3.5 py-2.5 flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setExpandedBlockId(isExpanded ? null : block.id)}
                          className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                        >
                          <div className="h-7 w-7 rounded-md bg-neutral-100 text-neutral-700 flex items-center justify-center shrink-0">
                            <Icon className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-neutral-900 truncate">
                                {meta.label}
                              </span>
                              {isHidden && (
                                <span className="text-[11px] font-medium text-neutral-500">
                                  (Hidden)
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-neutral-500 truncate">
                              {previewSnippet}
                            </div>
                          </div>
                        </button>

                        {/* Block Controls */}
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateSingleBlock(block.id, { enabled: isHidden })}
                            title={isHidden ? 'Show section' : 'Hide section'}
                            className="p-1.5 rounded text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100"
                          >
                            {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => moveBlock(index, -1)}
                            title="Move up"
                            className="p-1.5 rounded text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === currentVisual.blocks.length - 1}
                            onClick={() => moveBlock(index, 1)}
                            title="Move down"
                            className="p-1.5 rounded text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeBlock(block.id)}
                            title="Delete section"
                            className="p-1.5 rounded text-neutral-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedBlockId(isExpanded ? null : block.id)}
                            title={isExpanded ? 'Collapse' : 'Edit section'}
                            className="p-1.5 rounded text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Expanded Inline Block Editor */}
                      {isExpanded && (
                        <div className="px-4 pb-4 pt-3 border-t border-neutral-200 space-y-3 bg-neutral-50/40">
                          {(block.type === 'greeting' || block.type === 'intro_text') && (
                            <div>
                              <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                {block.type === 'greeting' ? 'Greeting Text' : 'Message Copy'}
                              </label>
                              <textarea
                                rows={block.type === 'greeting' ? 2 : 3}
                                value={block.text || ''}
                                onChange={(e) => updateSingleBlock(block.id, { text: e.target.value })}
                                className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                              />
                              <div className="flex flex-wrap gap-1.5 mt-2">
                                {EMAIL_MERGE_TAGS.slice(0, 10).map((item) => (
                                  <button
                                    key={item.tag}
                                    type="button"
                                    onClick={() =>
                                      appendMergeTag(block.text, item.tag, (val) =>
                                        updateSingleBlock(block.id, { text: val })
                                      )
                                    }
                                    className="px-2 py-0.5 rounded border border-neutral-200 bg-white hover:bg-neutral-100 text-[11px] font-mono text-neutral-700"
                                  >
                                    + {item.tag}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {block.type === 'booking_details' && (
                            <div className="space-y-3">
                              <div>
                                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                  Section Heading
                                </label>
                                <input
                                  type="text"
                                  value={block.label || ''}
                                  onChange={(e) => updateSingleBlock(block.id, { label: e.target.value })}
                                  className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                                />
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-neutral-700 mb-2">
                                  Visible Rows
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  {BOOKING_FIELD_OPTIONS.map((opt) => {
                                    const fields = {
                                      ...DEFAULT_BOOKING_DETAIL_FIELDS,
                                      ...(block.fields || {}),
                                    };
                                    return (
                                      <label
                                        key={opt.key}
                                        className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={Boolean(fields[opt.key])}
                                          onChange={(e) =>
                                            updateSingleBlock(block.id, {
                                              fields: {
                                                ...fields,
                                                [opt.key]: e.target.checked,
                                              },
                                            })
                                          }
                                          className="rounded border-neutral-300 text-neutral-900 focus:ring-0"
                                        />
                                        {opt.label}
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}

                          {block.type === 'price_breakdown' && (
                            <div className="space-y-3">
                              <div>
                                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                  Section Heading
                                </label>
                                <input
                                  type="text"
                                  value={block.label || ''}
                                  onChange={(e) => updateSingleBlock(block.id, { label: e.target.value })}
                                  className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                                />
                              </div>
                              <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={block.showPaymentMeta !== false}
                                  onChange={(e) =>
                                    updateSingleBlock(block.id, { showPaymentMeta: e.target.checked })
                                  }
                                  className="rounded border-neutral-300 text-neutral-900 focus:ring-0"
                                />
                                Show Payment Status &amp; Payment Method rows
                              </label>
                            </div>
                          )}

                          {(block.type === 'cta_button' || block.type === 'custom_button') && (
                            <div className="space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                    Button Label
                                  </label>
                                  <input
                                    type="text"
                                    value={block.buttonText || ''}
                                    onChange={(e) =>
                                      updateSingleBlock(block.id, { buttonText: e.target.value })
                                    }
                                    className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                    Destination URL
                                  </label>
                                  <input
                                    type="text"
                                    value={block.buttonUrl || ''}
                                    onChange={(e) =>
                                      updateSingleBlock(block.id, { buttonUrl: e.target.value })
                                    }
                                    placeholder="{{viewBookingUrl}}"
                                    className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm font-mono text-neutral-900 focus:outline-none focus:border-neutral-900"
                                  />
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSingleBlock(block.id, { buttonUrl: '{{viewBookingUrl}}' })
                                  }
                                  className="px-2.5 py-1 rounded border border-neutral-200 bg-white hover:bg-neutral-100 text-[11px] font-medium text-neutral-700"
                                >
                                  Use Booking Link
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSingleBlock(block.id, { buttonUrl: '{{whatsappLink}}' })
                                  }
                                  className="px-2.5 py-1 rounded border border-neutral-200 bg-white hover:bg-neutral-100 text-[11px] font-medium text-neutral-700"
                                >
                                  Use WhatsApp Support
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSingleBlock(block.id, { buttonUrl: '{{appUrl}}/admin' })
                                  }
                                  className="px-2.5 py-1 rounded border border-neutral-200 bg-white hover:bg-neutral-100 text-[11px] font-medium text-neutral-700"
                                >
                                  Use Admin Dashboard
                                </button>
                              </div>
                            </div>
                          )}

                          {block.type === 'payment_instructions' && (
                            <div className="space-y-3">
                              <div>
                                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                  Section Heading
                                </label>
                                <input
                                  type="text"
                                  value={block.label || ''}
                                  onChange={(e) => updateSingleBlock(block.id, { label: e.target.value })}
                                  className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                  Custom Note Override (Optional)
                                </label>
                                <textarea
                                  rows={2}
                                  value={block.text || ''}
                                  onChange={(e) => updateSingleBlock(block.id, { text: e.target.value })}
                                  placeholder="Leave empty to use automatic Pay on Arrival / Bank Transfer instructions."
                                  className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                                />
                              </div>
                            </div>
                          )}

                          {block.type === 'voucher_card' && (
                            <div className="space-y-2">
                              <label className="block text-xs font-semibold text-neutral-700">
                                Voucher Card Label
                              </label>
                              <input
                                type="text"
                                value={block.label || ''}
                                onChange={(e) => updateSingleBlock(block.id, { label: e.target.value })}
                                className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                              />
                              <p className="text-[11px] text-neutral-500">
                                Automatically displays tour title, date, start time, lead guest, and scannable QR code.
                              </p>
                            </div>
                          )}

                          {(block.type === 'important_note' ||
                            block.type === 'custom_callout' ||
                            block.type === 'custom_text') && (
                            <div className="space-y-3">
                              <div>
                                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                  Heading
                                </label>
                                <input
                                  type="text"
                                  value={block.label || ''}
                                  onChange={(e) => updateSingleBlock(block.id, { label: e.target.value })}
                                  className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                  Content
                                </label>
                                <textarea
                                  rows={3}
                                  value={block.text || ''}
                                  onChange={(e) => updateSingleBlock(block.id, { text: e.target.value })}
                                  className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-neutral-900"
                                />
                                <div className="flex flex-wrap gap-1.5 mt-2">
                                  {EMAIL_MERGE_TAGS.slice(0, 8).map((item) => (
                                    <button
                                      key={item.tag}
                                      type="button"
                                      onClick={() =>
                                        appendMergeTag(block.text, item.tag, (val) =>
                                          updateSingleBlock(block.id, { text: val })
                                        )
                                      }
                                      className="px-2 py-0.5 rounded border border-neutral-200 bg-white hover:bg-neutral-100 text-[11px] font-mono text-neutral-700"
                                    >
                                      + {item.tag}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {(block.type === 'important_note' || block.type === 'custom_callout') && (
                                <div>
                                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                                    Box Style
                                  </label>
                                  <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5">
                                    {(
                                      [
                                        { id: 'warm', label: 'Warm' },
                                        { id: 'neutral', label: 'Neutral' },
                                        { id: 'accent', label: 'Accent' },
                                      ] as const
                                    ).map((tone) => (
                                      <button
                                        key={tone.id}
                                        type="button"
                                        onClick={() => updateSingleBlock(block.id, { tone: tone.id })}
                                        className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                                          (block.tone || 'warm') === tone.id
                                            ? 'bg-neutral-900 text-white'
                                            : 'text-neutral-600 hover:text-neutral-900'
                                        }`}
                                      >
                                        {tone.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {block.type === 'divider' && (
                            <p className="text-xs text-neutral-500">
                              Inserts a subtle horizontal hairline divider between sections.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Live Preview Pane */}
        <div className="xl:col-span-6 bg-neutral-100/80 p-5 flex flex-col">
          {/* Preview Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setPreviewViewport('desktop')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  previewViewport === 'desktop'
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewViewport('mobile')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  previewViewport === 'mobile'
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Mobile
              </button>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-neutral-500 font-medium hidden sm:inline">Sample:</span>
              <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5">
                {(
                  [
                    { id: 'pay_on_arrival', label: 'Cash' },
                    { id: 'bank_transfer', label: 'Bank' },
                    { id: 'paid', label: 'Paid' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setSamplePaymentMode(mode.id)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                      samplePaymentMode === mode.id
                        ? 'bg-neutral-900 text-white'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Envelope Meta Preview */}
          <div className="rounded-t-lg border border-b-0 border-neutral-200 bg-white px-4 py-3 space-y-1">
            <div className="flex items-center gap-2 text-xs text-neutral-500">
              <span className="font-semibold text-neutral-700 w-14 shrink-0">From:</span>
              <span className="truncate">
                {settings.senderName || siteSettings?.siteName || 'Tour Operator'} &lt;
                {settings.senderEmail || siteSettings?.supportEmail || 'support@example.com'}&gt;
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-neutral-500">
              <span className="font-semibold text-neutral-700 w-14 shrink-0">Subject:</span>
              <span className="font-semibold text-neutral-900 truncate">{livePreview.subject}</span>
            </div>
          </div>

          {/* Sandboxed Email Render Iframe */}
          <div className="rounded-b-lg border border-neutral-200 bg-[#f4f5f7] flex justify-center overflow-hidden">
            <iframe
              title="Email template live preview"
              sandbox=""
              srcDoc={livePreview.html}
              className="bg-[#f4f5f7] transition-all duration-200 border-0"
              style={{
                width: previewViewport === 'mobile' ? '375px' : '100%',
                height: '820px',
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
