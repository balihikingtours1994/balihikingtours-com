import { useEffect, useState } from 'react';
import { useParams, useLocation, useSearchParams, Link } from 'react-router-dom';
import { db } from '../lib/convexDb';
import { doc, onSnapshot } from '../lib/convexDb';
import { Booking } from '../types';
import {
  ArrowRight,
  Check,
  CheckCircle,
  Clock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Printer,
  Search,
  XCircle,
} from 'lucide-react';
import FormattedPrice from '../components/FormattedPrice';
import SmartImage from '../components/SmartImage';
import { motion } from 'motion/react';
import { Helmet } from 'react-helmet-async';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { formatPageTitle } from '../lib/seoUtils';
import QRCode from 'react-qr-code';
import { getWhatsAppLink, generateBookingMessage } from '../lib/whatsappService';
import { parseMeetingPoint } from '../lib/utils';
import { formatBookingGuestsSummary, isSingleTandemBooking } from '../lib/pricingUtils';
import { safeHttpUrl } from '../lib/htmlSanitizer';

export default function BookingSuccess() {
  const { settings } = useSettings();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const voucherToken = searchParams.get('token') || '';
  const location = useLocation();
  const stateBooking = (location.state as { booking?: Booking } | null)?.booking || null;
  const [booking, setBooking] = useState<Booking | null>(
    stateBooking && (!id || stateBooking.id === id) ? stateBooking : null
  );
  const [loading, setLoading] = useState(!booking);
  const [commSettings, setCommSettings] = useState<any>(null);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'communicationSettings', 'global'), (snap) => {
      if (snap.exists()) setCommSettings(snap.data());
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    async function fetchData() {
      if (!id) {
        setLoading(false);
        return;
      }
      if (stateBooking && stateBooking.id === id) {
        setBooking(stateBooking);
        setLoading(false);
        return;
      }
      try {
        const url = voucherToken
          ? `/api/bookings/voucher/${encodeURIComponent(id)}?token=${encodeURIComponent(voucherToken)}`
          : `/api/bookings/voucher/${encodeURIComponent(id)}`;
        const res = await fetch(url, { credentials: 'same-origin' });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data?.booking) {
            setBooking(data.booking as Booking);
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [id, stateBooking, voucherToken]);

  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const bookingTitle = formatPageTitle(
    booking?.tourTitle ? `Booking Confirmation — ${booking.tourTitle}` : 'Booking Confirmation',
    siteName,
    settings?.pageTitleFormat
  );
  const bookingHelmet = (
    <Helmet>
      <title>{bookingTitle}</title>
      <meta property="og:site_name" content={siteName} />
    </Helmet>
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] text-[#15231C]">
        {bookingHelmet}
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#E85D1A] border-t-transparent" />
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] text-[#15231C] flex items-center justify-center px-4 py-20">
        {bookingHelmet}
        <div className="max-w-md w-full bg-white border border-[#E6DDD0] rounded-[10px] p-8 text-center">
          <h1 className="text-2xl sm:text-3xl font-bold text-[#163326] font-serif tracking-tight">
            Booking Not Found
          </h1>
          <p className="mt-3 text-sm text-[#5A6760] leading-relaxed">
            We couldn&apos;t find the reservation you were looking for. Double-check your voucher link or return to explore tours.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex items-center justify-center min-h-[44px] px-6 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white text-sm font-semibold transition-colors"
          >
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  if (booking.status !== 'confirmed') {
    const isProcessing = booking.status === 'pending' || booking.status === 'review_required';
    return (
      <div className="min-h-screen bg-[#FAF7F2] text-[#15231C] flex items-center justify-center px-4 py-12 sm:py-20">
        {bookingHelmet}
        <div className="max-w-lg w-full">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-[10px] border border-[#E6DDD0] p-6 sm:p-10 text-center"
          >
            <div className="h-14 w-14 bg-[#FFF4EC] border border-[#E6DDD0] rounded-[10px] flex items-center justify-center mx-auto mb-6">
              {isProcessing ? (
                <Clock className="h-7 w-7 text-[#E85D1A]" />
              ) : (
                <XCircle className="h-7 w-7 text-rose-600" />
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-[#163326] font-serif tracking-tight">
              {isProcessing ? 'Booking Processing' : `Booking ${booking.status}`}
            </h1>

            {booking.id && (
              <div className="mt-4 pt-4 border-t border-[#E6DDD0]">
                <p className="text-xs font-medium text-[#6B7871]">Booking Reference</p>
                <p className="mt-0.5 text-lg font-mono font-bold text-[#E85D1A] tabular-nums">
                  #{booking.id}
                </p>
              </div>
            )}

            <div className="mt-6 space-y-5 text-sm text-[#5A6760] leading-relaxed">
              {isProcessing ? (
                <>
                  <p className="text-[#15231C]">
                    We&apos;ve sent an email to{' '}
                    <span className="font-semibold text-[#163326]">
                      {booking.customerData?.email || 'your email address'}
                    </span>{' '}
                    with your next steps:
                  </p>

                  <ul className="text-left bg-[#FAF7F2] border border-[#E6DDD0] p-4 sm:p-5 rounded-[10px] space-y-3 text-sm text-[#15231C]">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle className="h-4 w-4 text-[#E85D1A] shrink-0 mt-0.5" />
                      <span>Detailed summary of your trip details</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle className="h-4 w-4 text-[#E85D1A] shrink-0 mt-0.5" />
                      <span>Step-by-step instructions on how to complete payment</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle className="h-4 w-4 text-[#E85D1A] shrink-0 mt-0.5" />
                      <span>Voucher download link once payment is verified</span>
                    </li>
                  </ul>

                  <p className="text-xs text-[#5A6760] bg-[#FFF4EC] border border-[#E6DDD0] p-3.5 rounded-[8px] text-left">
                    <span className="font-semibold text-[#163326]">Tip:</span> To manage your trips easily,{' '}
                    <Link to="/auth?mode=signup" className="text-[#E85D1A] font-semibold underline underline-offset-2">
                      create an account
                    </Link>{' '}
                    using the same email address from this booking.
                  </p>
                </>
              ) : (
                <p>
                  This booking is currently {booking.status}. Vouchers are only available for confirmed reservations.
                </p>
              )}
            </div>

            <div className="mt-8 grid gap-2.5">
              <Link
                to="/customer/bookings"
                className="w-full min-h-[44px] bg-[#E85D1A] hover:bg-[#D14E10] text-white rounded-[8px] flex items-center justify-center gap-2 font-semibold text-sm transition-colors group"
              >
                Go to Dashboard
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>

              <Link
                to={`/track-booking?id=${booking.id}`}
                className="w-full min-h-[44px] bg-white border border-[#E6DDD0] hover:bg-[#F3EDE2] text-[#15231C] rounded-[8px] flex items-center justify-center gap-2 font-semibold text-sm transition-colors"
              >
                <Search className="h-4 w-4 text-[#5A6760]" />
                Track Without Account
              </Link>

              <Link
                to="/"
                className="w-full min-h-[44px] text-[#5A6760] hover:text-[#15231C] rounded-[8px] flex items-center justify-center font-medium text-sm transition-colors"
              >
                Return Home
              </Link>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  const whatsappHref = settings?.supportPhone
    ? (() => {
        const template =
          commSettings?.whatsappTemplates?.booking_status_updated?.message ||
          'Hi, I have a question about my booking {{bookingId}} for {{tourTitle}}.';
        const message = generateBookingMessage(template, booking);
        return getWhatsAppLink(settings.supportPhone, message);
      })()
    : null;

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C] py-8 sm:py-12 px-4 booking-success-page print:p-0 print:bg-white">
      {bookingHelmet}
      <div className="mx-auto max-w-4xl print:max-w-none">
        {/* Completed 5-Step Progress Indicator - Hidden on Print */}
        <nav
          aria-label="Checkout progress"
          className="mb-6 bg-white rounded-[10px] border border-[#E6DDD0] px-4 py-3 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar no-print"
        >
          {[
            { label: 'Pick a package', shortLabel: 'Package' },
            { label: 'Pick add ons', shortLabel: 'Add-ons' },
            { label: 'Guest Info', shortLabel: 'Guest' },
            { label: 'Payment', shortLabel: 'Payment' },
            { label: 'Confirmation', shortLabel: 'Done' },
          ].map((item, idx, arr) => {
            const isLast = idx === arr.length - 1;
            return (
              <div key={item.label} className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <span
                  className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    isLast ? 'bg-[#E85D1A] text-white' : 'bg-[#163326] text-white'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span
                  className={`text-xs font-semibold whitespace-nowrap ${
                    isLast ? 'text-[#15231C]' : 'text-[#163326]'
                  }`}
                >
                  <span className="hidden md:inline">{item.label}</span>
                  <span className="md:hidden">{item.shortLabel}</span>
                </span>
                {!isLast && <div className="h-px w-3 sm:w-6 bg-[#E85D1A] shrink-0" />}
              </div>
            );
          })}
        </nav>

        {/* Top Header Actions - Hidden on Print */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end mb-6 sm:mb-8 gap-4 no-print">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#163326] font-serif tracking-tight">
              Booking Confirmed
            </h1>
            <p className="text-sm text-[#5A6760] mt-1">
              Your reservation is confirmed. Save or print your voucher below.
            </p>
          </div>
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] px-5 text-sm font-semibold text-white transition-colors"
            >
              <Printer className="h-4 w-4" />
              Print Voucher
            </button>
            <Link
              to="/"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] rounded-[8px] bg-white border border-[#E6DDD0] hover:bg-[#F3EDE2] px-5 text-sm font-semibold text-[#15231C] transition-colors"
            >
              Explore More
            </Link>
          </div>
        </div>

        {/* VOUCHER CARD */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden voucher-card print:border-gray-200 print:rounded-none"
        >
          {/* Voucher Brand & Reference Header */}
          <div className="p-6 sm:p-8 border-b border-[#E6DDD0] bg-[#FAF7F2]/60 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-5 print:p-6 print:bg-white">
            <div className="flex flex-col gap-2">
              {settings?.logoURL ? (
                <div className="h-10 sm:h-11 w-40 flex items-center">
                  <SmartImage
                    src={settings.logoURL}
                    alt={siteName}
                    aspectRatio="auto"
                    objectFit="contain"
                    containerClassName="h-full w-auto bg-transparent mix-blend-multiply"
                    className="h-full w-auto object-contain"
                    priority
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-[8px] bg-[#E85D1A] flex items-center justify-center text-white font-serif font-bold text-lg">
                    {siteName.charAt(0)}
                  </div>
                  <span className="text-xl font-bold text-[#163326] font-serif tracking-tight">
                    {siteName}
                  </span>
                </div>
              )}
              <p className="text-xs font-semibold text-[#E85D1A]">
                Official Experience Voucher
              </p>
            </div>

            <div className="sm:text-right border-t sm:border-t-0 border-[#E6DDD0] pt-4 sm:pt-0 w-full sm:w-auto flex sm:block items-baseline justify-between">
              <p className="text-xs font-medium text-[#6B7871]">Voucher Reference</p>
              <p className="text-xl sm:text-2xl font-mono font-bold text-[#15231C] tracking-tight tabular-nums sm:mt-0.5">
                #{booking.id.slice(-8).toUpperCase()}
              </p>
            </div>
          </div>

          {/* Voucher Body */}
          <div className="p-6 sm:p-8 print:p-6">
            <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_0.95fr] gap-8 lg:gap-10 print:gap-6">
              {/* Left Details Column */}
              <div className="space-y-6">
                <div className="voucher-section">
                  <p className="text-xs font-medium text-[#6B7871]">Experience</p>
                  <h2 className="mt-1 text-2xl sm:text-3xl font-bold text-[#163326] font-serif leading-tight tracking-tight print:text-2xl">
                    {booking.tourTitle}
                  </h2>
                  {booking.packageName && (
                    <div className="mt-2.5 flex items-center gap-2 text-sm font-medium text-[#5A6760]">
                      <CheckCircle className="h-4 w-4 text-[#E85D1A] shrink-0" />
                      <span>{booking.packageName}</span>
                    </div>
                  )}
                </div>

                {/* Key Trip Metadata Grid */}
                <div className="grid grid-cols-2 gap-x-6 gap-y-5 py-5 border-y border-[#E6DDD0] voucher-section">
                  <div>
                    <p className="text-xs font-medium text-[#6B7871]">Date</p>
                    <p className="mt-1 text-sm sm:text-base font-semibold text-[#15231C] tabular-nums">
                      {booking.date}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#6B7871]">Arrival</p>
                    <p className="mt-1 text-sm sm:text-base font-semibold text-[#15231C] tabular-nums">
                      {booking.time || 'TBA'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#6B7871]">Guests</p>
                    <p className="mt-1 text-sm sm:text-base font-semibold text-[#15231C] tabular-nums">
                      {isSingleTandemBooking(booking)
                        ? formatBookingGuestsSummary(booking)
                        : `${booking.participants.adults + booking.participants.children} Guests`}
                    </p>
                    {isSingleTandemBooking(booking) && booking.rideOptions?.tierLabel && (
                      <p className="text-xs text-[#6B7871] mt-0.5">
                        Rate tier: {booking.rideOptions.tierLabel}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#6B7871]">Payment</p>
                    <p
                      className={`mt-1 text-sm sm:text-base font-semibold ${
                        booking.paymentStatus === 'paid'
                          ? 'text-[#163326]'
                          : 'text-[#E85D1A]'
                      }`}
                    >
                      {booking.paymentStatus === 'paid' ? 'Fully Paid' : 'Pay on Arrival / Pending'}
                    </p>
                  </div>
                </div>

                {/* Transport & Location Details */}
                <div className="space-y-2.5 voucher-section">
                  {(() => {
                    const snap = booking.packageSnapshot;
                    const upgradedToPrivate =
                      Boolean(booking.selectedTransport) &&
                      snap?.transferMode === 'shared_transfer' &&
                      booking.selectedTransport?.upgradesToPrivate !== false;
                    const isMeetingPoint =
                      snap?.transferMode === 'private_transfer' || upgradedToPrivate
                        ? false
                        : snap?.transferMode === 'meet_on_location' ||
                          snap?.transferMode === 'shared_transfer'
                        ? true
                        : !booking.customerData?.pickupAddress ||
                          booking.selectedTransport?.type === 'meet' ||
                          booking.selectedTransport?.name?.toLowerCase().includes('own transport') ||
                          booking.selectedTransport?.name?.toLowerCase().includes('meet on location') ||
                          booking.customerData.pickupAddress.includes('Meet') ||
                          booking.customerData.pickupAddress.toLowerCase().includes('basecamp') ||
                          booking.customerData.pickupAddress.toLowerCase().includes('operation') ||
                          booking.customerData.pickupAddress.includes('maps.app.goo.gl') ||
                          booking.customerData.pickupAddress.includes('google.com/maps');

                    const transferModeLabel =
                      upgradedToPrivate
                        ? 'Private Pickup (Upgraded)'
                        : snap?.transferMode === 'meet_on_location'
                        ? 'Meet on Location (Own Transport)'
                        : snap?.transferMode === 'shared_transfer'
                        ? 'Shared Transfer · Meeting Point'
                        : snap?.transferMode === 'private_transfer'
                        ? 'Private Hotel / Villa Pickup'
                        : null;

                    const ticketStatusLabel =
                      snap?.ticketsIncluded === true
                        ? 'Entrance Tickets Included'
                        : snap?.ticketsIncluded === false
                        ? 'Tickets Pay on Site'
                        : null;

                    const logisticsMeta = [transferModeLabel, ticketStatusLabel]
                      .filter(Boolean)
                      .join(' · ');

                    if (isMeetingPoint) {
                      const mp = parseMeetingPoint(
                        snap?.meetingPoint || booking.customerData?.pickupAddress
                      );
                      const finalMapUrl = safeHttpUrl(snap?.meetingPointMapUrl || mp.url);
                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-medium text-[#6B7871]">
                              Meeting Point Location
                            </p>
                            {logisticsMeta && (
                              <span className="text-xs font-semibold text-[#163326]">
                                {logisticsMeta}
                              </span>
                            )}
                          </div>
                          <div className="bg-[#FAF7F2] rounded-[10px] p-4 border border-[#E6DDD0] space-y-2.5">
                            <div className="flex items-start gap-2.5">
                              <MapPin className="h-4 w-4 shrink-0 text-[#E85D1A] mt-0.5" />
                              <div className="space-y-1 min-w-0">
                                <span className="text-sm font-semibold text-[#15231C] block">
                                  {snap?.meetingPoint || mp.venue}
                                </span>
                                {mp.address && mp.address !== mp.venue && !snap?.meetingPoint && (
                                  <p className="text-xs text-[#5A6760] leading-relaxed">
                                    {mp.address}
                                  </p>
                                )}
                              </div>
                            </div>
                            {finalMapUrl && (
                              <div className="pl-6 border-t border-[#E6DDD0] pt-2.5">
                                <span className="text-xs text-[#6B7871] block mb-0.5">
                                  Google Maps
                                </span>
                                <a
                                  href={finalMapUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs font-semibold text-[#E85D1A] hover:underline break-all inline-block"
                                >
                                  {finalMapUrl}
                                </a>
                              </div>
                            )}
                          </div>
                        </>
                      );
                    }

                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-medium text-[#6B7871]">
                            Hotel / Villa Pickup Address
                          </p>
                          {logisticsMeta && (
                            <span className="text-xs font-semibold text-[#163326]">
                              {logisticsMeta}
                            </span>
                          )}
                        </div>
                        <div className="bg-[#FAF7F2] rounded-[10px] p-4 border border-[#E6DDD0] flex items-start gap-2.5">
                          <MapPin className="h-4 w-4 shrink-0 text-[#E85D1A] mt-0.5" />
                          <p className="text-sm font-medium text-[#15231C] leading-relaxed">
                            {booking.customerData.pickupAddress}
                          </p>
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* Vehicle Upgrade */}
                {booking.selectedTransport && booking.selectedTransport.type !== 'meet' && (Number(booking.transportTotal) || 0) > 0 && (
                  <div className="pt-5 border-t border-[#E6DDD0] space-y-2.5 voucher-section">
                    <p className="text-xs font-medium text-[#6B7871]">Vehicle Upgrade</p>
                    <div className="bg-[#FAF7F2] rounded-[10px] p-4 border border-[#E6DDD0] flex items-center justify-between gap-3 text-sm tabular-nums">
                      <span className="font-medium text-[#15231C]">
                        {booking.selectedTransport.name}
                        {booking.selectedTransport.maxCapacity ? (
                          <span className="text-xs text-[#6B7871]">
                            {' '}· Up to {booking.selectedTransport.maxCapacity} pax
                          </span>
                        ) : null}
                      </span>
                      <span className="font-semibold text-[#15231C] shrink-0">
                        <FormattedPrice amount={Number(booking.transportTotal) || 0} />
                      </span>
                    </div>
                  </div>
                )}

                {/* Extended Itinerary Stops */}
                {booking.selectedExtendedStops && booking.selectedExtendedStops.length > 0 && (
                  <div className="pt-5 border-t border-[#E6DDD0] space-y-2.5 voucher-section">
                    <p className="text-xs font-medium text-[#6B7871]">Extended Itinerary Stops</p>
                    <div className="bg-[#FAF7F2] rounded-[10px] p-4 border border-[#E6DDD0] space-y-2">
                      {booking.selectedExtendedStops.map((stop, idx) => (
                        <div
                          key={stop.id || idx}
                          className="flex items-center justify-between gap-3 text-sm tabular-nums"
                        >
                          <span className="font-medium text-[#15231C]">
                            {stop.title}
                            {stop.extraDuration ? (
                              <span className="text-xs text-[#6B7871]"> ({stop.extraDuration})</span>
                            ) : null}
                          </span>
                          <span className="font-semibold text-[#15231C] shrink-0">
                            <FormattedPrice amount={Number(stop.subtotal) || Number(stop.price) || 0} />
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Selected Tour Extras */}
                {booking.selectedAddOns && booking.selectedAddOns.length > 0 && (
                  <div className="pt-5 border-t border-[#E6DDD0] space-y-2.5 voucher-section">
                    <p className="text-xs font-medium text-[#6B7871]">Selected Extras &amp; Add-ons</p>
                    <div className="bg-[#FAF7F2] rounded-[10px] p-4 border border-[#E6DDD0] space-y-2">
                      {booking.selectedAddOns.map((addon, idx) => (
                        <div
                          key={addon.id || idx}
                          className="flex items-center justify-between gap-3 text-sm tabular-nums"
                        >
                          <span className="font-medium text-[#15231C]">
                            {addon.name}{' '}
                            <span className="text-xs text-[#6B7871]">
                              ({addon.quantity}x{addon.unit ? ` · ${addon.unit}` : ''})
                            </span>
                          </span>
                          <span className="font-semibold text-[#15231C] shrink-0">
                            <FormattedPrice amount={(Number(addon.price) || 0) * (Number(addon.quantity) || 1)} />
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Lead Guest */}
                <div className="pt-5 border-t border-[#E6DDD0] voucher-section">
                  <p className="text-xs font-medium text-[#6B7871] mb-3">Lead Guest</p>
                  <div className="flex items-center gap-3.5">
                    <div className="h-11 w-11 rounded-[8px] bg-[#F3EDE2] border border-[#E6DDD0] flex items-center justify-center text-base font-bold text-[#163326] shrink-0">
                      {booking.customerData.fullName?.charAt(0)?.toUpperCase() || 'G'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-base font-semibold text-[#15231C] truncate">
                        {booking.customerData.fullName}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#5A6760] mt-0.5 tabular-nums">
                        {booking.customerData.phone && <span>{booking.customerData.phone}</span>}
                        {booking.customerData.email && (
                          <span className="truncate">{booking.customerData.email}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right QR & Summary Column */}
              <div className="space-y-5">
                <div className="bg-[#163326] rounded-[10px] p-6 text-center text-white print:bg-white print:text-black print:border print:border-gray-200 voucher-section">
                  <p className="text-xs font-medium text-white/75 mb-4 print:text-gray-500">
                    Check-in QR Code
                  </p>
                  <div className="bg-white p-3.5 rounded-[8px] inline-block mb-4 print:border print:border-gray-200">
                    <QRCode
                      value={`${window.location.origin}/admin/booking/${booking.id}`}
                      size={140}
                      style={{ height: 'auto', maxWidth: '100%', width: '100%' }}
                      viewBox="0 0 256 256"
                    />
                  </div>
                  <p className="text-xs text-white/80 leading-relaxed print:text-gray-600">
                    Present this code at check-in or to your guide upon arrival.
                  </p>
                </div>

                <div className="p-5 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] print:bg-white voucher-section">
                  <div className="flex justify-between items-baseline pb-4 border-b border-[#E6DDD0]">
                    <span className="text-xs font-medium text-[#6B7871]">Total Price</span>
                    <span className="text-2xl font-bold text-[#15231C] tabular-nums tracking-tight">
                      <FormattedPrice amount={booking.totalAmount} />
                    </span>
                  </div>

                  <div className="pt-4">
                    <p className="text-xs font-medium text-[#6B7871] mb-3">Need assistance?</p>
                    <div className="space-y-2.5">
                      {whatsappHref && (
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-2 w-full min-h-[44px] px-4 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white transition-colors text-sm font-semibold no-print"
                        >
                          <MessageSquare className="h-4 w-4" />
                          Contact Support on WhatsApp
                        </a>
                      )}
                      {settings?.supportPhone && (
                        <div className="flex items-center gap-2 text-xs font-medium text-[#15231C] tabular-nums">
                          <Phone className="h-3.5 w-3.5 text-[#E85D1A] shrink-0" />
                          <span>{settings.supportPhone}</span>
                        </div>
                      )}
                      {settings?.supportEmail && (
                        <div className="flex items-center gap-2 text-xs font-medium text-[#15231C]">
                          <Mail className="h-3.5 w-3.5 text-[#E85D1A] shrink-0" />
                          <span className="break-all">{settings.supportEmail}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Quiet Voucher Footer */}
          <div className="bg-[#FAF7F2]/60 py-4 px-6 border-t border-[#E6DDD0] text-center print:bg-white print:py-3">
            <p className="text-xs text-[#6B7871]">
              Thank you for traveling with {siteName}
            </p>
          </div>
        </motion.div>

        {booking.customerData?.email && (
          <div className="mt-5 text-center no-print">
            <p className="text-xs text-[#6B7871]">
              A confirmation copy has been sent to {booking.customerData.email}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
