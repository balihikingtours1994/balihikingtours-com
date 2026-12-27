import { motion, AnimatePresence } from 'motion/react';
import * as LucideIcons from 'lucide-react';
import { Booking, Tour, BookingLog } from '../../types';
import { COUNTRIES } from '../../constants';
import { isSingleTandemBooking } from '../../lib/pricingUtils';

interface BookingDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  booking: Booking | null;
  setBooking: (booking: Booking | null) => void;
  isEditingTrip: boolean;
  setIsEditingTrip: (val: boolean) => void;
  tours: Tour[];
  newNote: string;
  setNewNote: (val: string) => void;
  handleAddInternalNote: () => void;
  handleSaveBookingChange: (e: React.FormEvent) => Promise<void>;
  handlePrintManifest: (booking: Booking) => void;
  handleDeleteBooking: (id: string) => Promise<void>;
  sendBookingEmail: (type: string, booking: Booking) => Promise<any>;
  updateBookingStatus: (id: string, status: any) => Promise<void>;
  formatPrice: (price: number) => string;
  userRole?: string;
  loadingStates?: any;
  onAssignGuide?: (booking: Booking) => void;
}

const BookingDetailModal = ({
  isOpen,
  onClose,
  booking,
  setBooking,
  newNote,
  setNewNote,
  handleAddInternalNote,
  handleSaveBookingChange,
  handlePrintManifest,
  handleDeleteBooking,
  formatPrice,
  userRole,
  loadingStates = {},
  onAssignGuide
}: BookingDetailModalProps) => {
  if (!booking) return null;

  const isAdmin = userRole === 'admin' || userRole === 'superadmin';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[190] flex items-center justify-end">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#15231C]/40 backdrop-blur-xs"
          />
          
          <motion.div 
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 240 }}
            className="relative h-full w-full max-w-lg bg-white border-l border-[#E6DDD0] flex flex-col z-10 text-[#15231C]"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#E6DDD0] flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <span className="text-xs font-medium text-[#64756B] block">Booking Reference</span>
                <span className="text-lg font-bold text-[#15231C] tracking-tight font-mono block mt-0.5">
                  #{booking.id.toUpperCase()}
                </span>
              </div>
              <button 
                onClick={onClose}
                className="h-8 w-8 flex items-center justify-center rounded-[8px] border border-[#E6DDD0] hover:bg-[#FAF7F2] transition-colors"
              >
                <LucideIcons.X className="h-4 w-4 text-[#64756B]" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <form id="global-booking-edit-form" onSubmit={handleSaveBookingChange} className="space-y-6">
                
                {/* 1. Status Selection */}
                <div className="bg-[#FAF7F2] p-4 rounded-[10px] border border-[#E6DDD0] space-y-3">
                  <span className="text-xs font-semibold text-[#15231C] block">Status & Payment</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[#64756B]">Booking Status</label>
                      <select
                        disabled={!isAdmin}
                        value={booking.status}
                        onChange={e => setBooking({ ...booking, status: e.target.value as any })}
                        className="w-full bg-white border border-[#E6DDD0] rounded-[8px] p-2.5 text-xs font-semibold outline-none text-[#15231C] focus:border-[#163326]"
                      >
                        <option value="pending">Pending</option>
                        <option value="review_required">Review Required</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[#64756B]">Payment Status</label>
                      <select
                        disabled={!isAdmin}
                        value={booking.paymentStatus || 'pending'}
                        onChange={e => setBooking({ ...booking, paymentStatus: e.target.value as any })}
                        className="w-full bg-white border border-[#E6DDD0] rounded-[8px] p-2.5 text-xs font-semibold outline-none text-[#15231C] focus:border-[#163326]"
                      >
                        <option value="pending">Pending</option>
                        <option value="paid">Paid</option>
                        <option value="failed">Failed</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* 2. Tour Configuration */}
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-[#15231C] block">Trip Details</span>
                  <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-4 space-y-4">
                    <div>
                      <span className="text-xs text-[#64756B]">Selected Tour</span>
                      <p className="font-bold text-sm text-[#15231C] leading-snug mt-0.5">
                        {booking.tourTitle}
                      </p>
                      <p className="text-xs text-[#163326] font-medium mt-0.5">
                        Package: {booking.packageName}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">Departure Date</label>
                        <input
                          type="date"
                          disabled={!isAdmin}
                          value={booking.date}
                          onChange={e => setBooking({ ...booking, date: e.target.value })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">Pickup Time</label>
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={booking.time || ''}
                          onChange={e => setBooking({ ...booking, time: e.target.value })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium tabular-nums"
                          placeholder="e.g. 08:30 AM"
                        />
                      </div>
                      {isSingleTandemBooking(booking) ? (
                        <>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-[#64756B]">
                              {booking.rideOptions?.singleLabel || 'Single'} Rides (1 pax/ride)
                            </label>
                            <input
                              type="number"
                              disabled={!isAdmin}
                              min={0}
                              value={booking.rideOptions?.singleCount ?? 0}
                              onChange={e => {
                                const sc = Math.max(0, Number(e.target.value) || 0);
                                const tc = booking.rideOptions?.tandemCount ?? 0;
                                setBooking({
                                  ...booking,
                                  bookingModel: 'single_tandem',
                                  rideOptions: {
                                    singleCount: sc,
                                    tandemCount: tc,
                                    singlePrice: booking.rideOptions?.singlePrice ?? booking.pricingBreakdown?.singleRate ?? 0,
                                    tandemPrice: booking.rideOptions?.tandemPrice ?? booking.pricingBreakdown?.tandemRate ?? 0,
                                    singleLabel: booking.rideOptions?.singleLabel || 'Single',
                                    tandemLabel: booking.rideOptions?.tandemLabel || 'Tandem',
                                    ...(booking.rideOptions?.tierLabel ? { tierLabel: booking.rideOptions.tierLabel } : {}),
                                  },
                                  participants: { adults: sc + tc * 2, children: 0 },
                                });
                              }}
                              className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium tabular-nums"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-[#64756B]">
                              {booking.rideOptions?.tandemLabel || 'Tandem'} Rides (2 pax/ride)
                            </label>
                            <input
                              type="number"
                              disabled={!isAdmin}
                              min={0}
                              value={booking.rideOptions?.tandemCount ?? 0}
                              onChange={e => {
                                const tc = Math.max(0, Number(e.target.value) || 0);
                                const sc = booking.rideOptions?.singleCount ?? 0;
                                setBooking({
                                  ...booking,
                                  bookingModel: 'single_tandem',
                                  rideOptions: {
                                    singleCount: sc,
                                    tandemCount: tc,
                                    singlePrice: booking.rideOptions?.singlePrice ?? booking.pricingBreakdown?.singleRate ?? 0,
                                    tandemPrice: booking.rideOptions?.tandemPrice ?? booking.pricingBreakdown?.tandemRate ?? 0,
                                    singleLabel: booking.rideOptions?.singleLabel || 'Single',
                                    tandemLabel: booking.rideOptions?.tandemLabel || 'Tandem',
                                    ...(booking.rideOptions?.tierLabel ? { tierLabel: booking.rideOptions.tierLabel } : {}),
                                  },
                                  participants: { adults: sc + tc * 2, children: 0 },
                                });
                              }}
                              className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium tabular-nums"
                            />
                          </div>
                          <div className="col-span-2 text-xs text-[#64756B] bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3 py-2 space-y-1 tabular-nums">
                            <div className="flex items-center justify-between gap-2">
                              <span>
                                Tandem with Tier Price
                                {booking.rideOptions?.tierLabel ? ` · Tier ${booking.rideOptions.tierLabel} pax` : ''}
                              </span>
                              <span className="font-semibold text-[#15231C]">
                                {(booking.rideOptions?.singleCount || 0) + (booking.rideOptions?.tandemCount || 0) * 2} Guests Total
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#64756B]">
                              {(booking.rideOptions?.singleCount || 0) > 0 && (
                                <span>
                                  {booking.rideOptions?.singleLabel || 'Single'}: {formatPrice(booking.rideOptions?.singlePrice ?? booking.pricingBreakdown?.singleRate ?? 0)}/person
                                </span>
                              )}
                              {(booking.rideOptions?.tandemCount || 0) > 0 && (
                                <span>
                                  {booking.rideOptions?.tandemLabel || 'Tandem'}: {formatPrice(booking.rideOptions?.tandemPrice ?? booking.pricingBreakdown?.tandemRate ?? 0)}/person
                                </span>
                              )}
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-[#64756B]">Adults</label>
                            <input
                              type="number"
                              disabled={!isAdmin}
                              min={1}
                              value={booking.participants.adults}
                              onChange={e => setBooking({ ...booking, participants: { ...booking.participants, adults: Number(e.target.value) } })}
                              className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium tabular-nums"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-[#64756B]">Children</label>
                            <input
                              type="number"
                              disabled={!isAdmin}
                              min={0}
                              value={booking.participants.children}
                              onChange={e => setBooking({ ...booking, participants: { ...booking.participants, children: Number(e.target.value) } })}
                              className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium tabular-nums"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[#64756B]">Pickup Location</label>
                      <textarea
                        rows={2}
                        disabled={!isAdmin}
                        value={booking.customerData.pickupAddress || ''}
                        onChange={e => setBooking({ ...booking, customerData: { ...booking.customerData, pickupAddress: e.target.value } })}
                        placeholder="Hotel name & lobby note..."
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium"
                      />
                    </div>

                    {booking.packageSnapshot && (
                      <div className="bg-[#FAF7F2] rounded-[8px] p-3 border border-[#E6DDD0] space-y-1 text-xs">
                        <span className="font-semibold text-[#163326] block">Package Logistics</span>
                        <p className="text-[#15231C] font-medium">
                          {booking.packageSnapshot.transferMode === 'meet_on_location'
                            ? 'Meet on Location (Own Transport)'
                            : booking.packageSnapshot.transferMode === 'shared_transfer'
                            ? 'Shared Transfer · Meeting Point'
                            : 'Private Hotel / Villa Pickup'}
                          {typeof booking.packageSnapshot.ticketsIncluded === 'boolean'
                            ? ` · ${booking.packageSnapshot.ticketsIncluded ? 'Tickets Included' : 'Tickets Pay on Site'}`
                            : ''}
                        </p>
                        {booking.packageSnapshot.baseVehicleLabel && (
                          <p className="text-[#64756B]">
                            Included vehicle: {booking.packageSnapshot.baseVehicleLabel}
                          </p>
                        )}
                      </div>
                    )}

                    {booking.selectedTransport && (
                      <div className="bg-[#FAF7F2] rounded-[8px] p-3 border border-[#E6DDD0] space-y-1">
                        <span className="text-xs font-semibold text-[#163326] block">
                          {booking.selectedTransport.isUpgrade ? 'Vehicle Upgrade' : 'Selected Transport'}
                        </span>
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#15231C]">
                          <LucideIcons.Car className="h-4 w-4 text-[#B86B1E]" />
                          <span>{booking.selectedTransport.name}</span>
                          <span className="text-xs text-[#64756B] font-normal">
                            ({booking.selectedTransport.type === 'meet'
                              ? 'Meet on location'
                              : booking.selectedTransport.maxCapacity
                              ? `Up to ${booking.selectedTransport.maxCapacity} pax`
                              : booking.selectedTransport.carType || booking.selectedTransport.type})
                          </span>
                        </div>
                        {booking.selectedTransport.price > 0 && (
                          <p className="text-xs text-[#64756B] tabular-nums">
                            Price: {formatPrice(booking.selectedTransport.price)} {booking.selectedTransport.priceType === 'per_person' ? 'per person' : 'per car'} (Total: {formatPrice(booking.transportTotal || 0)})
                          </p>
                        )}
                      </div>
                    )}

                    {booking.selectedExtendedStops && booking.selectedExtendedStops.length > 0 && (
                      <div className="bg-[#FAF7F2] rounded-[8px] p-3 border border-[#E6DDD0] space-y-1.5">
                        <span className="text-xs font-semibold text-[#163326] block">Extended Itinerary Stops</span>
                        <div className="space-y-1">
                          {booking.selectedExtendedStops.map((stop, idx) => (
                            <div key={stop.id || idx} className="flex items-center justify-between text-xs text-[#15231C] tabular-nums">
                              <span>
                                {stop.title}
                                {stop.extraDuration ? ` (${stop.extraDuration})` : ''}
                              </span>
                              <span className="font-semibold">
                                {formatPrice(Number(stop.subtotal) || Number(stop.price) || 0)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Guest Profile */}
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-[#15231C] block">Lead Guest Details</span>
                  <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">Full Name</label>
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={booking.customerData.fullName}
                          onChange={e => setBooking({ ...booking, customerData: { ...booking.customerData, fullName: e.target.value } })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">Nationality</label>
                        <select
                          disabled={!isAdmin}
                          value={booking.customerData.nationality || ''}
                          onChange={e => setBooking({ ...booking, customerData: { ...booking.customerData, nationality: e.target.value } })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium outline-none"
                        >
                          <option value="">Select Country</option>
                          {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">WhatsApp / Phone</label>
                        <input
                          type="tel"
                          disabled={!isAdmin}
                          value={booking.customerData.phone}
                          onChange={e => setBooking({ ...booking, customerData: { ...booking.customerData, phone: e.target.value } })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">Email Address</label>
                        <input
                          type="email"
                          disabled={!isAdmin}
                          value={booking.customerData.email}
                          onChange={e => setBooking({ ...booking, customerData: { ...booking.customerData, email: e.target.value } })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4. Guide Assignment */}
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-[#15231C] block">Assigned Guide / Driver</span>
                  <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-4 flex items-center justify-between">
                    <div>
                      {booking.assignedGuideId ? (
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-[6px] bg-[#EEF4F0] text-[#163326] flex items-center justify-center font-bold text-xs">
                            {booking.assignedGuideName?.charAt(0)}
                          </div>
                          <div>
                            <p className="font-semibold text-xs text-[#15231C] leading-none">{booking.assignedGuideName}</p>
                            <p className="text-xs text-[#64756B] mt-0.5 tabular-nums">+{booking.assignedGuideWhatsapp}</p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[#64756B]">No guide assigned yet</p>
                      )}
                    </div>
                    {onAssignGuide && (
                      <button
                        type="button"
                        onClick={() => onAssignGuide(booking)}
                        className="px-3 py-1.5 bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] rounded-[8px] text-xs font-semibold hover:bg-[#E6DDD0]/40 transition-colors"
                      >
                        {booking.assignedGuideId ? 'Change Guide' : 'Assign Guide'}
                      </button>
                    )}
                  </div>
                </div>

                {/* 5. Pricing & Payments */}
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-[#15231C] block">Pricing & Payments</span>
                  <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">Total Amount (USD)</label>
                        <input
                          type="number"
                          disabled={!isAdmin}
                          value={booking.totalAmount}
                          onChange={e => setBooking({ ...booking, totalAmount: Number(e.target.value) })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-bold text-[#163326] tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#64756B]">Payment Method</label>
                        <p className="bg-[#FAF7F2] p-2 border border-[#E6DDD0] rounded-[8px] text-xs font-medium capitalize text-[#15231C]">
                          {(booking.paymentMethod || 'manual').replace(/_/g, ' ')}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[#64756B]">Reference / Transaction ID</label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={booking.paymentToken || ''}
                        onChange={e => setBooking({ ...booking, paymentToken: e.target.value })}
                        placeholder="e.g. Bank Transfer ID / Reference"
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2 text-xs font-medium"
                      />
                    </div>
                  </div>
                </div>

                {/* 6. Activity Logs & Notes */}
                <div className="space-y-2.5 pt-2">
                  <span className="text-xs font-semibold text-[#15231C] block">Internal Staff Notes</span>
                  
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {booking.logs && booking.logs.length > 0 ? (
                      [...(booking.logs || [])].reverse().map((log: BookingLog, lIdx) => (
                        <div key={lIdx} className="bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2.5 text-xs text-[#15231C]">
                          <div className="flex justify-between text-[11px] text-[#64756B] font-medium mb-1">
                            <span>{log.userName || 'Admin'}</span>
                            <span className="tabular-nums">{new Date(log.timestamp).toLocaleDateString()}</span>
                          </div>
                          <p className="text-[#15231C] leading-snug">{log.message}</p>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-[#64756B] text-center py-2">No notes recorded yet</p>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add an internal note..."
                      value={newNote}
                      onChange={e => setNewNote(e.target.value)}
                      className="flex-1 bg-white border border-[#E6DDD0] rounded-[8px] px-3 py-2 text-xs focus:border-[#163326] outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddInternalNote}
                      disabled={!newNote.trim() || loadingStates.addingNote}
                      className="px-3 py-2 bg-[#163326] text-white rounded-[8px] hover:bg-[#1E4433] transition-colors disabled:opacity-40"
                    >
                      <LucideIcons.Send className="h-4 w-4" />
                    </button>
                  </div>
                </div>

              </form>
            </div>

            {/* Footer Buttons */}
            <div className="p-4 border-t border-[#E6DDD0] bg-[#FAF7F2] space-y-2.5 shrink-0">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintManifest(booking)}
                  className="p-2.5 rounded-[8px] border border-[#E6DDD0] bg-white text-[#15231C] hover:bg-[#E6DDD0]/30 transition-colors"
                  title="Print manifest"
                >
                  <LucideIcons.Printer className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 px-4 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#15231C] hover:bg-[#E6DDD0]/30 transition-colors"
                >
                  Close
                </button>
                {isAdmin && (
                  <button
                    form="global-booking-edit-form"
                    type="submit"
                    disabled={loadingStates.updatingBooking}
                    className="flex-[2] bg-[#163326] text-white px-4 py-2.5 rounded-[8px] text-xs font-semibold hover:bg-[#1E4433] transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    {loadingStates.updatingBooking ? (
                      <>
                        <LucideIcons.Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                      </>
                    ) : (
                      'Save Changes'
                    )}
                  </button>
                )}
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleDeleteBooking(booking.id)}
                  disabled={loadingStates.deletingBooking}
                  className="w-full py-2 text-xs font-semibold text-[#9E3B33] hover:bg-[#FDF2F2] rounded-[8px] transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {loadingStates.deletingBooking ? (
                    <LucideIcons.Loader2 className="h-3.5 w-3.5 animate-spin text-[#9E3B33]" />
                  ) : (
                    <LucideIcons.Trash2 className="h-3.5 w-3.5" />
                  )}
                  Delete Booking Permanently
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default BookingDetailModal;
