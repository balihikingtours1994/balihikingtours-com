import { Type } from '@google/genai';
import type { AiProviderPreference } from '../lib/aiProviders.ts';
import {
  filterFreshTopics,
  findSimilarExistingPost,
  type ExistingBlogSummary,
} from '../lib/blogTopicMatcher.ts';
import {
  callStructuredAiJson,
  type AiExecutionMeta,
} from './aiProviderEngine.ts';
import { getAdminDb } from './convexAdmin.ts';
import { sanitizeRichHtmlServerSafe } from '../lib/htmlSanitizer.ts';

export const BLOG_STYLES = [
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

export type BlogStyleOption = (typeof BLOG_STYLES)[number];

export const RANDOM_BALI_BLOG_TOPICS: readonly string[] = [
  // Highlands, Volcanoes & Treks
  'Watching sunrise from Mount Batur and soaking in natural hot springs',
  'Climbing Mount Agung via Pasar Agung vs Besakih trail: safety and prep',
  'Trekking Mount Batukaru through misty West Bali cloud forests',
  'Munduk and North Bali highlands: coffee plantations, twin lakes, and mist',
  'Coffee culture in Kintamani: volcanic arabica cafes with caldera views',
  'Bedugul botanical garden, Lake Beratan, and strawberry farms in the cool hills',
  'Exploring Bali twin lakes Buyan and Tamblingan by wooden dugout canoe',
  'Staying safe and comfortable while hiking Bali rainforest trails',
  'Campuhan Ridge Walk at dawn: peaceful Ubud hillside trails and nearby warungs',
  'Jatiluwih UNESCO rice terraces: walking routes, cycling loops, and harvest timing',

  // Waterfalls & Nature
  'Exploring hidden waterfalls around Ubud without the midday crowds',
  'Sekumpul and Fiji waterfalls in North Bali: trail stairs, local guides, and best light',
  'Tukad Cepung canyon waterfall: catching sunbeams inside Bangli cliff cave',
  'Leke-Leke, Nungnung, and Banyumala: comparing Central Bali jungle waterfalls',
  'White-water rafting on Ayung River vs Telaga Waja: which Bali river suits you',
  'West Bali National Park and Menjangan Island: deer trails and reef wall snorkeling',
  'Pemuteran Biorock reef restoration: eco-friendly snorkeling in Northwest Bali',
  'Nusa Lembongan mangrove forest kayak and paddleboard eco-tour guide',

  // Culture, Temples & Heritage
  'Temple etiquette in Bali: how to dress and visit sacred sites respectfully',
  'How to experience Tirta Empul Melukat water purification with intention',
  'Understanding Subak: Bali UNESCO-listed ancient rice terrace irrigation',
  'Balinese Nyepi (Day of Silence) explained for respectful travelers',
  'Galungan and Kuningan festivals: penjor bamboo poles and village celebrations',
  'Traditional Balinese offerings (Canang Sari): meaning, colors, and daily rhythm',
  'Visiting Besakih Mother Temple on Mount Agung slopes without tourist hassles',
  'Lempuyang Gate of Heaven and Tirta Gangga water palace: honest timing tips',
  'Taman Ujung Soekasada: Karangasem historic floating royal water palace',
  'Kertha Gosa Pavilion in Klungkung: reading Kamasan classical ceiling paintings',
  'Tenganan Pegringsingan: inside Bali Aga ancient village and double ikat weaving',
  'Penglipuran Village in Bangli: bamboo forests, car-free lanes, and local customs',
  'Goa Gajah Elephant Cave and Gunung Kawi rock-cut shrines near Tampaksiring',
  'Tanah Lot and Batu Bolong sea temples: tides, sunset viewpoints, and etiquette',
  'Balinese Pawukon 210-day calendar: why temple Odalan ceremonies happen year-round',
  'Balinese Gamelan orchestra and Jegog bamboo music of Jembrana explained',
  'Traditional Balinese compound architecture: Tri Mandala layout and sacred gates',
  'Ogoh-Ogoh parade night before Nyepi: street artistry and where to watch safely',

  // Villages, Crafts & Slow Travel
  'A slow morning walk through Sidemen Valley and traditional weaving villages',
  'Artisan villages around Gianyar: Celuk silver, Mas woodcarving, and Batubulan stone',
  'Traditional sea salt farming in Kusamba: volcanic black sand harvests in East Bali',
  'Family-friendly cultural workshops in Bali: silver making, batik, and cooking',
  'Pejaten ceramic pottery village in Tabanan: hands-on terracotta craft',
  'Slow travel in Sanur: sunrise boardwalks, calm lagoons, and ferry tips',
  'Rainy-day Ubud guide: Blanco Renaissance, Neka, and Agung Rai art museums',
  'Sangeh Monkey Forest vs Ubud Monkey Forest: calmer nutmeg forest walks',

  // Coast, Islands & Marine
  'One-day Nusa Penida west and east coast route planning guide',
  'Nusa Ceningan Blue Lagoon and Secret Point: cliff jumping, cafes, and Yellow Bridge',
  'Uluwatu cliffside temples, Kecak fire dance, and sunset beaches',
  'Amed and Tulamben snorkeling guide: coral gardens and the USAT Liberty wreck',
  'Quiet beaches in East Bali: Virgin Beach, Bias Tugel, and Padangbai',
  'Balian and Medewi surf coast: black sand breaks and uncrowded West Bali sunsets',
  'Lovina coast and Banjar Hot Springs: ethical dolphin watching and Buddhist monastery',
  'Pererenan and Seseh villages: calmer coastal alternatives to busy Canggu',
  'Bingin, Balangan, and Thomas Beach: Bukit Peninsula tide and stair access guide',
  'Fast boats from Sanur and Padangbai to Nusa islands and Gili islands',

  // Food, Markets & Wellness
  'Where to taste authentic Babi Guling, Lawar, and Nasi Campur in Ubud',
  'Ayam Betutu and Bebek Betutu: slow-roasted spiced Balinese ceremonial feasts',
  'Jimbaran Bay grilled seafood on the sand: how to pick fresh catch and avoid traps',
  'Exploring Bali night markets: Pasar Gianyar and Pasar Sindhu street food favorites',
  'Balinese morning markets (Pasar Pagi): tropical fruits, jajanan cakes, and bargaining',
  'Jamu herbal wellness tonics in Bali: turmeric, tamarind, and ginger health traditions',
  'Balinese desserts you must try: Klepon, Dadar Gulung, and Laklak rice cakes',
  'Sate Lilit and Sambal Matah: recreating coastal Bali flavors at home',
  'Ethical Bali coffee tasting: why specialty Kintamani beans beat caged Luwak coffee',
  'Cacao farms and bean-to-bar artisanal chocolate workshops in Tabanan and Karangasem',
  'Traditional Balinese boreh spice scrub and Boreh spa rituals explained',
  'Vegetarian and plant-based local Indonesian dishes to order at any Bali warung',

  // Practical Planning, Seasons & Logistics
  'First-timer mistakes in Bali and how to plan smarter travel days',
  'Dry season vs wet season in Bali: month-by-month packing and timing',
  'Choosing between a private local driver and scooter rental in Bali',
  'Ngurah Rai Airport arrival guide: e-VOA, Bali tourist levy, eSIM, and transfers',
  'Money in Bali: ATM safety, currency exchange tips, QRIS, and tipping etiquette',
  'Solo female travel in Bali: safest neighborhoods, transport tips, and community',
  'Traveling to Bali with young kids: calm beaches, wildlife sanctuaries, and pacing',
  'Best sunrise and golden hour photography locations across Bali',
  'A 5-day balanced Bali itinerary combining highlands, temples, and coast',
  'How to avoid Bali traffic bottlenecks with smart regional base-hopping',
  'Digital nomad etiquette in Ubud and Canggu: supporting local warungs and customs',
];

const EDITORIAL_AUTHORS = [
  'Made Wijaya',
  'Ni Luh Sari',
  'Putu Mahendra',
  'Kadek Ayu',
  'Editorial Team',
  'Komang Pratama',
] as const;

export interface BulkBlogGenerateInput {
  count?: number;
  styles?: string[];
  topicMode?: 'random' | 'custom';
  customTopics?: string[];
  excludeTopics?: string[];
  excludeSlugs?: string[];
  dateStart?: string;
  dateEnd?: string;
  defaultAuthor?: string;
  customInstructions?: string;
  providerPreference?: AiProviderPreference | string;
}

export interface GeneratedBulkBlogItem {
  title: string;
  slug: string;
  style: string;
  category: string;
  excerpt: string;
  content: string;
  tags: string[];
  author: string;
  publishedDate: string; // YYYY-MM-DD strictly before today
  seo: {
    title: string;
    description: string;
  };
}

export interface BulkBlogGenerateResult {
  posts: GeneratedBulkBlogItem[];
  existingPostsChecked: number;
  meta: AiExecutionMeta;
}

export interface SuggestFreshTopicsInput {
  count?: number;
  styles?: string[];
  excludeTopics?: string[];
  focusArea?: string;
  providerPreference?: AiProviderPreference | string;
}

export interface SuggestedFreshTopic {
  topic: string;
  style: string;
  angle: string;
}

export interface SuggestFreshTopicsResult {
  topics: SuggestedFreshTopic[];
  existingPostsChecked: number;
  meta?: AiExecutionMeta;
}

function formatDateIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
}

function parseIsoDateOrNull(value?: string): Date | null {
  if (!value || typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function randomPastDateString(minDate: Date, maxDate: Date): string {
  const minMs = minDate.getTime();
  const maxMs = Math.max(minMs, maxDate.getTime());
  const randMs = minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
  return formatDateIso(new Date(randMs));
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffleCopy<T>(arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function slugify(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 88);
}

/**
 * Strips potentially unsafe script/iframe/event handler tags from AI-generated HTML.
 */
function sanitizeArticleHtml(html: string): string {
  return sanitizeRichHtmlServerSafe(String(html || '')).trim();
}

/**
 * Loads all existing blog posts from the database so deduplication works automatically
 * even if the client doesn't pass the full list.
 */
export async function loadExistingBlogSummaries(
  env?: Record<string, any>
): Promise<ExistingBlogSummary[]> {
  try {
    const db = getAdminDb(env);
    const snap = await db.collection('posts').limit(300).get();
    if (snap.empty) return [];
    return snap.docs
      .map((doc: any) => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          title: String(d.title || '').trim(),
          slug: String(d.slug || '').trim(),
          category: String(d.category || '').trim(),
          tags: Array.isArray(d.tags) ? d.tags.map((t: any) => String(t).trim()).filter(Boolean) : [],
          status: String(d.status || 'published').trim(),
        };
      })
      .filter((p: ExistingBlogSummary) => Boolean(p.title));
  } catch (err: any) {
    console.warn('[BlogDedupe] Could not query existing posts from DB:', err?.message || err);
    return [];
  }
}

function mergeExistingPostsWithExclusions(
  dbPosts: ExistingBlogSummary[],
  excludeTopics?: string[],
  excludeSlugs?: string[]
): ExistingBlogSummary[] {
  const merged: ExistingBlogSummary[] = [...dbPosts];
  const seenTitles = new Set(dbPosts.map((p) => p.title.toLowerCase()));

  if (Array.isArray(excludeTopics)) {
    for (const rawTopic of excludeTopics) {
      const title = String(rawTopic || '').trim();
      if (title && !seenTitles.has(title.toLowerCase())) {
        seenTitles.add(title.toLowerCase());
        merged.push({ title, slug: slugify(title) });
      }
    }
  }

  if (Array.isArray(excludeSlugs)) {
    for (const rawSlug of excludeSlugs) {
      const slug = String(rawSlug || '').trim().toLowerCase();
      if (!slug) continue;
      const readable = slug.replace(/-/g, ' ');
      if (!seenTitles.has(readable)) {
        seenTitles.add(readable);
        merged.push({ title: readable, slug });
      }
    }
  }

  return merged;
}

const BLOG_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    posts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          style: { type: Type.STRING },
          category: { type: Type.STRING },
          excerpt: { type: Type.STRING },
          content: { type: Type.STRING },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          seoTitle: { type: Type.STRING },
          seoDescription: { type: Type.STRING },
        },
        required: ['title', 'category', 'excerpt', 'content', 'tags'],
      },
    },
  },
  required: ['posts'],
};

export async function generateBulkBlogs(
  input: BulkBlogGenerateInput,
  env?: Record<string, any>
): Promise<BulkBlogGenerateResult> {
  const rawCount = Number(input.count);
  const count = Number.isFinite(rawCount) ? Math.min(Math.max(Math.round(rawCount), 1), 10) : 3;

  // Date window strictly before today (max yesterday UTC)
  const yesterday = getYesterdayUtc();
  const defaultStart = new Date(yesterday.getTime() - 180 * 24 * 60 * 60 * 1000);
  const parsedStart = parseIsoDateOrNull(input.dateStart);
  const parsedEnd = parseIsoDateOrNull(input.dateEnd);

  let maxDate = parsedEnd && parsedEnd.getTime() <= yesterday.getTime() ? parsedEnd : yesterday;
  let minDate = parsedStart && parsedStart.getTime() <= maxDate.getTime() ? parsedStart : defaultStart;
  if (minDate.getTime() > maxDate.getTime()) {
    minDate = new Date(maxDate.getTime() - 90 * 24 * 60 * 60 * 1000);
  }

  const allowedStyles =
    Array.isArray(input.styles) && input.styles.length > 0
      ? input.styles.map((s) => String(s).trim()).filter(Boolean)
      : [...BLOG_STYLES];

  const customTopicsClean = Array.isArray(input.customTopics)
    ? input.customTopics.map((t) => String(t).trim()).filter(Boolean)
    : [];

  // 1. Load ALL existing blog posts from DB + merge client exclusions
  const dbExistingPosts = await loadExistingBlogSummaries(env);
  const allExisting = mergeExistingPostsWithExclusions(
    dbExistingPosts,
    input.excludeTopics,
    input.excludeSlugs
  );

  // 2. Semantically filter the expanded topic library so NO already-covered subject is picked
  const freshSeedTopics = shuffleCopy(filterFreshTopics(RANDOM_BALI_BLOG_TOPICS, allExisting, 0.4));

  const pickedTopicsInBatch: ExistingBlogSummary[] = [];
  const slots = Array.from({ length: count }, (_, idx) => {
    const style = allowedStyles[idx % allowedStyles.length] || pickRandom(BLOG_STYLES);
    let topic: string;
    let isAiInvented = false;

    if (input.topicMode === 'custom' && customTopicsClean.length > 0) {
      topic = customTopicsClean[idx % customTopicsClean.length];
    } else {
      // Find a fresh seed topic that also doesn't collide with other slots in this batch
      const candidate = freshSeedTopics.find(
        (t) => !findSimilarExistingPost(t, pickedTopicsInBatch, 0.4)
      );
      if (candidate) {
        topic = candidate;
        pickedTopicsInBatch.push({ title: candidate, slug: slugify(candidate) });
      } else {
        // All 75+ curated seeds are covered: tell AI to invent a genuinely brand-new Bali angle
        topic = `INVENT A COMPLETELY ORIGINAL, SPECIFIC BALI TRAVEL TOPIC (in the "${style}" style) that has ZERO overlap with any existing post listed below — pick an uncovered village, dish, seasonal ritual, coastal cove, craft, museum, wildlife sanctuary, or practical travel nuance.`;
        isAiInvented = true;
      }
    }

    const publishedDate = randomPastDateString(minDate, maxDate);
    const author =
      input.defaultAuthor && input.defaultAuthor.trim() && input.defaultAuthor !== '__random__'
        ? input.defaultAuthor.trim()
        : pickRandom(EDITORIAL_AUTHORS);
    return { index: idx + 1, style, topic, isAiInvented, publishedDate, author };
  });

  // Sort newest to oldest for clean reading in review queue
  slots.sort((a, b) => (a.publishedDate < b.publishedDate ? 1 : -1));

  const buildPrompt = (
    activeSlots: typeof slots,
    extraCollisionWarning = ''
  ): string => {
    const slotBrief = activeSlots
      .map(
        (s, i) =>
          `${i + 1}. Style: "${s.style}" | Topic: "${s.topic}" | PublishDate: ${s.publishedDate} | Author: "${s.author}"`
      )
      .join('\n');

    const extraNotes = input.customInstructions?.trim()
      ? `\nAdditional editorial notes:\n${input.customInstructions.trim().slice(0, 600)}`
      : '';

    const avoidList =
      allExisting.length > 0
        ? `\nEXISTING BLOG POSTS ALREADY ON THIS SITE (${allExisting.length} total — DO NOT REPEAT, PARAPHRASE, OR COVER THE SAME PLACE/SUBJECT AS ANY OF THESE):\n${allExisting
            .slice(0, 120)
            .map((p) => `- ${p.title.slice(0, 120)}`)
            .join('\n')}`
        : '';

    return `Generate exactly ${activeSlots.length} original, editorial-quality Bali travel blog ${activeSlots.length === 1 ? 'post' : 'posts'} matching the exact assigned style and topic below.

ASSIGNED ARTICLE ${activeSlots.length === 1 ? 'SLOT' : 'SLOTS'}:
${slotBrief}
${avoidList}
${extraCollisionWarning}
${extraNotes}

ORIGINALITY & ANTI-DUPLICATION RULES (CRITICAL):
- Every article MUST cover a genuinely distinct subject, destination, dish, or travel angle that does NOT duplicate or closely paraphrase any title in the EXISTING BLOG POSTS list above.
- Do NOT write another generic overview of an already-covered landmark (e.g., if Mount Batur Sunrise or Sidemen Valley is already in the existing list, do NOT write about it again).

WRITING RULES:
- Match each slot's assigned Style authentically:
  * "Journal": evocative first-person or editorial field-notes narrative with sensory details.
  * "Listicle": clear numbered <h2> headings (e.g., 5–7 concrete highlights) with useful insights.
  * "Travel Guide": structured, practical overview covering best time, route tips, and what to expect.
  * "Tips & Advice": concise, actionable insider advice using subheadings and bullet lists.
  * "Do's and Don'ts": structured with clear "Do" and "Don't" sections explaining why each matters locally.
  * "Itinerary": time-blocked or day-by-day realistic pacing with driving-time awareness.
  * "Local Culture & Heritage": respectful, educational storytelling about Balinese traditions.
  * "Food & Dining": specific local dishes, dining customs, and flavor notes.
  * "Packing & Prep": practical checklist and regional weather/transport preparation.
  * "Hidden Gems": quieter alternatives to crowded hotspots with genuine local context.
- Format "content" as clean semantic HTML using only <h2>, <h3>, <p>, <ul>, <li>, and <strong> tags (no <h1>, no markdown fences, no inline styles).
- Aim for 450–650 words per article with grounded, non-cliché local Bali voice (avoid generic AI filler phrases like "delve into", "tapestry", "hidden oasis", or "unforgettable journey").
- Keep "excerpt" to 1–2 crisp sentences (110–170 characters).
- Provide 3–5 relevant tags and concise SEO title (<=60 chars) & meta description (<=155 chars).
- Return strictly valid JSON matching the schema.`;
  };

  let aiResult = await callStructuredAiJson({
    prompt: buildPrompt(slots),
    systemInstruction:
      'You are the senior travel editor for a boutique Bali travel journal. Write authentic, grounded, well-structured HTML articles tailored to each requested blog style, strictly avoiding any topic already present in the existing blog library. Return strictly valid JSON.',
    providerPreference: (input.providerPreference as AiProviderPreference) || 'auto',
    env,
    schemaHint:
      '{ "posts": [{ "title": "string", "style": "string", "category": "string", "excerpt": "string", "content": "html string", "tags": ["string"], "seoTitle": "string", "seoDescription": "string" }] }',
    responseSchema: BLOG_RESPONSE_SCHEMA,
  });

  let rawPosts = Array.isArray(aiResult.parsed?.posts)
    ? aiResult.parsed.posts
    : Array.isArray(aiResult.parsed)
    ? aiResult.parsed
    : [];

  if (rawPosts.length === 0) {
    throw new Error('The AI provider returned no blog drafts. Please try again.');
  }

  // Post-generation similarity guard for random mode: if AI drifted into an existing topic, retry once with a strictly different topic
  if (input.topicMode !== 'custom' && allExisting.length > 0 && rawPosts.length === 1) {
    const firstTitle = String(rawPosts[0]?.title || '').trim();
    const collision = findSimilarExistingPost(firstTitle, allExisting, 0.48);
    if (collision) {
      const alternateTopic = freshSeedTopics.find(
        (t) =>
          t !== slots[0].topic &&
          !findSimilarExistingPost(t, allExisting, 0.38) &&
          !findSimilarExistingPost(t, [{ title: firstTitle }], 0.35)
      );
      const retrySlots = [
        {
          ...slots[0],
          topic:
            alternateTopic ||
            `Choose a completely different Bali region/subject from "${collision.match.title}" in the "${slots[0].style}" style.`,
        },
      ];
      try {
        const retryResult = await callStructuredAiJson({
          prompt: buildPrompt(
            retrySlots,
            `\nRETRY CORRECTION: Your previous draft "${firstTitle}" was too similar to existing post "${collision.match.title}". You MUST write about a completely unrelated Bali place, craft, dish, or travel subject.`
          ),
          systemInstruction:
            'You are the senior travel editor for a boutique Bali travel journal. Produce a strictly non-overlapping, fresh Bali travel article. Return strictly valid JSON.',
          providerPreference: (input.providerPreference as AiProviderPreference) || 'auto',
          env,
          schemaHint:
            '{ "posts": [{ "title": "string", "style": "string", "category": "string", "excerpt": "string", "content": "html string", "tags": ["string"], "seoTitle": "string", "seoDescription": "string" }] }',
          responseSchema: BLOG_RESPONSE_SCHEMA,
        });
        const retryPosts = Array.isArray(retryResult.parsed?.posts)
          ? retryResult.parsed.posts
          : Array.isArray(retryResult.parsed)
          ? retryResult.parsed
          : [];
        if (retryPosts.length > 0) {
          aiResult = retryResult;
          rawPosts = retryPosts;
        }
      } catch (retryErr: any) {
        console.warn('[BlogDedupe] Similarity retry skipped:', retryErr?.message || retryErr);
      }
    }
  }

  const usedSlugs = new Set<string>([
    ...allExisting.map((p) => String(p.slug || slugify(p.title)).toLowerCase()).filter(Boolean),
    ...(Array.isArray(input.excludeSlugs)
      ? input.excludeSlugs.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
      : []),
  ]);

  const posts: GeneratedBulkBlogItem[] = slots.map((slot, idx) => {
    const item = rawPosts[idx] || rawPosts[rawPosts.length - 1] || {};
    const title = String(item.title || (slot.isAiInvented ? 'Fresh Bali Travel Story' : slot.topic)).trim();
    let baseSlug = slugify(title) || `bali-story-${idx + 1}`;
    let suffix = idx + 2;
    while (usedSlugs.has(baseSlug)) {
      baseSlug = `${slugify(title) || 'bali-story'}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(baseSlug);

    const style = String(item.style || slot.style).trim() || slot.style;
    const category = String(item.category || style).trim() || style;
    const excerpt = String(item.excerpt || '').trim();
    const content = sanitizeArticleHtml(String(item.content || `<p>${excerpt}</p>`));
    const tags = Array.isArray(item.tags)
      ? item.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 6)
      : [style, 'Bali'];

    return {
      title,
      slug: baseSlug,
      style,
      category,
      excerpt,
      content,
      tags,
      author: slot.author,
      publishedDate: slot.publishedDate,
      seo: {
        title: String(item.seoTitle || title).trim().slice(0, 70),
        description: String(item.seoDescription || excerpt).trim().slice(0, 165),
      },
    };
  });

  return {
    posts,
    existingPostsChecked: allExisting.length,
    meta: {
      providerUsed: aiResult.providerUsed,
      providerName: aiResult.providerName,
      modelUsed: aiResult.modelUsed,
      fellBackFrom: aiResult.fellBackFrom,
      attemptedProviders: aiResult.attemptedProviders,
    },
  };
}

export async function suggestFreshBlogTopics(
  input: SuggestFreshTopicsInput,
  env?: Record<string, any>
): Promise<SuggestFreshTopicsResult> {
  const rawCount = Number(input.count);
  const count = Number.isFinite(rawCount) ? Math.min(Math.max(Math.round(rawCount), 3), 12) : 6;
  const styles =
    Array.isArray(input.styles) && input.styles.length > 0
      ? input.styles.map((s) => String(s).trim()).filter(Boolean)
      : [...BLOG_STYLES];

  const dbPosts = await loadExistingBlogSummaries(env);
  const allExisting = mergeExistingPostsWithExclusions(dbPosts, input.excludeTopics, []);

  const focusNote = input.focusArea?.trim()
    ? `\nEditorial focus requested by admin: "${input.focusArea.trim().slice(0, 240)}"`
    : '';

  const avoidBlock =
    allExisting.length > 0
      ? `\nEXISTING BLOG POSTS ALREADY PUBLISHED/DRAFTED (${allExisting.length} total — DO NOT SUGGEST ANY TOPIC SIMILAR TO THESE):\n${allExisting
          .slice(0, 140)
          .map((p) => `- ${p.title.slice(0, 120)}`)
          .join('\n')}`
      : '\nNo existing blog posts yet — suggest diverse, high-intent Bali travel topics.';

  const prompt = `Brainstorm ${count + 3} genuinely fresh, non-existent Bali travel blog article ideas that have ZERO overlap with any existing post listed below.

Allowed styles: ${styles.join(', ')}
${focusNote}
${avoidBlock}

Rules:
- Each topic must be specific, concrete, and genuinely useful for Bali travelers (cover lesser-explored regions like West Bali, Tabanan, Karangasem, Klungkung, Bangli, Jembrana, Buleleng, specific dishes, seasonal festivals, practical transport/etiquette tips, crafts, or marine conservation).
- Never repeat or paraphrase a subject already present in the existing list above.
- Return strictly valid JSON: { "topics": [{ "topic": "specific article title/idea", "style": "one of the allowed styles", "angle": "1 short sentence explaining why this is fresh & useful" }] }`;

  const aiResult = await callStructuredAiJson({
    prompt,
    systemInstruction:
      'You are a Bali travel magazine content strategist. Propose completely original, non-duplicate blog topics after carefully auditing the existing article list. Return strictly valid JSON.',
    providerPreference: (input.providerPreference as AiProviderPreference) || 'auto',
    env,
    schemaHint:
      '{ "topics": [{ "topic": "string", "style": "Travel Guide", "angle": "string" }] }',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        topics: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              style: { type: Type.STRING },
              angle: { type: Type.STRING },
            },
            required: ['topic', 'style', 'angle'],
          },
        },
      },
      required: ['topics'],
    },
  });

  const rawTopics = Array.isArray(aiResult.parsed?.topics) ? aiResult.parsed.topics : [];
  const accepted: SuggestedFreshTopic[] = [];
  const runningPool: ExistingBlogSummary[] = [...allExisting];

  for (const item of rawTopics) {
    const topic = String(item?.topic || '').trim();
    if (!topic) continue;
    if (findSimilarExistingPost(topic, runningPool, 0.44)) continue;
    runningPool.push({ title: topic, slug: slugify(topic) });
    accepted.push({
      topic,
      style: String(item?.style || pickRandom(styles)).trim() || pickRandom(styles),
      angle: String(item?.angle || 'Fresh, uncovered Bali travel perspective.').trim(),
    });
    if (accepted.length >= count) break;
  }

  // Top up from our 75+ curated unused seed topics if AI ideas got filtered down
  if (accepted.length < count) {
    const unusedSeeds = shuffleCopy(filterFreshTopics(RANDOM_BALI_BLOG_TOPICS, runningPool, 0.4));
    for (const seed of unusedSeeds) {
      if (accepted.length >= count) break;
      runningPool.push({ title: seed, slug: slugify(seed) });
      accepted.push({
        topic: seed,
        style: styles[accepted.length % styles.length] || 'Travel Guide',
        angle: 'Verified unused Bali topic not yet in your blog library.',
      });
    }
  }

  return {
    topics: accepted,
    existingPostsChecked: allExisting.length,
    meta: {
      providerUsed: aiResult.providerUsed,
      providerName: aiResult.providerName,
      modelUsed: aiResult.modelUsed,
      fellBackFrom: aiResult.fellBackFrom,
      attemptedProviders: aiResult.attemptedProviders,
    },
  };
}
