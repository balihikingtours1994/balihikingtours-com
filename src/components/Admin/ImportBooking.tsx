import { useState, useEffect } from 'react';
import { db, handleFirestoreError, OperationType } from '../../lib/convexDb';
import { 
  collection, addDoc, query, where, getDocs, serverTimestamp 
} from '../../lib/convexDb';
import { Tour, Booking } from '../../types';
import * as Icons from 'lucide-react';
import { cn } from '../../lib/utils';
import { extractBookingFromEmail, ExtractedBooking } from '../../services/geminiService';

interface ImportBookingProps {
  onSuccess?: () => void;
  commSettings?: any;
}

export default function ImportBooking({ onSuccess, commSettings }: ImportBookingProps) {
  const [activeTab, setActiveTab] = useState<'ai' | 'manual'>('ai');
  const [emailText, setEmailText] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [tours, setTours] = useState<Tour[]>([]);
  const [, setLoadingTours] = useState(true);
  
  const [formData, setFormData] = useState<Partial<ExtractedBooking>>({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    tourTitle: '',
    date: '',
    adults: 1,
    children: 0,
    totalAmount: 0,
    currency: 'USD',
    source: 'Manual'
  });

  const [selectedTourId, setSelectedTourId] = useState('');

  useEffect(() => {
    async function fetchTours() {
      try {
        const q = query(collection(db, 'tours'), where('status', '==', 'active'));
        const snap = await getDocs(q);
        setTours(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Tour)));
      } catch (err) {
        console.error("Error fetching tours:", err);
      } finally {
        setLoadingTours(false);
      }
    }
    fetchTours();
  }, []);

  const handleExtract = async () => {
    if (!emailText.trim()) return;
    setIsExtracting(true);
    try {
      const extracted = await extractBookingFromEmail(emailText);
      setFormData(extracted);
      
      const matchedTour = tours.find(t => 
        t.title.toLowerCase().includes(extracted.tourTitle.toLowerCase()) ||
        extracted.tourTitle.toLowerCase().includes(t.title.toLowerCase())
      );
      if (matchedTour) {
        setSelectedTourId(matchedTour.id);
      }
      
      setActiveTab('manual');
    } catch (error: any) {
      alert("AI Extraction failed: " + error.message);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.customerName || !formData.date || !selectedTourId) {
      alert("Please fill all required fields and select a tour.");
      return;
    }

    const selectedTour = tours.find(t => t.id === selectedTourId);
    if (!selectedTour) return;

    try {
      const bookingsRef = collection(db, 'bookings');
      
      if (formData.bookingReference) {
        const qRef = query(bookingsRef, where('paymentId', '==', formData.bookingReference));
        const snapRef = await getDocs(qRef);
        if (!snapRef.empty) {
          const confirm = window.confirm(`A booking with Reference ID "${formData.bookingReference}" already exists. Add it again?`);
          if (!confirm) return;
        }
      }

      const qPax = query(
        bookingsRef, 
        where('customerData.fullName', '==', formData.customerName),
        where('date', '==', formData.date)
      );
      const snapPax = await getDocs(qPax);
      const isDuplicatePax = snapPax.docs.some(doc => {
        const d = doc.data() as Booking;
        return d.participants.adults === formData.adults && d.participants.children === formData.children;
      });

      if (isDuplicatePax) {
        const confirm = window.confirm(`A booking for "${formData.customerName}" on ${formData.date} with the same number of participants already exists. Add it again?`);
        if (!confirm) return;
      }

      const bookingData: Omit<Booking, 'id'> = {
        tourId: selectedTourId,
        tourTitle: selectedTour.title,
        userId: 'admin-manual',
        customerData: {
          fullName: formData.customerName || '',
          email: formData.customerEmail || '',
          phone: formData.customerPhone || '',
          specialRequirements: formData.specialRequirements || ''
        },
        date: formData.date || '',
        participants: {
          adults: formData.adults || 1,
          children: formData.children || 0
        },
        packageName: formData.packageName || selectedTour.packages[0]?.name || 'Standard',
        selectedAddOns: [],
        totalAmount: formData.totalAmount || 0,
        status: 'confirmed',
        paymentMethod: 'Outside System',
        paymentStatus: 'paid',
        paymentId: formData.bookingReference || `EXT-${Date.now()}`,
        bookingSource: formData.source || 'Manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      await addDoc(collection(db, 'bookings'), bookingData);
      alert("Booking saved successfully!");
      if (onSuccess) onSuccess();
      
      setFormData({
        customerName: '',
        customerEmail: '',
        customerPhone: '',
        tourTitle: '',
        date: '',
        adults: 1,
        children: 0,
        totalAmount: 0,
        currency: 'USD',
        source: 'Manual'
      });
      setSelectedTourId('');
      setEmailText('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'bookings');
    }
  };

  return (
    <div className="space-y-6 text-[#15231C]">
      <div>
        <h2 className="text-2xl font-bold text-[#15231C] tracking-tight">Import External Booking</h2>
        <p className="text-sm text-[#64756B]">Add bookings from Klook, Viator, GetYourGuide, or manual sources.</p>
      </div>

      <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden">
        <div className="flex border-b border-[#E6DDD0] p-1.5 bg-[#FAF7F2] gap-1.5">
          <button
            onClick={() => setActiveTab('ai')}
            className={cn(
              "flex-1 flex items-center justify-center gap-2 py-2.5 rounded-[8px] text-xs font-semibold transition-colors",
              activeTab === 'ai' ? "bg-[#163326] text-white" : "text-[#64756B] hover:text-[#15231C]"
            )}
          >
            <Icons.FileText className="h-4 w-4" /> Parse Confirmation Email
          </button>
          <button
            onClick={() => setActiveTab('manual')}
            className={cn(
              "flex-1 flex items-center justify-center gap-2 py-2.5 rounded-[8px] text-xs font-semibold transition-colors",
              activeTab === 'manual' ? "bg-[#163326] text-white" : "text-[#64756B] hover:text-[#15231C]"
            )}
          >
            <Icons.Edit2 className="h-4 w-4" /> Manual Entry
          </button>
        </div>

        <div className="p-6">
          {activeTab === 'ai' ? (
            <div className="space-y-5">
              <div className="p-4 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] flex items-start gap-3.5">
                <div className="h-9 w-9 bg-[#163326] text-white rounded-[8px] flex items-center justify-center shrink-0">
                  <Icons.FileText className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[#15231C]">Automated Email Parser</h4>
                  <p className="text-xs text-[#64756B] mt-0.5">Paste the full confirmation email text from Klook, Viator, or GetYourGuide below to pre-fill the booking form.</p>
                </div>
              </div>

              <div className="space-y-4">
                <textarea
                  value={emailText}
                  onChange={(e) => setEmailText(e.target.value)}
                  placeholder="Paste confirmation email text here..."
                  className="w-full h-56 p-4 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/60 focus:border-[#163326] focus:bg-white focus:outline-none transition-colors text-sm leading-relaxed"
                />
                <button
                  onClick={handleExtract}
                  disabled={isExtracting || !emailText.trim()}
                  className="w-full bg-[#163326] hover:bg-[#1E4433] text-white py-3.5 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isExtracting ? (
                    <>
                      <Icons.Loader2 className="h-4 w-4 animate-spin" />
                      Extracting Booking Details...
                    </>
                  ) : (
                    <>
                      <Icons.ArrowRight className="h-4 w-4" />
                      Extract Booking Details
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid md:grid-cols-2 gap-6">
                {/* Customer Info */}
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-[#15231C] border-b border-[#E6DDD0] pb-2">Customer Details</h3>
                  
                  <div className="space-y-3.5">
                    <div>
                      <label className="text-xs font-medium text-[#64756B] block mb-1.5">Full Name *</label>
                      <input
                        required
                        value={formData.customerName}
                        onChange={e => setFormData({ ...formData, customerName: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm font-medium"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-[#64756B] block mb-1.5">Email Address</label>
                      <input
                        type="email"
                        value={formData.customerEmail}
                        onChange={e => setFormData({ ...formData, customerEmail: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm font-medium"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-[#64756B] block mb-1.5">Phone / WhatsApp</label>
                      <input
                        value={formData.customerPhone}
                        onChange={e => setFormData({ ...formData, customerPhone: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm font-medium tabular-nums"
                        placeholder="+62..."
                      />
                    </div>
                  </div>
                </div>

                {/* Tour Info */}
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-[#15231C] border-b border-[#E6DDD0] pb-2">Tour & Schedule</h3>

                  <div className="space-y-3.5">
                    <div>
                      <label className="text-xs font-medium text-[#64756B] block mb-1.5">Select Tour *</label>
                      <select
                        required
                        value={selectedTourId}
                        onChange={e => setSelectedTourId(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm font-medium"
                      >
                        <option value="">Select an active tour...</option>
                        {tours.map(t => (
                          <option key={t.id} value={t.id}>{t.title}</option>
                        ))}
                      </select>
                      {formData.tourTitle && !selectedTourId && (
                        <p className="text-xs text-[#B86B1E] font-medium mt-1">Detected tour: "{formData.tourTitle}". Please select the matching tour above.</p>
                      )}
                    </div>
                    
                    <div className="grid grid-cols-2 gap-3.5">
                      <div>
                        <label className="text-xs font-medium text-[#64756B] block mb-1.5">Departure Date *</label>
                        <input
                          type="date"
                          required
                          value={formData.date}
                          onChange={e => setFormData({ ...formData, date: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm font-medium tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-[#64756B] block mb-1.5">Channel *</label>
                        <select
                          required
                          value={formData.source}
                          onChange={e => setFormData({ ...formData, source: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm font-medium"
                        >
                          <option value="Manual">Manual Entry</option>
                          <option value="Klook">Klook</option>
                          <option value="Viator">Viator</option>
                          <option value="GetYourGuide">GetYourGuide</option>
                          <option value="Agent">Partner Agent</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Guests & Amount */}
                <div className="p-5 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-medium text-[#64756B] block mb-1.5">Adults</label>
                      <input
                        type="number"
                        min="1"
                        value={formData.adults}
                        onChange={e => setFormData({ ...formData, adults: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-[8px] border border-[#E6DDD0] bg-white focus:border-[#163326] focus:outline-none font-bold text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-[#64756B] block mb-1.5">Children</label>
                      <input
                        type="number"
                        min="0"
                        value={formData.children}
                        onChange={e => setFormData({ ...formData, children: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-[8px] border border-[#E6DDD0] bg-white focus:border-[#163326] focus:outline-none font-bold text-sm tabular-nums"
                      />
                    </div>
                  </div>
                  
                  <div className="pt-3 border-t border-[#E6DDD0]">
                    <label className="text-xs font-medium text-[#64756B] block mb-1.5">Total Paid (USD)</label>
                    <div className="relative">
                      <Icons.DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64756B]" />
                      <input
                        type="number"
                        step="0.01"
                        value={formData.totalAmount}
                        onChange={e => setFormData({ ...formData, totalAmount: Number(e.target.value) })}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-white focus:border-[#163326] focus:outline-none font-bold text-sm tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* Additional */}
                <div className="space-y-3.5">
                  <div>
                    <label className="text-xs font-medium text-[#64756B] block mb-1.5">External Reference ID</label>
                    <input
                      value={formData.bookingReference || ''}
                      onChange={e => setFormData({ ...formData, bookingReference: e.target.value })}
                      placeholder="e.g. Klook or Viator voucher code"
                      className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[#64756B] block mb-1.5">Pickup & Special Notes</label>
                    <textarea
                      rows={2}
                      value={formData.specialRequirements || ''}
                      onChange={e => setFormData({ ...formData, specialRequirements: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none text-sm"
                      placeholder="Hotel pickup address, dietary requests, etc."
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-[#E6DDD0] flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('ai')}
                  className="px-5 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-white font-semibold text-xs text-[#64756B] hover:text-[#15231C] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] font-semibold text-xs transition-colors flex items-center justify-center gap-2"
                >
                  <Icons.Save className="h-4 w-4" />
                  Save External Booking
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
