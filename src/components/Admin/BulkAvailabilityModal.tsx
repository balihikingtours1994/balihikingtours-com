import { useState } from 'react';
import { format, addDays } from '../../lib/dateUtils';
import { X, Calendar, Database, Save, CheckCircle2 } from 'lucide-react';
import { Tour } from '../../types';
import { db } from '../../lib/convexDb';
import { doc, getDoc, writeBatch, serverTimestamp } from '../../lib/convexDb';
import { cn } from '../../lib/utils';
import { motion } from 'motion/react';

interface BulkAvailabilityModalProps {
  isOpen: boolean;
  onClose: () => void;
  tours: Tour[];
}

export default function BulkAvailabilityModal({ isOpen, onClose, tours }: BulkAvailabilityModalProps) {
  const [selectedTourIds, setSelectedTourIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(addDays(new Date(), 30), 'yyyy-MM-dd'));
  const [capacity, setCapacity] = useState<number>(100);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });

  if (!isOpen) return null;

  const handleApply = async () => {
    if (selectedTourIds.length === 0) {
      alert("Please select at least one tour.");
      return;
    }
    if (new Date(startDate) > new Date(endDate)) {
      alert("Start date cannot be after end date.");
      return;
    }

    setLoading(true);
    try {
      const dates: string[] = [];
      let current = new Date(startDate);
      const last = new Date(endDate);
      while (current <= last) {
        dates.push(format(current, 'yyyy-MM-dd'));
        current = addDays(current, 1);
      }

      const totalOperations = selectedTourIds.length * dates.length;
      setProgress({ current: 0, total: totalOperations });

      let batch = writeBatch(db);
      let count = 0;
      let processed = 0;

      for (const tourId of selectedTourIds) {
        const tour = tours.find(t => t.id === tourId);
        if (!tour) continue;

        const slots = tour.timeSlots?.length ? tour.timeSlots : ['daily'];

        for (const date of dates) {
          for (const slot of slots) {
            const invId = `${tourId}_${date}_${slot}`;
            const invRef = doc(db, 'inventory', invId);
            
            const snap = await getDoc(invRef);
            if (snap.exists()) {
              batch.update(invRef, { 
                maxCapacity: capacity, 
                updatedAt: serverTimestamp() 
              });
            } else {
              batch.set(invRef, {
                tourId,
                date,
                timeSlot: slot,
                bookedCount: 0,
                maxCapacity: capacity,
                updatedAt: serverTimestamp()
              });
            }

            count++;
            if (count >= 400) {
              await batch.commit();
              batch = writeBatch(db);
              count = 0;
            }
          }
          processed++;
          setProgress(prev => ({ ...prev, current: processed }));
        }
      }

      if (count > 0) {
        await batch.commit();
      }

      alert("Availability updated successfully!");
      onClose();
    } catch (err) {
      console.error(err);
      alert("Failed to update availability. Check console for details.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#15231C]/50 backdrop-blur-xs" onClick={onClose} />
      
      <motion.div 
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="relative bg-white w-full max-w-2xl rounded-[10px] border border-[#E6DDD0] overflow-hidden font-sans text-[#15231C]"
      >
        <div className="px-6 py-4 border-b border-[#E6DDD0] flex justify-between items-center bg-[#FAF7F2]">
          <div>
            <h2 className="text-lg font-bold text-[#15231C] tracking-tight">Bulk Availability</h2>
            <p className="text-xs text-[#64756B]">Set daily seat capacity for multiple tours and dates at once.</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white rounded-[8px] transition-colors border border-[#E6DDD0]">
            <X className="h-4 w-4 text-[#64756B]" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto max-h-[70vh]">
          {/* Select Tours */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#15231C]">1. Select Tours</label>
              <button 
                onClick={() => setSelectedTourIds(selectedTourIds.length === tours.length ? [] : tours.map(t => t.id))}
                className="text-xs font-semibold text-[#163326] hover:underline"
              >
                {selectedTourIds.length === tours.length ? 'Deselect All' : 'Select All'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {tours.map(tour => {
                const isSelected = selectedTourIds.includes(tour.id);
                return (
                  <button
                    key={tour.id}
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        setSelectedTourIds(selectedTourIds.filter(id => id !== tour.id));
                      } else {
                        setSelectedTourIds([...selectedTourIds, tour.id]);
                      }
                    }}
                    className={cn(
                      "flex items-center gap-2.5 p-3 rounded-[8px] border text-left transition-colors",
                      isSelected 
                        ? "bg-[#EEF4F0] border-[#163326]" 
                        : "bg-[#FAF7F2] border-[#E6DDD0] hover:bg-white"
                    )}
                  >
                    <div className={cn(
                      "h-4 w-4 rounded-[4px] flex items-center justify-center transition-colors shrink-0",
                      isSelected ? "bg-[#163326] text-white" : "border border-[#D8CFC0] bg-white"
                    )}>
                      {isSelected && <CheckCircle2 className="h-3.5 w-3.5" />}
                    </div>
                    <span className={cn("text-xs font-medium flex-1 line-clamp-1", isSelected ? "text-[#15231C] font-semibold" : "text-[#64756B]")}>
                      {tour.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Date Range */}
            <div className="space-y-3">
              <label className="text-xs font-semibold text-[#15231C] block">2. Date Range</label>
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-[#64756B] block mb-1">Start Date</label>
                  <div className="relative">
                    <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64756B]" />
                    <input 
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-xs font-medium tabular-nums focus:bg-white focus:border-[#163326] outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-[#64756B] block mb-1">End Date</label>
                  <div className="relative">
                    <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64756B]" />
                    <input 
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-xs font-medium tabular-nums focus:bg-white focus:border-[#163326] outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Capacity */}
            <div className="space-y-3">
              <label className="text-xs font-semibold text-[#15231C] block">3. Daily Seat Capacity</label>
              <div>
                <label className="text-xs text-[#64756B] block mb-1">Seats per Slot / Day</label>
                <div className="relative">
                  <Database className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64756B]" />
                  <input 
                    type="number"
                    min="1"
                    value={capacity}
                    onChange={(e) => setCapacity(parseInt(e.target.value) || 0)}
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-xs font-bold tabular-nums focus:bg-white focus:border-[#163326] outline-none"
                    placeholder="e.g. 100"
                  />
                </div>
              </div>
              <p className="text-xs text-[#64756B] leading-relaxed">
                Updates maximum capacity limits for the selected dates while preserving existing booking counts.
              </p>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#E6DDD0]">
          {loading ? (
            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs font-semibold">
                <span className="text-[#15231C]">Updating Availability...</span>
                <span className="text-[#163326] tabular-nums">{Math.round((progress.current / progress.total) * 100)}%</span>
              </div>
              <div className="h-2.5 w-full bg-[#E6DDD0] rounded-[4px] overflow-hidden">
                <motion.div 
                  initial={{ width: 0 }}
                  animate={{ width: `${(progress.current / progress.total) * 100}%` }}
                  className="h-full bg-[#163326]"
                />
              </div>
            </div>
          ) : (
            <button 
              onClick={handleApply}
              className="w-full py-3 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] font-semibold text-xs transition-colors flex items-center justify-center gap-2"
            >
              <Save className="h-4 w-4" /> Update Capacity for {selectedTourIds.length} Tour(s)
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
