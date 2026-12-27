import { useState, useEffect, FormEvent, ChangeEvent } from 'react';
import {
  Star,
  MessageCircle,
  Camera,
  Loader2,
  User,
  Plus,
  X,
  ChevronRight,
} from 'lucide-react';
import { db, auth } from '../../lib/convexDb';
import { collection, addDoc, query, onSnapshot, serverTimestamp, doc, getDoc, where } from '../../lib/convexDb';
import { Review } from '../../types';
import { cn } from '../../lib/utils';
import { uploadImage } from '../../lib/r2Media';
import { refreshReviewStats } from '../../lib/reviewStats';
import SmartImage from '../SmartImage';
import { motion, AnimatePresence } from 'motion/react';

interface ReviewSectionProps {
  tourId: string;
}

const COUNTRIES = [
  'Australia',
  'United States',
  'United Kingdom',
  'Germany',
  'France',
  'Japan',
  'Singapore',
  'Malaysia',
  'China',
  'Indonesia',
  'Canada',
  'Netherlands',
  'Russia',
  'South Korea',
  'India',
  'Other',
];

export default function ReviewSection({ tourId }: ReviewSectionProps) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Form State
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [name, setName] = useState(auth.currentUser?.displayName || '');
  const [nationality, setNationality] = useState('');
  const [tourDate, setTourDate] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [userAvatar, setUserAvatar] = useState(auth.currentUser?.photoURL || '');
  const [honeypot] = useState(''); // Anti-spam honeypot
  const [formFeedback, setFormFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const [showAllModal, setShowAllModal] = useState(false);
  const [showWriteModal, setShowWriteModal] = useState(false);
  const [zoomedReviewImage, setZoomedReviewImage] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'reviews'), where('tourId', '==', tourId));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data = snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Review[];
        const filtered = data
          .filter((r: any) => r.status !== 'rejected')
          .sort((a: any, b: any) => {
            const timeA = a.createdAt?.seconds
              ? a.createdAt.seconds * 1000 + (a.createdAt.nanoseconds || 0) / 1000000
              : a.createdAt instanceof Date
              ? a.createdAt.getTime()
              : typeof a.createdAt === 'number'
              ? a.createdAt
              : 0;
            const timeB = b.createdAt?.seconds
              ? b.createdAt.seconds * 1000 + (b.createdAt.nanoseconds || 0) / 1000000
              : b.createdAt instanceof Date
              ? b.createdAt.getTime()
              : typeof b.createdAt === 'number'
              ? b.createdAt
              : 0;
            return timeB - timeA;
          });
        setReviews(filtered);
      },
      (error) => {
        console.error('Reviews snapshot error:', error);
      }
    );

    return unsubscribe;
  }, [tourId]);

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (images.length + files.length > 5) {
      setFormFeedback({ type: 'error', message: 'Maximum 5 images allowed per review.' });
      return;
    }

    setIsUploading(true);
    setFormFeedback(null);
    try {
      const uploadPromises = Array.from(files).map((file) => uploadImage(file));
      const urls = await Promise.all(uploadPromises);
      setImages((prev) => [...prev, ...urls]);
    } catch {
      setFormFeedback({ type: 'error', message: 'Failed to upload some images. Please try again.' });
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormFeedback(null);

    if (honeypot) {
      return;
    }

    if (!auth.currentUser) {
      setFormFeedback({ type: 'error', message: 'Please sign in to leave a review.' });
      return;
    }

    if (!nationality) {
      setFormFeedback({ type: 'error', message: 'Please select your nationality.' });
      return;
    }

    if (comment.length < 50) {
      setFormFeedback({
        type: 'error',
        message: 'Feedback is too short. Please provide at least 50 characters.',
      });
      return;
    }

    if (comment.length > 1000) {
      setFormFeedback({
        type: 'error',
        message: 'Feedback is too long. Please keep your review within 1,000 characters.',
      });
      return;
    }

    const repetitiveCharRegex = /(.)\1{9,}/;
    if (repetitiveCharRegex.test(comment)) {
      setFormFeedback({ type: 'error', message: 'Please provide a more natural review.' });
      return;
    }

    const words = comment.toLowerCase().split(/\s+/);
    const uniqueWords = new Set(words);
    if (words.length > 20 && uniqueWords.size / words.length < 0.3) {
      setFormFeedback({ type: 'error', message: 'Please provide a more detailed review.' });
      return;
    }

    setIsSubmitting(true);
    try {
      const tourSnap = await getDoc(doc(db, 'tours', tourId));
      const tourTitle = tourSnap.exists() ? tourSnap.data().title : 'Unknown Tour';

      await addDoc(collection(db, 'reviews'), {
        tourId,
        tourTitle,
        userId: auth.currentUser.uid,
        userName: name || 'Anonymous',
        userPhoto: userAvatar || auth.currentUser.photoURL || '',
        nationality,
        tourDate,
        rating,
        title,
        comment,
        image: images[0] || '',
        images: images,
        status: 'approved',
        createdAt: serverTimestamp(),
      });

      await refreshReviewStats();

      setFormFeedback({
        type: 'success',
        message: 'Review published! Thank you for sharing your experience.',
      });

      setComment('');
      setTitle('');
      setRating(5);
      setNationality('');
      setTourDate('');
      setImages([]);
      setUserAvatar(auth.currentUser?.photoURL || '');
    } catch (error) {
      console.error('Error adding review', error);
      setFormFeedback({ type: 'error', message: 'Failed to submit review. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const averageRating =
    reviews.filter((r) => r.rating).length > 0
      ? (reviews.reduce((acc, r) => acc + (r.rating || 0), 0) / reviews.length).toFixed(1)
      : '0';

  const previewReviews = reviews.slice(0, 4);

  return (
    <div id="reviews" className="space-y-5 scroll-mt-[116px]">
      {/* Header with stats and Write Review Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">Traveler reviews</h2>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-neutral-50 px-2 py-0.5 rounded-[6px] border border-neutral-200">
              <Star className="h-3 w-3 fill-[var(--theme-primary)] text-[var(--theme-primary)]" />
              <span className="text-xs font-bold text-[var(--theme-ink)] tabular-nums">{averageRating}</span>
            </div>
            <span className="text-xs text-neutral-500">
              {reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormFeedback(null);
            setShowWriteModal(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 border border-neutral-200 bg-white hover:bg-neutral-50 text-[var(--theme-ink)] px-4 py-2 rounded-[8px] font-semibold text-xs transition-colors cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" /> Write a Review
        </button>
      </div>

      {/* Two-Column Review Grid with Truncated Long Reviews */}
      {reviews.length === 0 ? (
        <div className="w-full py-12 bg-white rounded-[10px] border border-dashed border-neutral-200 text-center flex flex-col justify-center items-center">
          <MessageCircle className="h-9 w-9 text-neutral-300 mb-2" />
          <p className="text-sm font-semibold text-neutral-600">No reviews yet</p>
          <button
            type="button"
            onClick={() => setShowWriteModal(true)}
            className="mt-3 text-xs font-bold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline cursor-pointer"
          >
            Be the first to review
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {previewReviews.map((review) => (
              <div
                key={review.id}
                onClick={() => setShowAllModal(true)}
                className="bg-white p-3.5 sm:p-5 rounded-2xl flex flex-col justify-between border border-neutral-200 hover:border-neutral-300 hover:shadow-sm transition-all cursor-pointer min-w-0"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-0.5">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className={cn(
                            'h-3 w-3',
                            i < (review.rating || 5)
                              ? 'fill-[var(--theme-primary)] text-[var(--theme-primary)]'
                              : 'fill-neutral-200 text-neutral-200'
                          )}
                        />
                      ))}
                    </div>
                    {review.tourDate && (
                      <span className="text-[10px] font-medium text-neutral-400 truncate hidden sm:inline">
                        {review.tourDate}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    {review.title && (
                      <h4 className="text-xs sm:text-sm font-bold text-[var(--theme-ink)] leading-snug line-clamp-1">
                        {review.title}
                      </h4>
                    )}
                    <p className="text-xs sm:text-[13px] leading-relaxed text-neutral-600 line-clamp-3">
                      {review.comment}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pt-3 mt-3 border-t border-neutral-100">
                  <div className="h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-neutral-100 flex items-center justify-center text-[var(--theme-ink)] font-bold text-[11px] border border-neutral-200 overflow-hidden shrink-0">
                    {review.userPhoto ? (
                      <SmartImage
                        src={review.userPhoto}
                        alt={review.userName || 'Traveler'}
                        aspectRatio="auto"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      review.userName?.charAt(0) || <User className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h5 className="text-[11px] sm:text-xs font-bold text-[var(--theme-ink)] truncate">
                      {review.userName}
                    </h5>
                    <p className="text-[10px] text-neutral-500 truncate">
                      {review.nationality || 'Verified Traveler'}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* See All Reviews Button */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowAllModal(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-full border border-neutral-200 bg-white hover:border-neutral-400 hover:bg-neutral-50 px-6 py-2.5 text-xs sm:text-sm font-bold text-[var(--theme-ink)] transition-colors cursor-pointer"
            >
              <span>See all reviews ({reviews.length})</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* All Reviews Modal */}
      <AnimatePresence>
        {showAllModal && (
          <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAllModal(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 30 }}
              className="relative w-full max-w-3xl max-h-[88vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-neutral-200 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">All Traveler Reviews</h3>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--theme-primary)] tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-current" />
                      {averageRating}
                    </span>
                    <span className="text-xs text-neutral-500">
                      Based on {reviews.length} verified {reviews.length === 1 ? 'review' : 'reviews'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllModal(false)}
                  aria-label="Close reviews modal"
                  className="h-9 w-9 flex items-center justify-center bg-neutral-100 rounded-full text-[var(--theme-ink)] hover:bg-neutral-200 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
                {reviews.map((review) => (
                  <div
                    key={review.id}
                    className="flex gap-3.5 sm:gap-5 pb-6 border-b border-neutral-100 last:border-0 last:pb-0"
                  >
                    <div className="shrink-0">
                      <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-full bg-neutral-100 flex items-center justify-center text-[var(--theme-ink)] font-bold text-sm border border-neutral-200 overflow-hidden">
                        {review.userPhoto ? (
                          <SmartImage
                            src={review.userPhoto}
                            alt={review.userName || 'Traveler'}
                            aspectRatio="auto"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          review.userName?.charAt(0) || 'U'
                        )}
                      </div>
                    </div>
                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="text-sm sm:text-base font-bold text-[var(--theme-ink)]">
                            {review.userName}
                          </h4>
                          <div className="flex items-center gap-2 text-xs text-neutral-500">
                            <span>{review.nationality || 'Verified Guest'}</span>
                            {review.tourDate && (
                              <>
                                <span>·</span>
                                <span>{review.tourDate}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5">
                          {[...Array(5)].map((_, i) => (
                            <Star
                              key={i}
                              className={cn(
                                'h-3.5 w-3.5',
                                i < (review.rating || 5)
                                  ? 'fill-[var(--theme-primary)] text-[var(--theme-primary)]'
                                  : 'fill-neutral-200 text-neutral-200'
                              )}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {review.title && (
                          <h5 className="text-sm font-bold text-[var(--theme-ink)]">{review.title}</h5>
                        )}
                        <p className="text-sm leading-relaxed text-neutral-600 whitespace-pre-wrap">
                          {review.comment}
                        </p>
                      </div>

                      {review.images && review.images.length > 0 && (
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5 pt-1">
                          {review.images.map((img, i) => (
                            <button
                              type="button"
                              key={i}
                              onClick={() => setZoomedReviewImage(img)}
                              className="aspect-square rounded-xl overflow-hidden bg-neutral-100 border border-neutral-200 cursor-zoom-in"
                            >
                              <SmartImage
                                src={img}
                                alt={`Review photo ${i + 1}`}
                                aspectRatio="square"
                                className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Zoomed Review Photo Overlay */}
      <AnimatePresence>
        {zoomedReviewImage && (
          <div
            onClick={() => setZoomedReviewImage(null)}
            className="fixed inset-0 z-[220] bg-black/90 flex items-center justify-center p-4"
          >
            <button
              type="button"
              onClick={() => setZoomedReviewImage(null)}
              aria-label="Close image preview"
              className="absolute top-4 right-4 h-10 w-10 rounded-full bg-white/15 text-white flex items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="max-w-3xl max-h-[85vh] rounded-2xl overflow-hidden">
              <SmartImage
                src={zoomedReviewImage}
                alt="Review photo enlarged"
                aspectRatio="auto"
                className="max-h-[85vh] w-auto object-contain"
              />
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Write Review Modal */}
      <AnimatePresence>
        {showWriteModal && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 md:p-8">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowWriteModal(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl max-h-[90vh] bg-white rounded-[32px] shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="p-6 md:p-8 border-b border-gray-100 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-xl font-black text-gray-900 tracking-tight">Write a Review</h3>
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mt-1">
                    Share your experience with others
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWriteModal(false)}
                  className="h-10 w-10 flex items-center justify-center bg-gray-50 rounded-full text-gray-400 hover:text-gray-900 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {auth.currentUser ? (
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 md:p-8 space-y-6 no-scrollbar pb-10">
                  {formFeedback && (
                    <div
                      className={cn(
                        'rounded-2xl px-4 py-3 text-sm font-semibold',
                        formFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-red-50 text-red-700 border border-red-200'
                      )}
                    >
                      {formFeedback.message}
                    </div>
                  )}

                  {/* Rating Selector */}
                  <div className="flex flex-col items-center justify-center space-y-4 py-4 bg-gray-50/50 rounded-3xl border border-gray-100">
                    <span className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">
                      How was your experience?
                    </span>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setRating(s)}
                          className="transition-transform hover:scale-110 active:scale-90"
                        >
                          <Star
                            className={cn(
                              'h-10 w-10 transition-colors',
                              rating >= s
                                ? 'fill-[var(--theme-primary)] text-[var(--theme-primary)]'
                                : 'text-neutral-200 fill-neutral-100'
                            )}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                        Your Name
                      </label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. John Doe"
                        className="w-full bg-gray-50/50 border border-gray-100 rounded-2xl px-5 py-4 text-sm font-bold focus:bg-white focus:border-primary focus:outline-none transition-all"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                        Nationality
                      </label>
                      <select
                        required
                        value={nationality}
                        onChange={(e) => setNationality(e.target.value)}
                        className="w-full bg-gray-50/50 border border-gray-100 rounded-2xl px-5 py-4 text-sm font-bold focus:bg-white focus:border-primary focus:outline-none transition-all appearance-none"
                      >
                        <option value="">Select country</option>
                        {COUNTRIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                      Tour Date
                    </label>
                    <input
                      type="date"
                      required
                      value={tourDate}
                      onChange={(e) => setTourDate(e.target.value)}
                      className="w-full bg-gray-50/50 border border-gray-100 rounded-2xl px-5 py-4 text-sm font-bold focus:bg-white focus:border-primary focus:outline-none transition-all"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                      Headline
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Amazing sunrise trek!"
                      className="w-full bg-gray-50/50 border border-gray-100 rounded-2xl px-5 py-4 text-sm font-bold focus:bg-white focus:border-primary focus:outline-none transition-all"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                      Review Details
                    </label>
                    <textarea
                      required
                      rows={4}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Tell us about the guides, the locations, and the highlights of your trip..."
                      className="w-full bg-gray-50/50 border border-gray-100 rounded-2xl px-5 py-4 text-sm font-bold focus:bg-white focus:border-primary focus:outline-none transition-all resize-none leading-relaxed"
                    />
                  </div>

                  <div className="space-y-3">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                      Photos (Up to 5)
                    </label>
                    <div className="flex flex-wrap gap-3">
                      {images.map((url, idx) => (
                        <div key={idx} className="relative h-20 w-20 rounded-xl overflow-hidden border border-gray-100 group">
                          <SmartImage
                            src={url}
                            alt={`Review upload ${idx + 1}`}
                            aspectRatio="auto"
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                            className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="h-5 w-5 text-white" />
                          </button>
                        </div>
                      ))}
                      {images.length < 5 && (
                        <div className="relative h-20 w-20 rounded-xl border-2 border-dashed border-gray-200 flex flex-col items-center justify-center gap-1 bg-gray-50 transition-colors hover:border-primary cursor-pointer group">
                          {isUploading ? (
                            <Loader2 className="h-5 w-5 animate-spin text-primary" />
                          ) : (
                            <>
                              <Camera className="h-5 w-5 text-gray-400 group-hover:text-primary transition-colors" />
                              <span className="text-[8px] font-black text-gray-400 uppercase">Add</span>
                            </>
                          )}
                          <input
                            type="file"
                            multiple
                            accept="image/*"
                            disabled={isUploading}
                            onChange={handleImageUpload}
                            className="absolute inset-0 opacity-0 cursor-pointer"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || isUploading}
                    className="w-full bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white py-4 rounded-xl font-bold text-sm transition-colors active:scale-[0.99] disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="h-5 w-5 animate-spin" /> Submitting...
                      </span>
                    ) : (
                      'Submit Review'
                    )}
                  </button>
                </form>
              ) : (
                <div className="p-12 text-center space-y-6">
                  <div className="h-20 w-20 bg-neutral-50 rounded-full flex items-center justify-center mx-auto text-neutral-300">
                    <User className="h-10 w-10" />
                  </div>
                  <div className="space-y-2">
                    <h4 className="text-xl font-black text-[var(--theme-ink)] tracking-tight">Login Required</h4>
                    <p className="text-sm font-medium text-neutral-500">
                      Only verified guests who have booked with us can share their experiences.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => (window.location.href = '/login')}
                    className="bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white px-8 py-3.5 rounded-full font-bold text-xs uppercase tracking-widest transition-colors"
                  >
                    Sign In to Continue
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
