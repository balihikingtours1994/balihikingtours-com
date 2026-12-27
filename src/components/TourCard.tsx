import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Heart, Star, Clock, MapPin, ArrowUpRight, ArrowRight, CheckCircle2 } from 'lucide-react';
import { cn } from '../lib/utils';
import FormattedPrice from './FormattedPrice';
import { Tour } from '../types';
import { motion } from 'motion/react';
import { db } from '../lib/convexDb';
import { doc, updateDoc, arrayUnion, arrayRemove } from '../lib/convexDb';
import { useSettings } from '../lib/SettingsContext';
import { useAuth } from '../lib/AuthContext';
import { useTourReviewStats } from '../lib/reviewStats';
import SmartImage from './SmartImage';
import { getTourStartingPriceInfo } from '../lib/pricingUtils';
import { getTourFormatLabel, resolveTourFormat } from '../lib/tourFilters';

interface TourCardProps {
  tour: Tour;
  index?: number;
  viewMode?: 'grid' | 'list';
  variant?: 'default' | 'minimal' | 'modern' | 'premium';
}

export default function TourCard({ tour, index = 0, viewMode = 'grid' }: TourCardProps) {
  const { labels, activePreset } = useSettings();
  const { user, profile, wishlist } = useAuth();
  const { rating: realRating, count: realReviewCount, hasReviews } = useTourReviewStats(tour);
  const navigate = useNavigate();

  const layout = activePreset.layoutTemplate;

  const isWishlisted = wishlist.includes(tour.id);
  const agentDiscount = profile?.role === 'agent' ? profile.discountRate || 0 : 0;

  const priceInfo = getTourStartingPriceInfo(tour);
  const basePrice = priceInfo.price;
  const originalPrice = priceInfo.originalPrice;
  const agentPrice = agentDiscount > 0 ? basePrice * (1 - agentDiscount / 100) : null;
  const hasDiscount = priceInfo.hasDiscount;
  const discountPercent = priceInfo.discountPercent;

  const imageLabel = labels.find((l) => l.id === tour.imageLabelId);
  const belowTitleLabel = labels.find((l) => l.id === tour.belowTitleLabelId);
  const priceLabel = labels.find((l) => l.id === tour.priceLabelId);
  const tourFormatLabel = getTourFormatLabel(resolveTourFormat(tour));

  const renderBelowTitleBadge = (className?: string) =>
    belowTitleLabel ? (
      <div className={cn('pt-1 flex', className)}>
        <span
          className="inline-block max-w-full truncate rounded-[5px] px-2 py-0.5 text-[10px] font-bold text-white leading-tight"
          style={{ backgroundColor: belowTitleLabel.color || 'var(--theme-primary, #B86B1E)' }}
        >
          {belowTitleLabel.name}
        </span>
      </div>
    ) : null;

  const renderPriceBadge = (className?: string) =>
    priceLabel ? (
      <span
        className={cn(
          'inline-block max-w-full truncate rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold text-white leading-tight',
          className
        )}
        style={{ backgroundColor: priceLabel.color || 'var(--theme-primary, #B86B1E)' }}
      >
        {priceLabel.name}
      </span>
    ) : null;

  const cacheTour = () => {
    try {
      if (tour.slug) {
        sessionStorage.setItem(`balitrava_tour_${tour.slug}`, JSON.stringify(tour));
      }
      if (tour.id) {
        sessionStorage.setItem(`balitrava_tour_${tour.id}`, JSON.stringify(tour));
      }
    } catch {
      // Ignore storage errors
    }
  };

  const toggleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!user) {
      navigate('/login');
      return;
    }

    const userRef = doc(db, 'users', user.uid);
    try {
      await updateDoc(userRef, {
        wishlist: isWishlisted ? arrayRemove(tour.id) : arrayUnion(tour.id),
      });
    } catch (err) {
      console.error('Error updating wishlist:', err);
    }
  };

  // =========================================================================
  // 1. AIRBNB PHOTO-FIRST UNBOXED CARD TEMPLATE
  // =========================================================================
  if (layout === 'airbnb') {
    return (
      <motion.article
        initial={{ opacity: 0, y: 10 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '40px' }}
        transition={{ duration: 0.3, delay: Math.min(index * 0.03, 0.18), ease: 'easeOut' }}
        className="group"
      >
        <Link
          to={`/tour/${tour.slug || tour.id}`}
          onClick={cacheTour}
          className={cn(
            'block transition-opacity',
            viewMode === 'list' && 'flex flex-col sm:flex-row gap-4 items-stretch'
          )}
        >
          {/* Borderless Rounded Photo Frame */}
          <div
            className={cn(
              'relative overflow-hidden bg-[var(--theme-surface)] rounded-[10px]',
              viewMode === 'grid' ? 'aspect-square' : 'sm:w-64 shrink-0 aspect-[4/3]'
            )}
            style={{ borderRadius: 'var(--theme-card-radius, 10px)' }}
          >
            <SmartImage
              src={tour.featuredImage || tour.gallery?.[0]}
              alt={tour.title}
              className="group-hover:scale-[1.04] transition-transform duration-500"
              aspectRatio="auto"
              containerClassName="h-full w-full"
              priority={index < 4}
            />

            {/* Floating Heart */}
            <button
              type="button"
              onClick={toggleWishlist}
              aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              className="absolute top-3 right-3 h-8 w-8 flex items-center justify-center rounded-[8px] transition-transform hover:scale-105 z-10"
            >
              <Heart
                className={cn(
                  'h-5 w-5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)] transition-colors',
                  isWishlisted
                    ? 'fill-[var(--theme-primary)] text-white'
                    : 'fill-black/45 text-white hover:fill-black/65'
                )}
              />
            </button>

            {/* White Frosted / Branded Top-Left Image Label */}
            {(imageLabel || tour.isPopular) && (
              <div className="absolute top-3 left-3 right-12 z-10 pointer-events-none flex">
                <span
                  className={cn(
                    'inline-flex items-center max-w-full truncate rounded-[6px] px-2.5 py-1 text-[11px] font-bold shadow-sm',
                    imageLabel?.color ? 'text-white' : 'bg-white/95 text-[#222222]'
                  )}
                  style={imageLabel?.color ? { backgroundColor: imageLabel.color } : undefined}
                >
                  {imageLabel ? imageLabel.name : 'Guest favorite'}
                </span>
              </div>
            )}
          </div>

          {/* Unboxed Clean Text Stack Below */}
          <div className={cn('pt-2.5 space-y-0.5 flex-1 min-w-0', viewMode === 'list' && 'py-1 flex flex-col justify-between')}>
            <div className="space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-semibold text-[var(--theme-ink)] truncate">
                  {tour.location || 'Bali, Indonesia'}
                </p>
                <span className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--theme-ink)] shrink-0 tabular-nums">
                  <Star className="h-3.5 w-3.5 fill-current text-[var(--theme-primary,#B86B1E)]" />
                  {hasReviews ? `${realRating.toFixed(1)} (${realReviewCount})` : 'New'}
                </span>
              </div>

              <h3 className="text-[14px] font-normal text-[var(--theme-muted)] leading-snug group-hover:text-[var(--theme-ink)] transition-colors">
                {tour.title}
              </h3>

              {renderBelowTitleBadge()}

              {tour.duration && (
                <p className="text-[13px] text-[var(--theme-muted)]">{tour.duration}</p>
              )}
            </div>

            <div className="pt-1 flex items-center gap-1.5 flex-wrap">
              <span className="text-[15px] font-bold text-[var(--theme-ink)] tabular-nums">
                <FormattedPrice amount={agentPrice || basePrice} />
              </span>
              <span className="text-[13px] text-[var(--theme-muted)]">per guest</span>
              {hasDiscount && !agentPrice && (
                <span className="text-xs text-[var(--theme-muted)] line-through tabular-nums ml-0.5">
                  <FormattedPrice amount={originalPrice} />
                </span>
              )}
              {renderPriceBadge()}
            </div>
          </div>
        </Link>
      </motion.article>
    );
  }

  // =========================================================================
  // 2. GETYOURGUIDE STRUCTURED MARKETPLACE CARD TEMPLATE
  // =========================================================================
  if (layout === 'getyourguide') {
    return (
      <motion.article
        initial={{ opacity: 0, y: 10 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '40px' }}
        transition={{ duration: 0.3, delay: Math.min(index * 0.03, 0.18), ease: 'easeOut' }}
        className="group h-full"
      >
        <Link
          to={`/tour/${tour.slug || tour.id}`}
          onClick={cacheTour}
          className={cn(
            'flex flex-col h-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-[10px] overflow-hidden transition-all duration-200 hover:shadow-[0_10px_28px_rgba(26,43,73,0.1)] hover:border-[var(--theme-secondary)]/30',
            viewMode === 'list' && 'md:flex-row'
          )}
          style={{ borderRadius: 'var(--theme-card-radius, 10px)' }}
        >
          {/* Image */}
          <div
            className={cn(
              'relative overflow-hidden bg-[var(--theme-surface)]',
              viewMode === 'grid' ? 'aspect-[16/10]' : 'md:w-72 shrink-0 aspect-[16/10] md:aspect-auto'
            )}
          >
            <SmartImage
              src={tour.featuredImage || tour.gallery?.[0]}
              alt={tour.title}
              className="group-hover:scale-105 transition-transform duration-500"
              aspectRatio="auto"
              containerClassName="h-full w-full"
              priority={index < 4}
            />
            <button
              type="button"
              onClick={toggleWishlist}
              aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              className="absolute top-2.5 right-2.5 h-8 w-8 rounded-[8px] bg-white/95 text-[#1A2B49] flex items-center justify-center shadow-sm hover:scale-105 transition-transform z-10"
            >
              <Heart className={cn('h-4 w-4', isWishlisted && 'fill-[var(--theme-primary)] text-[var(--theme-primary)]')} />
            </button>

            {(imageLabel || tour.isPopular) && (
              <div className="absolute top-2.5 left-2.5 right-12 z-10 pointer-events-none flex">
                <span
                  className="inline-block max-w-full truncate rounded-[6px] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-sm"
                  style={{ backgroundColor: imageLabel?.color || 'var(--theme-secondary)' }}
                >
                  {imageLabel ? imageLabel.name : 'Top rated'}
                </span>
              </div>
            )}
          </div>

          {/* Structured Excursion Details */}
          <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-muted)] truncate">
                {tour.location ? `${tourFormatLabel} · ${tour.location}` : `${tourFormatLabel} · Bali`}
              </p>

              <h3 className="text-[15px] font-bold text-[var(--theme-secondary)] leading-snug group-hover:text-[var(--theme-primary)] transition-colors">
                {tour.title}
              </h3>

              {renderBelowTitleBadge()}

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--theme-muted)] pt-0.5">
                {tour.duration && <span>{tour.duration}</span>}
                {tour.duration && <span aria-hidden="true">·</span>}
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="h-3 w-3" /> Free cancellation
                </span>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--theme-border)]">
              <div className="flex items-center gap-1.5 text-xs tabular-nums">
                <div className="inline-flex items-center gap-0.5 text-[var(--theme-primary,#B86B1E)]">
                  <Star className="h-3.5 w-3.5 fill-current" />
                </div>
                {hasReviews ? (
                  <>
                    <span className="font-bold text-[var(--theme-secondary)]">
                      {realRating.toFixed(1)}
                    </span>
                    <span className="text-[var(--theme-muted)]">
                      ({realReviewCount} {realReviewCount === 1 ? 'review' : 'reviews'})
                    </span>
                  </>
                ) : (
                  <span className="font-semibold text-[var(--theme-muted)]">New</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-[11px] text-[var(--theme-muted)]">From</span>
                  <span className="text-base font-extrabold text-[var(--theme-secondary)] tabular-nums">
                    <FormattedPrice amount={agentPrice || basePrice} />
                  </span>
                  <span className="text-[11px] text-[var(--theme-muted)]">per person</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {renderPriceBadge()}
                  {hasDiscount && !agentPrice && (
                    <span className="rounded-[6px] px-1.5 py-0.5 text-[10px] font-bold bg-[var(--theme-primary)]/10 text-[var(--theme-primary-text,var(--theme-primary))]">
                      -{discountPercent}%
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </Link>
      </motion.article>
    );
  }

  // =========================================================================
  // 3. KLOOK COMPACT MOBILE-FIRST APP CARD TEMPLATE
  // =========================================================================
  if (layout === 'klook') {
    return (
      <motion.article
        initial={{ opacity: 0, y: 8 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '40px' }}
        transition={{ duration: 0.25, delay: Math.min(index * 0.03, 0.16), ease: 'easeOut' }}
        className="group h-full"
      >
        <Link
          to={`/tour/${tour.slug || tour.id}`}
          onClick={cacheTour}
          className={cn(
            'flex flex-col h-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-[10px] overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.04)] hover:shadow-[0_10px_24px_rgba(0,0,0,0.08)] transition-all duration-200',
            viewMode === 'list' && 'sm:flex-row'
          )}
          style={{ borderRadius: 'var(--theme-card-radius, 10px)' }}
        >
          <div
            className={cn(
              'relative overflow-hidden bg-[var(--theme-surface)]',
              viewMode === 'grid' ? 'aspect-[4/3]' : 'sm:w-56 shrink-0 aspect-[4/3]'
            )}
          >
            <SmartImage
              src={tour.featuredImage || tour.gallery?.[0]}
              alt={tour.title}
              className="group-hover:scale-105 transition-transform duration-500"
              aspectRatio="auto"
              containerClassName="h-full w-full"
              priority={index < 4}
            />

            {(imageLabel || tour.isPopular) && (
              <div className="absolute top-2 left-2 right-11 z-10 pointer-events-none flex">
                <span
                  className="inline-block max-w-full truncate rounded-[6px] px-2 py-0.5 text-[10px] font-bold text-white shadow-sm"
                  style={{ backgroundColor: imageLabel?.color || 'var(--theme-primary)' }}
                >
                  {imageLabel ? imageLabel.name : 'Bestseller'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={toggleWishlist}
              aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              className="absolute top-2 right-2 h-7 w-7 sm:h-8 sm:w-8 rounded-[8px] bg-black/35 backdrop-blur-sm text-white flex items-center justify-center hover:bg-white hover:text-[var(--theme-primary)] transition-colors z-10"
            >
              <Heart className={cn('h-3.5 w-3.5', isWishlisted && 'fill-current text-[var(--theme-primary)]')} />
            </button>
          </div>

          <div className="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-between gap-2">
            <div className="space-y-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-[var(--theme-muted)] truncate">
                {tour.location || 'Bali'} {tour.duration ? `· ${tour.duration}` : ''}
              </p>
              <h3 className="text-[13px] sm:text-[15px] font-bold text-[var(--theme-ink)] leading-snug group-hover:text-[var(--theme-primary)] transition-colors">
                {tour.title}
              </h3>

              {renderBelowTitleBadge()}

              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[var(--theme-primary-text,var(--theme-primary))] tabular-nums">
                  <Star className="h-3 w-3 fill-current" />
                  {hasReviews ? realRating.toFixed(1) : 'New'}
                </span>
                {hasReviews && (
                  <span className="text-[10px] sm:text-[11px] text-[var(--theme-muted)] tabular-nums">
                    ({realReviewCount})
                  </span>
                )}
                <span className="hidden sm:inline-block rounded-[6px] bg-[var(--theme-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--theme-primary-text,var(--theme-primary))] ml-1">
                  Instant confirm
                </span>
              </div>
            </div>

            <div className="pt-1.5 flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-baseline gap-1 flex-wrap">
                <span className="text-[10px] text-[var(--theme-muted)]">From</span>
                <span className="text-sm sm:text-base font-extrabold text-[var(--theme-ink)] tabular-nums">
                  <FormattedPrice amount={agentPrice || basePrice} />
                </span>
                {hasDiscount && !agentPrice && (
                  <span className="text-[10px] sm:text-xs text-[var(--theme-muted)] line-through tabular-nums">
                    <FormattedPrice amount={originalPrice} />
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {renderPriceBadge()}
                {hasDiscount && !agentPrice && (
                  <span className="rounded-[6px] px-1.5 py-0.5 text-[10px] font-bold bg-[var(--theme-surface)] text-[var(--theme-primary-text,var(--theme-primary))]">
                    Save {discountPercent}%
                  </span>
                )}
              </div>
            </div>
          </div>
        </Link>
      </motion.article>
    );
  }

  // =========================================================================
  // 4. APPLE SHOWCASE GALLERY CARD TEMPLATE (Cupertino / Glass / Titanium / Minimal)
  // =========================================================================
  if (layout === 'apple') {
    const isDark = Boolean(activePreset.isDark);
    return (
      <motion.article
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '40px' }}
        transition={{ duration: 0.35, delay: Math.min(index * 0.04, 0.2), ease: 'easeOut' }}
        className="group h-full"
      >
        <Link
          to={`/tour/${tour.slug || tour.id}`}
          onClick={cacheTour}
          className={cn(
            'flex flex-col h-full rounded-[10px] overflow-hidden border transition-all duration-300 hover:-translate-y-1',
            isDark
              ? 'bg-[#181A20] border-[#2B2F3A] hover:border-[#3E4554]'
              : 'bg-[var(--theme-card)] border-[var(--theme-border)] shadow-[0_8px_28px_rgba(0,0,0,0.045)] hover:shadow-[0_18px_40px_rgba(0,0,0,0.09)]',
            viewMode === 'list' && 'md:flex-row'
          )}
          style={{ borderRadius: 'var(--theme-card-radius, 10px)' }}
        >
          <div
            className={cn(
              'relative overflow-hidden',
              isDark ? 'bg-[#111318]' : 'bg-[var(--theme-surface)]',
              viewMode === 'grid' ? 'aspect-[4/3]' : 'md:w-72 shrink-0 aspect-[4/3] md:aspect-auto'
            )}
          >
            <SmartImage
              src={tour.featuredImage || tour.gallery?.[0]}
              alt={tour.title}
              className="group-hover:scale-[1.05] transition-transform duration-700 ease-out"
              aspectRatio="auto"
              containerClassName="h-full w-full"
              priority={index < 4}
            />

            <button
              type="button"
              onClick={toggleWishlist}
              aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              className="absolute top-3.5 right-3.5 h-8 w-8 flex items-center justify-center rounded-[8px] bg-black/30 backdrop-blur-xl text-white border border-white/20 hover:bg-white hover:text-rose-500 transition-colors z-10"
            >
              <Heart className={cn('h-4 w-4', isWishlisted && 'fill-current text-rose-500')} />
            </button>

            {(imageLabel || tour.isPopular) && (
              <div className="absolute top-3.5 left-3.5 right-14 z-10 pointer-events-none flex">
                <span
                  className="inline-flex items-center max-w-full truncate rounded-[6px] backdrop-blur-xl border border-white/20 px-3 py-1 text-[11px] font-semibold text-white"
                  style={{ backgroundColor: imageLabel?.color || 'rgba(0,0,0,0.45)' }}
                >
                  {imageLabel ? imageLabel.name : 'Featured'}
                </span>
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--theme-muted)]">
                <span className="truncate">{tour.location || 'Bali'}</span>
                <span className="inline-flex items-center gap-1 shrink-0 text-[var(--theme-ink)] tabular-nums">
                  <Star className="h-3 w-3 fill-current text-[var(--theme-primary)]" />
                  {hasReviews ? `${realRating.toFixed(1)} (${realReviewCount})` : 'New'}
                </span>
              </div>

              <h3 className="text-lg font-bold tracking-tight text-[var(--theme-ink)] leading-snug">
                {tour.title}
              </h3>

              {renderBelowTitleBadge()}

              {tour.duration && (
                <p className="text-xs text-[var(--theme-muted)]">
                  {tour.duration} · {tourFormatLabel}
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-[var(--theme-border)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-[11px] text-[var(--theme-muted)]">Starting from</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-lg font-bold tracking-tight text-[var(--theme-ink)] tabular-nums">
                    <FormattedPrice amount={agentPrice || basePrice} />
                  </span>
                  {hasDiscount && !agentPrice && (
                    <span className="text-xs text-[var(--theme-muted)] line-through tabular-nums">
                      <FormattedPrice amount={originalPrice} />
                    </span>
                  )}
                  {renderPriceBadge()}
                </div>
              </div>

              <span
                className="h-9 w-9 rounded-[8px] flex items-center justify-center text-white transition-transform duration-300 group-hover:scale-105 shrink-0"
                style={{ backgroundColor: 'var(--theme-primary)' }}
              >
                <ArrowUpRight className="h-4 w-4" />
              </span>
            </div>
          </div>
        </Link>
      </motion.article>
    );
  }

  // =========================================================================
  // 5. EDITORIAL LUXURY PORTRAIT GALLERY CARD (Aman / Nordic / Golden Hour)
  // =========================================================================
  if (layout === 'editorial') {
    return (
      <motion.article
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '40px' }}
        transition={{ duration: 0.4, delay: Math.min(index * 0.05, 0.22), ease: 'easeOut' }}
        className="group"
      >
        <Link
          to={`/tour/${tour.slug || tour.id}`}
          onClick={cacheTour}
          className={cn(
            'block',
            viewMode === 'list' && 'flex flex-col md:flex-row gap-6 items-center'
          )}
        >
          {/* Tall Architectural 4:5 Portrait Frame */}
          <div
            className={cn(
              'relative overflow-hidden bg-[var(--theme-surface)] rounded-[10px]',
              viewMode === 'grid' ? 'aspect-[4/5]' : 'md:w-72 shrink-0 aspect-[4/5]'
            )}
            style={{ borderRadius: 'var(--theme-card-radius, 8px)' }}
          >
            <SmartImage
              src={tour.featuredImage || tour.gallery?.[0]}
              alt={tour.title}
              className="group-hover:scale-[1.04] transition-transform duration-700 ease-out"
              aspectRatio="auto"
              containerClassName="h-full w-full"
              priority={index < 4}
            />

            <button
              type="button"
              onClick={toggleWishlist}
              aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              className="absolute top-3.5 right-3.5 h-8 w-8 flex items-center justify-center rounded-[8px] bg-white/85 backdrop-blur-sm text-[var(--theme-ink)] hover:bg-white transition-colors z-10"
            >
              <Heart className={cn('h-4 w-4', isWishlisted && 'fill-[var(--theme-primary)] text-[var(--theme-primary)]')} />
            </button>

            {(imageLabel || tour.isPopular) && (
              <div className="absolute top-3.5 left-3.5 right-14 z-10 pointer-events-none flex">
                <span
                  className="inline-block max-w-full truncate rounded-[6px] backdrop-blur-md px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white"
                  style={{ backgroundColor: imageLabel?.color || 'rgba(0,0,0,0.55)' }}
                >
                  {imageLabel ? imageLabel.name : 'Signature'}
                </span>
              </div>
            )}
          </div>

          {/* Serene Magazine Typography Stack */}
          <div className="pt-4 space-y-2.5 flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-[0.16em] text-[var(--theme-muted)]">
              <span className="truncate">{tour.location || 'Bali'}</span>
              {tour.duration && <span className="shrink-0">{tour.duration}</span>}
            </div>

            <h3 className="text-xl font-serif font-semibold text-[var(--theme-ink)] leading-snug group-hover:text-[var(--theme-primary)] transition-colors">
              {tour.title}
            </h3>

            {renderBelowTitleBadge()}

            <div className="pt-3 border-t border-[var(--theme-border)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs uppercase tracking-[0.12em] text-[var(--theme-muted)]">From</span>
                <span className="text-base font-semibold text-[var(--theme-ink)] tabular-nums">
                  <FormattedPrice amount={agentPrice || basePrice} />
                </span>
                {renderPriceBadge()}
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--theme-muted)] tabular-nums shrink-0">
                <Star className="h-3 w-3 fill-current text-[var(--theme-primary)]" />
                {hasReviews ? `${realRating.toFixed(1)} (${realReviewCount})` : 'New'}
              </span>
            </div>
          </div>
        </Link>
      </motion.article>
    );
  }

  // =========================================================================
  // 6. JOYFUL BORDERLESS EDITORIAL CARD (Day-to-Day Sunrise / Sparkle / Tropic)
  // =========================================================================
  if (layout === 'joyful') {
    return (
      <motion.article
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '40px' }}
        transition={{ duration: 0.35, delay: Math.min(index * 0.04, 0.2), ease: 'easeOut' }}
        className="group"
      >
        <Link
          to={`/tour/${tour.slug || tour.id}`}
          onClick={cacheTour}
          className={cn(
            'block',
            viewMode === 'list' && 'flex flex-col md:flex-row gap-6 items-center'
          )}
        >
          <div
            className={cn(
              'relative overflow-hidden bg-[var(--theme-surface)]',
              viewMode === 'grid' ? 'aspect-[4/3]' : 'md:w-72 shrink-0 aspect-[4/3]'
            )}
            style={{ borderRadius: 'var(--theme-card-radius, 14px)' }}
          >
            <SmartImage
              src={tour.featuredImage || tour.gallery?.[0]}
              alt={tour.title}
              className="group-hover:scale-[1.04] transition-transform duration-500 ease-out"
              aspectRatio="auto"
              containerClassName="h-full w-full"
              priority={index < 4}
            />
            {imageLabel && (
              <div className="absolute top-3 left-3 right-14 z-10 pointer-events-none flex">
                <span
                  className="inline-block max-w-full truncate rounded-[6px] px-2.5 py-1 text-[11px] font-bold text-white shadow-sm"
                  style={{ backgroundColor: imageLabel.color || 'var(--theme-primary)' }}
                >
                  {imageLabel.name}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={toggleWishlist}
              aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              className="absolute top-3 right-3 h-9 w-9 rounded-full flex items-center justify-center bg-white/90 text-[#181816] shadow-sm hover:scale-105 transition-transform z-10"
            >
              <Heart
                className={cn(
                  'h-4 w-4',
                  isWishlisted && 'fill-[var(--theme-primary)] text-[var(--theme-primary)]'
                )}
              />
            </button>
          </div>

          <div className="pt-3.5 space-y-1.5 flex-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--theme-muted)]">
              <span className="truncate">{tour.location || 'Bali'}</span>
              {tour.duration && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0">{tour.duration}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums text-[var(--theme-ink)] font-semibold">
                <Star className="h-3 w-3 fill-[#F59E0B] text-[#F59E0B]" />
                {hasReviews ? `${realRating.toFixed(1)} (${realReviewCount})` : 'New'}
              </span>
            </div>

            <h3 className="text-lg sm:text-xl font-extrabold tracking-tight text-[var(--theme-ink)] leading-snug group-hover:text-[var(--theme-primary)] transition-colors">
              {tour.title}
            </h3>

            {renderBelowTitleBadge()}

            <div className="pt-1 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-base font-extrabold text-[var(--theme-ink)] tabular-nums">
                  <span className="text-xs font-medium text-[var(--theme-muted)] mr-1">From</span>
                  <FormattedPrice amount={agentPrice || basePrice} />
                </p>
                {renderPriceBadge()}
              </div>
              <span
                className="inline-flex items-center gap-1 text-xs font-bold transition-transform group-hover:translate-x-0.5 shrink-0"
                style={{ color: 'var(--theme-primary-text, var(--theme-primary))' }}
              >
                Explore <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </div>
        </Link>
      </motion.article>
    );
  }

  // =========================================================================
  // 7. VOYAGER MOBILE APP CARD (Clean Soft-Elevated Card + Circular Arrow CTA)
  // =========================================================================
  if (layout === 'voyager') {
    return (
      <motion.article
        initial={{ opacity: 0, y: 10 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '40px' }}
        transition={{ duration: 0.3, delay: Math.min(index * 0.03, 0.18), ease: 'easeOut' }}
        className="group h-full"
      >
        <Link
          to={`/tour/${tour.slug || tour.id}`}
          onClick={cacheTour}
          className={cn(
            'rounded-[18px] bg-[var(--theme-card)] border border-[var(--theme-border)] shadow-[0_6px_22px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_28px_rgba(15,23,42,0.1)] transition-all p-2.5 sm:p-3 h-full',
            viewMode === 'list' ? 'flex items-start gap-3 sm:gap-4' : 'flex flex-col'
          )}
          style={{ borderRadius: 'var(--theme-card-radius, 18px)' }}
        >
          <div
            className={cn(
              'relative overflow-hidden rounded-[14px] bg-[var(--theme-surface)] shrink-0',
              viewMode === 'list'
                ? 'w-[132px] h-[132px] sm:w-52 sm:h-[148px]'
                : 'h-[188px] sm:h-[196px] w-full'
            )}
          >
            <SmartImage
              src={tour.featuredImage || tour.gallery?.[0]}
              alt={tour.title}
              className="h-full w-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
              aspectRatio="auto"
              containerClassName="absolute inset-0 h-full w-full"
              priority={index < 4}
            />
            {imageLabel && (
              <div className="absolute top-2.5 left-2.5 right-12 z-10 pointer-events-none flex">
                <span
                  className="inline-block max-w-full truncate rounded-[6px] px-2 py-0.5 text-[10px] font-bold text-white shadow-sm"
                  style={{ backgroundColor: imageLabel.color || 'var(--theme-primary)' }}
                >
                  {imageLabel.name}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={toggleWishlist}
              aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/50 transition-colors z-10"
            >
              <Heart
                className={cn(
                  'h-4 w-4 transition-colors',
                  isWishlisted ? 'fill-rose-500 text-rose-500' : 'text-white'
                )}
              />
            </button>
          </div>

          <div
            className={cn(
              'flex flex-col justify-between flex-1 min-w-0 gap-2.5',
              viewMode === 'list' ? 'min-h-[132px] sm:min-h-[148px] py-0.5' : 'pt-3 px-1 pb-0.5'
            )}
          >
            <div>
              <h3 className="text-[14.5px] sm:text-[15.5px] font-bold text-[var(--theme-ink)] leading-snug break-words group-hover:text-[var(--theme-primary)] transition-colors">
                {tour.title}
              </h3>

              {renderBelowTitleBadge()}

              <div className="mt-1.5 flex items-start gap-1 text-xs text-[var(--theme-muted)]">
                <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span className="leading-tight break-words">{tour.location || 'Bali, Indonesia'}</span>
              </div>

              <div className="mt-1.5 flex items-center gap-1 text-xs">
                <Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B] shrink-0" />
                {hasReviews ? (
                  <span className="tabular-nums">
                    <span className="font-bold text-[var(--theme-ink)]">{realRating.toFixed(1)}</span>{' '}
                    <span className="text-[var(--theme-muted)]">
                      ({realReviewCount} {realReviewCount === 1 ? 'review' : 'reviews'})
                    </span>
                  </span>
                ) : (
                  <span className="font-bold text-[var(--theme-ink)]">
                    New
                  </span>
                )}
              </div>

              {tour.duration && (
                <div className="mt-1 flex items-center gap-1 text-xs text-[var(--theme-muted)]">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-tight break-words">{tour.duration}</span>
                </div>
              )}
            </div>

            <div className="flex items-end justify-between gap-2">
              <div className="min-w-0">
                {priceLabel && <div className="mb-0.5 flex">{renderPriceBadge()}</div>}
                <span className="text-[16px] sm:text-[17px] font-extrabold text-[var(--theme-ink)] tabular-nums">
                  <FormattedPrice amount={agentPrice || basePrice} />
                </span>
                <span className="text-[11px] font-medium text-[var(--theme-muted)] ml-1">/ person</span>
              </div>
              <span
                aria-hidden="true"
                className="h-9 w-9 rounded-full flex items-center justify-center text-white shrink-0 transition-transform group-hover:translate-x-0.5"
                style={{ backgroundColor: 'var(--theme-primary)' }}
              >
                <ArrowRight className="h-4 w-4" />
              </span>
            </div>
          </div>
        </Link>
      </motion.article>
    );
  }

  // =========================================================================
  // 0. ORIGINAL BALITRAVA DEFAULT CARD
  // =========================================================================
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '40px' }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.04, 0.24), ease: 'easeOut' }}
      className="group"
    >
      <Link
        to={`/tour/${tour.slug || tour.id}`}
        onClick={cacheTour}
        className={cn(
          'block rounded-[10px] bg-white border border-[#E6DDD0] overflow-hidden transition-all duration-300 hover:border-[#163326]/40 hover:shadow-[0_14px_34px_rgba(22,51,38,0.08)]',
          viewMode === 'list' && 'flex flex-col md:flex-row md:items-stretch'
        )}
      >
        {/* Image Container */}
        <div
          className={cn(
            'relative overflow-hidden bg-[#F3EDE2]',
            viewMode === 'grid' ? 'aspect-[4/3]' : 'md:w-72 shrink-0 aspect-[4/3] md:aspect-auto'
          )}
        >
          <SmartImage
            src={tour.featuredImage || tour.gallery?.[0]}
            alt={tour.title}
            className="group-hover:scale-105 transition-transform duration-500"
            aspectRatio="auto"
            containerClassName="h-full w-full"
            priority={index < 4}
          />

          {/* Wishlist Button */}
          <button
            type="button"
            onClick={toggleWishlist}
            aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
            className={cn(
              'absolute top-3 right-3 h-9 w-9 flex items-center justify-center rounded-[8px] backdrop-blur-md transition-colors z-10',
              isWishlisted ? 'bg-white text-rose-600 shadow-sm' : 'bg-[#163326]/55 text-white hover:bg-white hover:text-rose-600'
            )}
          >
            <Heart className={cn('h-4 w-4', isWishlisted && 'fill-current')} />
          </button>

          {/* Single subtle badge max (Top-Left, never overlapping wishlist button) */}
          {(imageLabel || tour.isPopular) && (
            <div className="absolute top-3 left-3 right-14 z-10 pointer-events-none flex">
              <span
                className="inline-block max-w-full truncate rounded-[6px] px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md"
                style={{ backgroundColor: imageLabel?.color ? `${imageLabel.color}E6` : 'rgba(22, 51, 38, 0.85)' }}
              >
                {imageLabel ? imageLabel.name : 'Popular'}
              </span>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="p-5 flex-1 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            {/* Unboxed Metadata Line */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5A6760]">
              {tour.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#B86B1E]" />
                  {tour.location}
                </span>
              )}
              {tour.location && tour.duration && <span aria-hidden="true">·</span>}
              {tour.duration && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-[#738079]" />
                  {tour.duration}
                </span>
              )}
            </div>

            <h3 className="text-base sm:text-lg font-bold text-[#163326] font-serif leading-snug group-hover:text-[#B86B1E] transition-colors">
              {tour.title}
            </h3>

            {renderBelowTitleBadge()}

            {viewMode === 'list' && tour.description && (
              <p className="text-sm text-[#5A6760] line-clamp-2 leading-relaxed">{tour.description}</p>
            )}
          </div>

          <div className="pt-3 border-t border-[#EFE8DC] flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-[#6B7871]">From</span>
                {renderPriceBadge()}
              </div>
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-lg font-bold text-[#163326] tabular-nums">
                  <FormattedPrice amount={agentPrice || basePrice} />
                </span>
                {hasDiscount && !agentPrice && (
                  <>
                    <span className="text-xs text-[#85918A] line-through tabular-nums">
                      <FormattedPrice amount={originalPrice} />
                    </span>
                    <span className="text-[11px] font-semibold text-[#B86B1E]">-{discountPercent}%</span>
                  </>
                )}
              </div>
            </div>

            <div className="inline-flex items-center gap-1 text-xs font-semibold text-[#15231C] tabular-nums shrink-0">
              <Star className="h-3.5 w-3.5 text-[var(--theme-primary,#B86B1E)] fill-current" />
              {hasReviews ? (
                <>
                  <span>{realRating.toFixed(1)}</span>
                  <span className="text-[#6B7871] font-normal">({realReviewCount})</span>
                </>
              ) : (
                <span>New</span>
              )}
            </div>
          </div>
        </div>
      </Link>
    </motion.article>
  );
}
