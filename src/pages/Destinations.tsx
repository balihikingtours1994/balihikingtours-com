import { useState, useEffect } from 'react';
import { db } from '../lib/convexDb';
import { collection, onSnapshot } from '../lib/convexDb';
import { LocationMeta } from '../types';
import { Link } from 'react-router-dom';
import { MapPin, ArrowRight } from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { formatPageTitle } from '../lib/seoUtils';
import SmartImage from '../components/SmartImage';

export default function Destinations() {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const [locations, setLocations] = useState<LocationMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const pageTitle = formatPageTitle('Destinations', siteName, settings?.pageTitleFormat);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'locationMeta'),
      (snapshot) => {
        setLocations(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LocationMeta)));
        setLoading(false);
      },
      (error) => {
        console.error('[Destinations Snapshot Error]:', error);
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C]">
      <Helmet>
        <title>{pageTitle}</title>
        <meta
          name="description"
          content={`Explore Bali destinations with ${siteName}. From Ubud's emerald rice terraces to Uluwatu's limestone cliffs and Nusa Penida's coves.`}
        />
      </Helmet>

      {/* Editorial Header */}
      <section className="bg-[#163326] text-[#FAF7F2] pt-28 pb-16 md:pt-36 md:pb-20 px-4">
        <div className="container mx-auto max-w-4xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#E6B87A]">
            Across the Island
          </p>
          <h1 className="text-4xl sm:text-5xl font-bold font-serif mt-2">
            Explore Bali Destinations
          </h1>
          <p className="text-[#DCE3DD] max-w-2xl mt-3 text-base sm:text-lg leading-relaxed">
            Discover regions curated by local guides — from highland villages and volcanic peaks to hidden southern beaches.
          </p>
        </div>
      </section>

      <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-20">
        {loading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-56 bg-[#EFE8DC] rounded-2xl animate-pulse" />
            ))}
          </div>
        ) : locations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D8CEC0] bg-white px-6 py-16 text-center max-w-xl mx-auto">
            <MapPin className="h-10 w-10 text-[#B86B1E] mx-auto" />
            <h2 className="mt-4 text-xl font-bold text-[#163326] font-serif">
              Destinations Directory Updating
            </h2>
            <p className="mt-2 text-sm text-[#5A6760]">
              Locations added in the Admin Dashboard will appear here automatically.
            </p>
            <Link
              to="/tours"
              className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#163326] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1E4433]"
            >
              Browse All Tours <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {locations.map((loc: any) => (
              <Link
                key={loc.id}
                to={`/tours?location=${encodeURIComponent(loc.name)}`}
                className="group rounded-2xl bg-white border border-[#E6DDD0] overflow-hidden hover:border-[#163326]/40 transition-all flex flex-col"
              >
                {loc.image ? (
                  <div className="aspect-[16/10] bg-[#F3EDE2] overflow-hidden">
                    <SmartImage
                      src={loc.image}
                      alt={loc.name}
                      aspectRatio="auto"
                      containerClassName="h-full w-full"
                      className="group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                ) : (
                  <div className="h-28 bg-[#163326] p-6 flex items-end">
                    <MapPin className="h-6 w-6 text-[#E6B87A]" />
                  </div>
                )}
                <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-[#163326] font-serif group-hover:text-[#B86B1E] transition-colors">
                      {loc.name}
                    </h2>
                    <p className="mt-2 text-sm text-[#5A6760] leading-relaxed">
                      {loc.description || `Explore private day trips, cultural stops, and curated packages in ${loc.name}.`}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B86B1E]">
                    View experiences <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
