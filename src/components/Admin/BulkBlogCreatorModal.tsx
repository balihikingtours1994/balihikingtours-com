import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileStack,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { addDoc, collection, db, getDocs } from '../../lib/convexDb';
import { sanitizeRichHtml } from '../../lib/htmlSanitizer';
import { auth } from '../../lib/convexAuth';
import {
  AI_PROVIDER_MAP,
  type AiProviderPreference,
  type AiProvidersStatusResponse,
} from '../../lib/aiProviders';
import {
  findSimilarExistingPost,
  type ExistingBlogSummary,
} from '../../lib/blogTopicMatcher';
import {
  generateBulkBlogPosts,
  suggestFreshBlogTopics,
  type BulkBlogDraftItem,
  type SuggestedBlogTopicItem,
} from '../../services/geminiService';
import { cn } from '../../lib/utils';

export const BLOG_STYLE_OPTIONS = [
  'Journal',
  'Listicle',
  'Travel Guide',
  'Tips & Advice',
  "Do's and Don'ts",
  'Itinerary',
  'Local Culture & Heritage',
  'Food & Dining',
  'Packing & Prep',
  'Hidden Gems',
] as const;

interface EditableBulkBlogDraft extends BulkBlogDraftItem {
  draftId: string;
  selected: boolean;
  status: 'published' | 'draft';
  featuredImage: string;
  expanded?: boolean;
}

interface BulkBlogCreatorModalProps {
  existingPosts?: ExistingBlogSummary[];
  commSettings?: {
    aiAutoFallback?: boolean;
    aiProviders?: {
      id: string;
      enabled: boolean;
      priority: number;
      model: string;
    }[];
  } | null;
  onClose: () => void;
  openMediaGallery: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

function getYesterdayIso(): string {
  const now = new Date();
  const y = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  return y.toISOString().slice(0, 10);
}

function getDaysAgoIso(days: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days));
  return d.toISOString().slice(0, 10);
}

function randomDateInRange(startIso: string, endIso: string): string {
  const maxAllowed = new Date(`${getYesterdayIso()}T12:00:00.000Z`).getTime();
  const startMs = new Date(`${startIso || getDaysAgoIso(180)}T12:00:00.000Z`).getTime();
  const endMs = Math.min(
    new Date(`${endIso || getYesterdayIso()}T12:00:00.000Z`).getTime(),
    maxAllowed
  );
  const safeMin = Math.min(startMs, endMs);
  const rand = safeMin + Math.floor(Math.random() * (Math.max(endMs - safeMin, 0) + 1));
  return new Date(rand).toISOString().slice(0, 10);
}

export default function BulkBlogCreatorModal({
  existingPosts: propExistingPosts,
  commSettings,
  onClose,
  openMediaGallery,
}: BulkBlogCreatorModalProps) {
  const yesterdayIso = useMemo(() => getYesterdayIso(), []);
  const [count, setCount] = useState(3);
  const [selectedStyles, setSelectedStyles] = useState<string[]>([
    'Journal',
    'Listicle',
    'Travel Guide',
    'Tips & Advice',
    "Do's and Don'ts",
  ]);
  const [topicMode, setTopicMode] = useState<'random' | 'custom'>('random');
  const [customTopicsText, setCustomTopicsText] = useState('');
  const [dateStart, setDateStart] = useState(() => getDaysAgoIso(180));
  const [dateEnd, setDateEnd] = useState(() => getYesterdayIso());
  const [defaultStatus, setDefaultStatus] = useState<'published' | 'draft'>('published');
  const [defaultAuthor, setDefaultAuthor] = useState('__random__');
  const [customInstructions, setCustomInstructions] = useState('');
  const [aiProvider, setAiProvider] = useState<AiProviderPreference>('auto');
  const [providerStatus, setProviderStatus] = useState<AiProvidersStatusResponse | null>(null);

  // Existing blog posts audit & fresh topic ideation state
  const [loadedExistingPosts, setLoadedExistingPosts] = useState<ExistingBlogSummary[]>(
    propExistingPosts || []
  );
  const [showExistingList, setShowExistingList] = useState(false);
  const [existingSearch, setExistingSearch] = useState('');
  const [suggestingTopics, setSuggestingTopics] = useState(false);
  const [suggestedTopics, setSuggestedTopics] = useState<SuggestedBlogTopicItem[]>([]);

  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState<{
    current: number;
    total: number;
    style: string;
  } | null>(null);
  const stopRequestedRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<EditableBulkBlogDraft[]>([]);
  const [providerUsedLabel, setProviderUsedLabel] = useState<string | null>(null);

  useEffect(() => {
    if (Array.isArray(propExistingPosts) && propExistingPosts.length > 0) {
      setLoadedExistingPosts(propExistingPosts);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(collection(db, 'posts'));
        if (cancelled) return;
        const list: ExistingBlogSummary[] = snap.docs
          .map((d: any) => {
            const data = d.data() || {};
            return {
              id: d.id,
              title: String(data.title || '').trim(),
              slug: String(data.slug || '').trim(),
              category: String(data.category || '').trim(),
              tags: Array.isArray(data.tags) ? data.tags : [],
              status: String(data.status || 'published'),
            };
          })
          .filter((p) => Boolean(p.title));
        setLoadedExistingPosts(list);
      } catch {
        // Server will still query posts directly
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [propExistingPosts]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
        if (!token) return;
        const res = await fetch('/api/ai/providers', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as AiProvidersStatusResponse;
        if (!cancelled) setProviderStatus(data);
      } catch {
        // Non-blocking
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredExistingPosts = useMemo(() => {
    const q = existingSearch.trim().toLowerCase();
    if (!q) return loadedExistingPosts;
    return loadedExistingPosts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.slug || '').toLowerCase().includes(q)
    );
  }, [loadedExistingPosts, existingSearch]);

  const customTopicWarnings = useMemo(() => {
    if (topicMode !== 'custom') return [];
    const lines = customTopicsText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const warnings: Array<{ topic: string; existingTitle: string }> = [];
    for (const line of lines) {
      const hit = findSimilarExistingPost(line, loadedExistingPosts, 0.44);
      if (hit) {
        warnings.push({ topic: line, existingTitle: hit.match.title });
      }
    }
    return warnings;
  }, [topicMode, customTopicsText, loadedExistingPosts]);

  const handleSuggestFreshTopics = async () => {
    setSuggestingTopics(true);
    setError(null);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const res = await suggestFreshBlogTopics(
        {
          count: Math.max(6, count),
          styles: selectedStyles,
          excludeTopics: [
            ...loadedExistingPosts.map((p) => p.title),
            ...drafts.map((d) => d.title),
          ],
          focusArea: customInstructions.trim() || undefined,
          providerPreference: aiProvider,
        },
        token
      );
      setSuggestedTopics(res.topics || []);
      if (res.meta?.providerName) {
        setProviderUsedLabel(
          `${res.meta.providerName}${res.meta.modelUsed ? ` (${res.meta.modelUsed})` : ''}`
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Could not suggest fresh topics right now.');
    } finally {
      setSuggestingTopics(false);
    }
  };

  const addSuggestedTopicToCustom = (topic: string) => {
    setTopicMode('custom');
    setCustomTopicsText((prev) => {
      const existingLines = prev
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (existingLines.some((l) => l.toLowerCase() === topic.toLowerCase())) {
        return prev;
      }
      return [...existingLines, topic].join('\n');
    });
  };

  const useAllSuggestedTopics = () => {
    if (suggestedTopics.length === 0) return;
    setTopicMode('custom');
    setCustomTopicsText(suggestedTopics.map((t) => t.topic).join('\n'));
    setCount(Math.min(10, suggestedTopics.length));
  };

  const toggleStyle = (style: string) => {
    setSelectedStyles((prev) => {
      if (prev.includes(style)) {
        if (prev.length === 1) return prev; // Keep at least one selected
        return prev.filter((s) => s !== style);
      }
      return [...prev, style];
    });
  };

  const applyDatePreset = (daysBack: number) => {
    setDateStart(getDaysAgoIso(daysBack));
    setDateEnd(getYesterdayIso());
  };

  const activeSettingsSummary = useMemo(() => {
    if (providerStatus && providerStatus.activeChain.length > 0) {
      return providerStatus.activeChain
        .map((id) => {
          const item = providerStatus.providers.find((p) => p.id === id);
          const name = AI_PROVIDER_MAP[id]?.shortName || id;
          return item?.model ? `${name} (${item.model})` : name;
        })
        .join(' → ');
    }
    if (Array.isArray(commSettings?.aiProviders)) {
      const enabled = [...commSettings.aiProviders]
        .filter((p) => p.enabled)
        .sort((a, b) => (a.priority || 99) - (b.priority || 99));
      if (enabled.length > 0) {
        return enabled
          .map((p) => {
            const name = AI_PROVIDER_MAP[p.id as keyof typeof AI_PROVIDER_MAP]?.shortName || p.id;
            return p.model ? `${name} (${p.model})` : name;
          })
          .join(' → ');
      }
    }
    return '';
  }, [providerStatus, commSettings]);

  const handleStopGeneration = () => {
    stopRequestedRef.current = true;
  };

  const handleGenerate = async () => {
    stopRequestedRef.current = false;
    setGenerating(true);
    setError(null);
    setSuccessMsg(null);
    setDrafts([]);

    const customTopics = customTopicsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (topicMode === 'custom' && customTopics.length === 0) {
      setError('Enter at least one topic (one per line) or switch to Random Topics.');
      setGenerating(false);
      return;
    }

    const stylesPool = selectedStyles.length > 0 ? selectedStyles : [...BLOG_STYLE_OPTIONS];
    const shuffledStyles = [...stylesPool].sort(() => Math.random() - 0.5);
    const excludeTopics: string[] = loadedExistingPosts.map((p) => p.title).filter(Boolean);
    const excludeSlugs: string[] = loadedExistingPosts
      .map((p) => String(p.slug || '').trim())
      .filter(Boolean);
    let generatedCount = 0;

    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';

      for (let idx = 0; idx < count; idx++) {
        if (stopRequestedRef.current) break;

        const slotStyle = shuffledStyles[idx % shuffledStyles.length];
        const slotTopic =
          topicMode === 'custom' && customTopics.length > 0
            ? customTopics[idx % customTopics.length]
            : undefined;

        setGenProgress({ current: idx + 1, total: count, style: slotStyle });

        const res = await generateBulkBlogPosts(
          {
            count: 1,
            styles: [slotStyle],
            topicMode,
            customTopics: slotTopic ? [slotTopic] : [],
            excludeTopics,
            excludeSlugs,
            dateStart,
            dateEnd,
            defaultAuthor,
            customInstructions,
            providerPreference: aiProvider,
          },
          token
        );

        const batchPosts = res.posts || [];
        if (batchPosts.length > 0) {
          const newItems: EditableBulkBlogDraft[] = batchPosts.map((p, subIdx) => {
            excludeTopics.push(p.title);
            excludeSlugs.push(p.slug);
            return {
              ...p,
              draftId: `draft-${Date.now()}-${idx}-${subIdx}`,
              selected: true,
              status: defaultStatus,
              featuredImage: '',
              expanded: generatedCount === 0 && subIdx === 0,
            };
          });
          generatedCount += newItems.length;
          setDrafts((prev) =>
            [...prev, ...newItems].sort((a, b) => (a.publishedDate < b.publishedDate ? 1 : -1))
          );
        }

        if (res.meta?.providerName) {
          setProviderUsedLabel(
            `${res.meta.providerName}${res.meta.modelUsed ? ` (${res.meta.modelUsed})` : ''}`
          );
        }
      }

      if (stopRequestedRef.current && generatedCount > 0) {
        setSuccessMsg(
          `Stopped after generating ${generatedCount} of ${count} articles. You can review and save them below.`
        );
      }
    } catch (err: any) {
      const baseMsg = err?.message || 'Failed to generate bulk blog posts.';
      setError(
        generatedCount > 0
          ? `Generated ${generatedCount} of ${count} posts before an error occurred: ${baseMsg}`
          : baseMsg
      );
    } finally {
      setGenerating(false);
      setGenProgress(null);
      stopRequestedRef.current = false;
    }
  };

  const updateDraft = (draftId: string, patch: Partial<EditableBulkBlogDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.draftId === draftId ? { ...d, ...patch } : d)));
  };

  const removeDraft = (draftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.draftId !== draftId));
  };

  const randomizeDraftDates = () => {
    setDrafts((prev) =>
      prev.map((d) => ({
        ...d,
        publishedDate: randomDateInRange(dateStart, dateEnd),
      }))
    );
  };

  const selectedCount = drafts.filter((d) => d.selected).length;

  const handleSaveSelected = async () => {
    const toSave = drafts.filter((d) => d.selected);
    if (toSave.length === 0) return;

    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    try {
      let saved = 0;
      for (const item of toSave) {
        const safeDate =
          item.publishedDate && item.publishedDate <= yesterdayIso
            ? item.publishedDate
            : yesterdayIso;
        const isoTimestamp = `${safeDate}T09:00:00.000Z`;
        const cleanSlug =
          item.slug
            .toLowerCase()
            .replace(/[^\w\s-]/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-') || `bali-post-${Date.now()}`;

        await addDoc(collection(db, 'posts'), {
          title: item.title.trim(),
          slug: cleanSlug,
          category: item.category.trim() || item.style || 'Travel Guide',
          author: item.author.trim() || 'Editorial Team',
          status: item.status,
          featuredImage: item.featuredImage || '',
          tags: Array.isArray(item.tags) ? item.tags : [],
          excerpt: item.excerpt.trim(),
          content: item.content,
          seo: {
            title: item.seo?.title || item.title.trim(),
            description: item.seo?.description || item.excerpt.trim(),
          },
          publishedAt: item.status === 'published' ? isoTimestamp : null,
          createdAt: isoTimestamp,
          updatedAt: isoTimestamp,
        });
        saved += 1;
      }

      setSuccessMsg(`Saved ${saved} blog ${saved === 1 ? 'post' : 'posts'} to your Blog Library.`);
      setDrafts((prev) => prev.filter((d) => !d.selected));
    } catch (err: any) {
      setError(err?.message || 'Failed to save generated blog posts.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-6">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/55 backdrop-blur-sm"
      />
      <motion.div
        initial={{ scale: 0.97, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.97, opacity: 0, y: 12 }}
        className="relative w-full max-w-5xl max-h-[92vh] bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Bar */}
        <div className="px-6 py-4 bg-white border-b border-[#E6DDD0] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-[8px] bg-[#163326] text-[#FAF7F2] flex items-center justify-center shrink-0">
              <FileStack className="h-4 w-4 text-[#E6B87A]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#15231C]">
                Bulk AI Blog Creator
              </h3>
              <p className="text-xs text-[#5A6760]">
                Generate multiple styled articles with random past publish dates and topics, then review and publish in one batch.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-[8px] text-[#5A6760] hover:text-[#15231C] hover:bg-[#FAF7F2]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* Configuration Card */}
          <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Batch Size */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Number of Posts (1–10)</label>
                <div className="flex items-center gap-2">
                  {[2, 3, 5, 8].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCount(n)}
                      className={cn(
                        'px-3 py-2 rounded-[8px] border text-xs font-semibold transition-colors tabular-nums',
                        count === n
                          ? 'bg-[#163326] text-white border-[#163326]'
                          : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0] hover:border-[#163326]'
                      )}
                    >
                      {n}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={count}
                    onChange={(e) =>
                      setCount(Math.min(10, Math.max(1, Number(e.target.value) || 1)))
                    }
                    className="w-16 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-2.5 py-2 text-xs font-semibold text-center tabular-nums"
                  />
                </div>
              </div>

              {/* Default Status */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Default Save Status</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['published', 'draft'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setDefaultStatus(st)}
                      className={cn(
                        'py-2 rounded-[8px] border text-xs font-semibold capitalize transition-colors',
                        defaultStatus === st
                          ? 'bg-[#163326] text-white border-[#163326]'
                          : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0] hover:border-[#163326]'
                      )}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {/* AI Provider */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">
                  AI Provider (from Settings)
                </label>
                <select
                  value={aiProvider}
                  onChange={(e) => setAiProvider(e.target.value as AiProviderPreference)}
                  disabled={generating}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none"
                >
                  <option value="auto">
                    {activeSettingsSummary
                      ? `Auto — ${activeSettingsSummary}`
                      : 'Auto (Settings → Communication → AI Providers)'}
                  </option>
                  {(providerStatus?.providers || [])
                    .filter((p) => p.configured)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.model})
                      </option>
                    ))}
                </select>
                <p className="text-[11px] text-[#6B766E]">
                  Uses active providers &amp; models saved in Settings → Communication.
                </p>
              </div>
            </div>

            {/* Blog Style Selector */}
            <div className="space-y-2 pt-3 border-t border-[#EFE8DC]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#5A6760]">
                  Blog Styles ({selectedStyles.length} selected — randomly distributed across batch)
                </label>
                <button
                  type="button"
                  onClick={() => setSelectedStyles([...BLOG_STYLE_OPTIONS])}
                  className="text-[11px] font-semibold text-[#B86B1E] hover:underline"
                >
                  Select All Styles (Random Mix)
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {BLOG_STYLE_OPTIONS.map((style) => {
                  const active = selectedStyles.includes(style);
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => toggleStyle(style)}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border text-xs font-semibold transition-colors',
                        active
                          ? 'bg-[#163326] text-white border-[#163326]'
                          : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0] hover:border-[#163326]'
                      )}
                    >
                      {active && <Check className="h-3 w-3" />}
                      {style}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Random Date Range + Author */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-3 border-t border-[#EFE8DC]">
              <div className="lg:col-span-2 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#5A6760] inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-[#B86B1E]" /> Random Publish Date Window (Before Today)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: '30d', days: 30 },
                      { label: '90d', days: 90 },
                      { label: '6m', days: 180 },
                      { label: '1y', days: 365 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => applyDatePreset(p.days)}
                        className="px-2 py-0.5 rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] text-[11px] font-semibold text-[#15231C] hover:border-[#163326]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="date"
                    max={yesterdayIso}
                    value={dateStart}
                    onChange={(e) => setDateStart(e.target.value)}
                    className="rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#15231C]"
                  />
                  <input
                    type="date"
                    max={yesterdayIso}
                    value={dateEnd}
                    onChange={(e) => setDateEnd(e.target.value)}
                    className="rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#15231C]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#5A6760]">Author Assignment</label>
                <select
                  value={defaultAuthor}
                  onChange={(e) => setDefaultAuthor(e.target.value)}
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#15231C]"
                >
                  <option value="__random__">Random Local Editorial Authors</option>
                  <option value="Editorial Team">Editorial Team</option>
                  <option value="Made Wijaya">Made Wijaya</option>
                  <option value="Ni Luh Sari">Ni Luh Sari</option>
                  <option value="Putu Mahendra">Putu Mahendra</option>
                </select>
              </div>
            </div>

            {/* Existing Posts Audit & Fresh Non-Existent Topic Checker */}
            <div className="space-y-3 pt-3 border-t border-[#EFE8DC]">
              <div className="rounded-[8px] border border-[#163326]/15 bg-[#FAF7F2] px-3.5 py-2.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <ShieldCheck className="h-4 w-4 text-[#1F5E3B] shrink-0" />
                    <span className="font-semibold text-[#15231C]">
                      Duplicate Protection Active ({loadedExistingPosts.length} existing{' '}
                      {loadedExistingPosts.length === 1 ? 'post' : 'posts'} checked)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {loadedExistingPosts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowExistingList((prev) => !prev)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-[11px] font-semibold text-[#5A6760] hover:text-[#163326]"
                      >
                        {showExistingList ? (
                          <>
                            Hide Existing <ChevronUp className="h-3 w-3" />
                          </>
                        ) : (
                          <>
                            Check Existing Posts <ChevronDown className="h-3 w-3" />
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={suggestingTopics || generating}
                      onClick={handleSuggestFreshTopics}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] bg-[#163326] hover:bg-[#1E4433] text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                    >
                      {suggestingTopics ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Lightbulb className="h-3 w-3 text-[#E6B87A]" />
                      )}
                      {suggestingTopics ? 'Checking & Ideating...' : 'Suggest Unused Topics'}
                    </button>
                  </div>
                </div>

                {showExistingList && loadedExistingPosts.length > 0 && (
                  <div className="pt-2 border-t border-[#E6DDD0] space-y-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-[#8E9B94] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={existingSearch}
                        onChange={(e) => setExistingSearch(e.target.value)}
                        placeholder="Search existing blog posts..."
                        className="w-full rounded-[6px] border border-[#E6DDD0] bg-white pl-8 pr-3 py-1.5 text-xs text-[#15231C] focus:border-[#163326] outline-none"
                      />
                    </div>
                    <div className="max-h-36 overflow-y-auto divide-y divide-[#EFE8DC] rounded-[6px] border border-[#E6DDD0] bg-white">
                      {filteredExistingPosts.length > 0 ? (
                        filteredExistingPosts.map((post, idx) => (
                          <div
                            key={post.id || `${post.title}-${idx}`}
                            className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-medium text-[#15231C] truncate">{post.title}</span>
                            <span className="text-[#64756B] shrink-0">
                              {post.category || 'Blog'}
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="px-3 py-2 text-[11px] text-[#64756B]">
                          No existing posts match &ldquo;{existingSearch}&rdquo;.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {suggestedTopics.length > 0 && (
                  <div className="pt-2 border-t border-[#E6DDD0] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#163326]">
                        Verified Fresh Topics (Not in your existing blog library):
                      </span>
                      <button
                        type="button"
                        onClick={useAllSuggestedTopics}
                        className="text-[11px] font-semibold text-[#B86B1E] hover:underline"
                      >
                        Use All {suggestedTopics.length} Topics
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {suggestedTopics.map((item, idx) => (
                        <button
                          key={`${item.topic}-${idx}`}
                          type="button"
                          onClick={() => addSuggestedTopicToCustom(item.topic)}
                          className="text-left p-2.5 rounded-[6px] border border-[#E6DDD0] bg-white hover:border-[#163326] transition-colors flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#15231C] leading-snug">
                              {item.topic}
                            </p>
                            <p className="text-[11px] text-[#64756B] mt-0.5 line-clamp-2">
                              <span className="font-semibold text-[#B86B1E]">{item.style}</span> ·{' '}
                              {item.angle}
                            </p>
                          </div>
                          <Plus className="h-3.5 w-3.5 text-[#163326] shrink-0 mt-0.5" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Topic Mode */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#5A6760]">Topics</label>
                <div className="inline-flex items-center gap-1 p-1 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0]">
                  <button
                    type="button"
                    onClick={() => setTopicMode('random')}
                    className={cn(
                      'px-3 py-1 rounded-[6px] text-xs font-semibold transition-colors',
                      topicMode === 'random'
                        ? 'bg-[#163326] text-white'
                        : 'text-[#5A6760] hover:text-[#163326]'
                    )}
                  >
                    Random Unused Bali Topics
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopicMode('custom')}
                    className={cn(
                      'px-3 py-1 rounded-[6px] text-xs font-semibold transition-colors',
                      topicMode === 'custom'
                        ? 'bg-[#B86B1E] text-white'
                        : 'text-[#5A6760] hover:text-[#163326]'
                    )}
                  >
                    Custom Topics
                  </button>
                </div>
              </div>

              {topicMode === 'custom' && (
                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={customTopicsText}
                    onChange={(e) => setCustomTopicsText(e.target.value)}
                    placeholder={'Enter one topic per line, or click "Suggest Unused Topics" above to pick verified fresh ideas.'}
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] p-3 text-xs text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                  />
                  {customTopicWarnings.length > 0 && (
                    <div className="rounded-[8px] border border-amber-300 bg-amber-50 px-3 py-2 space-y-1">
                      {customTopicWarnings.map((w, idx) => (
                        <div
                          key={`${w.topic}-${idx}`}
                          className="flex items-start gap-2 text-[11px] text-amber-900"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            <strong>&ldquo;{w.topic}&rdquo;</strong> looks similar to existing post{' '}
                            <strong>&ldquo;{w.existingTitle}&rdquo;</strong>. Consider a fresher angle.
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <input
                type="text"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Optional editorial direction (e.g. focus on East Bali crafts, mention private driver comfort...)"
                className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2 text-xs text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
              />
            </div>

            {error && (
              <div className="rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {error}
              </div>
            )}
            {successMsg && (
              <div className="rounded-[8px] border border-[#163326]/20 bg-[#163326]/[0.06] px-3.5 py-2.5 text-xs font-semibold text-[#163326] flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {generating && genProgress && (
              <div className="rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#163326] inline-flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B86B1E]" />
                    Writing article {genProgress.current} of {genProgress.total} ({genProgress.style})...
                  </span>
                  <span className="font-semibold text-[#5A6760] tabular-nums">
                    {Math.round(((genProgress.current - 1) / genProgress.total) * 100)}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#E6DDD0] overflow-hidden">
                  <div
                    className="h-full bg-[#163326] transition-all duration-300"
                    style={{
                      width: `${Math.max(8, Math.round((genProgress.current / genProgress.total) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[#5A6760]">
                {providerUsedLabel
                  ? `Generated with ${providerUsedLabel}`
                  : 'Generates articles one-by-one so large batches stay fast and reliable.'}
              </span>
              <div className="flex items-center gap-2">
                {generating && (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#9E3B33] transition-colors"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" /> Stop
                  </button>
                )}
                <button
                  type="button"
                  disabled={generating}
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {generating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {genProgress
                        ? `Article ${genProgress.current}/${genProgress.total}...`
                        : `Generating ${count} Articles...`}
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-4 w-4" /> Generate {count} Blog Posts
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Generated Draft Queue */}
          {drafts.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-base font-semibold text-[#15231C]">
                    Review Queue ({selectedCount} of {drafts.length} selected)
                  </h4>
                  <p className="text-xs text-[#5A6760]">
                    Edit titles, dates, styles, or attach cover images from your Media Library before saving.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={randomizeDraftDates}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#15231C] hover:border-[#163326]"
                  >
                    <Shuffle className="h-3.5 w-3.5 text-[#B86B1E]" /> Re-Randomize Dates
                  </button>
                  <button
                    type="button"
                    disabled={saving || selectedCount === 0}
                    onClick={handleSaveSelected}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#B86B1E] hover:bg-[#9E5A17] text-white text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" /> Save {selectedCount} Selected Posts
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {drafts.map((draft) => (
                  <div
                    key={draft.draftId}
                    className={cn(
                      'bg-white rounded-[10px] border p-4 space-y-3 transition-colors',
                      draft.selected ? 'border-[#163326]/40' : 'border-[#E6DDD0] opacity-65'
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        onChange={(e) => updateDraft(draft.draftId, { selected: e.target.checked })}
                        className="mt-1.5 h-4 w-4 accent-[#163326] rounded"
                      />
                      <div className="flex-1 min-w-0 space-y-2.5">
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                          <div className="md:col-span-6">
                            <input
                              type="text"
                              value={draft.title}
                              onChange={(e) =>
                                updateDraft(draft.draftId, { title: e.target.value })
                              }
                              className="w-full rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-1.5 text-sm font-semibold text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <input
                              type="date"
                              max={yesterdayIso}
                              value={draft.publishedDate}
                              onChange={(e) =>
                                updateDraft(draft.draftId, { publishedDate: e.target.value })
                              }
                              className="w-full rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#15231C]"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <input
                              type="text"
                              value={draft.category}
                              onChange={(e) =>
                                updateDraft(draft.draftId, { category: e.target.value })
                              }
                              placeholder="Style / Category"
                              className="w-full rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#15231C]"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <select
                              value={draft.status}
                              onChange={(e) =>
                                updateDraft(draft.draftId, {
                                  status: e.target.value as 'published' | 'draft',
                                })
                              }
                              className="w-full rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold text-[#15231C]"
                            >
                              <option value="published">Published</option>
                              <option value="draft">Draft</option>
                            </select>
                          </div>
                        </div>

                        <p className="text-xs text-[#5A6760] line-clamp-2">{draft.excerpt}</p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                          <div className="flex flex-wrap items-center gap-3 text-[#5A6760]">
                            <span className="font-semibold text-[#B86B1E]">{draft.style}</span>
                            <span>·</span>
                            <span>By {draft.author}</span>
                            <span>·</span>
                            <span className="font-mono text-[11px]">/blog/{draft.slug}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                openMediaGallery((urls) => {
                                  if (urls?.[0]) {
                                    updateDraft(draft.draftId, { featuredImage: urls[0] });
                                  }
                                }, false)
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-[#FAF7F2] text-[11px] font-semibold text-[#163326] hover:border-[#163326]"
                            >
                              <ImageIcon className="h-3.5 w-3.5 text-[#B86B1E]" />
                              {draft.featuredImage ? 'Change Cover' : 'Add Cover Image'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(draft.draftId, { expanded: !draft.expanded })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-[11px] font-semibold text-[#5A6760] hover:text-[#163326]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              {draft.expanded ? 'Hide Preview' : 'Preview'}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeDraft(draft.draftId)}
                              className="p-1.5 rounded-[6px] border border-red-200 text-red-600 hover:bg-red-50"
                              title="Remove draft"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {draft.expanded && (
                          <div className="mt-3 pt-3 border-t border-[#EFE8DC] space-y-2">
                            {draft.featuredImage && (
                              <img
                                src={draft.featuredImage}
                                alt={draft.title}
                                className="h-32 w-56 object-cover rounded-[8px] border border-[#E6DDD0]"
                              />
                            )}
                            <div
                              className="prose prose-sm max-w-none text-[#2B3B33] bg-[#FAF7F2] p-4 rounded-[8px] border border-[#EFE8DC]"
                              dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(draft.content) }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
