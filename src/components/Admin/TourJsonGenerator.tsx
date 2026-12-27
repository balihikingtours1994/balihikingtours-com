import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  FileUp,
  Globe,
  ImagePlus,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildTourJsonFromApprovedDraft,
  convertTourToDraftJson,
  makeFactoryId,
  parsePackagePriceTiers,
  parseTourDocumentToJson,
  type TourJsonCustomAddOn,
  type TourJsonOutput,
  type TourJsonPackage,
} from '../../lib/tourJsonTemplate';
import type { Tour } from '../../types';
import { auth } from '../../lib/convexAuth';
import { cn } from '../../lib/utils';
import {
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_MAP,
  type AiProviderId,
  type AiProviderPreference,
  type AiProvidersStatusResponse,
} from '../../lib/aiProviders';
import PackageSectionCopyBar from './PackageSectionCopyBar';

type WizardStep = 'source' | 'review' | 'export';

interface UploadedScreenshot {
  id: string;
  name: string;
  mimeType: string;
  data: string; // raw base64
  previewUrl: string;
}

interface TourJsonGeneratorProps {
  defaultSupplierName?: string;
  defaultContactEmail?: string;
  defaultContactPhone?: string;
  existingTours?: Tour[];
  initialSourceTour?: Partial<Tour> | null;
  initialSourceMode?: 'clone' | 'edit-current';
  embedded?: boolean;
  onImportTourJson?: (
    tourJson: TourJsonOutput
  ) => Promise<{ imported: number; id?: string; errors: string[] }>;
  onOpenInEditor?: (tourJson: TourJsonOutput, existingTourId?: string) => void;
  onImportAndOpenInEditor?: (
    tourJson: TourJsonOutput
  ) => Promise<{ imported: number; id?: string; errors: string[] }>;
  onPreviewInEditor?: (
    tourJson: TourJsonOutput,
    meta: { mode: 'clone' | 'edit-current' | 'new'; sourceTitle?: string }
  ) => void;
  onSkipAiOpenClone?: (tour: Partial<Tour>) => void;
}

const SAMPLE_DOCUMENT = `DATA- DATA BALI HIKING TOURS PRODAK

* Judul
Bali: Sunrise Mount Batur Guided Hike with Breakfast & Optional Activities.

* Short description
Hike to the summit of Mount Batur on a guided early-morning trek and watch the sunrise over Bali's volcanic landscape. Enjoy a light breakfast at the top before descending with your guide.

* Full description
Start your day with a guided sunrise hike to the summit of Mount Batur, one of Bali's most iconic volcanoes. This early-morning experience is ideal for travelers looking to enjoy nature, light adventure, and scenic views.

Begin your hike in the early hours, accompanied by a local guide who will lead you along well-known trekking routes to the summit. As the sun rises, take in panoramic views of the surrounding mountains, Lake Batur, and the volcanic landscape.

Once at the top, enjoy a simple breakfast while soaking in the views before starting your descent back down the mountain.

* Highlights
Watch the sunrise from above the clouds at Mount Batur's summit
Get unrivaled panoramic views over Bali, the ocean and volcanic landscapes
Explore the natural landscape on a trek with a local expert guide from the area
Enjoy breakfast and exclusive access to Mt. Batur
Visit a local coffee plantation and try the famed Luwak coffee

* Inclusion
Hotel pickup and drop-off
Driver
Expert trekking guide
Breakfast
Beverage (tea, coffee, mineral water)
Flashlight
Kintamani Ticket
Forestry Ticket
Fuel fee
Toll fee
Parking fee
Insurance

* Exclusion
Personal Expenses
Lunch
Tips

* Itinerary
• Departure
01.00 AM - 02.00 AM Pick up time depending on your hotel location.

• Mount Batur
(Guided tour, Hiking, Sunrise, Breakfast)

• Coffee and Herbal Teas Plantation
(Guided Tour, coffee and herbal teas tasting)

• Return
10.00 AM - 12.00 PM Drop off time depending on your hotel location.

* IMPORTANT INFORMATION

• What to bring
Sunglasses
Camera
Hike or Sport shoes
Sunscreen
Jacket

• Not suitable for
Pregnant women
People with back problem
People with mobility impairments
People with heart problem
Wheelchair user

• Know before you go
Hotel pick up and drop off area Ubud, Sanur, Canggu, Seminyak, Legian, Kuta, Jimbaran, Nusa Dua, Uluwatu and Pecatu.
Moderate fitness levels are recommended.

* Policy & Terms
• Cancellation policy
You'll get a full refund if you cancel at least 24 hours before the activity date.

* Add on:
Batur Natural Hot Spring
Ubud Waterfall
Ubud Water Rafting adventure
Ubud ATV Adventure`;

const MAX_SCREENSHOT_PANELS = 8;

/**
 * Prepares an uploaded or pasted screenshot for Vision AI.
 * Tall full-page screenshots are automatically sliced into crisp, overlapping
 * horizontal panels so body text stays razor-sharp instead of being shrunk to a blur.
 */
async function prepareScreenshotTiles(
  file: File,
  maxPanelsAllowed: number
): Promise<UploadedScreenshot[]> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    el.src = dataUrl;
  });

  const baseName = file.name || 'screenshot.jpg';
  const makeId = () => `shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // Detect tall scrolling screenshots (e.g. full-page GetYourGuide / Viator / brochure capture)
  const isTallScreenshot = img.height > img.width * 1.65 && img.height > 1600;

  if (isTallScreenshot && maxPanelsAllowed > 1) {
    const targetWidth = Math.min(img.width, 1360);
    const scale = targetWidth / img.width;
    const scaledHeight = Math.max(1, Math.round(img.height * scale));
    const maxTileHeight = 1480;
    const overlapPx = 110;
    const maxTilesForImage = Math.min(4, maxPanelsAllowed);

    const stepHeight = Math.max(
      400,
      Math.ceil((scaledHeight - overlapPx) / maxTilesForImage)
    );
    const actualTileHeight = Math.min(maxTileHeight, stepHeight + overlapPx);
    const tiles: UploadedScreenshot[] = [];

    let y = 0;
    let tileIndex = 0;
    while (y < scaledHeight && tileIndex < maxTilesForImage) {
      const remaining = scaledHeight - y;
      const drawHeight =
        tileIndex === maxTilesForImage - 1
          ? Math.min(remaining, maxTileHeight)
          : Math.min(remaining, actualTileHeight);

      const srcY = Math.round(y / scale);
      const srcH = Math.min(img.height - srcY, Math.round(drawHeight / scale));
      const outH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetWidth, outH);
        ctx.drawImage(img, 0, srcY, img.width, srcH, 0, 0, targetWidth, outH);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.85);
        tiles.push({
          id: makeId(),
          name: `${baseName} (Part ${tileIndex + 1})`,
          mimeType: 'image/jpeg',
          data: compressedUrl.split(',')[1] || '',
          previewUrl: compressedUrl,
        });
      }

      if (y + drawHeight >= scaledHeight) break;
      y += Math.max(200, drawHeight - overlapPx);
      tileIndex += 1;
    }

    if (tiles.length > 0) {
      return tiles.map((t, i) => ({
        ...t,
        name: tiles.length > 1 ? `${baseName} (Part ${i + 1}/${tiles.length})` : baseName,
      }));
    }
  }

  // Standard aspect-ratio screenshot
  const maxDim = 1600;
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const scale = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const base64 = dataUrl.split(',')[1] || '';
    return [
      {
        id: makeId(),
        name: baseName,
        mimeType: file.type || 'image/png',
        data: base64,
        previewUrl: dataUrl,
      },
    ];
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const outputMime = 'image/jpeg';
  const compressedUrl = canvas.toDataURL(outputMime, 0.86);
  const rawBase64 = compressedUrl.split(',')[1] || '';

  return [
    {
      id: makeId(),
      name: baseName,
      mimeType: outputMime,
      data: rawBase64,
      previewUrl: compressedUrl,
    },
  ];
}

export default function TourJsonGenerator({
  defaultSupplierName = '',
  defaultContactEmail = 'hello@yourtoursite.com',
  defaultContactPhone = '',
  existingTours = [],
  initialSourceTour = null,
  initialSourceMode = 'clone',
  embedded = false,
  onImportTourJson,
  onOpenInEditor,
  onImportAndOpenInEditor,
  onPreviewInEditor,
  onSkipAiOpenClone,
}: TourJsonGeneratorProps) {
  const docFileRef = useRef<HTMLInputElement>(null);
  const screenshotInputRef = useRef<HTMLInputElement>(null);
  const reviewScreenshotInputRef = useRef<HTMLInputElement>(null);

  // Wizard step state
  const [step, setStep] = useState<WizardStep>('source');

  // Clone & Rewrite mode state
  const [sourceTab, setSourceTab] = useState<'clone' | 'fresh'>(
    initialSourceTour ? 'clone' : 'fresh'
  );
  const [selectedCloneTourId, setSelectedCloneTourId] = useState<string>(
    initialSourceTour?.id || ''
  );
  const [cloneSourceSnapshot, setCloneSourceSnapshot] = useState<Partial<Tour> | null>(
    initialSourceTour || null
  );
  const [cloneInstruction, setCloneInstruction] = useState('');
  const [cloneTargets, setCloneTargets] = useState({
    titleAndSlug: true,
    description: true,
    highlights: true,
    itinerary: true,
    inclusionsExclusions: false,
    whatToExpectAndFaqs: true,
    pricingAndPackages: false,
  });
  const [showRawJson, setShowRawJson] = useState(true);

  // Sync when parent passes a newly cloned or active tour into the embedded generator
  useEffect(() => {
    if (initialSourceTour) {
      setSourceTab('clone');
      setCloneSourceSnapshot(initialSourceTour);
      setSelectedCloneTourId(initialSourceTour.id || '');
      setStep('source');
      setFeedback(null);
    }
  }, [initialSourceTour]);

  const activeCloneSource = useMemo<Partial<Tour> | null>(() => {
    if (selectedCloneTourId && existingTours.length > 0) {
      const matched = existingTours.find((t) => t.id === selectedCloneTourId);
      if (matched) return matched;
    }
    return cloneSourceSnapshot || (existingTours.length > 0 ? existingTours[0] : null);
  }, [selectedCloneTourId, existingTours, cloneSourceSnapshot]);

  // AI provider routing status
  const [aiProvider, setAiProvider] = useState<AiProviderPreference>('auto');
  const [providerStatus, setProviderStatus] = useState<AiProvidersStatusResponse | null>(null);
  const [lastProviderNote, setLastProviderNote] = useState<string | null>(null);

  // Step 1: Multi-source intake (Type/Document + URL + Screenshots + Notes)
  const [documentText, setDocumentText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [screenshots, setScreenshots] = useState<UploadedScreenshot[]>([]);
  const [adminNotes, setAdminNotes] = useState('');
  const [fallbackPrice, setFallbackPrice] = useState('65');
  const [autoGroupTiers, setAutoGroupTiers] = useState(true);
  const [includeAddonPackages, setIncludeAddonPackages] = useState(true);
  const [status, setStatus] = useState<'published' | 'draft'>('published');

  // Step 2: AI Proposal Draft (editable before approving)
  const [draft, setDraft] = useState<TourJsonOutput | null>(null);
  const [activePkgIndex, setActivePkgIndex] = useState(0);
  const [refinementInput, setRefinementInput] = useState('');
  const [showAdvancedSections, setShowAdvancedSections] = useState(true);

  // Step 3: Approved Final JSON
  const [finalJsonText, setFinalJsonText] = useState('');
  const [copied, setCopied] = useState(false);
  const [urlSourceMeta, setUrlSourceMeta] = useState<{
    url: string;
    extractionSource?: string;
  } | null>(null);

  // Busy & Feedback state
  const [busyAction, setBusyAction] = useState<
    null | 'suggest' | 'url-json' | 'clone-rewrite' | 'refine' | 'import' | 'import-edit'
  >(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Load server AI provider status
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
        const res = await fetch('/api/ai/providers', {
          method: 'GET',
          credentials: 'include',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });
        if (!res.ok) return;
        const data = (await res.json()) as AiProvidersStatusResponse;
        if (active && Array.isArray(data?.providers)) {
          setProviderStatus(data);
        }
      } catch {
        // ignore silent background check errors
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Allow pasting screenshots directly from clipboard while on Step 1 or Step 2
  useEffect(() => {
    if (step !== 'source' && step !== 'review') return;
    const onPaste = async (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imageItems = items.filter((it) => it.type.startsWith('image/'));
      if (imageItems.length === 0) return;

      e.preventDefault();
      const files = imageItems
        .map((it) => it.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (files.length === 0) return;

      await addScreenshotFiles(files);
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [step, screenshots.length]);

  const addScreenshotFiles = async (files: File[]) => {
    let remaining = Math.max(0, MAX_SCREENSHOT_PANELS - screenshots.length);
    if (remaining === 0) {
      setFeedback({
        type: 'error',
        message: `Maximum of ${MAX_SCREENSHOT_PANELS} screenshot panels can be attached at once.`,
      });
      return;
    }

    const added: UploadedScreenshot[] = [];
    let slicedTallCount = 0;
    for (const file of files) {
      if (remaining <= 0) break;
      if (!file.type.startsWith('image/')) continue;
      try {
        const tiles = await prepareScreenshotTiles(file, remaining);
        if (tiles.length > 1) slicedTallCount += 1;
        added.push(...tiles);
        remaining -= tiles.length;
      } catch (err: any) {
        setFeedback({
          type: 'error',
          message: err?.message || `Could not read image "${file.name}".`,
        });
      }
    }

    if (added.length > 0) {
      setScreenshots((prev) => [...prev, ...added].slice(0, MAX_SCREENSHOT_PANELS));
      setFeedback({
        type: 'success',
        message:
          slicedTallCount > 0
            ? `Attached ${added.length} sharp screenshot panel${added.length > 1 ? 's' : ''} (tall screenshot auto-sliced for full text legibility).`
            : `Attached ${added.length} screenshot${added.length > 1 ? 's' : ''} for AI analysis.`,
      });
    }
  };

  const handleScreenshotInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      await addScreenshotFiles(files);
    }
    e.target.value = '';
  };

  const handleDocumentFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setDocumentText(content);
      setFeedback({
        type: 'success',
        message: `Loaded "${file.name}". Click "Generate AI Suggestion" or "Parse Locally" to continue.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Could not read that file. Upload a .txt, .md, or .json text file, or paste text directly.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const readJsonOrText = async (response: Response) => {
    const raw = await response.text();
    try {
      return { data: JSON.parse(raw), rawText: raw };
    } catch {
      return {
        data: {} as Record<string, any>,
        rawText: raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220),
      };
    }
  };

  const formatProviderNote = (payload: any): string | null => {
    if (!payload?.providerUsed) return null;
    const usedId = payload.providerUsed as AiProviderId;
    const providerLabel =
      payload.providerName || AI_PROVIDER_MAP[usedId]?.name || String(payload.providerUsed);
    if (payload.fellBackFrom) {
      const fromId = payload.fellBackFrom as AiProviderId;
      const fromLabel = AI_PROVIDER_MAP[fromId]?.shortName || String(payload.fellBackFrom);
      return `Via ${providerLabel} fallback from ${fromLabel} (${payload.modelUsed || 'default'})`;
    }
    return `Via ${providerLabel} (${payload.modelUsed || 'default'})`;
  };

  const hasAnySource = Boolean(
    documentText.trim() || sourceUrl.trim() || screenshots.length > 0
  );

  const normalizeInputUrl = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|\?|#|$)/i.test(trimmed)) {
      return `https://${trimmed}`;
    }
    return trimmed;
  };

  // Direct Step 1 -> Step 3: Create Tour JSON File directly from Website URL
  const handleCreateJsonFromUrl = async () => {
    const normalizedUrl = normalizeInputUrl(sourceUrl);
    if (!normalizedUrl || !/^https?:\/\//i.test(normalizedUrl)) {
      setFeedback({
        type: 'error',
        message: 'Enter a valid public tour webpage URL (e.g. https://example.com/bali-tour).',
      });
      return;
    }
    if (normalizedUrl !== sourceUrl) {
      setSourceUrl(normalizedUrl);
    }

    setBusyAction('url-json');
    setFeedback(null);

    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const response = await fetch('/api/gemini/tour-from-url', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          url: normalizedUrl,
          notes: adminNotes.trim() || undefined,
          fallbackPrice,
          autoGroupTiers,
          includeAddonPackages,
          supplierName: defaultSupplierName,
          contactEmail: defaultContactEmail,
          contactPhone: defaultContactPhone,
          status,
          aiProvider,
        }),
      });

      const { data: payload, rawText } = await readJsonOrText(response);
      if (!response.ok || !payload?.tour) {
        throw new Error(
          payload?.error ||
            (rawText
              ? `Server error (HTTP ${response.status}): ${rawText}`
              : `Could not build Tour JSON from URL (HTTP ${response.status})`)
        );
      }

      const compiled = buildTourJsonFromApprovedDraft(payload.tour, {
        supplierName: defaultSupplierName,
        contactEmail: defaultContactEmail,
        contactPhone: defaultContactPhone,
        status,
      });

      setDraft(compiled);
      setActivePkgIndex(0);
      setFinalJsonText(JSON.stringify(compiled, null, 2));
      setUrlSourceMeta({
        url: payload.sourceUrl || normalizedUrl,
        extractionSource: payload.extractionSource,
      });
      setLastProviderNote(formatProviderNote(payload));

      const sourceLabel =
        payload.extractionSource === 'gemini-url-context'
          ? 'AI URL reader'
          : payload.extractionSource === 'gemini-search-fallback'
          ? 'AI web search lookup'
          : 'direct page fetch';

      setFeedback({
        type: 'success',
        message: `Generated exact tour JSON for "${compiled.title}" from URL via ${sourceLabel} (${compiled.packages.length} package${
          compiled.packages.length === 1 ? '' : 's'
        }). Ready to download .json or import!`,
      });
      setStep('export');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message:
          err?.message ||
          'Could not generate Tour JSON from that URL. Try reviewing with a screenshot or pasted text.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Step 1 -> Step 2 (AI Suggestion)
  const handleGenerateSuggestion = async () => {
    if (!hasAnySource) {
      setFeedback({
        type: 'error',
        message: 'Add a tour note/document, paste a website URL, or upload a screenshot first.',
      });
      return;
    }

    const normalizedUrl = sourceUrl.trim() ? normalizeInputUrl(sourceUrl) : '';
    if (normalizedUrl && !/^https?:\/\//i.test(normalizedUrl)) {
      setFeedback({
        type: 'error',
        message: 'Website URL must be a valid http:// or https:// address.',
      });
      return;
    }
    if (normalizedUrl && normalizedUrl !== sourceUrl) {
      setSourceUrl(normalizedUrl);
    }

    setBusyAction('suggest');
    setFeedback(null);

    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const response = await fetch('/api/gemini/suggest-tour-draft', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          documentText: documentText.trim() || undefined,
          url: normalizedUrl || undefined,
          screenshots: screenshots.map((s) => ({ mimeType: s.mimeType, data: s.data })),
          notes: adminNotes.trim() || undefined,
          fallbackPrice,
          autoGroupTiers,
          includeAddonPackages,
          supplierName: defaultSupplierName,
          contactEmail: defaultContactEmail,
          contactPhone: defaultContactPhone,
          status,
          aiProvider,
        }),
      });

      const { data: payload, rawText } = await readJsonOrText(response);
      if (!response.ok || !payload?.draft) {
        throw new Error(
          payload?.error ||
            (rawText
              ? `Server error (HTTP ${response.status}): ${rawText}`
              : `AI suggestion failed (HTTP ${response.status})`)
        );
      }

      setDraft(payload.draft);
      setActivePkgIndex(0);
      setUrlSourceMeta(normalizedUrl ? { url: normalizedUrl } : null);
      setLastProviderNote(formatProviderNote(payload));
      setFeedback({
        type: 'success',
        message:
          payload.summary ||
          `AI proposed "${payload.draft.title}". Review, edit if needed, and approve to build the exact JSON.`,
      });
      setStep('review');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message:
          err?.message ||
          'Could not generate AI suggestion. Check your AI provider key under Settings → Communication.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Step 1 -> Step 2 (Instant Local Parse, 0 AI credits)
  const handleParseLocallyToReview = () => {
    if (!documentText.trim()) {
      setFeedback({
        type: 'error',
        message: 'Paste your tour document or notes first to parse locally.',
      });
      return;
    }
    const parsed = parseTourDocumentToJson(documentText, {
      fallbackPrice,
      autoGroupTiers,
      includeAddonPackages,
      supplierName: defaultSupplierName,
      contactEmail: defaultContactEmail,
      contactPhone: defaultContactPhone,
      status,
    });
    setDraft(parsed.tour);
    setActivePkgIndex(0);
    setLastProviderNote('Parsed locally (0 AI credits)');
    setFeedback({
      type: 'success',
      message: `Parsed "${parsed.tour.title}" locally (${parsed.tour.packages.length} packages). Review and approve to compile final JSON.`,
    });
    setStep('review');
  };

  // Clone & Rewrite: Take a cloned tour's full JSON, apply instructions, and generate ready-to-preview Tour JSON
  const handleGenerateFromClone = async () => {
    if (!activeCloneSource) {
      setFeedback({
        type: 'error',
        message: 'Select a tour to clone first.',
      });
      return;
    }
    const trimmedInstruction = cloneInstruction.trim();
    if (!trimmedInstruction && screenshots.length === 0) {
      setFeedback({
        type: 'error',
        message:
          'Add your rewrite instructions (e.g. new itinerary stops, description, or highlights) or attach a screenshot first.',
      });
      return;
    }

    const updateList: string[] = [];
    const preserveList: string[] = [];
    if (cloneTargets.titleAndSlug) updateList.push('Tour title and slug');
    else preserveList.push('Tour title');
    if (cloneTargets.description) updateList.push('Full tour description');
    else preserveList.push('Full tour description');
    if (cloneTargets.highlights) updateList.push('Highlights list');
    else preserveList.push('Highlights list');
    if (cloneTargets.itinerary) updateList.push('Itinerary stops & timings inside every package');
    else preserveList.push('Existing package itineraries');
    if (cloneTargets.inclusionsExclusions) updateList.push('Inclusions & Exclusions');
    else preserveList.push('Existing inclusions & exclusions');
    if (cloneTargets.whatToExpectAndFaqs) updateList.push('What to Expect story cards & FAQs');
    else preserveList.push('Existing What to Expect & FAQs');
    if (cloneTargets.pricingAndPackages) updateList.push('Package options & pricing tiers');
    else preserveList.push('Exact package structure, meeting points, transfer modes, and USD pricing tiers');

    const structuredInstruction = [
      'CLONE & REWRITE INSTRUCTIONS:',
      trimmedInstruction || 'Update this cloned tour based on the attached screenshot(s).',
      '',
      `SECTIONS TO UPDATE: ${updateList.length > 0 ? updateList.join(', ') : 'Only what is explicitly requested above'}.`,
      preserveList.length > 0
        ? `SECTIONS TO KEEP UNCHANGED: ${preserveList.join(', ')}. Keep the same number of packages, package names, pickup/meeting point details, and pricing unless explicitly changed above.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const baselineDraft = convertTourToDraftJson(activeCloneSource, {
      asClone: initialSourceMode !== 'edit-current',
      supplierName: defaultSupplierName,
      contactEmail: defaultContactEmail,
      contactPhone: defaultContactPhone,
    });

    setBusyAction('clone-rewrite');
    setFeedback(null);

    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const response = await fetch('/api/gemini/suggest-tour-draft', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          currentDraft: baselineDraft,
          refinementInstruction: structuredInstruction,
          preserveBaselineTiers: !cloneTargets.pricingAndPackages,
          screenshots: screenshots.map((s) => ({ mimeType: s.mimeType, data: s.data })),
          fallbackPrice: String(baselineDraft.regularPrice || fallbackPrice || '65'),
          autoGroupTiers,
          includeAddonPackages: cloneTargets.pricingAndPackages ? includeAddonPackages : false,
          supplierName: baselineDraft.supplierName || defaultSupplierName,
          contactEmail: defaultContactEmail,
          contactPhone: defaultContactPhone,
          status: baselineDraft.status || status,
          aiProvider,
        }),
      });

      const { data: payload, rawText } = await readJsonOrText(response);
      if (!response.ok || !payload?.draft) {
        throw new Error(
          payload?.error ||
            (rawText
              ? `Server error (HTTP ${response.status}): ${rawText}`
              : `Could not generate rewritten Tour JSON (HTTP ${response.status})`)
        );
      }

      const compiled = buildTourJsonFromApprovedDraft(payload.draft, {
        supplierName: baselineDraft.supplierName || defaultSupplierName,
        contactEmail: defaultContactEmail,
        contactPhone: defaultContactPhone,
        status: baselineDraft.status || status,
      });

      setDraft(compiled);
      setActivePkgIndex(0);
      setFinalJsonText(JSON.stringify(compiled, null, 2));
      setLastProviderNote(formatProviderNote(payload));
      setFeedback({
        type: 'success',
        message: `Generated rewritten Tour JSON for "${compiled.title}" (${compiled.packages.length} package${
          compiled.packages.length === 1 ? '' : 's'
        }). Click "Preview on Tour Editor" to review, make final tweaks, and publish.`,
      });
      setStep('export');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message:
          err?.message ||
          'Could not generate rewritten Tour JSON. Please verify your admin session and AI provider settings.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Step 2: Iterative AI Refinement on the Draft
  const handleRefineDraftWithAI = async () => {
    const trimmedInstruction = refinementInput.trim();
    if (!draft || (!trimmedInstruction && screenshots.length === 0)) return;

    const effectiveInstruction =
      trimmedInstruction ||
      'Read all attached screenshot(s) carefully and extract/update every package option card (including unselected options), per-person USD pricing, duration, starting times, and tailored inclusions/exclusions.';

    setBusyAction('refine');
    setFeedback(null);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const response = await fetch('/api/gemini/suggest-tour-draft', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          currentDraft: draft,
          refinementInstruction: effectiveInstruction,
          preserveBaselineTiers: sourceTab === 'clone' && !cloneTargets.pricingAndPackages,
          screenshots: screenshots.map((s) => ({ mimeType: s.mimeType, data: s.data })),
          fallbackPrice,
          autoGroupTiers,
          includeAddonPackages,
          supplierName: defaultSupplierName,
          contactEmail: defaultContactEmail,
          contactPhone: defaultContactPhone,
          status,
          aiProvider,
        }),
      });

      const { data: payload, rawText } = await readJsonOrText(response);
      if (!response.ok || !payload?.draft) {
        throw new Error(
          payload?.error ||
            (rawText
              ? `Server error (HTTP ${response.status}): ${rawText}`
              : `Draft revision failed (HTTP ${response.status})`)
        );
      }

      const compiled = buildTourJsonFromApprovedDraft(payload.draft, {
        supplierName: draft.supplierName || defaultSupplierName,
        contactEmail: defaultContactEmail,
        contactPhone: defaultContactPhone,
        status: draft.status || status,
      });
      setDraft(compiled);
      setFinalJsonText(JSON.stringify(compiled, null, 2));
      setActivePkgIndex((prev) =>
        Math.min(prev, Math.max(0, (compiled.packages?.length || 1) - 1))
      );
      setRefinementInput('');
      setLastProviderNote(formatProviderNote(payload));
      setFeedback({
        type: 'success',
        message: payload.summary || 'Updated draft and refreshed Tour JSON with your requested changes.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Could not apply AI refinement.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Step 2 -> Step 3: Approve & Compile Exact JSON Format
  const handleApproveAndBuildJson = () => {
    if (!draft) return;
    const compiled = buildTourJsonFromApprovedDraft(draft, {
      supplierName: defaultSupplierName,
      contactEmail: defaultContactEmail,
      contactPhone: defaultContactPhone,
      status,
    });
    setDraft(compiled);
    setFinalJsonText(JSON.stringify(compiled, null, 2));
    setFeedback({
      type: 'success',
      message: `Approved "${compiled.title}" and compiled exact tour JSON (${compiled.packages.length} packages, ${compiled.customAddOns.length} extended itinerary items). Ready to import!`,
    });
    setStep('export');
  };

  // Draft mutation helpers for Step 2
  const updateDraft = (updater: (prev: TourJsonOutput) => TourJsonOutput) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
  };

  const updateActivePackage = (updater: (pkg: TourJsonPackage) => TourJsonPackage) => {
    updateDraft((prev) => {
      const nextPkgs = [...(prev.packages || [])];
      const current = nextPkgs[activePkgIndex];
      if (!current) return prev;
      nextPkgs[activePkgIndex] = updater(current);
      return { ...prev, packages: nextPkgs };
    });
  };

  const handleAddPackage = () => {
    updateDraft((prev) => {
      const base = prev.packages[0];
      const nextPkg: TourJsonPackage = {
        id: makeFactoryId('pkg', prev.packages.length + 1),
        name: `New Package Option ${prev.packages.length + 1}`,
        tiers: base?.tiers?.length
          ? base.tiers.map((t) => ({ ...t }))
          : parsePackagePriceTiers(fallbackPrice, autoGroupTiers),
        details: base?.details || '',
        description: base?.description || '',
        itinerary: base?.itinerary?.length
          ? base.itinerary.map((s, idx) => ({
              ...s,
              id: makeFactoryId('step', 100 + idx),
            }))
          : [],
        inclusions: [...(base?.inclusions || [])],
        exclusions: [...(base?.exclusions || ['Other personal expenses', 'Tip and gratuities'])],
        bookingModel: 'tiered',
        meetingPoint: base?.meetingPoint || '',
        meetingPointType: base?.meetingPointType || 'Pick up Location',
        importantInfo: base?.importantInfo || '',
        importantInfoSections: (base?.importantInfoSections || []).map((s) => ({
          title: s.title,
          content: [...s.content],
        })),
      };
      const nextList = [...prev.packages, nextPkg];
      setActivePkgIndex(nextList.length - 1);
      return { ...prev, packages: nextList };
    });
  };

  const handleRemovePackage = (idx: number) => {
    updateDraft((prev) => {
      if (prev.packages.length <= 1) return prev;
      const nextList = prev.packages.filter((_, i) => i !== idx);
      setActivePkgIndex(Math.min(activePkgIndex, nextList.length - 1));
      return { ...prev, packages: nextList };
    });
  };

  const handleAddCustomAddon = () => {
    updateDraft((prev) => {
      const nextItem: TourJsonCustomAddOn = {
        id: `tour_addon_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: '',
        price: 20,
        unit: 'per person',
        image: '',
        scope: 'tour',
        description: '',
      };
      return {
        ...prev,
        customAddOns: [...(prev.customAddOns || []), nextItem],
      };
    });
  };

  // Step 3 parsed JSON validation
  const parsedFinalJson = useMemo(() => {
    if (!finalJsonText.trim()) {
      return { valid: false as const, data: null, error: 'Empty JSON' };
    }
    try {
      const data = JSON.parse(finalJsonText) as TourJsonOutput;
      return { valid: true as const, data, error: null };
    } catch (err: any) {
      return {
        valid: false as const,
        data: null,
        error: err?.message || 'Invalid JSON syntax',
      };
    }
  }, [finalJsonText]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(finalJsonText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ type: 'error', message: 'Clipboard access failed. Copy directly from the JSON viewer.' });
    }
  };

  const handleDownloadJson = () => {
    if (!parsedFinalJson.valid || !parsedFinalJson.data) {
      setFeedback({ type: 'error', message: 'Fix the JSON syntax error before downloading.' });
      return;
    }
    const slug = parsedFinalJson.data.slug || 'new-tour';
    const blob = new Blob([JSON.stringify(parsedFinalJson.data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedback({
      type: 'success',
      message: `Downloaded ${slug}.json — ready to import under All Tours → Import JSON.`,
    });
  };

  const handleImportOnly = async () => {
    if (!onImportTourJson) return;
    if (!parsedFinalJson.valid || !parsedFinalJson.data) {
      setFeedback({ type: 'error', message: 'Fix the JSON syntax error before importing.' });
      return;
    }
    setBusyAction('import');
    setFeedback(null);
    try {
      const result = await onImportTourJson(parsedFinalJson.data);
      if (result.imported > 0) {
        setFeedback({
          type: 'success',
          message: `Imported "${parsedFinalJson.data.title}" as a new tour in your catalog.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: result.errors?.[0] || 'Tour import did not create a record.',
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to import tour.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportAndRefine = async () => {
    if (!parsedFinalJson.valid || !parsedFinalJson.data) {
      setFeedback({ type: 'error', message: 'Fix the JSON syntax error before importing.' });
      return;
    }
    if (onImportAndOpenInEditor) {
      setBusyAction('import-edit');
      setFeedback(null);
      try {
        const result = await onImportAndOpenInEditor(parsedFinalJson.data);
        if (result.imported === 0) {
          setFeedback({
            type: 'error',
            message: result.errors?.[0] || 'Could not import tour.',
          });
        }
      } catch (err: any) {
        setFeedback({ type: 'error', message: err?.message || 'Failed to import tour.' });
      } finally {
        setBusyAction(null);
      }
      return;
    }
    if (onOpenInEditor) {
      onOpenInEditor(parsedFinalJson.data);
    }
  };

  const handleStartOver = () => {
    setStep('source');
    setDraft(null);
    setFinalJsonText('');
    setUrlSourceMeta(null);
    setDocumentText('');
    setSourceUrl('');
    setScreenshots([]);
    setAdminNotes('');
    setRefinementInput('');
    setFeedback(null);
    setLastProviderNote(null);
  };

  const activePkg = draft?.packages?.[activePkgIndex] || null;
  const startingPrice = useMemo(() => {
    const src = step === 'export' ? parsedFinalJson.data : draft;
    if (!src) return 0;
    const allPrices = (src.packages || [])
      .flatMap((p) => (p.tiers || []).map((t) => Number(t.adultPrice) || 0))
      .filter((n) => n > 0);
    return allPrices.length > 0 ? Math.min(...allPrices) : Number(src.regularPrice || 0);
  }, [step, parsedFinalJson.data, draft]);

  const STEPS: Array<{ id: WizardStep; num: string; label: string }> =
    sourceTab === 'clone'
      ? [
          { id: 'source', num: '1', label: 'Clone & Instructions' },
          { id: 'review', num: '2', label: 'Fine-Tune Proposal' },
          { id: 'export', num: '3', label: 'JSON & Preview in Editor' },
        ]
      : [
          { id: 'source', num: '1', label: 'Submit Source' },
          { id: 'review', num: '2', label: 'Review & Approve Proposal' },
          { id: 'export', num: '3', label: 'Generate JSON & Preview' },
        ];

  const stepIndex = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="space-y-5">
      {/* Top Workspace Header */}
      <div className={cn(
        'flex flex-col lg:flex-row lg:items-end justify-between gap-4',
        embedded ? 'bg-white border border-[#E6DDD0] rounded-[10px] p-4 sm:p-5' : 'pb-5 border-b border-[#E6DDD0]'
      )}>
        <div className="space-y-1">
          {!embedded && (
            <div className="flex items-center gap-2 text-xs text-[#64756B]">
              <span>Tools</span>
              <span aria-hidden="true">/</span>
              <span className="text-[#15231C] font-medium">AI Tour JSON Builder</span>
            </div>
          )}
          <h1 className={cn('font-bold text-[#15231C] tracking-tight', embedded ? 'text-lg' : 'text-2xl')}>
            {embedded ? 'Tour JSON Generator' : 'AI Tour JSON Builder'}
          </h1>
          <p className="text-xs sm:text-sm text-[#64756B] max-w-2xl">
            {sourceTab === 'clone'
              ? 'Clone an existing tour, describe what to change (description, highlights, itinerary), generate clean Tour JSON, then preview in the Tour Editor and publish.'
              : 'Submit notes, a document, a website URL, or screenshots — generate exact Tour JSON and preview directly inside the Tour Editor.'}
          </p>
        </div>

        {/* AI Engine Selector */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
          <div className="text-xs text-[#64756B]">
            {providerStatus ? (
              providerStatus.activeChain.length > 0 ? (
                <span className="text-[#1F5E3B] font-medium">
                  Active AI:{' '}
                  {providerStatus.activeChain
                    .map((id) => AI_PROVIDER_MAP[id]?.shortName || id)
                    .join(' → ')}
                </span>
              ) : (
                <span>No AI key configured on server</span>
              )
            ) : (
              <span>Multi-provider AI routing</span>
            )}
          </div>

          <select
            aria-label="AI Provider"
            value={aiProvider}
            onChange={(e) => setAiProvider(e.target.value as AiProviderPreference)}
            className="rounded-[8px] border border-[#E6DDD0] bg-white px-3 py-1.5 text-xs font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none cursor-pointer"
          >
            <option value="auto">
              Auto Fallback
              {providerStatus?.activeChain?.length
                ? ` (${providerStatus.activeChain.length} ready)`
                : ''}
            </option>
            {(
              providerStatus?.providers ||
              AI_PROVIDER_CATALOG.map((p, idx) => ({
                id: p.id,
                name: p.name,
                shortName: p.shortName,
                configured: false,
                enabled: idx < 2,
                model: p.defaultModel,
              }))
            ).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.configured ? ' · Ready' : ' · Not configured'}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Clean 3-Step Flow Stepper */}
      <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          {STEPS.map((s, idx) => {
            const isCurrent = s.id === step;
            const isCompleted = idx < stepIndex;
            const canClick =
              s.id === 'source' ||
              (s.id === 'review' && Boolean(draft)) ||
              (s.id === 'export' && Boolean(finalJsonText));

            return (
              <React.Fragment key={s.id}>
                <button
                  type="button"
                  disabled={!canClick}
                  onClick={() => canClick && setStep(s.id)}
                  className={cn(
                    'inline-flex items-center gap-2 text-xs font-semibold transition-colors whitespace-nowrap',
                    isCurrent
                      ? 'text-[#163326]'
                      : isCompleted
                      ? 'text-[#1F5E3B] hover:text-[#163326] cursor-pointer'
                      : 'text-[#8E9B94] cursor-not-allowed'
                  )}
                >
                  <span
                    className={cn(
                      'h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 tabular-nums',
                      isCurrent
                        ? 'bg-[#163326] text-white'
                        : isCompleted
                        ? 'bg-[#E9F5EE] text-[#1F5E3B] border border-[#C4E2D0]'
                        : 'bg-[#FAF7F2] text-[#8E9B94] border border-[#E6DDD0]'
                    )}
                  >
                    {isCompleted ? <Check className="h-3.5 w-3.5" /> : s.num}
                  </span>
                  <span>{s.label}</span>
                </button>
                {idx < STEPS.length - 1 && (
                  <span className="text-[#D8CEC0] hidden sm:inline" aria-hidden="true">
                    →
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {(draft || documentText || sourceUrl || screenshots.length > 0) && (
          <button
            type="button"
            onClick={handleStartOver}
            className="text-xs font-semibold text-[#64756B] hover:text-[#15231C] transition-colors whitespace-nowrap cursor-pointer"
          >
            Start New Tour
          </button>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={cn(
            'flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 rounded-[10px] border text-xs font-medium',
            feedback.type === 'success'
              ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]'
              : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'
          )}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.message}</span>
          </div>
          {lastProviderNote && feedback.type === 'success' && (
            <span className="text-[11px] opacity-80 whitespace-nowrap shrink-0">
              {lastProviderNote}
            </span>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* STEP 1: SOURCE MODE SWITCHER + CLONE OR FRESH INPUTS              */}
      {/* ================================================================= */}
      {step === 'source' && (
        <div className="space-y-5">
          {(existingTours.length > 0 || cloneSourceSnapshot) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center p-1 rounded-[8px] bg-[#F4F0E8] border border-[#DDD5C7]">
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab('clone');
                    setFeedback(null);
                  }}
                  className={cn(
                    'px-3.5 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5',
                    sourceTab === 'clone'
                      ? 'bg-[#163326] text-white'
                      : 'text-[#5A6760] hover:text-[#15231C]'
                  )}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Clone &amp; Rewrite Existing Tour
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab('fresh');
                    setFeedback(null);
                  }}
                  className={cn(
                    'px-3.5 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5',
                    sourceTab === 'fresh'
                      ? 'bg-[#163326] text-white'
                      : 'text-[#5A6760] hover:text-[#15231C]'
                  )}
                >
                  <Globe className="h-3.5 w-3.5" />
                  From URL / Notes / Screenshots
                </button>
              </div>

              {sourceTab === 'clone' && activeCloneSource && onSkipAiOpenClone && (
                <button
                  type="button"
                  onClick={() => onSkipAiOpenClone(activeCloneSource)}
                  className="text-xs font-semibold text-[#5A6760] hover:text-[#163326] underline underline-offset-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Skip AI → Open clone directly in Editor
                </button>
              )}
            </div>
          )}

          {sourceTab === 'clone' && (existingTours.length > 0 || cloneSourceSnapshot) ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Left: Cloned Tour + Rewrite Instructions */}
              <div className="xl:col-span-8 bg-white border border-[#E6DDD0] rounded-[12px] p-5 sm:p-6 space-y-5">
                {/* 1. Source Tour Picker */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-sm font-bold text-[#15231C]">
                      1. {initialSourceMode === 'edit-current' && cloneSourceSnapshot ? 'Source Tour Being Edited' : 'Select Tour to Clone'}
                    </label>
                    {activeCloneSource && (
                      <span className="text-xs text-[#64756B] tabular-nums">
                        {(activeCloneSource.packages || []).length} package{(activeCloneSource.packages || []).length === 1 ? '' : 's'} · {activeCloneSource.duration || 'Full day'}
                      </span>
                    )}
                  </div>

                  {existingTours.length > 0 && (
                    <select
                      value={selectedCloneTourId || activeCloneSource?.id || ''}
                      onChange={(e) => {
                        setSelectedCloneTourId(e.target.value);
                        setFeedback(null);
                      }}
                      className="w-full rounded-[8px] border border-[#D8CEC0] bg-[#FAF7F2]/60 px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:bg-white focus:border-[#163326] focus:outline-none cursor-pointer"
                    >
                      {cloneSourceSnapshot && !cloneSourceSnapshot.id && (
                        <option value="">
                          Current Editor Draft: {cloneSourceSnapshot.title || 'Untitled Tour'}
                        </option>
                      )}
                      {existingTours.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({(t.packages || []).length} pkg · ${Number(t.regularPrice || 0)})
                        </option>
                      ))}
                    </select>
                  )}

                  {activeCloneSource && (
                    <div className="flex items-center gap-3.5 p-3 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]">
                      {(activeCloneSource.featuredImage || activeCloneSource.gallery?.[0]) && (
                        <img
                          src={activeCloneSource.featuredImage || activeCloneSource.gallery?.[0]}
                          alt={activeCloneSource.title || 'Source tour'}
                          className="h-14 w-20 rounded-[6px] object-cover border border-[#E6DDD0] shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#15231C] truncate">
                          {activeCloneSource.title || 'Untitled Tour'}
                        </p>
                        <p className="text-xs text-[#64756B] mt-0.5 line-clamp-2">
                          {activeCloneSource.description || 'Photos, packages, pricing tiers, category, and location zone will be preserved.'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Choose What to Update */}
                <div className="space-y-2.5 pt-2 border-t border-[#EFE8DC]">
                  <div>
                    <h3 className="text-sm font-bold text-[#15231C]">
                      2. Choose Sections to Update
                    </h3>
                    <p className="text-xs text-[#64756B] mt-0.5">
                      Unchecked sections (like pricing tiers, pickup settings, and photos) stay exactly as cloned.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { key: 'titleAndSlug', label: 'Title & Slug' },
                        { key: 'description', label: 'Description' },
                        { key: 'highlights', label: 'Highlights' },
                        { key: 'itinerary', label: 'Itinerary (All Packages)' },
                        { key: 'whatToExpectAndFaqs', label: 'What to Expect & FAQs' },
                        { key: 'inclusionsExclusions', label: 'Inclusions & Exclusions' },
                        { key: 'pricingAndPackages', label: 'Pricing & Packages' },
                      ] as const
                    ).map(({ key, label }) => {
                      const checked = cloneTargets[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            setCloneTargets((prev) => ({ ...prev, [key]: !prev[key] }))
                          }
                          className={cn(
                            'px-3 py-2 rounded-[8px] border text-xs font-semibold text-left flex items-center gap-2 transition-colors cursor-pointer',
                            checked
                              ? 'bg-[#EEF4F0] border-[#163326] text-[#163326]'
                              : 'bg-white border-[#E6DDD0] text-[#5A6760] hover:border-[#CFC6B8]'
                          )}
                        >
                          <span
                            className={cn(
                              'h-4 w-4 rounded-[4px] border flex items-center justify-center shrink-0',
                              checked
                                ? 'bg-[#163326] border-[#163326] text-white'
                                : 'bg-white border-[#CFC6B8]'
                            )}
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Rewrite Instructions */}
                <div className="space-y-2 pt-2 border-t border-[#EFE8DC]">
                  <label className="block text-sm font-bold text-[#15231C]">
                    3. Rewrite Instructions
                  </label>
                  <p className="text-xs text-[#64756B]">
                    Paste the new itinerary, stops, angle, or copy changes you want applied to this cloned tour.
                  </p>
                  <textarea
                    rows={7}
                    value={cloneInstruction}
                    onChange={(e) => setCloneInstruction(e.target.value)}
                    placeholder={`Example:\nRewrite description, highlights, and itinerary for a North Bali heritage route:\n1. Pick up from hotel\n2. Royal Water Temple of Pura Taman Ayun (UNESCO)\n3. Ulun Danu Beratan Water Temple on Lake Beratan\n4. Jatiluwih Rice Terraces & local lunch stop\n5. Sunset at Tanah Lot Temple & return to hotel`}
                    className="w-full rounded-[8px] border border-[#D8CEC0] bg-[#FAF7F2]/50 px-3.5 py-3 text-sm text-[#15231C] placeholder:text-[#64756B]/55 focus:bg-white focus:border-[#163326] focus:outline-none transition-colors leading-relaxed"
                  />
                </div>
              </div>

              {/* Right Sidebar: Preserved Summary & Generate CTA */}
              <div className="xl:col-span-4 bg-white border border-[#E6DDD0] rounded-[12px] p-5 sm:p-6 space-y-5">
                <div>
                  <h2 className="text-sm font-bold text-[#15231C]">Clone &amp; Rewrite Flow</h2>
                  <p className="text-xs text-[#64756B] mt-1 leading-relaxed">
                    Nothing is saved or published yet. After JSON is generated, you&apos;ll preview the full tour in the Tour Editor to review, edit, and publish.
                  </p>
                </div>

                <div className="rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] p-3.5 space-y-2 text-xs text-[#5A6760]">
                  <p className="font-semibold text-[#15231C]">Preserved from cloned tour:</p>
                  <ul className="space-y-1">
                    <li>• Gallery photos &amp; featured image</li>
                    <li>• Category, Location Zone &amp; Tour Type</li>
                    {!cloneTargets.pricingAndPackages && (
                      <li>• Locked package pricing tiers &amp; pickup modes</li>
                    )}
                    <li>• Add-ons, transport options &amp; labels</li>
                  </ul>
                </div>

                {/* Optional Screenshot Attachment */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#15231C]">
                      Reference Screenshots <span className="font-normal text-[#64756B]">(optional)</span>
                    </span>
                    <button
                      type="button"
                      disabled={screenshots.length >= MAX_SCREENSHOT_PANELS}
                      onClick={() => screenshotInputRef.current?.click()}
                      className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] transition-colors cursor-pointer"
                    >
                      + Attach
                    </button>
                  </div>
                  <input
                    ref={screenshotInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    onChange={handleScreenshotInputChange}
                    className="hidden"
                  />
                  {screenshots.length > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      {screenshots.map((shot) => (
                        <div
                          key={shot.id}
                          className="relative rounded-[6px] border border-[#E6DDD0] overflow-hidden aspect-[4/3]"
                        >
                          <img src={shot.previewUrl} alt={shot.name} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setScreenshots((prev) => prev.filter((s) => s.id !== shot.id))}
                            className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busyAction !== null || !activeCloneSource || (!cloneInstruction.trim() && screenshots.length === 0)}
                  onClick={handleGenerateFromClone}
                  className="w-full py-3 px-4 rounded-[10px] bg-[#163326] hover:bg-[#1E4433] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                >
                  {busyAction === 'clone-rewrite' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating Tour JSON...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Generate Rewritten Tour JSON
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Primary Multi-Input Canvas */}
          <div className="xl:col-span-8 bg-white border border-[#E6DDD0] rounded-[12px] p-5 sm:p-6 space-y-6">
            {/* 1. Generate Tour JSON directly from Website URL */}
            <div className="rounded-[10px] border border-[#163326]/20 bg-[#FAF7F2]/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-sm font-bold text-[#15231C] inline-flex items-center gap-1.5">
                    <Globe className="h-4 w-4 text-[#163326]" />
                    Generate Tour JSON from Website URL
                  </label>
                  <p className="text-xs text-[#64756B] mt-0.5">
                    Paste any public tour webpage link — AI extracts itinerary, packages, pricing, inclusions &amp; FAQs, strips third-party branding, and compiles a downloadable .json file.
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && sourceUrl.trim() && busyAction === null) {
                      e.preventDefault();
                      void handleCreateJsonFromUrl();
                    }
                  }}
                  placeholder="https://www.example.com/bali-mount-batur-sunrise-tour"
                  className="flex-1 rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2.5 text-sm text-[#15231C] placeholder:text-[#64756B]/55 focus:border-[#163326] focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  disabled={busyAction !== null || !sourceUrl.trim()}
                  onClick={handleCreateJsonFromUrl}
                  className="px-4 py-2.5 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {busyAction === 'url-json' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileJson className="h-4 w-4" />
                  )}
                  {busyAction === 'url-json' ? 'Extracting URL...' : 'Create JSON from URL'}
                </button>
              </div>
              <p className="text-[11px] text-[#64756B]">
                Uses direct page fetch + AI URL Reader + web search fallback for JS-heavy pages. Or click &ldquo;Generate AI Suggestion&rdquo; on the right to review &amp; edit the draft before compiling JSON.
              </p>
            </div>

            <div className="border-t border-[#EFE8DC]" />

            {/* 2. Typed Notes / Product Document */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#15231C]">
                    Tour Idea, Notes, or Product Document <span className="text-xs font-normal text-[#64756B]">(optional)</span>
                  </h2>
                  <p className="text-xs text-[#64756B] mt-0.5">
                    Type a brief tour concept, paste a WhatsApp itinerary, or upload a supplier sheet.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDocumentText(SAMPLE_DOCUMENT);
                      setFeedback(null);
                    }}
                    className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Load sample
                  </button>
                  <span className="text-[#E6DDD0]" aria-hidden="true">|</span>
                  <input
                    ref={docFileRef}
                    type="file"
                    accept=".txt,.md,.text,.json,text/plain,text/markdown"
                    onChange={handleDocumentFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => docFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] text-xs font-semibold text-[#15231C] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    Upload .txt / .md
                  </button>
                </div>
              </div>

              <textarea
                rows={7}
                value={documentText}
                onChange={(e) => setDocumentText(e.target.value)}
                placeholder="Example: Private Mount Batur Sunrise Trekking from Ubud/Canggu. Pickup 01:30, start hike 03:30, sunrise & breakfast at 06:00. Offer base package $65 + combo packages for Natural Hot Spring, Kintamani Cafe, Waterfall, Ubud Rafting, and ATV. Optional extended itinerary: Monkey Forest $15."
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-3 text-sm text-[#15231C] placeholder:text-[#64756B]/55 focus:bg-white focus:border-[#163326] focus:outline-none transition-colors leading-relaxed"
              />
            </div>

            <div className="border-t border-[#EFE8DC]" />

            {/* 3. Screenshots Upload / Clipboard Paste */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#15231C] inline-flex items-center gap-1.5">
                    <ImagePlus className="h-4 w-4 text-[#163326]" />
                    Screenshots or Brochure Photos{' '}
                    <span className="text-xs font-normal text-[#64756B]">
                      (optional, up to {MAX_SCREENSHOT_PANELS} panels — tall pages auto-slice)
                    </span>
                  </h3>
                  <p className="text-xs text-[#64756B] mt-0.5">
                    Upload screenshots of a listing, pricing table, or brochure — or press <kbd className="px-1.5 py-0.5 rounded bg-[#FAF7F2] border border-[#E6DDD0] text-[10px] font-semibold">Ctrl/Cmd + V</kbd> anywhere to paste directly.
                  </p>
                </div>
                <input
                  ref={screenshotInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  onChange={handleScreenshotInputChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={screenshots.length >= MAX_SCREENSHOT_PANELS}
                  onClick={() => screenshotInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] text-xs font-semibold text-[#15231C] disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Add Screenshot
                </button>
              </div>

              {screenshots.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {screenshots.map((shot) => (
                    <div
                      key={shot.id}
                      className="relative group rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] overflow-hidden aspect-[4/3]"
                    >
                      <img
                        src={shot.previewUrl}
                        alt={shot.name}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[10px] px-2 py-0.5 truncate">
                        {shot.name}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${shot.name}`}
                        onClick={() =>
                          setScreenshots((prev) => prev.filter((s) => s.id !== shot.id))
                        }
                        className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/70 hover:bg-red-600 text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => screenshotInputRef.current?.click()}
                  className="w-full py-6 px-4 rounded-[10px] border border-dashed border-[#D8CEC0] bg-[#FAF7F2]/50 hover:bg-[#FAF7F2] text-center transition-colors cursor-pointer"
                >
                  <ImagePlus className="h-5 w-5 text-[#64756B] mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-[#15231C]">
                    Click to upload screenshots or paste from clipboard
                  </p>
                  <p className="text-[11px] text-[#64756B] mt-0.5">
                    PNG, JPG, or WebP — great for GetYourGuide, Viator, Klook, or supplier price sheets
                  </p>
                </button>
              )}
            </div>
          </div>

          {/* Right Sidebar: Defaults & Generate Trigger */}
          <div className="xl:col-span-4 bg-white border border-[#E6DDD0] rounded-[12px] p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-sm font-bold text-[#15231C]">Suggestion Settings</h2>
              <p className="text-xs text-[#64756B] mt-0.5">
                Guide how the AI structures pricing, packages, and optional extras.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#15231C]">
                Extra Instructions for AI <span className="font-normal text-[#64756B]">(optional)</span>
              </label>
              <textarea
                rows={3}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="e.g. Target luxury couples, keep itinerary to 5 stops, add Hot Spring ($25) as Extended Itinerary..."
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3 py-2 text-xs text-[#15231C] placeholder:text-[#64756B]/55 focus:bg-white focus:border-[#163326] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#15231C]">
                Fallback Starting Price (USD)
              </label>
              <input
                type="text"
                value={fallbackPrice}
                onChange={(e) => setFallbackPrice(e.target.value)}
                placeholder="65 or 4-99: 65, 3: 75, 2: 85, 1: 120"
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3 py-2 text-xs text-[#15231C] tabular-nums focus:bg-white focus:border-[#163326] focus:outline-none"
              />
            </div>

            <div className="space-y-2.5 pt-1 text-xs text-[#15231C]">
              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoGroupTiers}
                  onChange={(e) => setAutoGroupTiers(e.target.checked)}
                  className="mt-0.5 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
                />
                <span>Auto-generate 4-tier private group pricing (4–99, 3, 2, 1 pax)</span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeAddonPackages}
                  onChange={(e) => setIncludeAddonPackages(e.target.checked)}
                  className="mt-0.5 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
                />
                <span>Suggest combo packages when optional activities are mentioned</span>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs pt-1">
              <span className="font-semibold text-[#15231C]">Default Tour Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'published' | 'draft')}
                className="rounded-[6px] border border-[#E6DDD0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none cursor-pointer"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </div>

            <div className="pt-3 border-t border-[#EFE8DC] space-y-2.5">
              <button
                type="button"
                disabled={busyAction !== null || !hasAnySource}
                onClick={handleGenerateSuggestion}
                className="w-full py-3 px-4 rounded-[10px] bg-[#163326] hover:bg-[#1E4433] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
              >
                {busyAction === 'suggest' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {busyAction === 'suggest'
                  ? 'Analyzing Source & Suggesting Tour...'
                  : 'Generate AI Suggestion'}
              </button>

              {documentText.trim() && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleParseLocallyToReview}
                  className="w-full py-2.5 px-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] text-[#15231C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Parse Document Locally (No AI)
                </button>
              )}
            </div>
          </div>
        </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* STEP 2: REVIEW, EDIT OR REVISE WITH AI, AND APPROVE PROPOSAL      */}
      {/* ================================================================= */}
      {step === 'review' && draft && (
        <div className="space-y-6">
          {/* AI Quick Revision Bar */}
          <div className="bg-[#FAF7F2] border border-[#E6DDD0] rounded-[12px] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#163326]">
                  Review AI Proposal — Edit Directly or Ask AI to Revise
                </h2>
                <p className="text-xs text-[#5A6760] mt-0.5 tabular-nums">
                  {draft.packages.length} package{draft.packages.length === 1 ? '' : 's'} ·{' '}
                  {draft.highlights.length} highlights ·{' '}
                  {draft.whatToExpect.length} What to Expect ·{' '}
                  {(draft.customAddOns || []).length} Extended Itinerary · From ${startingPrice}
                </p>
              </div>
              <button
                type="button"
                onClick={handleApproveAndBuildJson}
                className="px-5 py-2.5 rounded-[10px] bg-[#E85D1A] hover:bg-[#D14E10] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                Approve &amp; Create Exact JSON
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                ref={reviewScreenshotInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={handleScreenshotInputChange}
                className="hidden"
              />
              <input
                type="text"
                value={refinementInput}
                onChange={(e) => setRefinementInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    (refinementInput.trim() || screenshots.length > 0) &&
                    busyAction === null
                  ) {
                    e.preventDefault();
                    void handleRefineDraftWithAI();
                  }
                }}
                placeholder="Ask AI to tweak anything or attach/paste an options screenshot (e.g. 'Extract all 3 package options & prices from screenshot')"
                className="flex-1 rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2.5 text-xs sm:text-sm text-[#15231C] placeholder:text-[#8E9B94] focus:border-[#163326] focus:outline-none"
              />
              <button
                type="button"
                disabled={busyAction !== null || screenshots.length >= MAX_SCREENSHOT_PANELS}
                onClick={() => reviewScreenshotInputRef.current?.click()}
                title="Attach a screenshot (or paste with Ctrl/Cmd+V)"
                className="px-3 py-2.5 rounded-[8px] border border-[#D8CEC0] bg-white hover:bg-[#F3EDE2] text-[#15231C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ImagePlus className="h-3.5 w-3.5 text-[#163326]" />
                {screenshots.length > 0 ? `Screenshots (${screenshots.length})` : 'Add Screenshot'}
              </button>
              <button
                type="button"
                disabled={
                  busyAction !== null || (!refinementInput.trim() && screenshots.length === 0)
                }
                onClick={handleRefineDraftWithAI}
                className="px-4 py-2.5 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {busyAction === 'refine' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {busyAction === 'refine' ? 'Revising...' : 'Ask AI to Revise'}
              </button>
            </div>

            {screenshots.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-medium text-[#5A6760]">
                  Included in AI revision:
                </span>
                {screenshots.map((shot) => (
                  <div
                    key={shot.id}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-[8px] border border-[#E6DDD0] bg-white"
                  >
                    <img
                      src={shot.previewUrl}
                      alt={shot.name}
                      className="h-6 w-8 rounded-[4px] object-cover border border-[#E6DDD0]"
                    />
                    <span className="text-[11px] text-[#15231C] max-w-[120px] truncate">
                      {shot.name}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${shot.name}`}
                      onClick={() =>
                        setScreenshots((prev) => prev.filter((s) => s.id !== shot.id))
                      }
                      className="text-[#8E9B94] hover:text-red-600 transition-colors cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Core Tour Overview Card */}
          <div className="bg-white border border-[#E6DDD0] rounded-[12px] p-5 sm:p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#163326]">1. Core Tour Details</h3>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5 space-y-1">
                <label className="text-xs font-semibold text-[#5A6760] block">Tour Title</label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => updateDraft((p) => ({ ...p, title: e.target.value }))}
                  className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none"
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-[#5A6760] block">Location</label>
                <input
                  type="text"
                  value={draft.location}
                  onChange={(e) => updateDraft((p) => ({ ...p, location: e.target.value }))}
                  className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                />
              </div>
              <div className="md:col-span-1 space-y-1">
                <label className="text-xs font-semibold text-[#5A6760] block">Duration</label>
                <input
                  type="text"
                  value={draft.duration}
                  onChange={(e) => updateDraft((p) => ({ ...p, duration: e.target.value }))}
                  className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-[#5A6760] block">Pickup Times</label>
                <input
                  type="text"
                  value={(draft.timeSlots || []).join(', ')}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      timeSlots: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  placeholder="01:30, 02:30"
                  className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-sm text-[#15231C] tabular-nums focus:border-[#163326] focus:outline-none"
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-[#5A6760] block">Languages</label>
                <input
                  type="text"
                  value={(draft.languages || []).join(', ')}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      languages: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  placeholder="English"
                  className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#5A6760] block">
                  Tour Overview Description
                </label>
                <textarea
                  rows={6}
                  value={draft.description}
                  onChange={(e) => updateDraft((p) => ({ ...p, description: e.target.value }))}
                  className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-xs sm:text-sm text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#5A6760] block">
                  Highlights <span className="font-normal text-[#8E9B94]">(one per line)</span>
                </label>
                <textarea
                  rows={6}
                  value={(draft.highlights || []).join('\n')}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      highlights: e.target.value.split('\n'),
                    }))
                  }
                  className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-xs sm:text-sm text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Packages, Pricing Tiers, Itinerary & Inclusions Card */}
          <div className="bg-white border border-[#E6DDD0] rounded-[12px] overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#FAF7F2]/70 border-b border-[#E6DDD0] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#163326]">
                  2. Packages, Itinerary &amp; Inclusions ({draft.packages.length})
                </h3>
                <p className="text-xs text-[#64756B] mt-0.5">
                  Select a package tab below to review or edit its pricing tiers, stops, inclusions, exclusions, and packing list.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddPackage}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Package
              </button>
            </div>

            {/* Package Tabs */}
            <div className="px-5 sm:px-6 pt-3 pb-2 border-b border-[#EFE8DC] flex items-center gap-2 overflow-x-auto">
              {draft.packages.map((pkg, idx) => (
                <div
                  key={pkg.id || idx}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[8px] border text-xs font-semibold transition-colors shrink-0',
                    idx === activePkgIndex
                      ? 'bg-[#163326] text-white border-[#163326]'
                      : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0] hover:border-[#163326]'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setActivePkgIndex(idx)}
                    className="px-3 py-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {idx + 1}. {pkg.name || `Package ${idx + 1}`}
                  </button>
                  {draft.packages.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${pkg.name}`}
                      onClick={() => handleRemovePackage(idx)}
                      className={cn(
                        'pr-2 py-1.5 transition-colors cursor-pointer',
                        idx === activePkgIndex
                          ? 'text-white/75 hover:text-white'
                          : 'text-[#64756B] hover:text-red-600'
                      )}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {activePkg && (
              <div className="p-5 sm:p-6 space-y-6">
                {draft.packages.length > 1 && (
                  <PackageSectionCopyBar
                    packages={draft.packages}
                    currentIndex={activePkgIndex}
                    compact
                    onApplyPackages={(nextPackages) =>
                      updateDraft((prev) => ({
                        ...prev,
                        packages: nextPackages,
                      }))
                    }
                  />
                )}

                {/* Package Name & Summary */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#5A6760] block">
                      Package Name
                    </label>
                    <input
                      type="text"
                      value={activePkg.name}
                      onChange={(e) =>
                        updateActivePackage((pkg) => ({ ...pkg, name: e.target.value }))
                      }
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#5A6760] block">
                      Package Short Summary
                    </label>
                    <input
                      type="text"
                      value={activePkg.details}
                      onChange={(e) =>
                        updateActivePackage((pkg) => ({
                          ...pkg,
                          details: e.target.value,
                          description: e.target.value,
                        }))
                      }
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Pricing Tiers */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#163326]">
                      Group Pricing Tiers (USD)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateActivePackage((pkg) => ({
                          ...pkg,
                          tiers: [
                            ...pkg.tiers,
                            {
                              minParticipants: 1,
                              maxParticipants: 1,
                              adultPrice: 65,
                              childPrice: 65,
                            },
                          ],
                        }))
                      }
                      className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Add Tier
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {activePkg.tiers.map((tier, tIdx) => (
                      <div
                        key={tIdx}
                        className="p-3 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#5A6760]">
                            Pax Range
                          </span>
                          {activePkg.tiers.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePackage((pkg) => ({
                                  ...pkg,
                                  tiers: pkg.tiers.filter((_, i) => i !== tIdx),
                                }))
                              }
                              className="text-[#8E9B94] hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            min={1}
                            value={tier.minParticipants}
                            onChange={(e) =>
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                tiers: pkg.tiers.map((t, i) =>
                                  i === tIdx
                                    ? { ...t, minParticipants: Number(e.target.value) || 1 }
                                    : t
                                ),
                              }))
                            }
                            aria-label="Min participants"
                            className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2 py-1 text-xs font-semibold tabular-nums"
                          />
                          <input
                            type="number"
                            min={1}
                            value={tier.maxParticipants}
                            onChange={(e) =>
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                tiers: pkg.tiers.map((t, i) =>
                                  i === tIdx
                                    ? { ...t, maxParticipants: Number(e.target.value) || 1 }
                                    : t
                                ),
                              }))
                            }
                            aria-label="Max participants"
                            className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2 py-1 text-xs font-semibold tabular-nums"
                          />
                        </div>
                        <div>
                          <span className="text-[11px] font-semibold text-[#5A6760] block mb-1">
                            Price / Guest ($)
                          </span>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={tier.adultPrice}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                tiers: pkg.tiers.map((t, i) =>
                                  i === tIdx
                                    ? { ...t, adultPrice: val, childPrice: val }
                                    : t
                                ),
                              }));
                            }}
                            className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1.5 text-xs font-bold text-[#E85D1A] tabular-nums"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Package Itinerary Steps */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#163326]">
                      Itinerary Steps ({activePkg.itinerary.length})
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateActivePackage((pkg) => ({
                          ...pkg,
                          itinerary: [
                            ...pkg.itinerary,
                            {
                              id: makeFactoryId('step', pkg.itinerary.length + 1),
                              day: pkg.itinerary.length + 1,
                              stepNumber: pkg.itinerary.length + 1,
                              time: '',
                              image: '',
                              title: '',
                              description: '',
                              locationNote: '',
                            },
                          ],
                        }))
                      }
                      className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Add Stop
                    </button>
                  </div>

                  <div className="divide-y divide-[#EFE8DC] border border-[#E6DDD0] rounded-[10px] overflow-hidden">
                    {activePkg.itinerary.map((itStep, sIdx) => (
                      <div
                        key={itStep.id || sIdx}
                        className="p-3 bg-white grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start"
                      >
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            value={itStep.time}
                            onChange={(e) =>
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                itinerary: pkg.itinerary.map((st, i) =>
                                  i === sIdx ? { ...st, time: e.target.value } : st
                                ),
                              }))
                            }
                            placeholder="01.30"
                            className="w-full rounded-[6px] border border-[#D8CEC0] px-2.5 py-1.5 text-xs font-semibold tabular-nums text-[#15231C]"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <input
                            type="text"
                            value={itStep.title}
                            onChange={(e) =>
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                itinerary: pkg.itinerary.map((st, i) =>
                                  i === sIdx ? { ...st, title: e.target.value } : st
                                ),
                              }))
                            }
                            placeholder="Stop title"
                            className="w-full rounded-[6px] border border-[#D8CEC0] px-2.5 py-1.5 text-xs font-semibold text-[#15231C]"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <input
                            type="text"
                            value={itStep.description}
                            onChange={(e) =>
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                itinerary: pkg.itinerary.map((st, i) =>
                                  i === sIdx ? { ...st, description: e.target.value } : st
                                ),
                              }))
                            }
                            placeholder="Optional short note"
                            className="w-full rounded-[6px] border border-[#D8CEC0] px-2.5 py-1.5 text-xs text-[#5A6760]"
                          />
                        </div>
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                itinerary: pkg.itinerary.filter((_, i) => i !== sIdx),
                              }))
                            }
                            className="p-1.5 rounded-[6px] text-[#8E9B94] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Remove stop"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Inclusions & Exclusions */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#163326] block">
                      Inclusions <span className="font-normal text-[#8E9B94]">(one per line)</span>
                    </label>
                    <textarea
                      rows={6}
                      value={(activePkg.inclusions || []).join('\n')}
                      onChange={(e) =>
                        updateActivePackage((pkg) => ({
                          ...pkg,
                          inclusions: e.target.value.split('\n'),
                        }))
                      }
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-xs text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#163326] block">
                      Exclusions <span className="font-normal text-[#8E9B94]">(one per line)</span>
                    </label>
                    <textarea
                      rows={6}
                      value={(activePkg.exclusions || []).join('\n')}
                      onChange={(e) =>
                        updateActivePackage((pkg) => ({
                          ...pkg,
                          exclusions: e.target.value.split('\n'),
                        }))
                      }
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-xs text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Pickup / Meeting Point & Package Policies */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-[#EFE8DC]">
                  <div className="lg:col-span-4 space-y-1">
                    <label className="text-xs font-bold text-[#163326] block">
                      Pickup / Meeting Type
                    </label>
                    <select
                      value={activePkg.meetingPointType || 'Pick up Location'}
                      onChange={(e) =>
                        updateActivePackage((pkg) => ({
                          ...pkg,
                          meetingPointType:
                            e.target.value === 'Meeting Point'
                              ? 'Meeting Point'
                              : 'Pick up Location',
                        }))
                      }
                      className="w-full rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2 text-xs font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none"
                    >
                      <option value="Pick up Location">Pick up Location</option>
                      <option value="Meeting Point">Meeting Point</option>
                    </select>
                  </div>
                  <div className="lg:col-span-8 space-y-1">
                    <label className="text-xs font-bold text-[#163326] block">
                      Pickup Areas / Meeting Point Details
                    </label>
                    <input
                      type="text"
                      value={activePkg.meetingPoint || ''}
                      onChange={(e) =>
                        updateActivePackage((pkg) => ({ ...pkg, meetingPoint: e.target.value }))
                      }
                      placeholder="e.g. Hotel pickup in Ubud, Canggu, Seminyak, Kuta, Sanur, Nusa Dua"
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-xs text-[#15231C] focus:border-[#163326] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Package Important Info & What to Wear / Bring */}
                <div className="space-y-4 pt-2 border-t border-[#EFE8DC]">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#163326] block">
                      Important Info, Restrictions &amp; Cancellation Policy
                    </label>
                    <textarea
                      rows={5}
                      value={activePkg.importantInfo || ''}
                      onChange={(e) =>
                        updateActivePackage((pkg) => ({ ...pkg, importantInfo: e.target.value }))
                      }
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2 text-xs text-[#15231C] leading-relaxed focus:border-[#163326] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#163326]">
                        Info Checklists ({(activePkg.importantInfoSections || []).length} — What to Wear / What to Bring)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          updateActivePackage((pkg) => ({
                            ...pkg,
                            importantInfoSections: [
                              ...(pkg.importantInfoSections || []),
                              { title: 'Know Before You Go', content: [] },
                            ],
                          }))
                        }
                        className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" /> Add Checklist
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(activePkg.importantInfoSections || []).map((sec, secIdx) => (
                        <div
                          key={secIdx}
                          className="p-3 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/40 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={sec.title}
                              onChange={(e) =>
                                updateActivePackage((pkg) => ({
                                  ...pkg,
                                  importantInfoSections: (pkg.importantInfoSections || []).map(
                                    (s, i) => (i === secIdx ? { ...s, title: e.target.value } : s)
                                  ),
                                }))
                              }
                              placeholder="Section title (e.g. What to Bring)"
                              className="flex-1 rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1 text-xs font-bold text-[#15231C]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePackage((pkg) => ({
                                  ...pkg,
                                  importantInfoSections: (pkg.importantInfoSections || []).filter(
                                    (_, i) => i !== secIdx
                                  ),
                                }))
                              }
                              className="p-1 text-[#8E9B94] hover:text-red-600 cursor-pointer"
                              title="Remove section"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <textarea
                            rows={4}
                            value={(sec.content || []).join('\n')}
                            onChange={(e) =>
                              updateActivePackage((pkg) => ({
                                ...pkg,
                                importantInfoSections: (pkg.importantInfoSections || []).map(
                                  (s, i) =>
                                    i === secIdx ? { ...s, content: e.target.value.split('\n') } : s
                                ),
                              }))
                            }
                            placeholder="One item per line"
                            className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1.5 text-xs text-[#15231C] leading-relaxed"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Extended Itinerary (Tour-Specific customAddOns) */}
          <div className="bg-white border border-[#E6DDD0] rounded-[12px] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#163326]">
                  3. Extended Itinerary (Optional Tour-Specific Extras)
                </h3>
                <p className="text-xs text-[#64756B] mt-0.5">
                  Maps directly to <code className="text-[11px]">customAddOns</code> in the JSON format. You can upload photos for these in the Tour Editor.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddCustomAddon}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] text-xs font-semibold text-[#15231C] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Extended Itinerary
              </button>
            </div>

            {(draft.customAddOns || []).length > 0 ? (
              <div className="space-y-2.5">
                {(draft.customAddOns || []).map((addon, idx) => (
                  <div
                    key={addon.id || idx}
                    className="p-3 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/40 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                  >
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        value={addon.name}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            customAddOns: (p.customAddOns || []).map((a, i) =>
                              i === idx ? { ...a, name: e.target.value } : a
                            ),
                          }))
                        }
                        placeholder="e.g. Natural Hot Spring"
                        className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#15231C]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={addon.price}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            customAddOns: (p.customAddOns || []).map((a, i) =>
                              i === idx ? { ...a, price: Number(e.target.value) || 0 } : a
                            ),
                          }))
                        }
                        placeholder="25"
                        className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1.5 text-xs font-bold text-[#E85D1A] tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <select
                        value={addon.unit}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            customAddOns: (p.customAddOns || []).map((a, i) =>
                              i === idx
                                ? {
                                    ...a,
                                    unit: e.target.value as TourJsonCustomAddOn['unit'],
                                  }
                                : a
                            ),
                          }))
                        }
                        className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2 py-1.5 text-xs text-[#15231C]"
                      >
                        <option value="per person">per person</option>
                        <option value="per booking">per booking</option>
                        <option value="per car">per car</option>
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        value={addon.description}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            customAddOns: (p.customAddOns || []).map((a, i) =>
                              i === idx ? { ...a, description: e.target.value } : a
                            ),
                          }))
                        }
                        placeholder="Short description"
                        className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1.5 text-xs text-[#5A6760]"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            customAddOns: (p.customAddOns || []).filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-1.5 rounded-[6px] text-[#8E9B94] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#64756B]">
                No tour-specific extended itinerary items yet. Click &ldquo;Add Extended Itinerary&rdquo; above if you want to include optional paid stops.
              </p>
            )}
          </div>

          {/* 4. What to Expect & FAQs */}
          <div className="bg-white border border-[#E6DDD0] rounded-[12px] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedSections((prev) => !prev)}
              className="w-full px-5 sm:px-6 py-4 flex items-center justify-between text-left hover:bg-[#FAF7F2]/60 transition-colors cursor-pointer"
            >
              <div>
                <h3 className="text-sm font-bold text-[#163326]">
                  4. What to Expect ({draft.whatToExpect.length}) &amp; FAQs ({draft.faqs.length})
                </h3>
                <p className="text-xs text-[#64756B] mt-0.5">
                  Review or edit the chronological journey story cards and frequently asked questions before compiling JSON.
                </p>
              </div>
              {showAdvancedSections ? (
                <ChevronUp className="h-4 w-4 text-[#5A6760] shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#5A6760] shrink-0" />
              )}
            </button>

            {showAdvancedSections && (
              <div className="px-5 sm:px-6 pb-6 pt-4 border-t border-[#EFE8DC] space-y-6">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#163326]">
                      What to Expect Story Cards ({draft.whatToExpect.length})
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          whatToExpect: [
                            ...p.whatToExpect,
                            {
                              id: makeFactoryId('wte', p.whatToExpect.length + 1),
                              image: '',
                              title: '',
                              description: '',
                            },
                          ],
                        }))
                      }
                      className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Add Card
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {draft.whatToExpect.map((wte, idx) => (
                      <div
                        key={wte.id || idx}
                        className="p-3 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/40 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={wte.title}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                whatToExpect: p.whatToExpect.map((item, i) =>
                                  i === idx ? { ...item, title: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="Journey step title"
                            className="flex-1 rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1 text-xs font-bold text-[#15231C]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((p) => ({
                                ...p,
                                whatToExpect: p.whatToExpect.filter((_, i) => i !== idx),
                              }))
                            }
                            className="p-1 text-[#8E9B94] hover:text-red-600 cursor-pointer"
                            title="Remove card"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={wte.description}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              whatToExpect: p.whatToExpect.map((item, i) =>
                                i === idx ? { ...item, description: e.target.value } : item
                              ),
                            }))
                          }
                          placeholder="Short description"
                          className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1 text-xs text-[#5A6760]"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* FAQs Editor */}
                <div className="space-y-2.5 pt-4 border-t border-[#EFE8DC]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#163326]">
                      Frequently Asked Questions ({draft.faqs.length})
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          faqs: [...(p.faqs || []), { question: '', answer: '' }],
                        }))
                      }
                      className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Add FAQ
                    </button>
                  </div>
                  {draft.faqs.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {draft.faqs.map((faq, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/40 space-y-1.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={faq.question}
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  faqs: p.faqs.map((f, i) =>
                                    i === idx ? { ...f, question: e.target.value } : f
                                  ),
                                }))
                              }
                              placeholder="Guest question"
                              className="flex-1 rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1 text-xs font-bold text-[#15231C]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft((p) => ({
                                  ...p,
                                  faqs: p.faqs.filter((_, i) => i !== idx),
                                }))
                              }
                              className="p-1 text-[#8E9B94] hover:text-red-600 cursor-pointer"
                              title="Remove FAQ"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={faq.answer}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                faqs: p.faqs.map((f, i) =>
                                  i === idx ? { ...f, answer: e.target.value } : f
                                ),
                              }))
                            }
                            placeholder="Clear answer"
                            className="w-full rounded-[6px] border border-[#D8CEC0] bg-white px-2.5 py-1 text-xs text-[#5A6760]"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#64756B]">
                      No FAQs added yet. Click &ldquo;Add FAQ&rdquo; or ask AI above to suggest FAQs.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sticky-Feel Bottom Approval Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStep('source')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] border border-[#E6DDD0] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#15231C] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Source
            </button>

            <button
              type="button"
              onClick={handleApproveAndBuildJson}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-[10px] bg-[#E85D1A] hover:bg-[#D14E10] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              Approve &amp; Create Exact JSON
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* STEP 3: EXACT JSON FORMAT + PREVIEW ON TOUR EDITOR & PUBLISH      */}
      {/* ================================================================= */}
      {step === 'export' && (
        <div className="space-y-5">
          {/* Primary Preview & Editor Action Card */}
          <div className="bg-white border border-[#E6DDD0] rounded-[12px] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#163326]">
                  {parsedFinalJson.data?.title || 'Exact Tour JSON Ready'}
                </h2>
                <p className="text-xs text-[#64756B] mt-1 tabular-nums">
                  {parsedFinalJson.valid && parsedFinalJson.data
                    ? `Schema verified · ${parsedFinalJson.data.packages.length} packages · ${parsedFinalJson.data.highlights.length} highlights · ${(parsedFinalJson.data.packages[0]?.itinerary || []).length} itinerary stops · Starting $${startingPrice}`
                    : `JSON syntax error: ${parsedFinalJson.error}`}
                </p>
                {urlSourceMeta?.url && (
                  <p className="text-[11px] text-[#64756B] mt-1 truncate max-w-xl">
                    Source URL: <span className="font-medium text-[#15231C]">{urlSourceMeta.url}</span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {onPreviewInEditor ? (
                  <button
                    type="button"
                    disabled={!parsedFinalJson.valid || busyAction !== null}
                    onClick={() => {
                      if (!parsedFinalJson.data) return;
                      onPreviewInEditor(parsedFinalJson.data, {
                        mode:
                          sourceTab === 'clone'
                            ? initialSourceMode
                            : 'new',
                        sourceTitle: activeCloneSource?.title,
                      });
                    }}
                    className="px-5 py-2.5 rounded-[10px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    <ExternalLink className="h-4 w-4" />
                    Preview on Tour Editor
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!parsedFinalJson.valid || busyAction !== null}
                    onClick={handleImportAndRefine}
                    className="px-5 py-2.5 rounded-[10px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    {busyAction === 'import-edit' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ExternalLink className="h-4 w-4" />
                    )}
                    {busyAction === 'import-edit'
                      ? 'Importing & Opening Editor...'
                      : 'Import as New Tour & Refine in Editor'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!parsedFinalJson.valid || busyAction !== null}
                  onClick={handleDownloadJson}
                  className="px-4 py-2.5 rounded-[10px] border border-[#D8CEC0] bg-white hover:bg-[#FAF7F2] text-[#15231C] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .json
                </button>

                {!embedded && onImportTourJson && (
                  <button
                    type="button"
                    disabled={!parsedFinalJson.valid || busyAction !== null}
                    onClick={handleImportOnly}
                    className="px-4 py-2.5 rounded-[10px] bg-[#E85D1A] hover:bg-[#D14E10] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    {busyAction === 'import' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Import Directly
                  </button>
                )}

                {!onPreviewInEditor && onOpenInEditor && (
                  <button
                    type="button"
                    disabled={!parsedFinalJson.valid || busyAction !== null}
                    onClick={() =>
                      parsedFinalJson.data && onOpenInEditor(parsedFinalJson.data)
                    }
                    className="px-4 py-2.5 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] text-[#15231C] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    Open Unsaved Draft
                  </button>
                )}
              </div>
            </div>

            {/* Visual Content Preview Grid (Description, Highlights, Itinerary) */}
            {parsedFinalJson.valid && parsedFinalJson.data && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
                <div className="lg:col-span-7 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2]/60 p-4 space-y-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64756B]">
                      Description Preview
                    </p>
                    <p className="text-xs text-[#15231C] mt-1 leading-relaxed whitespace-pre-line line-clamp-5">
                      {parsedFinalJson.data.description || 'No description generated.'}
                    </p>
                  </div>
                  {parsedFinalJson.data.highlights.length > 0 && (
                    <div className="pt-2 border-t border-[#E6DDD0]">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64756B] mb-1.5">
                        Highlights ({parsedFinalJson.data.highlights.length})
                      </p>
                      <ul className="space-y-1 text-xs text-[#15231C]">
                        {parsedFinalJson.data.highlights.slice(0, 5).map((hl, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <Check className="h-3.5 w-3.5 text-[#1F5E3B] shrink-0 mt-0.5" />
                            <span>{hl}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2]/60 p-4 space-y-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64756B]">
                    Itinerary Preview ({parsedFinalJson.data.packages[0]?.name || 'Primary Package'})
                  </p>
                  {(parsedFinalJson.data.packages[0]?.itinerary || []).length > 0 ? (
                    <ol className="space-y-2 text-xs">
                      {(parsedFinalJson.data.packages[0]?.itinerary || []).slice(0, 6).map((stepItem, idx) => (
                        <li key={stepItem.id || idx} className="flex items-start gap-2">
                          <span className="font-semibold text-[#163326] tabular-nums shrink-0 w-10">
                            {stepItem.time || `#${idx + 1}`}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#15231C] truncate">{stepItem.title}</p>
                            {stepItem.description && (
                              <p className="text-[11px] text-[#64756B] line-clamp-1">{stepItem.description}</p>
                            )}
                          </div>
                        </li>
                      ))}
                      {(parsedFinalJson.data.packages[0]?.itinerary || []).length > 6 && (
                        <li className="text-[11px] text-[#64756B]">
                          + {(parsedFinalJson.data.packages[0]?.itinerary || []).length - 6} more stops in JSON &amp; Tour Editor
                        </li>
                      )}
                    </ol>
                  ) : (
                    <p className="text-xs text-[#64756B]">No itinerary stops found.</p>
                  )}
                </div>
              </div>
            )}

            {/* Quick Follow-Up AI Tweak Bar right on Step 3 */}
            {draft && (
              <div className="rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] p-3.5 space-y-2">
                <label className="text-xs font-semibold text-[#15231C] block">
                  Need another quick AI tweak before previewing in the Tour Editor?
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={refinementInput}
                    onChange={(e) => setRefinementInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && refinementInput.trim() && busyAction === null) {
                        e.preventDefault();
                        void handleRefineDraftWithAI();
                      }
                    }}
                    placeholder="e.g. Make the tone warmer, add a coffee plantation stop at 11:30, shorten highlights..."
                    className="flex-1 rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2 text-xs text-[#15231C] placeholder:text-[#64756B]/55 focus:border-[#163326] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null || !refinementInput.trim()}
                    onClick={handleRefineDraftWithAI}
                    className="px-4 py-2 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    {busyAction === 'refine' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    {busyAction === 'refine' ? 'Updating JSON...' : 'Update JSON'}
                  </button>
                </div>
              </div>
            )}

            {/* JSON Code Viewer */}
            <div className="border border-[#E6DDD0] rounded-[10px] overflow-hidden">
              <div className="px-4 py-2.5 bg-[#FAF7F2] border-b border-[#E6DDD0] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowRawJson((prev) => !prev)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[#15231C] cursor-pointer"
                >
                  <Code2 className="h-3.5 w-3.5 text-[#163326]" />
                  <span>Generated Tour JSON</span>
                  <span className="text-[#8E9B94] font-normal">
                    ({parsedFinalJson.valid ? 'Valid JSON' : 'Syntax Error'})
                  </span>
                  {showRawJson ? (
                    <ChevronUp className="h-3.5 w-3.5 text-[#64756B]" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-[#64756B]" />
                  )}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#15231C] transition-colors cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    disabled={!parsedFinalJson.valid}
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#15231C] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    Download .json
                  </button>
                </div>
              </div>

              {showRawJson && (
                <textarea
                  rows={18}
                  value={finalJsonText}
                  onChange={(e) => setFinalJsonText(e.target.value)}
                  spellCheck={false}
                  className="w-full bg-[#121D18] text-[#E6F1EC] font-mono text-xs p-4 leading-relaxed focus:outline-none"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setStep('review')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] border border-[#E6DDD0] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#15231C] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Edit Proposal Fields
              </button>

              <button
                type="button"
                onClick={handleStartOver}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64756B] hover:text-[#15231C] transition-colors cursor-pointer"
              >
                <FileJson className="h-3.5 w-3.5" />
                Start Over
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
