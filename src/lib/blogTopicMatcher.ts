export interface ExistingBlogSummary {
  id?: string;
  title: string;
  slug?: string;
  category?: string;
  tags?: string[];
  status?: string;
}

export interface TopicMatchResult {
  match: ExistingBlogSummary;
  score: number;
  matchedTerms: string[];
}

const GENERIC_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
  'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'about', 'into', 'over',
  'after', 'before', 'between', 'through', 'during', 'without', 'around', 'near', 'across',
  'your', 'you', 'our', 'their', 'this', 'that', 'these', 'those', 'how', 'why', 'what',
  'when', 'where', 'which', 'who', 'can', 'will', 'should', 'must', 'all', 'every', 'most',
  'more', 'less', 'very', 'just', 'like', 'also', 'than', 'only', 'not', 'non', 'vs', 'versus',
  // Generic Bali travel blog words that appear in almost every title
  'bali', 'balinese', 'indonesia', 'indonesian', 'island', 'guide', 'complete', 'ultimate',
  'essential', 'best', 'top', 'great', 'perfect', 'amazing', 'hidden', 'secret', 'gem', 'gems',
  'tip', 'tips', 'advice', 'travel', 'traveler', 'travelers', 'traveller', 'travellers',
  'tourist', 'tourists', 'tour', 'tours', 'trip', 'trips', 'day', 'days', 'one', 'two',
  'visit', 'visiting', 'explore', 'exploring', 'experience', 'experiences', 'discover',
  'plan', 'planning', 'itinerary', 'journal', 'story', 'stories', 'listicle', 'thing', 'things',
  'do', 'dos', 'dont', 'donts', 'see', 'need', 'know', 'first', 'time', 'timer', 'timers',
  'local', 'authentic', 'traditional', 'quiet', 'slow', 'morning', 'evening', 'real', 'true',
  'worth', 'way', 'ways', 'smart', 'smarter', 'respectful', 'respectfully', 'explained',
  'choosing', 'staying', 'watching', 'soaking', 'understanding', 'beyond', 'inside', 'outside',
]);

// Highly specific Bali places, landmarks, dishes, ceremonies & concepts where sharing even 1 strong entity indicates overlap
const DISTINCTIVE_ENTITIES = new Set([
  'batur', 'agung', 'abangan', 'batukaru', 'sidemen', 'uluwatu', 'kecak', 'penida',
  'lembongan', 'ceningan', 'menjangan', 'pemuteran', 'munduk', 'amed', 'tulamben', 'nyepi',
  'subak', 'jatiluwih', 'empul', 'melukat', 'canang', 'sanur', 'kintamani', 'celuk',
  'penglipuran', 'tenganan', 'besakih', 'lempuyang', 'bedugul', 'lovina', 'banjar',
  'medewi', 'balian', 'kusamba', 'kertha', 'gosa', 'ujung', 'gangga', 'guling', 'lawar',
  'jamu', 'gamelan', 'canggu', 'seminyak', 'jimbaran', 'tabanan', 'karangasem', 'buleleng',
  'jembrana', 'klungkung', 'bangli', 'gianyar', 'singaraja', 'sekumpul', 'cepung', 'nusa',
  'gili', 'lombok', 'galungan', 'kuningan', 'odalan', 'ogoh', 'pawukon', 'luwak', 'batik',
  'ayung', 'telaga', 'waja', 'mangrove', 'padangbai', 'candidasa', 'serangan', 'beratan',
  'buyan', 'tamblingan', 'tegallalang', 'campuhan', 'sangeh', 'alas', 'kedaton', 'tanah',
  'lot', 'kerta', 'saraswati', 'goa', 'gajah', 'gunung', 'kawi', 'tampak', 'siring',
  'betutu', 'sate', 'lilit', 'klepon', 'dadar', 'gulung', 'warung', 'subak', 'endek',
  'gringsing', 'songket', 'barong', 'legong', 'pendet', 'jegog', 'makepung', 'pererenan',
  'seseh', 'nyanyi', 'bingin', 'balangan', 'padang', 'dreamland', 'kuta', 'legian',
  'ngurah', 'rai', 'voa', 'sim', 'esim', 'scooter', 'driver', 'rainy', 'monsoon', 'wet',
  'dry', 'packing', 'rafting', 'atv', 'snorkeling', 'diving', 'wreck', 'liberty', 'biorock',
  'dolphin', 'turtle', 'salt', 'bamboo', 'woodcarving', 'silver', 'pottery', 'museum',
  'gallery', 'yoga', 'sound', 'healing', 'massage', 'spa', 'solo', 'female', 'family',
  'kids', 'kid', 'honeymoon', 'budget', 'luxury', 'vegetarian', 'vegan', 'street', 'market',
  'pasar', 'sindhu', 'badung', 'sukawati', 'coffee', 'chocolate', 'cacao', 'vanilla',
  'strawberry', 'waterfall', 'temple', 'etiquette', 'sunrise', 'sunset', 'photography',
  'surfing', 'surf', 'cycling', 'ebike', 'jeep', 'trekking', 'hiking', 'camping', 'ferry',
  'fastboat', 'tipping', 'currency', 'atm', 'money', 'scam', 'safety', 'health', 'belly',
]);

function stemSimple(word: string): string {
  if (word.length <= 4) return word;
  if (word.endsWith('ies') && word.length > 5) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ches') || word.endsWith('shes') || word.endsWith('xes')) {
    return word.slice(0, -2);
  }
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && !word.endsWith('is')) {
    return word.slice(0, -1);
  }
  return word;
}

export function extractTopicKeywords(text: string): string[] {
  const rawTokens = String(text || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ')
    .split(/\s+/)
    .map((t) => stemSimple(t.trim()))
    .filter((t) => t.length >= 3 && !GENERIC_STOPWORDS.has(t));

  return Array.from(new Set(rawTokens));
}

function buildBigrams(tokens: string[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) {
    out.add(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return out;
}

export function computeTopicSimilarity(
  candidateText: string,
  existing: ExistingBlogSummary
): { score: number; matchedTerms: string[] } {
  const candClean = String(candidateText || '').trim().toLowerCase();
  const titleClean = String(existing.title || '').trim().toLowerCase();
  if (!candClean || !titleClean) return { score: 0, matchedTerms: [] };

  if (candClean === titleClean) {
    return { score: 1, matchedTerms: [titleClean] };
  }

  const candTokens = extractTopicKeywords(candidateText);
  if (candTokens.length === 0) return { score: 0, matchedTerms: [] };

  const existingTitleTokens = extractTopicKeywords(
    `${existing.title || ''} ${(existing.slug || '').replace(/-/g, ' ')}`
  );
  if (existingTitleTokens.length === 0) return { score: 0, matchedTerms: [] };

  const candSet = new Set(candTokens);
  const titleSet = new Set(existingTitleTokens);
  const tagSet = new Set(
    extractTopicKeywords(Array.isArray(existing.tags) ? existing.tags.join(' ') : '')
  );

  const matchedTitleTerms: string[] = [];
  for (const token of candSet) {
    if (titleSet.has(token)) {
      matchedTitleTerms.push(token);
    }
  }

  if (matchedTitleTerms.length === 0) {
    // Check strong tag-only matches only if >= 2 distinctive tags overlap
    const matchedTagEntities = candTokens.filter(
      (t) => tagSet.has(t) && DISTINCTIVE_ENTITIES.has(t)
    );
    if (matchedTagEntities.length >= 2) {
      return { score: 0.48, matchedTerms: matchedTagEntities };
    }
    return { score: 0, matchedTerms: [] };
  }

  const unionSize = new Set([...candSet, ...titleSet]).size;
  const jaccard = unionSize > 0 ? matchedTitleTerms.length / unionSize : 0;
  const minSize = Math.min(candSet.size, titleSet.size);
  const containment = minSize > 0 ? matchedTitleTerms.length / minSize : 0;

  let score = Math.max(jaccard, containment * 0.86);

  // Bigram phrase bonus (e.g. "mount batur", "tirta empul", "nusa penida", "temple etiquette")
  const candBigrams = buildBigrams(candTokens);
  const titleBigrams = buildBigrams(existingTitleTokens);
  let bigramOverlap = 0;
  for (const bg of candBigrams) {
    if (titleBigrams.has(bg)) bigramOverlap++;
  }
  if (bigramOverlap >= 1) {
    score = Math.max(score, 0.58 + Math.min(0.32, bigramOverlap * 0.14));
  }

  // Distinctive entity overlap bonus
  const distinctiveMatches = matchedTitleTerms.filter((t) => DISTINCTIVE_ENTITIES.has(t));
  if (distinctiveMatches.length >= 2) {
    score = Math.max(score, 0.72 + Math.min(0.25, (distinctiveMatches.length - 2) * 0.1));
  } else if (distinctiveMatches.length === 1) {
    const singleEntity = distinctiveMatches[0];
    // Highly unique single-subject Bali topics where even 1 shared landmark/ceremony means same core post
    const ultraUnique = new Set([
      'nyepi', 'subak', 'melukat', 'empul', 'tulamben', 'penglipuran', 'tenganan',
      'menjangan', 'jatiluwih', 'kecak', 'canang', 'kusamba', 'besakih', 'lempuyang',
      'guling', 'lawar', 'betutu', 'jamu', 'gamelan', 'galungan', 'kuningan', 'odalan',
      'ogoh', 'pawukon', 'biorock', 'makepung', 'jegog', 'kertha', 'gosa', 'sangeh',
      'sekumpul', 'cepung', 'medewi', 'balian', 'pemuteran', 'lovina', 'munduk', 'sidemen',
      'batur', 'agung', 'penida', 'lembongan', 'ceningan', 'uluwatu', 'sanur', 'amed',
      'kintamani', 'celuk', 'bedugul', 'beratan', 'tegallalang', 'campuhan', 'tanah',
    ]);
    if (ultraUnique.has(singleEntity) && (matchedTitleTerms.length >= 2 || containment >= 0.35)) {
      score = Math.max(score, 0.62);
    } else if (ultraUnique.has(singleEntity)) {
      score = Math.max(score, 0.46);
    }
  }

  return {
    score: Math.min(1, Number(score.toFixed(3))),
    matchedTerms: matchedTitleTerms,
  };
}

export function findSimilarExistingPost(
  candidateText: string,
  existingPosts: ExistingBlogSummary[],
  threshold = 0.44
): TopicMatchResult | null {
  let best: TopicMatchResult | null = null;
  for (const post of existingPosts) {
    const { score, matchedTerms } = computeTopicSimilarity(candidateText, post);
    if (score >= threshold && (!best || score > best.score)) {
      best = { match: post, score, matchedTerms };
    }
  }
  return best;
}

export function filterFreshTopics(
  candidates: readonly string[],
  existingPosts: ExistingBlogSummary[],
  threshold = 0.42
): string[] {
  return candidates.filter((topic) => !findSimilarExistingPost(topic, existingPosts, threshold));
}
