import { useState, useEffect, useRef } from 'react';
import { db, isQuotaExceededError, isFirestoreQuotaExhausted } from '../../lib/convexDb';
import { collection, query, where, getDocs } from '../../lib/convexDb';
import { BlogPost } from '../../types';
import { Link } from 'react-router-dom';
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, User } from 'lucide-react';
import {
  useSettings,
  defaultHomePageHeadings,
  interpolateSiteName,
} from '../../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../../lib/brandDefaults';
import { InlineSectionHeadingEditor } from './InlineHeroEditorModal';
import SmartImage from '../SmartImage';

const POSTS_CACHE_KEY = 'balitrava_home_posts_cache_v1';

export default function BlogSection() {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const copy = settings?.homePageHeadings?.journal || defaultHomePageHeadings.journal;
  const sliderRef = useRef<HTMLDivElement>(null);
  const [posts, setPosts] = useState<BlogPost[]>(() => {
    try {
      const cached = localStorage.getItem(POSTS_CACHE_KEY);
      if (cached) return JSON.parse(cached) as BlogPost[];
    } catch {
      // Ignore cache errors
    }
    return [];
  });

  useEffect(() => {
    if (isFirestoreQuotaExhausted()) return;
    let cancelled = false;

    (async () => {
      try {
        const q = query(collection(db, 'posts'), where('status', 'in', ['published', 'active']));
        const snapshot = await getDocs(q);
        if (cancelled) return;
        const postsData = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as BlogPost));
        postsData.sort((a, b) => {
          const toMs = (val: any): number => {
            if (!val) return 0;
            if (typeof val.toMillis === 'function') return val.toMillis();
            if (typeof val.seconds === 'number') return val.seconds * 1000;
            if (val instanceof Date) return val.getTime();
            return new Date(val).getTime() || 0;
          };
          return toMs(b.createdAt) - toMs(a.createdAt);
        });
        const top6 = postsData.slice(0, 6);
        setPosts(top6);
        try {
          localStorage.setItem(POSTS_CACHE_KEY, JSON.stringify(top6));
        } catch {
          // Ignore storage errors
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          console.warn('[BlogSection] Firestore daily read quota exceeded; using cached articles.');
        } else {
          console.error('[BlogSection Fetch Error]:', error);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const scrollMobileSlider = (direction: 'prev' | 'next') => {
    if (!sliderRef.current) return;
    const cardWidth = sliderRef.current.clientWidth * 0.84;
    sliderRef.current.scrollBy({
      left: direction === 'next' ? cardWidth : -cardWidth,
      behavior: 'smooth',
    });
  };

  if (posts.length === 0) return null;

  const ctaText = interpolateSiteName(
    copy.ctaLabel || defaultHomePageHeadings.journal.ctaLabel,
    siteName
  );

  return (
    <section className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-10 md:py-16">
      <div className="mb-6 sm:mb-8 flex items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#B86B1E]">
              {interpolateSiteName(
                copy.eyebrow || defaultHomePageHeadings.journal.eyebrow,
                siteName
              )}
            </p>
            <InlineSectionHeadingEditor
              sectionKey="journal"
              sectionLabel="Travel Journal Section"
              currentEyebrow={copy.eyebrow || defaultHomePageHeadings.journal.eyebrow}
              currentHeading={copy.heading || defaultHomePageHeadings.journal.heading}
              currentSubheading={copy.subheading || ''}
              currentCtaLabel={copy.ctaLabel || defaultHomePageHeadings.journal.ctaLabel}
              showCtaField
            />
          </div>
          <h2 className="text-2xl sm:text-4xl font-bold text-[#163326] font-serif mt-1.5">
            {interpolateSiteName(
              copy.heading || defaultHomePageHeadings.journal.heading,
              siteName
            )}
          </h2>
          {copy.subheading?.trim() && (
            <p className="mt-1.5 text-sm sm:text-base text-[#5A6760]">
              {interpolateSiteName(copy.subheading, siteName)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {posts.length > 1 && (
            <div className="flex md:hidden items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollMobileSlider('prev')}
                aria-label="Previous article"
                className="h-9 w-9 rounded-full border border-[var(--theme-border,#E6DDD0)] bg-[var(--theme-card,#FFFFFF)] text-[var(--theme-ink,#163326)] flex items-center justify-center active:scale-95 transition-transform"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollMobileSlider('next')}
                aria-label="Next article"
                className="h-9 w-9 rounded-full border border-[var(--theme-border,#E6DDD0)] bg-[var(--theme-card,#FFFFFF)] text-[var(--theme-ink,#163326)] flex items-center justify-center active:scale-95 transition-transform"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          <Link
            to="/blog"
            className="hidden sm:inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#D8CEC0] bg-white px-6 py-2.5 text-sm font-semibold text-[#163326] hover:border-[#163326] hover:bg-[#F3EDE2] transition-colors w-fit"
          >
            {ctaText} <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* Mobile Horizontal Snap Slider | Desktop 3-Column Grid */}
      <div
        ref={sliderRef}
        className="flex md:grid overflow-x-auto md:overflow-visible snap-x snap-mandatory scrollbar-hide gap-3.5 md:gap-6 md:grid-cols-3 pb-2 md:pb-0"
      >
        {posts.slice(0, 3).map((post) => (
          <Link
            key={post.id}
            to={`/blog/${post.slug}`}
            className="w-[80vw] max-w-[304px] md:w-auto md:max-w-none shrink-0 snap-start group flex flex-col rounded-2xl bg-white border border-[#E6DDD0] overflow-hidden hover:border-[#163326]/40 transition-all"
          >
            <div className="aspect-[16/10] bg-[#F3EDE2] overflow-hidden">
              <SmartImage
                src={post.featuredImage}
                alt={post.title}
                className="group-hover:scale-105 transition-transform duration-500"
                aspectRatio="auto"
                containerClassName="h-full w-full"
              />
            </div>

            <div className="p-5 sm:p-6 flex-1 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B7871]">
                {post.category && <span className="font-semibold text-[#B86B1E]">{post.category}</span>}
                {post.category && <span aria-hidden="true">·</span>}
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  {post.publishedAt?.toDate
                    ? post.publishedAt.toDate().toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : 'Recent'}
                </span>
                {post.author && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5" /> {post.author}
                    </span>
                  </>
                )}
              </div>

              <h3 className="text-base sm:text-lg font-bold text-[#163326] font-serif group-hover:text-[#B86B1E] transition-colors line-clamp-2 leading-snug">
                {post.title}
              </h3>

              {post.excerpt && (
                <p className="text-xs sm:text-sm text-[#4A5851] line-clamp-2 leading-relaxed">{post.excerpt}</p>
              )}
            </div>
          </Link>
        ))}
      </div>

      {/* Mobile "Read All Articles" Footer Link */}
      <div className="mt-5 sm:hidden">
        <Link
          to="/blog"
          className="inline-flex min-h-[42px] items-center gap-1.5 text-xs font-bold text-[var(--theme-primary-text,var(--theme-primary,#945213))] hover:underline"
        >
          {ctaText} <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </section>
  );
}
