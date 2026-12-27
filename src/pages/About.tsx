import { Link } from 'react-router-dom';
import { Target, Sparkles, ShieldCheck, ArrowRight, MapPin, Clock, Building2 } from 'lucide-react';
import { useSettings, defaultCompanyProfile } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { Helmet } from 'react-helmet-async';
import { formatPageTitle } from '../lib/seoUtils';
import SmartImage from '../components/SmartImage';

export default function About() {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const cp = settings?.companyProfile || defaultCompanyProfile;
  const pageTitle = formatPageTitle('About Us', siteName, settings?.pageTitleFormat);

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C]">
      <Helmet>
        <title>{pageTitle}</title>
        <meta
          name="description"
          content={`Learn more about ${siteName} — ${cp.tagline}. ${cp.shortBio}`}
        />
      </Helmet>

      {/* Editorial Hero */}
      <section className="bg-[#163326] text-[#FAF7F2] pt-28 pb-16 md:pt-36 md:pb-24">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#E6B87A]">
              About {siteName} {cp.foundedYear ? `· Est. ${cp.foundedYear}` : ''}
            </p>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold font-serif leading-[1.1] tracking-tight">
              {cp.aboutStoryTitle}
            </h1>
            <p className="text-base sm:text-lg text-[#DCE3DD] leading-relaxed">
              {cp.shortBio}
            </p>
          </div>

          {cp.stats && cp.stats.length > 0 && (
            <div className="mt-12 pt-8 border-t border-white/15 grid grid-cols-2 md:grid-cols-4 gap-6 max-w-4xl">
              {cp.stats.map((stat, idx) => (
                <div key={idx}>
                  <p className="text-2xl sm:text-3xl font-bold font-serif text-[#FAF7F2] tabular-nums">
                    {stat.value}
                  </p>
                  <p className="text-xs text-[#C7D3CA] mt-0.5">{stat.label}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Story + Optional Firebase Photo */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24">
        <div className="grid lg:grid-cols-12 gap-12 items-start">
          <div className={cp.aboutHeroImage ? 'lg:col-span-7 space-y-8' : 'lg:col-span-8 space-y-8'}>
            <div className="space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#B86B1E]">Our Story</p>
              <h2 className="text-3xl font-bold text-[#163326] font-serif">
                Authentic Hospitality Across Every Region of Bali
              </h2>
              <p className="text-[15px] sm:text-base text-[#3C4B43] leading-relaxed whitespace-pre-wrap">
                {cp.aboutStory}
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-6 pt-4">
              <div className="rounded-2xl bg-white border border-[#E6DDD0] p-6 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-[#F3EDE2] text-[#163326] flex items-center justify-center">
                  <Target className="h-5 w-5" />
                </div>
                <h3 className="text-lg font-bold text-[#163326] font-serif">Our Mission</h3>
                <p className="text-sm text-[#4A5851] leading-relaxed">{cp.mission}</p>
              </div>

              <div className="rounded-2xl bg-white border border-[#E6DDD0] p-6 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-[#F3EDE2] text-[#B86B1E] flex items-center justify-center">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h3 className="text-lg font-bold text-[#163326] font-serif">Our Vision</h3>
                <p className="text-sm text-[#4A5851] leading-relaxed">{cp.vision}</p>
              </div>
            </div>
          </div>

          <div className={cp.aboutHeroImage ? 'lg:col-span-5 space-y-6' : 'lg:col-span-4 space-y-6'}>
            {cp.aboutHeroImage && (
              <div className="rounded-2xl overflow-hidden border border-[#E6DDD0] aspect-[4/3] bg-[#F3EDE2]">
                <SmartImage
                  src={cp.aboutHeroImage}
                  alt={siteName}
                  aspectRatio="auto"
                  containerClassName="h-full w-full"
                />
              </div>
            )}

            <div className="rounded-2xl bg-[#F3EDE2] border border-[#E0D6C6] p-6 space-y-4">
              <h3 className="text-base font-bold text-[#163326] font-serif">Company Credentials</h3>
              <dl className="space-y-3 text-sm">
                {cp.legalName && (
                  <div className="flex items-start gap-2.5">
                    <Building2 className="h-4 w-4 text-[#B86B1E] shrink-0 mt-0.5" />
                    <div>
                      <dt className="text-xs text-[#6B7871]">Registered Entity</dt>
                      <dd className="font-semibold text-[#15231C]">{cp.legalName}</dd>
                    </div>
                  </div>
                )}
                {cp.licenseNumber && (
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="h-4 w-4 text-[#B86B1E] shrink-0 mt-0.5" />
                    <div>
                      <dt className="text-xs text-[#6B7871]">License Number</dt>
                      <dd className="font-semibold text-[#15231C] tabular-nums">{cp.licenseNumber}</dd>
                    </div>
                  </div>
                )}
                {settings?.officeAddress && (
                  <div className="flex items-start gap-2.5">
                    <MapPin className="h-4 w-4 text-[#B86B1E] shrink-0 mt-0.5" />
                    <div>
                      <dt className="text-xs text-[#6B7871]">Bali Office</dt>
                      <dd className="font-semibold text-[#15231C]">{settings.officeAddress}</dd>
                    </div>
                  </div>
                )}
                {cp.operatingHours && (
                  <div className="flex items-start gap-2.5">
                    <Clock className="h-4 w-4 text-[#B86B1E] shrink-0 mt-0.5" />
                    <div>
                      <dt className="text-xs text-[#6B7871]">Concierge Hours</dt>
                      <dd className="font-semibold text-[#15231C]">{cp.operatingHours}</dd>
                    </div>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* Core Values */}
      {cp.values && cp.values.length > 0 && (
        <section className="bg-[#F3EDE2] border-y border-[#E6DDD0] py-16 md:py-24">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#B86B1E]">
                What Guides Us
              </p>
              <h2 className="text-3xl font-bold text-[#163326] font-serif mt-1.5">Our Core Principles</h2>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {cp.values.map((val, idx) => (
                <div key={idx} className="rounded-2xl bg-[#FAF7F2] border border-[#E6DDD0] p-6 space-y-3">
                  <span className="text-xs font-bold text-[#B86B1E] tabular-nums">0{idx + 1}</span>
                  <h3 className="text-lg font-bold text-[#163326] font-serif">{val.title}</h3>
                  <p className="text-sm text-[#4A5851] leading-relaxed">{val.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* CTA */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-20">
        <div className="rounded-2xl bg-[#163326] text-[#FAF7F2] p-8 md:p-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold font-serif">Ready to plan your Bali journey?</h2>
            <p className="text-sm sm:text-base text-[#DCE3DD]">
              Browse our curated tours with transparent package pricing or speak directly with our local concierge.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/tours"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#B86B1E] px-6 py-3 text-sm font-semibold text-white hover:bg-[#9E5A16] transition-colors"
            >
              <span>Explore Tours</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/contact"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-white/25 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors"
            >
              Contact Concierge
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
