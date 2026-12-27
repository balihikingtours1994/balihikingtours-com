import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { collection, query, where, getDocs, limit } from '../lib/convexDb';
import { db } from '../lib/convexDb';
import { BlogPost, Tour } from '../types';
import TourCard from '../components/TourCard';
import { motion } from 'motion/react';
import * as Icons from 'lucide-react';
import { cn, sanitizeImageUrl } from '../lib/utils';
import SmartImage from '../components/SmartImage';
import { isFirestoreMediaRef, resolveFirebaseMediaUrl } from '../lib/r2Media';

import { Helmet } from 'react-helmet-async';
import { generateBlogSchema } from '../lib/seoUtils';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { sanitizeRichHtml } from '../lib/htmlSanitizer';

function parseDateValue(val: any): Date | null {
  if (!val) return null;
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function formatEditorialDate(post: Partial<BlogPost>): string {
  const date = parseDateValue(post.publishedAt) || parseDateValue(post.createdAt);
  if (!date) return 'Recent Story';
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function estimateReadMinutes(html?: string): number {
  if (!html) return 3;
  const words = html.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.round(words / 220));
}

function splitHtmlContent(html: string): [string, string] {
  if (!html) return ['', ''];
  const regex = /<\/p>/gi;
  const matches = [...html.matchAll(regex)];

  if (matches.length <= 2) {
    return [html, ''];
  }

  const midMatchIndex = Math.floor(matches.length / 2);
  const midMatch = matches[midMatchIndex];
  if (!midMatch || midMatch.index === undefined) {
    return [html, ''];
  }

  const splitPosition = midMatch.index + 4;
  return [html.substring(0, splitPosition), html.substring(splitPosition)];
}

export default function BlogPostDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { settings } = useSettings();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [recentPosts, setRecentPosts] = useState<BlogPost[]>([]);
  const [allCategories, setAllCategories] = useState<{ name: string; count: number }[]>([]);
  const [toc, setToc] = useState<{ level: number; text: string; id: string }[]>([]);
  const [isTocOpen, setIsTocOpen] = useState(true);
  const [matchedTours, setMatchedTours] = useState<Tour[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);

  const siteUrl = window.location.origin;
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const blogSchema = post ? generateBlogSchema(post, siteUrl, settings) : null;

  const blogTitle = post
    ? (settings?.blogTitleFormat || '{{title}} - {{siteName}}')
        .replace('{{title}}', post.title)
        .replace('{{siteName}}', siteName)
    : siteName;

  const seoDescription =
    post?.excerpt ||
    (post?.content ? post.content.replace(/<[^>]*>/g, '').slice(0, 160) : post?.title);

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: siteUrl },
      { '@type': 'ListItem', position: 2, name: 'Journal', item: `${siteUrl}/blog` },
      { '@type': 'ListItem', position: 3, name: post?.title, item: window.location.href },
    ],
  };

  useEffect(() => {
    setLoading(true);
    const fetchPost = async () => {
      if (!slug) return;
      try {
        const q = query(
          collection(db, 'posts'),
          where('slug', '==', slug),
          where('status', 'in', ['published', 'active']),
          limit(1)
        );
        const querySnapshot = await getDocs(q);
        if (!querySnapshot.empty) {
          const doc = querySnapshot.docs[0];
          setPost({ id: doc.id, ...doc.data() } as BlogPost);
        } else {
          setPost(null);
        }
      } catch (error) {
        console.error('[BlogPostDetail Fetch Error]:', error);
      } finally {
        setLoading(false);
      }
    };

    const fetchSidebarData = async () => {
      try {
        const q = query(collection(db, 'posts'), where('status', 'in', ['published', 'active']));
        const snapshot = await getDocs(q);
        const postsData = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as BlogPost));
        postsData.sort((a, b) => {
          const timeA = (parseDateValue(a.publishedAt) || parseDateValue(a.createdAt))?.getTime() || 0;
          const timeB = (parseDateValue(b.publishedAt) || parseDateValue(b.createdAt))?.getTime() || 0;
          return timeB - timeA;
        });
        setRecentPosts(postsData.filter((p) => p.slug !== slug).slice(0, 5));

        const counts: Record<string, number> = {};
        postsData.forEach((p) => {
          if (p.category) counts[p.category] = (counts[p.category] || 0) + 1;
        });
        setAllCategories(Object.entries(counts).map(([name, count]) => ({ name, count })));
      } catch (error) {
        console.error('[BlogPostDetail Sidebar Error]:', error);
      }
    };

    fetchPost();
    fetchSidebarData();
    window.scrollTo(0, 0);
  }, [slug]);

  useEffect(() => {
    const fetchRelatedTours = async () => {
      if (!post) return;
      try {
        const q = query(collection(db, 'tours'), where('status', 'in', ['published', 'active']));
        const snapshot = await getDocs(q);
        const allTours = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Tour));

        const searchTags = (post.tags || []).map((t) => t.toLowerCase());
        const categoryKeyword = post.category ? post.category.toLowerCase() : '';
        const titleWords = post.title
          .toLowerCase()
          .replace(/[^\w\s]/g, '')
          .split(/\s+/)
          .filter(
            (w) =>
              w.length > 3 &&
              ![
                'with', 'your', 'bali', 'tour', 'best', 'trip', 'travel', 'guide',
                'from', 'each', 'what', 'where', 'when', 'them', 'that', 'this',
              ].includes(w)
          );

        const scoredTours = allTours.map((tour) => {
          let score = 0;
          const tourTitleLower = tour.title.toLowerCase();
          const tourDescLower = tour.description ? tour.description.toLowerCase() : '';
          const tourHighlights = (tour.highlights || []).map((h) => h.toLowerCase());

          searchTags.forEach((tag) => {
            if (tourTitleLower.includes(tag)) score += 5;
            if (tourDescLower.includes(tag)) score += 2;
            tourHighlights.forEach((h) => {
              if (h.includes(tag)) score += 3;
            });
          });

          if (categoryKeyword) {
            if (tourTitleLower.includes(categoryKeyword)) score += 5;
            if (tourDescLower.includes(categoryKeyword)) score += 2;
          }

          titleWords.forEach((word) => {
            if (tourTitleLower.includes(word)) score += 4;
            if (tourDescLower.includes(word)) score += 1;
          });

          if (score > 0 && tour.isPopular) score += 2;
          if (score > 0 && tour.rating) score += tour.rating / 5;
          return { tour, score };
        });

        let finalSelection: Tour[] = [];
        const positivelyScored = scoredTours.filter((item) => item.score > 0);
        if (positivelyScored.length > 0) {
          positivelyScored.sort((a, b) => b.score - a.score);
          finalSelection = positivelyScored.slice(0, 3).map((item) => item.tour);
        }

        if (finalSelection.length < 3) {
          const popularTours = allTours
            .filter((t) => !finalSelection.some((sel) => sel.id === t.id))
            .sort((a, b) => {
              if (a.isPopular && !b.isPopular) return -1;
              if (!a.isPopular && b.isPopular) return 1;
              const ratingDiff = (b.rating || 0) - (a.rating || 0);
              if (ratingDiff !== 0) return ratingDiff;
              return (b.reviewsCount || 0) - (a.reviewsCount || 0);
            });
          finalSelection = [...finalSelection, ...popularTours.slice(0, 3 - finalSelection.length)];
        }

        setMatchedTours(finalSelection.slice(0, 3));
      } catch (err) {
        console.error('Error fetching related tours for article:', err);
      }
    };

    fetchRelatedTours();
  }, [post]);

  // Extract TOC, assign heading IDs, and ensure inline article images resolve cleanly with proxy fallback
  useEffect(() => {
    if (!loading && post && contentRef.current) {
      const headingElements = contentRef.current.querySelectorAll('h1, h2, h3');
      const generatedToc: { level: number; text: string; id: string }[] = [];

      headingElements.forEach((el, index) => {
        const text = el.textContent || '';
        const id =
          text
            .toLowerCase()
            .replace(/[^\w\s-]/g, '')
            .replace(/\s+/g, '-') || `heading-${index}`;
        el.setAttribute('id', id);
        el.classList.add('scroll-mt-28');
        const level = parseInt(el.tagName.substring(1), 10);
        generatedToc.push({ level, text, id });
      });

      setToc(generatedToc);

      const imgElements = contentRef.current.querySelectorAll('img');
      imgElements.forEach((imgEl) => {
        imgEl.setAttribute('referrerpolicy', 'no-referrer');
        imgEl.setAttribute('loading', 'lazy');
        const rawSrc = imgEl.getAttribute('src') || '';
        if (isFirestoreMediaRef(rawSrc)) {
          void resolveFirebaseMediaUrl(rawSrc).then((resolved) => {
            if (resolved) imgEl.setAttribute('src', resolved);
          });
        } else if (rawSrc && rawSrc.includes('/cdn-cgi/image/')) {
          const clean = sanitizeImageUrl(rawSrc.replace(/^.*\/cdn-cgi\/image\/[^/]+\//, ''));
          if (clean) imgEl.setAttribute('src', clean);
        }

        imgEl.onerror = () => {
          const current = imgEl.getAttribute('src') || '';
          if (
            /^https?:\/\//i.test(current) &&
            !current.includes('/api/image-proxy') &&
            !imgEl.dataset.proxyTried
          ) {
            imgEl.dataset.proxyTried = '1';
            imgEl.setAttribute('src', `/api/image-proxy?url=${encodeURIComponent(current)}`);
          } else {
            imgEl.style.display = 'none';
          }
        };
      });
    }
  }, [loading, post]);

  const featuredImageUrl = useMemo(() => {
    if (!post?.featuredImage) return '';
    return sanitizeImageUrl(post.featuredImage.trim());
  }, [post?.featuredImage]);

  const readMinutes = useMemo(() => estimateReadMinutes(post?.content), [post?.content]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F2]">
        <Icons.Loader2 className="h-10 w-10 text-[#B86B1E] animate-spin" />
      </div>
    );
  }

  if (!post) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF7F2] px-6 text-center">
        <Icons.FileQuestion className="h-16 w-16 text-[#163326]/20 mb-5" />
        <h1 className="font-serif text-4xl font-semibold text-[#163326] mb-3 tracking-tight">
          Story Not Found
        </h1>
        <p className="text-[#525B55] max-w-md mb-8">
          The journal article you&apos;re looking for may have moved or been archived.
        </p>
        <Link
          to="/blog"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#163326] text-[#FAF7F2] text-sm font-semibold hover:bg-[#1E4332] transition-colors"
        >
          <Icons.ArrowLeft className="h-4 w-4" />
          Back to Journal
        </Link>
      </div>
    );
  }

  const [firstHalf, secondHalf] = splitHtmlContent(post.content);

  return (
    <div className="bg-[#FAF7F2] min-h-screen text-[#163326]">
      <Helmet>
        <title>{blogTitle}</title>
        <meta name="description" content={seoDescription} />
        <link rel="canonical" href={window.location.href} />
        <meta property="og:title" content={blogTitle} />
        <meta property="og:description" content={seoDescription} />
        {(featuredImageUrl || settings?.ogImage) && (
          <meta property="og:image" content={featuredImageUrl || settings?.ogImage || ''} />
        )}
        <meta property="og:url" content={window.location.href} />
        <meta property="og:type" content="article" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={blogTitle} />
        <meta name="twitter:description" content={seoDescription} />
        {(featuredImageUrl || settings?.ogImage) && (
          <meta name="twitter:image" content={featuredImageUrl || settings?.ogImage || ''} />
        )}
        {blogSchema && <script type="application/ld+json">{JSON.stringify(blogSchema)}</script>}
        <script type="application/ld+json">{JSON.stringify(breadcrumbSchema)}</script>
      </Helmet>

      {/* Breadcrumbs */}
      <nav className="pt-28 pb-5 border-b border-[#E6DDD0]">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6B746C]">
            <Link to="/" className="hover:text-[#163326] transition-colors">
              Home
            </Link>
            <Icons.ChevronRight className="h-3.5 w-3.5 text-[#163326]/30" />
            <Link to="/blog" className="hover:text-[#163326] transition-colors">
              Journal
            </Link>
            <Icons.ChevronRight className="h-3.5 w-3.5 text-[#163326]/30" />
            <span className="text-[#163326]/70 truncate max-w-xs sm:max-w-md">{post.title}</span>
          </div>
        </div>
      </nav>

      {/* Editorial Header */}
      <section className="pt-10 pb-10">
        <div className="max-w-7xl mx-auto px-6">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="max-w-4xl"
          >
            {post.category && (
              <Link
                to={`/blog?category=${encodeURIComponent(post.category)}`}
                className="inline-block text-xs font-semibold uppercase tracking-[0.18em] text-[#B86B1E] mb-4 hover:underline"
              >
                {post.category}
              </Link>
            )}

            <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] font-semibold text-[#163326] mb-6 tracking-tight leading-[1.12] [text-wrap:balance]">
              {post.title}
            </h1>

            {post.excerpt && (
              <p className="text-lg text-[#525B55] leading-relaxed max-w-3xl mb-7">
                {post.excerpt}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-medium text-[#6B746C]">
              <span className="font-semibold text-[#163326]">{post.author || siteName}</span>
              <span aria-hidden="true">·</span>
              <span>{formatEditorialDate(post)}</span>
              <span aria-hidden="true">·</span>
              <span>{readMinutes} min read</span>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Main Article & Sidebar */}
      <section className="pb-24">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid lg:grid-cols-[1fr_320px] gap-12 xl:gap-16 items-start">
            {/* Article Column */}
            <div className="min-w-0 space-y-10">
              {featuredImageUrl && (
                <div className="w-full rounded-2xl overflow-hidden border border-[#E6DDD0] bg-[#F3EDE2]">
                  <SmartImage
                    src={featuredImageUrl}
                    alt={post.title}
                    aspectRatio="video"
                    priority
                  />
                </div>
              )}

              <div ref={contentRef} className="space-y-10">
                <div
                  className="prose prose-lg max-w-none text-[#2D3B32] leading-[1.82]
                    prose-headings:font-serif prose-headings:font-semibold prose-headings:text-[#163326] prose-headings:tracking-tight
                    prose-h2:text-2xl prose-h2:sm:text-3xl prose-h2:mt-10 prose-h2:mb-4
                    prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-3
                    prose-p:mb-6 prose-p:leading-[1.82]
                    prose-a:text-[#B86B1E] prose-a:font-semibold prose-a:no-underline hover:prose-a:underline
                    prose-strong:text-[#163326]
                    prose-img:rounded-2xl prose-img:border prose-img:border-[#E6DDD0] prose-img:my-8
                    prose-ul:my-5 prose-li:my-1.5
                    prose-blockquote:border-l-2 prose-blockquote:border-[#B86B1E] prose-blockquote:bg-[#F3EDE2] prose-blockquote:py-4 prose-blockquote:px-6 prose-blockquote:rounded-r-xl prose-blockquote:text-[#163326] prose-blockquote:not-italic
                  "
                  dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(firstHalf) }}
                />

                {matchedTours.length > 0 && (
                  <div className="my-12 bg-[#F3EDE2] border border-[#E6DDD0] rounded-2xl p-6 md:p-8 space-y-6">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#B86B1E]">
                          Curated For This Story
                        </p>
                        <h3 className="font-serif text-2xl md:text-3xl font-semibold text-[#163326] mt-1.5 tracking-tight">
                          Related Bali Experiences
                        </h3>
                      </div>
                      <Link
                        to="/tours"
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#163326] hover:text-[#B86B1E] transition-colors"
                      >
                        Explore all tours
                        <Icons.ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>

                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                      {matchedTours.map((tour, index) => (
                        <TourCard key={tour.id} tour={tour} index={index} variant="modern" />
                      ))}
                    </div>
                  </div>
                )}

                {secondHalf && (
                  <div
                    className="prose prose-lg max-w-none text-[#2D3B32] leading-[1.82]
                      prose-headings:font-serif prose-headings:font-semibold prose-headings:text-[#163326] prose-headings:tracking-tight
                      prose-h2:text-2xl prose-h2:sm:text-3xl prose-h2:mt-10 prose-h2:mb-4
                      prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-3
                      prose-p:mb-6 prose-p:leading-[1.82]
                      prose-a:text-[#B86B1E] prose-a:font-semibold prose-a:no-underline hover:prose-a:underline
                      prose-strong:text-[#163326]
                      prose-img:rounded-2xl prose-img:border prose-img:border-[#E6DDD0] prose-img:my-8
                      prose-ul:my-5 prose-li:my-1.5
                      prose-blockquote:border-l-2 prose-blockquote:border-[#B86B1E] prose-blockquote:bg-[#F3EDE2] prose-blockquote:py-4 prose-blockquote:px-6 prose-blockquote:rounded-r-xl prose-blockquote:text-[#163326] prose-blockquote:not-italic
                    "
                    dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(secondHalf) }}
                  />
                )}
              </div>

              {/* Tags */}
              {post.tags && post.tags.length > 0 && (
                <div className="pt-8 border-t border-[#E6DDD0] flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6B746C] mr-2">
                    Topics
                  </span>
                  {post.tags.map((tag) => (
                    <Link
                      key={tag}
                      to={`/blog?search=${encodeURIComponent(tag)}`}
                      className="px-3.5 py-1.5 bg-[#F3EDE2] text-[#163326] text-xs font-medium rounded-lg border border-[#E6DDD0] hover:border-[#B86B1E] hover:text-[#B86B1E] transition-colors"
                    >
                      {tag}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Sidebar */}
            <aside className="space-y-10 lg:sticky lg:top-28">
              {toc.length > 0 && (
                <div className="border border-[#E6DDD0] rounded-2xl overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setIsTocOpen(!isTocOpen)}
                    className="w-full px-5 py-4 bg-[#F3EDE2]/70 flex items-center justify-between text-left"
                  >
                    <h3 className="text-xs font-semibold text-[#163326] uppercase tracking-[0.16em]">
                      In This Story
                    </h3>
                    <Icons.ChevronDown
                      className={cn(
                        'h-4 w-4 text-[#6B746C] transition-transform',
                        isTocOpen && 'rotate-180'
                      )}
                    />
                  </button>
                  {isTocOpen && (
                    <nav className="p-5 space-y-2.5 border-t border-[#E6DDD0]">
                      {toc.map((item, idx) => (
                        <a
                          key={idx}
                          href={`#${item.id}`}
                          className={cn(
                            'block text-sm leading-snug transition-colors hover:text-[#B86B1E]',
                            item.level === 3
                              ? 'pl-4 text-[#6B746C]'
                              : 'text-[#163326] font-medium'
                          )}
                        >
                          {item.text}
                        </a>
                      ))}
                    </nav>
                  )}
                </div>
              )}

              {/* Trip Planner Promo */}
              <div className="rounded-2xl bg-[#163326] text-[#FAF7F2] p-6 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#E2A96B]">
                  Tailored Itinerary
                </p>
                <h3 className="font-serif text-2xl font-semibold leading-snug">
                  Planning your own Bali route?
                </h3>
                <p className="text-sm text-[#E5DED1] leading-relaxed">
                  Answer a few conversational prompts and receive a day-by-day island plan built around your pace.
                </p>
                <Link
                  to="/planner"
                  className="inline-flex items-center gap-2 mt-2 px-5 py-2.5 rounded-full bg-[#B86B1E] text-white text-sm font-semibold hover:opacity-95 transition-opacity"
                >
                  Start Trip Planner
                  <Icons.ArrowRight className="h-4 w-4" />
                </Link>
              </div>

              {/* Categories */}
              {allCategories.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-[#163326] uppercase tracking-[0.16em] mb-4 pb-2 border-b border-[#E6DDD0]">
                    Categories
                  </h3>
                  <div className="space-y-2.5">
                    {allCategories.map((cat, i) => (
                      <Link
                        key={i}
                        to={`/blog?category=${encodeURIComponent(cat.name)}`}
                        className="flex items-center justify-between text-sm text-[#2D3B32] hover:text-[#B86B1E] transition-colors"
                      >
                        <span className="font-medium">{cat.name}</span>
                        <span className="text-xs text-[#6B746C]">{cat.count}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Posts */}
              {recentPosts.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-[#163326] uppercase tracking-[0.16em] mb-4 pb-2 border-b border-[#E6DDD0]">
                    More From The Journal
                  </h3>
                  <div className="space-y-5">
                    {recentPosts.map((rPost, i) => (
                      <Link key={rPost.id || i} to={`/blog/${rPost.slug}`} className="block group">
                        <h4 className="font-serif text-base font-semibold text-[#163326] group-hover:text-[#B86B1E] transition-colors leading-snug mb-1">
                          {rPost.title}
                        </h4>
                        <p className="text-xs text-[#6B746C]">{formatEditorialDate(rPost)}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      </section>
    </div>
  );
}
