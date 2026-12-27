import React, { useState } from 'react';
import { Mail, Phone, MapPin, Send, MessageSquare, Clock, Check, AlertCircle, Loader2 } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from '../lib/convexDb';
import { db } from '../lib/convexDb';
import { useSettings, defaultCompanyProfile } from '../lib/SettingsContext';
import { DEFAULT_BRAND_EMAIL, DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { Helmet } from 'react-helmet-async';
import { formatPageTitle } from '../lib/seoUtils';

export default function Contact() {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const cp = settings?.companyProfile || defaultCompanyProfile;
  const pageTitle = formatPageTitle('Contact Us', siteName, settings?.pageTitleFormat);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const cleanWhatsapp = (settings?.whatsappNumber || '').replace(/\D/g, '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);

    if (!name.trim() || !email.trim() || !message.trim()) {
      setStatus({ type: 'error', text: 'Please fill in your name, email address, and message.' });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      setStatus({ type: 'error', text: 'Please enter a valid email address.' });
      return;
    }

    setSubmitting(true);
    try {
      await addDoc(collection(db, 'inquiries'), {
        name: name.trim(),
        email: email.trim(),
        subject: subject.trim() || `General Inquiry — ${siteName}`,
        message: message.trim(),
        status: 'new',
        createdAt: serverTimestamp(),
      });
      setStatus({
        type: 'success',
        text: `Thank you, ${name.trim()}! Our ${siteName} concierge has received your message and will respond shortly.`,
      });
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      console.error('Error submitting inquiry:', err);
      setStatus({
        type: 'error',
        text: 'We could not send your inquiry right now. Please try emailing or messaging us on WhatsApp directly.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C]">
      <Helmet>
        <title>{pageTitle}</title>
        <meta
          name="description"
          content={`Get in touch with ${siteName}. Contact our travel concierge for private tours, custom itineraries, and booking assistance.`}
        />
      </Helmet>

      {/* Header */}
      <section className="bg-[#163326] text-[#FAF7F2] pt-28 pb-16 md:pt-36 md:pb-20">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-4xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#E6B87A]">
            {siteName} Concierge
          </p>
          <h1 className="text-4xl sm:text-5xl font-bold font-serif mt-2 leading-tight">
            Let&apos;s Plan Your Next Trip
          </h1>
          <p className="mt-3 text-base sm:text-lg text-[#DCE3DD] max-w-2xl">
            Questions about tiered group rates, custom pickup routes, or private itineraries? Reach our local team directly.
          </p>
        </div>
      </section>

      {/* Main Content */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-14 md:py-20">
        <div className="grid lg:grid-cols-12 gap-10 items-start">
          {/* Contact Cards */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl bg-white border border-[#E6DDD0] p-6 space-y-5">
              <h2 className="text-lg font-bold text-[#163326] font-serif">Direct Channels</h2>

              <div className="space-y-4 text-sm">
                <div className="flex items-start gap-3">
                  <Phone className="h-4 w-4 text-[#B86B1E] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs text-[#6B7871]">Phone</p>
                    <a
                      href={`tel:${settings?.supportPhone || ''}`}
                      className="font-semibold text-[#15231C] hover:text-[#B86B1E]"
                    >
                      {settings?.supportPhone || '+1 (555) 010-2030'}
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Mail className="h-4 w-4 text-[#B86B1E] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs text-[#6B7871]">Email</p>
                    <a
                      href={`mailto:${settings?.supportEmail || DEFAULT_BRAND_EMAIL}`}
                      className="font-semibold text-[#15231C] hover:text-[#B86B1E] break-all"
                    >
                      {settings?.supportEmail || DEFAULT_BRAND_EMAIL}
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <MapPin className="h-4 w-4 text-[#B86B1E] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs text-[#6B7871]">Office</p>
                    <p className="font-semibold text-[#15231C]">
                      {settings?.officeAddress || '123 Main Street, Suite 100'}
                    </p>
                  </div>
                </div>

                {cp.operatingHours && (
                  <div className="flex items-start gap-3">
                    <Clock className="h-4 w-4 text-[#B86B1E] shrink-0 mt-1" />
                    <div>
                      <p className="text-xs text-[#6B7871]">Operating Hours</p>
                      <p className="font-semibold text-[#15231C]">{cp.operatingHours}</p>
                    </div>
                  </div>
                )}
              </div>

              {cleanWhatsapp && (
                <a
                  href={`https://wa.me/${cleanWhatsapp}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#163326] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1E4433] transition-colors"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Message on WhatsApp</span>
                </a>
              )}
            </div>
          </div>

          {/* Wired Inquiry Form */}
          <div className="lg:col-span-8 rounded-2xl bg-white border border-[#E6DDD0] p-6 sm:p-10">
            <h2 className="text-2xl font-bold text-[#163326] font-serif mb-2">Send an Inquiry</h2>
            <p className="text-sm text-[#5A6760] mb-6">
              Share your travel dates, group size, or preferred region and we will reply within one business day.
            </p>

            {status && (
              <div
                role="status"
                className={`mb-6 flex items-start gap-2.5 rounded-xl border p-4 text-sm font-medium ${
                  status.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {status.type === 'success' ? (
                  <Check className="h-5 w-5 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                )}
                <span>{status.text}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="contact-name" className="text-xs font-semibold text-[#3C4B43]">
                    Full Name *
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full min-h-[46px] rounded-xl border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="contact-email" className="text-xs font-semibold text-[#3C4B43]">
                    Email Address *
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[46px] rounded-xl border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="contact-subject" className="text-xs font-semibold text-[#3C4B43]">
                  Subject
                </label>
                <input
                  id="contact-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Private tour inquiry, group booking, or custom itinerary"
                  className="w-full min-h-[46px] rounded-xl border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="contact-message" className="text-xs font-semibold text-[#3C4B43]">
                  Message *
                </label>
                <textarea
                  id="contact-message"
                  rows={5}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us about your travel dates, hotel area, and what you'd like to experience in Bali..."
                  className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF7F2] px-4 py-3 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-[#B86B1E] px-8 py-3 text-sm font-semibold text-white hover:bg-[#9E5A16] transition-colors disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span>{submitting ? 'Sending...' : 'Send Message'}</span>
              </button>
            </form>
          </div>
        </div>

        {/* Optional Dynamic Map Embed (strictly allowlisted Google Maps embed origin) */}
        {(() => {
          const rawMap = typeof cp.mapEmbedUrl === 'string' ? cp.mapEmbedUrl.trim() : '';
          let safeMapUrl = '';
          if (rawMap) {
            try {
              const parsed = new URL(rawMap);
              if (
                parsed.protocol === 'https:' &&
                parsed.hostname === 'www.google.com' &&
                parsed.pathname.startsWith('/maps/embed')
              ) {
                safeMapUrl = parsed.toString();
              }
            } catch {
              safeMapUrl = '';
            }
          }
          if (!safeMapUrl) return null;
          return (
            <div className="mt-12 rounded-2xl overflow-hidden border border-[#E6DDD0] bg-[#F3EDE2] aspect-[21/9]">
              <iframe
                src={safeMapUrl}
                width="100%"
                height="100%"
                style={{ border: 0 }}
                sandbox="allow-scripts allow-same-origin"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
                loading="lazy"
                title={`${siteName} Office Map`}
              />
            </div>
          );
        })()}
      </section>
    </div>
  );
}
