import React, { useState, useEffect } from 'react';
import { useOutletContext, Link } from 'react-router-dom';
import { 
  Heart, 
  MapPin, 
  Clock, 
  Star, 
  ArrowRight,
  ChevronRight,
  X
} from 'lucide-react';
import { collection, query, where, getDocs, doc, updateDoc, arrayRemove } from '../../lib/convexDb';
import { db } from '../../lib/convexDb';
import { Tour, UserProfile } from '../../types';
import SmartImage from '../../components/SmartImage';
import { useAllReviewStats, resolveTourReviewStat } from '../../lib/reviewStats';
import { formatPrice } from '../../lib/utils';
import { getTourStartingPriceInfo } from '../../lib/pricingUtils';

export default function Wishlist() {
  const { user, profile } = useOutletContext<{ user: any; profile: UserProfile }>();
  const [tours, setTours] = useState<Tour[]>([]);
  const [loading, setLoading] = useState(true);
  const reviewStats = useAllReviewStats();

  useEffect(() => {
    async function fetchTours() {
      if (!profile?.wishlist || profile.wishlist.length === 0) {
        setLoading(false);
        return;
      }

      try {
        const q = query(
          collection(db, 'tours'),
          where('id', 'in', profile.wishlist.slice(0, 10))
        );

        const snap = await getDocs(q);
        setTours(snap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() } as Tour)));
      } catch (err) {
        console.error('Error loading wishlist tours:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchTours();
  }, [profile]);

  const removeFromWishlist = async (tourId: string) => {
    if (!user) return;
    try {
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        wishlist: arrayRemove(tourId)
      });
      setTours(prev => prev.filter(t => t.id !== tourId));
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="pb-5 border-b border-[#E6DDD0]">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B86B1E] block mb-1">
          Curated Favorites
        </span>
        <h1 className="text-2xl md:text-3xl font-bold text-[#15231C] tracking-tight font-serif">
          Saved Wishlist
        </h1>
        <p className="text-xs md:text-sm text-[#5A6760] mt-1">
          Compare and book your saved private Bali tours and day trips.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-80 bg-white rounded-[10px] border border-[#E6DDD0] animate-pulse" />
          ))
        ) : tours.length > 0 ? (
          tours.map((tour) => {
            const stat = resolveTourReviewStat(reviewStats, tour);
            const displayPrice = getTourStartingPriceInfo(tour).price;

            return (
              <div
                key={tour.id}
                className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden hover:border-[#D4C7B4] transition-colors group flex flex-col"
              >
                <div className="relative h-52 overflow-hidden bg-[#F3EDE2]">
                  <SmartImage
                    src={tour.featuredImage || tour.gallery?.[0] || ''}
                    alt={tour.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div className="absolute top-3 right-3">
                    <button 
                      onClick={() => removeFromWishlist(tour.id)}
                      className="p-2 bg-white/95 border border-[#E6DDD0] rounded-[8px] text-[#9E3B33] hover:bg-[#FDF2F2] transition-colors cursor-pointer"
                      title="Remove from wishlist"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {tour.isPopular && (
                    <div className="absolute top-3 left-3">
                      <span className="px-2.5 py-1 bg-white/95 border border-[#E6DDD0] rounded-[6px] text-[11px] font-semibold text-[#163326]">
                        Guest Favorite
                      </span>
                    </div>
                  )}
                </div>

                <div className="p-5 flex flex-col flex-1">
                  <div className="flex items-center justify-between gap-2 mb-2 text-xs">
                    <div className="flex items-center gap-1 text-[#5A6760] truncate">
                      <MapPin className="h-3.5 w-3.5 text-[#7D8B83] shrink-0" />
                      <span className="truncate">{tour.location}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 tabular-nums">
                      <Star className="h-3.5 w-3.5 text-[var(--theme-primary,#B86B1E)] fill-[var(--theme-primary,#B86B1E)]" />
                      {stat.hasReviews ? (
                        <span className="font-semibold text-[#15231C]">
                          {stat.rating.toFixed(1)} <span className="text-[#7D8B83] font-normal">({stat.count})</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[#7D8B83]">New</span>
                      )}
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-[#15231C] mb-3 group-hover:text-[#163326] transition-colors">
                    {tour.title}
                  </h3>

                  <div className="flex items-center gap-3 mb-5 text-xs text-[#5A6760]">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[#7D8B83]" />
                      <span>{tour.duration}</span>
                    </div>
                  </div>

                  <div className="mt-auto pt-4 border-t border-[#E6DDD0] flex items-center justify-between">
                    <div className="tabular-nums">
                      <p className="text-[11px] text-[#7D8B83] leading-none mb-1">From</p>
                      <p className="text-lg font-bold text-[#15231C] leading-none">{formatPrice(displayPrice)}</p>
                    </div>
                    <Link 
                      to={`/tour/${tour.slug || tour.id}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#163326] text-white rounded-[8px] text-xs font-semibold hover:bg-[#1E4433] transition-colors"
                    >
                      <span>View Tour</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-full py-16 text-center bg-white rounded-[10px] border border-[#E6DDD0]">
            <div className="w-12 h-12 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center mx-auto mb-3 text-[#7D8B83]">
              <Heart className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-[#15231C] mb-1">Your wishlist is empty</h3>
            <p className="text-xs text-[#5A6760] mb-5 max-w-xs mx-auto">
              Tap the heart icon on any tour card to bookmark experiences for your upcoming Bali trip.
            </p>
            <Link 
              to="/tours" 
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors"
            >
              <span>Explore Tours</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
