import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where, db } from '../lib/convexDb';
import { BlogPost } from '../types';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Mail,
  Search,
  X,
} from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import SmartImage from '../components/SmartImage';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { cn } from '../lib/utils';

function getPostTimestampMs(post: BlogPost): number {
  const ts = post.publishedAt || post.createdAt;
  if (!ts) return 0;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.toDate === 'function') return ts.toDate().getTime();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  const parsed = new Date(ts).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatPostDate(post: BlogPost): string {
  const ms = getPostTimestampMs(post);
  if (!ms) return 'Recent';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function estimateReadMinutes(html?: string): number {
  const text = String(html || '').replace(/<[^>]+>/g, ' ').trim();
  const words = text ? text.split(/\s+/).length : 0;
  return Math.max(2, Math.round(words / 200));
}

export default function BlogArchive() {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;

  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubmitted, setNewsletterSubmitted] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'posts'), where('status', '==', 'published'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetchedPosts = snapshot.docs.map(
          (docSnap) => ({ id: docSnap.id, ...docSnap.data() } as BlogPost)
        );
        fetchedPosts.sort((a, b) => getPostTimestampMs(b) - getPostTimestampMs(a));
        setPosts(fetchedPosts);
        setLoading(false);
      },
      (error) => {
        console.error('Error fetching blog posts:', error);
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    posts.forEach((p) => {
      if (p.category && p.category.trim()) {
        set.add(p.category.trim());
      }
    });
    return ['All', ...Array.from(set)];
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      const matchesCategory =
        selectedCategory === 'All' ||
        (post.category || '').trim().toLowerCase() === selectedCategory.toLowerCase();
      if (!matchesCategory) return false;
      if (!q) return true;
      return (
        (post.title || '').toLowerCase().includes(q) ||
        (post.excerpt || '').toLowerCase().includes(q) ||
        (post.category || '').toLowerCase().includes(q) ||
        (Array.isArray(post.tags) && post.tags.some((t) => t.toLowerCase().includes(q)))
      );
    });
  }, [posts, selectedCategory, searchQuery]);

  const showLeadSplit =
    filteredPosts.length > 0 && selectedCategory === 'All' && !searchQuery.trim();
  const leadPost = showLeadSplit ? filteredPosts[0] : null;
  const gridPosts = showLeadSplit ? filteredPosts.slice(1) : filteredPosts;

  const handleNewsletterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail.trim()) return;
    setNewsletterSubmitted(true);
    setNewsletterEmail('');
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C] pb-24">
      <Helmet>
        <title>Travel Journal &amp; Bali Guides | {siteName}</title>
        <meta
          name="description"
          content={`Read curated Bali travel journals, local guides, etiquette tips, and itineraries from ${siteName}.`}
        />
      </Helmet>

      {/* Editorial Header */}
      <section className="border-b border-[#E6DDD0] bg-[#F3EDE2]/60 pt-10 pb-10 sm:pt-14 sm:pb-12">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--theme-primary,#B86B1E)]">
                {siteName} Journal
              </p>
              <h1
                className="text-3xl sm:text-5xl font-serif font-semibold text-[#163326] tracking-tight leading-[1.1]"
                style={{ textWrap: 'balance' }}
              >
                Field Notes, Guides &amp; Local Perspectives
              </h1>
              <p className="text-sm sm:text-base text-[#5A6760] leading-relaxed">
                Thoughtful stories, practical checklists, cultural do&apos;s and don&apos;ts, and slow itineraries written with local Balinese insight.
              </p>
            </div>

            {/* Search Box */}
            <div className="w-full lg:w-80 shrink-0">
              <div className="relative">
                <Search className="h-4 w-4 text-[#7B8780] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search guides, topics, tips..."
                  aria-label="Search blog articles"
                  className="w-full rounded-[8px] border border-[#E6DDD0] bg-white pl-10 pr-9 py-2.5 text-sm text-[#15231C] placeholder:text-[#7B8780] focus:border-[#163326] focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8780] hover:text-[#15231C]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Category / Style Filter Bar */}
          {categories.length > 1 && (
            <div className="mt-7 pt-5 border-t border-[#E6DDD0]/80 flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={cn(
                      'px-3.5 py-1.5 rounded-[8px] text-xs font-semibold whitespace-nowrap transition-colors border',
                      active
                        ? 'bg-[#163326] text-[#FAF7F2] border-[#163326]'
                        : 'bg-white text-[#3C4B43] border-[#E6DDD0] hover:border-[#163326] hover:text-[#163326]'
                    )}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Main Content */}
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl pt-10 space-y-12">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="rounded-[10px] border border-[#E6DDD0] bg-white overflow-hidden animate-pulse"
              >
                <div className="aspect-[16/10] bg-[#EFE8DC]" />
                <div className="p-5 space-y-3">
                  <div className="h-3 w-1/3 bg-[#EFE8DC] rounded" />
                  <div className="h-5 w-5/6 bg-[#EFE8DC] rounded" />
                  <div className="h-3 w-full bg-[#F3EDE2] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="rounded-[10px] border border-[#E6DDD0] bg-white p-12 text-center space-y-3">
            <BookOpen className="h-9 w-9 text-[#9AA39E] mx-auto" />
            <h2 className="text-xl font-serif font-semibold text-[#163326]">
              No matching stories found
            </h2>
            <p className="text-sm text-[#5A6760] max-w-md mx-auto">
              Try clearing your search term or switching back to all journal categories.
            </p>
            {(selectedCategory !== 'All' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#163326] text-white text-xs font-semibold hover:bg-[#1E4433] transition-colors"
              >
                Show All Stories
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Featured Lead Editorial Story */}
            {leadPost && (
              <article>
                <Link
                  to={`/blog/${leadPost.slug}`}
                  className="group grid grid-cols-1 lg:grid-cols-12 items-stretch rounded-[10px] border border-[#E6DDD0] bg-white overflow-hidden hover:border-[#163326]/40 transition-colors"
                >
                  <div className="lg:col-span-7 relative aspect-[16/10] lg:aspect-auto lg:min-h-[380px] bg-[#F3EDE2] overflow-hidden">
                    {leadPost.featuredImage ? (
                      <SmartImage
                        src={leadPost.featuredImage}
                        alt={leadPost.title}
                        aspectRatio="auto"
                        containerClassName="h-full w-full"
                        className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-700"
                        priority
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-[#163326] to-[#244A39] p-8 flex flex-col justify-end text-[#FAF7F2]">
                        <span className="text-[11px] uppercase tracking-[0.18em] text-[#E6B87A] font-semibold">
                          {leadPost.category || 'Journal'}
                        </span>
                        <p className="font-serif text-2xl mt-2 text-white/90 line-clamp-2">
                          {leadPost.title}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-5 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6">
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#5A6760] tabular-nums">
                        <span className="font-semibold uppercase tracking-[0.12em] text-[var(--theme-primary,#B86B1E)]">
                          {leadPost.category || 'Journal'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatPostDate(leadPost)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{estimateReadMinutes(leadPost.content)} min read</span>
                      </div>

                      <h2
                        className="text-2xl sm:text-3xl font-serif font-semibold text-[#163326] leading-[1.2] group-hover:text-[var(--theme-primary,#B86B1E)] transition-colors"
                        style={{ textWrap: 'balance' }}
                      >
                        {leadPost.title}
                      </h2>

                      <p className="text-sm sm:text-[15px] text-[#4A5850] leading-relaxed line-clamp-4">
                        {leadPost.excerpt}
                      </p>
                    </div>

                    <div className="pt-5 border-t border-[#EFE8DC] flex items-center justify-between gap-4">
                      <span className="text-xs font-medium text-[#5A6760]">
                        By <strong className="text-[#15231C]">{leadPost.author || 'Editorial Team'}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#163326] group-hover:text-[var(--theme-primary,#B86B1E)] transition-colors">
                        Read Story
                        <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </div>
                  </div>
                </Link>
              </article>
            )}

            {/* Article Grid */}
            {gridPosts.length > 0 && (
              <div className="space-y-6">
                {showLeadSplit && (
                  <div className="flex items-baseline justify-between border-b border-[#E6DDD0] pb-3">
                    <h2 className="text-xl sm:text-2xl font-serif font-semibold text-[#163326]">
                      Latest Stories
                    </h2>
                    <span className="text-xs font-medium text-[#5A6760] tabular-nums">
                      {filteredPosts.length} {filteredPosts.length === 1 ? 'article' : 'articles'}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {gridPosts.map((post) => (
                    <article
                      key={post.id}
                      className="group rounded-[10px] border border-[#E6DDD0] bg-white overflow-hidden hover:border-[#163326]/40 transition-colors flex flex-col"
                    >
                      <Link to={`/blog/${post.slug}`} className="flex flex-col flex-1">
                        <div className="aspect-[16/10] bg-[#F3EDE2] overflow-hidden relative">
                          {post.featuredImage ? (
                            <SmartImage
                              src={post.featuredImage}
                              alt={post.title}
                              aspectRatio="auto"
                              containerClassName="h-full w-full"
                              className="h-full w-full object-cover group-hover:scale-[1.04] transition-transform duration-700"
                            />
                          ) : (
                            <div className="h-full w-full bg-[#F3EDE2] p-5 flex flex-col justify-between border-b border-[#E6DDD0]">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--theme-primary,#B86B1E)]">
                                {post.category || 'Journal'}
                              </span>
                              <p className="font-serif text-lg text-[#163326] line-clamp-2 leading-snug">
                                {post.title}
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="p-5 flex flex-col flex-1 justify-between gap-4">
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[#5A6760] tabular-nums">
                              <span className="font-semibold uppercase tracking-[0.1em] text-[var(--theme-primary,#B86B1E)]">
                                {post.category || 'Travel Guide'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatPostDate(post)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{estimateReadMinutes(post.content)} min</span>
                            </div>

                            <h3 className="text-lg font-serif font-semibold text-[#163326] leading-snug group-hover:text-[var(--theme-primary,#B86B1E)] transition-colors line-clamp-2">
                              {post.title}
                            </h3>

                            <p className="text-xs sm:text-[13px] text-[#5A6760] leading-relaxed line-clamp-3">
                              {post.excerpt}
                            </p>
                          </div>

                          <div className="pt-3.5 border-t border-[#F3EDE2] flex items-center justify-between text-xs">
                            <span className="text-[#5A6760] truncate">
                              {post.author || 'Editorial Team'}
                            </span>
                            <span className="inline-flex items-center gap-1 font-semibold text-[#163326] group-hover:text-[var(--theme-primary,#B86B1E)] shrink-0">
                              Read
                              <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                            </span>
                          </div>
                        </div>
                      </Link>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* Editorial Newsletter Band */}
        <section className="rounded-[10px] bg-[#163326] text-[#FAF7F2] p-7 sm:p-10 lg:p-12 border border-[#163326]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E6B87A]">
                Monthly Dispatch
              </p>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-[#FAF7F2]">
                Seasonal routes &amp; quiet corners of Bali
              </h2>
              <p className="text-sm text-[#C7D3CA] max-w-xl">
                Occasional travel notes, ceremony calendars, and newly curated local routes—never spam.
              </p>
            </div>

            <div className="lg:col-span-5">
              {newsletterSubmitted ? (
                <div className="rounded-[8px] border border-white/15 bg-white/10 px-4 py-3.5 flex items-center gap-2.5 text-sm text-[#FAF7F2]">
                  <CheckCircle2 className="h-4 w-4 text-[#E6B87A] shrink-0" />
                  <span>Thank you for subscribing to our travel journal.</span>
                </div>
              ) : (
                <form
                  onSubmit={handleNewsletterSubmit}
                  className="flex flex-col sm:flex-row gap-2.5"
                >
                  <div className="relative flex-1">
                    <Mail className="h-4 w-4 text-[#9AA89F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      placeholder="you@example.com"
                      aria-label="Email address"
                      className="w-full rounded-[8px] border border-white/15 bg-white/10 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-white/55 focus:border-[#E6B87A] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-[8px] bg-[var(--theme-primary,#B86B1E)] hover:opacity-90 text-white text-xs font-semibold transition-opacity shrink-0"
                  >
                    Subscribe
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
