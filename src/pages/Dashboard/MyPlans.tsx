import React, { useState, useEffect } from 'react';
import { db, auth } from '../../lib/convexDb';
import { collection, query, where, getDocs, deleteDoc, doc } from '../../lib/convexDb';
import { Compass, Calendar, Trash2, ChevronRight, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function MyPlans() {
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchPlans = async () => {
      if (!auth.currentUser) return;
      
      try {
        const q = query(
          collection(db, 'saved_itineraries'),
          where('userId', '==', auth.currentUser.uid)
        );
        
        const querySnapshot = await getDocs(q);
        const fetchedPlans = querySnapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        }));

        fetchedPlans.sort((a: any, b: any) => {
          const getTimestampMillis = (val: any): number => {
            if (!val) return 0;
            if (val instanceof Date) return val.getTime();
            if (typeof val.toMillis === 'function') return val.toMillis();
            if (typeof val.seconds === 'number') return val.seconds * 1000;
            if (typeof val === 'string' || typeof val === 'number') return new Date(val).getTime() || 0;
            return 0;
          };
          return getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
        });
        
        setPlans(fetchedPlans);
      } catch (error) {
        console.error("Error fetching plans:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchPlans();
  }, []);

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'saved_itineraries', id));
      setPlans(prev => prev.filter(p => p.id !== id));
    } catch (error) {
      console.error("Delete error:", error);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[320px]">
        <div className="animate-spin rounded-full h-7 w-7 border-2 border-[#E6DDD0] border-t-[#163326]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E6DDD0]">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B86B1E] block mb-1">
            Custom Itineraries
          </span>
          <h1 className="text-2xl md:text-3xl font-bold text-[#15231C] tracking-tight font-serif">
            Saved Trip Plans
          </h1>
          <p className="text-xs md:text-sm text-[#5A6760] mt-1">
            Access and refine your custom day-by-day Bali travel itineraries.
          </p>
        </div>
        <Link
          to="/planner"
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#163326] text-white rounded-[8px] text-xs font-semibold hover:bg-[#1E4433] transition-colors self-start sm:self-auto"
        >
          <span>New Itinerary</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {plans.length === 0 ? (
        <div className="bg-white rounded-[10px] p-12 text-center border border-[#E6DDD0]">
          <div className="bg-[#FAF7F2] border border-[#E6DDD0] h-12 w-12 rounded-[8px] flex items-center justify-center mx-auto mb-3 text-[#163326]">
            <Compass className="h-5 w-5" />
          </div>
          <h3 className="text-base font-bold text-[#15231C]">No saved trip plans yet</h3>
          <p className="text-xs text-[#5A6760] mt-1 max-w-sm mx-auto">
            Use our Custom Trip Planner to build a personalized multi-day schedule across Ubud, Uluwatu, and Nusa Penida.
          </p>
          <Link 
            to="/planner"
            className="mt-5 inline-flex items-center gap-2 bg-[#163326] text-white px-5 py-2.5 rounded-[8px] text-xs font-semibold hover:bg-[#1E4433] transition-colors"
          >
            <span>Build Your First Plan</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden flex flex-col justify-between hover:border-[#D4C7B4] transition-colors group"
            >
              <div className="p-5">
                <div className="flex justify-between items-start mb-3">
                  <span className="bg-[#FAF7F2] border border-[#E6DDD0] text-[#B86B1E] px-2.5 py-1 rounded-[6px] text-[11px] font-semibold">
                    Custom Itinerary
                  </span>
                  <button 
                    onClick={() => handleDelete(plan.id)}
                    className="p-1.5 text-[#7D8B83] hover:text-[#9E3B33] hover:bg-[#FDF2F2] rounded-[6px] transition-colors cursor-pointer"
                    title="Delete plan"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <h3 className="text-lg font-bold text-[#15231C] mb-1.5 leading-snug group-hover:text-[#163326] transition-colors">
                  {plan.planTitle}
                </h3>
                <p className="text-[#5A6760] text-xs leading-relaxed line-clamp-2 mb-4">
                  {plan.summary}
                </p>

                <div className="flex items-center gap-1.5 text-xs text-[#7D8B83] tabular-nums">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>
                    Saved {plan.createdAt?.toDate ? plan.createdAt.toDate().toLocaleDateString() : 'Recently'}
                  </span>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD0] flex items-center justify-between">
                <Link 
                  to="/planner"
                  state={{ savedPlan: plan }}
                  className="text-[#163326] font-semibold text-xs inline-flex items-center gap-1 hover:text-[#B86B1E] transition-colors"
                >
                  <span>Open Itinerary</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
