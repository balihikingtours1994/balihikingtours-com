import { useState, useEffect, useMemo } from "react";
import { db, auth } from "../../lib/convexDb";
import { updateDoc, deleteDoc, doc, serverTimestamp, getDoc } from '../../lib/convexDb';
import { Booking, UserProfile, Guide, BookingLog, CommunicationSettings, Tour } from "../../types";
import * as Icons from "lucide-react";
import { 
  format, 
  parseISO, 
  addDays, 
  isToday, 
  startOfMonth, 
  endOfMonth, 
  eachDayOfInterval, 
  startOfWeek, 
  endOfWeek, 
  addMonths, 
  isSameMonth, 
  isSameDay, 
  subMonths 
} from "../../lib/dateUtils";
import { cn, formatPrice } from "../../lib/utils";
import { escapeHtml, neutralizeCsvCell } from "../../lib/htmlSanitizer";
import { sendCustomWhatsApp, generateBookingMessage } from "../../lib/whatsappService";
import { sendBookingEmail } from "../../lib/emailService";
import {
  isSingleTandemBooking,
  formatBookingGuestsSummary,
  formatRideOptionsSummary,
} from "../../lib/pricingUtils";

interface BookingManagerProps {
  setGlobalSelectedBooking: (booking: Booking | null) => void;
  setOriginalBooking: (booking: Booking | null) => void;
  setIsBookingDetailOpen: (open: boolean) => void;
  setAssignBooking: (booking: Booking | null) => void;
  setIsAssignOpen: (open: boolean) => void;
  handlePrintManifest: (booking: Booking) => void;
  updateBookingStatus: (id: string, status: any) => Promise<void>;
  handleDeleteBooking: (id: string) => Promise<void>;
  allGuides: Guide[];
  currentUserProfile: UserProfile | null;
  bookings: Booking[];
  initialView?: 'list' | 'daily' | 'calendar';
  tours?: Tour[];
}

export default function BookingManager({
  setGlobalSelectedBooking,
  setOriginalBooking,
  setIsBookingDetailOpen,
  setAssignBooking,
  setIsAssignOpen,
  handlePrintManifest,
  updateBookingStatus,
  handleDeleteBooking,
  allGuides = [],
  currentUserProfile,
  bookings = [],
  initialView = 'list',
  tours = []
}: BookingManagerProps) {
  const [viewMode, setViewMode] = useState<'list' | 'daily' | 'calendar'>(() => {
    if (initialView === 'calendar') return 'calendar';
    const saved = localStorage.getItem("booking_manager_view_mode");
    if (saved === 'list' || saved === 'daily' || saved === 'calendar') {
      return saved as 'list' | 'daily' | 'calendar';
    }
    return initialView || 'list';
  });

  useEffect(() => {
    localStorage.setItem("booking_manager_view_mode", viewMode);
  }, [viewMode]);

  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [selectedYear, setSelectedYear] = useState<string>(new Date().getFullYear().toString());
  const [selectedMonth, setSelectedMonth] = useState<string>((new Date().getMonth() + 1).toString().padStart(2, '0'));
  const [selectedDay, setSelectedDay] = useState<string>("all");
  const [dateFilterType, setDateFilterType] = useState<'tour' | 'booked'>('tour');
  const [customRange, setCustomRange] = useState<{ start: string; end: string }>({ start: "", end: "" });
  const [quickShortcut, setQuickShortcut] = useState<string>("all");

  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterGuideState, setFilterGuideState] = useState<string>("all");
  const [filterSource, setFilterSource] = useState<string>("all");
  const [filterTourId, setFilterTourId] = useState<string>("all");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkGuide, setBulkGuide] = useState<string>("");
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

  useEffect(() => {
    if (initialView) {
      setViewMode(initialView);
    }
  }, [initialView]);

  const guides = useMemo(() => {
    if (currentUserProfile?.role === 'supplier') {
      return allGuides.filter(g => g.supplierId === currentUserProfile.uid);
    }
    return allGuides;
  }, [allGuides, currentUserProfile]);

  const tourOptions = useMemo(() => {
    const optionsMap = new Map<string, string>();
    if (tours && tours.length > 0) {
      tours.forEach(t => {
        if (t.id && t.title) {
          optionsMap.set(t.id, t.title);
        }
      });
    }
    bookings.forEach(b => {
      if (b.tourId && b.tourTitle) {
        optionsMap.set(b.tourId, b.tourTitle);
      } else if (b.tourTitle) {
        optionsMap.set(b.tourTitle, b.tourTitle);
      }
    });

    return Array.from(optionsMap.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [tours, bookings]);

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    const currentYear = new Date().getFullYear();
    years.add((currentYear - 1).toString());
    years.add(currentYear.toString());
    years.add((currentYear + 1).toString());
    
    bookings.forEach(b => {
      if (b.date) {
        const yr = b.date.split('-')[0];
        if (yr && yr.length === 4) years.add(yr);
      }
    });
    return Array.from(years).sort().reverse();
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const tomorrowStr = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    const monthStartStr = format(startOfMonth(new Date()), 'yyyy-MM-dd');
    const monthEndStr = format(endOfMonth(new Date()), 'yyyy-MM-dd');

    return bookings
      .filter(b => {
        if (currentUserProfile?.role === 'supplier') {
          return b.supplierId === currentUserProfile.uid;
        }
        return true;
      })
      .filter(b => {
        if (filterTourId !== 'all') {
          return b.tourId === filterTourId || b.tourTitle === filterTourId;
        }
        return true;
      })
      .filter(b => {
        if (filterStatus !== 'all' && b.status !== filterStatus) return false;
        return true;
      })
      .filter(b => {
        if (filterGuideState === 'assigned') return !!b.assignedGuideId;
        if (filterGuideState === 'unassigned') return b.status !== 'cancelled' && !b.assignedGuideId;
        return true;
      })
      .filter(b => {
        if (filterSource !== 'all' && b.bookingSource !== filterSource) return false;
        return true;
      })
      .filter(b => {
        let targetDateStr = b.date;
        if (dateFilterType === 'booked') {
          try {
            if (b.createdAt) {
              const createdDate = typeof b.createdAt === 'string' 
                ? parseISO(b.createdAt) 
                : (b.createdAt.toDate ? b.createdAt.toDate() : new Date(b.createdAt));
              targetDateStr = format(createdDate, 'yyyy-MM-dd');
            }
          } catch (e) {
            targetDateStr = b.date;
          }
        }

        if (!targetDateStr) return false;

        if (quickShortcut !== 'all') {
          if (quickShortcut === 'today') return targetDateStr === todayStr;
          if (quickShortcut === 'tomorrow') return targetDateStr === tomorrowStr;
          if (quickShortcut === 'this_month') return targetDateStr >= monthStartStr && targetDateStr <= monthEndStr;
        }

        if (customRange.start && customRange.end) {
          return targetDateStr >= customRange.start && targetDateStr <= customRange.end;
        }

        const dateParts = targetDateStr.split('-');
        if (dateParts.length < 3) return false;
        const [yr, mo, dy] = dateParts;

        if (selectedYear !== 'all' && yr !== selectedYear) return false;
        if (selectedMonth !== 'all' && mo !== selectedMonth) return false;
        if (selectedDay !== 'all' && dy !== selectedDay) return false;

        return true;
      })
      .filter(b => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          (b.id || "").toLowerCase().includes(q) ||
          (b.customerData?.fullName || "").toLowerCase().includes(q) ||
          (b.customerData?.email || "").toLowerCase().includes(q) ||
          (b.customerData?.phone || "").toLowerCase().includes(q) ||
          (b.tourTitle || "").toLowerCase().includes(q) ||
          (b.packageName || "").toLowerCase().includes(q) ||
          (b.assignedGuideName || "").toLowerCase().includes(q) ||
          (b.internalNotes || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        return (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '');
      });
  }, [bookings, filterStatus, filterGuideState, filterSource, dateFilterType, selectedYear, selectedMonth, selectedDay, quickShortcut, customRange, searchQuery, currentUserProfile, filterTourId]);

  const stats = useMemo(() => {
    const list = filteredBookings;
    const totalCount = list.length;
    const pendingCount = list.filter(b => b.status === 'pending').length;
    const confirmedCount = list.filter(b => b.status === 'confirmed').length;
    const completedCount = list.filter(b => b.status === 'completed').length;
    const cancelledCount = list.filter(b => b.status === 'cancelled').length;
    
    const activePax = list
      .filter(b => b.status !== 'cancelled')
      .reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);
      
    const activeRevenue = list
      .filter(b => b.status === 'confirmed' || b.status === 'completed')
      .reduce((sum, b) => sum + (b.totalAmount || 0), 0);

    const assignedCount = list.filter(b => b.status !== 'cancelled' && b.assignedGuideId).length;
    const uncompletedActiveCount = list.filter(b => b.status !== 'cancelled' && b.status !== 'completed').length;
    const unassignedCount = uncompletedActiveCount - list.filter(b => b.status !== 'cancelled' && b.status !== 'completed' && b.assignedGuideId).length;

    return {
      total: totalCount,
      pending: pendingCount,
      confirmed: confirmedCount,
      completed: completedCount,
      cancelled: cancelledCount,
      pax: activePax,
      revenue: activeRevenue,
      assigned: assignedCount,
      unassigned: Math.max(0, unassignedCount)
    };
  }, [filteredBookings]);

  const paginatedList = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredBookings.slice(start, start + pageSize);
  }, [filteredBookings, currentPage, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / pageSize));

  useEffect(() => {
    setCurrentPage(1);
    setSelectedIds([]);
  }, [filterStatus, filterGuideState, filterSource, dateFilterType, selectedYear, selectedMonth, selectedDay, quickShortcut, customRange, searchQuery, filterTourId]);

  const handleQuickStatusUpdate = async (booking: Booking, nextStatus: any) => {
    setSavingRowId(booking.id);
    try {
      const logger: BookingLog = {
        timestamp: new Date().toISOString(),
        type: 'status_change',
        message: `Status updated to ${nextStatus.toUpperCase()}`,
        userName: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin'
      };
      
      await updateDoc(doc(db, 'bookings', booking.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
        logs: [...(booking.logs || []), logger]
      });
    } catch (e) {
      console.error(e);
      alert("Error updating status inline.");
    } finally {
      setSavingRowId(null);
    }
  };

  const handleQuickAssignGuide = async (booking: Booking, guideId: string) => {
    setSavingRowId(booking.id);
    try {
      if (!guideId) {
        const logger: BookingLog = {
          timestamp: new Date().toISOString(),
          type: 'assignment',
          message: `Guide unassigned`,
          userName: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin'
        };
        await updateDoc(doc(db, 'bookings', booking.id), {
          assignedGuideId: null,
          assignedGuideName: null,
          assignedGuideWhatsapp: null,
          updatedAt: serverTimestamp(),
          logs: [...(booking.logs || []), logger]
        });
      } else {
        const guide = guides.find(g => g.id === guideId);
        if (guide) {
          await handleTriggerGuideDispatch(booking, guide);
        }
      }
    } catch (e) {
      console.error(e);
      alert("Error assigning guide inline.");
    } finally {
      setSavingRowId(null);
    }
  };

  const handleTriggerGuideDispatch = async (booking: Booking, guide: Guide) => {
    let dispatchMsg = `*Tour Details Assignment*\n\n`;
    dispatchMsg += `Name of guest: ${booking.customerData.fullName}\n`;
    dispatchMsg += `No of guest: ${formatBookingGuestsSummary(booking)}\n`;
    dispatchMsg += `Pick up address: ${booking.customerData.pickupAddress || 'N/A'}\n`;
    dispatchMsg += `Guest Whatsapp Number: ${booking.customerData.phone}\n`;
    dispatchMsg += `Tour date: ${booking.date}\n`;
    dispatchMsg += `Tours: ${booking.tourTitle}\n`;
    dispatchMsg += `Package Booked: ${booking.packageName}\n`;
    if (booking.packageSnapshot?.transferMode) {
      const modeText =
        booking.packageSnapshot.transferMode === 'meet_on_location'
          ? 'Meet on Location'
          : booking.packageSnapshot.transferMode === 'shared_transfer'
          ? 'Shared Transfer'
          : 'Private Pickup';
      const tixText =
        booking.packageSnapshot.ticketsIncluded === true
          ? ' · Tickets Included'
          : booking.packageSnapshot.ticketsIncluded === false
          ? ' · Tickets Pay on Site'
          : '';
      dispatchMsg += `Logistics: ${modeText}${tixText}\n`;
    }
    if (booking.selectedTransport && booking.selectedTransport.type !== 'meet') {
      dispatchMsg += `Vehicle Upgrade: ${booking.selectedTransport.name}\n`;
    }
    if (booking.selectedExtendedStops && booking.selectedExtendedStops.length > 0) {
      dispatchMsg += `\n*Extended Itinerary Stops:*\n`;
      booking.selectedExtendedStops.forEach((stop) => {
        dispatchMsg += `- ${stop.title}${stop.extraDuration ? ` (${stop.extraDuration})` : ''}\n`;
      });
    }

    if (booking.selectedAddOns && booking.selectedAddOns.length > 0) {
      dispatchMsg += `\n*Extras & Add-ons:*\n`;
      booking.selectedAddOns.forEach(addon => {
        dispatchMsg += `- ${addon.name} (x${addon.quantity})\n`;
      });
    }

    const packagedBooking = {
      ...booking,
      assignedGuideId: guide.id,
      assignedGuideName: guide.name,
      assignedGuideWhatsapp: guide.whatsapp
    };

    try {
      await sendCustomWhatsApp(guide.whatsapp, dispatchMsg, packagedBooking, true, false);
    } catch (err) {
      console.warn("Guide WhatsApp auto dispatch failed:", err);
    }

    try {
      const settingsSnap = await getDoc(doc(db, 'communicationSettings', 'global'));
      const settings = settingsSnap.exists() ? settingsSnap.data() as CommunicationSettings : null;
      
      let customerMsg = `*Guide Assigned*\n\nHello ${booking.customerData.fullName}, we have assigned a guide for your tour "${booking.tourTitle}" on ${booking.date}.\n\n*Your Guide:* ${guide.name}\n*Guide WhatsApp:* ${guide.whatsapp}\n\nOur guide will contact you soon for pickup details. Enjoy your trip!`;
      
      if (settings?.whatsappTemplates?.guide_assigned?.enabled) {
        const template = settings.whatsappTemplates.guide_assigned.message;
        customerMsg = generateBookingMessage(template, packagedBooking);
      }
      
      await sendCustomWhatsApp(booking.customerData.phone || '', customerMsg, packagedBooking, false, true);
    } catch (err) {
      console.warn("Guest WhatsApp auto alert failed:", err);
    }

    try {
      await sendBookingEmail('guide_assigned', packagedBooking);
    } catch (err) {
      console.warn("Guide auto email Dispatch alert failed:", err);
    }

    const logger: BookingLog = {
      timestamp: new Date().toISOString(),
      type: 'assignment',
      message: `Guide assigned: ${guide.name} (+${guide.whatsapp})`,
      userName: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin'
    };

    await updateDoc(doc(db, 'bookings', booking.id), {
      assignedGuideId: guide.id,
      assignedGuideName: guide.name,
      assignedGuideWhatsapp: guide.whatsapp,
      updatedAt: serverTimestamp(),
      logs: [...(booking.logs || []), logger]
    });
  };

  const handleToggleSelectAll = () => {
    const listIds = paginatedList.map(b => b.id);
    const allSelected = listIds.every(id => selectedIds.includes(id));
    
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !listIds.includes(id)));
    } else {
      setSelectedIds(prev => {
        const next = [...prev];
        listIds.forEach(id => {
          if (!next.includes(id)) next.push(id);
        });
        return next;
      });
    }
  };

  const handleSelectRow = (id: string, e: any) => {
    e.stopPropagation();
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const executeBulkStatusChange = async (nextStatus: 'confirmed' | 'cancelled' | 'completed' | 'pending') => {
    if (!selectedIds.length) return;
    if (!confirm(`Change status to ${nextStatus.toUpperCase()} for the ${selectedIds.length} selected bookings?`)) return;

    setIsBulkProcessing(true);
    try {
      for (const id of selectedIds) {
        const b = bookings.find(x => x.id === id);
        if (b) {
          const logger: BookingLog = {
            timestamp: new Date().toISOString(),
            type: 'status_change',
            message: `Bulk status update to: ${nextStatus.toUpperCase()}`,
            userName: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin'
          };
          await updateDoc(doc(db, 'bookings', id), {
            status: nextStatus,
            updatedAt: serverTimestamp(),
            logs: [...(b.logs || []), logger]
          });
        }
      }
      alert(`Updated status to ${nextStatus.toUpperCase()} on ${selectedIds.length} items.`);
      setSelectedIds([]);
    } catch (e) {
      console.error(e);
      alert("Failure executing bulk updates.");
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const executeBulkGuideAssign = async () => {
    if (!selectedIds.length || !bulkGuide) return;
    const guide = guides.find(g => g.id === bulkGuide);
    if (!guide) return;

    if (!confirm(`Assign ${guide.name} to the ${selectedIds.length} selected bookings?`)) return;

    setIsBulkProcessing(true);
    try {
      let runCount = 0;
      for (const id of selectedIds) {
        const b = bookings.find(x => x.id === id);
        if (b && b.status !== 'cancelled') {
          await handleTriggerGuideDispatch(b, guide);
          runCount++;
        }
      }
      alert(`Assigned ${guide.name} to ${runCount} active tours.`);
      setSelectedIds([]);
      setBulkGuide("");
    } catch (e) {
      console.error(e);
      alert("Error occurred during bulk guide assignment.");
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const executeBulkDelete = async () => {
    if ((currentUserProfile?.role !== 'admin' && currentUserProfile?.role !== 'superadmin')) {
      alert("Access Restricted: Only Admin accounts can delete bookings.");
      return;
    }
    if (!selectedIds.length) return;
    if (!confirm(`Confirm permanent deletion of ${selectedIds.length} bookings? This action cannot be undone.`)) return;

    setIsBulkProcessing(true);
    try {
      for (const id of selectedIds) {
        await deleteDoc(doc(db, 'bookings', id));
      }
      alert(`Removed ${selectedIds.length} booking records.`);
      setSelectedIds([]);
    } catch (e) {
      console.error(e);
      alert("Bulk delete failed.");
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const exportToExcelFormat = () => {
    const listToExport = filteredBookings;
    if (!listToExport.length) {
      alert("No matching bookings to export.");
      return;
    }

    const headers = [
      "ID", "Trip Date", "Pickup Time", "Customer Lead Name", "WhatsApp", "Email", 
      "Nationality", "Tour Title", "Selected Product Package", "Guests", "Total Value",
      "Channel", "Status", "Assigned Guide", "Internal Notes"
    ];

    const dataCSV = listToExport.map(b => [
      b.id, b.date, b.time || 'N/A', b.customerData.fullName, b.customerData.phone, b.customerData.email,
      b.customerData.nationality || b.customerData.country || 'N/A', b.tourTitle, b.packageName,
      formatBookingGuestsSummary(b), b.totalAmount,
      b.bookingSource || 'Direct', b.status, b.assignedGuideName || 'Unassigned',
      (b.internalNotes || '').replace(/\r?\n|\r/g, ' ')
    ]);

    const finalCSVString = [
      headers.map((h) => neutralizeCsvCell(h)).join(','),
      ...dataCSV.map(row => row.map(val => neutralizeCsvCell(val)).join(','))
    ].join('\n');

    const byteBlob = new Blob([finalCSVString], { type: 'text/csv;charset=utf-8;' });
    const dynamicURL = URL.createObjectURL(byteBlob);
    const trigger = document.createElement("a");
    trigger.setAttribute("href", dynamicURL);
    trigger.setAttribute("download", `bookings_export_${format(new Date(), 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(trigger);
    trigger.click();
    document.body.removeChild(trigger);
    URL.revokeObjectURL(dynamicURL);
  };

  const triggerLandscapePrintPdf = () => {
    const printer = window.open('', '_blank');
    if (!printer) return;
    printer.opener = null;

    const manifestTableRows = filteredBookings.map(b => {
      const paxCount = (b.participants?.adults || 0) + (b.participants?.children || 0);
      const paxSubLabel = isSingleTandemBooking(b) && b.rideOptions
        ? formatRideOptionsSummary(b.rideOptions.singleCount || 0, b.rideOptions.tandemCount || 0, b.rideOptions.singleLabel, b.rideOptions.tandemLabel)
        : `${b.participants?.adults || 0}A, ${b.participants?.children || 0}C`;
      const statusStyle = b.status === 'confirmed'
        ? '#E9F5EE; color: #1F5E3B'
        : b.status === 'completed'
        ? '#EEF4F0; color: #163326'
        : b.status === 'cancelled'
        ? '#FDF2F2; color: #9E3B33'
        : '#FBF3E8; color: #B86B1E';
      const guideCell = b.assignedGuideName
        ? escapeHtml(b.assignedGuideName)
        : '<span style="color:#9E3B33; font-weight:700;">Unassigned</span>';
      return `
      <tr style="border-bottom: 1px solid #e1e8ed; font-size: 11px;">
        <td style="padding: 6px 10px; font-family: monospace; font-weight: bold; color: #1e293b;">#${escapeHtml(b.id.slice(-8))}</td>
        <td style="padding: 6px 10px;">${escapeHtml(b.date)} <br><small style="color:#64748b; font-weight: bold;">${escapeHtml(b.time || '')}</small></td>
        <td style="padding: 6px 10px; font-weight: bold; color: #0f172a;">${escapeHtml(b.customerData.fullName)}<br><small style="color: #64748b; font-weight: normal;">+${escapeHtml(b.customerData.phone)}</small></td>
        <td style="padding: 6px 10px;"><strong>${escapeHtml(b.tourTitle)}</strong><br><small style="color:#163326; font-weight: bold;">${escapeHtml(b.packageName)}</small></td>
        <td style="padding: 6px 10px; font-weight: bold; text-align: center;">${escapeHtml(paxCount)} Guests<br><span style="font-size: 9px; color:#64748b">${escapeHtml(paxSubLabel)}</span></td>
        <td style="padding: 6px 10px; text-align: right; font-family: monospace; font-weight: bold; color: #163326;">${escapeHtml(formatPrice(b.totalAmount))}</td>
        <td style="padding: 6px 10px;">
          <span style="display:inline-block; padding: 2.5px 6px; border-radius: 4px; font-size: 8px; font-weight: 700; text-transform: uppercase;
            background-color: ${statusStyle}">
            ${escapeHtml(b.status)}
          </span>
        </td>
        <td style="padding: 6px 10px; font-weight: bold; font-size: 10px;">${guideCell}</td>
        <td style="padding: 6px 10px; font-size: 10px; color:#475569;">${escapeHtml(b.internalNotes || b.customerData.pickupAddress || '')}</td>
      </tr>
    `;
    }).join('');

    printer.document.write(`
      <html>
        <head>
          <title>Departure Manifest Report - ${format(new Date(), 'yyyy-MM-dd')}</title>
          <style>
            body { font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #15231C; margin: 25px; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { background-color: #FAF7F2; border-bottom: 1px solid #E6DDD0; padding: 10px; font-size: 11px; font-weight: 700; text-align: left; color:#64756B; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #163326; padding-bottom: 12px; }
            .header h1 { font-size: 20px; font-weight: 700; margin: 0; }
            .telemetry-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-top: 15px; background-color: #FAF7F2; padding: 15px; border-radius: 8px; border: 1px solid #E6DDD0; }
            .telemetry-card { display: flex; flex-direction: column; }
            .telemetry-card span { font-size: 11px; font-weight: 600; color: #64756B; }
            .telemetry-card strong { font-size: 17px; font-weight: 700; margin-top: 3px; }
            @media print {
              body { margin: 10px; }
              .ctrl-panel-btn { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>Departure Manifest</h1>
              <p style="font-size: 11px; margin-top: 3px; color: #64756B;">
                Printed on ${format(new Date(), 'dd MMMM yyyy HH:mm')}
              </p>
            </div>
            <button onclick="window.print()" class="ctrl-panel-btn" style="padding: 10px 18px; background: #163326; color: white; border: none; font-weight: 600; border-radius: 8px; font-size: 12px; cursor: pointer;">
              Print / Export PDF
            </button>
          </div>

          <div class="telemetry-row">
            <div class="telemetry-card">
              <span>Reservations</span>
              <strong>${stats.total}</strong>
            </div>
            <div class="telemetry-card">
              <span>Total Guests</span>
              <strong>${stats.pax}</strong>
            </div>
            <div class="telemetry-card">
              <span>Confirmed Revenue</span>
              <strong>${formatPrice(stats.revenue)}</strong>
            </div>
            <div class="telemetry-card">
              <span>Guide Assignment</span>
              <strong>${stats.assigned} Assigned / ${stats.unassigned} Unassigned</strong>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 85px;">Booking ID</th>
                <th style="width: 110px;">Departure Date</th>
                <th style="width: 140px;">Lead Guest</th>
                <th>Tour & Package</th>
                <th style="width: 90px; text-align: center;">Guests</th>
                <th style="text-align: right; width: 110px;">Amount</th>
                <th style="width: 90px;">Status</th>
                <th style="width: 130px;">Assigned Guide</th>
                <th style="width: 200px;">Pickup / Notes</th>
              </tr>
            </thead>
            <tbody>
              ${manifestTableRows}
            </tbody>
          </table>
        </body>
      </html>
    `);
    printer.document.close();
  };

  const [targetDailyDate, setTargetDailyDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));

  const targetDailyBookings = useMemo(() => {
    return bookings
      .filter(b => {
        if (currentUserProfile?.role === 'supplier') {
          return b.supplierId === currentUserProfile.uid;
        }
        return true;
      })
      .filter(b => b.date === targetDailyDate)
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  }, [bookings, targetDailyDate, currentUserProfile]);

  const dailyScheduleStats = useMemo(() => {
    const active = targetDailyBookings;
    const total = active.length;
    const uncompletedActive = active.filter(b => b.status !== 'cancelled' && b.status !== 'completed').length;
    const assigned = active.filter(b => b.status !== 'cancelled' && b.assignedGuideId).length;
    
    const passengerSum = active
      .filter(b => b.status !== 'cancelled')
      .reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);

    return {
      total,
      pax: passengerSum,
      assigned,
      unassigned: Math.max(0, uncompletedActive - active.filter(b => b.status !== 'cancelled' && b.status !== 'completed' && b.assignedGuideId).length),
      cancelled: active.filter(b => b.status === 'cancelled').length
    };
  }, [targetDailyBookings]);

  const handleCopyWhatsappBriefing = () => {
    if (!targetDailyBookings.length) {
      alert("No departures scheduled on this date.");
      return;
    }
    let briefingText = `*DAILY DEPARTURE SCHEDULE - ${format(parseISO(targetDailyDate), 'EEEE, d MMMM yyyy').toUpperCase()}*\n`;
    briefingText += `Total Guests: ${dailyScheduleStats.pax} | Departures: ${dailyScheduleStats.total}\n`;
    briefingText += `========================================\n\n`;

    targetDailyBookings.forEach((b, index) => {
      if (b.status === 'cancelled') return;
      briefingText += `${index + 1}. *[${b.time || 'Pending Time'}]* - Ref: #${b.id.slice(-8)}\n`;
      briefingText += `   *Tour:* ${b.tourTitle}\n`;
      briefingText += `   *Package:* ${b.packageName}\n`;
      briefingText += `   *Guest:* ${b.customerData.fullName} (${isSingleTandemBooking(b) ? formatBookingGuestsSummary(b) : `${b.participants.adults}A, ${b.participants.children}C`})\n`;
      briefingText += `   *WhatsApp:* +${b.customerData.phone}\n`;
      briefingText += `   *Pickup Address:* ${b.customerData.pickupAddress || 'No Address Provided'}\n`;
      briefingText += `   *Guide:* ${b.assignedGuideName ? `${b.assignedGuideName} (+${b.assignedGuideWhatsapp})` : 'UNASSIGNED'}\n`;
      briefingText += `   *Status:* ${b.status.toUpperCase()} | *Amount:* ${formatPrice(b.totalAmount)} (${b.paymentStatus === 'paid' ? 'PAID' : 'COLLECT ON ARRIVAL'})\n`;
      if (b.internalNotes) briefingText += `   *Note:* "${b.internalNotes}"\n`;
      briefingText += `\n`;
    });

    navigator.clipboard.writeText(briefingText);
    alert("Daily departure summary copied to clipboard.");
  };

  const calendarMonthStart = startOfMonth(new Date(selectedYear + "-" + selectedMonth + "-15"));
  const calendarMonthEnd = endOfMonth(calendarMonthStart);
  const calendarWeekStart = startOfWeek(calendarMonthStart);
  const calendarWeekEnd = endOfWeek(calendarMonthEnd);

  const calendarDays = useMemo(() => {
    try {
      return eachDayOfInterval({
        start: calendarWeekStart,
        end: calendarWeekEnd,
      });
    } catch (e) {
      return [];
    }
  }, [calendarWeekStart, calendarWeekEnd]);

  const handleNextMonth = () => {
    const nextDate = addMonths(calendarMonthStart, 1);
    setSelectedYear(nextDate.getFullYear().toString());
    setSelectedMonth((nextDate.getMonth() + 1).toString().padStart(2, '0'));
  };

  const handlePrevMonth = () => {
    const prevDate = subMonths(calendarMonthStart, 1);
    setSelectedYear(prevDate.getFullYear().toString());
    setSelectedMonth((prevDate.getMonth() + 1).toString().padStart(2, '0'));
  };

  const goToToday = () => {
    const today = new Date();
    setSelectedYear(today.getFullYear().toString());
    setSelectedMonth((today.getMonth() + 1).toString().padStart(2, '0'));
    setSelectedDay(today.getDate().toString().padStart(2, '0'));
  };

  const getBookingsForDay = (day: Date) => {
    const dayStr = format(day, "yyyy-MM-dd");
    return bookings
      .filter(b => {
        if (currentUserProfile?.role === "supplier") {
          return b.supplierId === currentUserProfile.uid;
        }
        return true;
      })
      .filter(b => b.date === dayStr);
  };

  return (
    <div className="space-y-6 text-[#15231C]">
      {/* Unified Page Header & View Mode Switcher */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#15231C] tracking-tight">
            Bookings &amp; Dispatch
          </h1>
          <p className="text-sm text-[#5A6760] mt-1">
            Manage guest reservations, assign guides, and export manifests across <span className="tabular-nums font-semibold text-[#15231C]">{bookings.length}</span> total bookings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-[8px] border border-[#E6DDD0] self-start xl:self-auto">
          <button
            onClick={() => { setViewMode('list'); setQuickShortcut('all'); }}
            className={cn(
              "px-3.5 py-2 rounded-[6px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
              viewMode === 'list' ? "bg-[#163326] text-white" : "text-[#5A6760] hover:text-[#15231C]"
            )}
          >
            <Icons.List className="h-3.5 w-3.5" /> List View
          </button>
          <button
            onClick={() => { setViewMode('daily'); }}
            className={cn(
              "px-3.5 py-2 rounded-[6px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
              viewMode === 'daily' ? "bg-[#163326] text-white" : "text-[#5A6760] hover:text-[#15231C]"
            )}
          >
            <Icons.Clock4 className="h-3.5 w-3.5" /> Daily Schedule
          </button>
          <button
            onClick={() => { setViewMode('calendar'); }}
            className={cn(
              "px-3.5 py-2 rounded-[6px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
              viewMode === 'calendar' ? "bg-[#163326] text-white" : "text-[#5A6760] hover:text-[#15231C]"
            )}
          >
            <Icons.CalendarDays className="h-3.5 w-3.5" /> Monthly Calendar
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 space-y-4">
        {/* Search Input & Export Buttons */}
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Icons.Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64756B]" />
            <input
              type="text"
              placeholder="Search by guest name, booking ID, phone number, email, or guide..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-9 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-xs font-medium text-[#15231C] placeholder:text-[#64756B] focus:border-[#163326] focus:bg-white outline-none transition-colors"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 hover:bg-[#E6DDD0]/50 rounded-[6px]">
                <Icons.X className="h-3.5 w-3.5 text-[#64756B]" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={exportToExcelFormat}
              className="px-3.5 py-2.5 bg-white hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] font-semibold text-xs rounded-[8px] transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Icons.Download className="h-3.5 w-3.5 text-[#163326]" /> Export CSV
            </button>
            <button
              onClick={triggerLandscapePrintPdf}
              className="px-3.5 py-2.5 bg-white hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] font-semibold text-xs rounded-[8px] transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Icons.Printer className="h-3.5 w-3.5 text-[#B86B1E]" /> Print Manifest
            </button>
          </div>
        </div>

        {/* Filter Row 1: Date & Status Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 pt-3 border-t border-[#E6DDD0]">
          
          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Date Type</label>
            <select
              value={dateFilterType}
              onChange={e => setDateFilterType(e.target.value as any)}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="tour">Tour Departure Date</option>
              <option value="booked">Booking Created Date</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Year</label>
            <select
              value={selectedYear}
              onChange={e => { setSelectedYear(e.target.value); setQuickShortcut('all'); }}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">All Years</option>
              {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Month</label>
            <select
              value={selectedMonth}
              onChange={e => { setSelectedMonth(e.target.value); setQuickShortcut('all'); }}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">All Months</option>
              {['01','02','03','04','05','06','07','08','09','10','11','12'].map(m => (
                <option key={m} value={m}>{format(new Date(`2026-${m}-15`), 'MMMM')}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Day</label>
            <select
              value={selectedDay}
              onChange={e => { setSelectedDay(e.target.value); setQuickShortcut('all'); }}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">All Days</option>
              {Array.from({ length: 31 }).map((_, i) => {
                const dayVal = (i + 1).toString().padStart(2, '0');
                return <option key={dayVal} value={dayVal}>Day {i + 1}</option>;
              })}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Quick Range</label>
            <select
              value={quickShortcut}
              onChange={e => { setQuickShortcut(e.target.value); if (e.target.value !== 'all') { setCustomRange({ start: '', end: '' }); setSelectedDay('all'); } }}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">Custom Date Filter</option>
              <option value="today">Today</option>
              <option value="tomorrow">Tomorrow</option>
              <option value="this_month">This Month</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Booking Status</label>
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-semibold outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {/* Filter Row 2: Tour, Guide Assignment, Channel, Custom Date Range */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#E6DDD0]">
          
          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Tour</label>
            <select
              value={filterTourId}
              onChange={e => setFilterTourId(e.target.value)}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">All Tours</option>
              {tourOptions.map(t => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Guide Assignment</label>
            <select
              value={filterGuideState}
              onChange={e => setFilterGuideState(e.target.value)}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">All Assignments</option>
              <option value="assigned">Assigned Guides Only</option>
              <option value="unassigned">Unassigned Bookings</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#64756B]">Booking Channel</label>
            <select
              value={filterSource}
              onChange={e => setFilterSource(e.target.value)}
              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-2 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
            >
              <option value="all">All Channels</option>
              <option value="Direct">Direct Website</option>
              <option value="Klook">Klook</option>
              <option value="Viator">Viator</option>
              <option value="GetYourGuide">GetYourGuide</option>
              <option value="Manual">Manual Entry</option>
              <option value="Agent">Partner Agent</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#64756B]">Start Date</label>
              <input
                type="date"
                value={customRange.start}
                onChange={e => { setCustomRange(p => ({ ...p, start: e.target.value })); setQuickShortcut('all'); }}
                className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-1.5 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#64756B]">End Date</label>
              <input
                type="date"
                value={customRange.end}
                onChange={e => { setCustomRange(p => ({ ...p, end: e.target.value })); setQuickShortcut('all'); }}
                className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-2.5 py-1.5 text-xs font-medium outline-none text-[#15231C] focus:border-[#163326]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white px-5 py-4 border border-[#E6DDD0] rounded-[10px]">
          <p className="text-xs font-medium text-[#64756B] mb-1">Reservations</p>
          <p className="text-2xl font-bold text-[#15231C] tabular-nums leading-tight">{stats.total}</p>
        </div>
        <div className="bg-white px-5 py-4 border border-[#E6DDD0] rounded-[10px]">
          <p className="text-xs font-medium text-[#64756B] mb-1">Total Guests</p>
          <p className="text-2xl font-bold text-[#15231C] tabular-nums leading-tight">{stats.pax} <span className="text-sm font-medium text-[#64756B]">Guests</span></p>
        </div>
        <div className="bg-white px-5 py-4 border border-[#E6DDD0] rounded-[10px]">
          <p className="text-xs font-medium text-[#64756B] mb-1">Unassigned Guides</p>
          <p className={cn("text-2xl font-bold tabular-nums leading-tight", stats.unassigned > 0 ? "text-[#B86B1E]" : "text-[#15231C]")}>
            {stats.unassigned} <span className="text-sm font-medium text-[#64756B]">Pending</span>
          </p>
        </div>
        <div className="bg-white px-5 py-4 border border-[#E6DDD0] rounded-[10px]">
          <p className="text-xs font-medium text-[#64756B] mb-1">Confirmed Revenue</p>
          <p className="text-2xl font-bold text-[#163326] tabular-nums leading-tight">{formatPrice(stats.revenue)}</p>
        </div>
      </div>

      {/* Multi-Select Bulk Actions Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#163326] text-white rounded-[10px] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-[#1E4433] sticky bottom-4 z-40">
          <div className="flex items-center gap-3">
            <div className="h-7 w-7 rounded-[6px] bg-white/15 text-white font-bold text-xs flex items-center justify-center tabular-nums">
              {selectedIds.length}
            </div>
            <div>
              <p className="text-xs font-semibold leading-none">Selected Bookings</p>
              <p className="text-xs text-white/70 mt-1">Apply status updates or guide assignments across selected rows.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => executeBulkStatusChange('confirmed')}
              className="px-3 py-1.5 bg-[#E9F5EE] text-[#1F5E3B] hover:bg-white text-xs font-semibold rounded-[8px] transition-colors cursor-pointer"
              disabled={isBulkProcessing}
            >
              Mark Confirmed
            </button>
            <button
              onClick={() => executeBulkStatusChange('completed')}
              className="px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-[8px] transition-colors cursor-pointer"
              disabled={isBulkProcessing}
            >
              Mark Completed
            </button>
            <button
              onClick={() => executeBulkStatusChange('cancelled')}
              className="px-3 py-1.5 bg-[#9E3B33] hover:bg-[#842F28] text-white text-xs font-semibold rounded-[8px] transition-colors cursor-pointer"
              disabled={isBulkProcessing}
            >
              Mark Cancelled
            </button>

            {(currentUserProfile?.role === 'admin' || currentUserProfile?.role === 'superadmin') && (
              <button
                onClick={executeBulkDelete}
                className="px-3 py-1.5 bg-transparent hover:bg-[#9E3B33]/30 text-[#F2D5D3] border border-[#9E3B33] text-xs font-semibold rounded-[8px] transition-colors cursor-pointer"
                disabled={isBulkProcessing}
              >
                Delete Selected
              </button>
            )}

            <div className="h-6 w-px bg-white/20 hidden md:block" />

            <div className="flex items-center gap-1.5">
              <select
                value={bulkGuide}
                onChange={e => setBulkGuide(e.target.value)}
                className="bg-white/10 border border-white/20 text-white text-xs font-medium rounded-[8px] px-2.5 py-1.5 focus:outline-none"
              >
                <option value="" className="text-[#15231C]">Select guide to assign...</option>
                {guides.map(g => (
                  <option key={g.id} value={g.id} className="text-[#15231C]">{g.name}</option>
                ))}
              </select>
              <button
                onClick={executeBulkGuideAssign}
                className="px-3 py-1.5 bg-[#B86B1E] hover:bg-[#A05B16] text-white rounded-[8px] text-xs font-semibold transition-colors disabled:opacity-50"
                disabled={!bulkGuide || isBulkProcessing}
              >
                Assign Guide
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1. LIST VIEW */}
      {viewMode === 'list' && (
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs bg-white min-w-[1140px]">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#E6DDD0] text-xs font-semibold text-[#64756B]">
                  <th className="py-3.5 px-3 pl-5 text-center w-[48px]">
                    <input
                      type="checkbox"
                      checked={paginatedList.length > 0 && paginatedList.every(b => selectedIds.includes(b.id))}
                      onChange={handleToggleSelectAll}
                      className="rounded-[4px] border-[#D8CFC0] text-[#163326] focus:ring-[#163326] cursor-pointer h-4 w-4"
                    />
                  </th>
                  <th className="py-3.5 px-3 w-[135px]">Booking / Date</th>
                  <th className="py-3.5 px-3 w-[190px]">Lead Customer</th>
                  <th className="py-3.5 px-3">Tour & Package</th>
                  <th className="py-3.5 px-3 text-center w-[105px]">Guests</th>
                  <th className="py-3.5 px-3 text-right w-[115px]">Amount</th>
                  <th className="py-3.5 px-3 w-[110px]">Channel</th>
                  <th className="py-3.5 px-3 w-[140px]">Status</th>
                  <th className="py-3.5 px-3 w-[185px]">Assigned Guide</th>
                  <th className="py-3.5 px-3 pr-5 text-right w-[100px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6DDD0]/70">
                {paginatedList.map((booking) => {
                  const totalPassengers = (booking.participants?.adults || 0) + (booking.participants?.children || 0);
                  const isRowSelected = selectedIds.includes(booking.id);
                  const isRowSaving = savingRowId === booking.id;

                  return (
                    <tr 
                      key={booking.id} 
                      className={cn(
                        "hover:bg-[#FAF7F2]/70 transition-colors group cursor-pointer text-xs",
                        isRowSelected && "bg-[#EEF4F0]/60 hover:bg-[#EEF4F0]"
                      )}
                      onClick={() => {
                        setGlobalSelectedBooking(booking);
                        setOriginalBooking(booking);
                        setIsBookingDetailOpen(true);
                      }}
                    >
                      <td className="p-3 pl-5 text-center" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isRowSelected}
                          onChange={(e) => handleSelectRow(booking.id, e)}
                          className="rounded-[4px] border-[#D8CFC0] text-[#163326] focus:ring-[#163326] cursor-pointer h-4 w-4"
                        />
                      </td>

                      <td className="p-3">
                        <div className="flex flex-col gap-0.5 tabular-nums">
                          <span className="font-mono text-[11px] font-semibold text-[#163326] select-all">
                            #{booking.id.slice(-8).toUpperCase()}
                          </span>
                          <span className="font-semibold text-[#15231C]">
                            {booking.date}
                          </span>
                          {booking.time && (
                            <span className="text-[11px] text-[#64756B] flex items-center gap-1">
                              <Icons.Clock className="h-3 w-3" /> {booking.time}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="flex flex-col">
                          <span className="font-semibold text-[#15231C] leading-tight select-all">
                            {booking.customerData?.fullName || 'Guest'}
                          </span>
                          <span className="text-[11px] text-[#64756B] select-all truncate max-w-[180px]">
                            {booking.customerData?.email || '—'}
                          </span>
                          {booking.customerData?.phone && (
                            <span className="text-[11px] text-[#64756B] tabular-nums select-all">
                              +{booking.customerData.phone.replace(/^\++/, '')}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="max-w-[280px]">
                          <span className="font-semibold text-[#15231C] block truncate group-hover:text-[#163326] leading-tight">
                            {booking.tourTitle}
                          </span>
                          <span className="text-[11px] text-[#64756B] block mt-0.5 truncate">
                            {booking.packageName}
                          </span>
                        </div>
                      </td>

                      <td className="p-3 text-center">
                        <div className="inline-block bg-[#FAF7F2] border border-[#E6DDD0] px-2.5 py-1 rounded-[6px] text-center tabular-nums">
                          <span className="font-semibold text-[#15231C] block text-xs">
                            {totalPassengers} {totalPassengers === 1 ? 'Guest' : 'Guests'}
                          </span>
                          <span className="text-[10px] text-[#64756B] block whitespace-nowrap">
                            {isSingleTandemBooking(booking) && booking.rideOptions
                              ? formatRideOptionsSummary(
                                  booking.rideOptions.singleCount || 0,
                                  booking.rideOptions.tandemCount || 0,
                                  booking.rideOptions.singleLabel,
                                  booking.rideOptions.tandemLabel
                                )
                              : `${booking.participants?.adults || 0}A, ${booking.participants?.children || 0}C`}
                          </span>
                        </div>
                      </td>

                      <td className="p-3 text-right tabular-nums">
                        <div className="font-bold text-[#15231C] text-xs">
                          {formatPrice(booking.totalAmount)}
                        </div>
                        <span className="text-[11px] text-[#64756B] block capitalize">
                          {(booking.paymentMethod || 'manual').replace(/_/g, ' ')}
                        </span>
                      </td>

                      <td className="p-3">
                        <span className="inline-block px-2.5 py-1 rounded-[6px] text-[11px] font-medium bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0]">
                          {booking.bookingSource || 'Direct'}
                        </span>
                      </td>

                      <td className="p-3" onClick={e => e.stopPropagation()}>
                        <div className="relative min-w-[120px]">
                          {isRowSaving ? (
                            <div className="flex items-center gap-1.5 text-[#163326] text-xs font-medium">
                              <Icons.Loader2 className="animate-spin h-3.5 w-3.5" /> Saving...
                            </div>
                          ) : (
                            <select
                              value={booking.status}
                              onChange={e => handleQuickStatusUpdate(booking, e.target.value)}
                              className={cn(
                                "w-full rounded-[6px] px-2.5 py-1.5 text-xs font-semibold border outline-none cursor-pointer",
                                booking.status === 'confirmed' ? "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]" :
                                booking.status === 'completed' ? "bg-[#EEF4F0] text-[#163326] border-[#CFE0D5]" :
                                booking.status === 'cancelled' ? "bg-[#FDF2F2] text-[#9E3B33] border-[#F2D5D3]" :
                                "bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]"
                              )}
                            >
                              <option value="pending">Pending</option>
                              <option value="confirmed">Confirmed</option>
                              <option value="completed">Completed</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          )}
                        </div>
                      </td>

                      <td className="p-3" onClick={e => e.stopPropagation()}>
                        {booking.status === 'cancelled' ? (
                          <span className="text-xs font-medium text-[#9E3B33] bg-[#FDF2F2] border border-[#F2D5D3] px-2.5 py-1.5 rounded-[6px] block text-center">
                            Cancelled
                          </span>
                        ) : isRowSaving ? (
                          <div className="flex items-center justify-center text-xs font-medium text-[#64756B]">
                            Updating...
                          </div>
                        ) : (
                          <div className="relative min-w-[160px]">
                            <select
                              value={booking.assignedGuideId || ''}
                              onChange={e => handleQuickAssignGuide(booking, e.target.value)}
                              className={cn(
                                "w-full rounded-[6px] px-2.5 py-1.5 text-xs font-medium border outline-none cursor-pointer",
                                booking.assignedGuideId
                                  ? "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]"
                                  : "bg-[#FAF7F2] text-[#64756B] border-[#E6DDD0]"
                              )}
                            >
                              <option value="">Unassigned</option>
                              {guides.map(g => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </td>

                      <td className="p-3 pr-5 text-right" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setGlobalSelectedBooking(booking);
                              setOriginalBooking(booking);
                              setIsBookingDetailOpen(true);
                            }}
                            className="p-2 hover:bg-[#FAF7F2] text-[#15231C] rounded-[6px] border border-[#E6DDD0] transition-colors"
                            title="View Details"
                          >
                            <Icons.ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                          
                          {(currentUserProfile?.role === 'admin' || currentUserProfile?.role === 'superadmin') && (
                            <button
                              onClick={() => handleDeleteBooking(booking.id)}
                              className="p-2 hover:bg-[#FDF2F2] text-[#64756B] hover:text-[#9E3B33] rounded-[6px] border border-[#E6DDD0] transition-colors"
                              title="Delete Booking"
                            >
                              <Icons.Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredBookings.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-16 text-center text-[#64756B] text-sm">
                      No matching bookings found for the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {filteredBookings.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-5 py-3.5 border-t border-[#E6DDD0] bg-[#FAF7F2]/50 text-xs">
              <div className="flex items-center gap-3">
                <span className="text-[#64756B] font-medium">Rows per page</span>
                <select
                  value={pageSize}
                  onChange={e => setPageSize(Number(e.target.value))}
                  className="bg-white border border-[#E6DDD0] rounded-[6px] px-2.5 py-1 font-medium outline-none text-[#15231C]"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={250}>250</option>
                  <option value={500}>500</option>
                </select>
                <span className="text-[#64756B] tabular-nums whitespace-nowrap">
                  Showing {Math.min(filteredBookings.length, (currentPage - 1) * pageSize + 1)}–{Math.min(filteredBookings.length, currentPage * pageSize)} of {filteredBookings.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 font-medium text-[#15231C]">
                <button
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage === 1}
                  className="px-2.5 py-1.5 bg-white border border-[#E6DDD0] rounded-[6px] hover:bg-[#FAF7F2] disabled:opacity-40 cursor-pointer"
                >
                  First
                </button>
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-2.5 py-1.5 bg-white border border-[#E6DDD0] rounded-[6px] hover:bg-[#FAF7F2] disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <span className="px-3 py-1.5 bg-white border border-[#E6DDD0] text-[#15231C] font-semibold rounded-[6px] tabular-nums">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-2.5 py-1.5 bg-white border border-[#E6DDD0] rounded-[6px] hover:bg-[#FAF7F2] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
                <button
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage === totalPages}
                  className="px-2.5 py-1.5 bg-white border border-[#E6DDD0] rounded-[6px] hover:bg-[#FAF7F2] disabled:opacity-40 cursor-pointer"
                >
                  Last
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. DAILY SCHEDULE VIEW */}
      {viewMode === 'daily' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setTargetDailyDate(format(addDays(parseISO(targetDailyDate), -1), 'yyyy-MM-dd'))}
                className="p-2 hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-[#64756B] hover:text-[#15231C] transition-colors"
              >
                <Icons.ChevronLeft className="h-4 w-4" />
              </button>
              <h3 className="text-base font-bold text-[#15231C] min-w-[200px] text-center">
                {format(parseISO(targetDailyDate), 'EEEE, d MMMM yyyy')}
              </h3>
              <button
                onClick={() => setTargetDailyDate(format(addDays(parseISO(targetDailyDate), 1), 'yyyy-MM-dd'))}
                className="p-2 hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-[#64756B] hover:text-[#15231C] transition-colors"
              >
                <Icons.ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={targetDailyDate}
                onChange={e => setTargetDailyDate(e.target.value)}
                className="bg-white border border-[#E6DDD0] rounded-[8px] px-3 py-2 text-xs font-medium outline-none text-[#15231C]"
              />
              <button
                onClick={() => setTargetDailyDate(format(new Date(), 'yyyy-MM-dd'))}
                className="px-3.5 py-2 hover:bg-[#FAF7F2] border border-[#E6DDD0] font-semibold text-xs rounded-[8px] transition-colors text-[#15231C] cursor-pointer"
              >
                Today
              </button>
              <button
                onClick={handleCopyWhatsappBriefing}
                className="px-4 py-2 bg-[#163326] hover:bg-[#1E4433] text-white font-semibold text-xs rounded-[8px] transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Icons.Copy className="h-3.5 w-3.5" /> Copy Daily Summary
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E6DDD0] p-4 rounded-[10px]">
              <p className="text-xs font-medium text-[#64756B]">Scheduled Departures</p>
              <p className="text-xl font-bold text-[#15231C] tabular-nums mt-1">{dailyScheduleStats.total}</p>
            </div>
            <div className="bg-white border border-[#E6DDD0] p-4 rounded-[10px]">
              <p className="text-xs font-medium text-[#64756B]">Total Guests</p>
              <p className="text-xl font-bold text-[#15231C] tabular-nums mt-1">{dailyScheduleStats.pax}</p>
            </div>
            <div className="bg-white border border-[#E6DDD0] p-4 rounded-[10px]">
              <p className="text-xs font-medium text-[#64756B]">Assigned Guides</p>
              <p className="text-xl font-bold text-[#1F5E3B] tabular-nums mt-1">{dailyScheduleStats.assigned}</p>
            </div>
            <div className="bg-white border border-[#E6DDD0] p-4 rounded-[10px]">
              <p className="text-xs font-medium text-[#64756B]">Unassigned Bookings</p>
              <p className="text-xl font-bold text-[#B86B1E] tabular-nums mt-1">{dailyScheduleStats.unassigned}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {targetDailyBookings.map((b) => {
              const paxCount = (b.participants?.adults || 0) + (b.participants?.children || 0);
              const isUrgentUnassigned = b.status !== 'cancelled' && !b.assignedGuideId;

              return (
                <div
                  key={b.id}
                  onClick={() => {
                    setGlobalSelectedBooking(b);
                    setOriginalBooking(b);
                    setIsBookingDetailOpen(true);
                  }}
                  className={cn(
                    "bg-white rounded-[10px] border p-4 transition-colors cursor-pointer flex flex-col justify-between space-y-3 group",
                    b.status === 'cancelled' ? "border-[#F2D5D3] opacity-60" :
                    isUrgentUnassigned ? "border-[#EAD3B5] hover:border-[#B86B1E]" :
                    "border-[#E6DDD0] hover:border-[#163326]"
                  )}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs text-[#64756B]">
                        <Icons.Clock className="h-4 w-4 text-[#163326]" />
                        <span className="font-bold text-[#15231C] text-sm tabular-nums">{b.time || "Time Pending"}</span>
                      </div>
                      <span className={cn(
                        "inline-block px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border capitalize",
                        b.status === 'confirmed' ? "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]" :
                        b.status === 'completed' ? "bg-[#EEF4F0] text-[#163326] border-[#CFE0D5]" :
                        b.status === 'cancelled' ? "bg-[#FDF2F2] text-[#9E3B33] border-[#F2D5D3]" :
                        "bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]"
                      )}>
                        {b.status}
                      </span>
                    </div>

                    <div>
                      <span className="font-mono text-[11px] font-medium text-[#64756B]">Ref: #{b.id.slice(-8).toUpperCase()}</span>
                      <h4 className="font-bold text-sm text-[#15231C] group-hover:text-[#163326] transition-colors line-clamp-2 mt-0.5">
                        {b.tourTitle}
                      </h4>
                      <p className="text-xs text-[#64756B] mt-0.5">
                        {b.packageName}
                      </p>
                    </div>

                    <div className="bg-[#FAF7F2] p-3 rounded-[8px] border border-[#E6DDD0] text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[#64756B]">Lead Guest</span>
                        <span className="font-semibold text-[#15231C] text-right max-w-[160px] truncate">{b.customerData?.fullName || 'Guest'}</span>
                      </div>
                      <div className="flex justify-between tabular-nums">
                        <span className="text-[#64756B]">Guests</span>
                        <span className="font-semibold text-[#163326]">
                          {isSingleTandemBooking(b) && b.rideOptions
                            ? `${paxCount} (${formatRideOptionsSummary(b.rideOptions.singleCount || 0, b.rideOptions.tandemCount || 0, b.rideOptions.singleLabel, b.rideOptions.tandemLabel)})`
                            : `${paxCount} (${b.participants?.adults || 0}A, ${b.participants?.children || 0}C)`}
                        </span>
                      </div>
                      <div className="flex justify-between tabular-nums">
                        <span className="text-[#64756B]">Phone</span>
                        <span className="font-medium text-[#15231C] select-all truncate">+{b.customerData?.phone?.replace(/^\++/, '') || '—'}</span>
                      </div>
                    </div>

                    {b.customerData?.pickupAddress && (
                      <div className="text-xs text-[#64756B] flex items-start gap-1.5 pt-1">
                        <Icons.MapPin className="h-3.5 w-3.5 text-[#B86B1E] shrink-0 mt-0.5" />
                        <span className="line-clamp-2 leading-snug">Pickup: {b.customerData.pickupAddress}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#E6DDD0]" onClick={e => e.stopPropagation()}>
                    {b.status === 'cancelled' ? (
                      <div className="bg-[#FDF2F2] text-[#9E3B33] text-xs font-semibold py-2 rounded-[6px] text-center">
                        Cancelled
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-medium text-[#64756B]">Assigned Guide</label>
                          {b.assignedGuideId ? (
                            <span className="text-[11px] font-semibold text-[#1F5E3B] bg-[#E9F5EE] px-2 py-0.5 rounded-[6px]">Assigned</span>
                          ) : (
                            <span className="text-[11px] font-semibold text-[#B86B1E] bg-[#FBF3E8] px-2 py-0.5 rounded-[6px]">Unassigned</span>
                          )}
                        </div>
                        <select
                          value={b.assignedGuideId || ''}
                          onChange={e => handleQuickAssignGuide(b, e.target.value)}
                          className={cn(
                            "w-full rounded-[8px] px-2.5 py-2 text-xs font-medium border outline-none cursor-pointer",
                            b.assignedGuideId
                              ? "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]"
                              : "bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0]"
                          )}
                        >
                          <option value="">Assign Guide...</option>
                          {guides.map(g => (
                            <option key={g.id} value={g.id}>{g.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {targetDailyBookings.length === 0 && (
              <div className="col-span-full py-16 text-center bg-white border border-[#E6DDD0] rounded-[10px]">
                <p className="text-[#64756B] text-sm">No departures scheduled for this date.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. MONTHLY SCHEDULE CALENDAR */}
      {viewMode === 'calendar' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-5">
              <div className="flex items-center gap-2">
                <button 
                  onClick={handlePrevMonth} 
                  className="p-2 hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-[#64756B] hover:text-[#15231C] transition-colors"
                >
                  <Icons.ChevronLeft className="h-4 w-4" />
                </button>
                <h3 className="text-base font-bold text-[#15231C] min-w-[180px] text-center">
                  {format(calendarMonthStart, 'MMMM yyyy')}
                </h3>
                <button 
                  onClick={handleNextMonth} 
                  className="p-2 hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-[#64756B] hover:text-[#15231C] transition-colors"
                >
                  <Icons.ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={goToToday}
                  className="px-4 py-2 bg-[#163326] hover:bg-[#1E4433] text-white font-semibold text-xs rounded-[8px] transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Icons.Calendar className="h-3.5 w-3.5" /> Today
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-px rounded-[8px] overflow-hidden bg-[#E6DDD0] border border-[#E6DDD0]">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                <div key={day} className="bg-[#FAF7F2] py-2.5 text-center">
                  <span className="text-xs font-semibold text-[#64756B]">{day}</span>
                </div>
              ))}
              
              {calendarDays.map((day, idx) => {
                const dayBookings = getBookingsForDay(day);
                const isSelected = isSameDay(day, new Date(selectedYear + "-" + selectedMonth + "-" + selectedDay));
                const isCurrentMonth = isSameMonth(day, calendarMonthStart);
                const totalPaxCount = dayBookings.reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);

                return (
                  <div 
                    key={idx}
                    onClick={() => {
                      setSelectedDay(format(day, 'dd'));
                      setSelectedMonth(format(day, 'MM'));
                      setSelectedYear(format(day, 'yyyy'));
                      setViewMode('list');
                    }}
                    className={cn(
                      "min-h-[100px] bg-white p-2.5 transition-colors cursor-pointer relative flex flex-col justify-between hover:bg-[#FAF7F2]",
                      !isCurrentMonth && "bg-[#FAF7F2]/60 text-[#64756B]/50",
                      isToday(day) && "bg-[#EEF4F0]/50"
                    )}
                  >
                    <div className="flex justify-between items-start">
                      <span className={cn(
                        "text-xs font-semibold tabular-nums",
                        !isCurrentMonth ? "text-[#64756B]/40" : isToday(day) ? "text-[#163326] font-bold text-sm" : "text-[#15231C]",
                        isSelected && "text-[#B86B1E]"
                      )}>
                        {format(day, 'd')}
                      </span>
                      {dayBookings.length > 0 && isCurrentMonth && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[4px] bg-[#E9F5EE] text-[#1F5E3B] tabular-nums">
                          {dayBookings.length}
                        </span>
                      )}
                    </div>

                    {dayBookings.length > 0 && isCurrentMonth && (
                      <div className="space-y-0.5 tabular-nums">
                        <div className="text-[11px] font-semibold text-[#15231C] leading-none">
                          {dayBookings.length} {dayBookings.length === 1 ? 'Tour' : 'Tours'}
                        </div>
                        <div className="text-[10px] text-[#64756B] flex items-center gap-1 whitespace-nowrap">
                          <Icons.Users className="h-2.5 w-2.5 text-[#163326]" />
                          {totalPaxCount} Guests
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
