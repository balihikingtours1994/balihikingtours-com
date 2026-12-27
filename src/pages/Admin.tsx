import { useState, useEffect, FormEvent, ChangeEvent, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { motion, AnimatePresence } from 'motion/react';
import { db, auth, handleFirestoreError, OperationType } from '../lib/convexDb';
import { signOut } from '../lib/convexAuth';
import { 
  collection, addDoc, updateDoc, deleteDoc, 
  doc, onSnapshot, serverTimestamp, query, orderBy,
  getDoc, setDoc, getDocs, collectionGroup, where 
} from '../lib/convexDb';
import { Tour, TourPackage, PricingTier, AddOn, ExtendedItineraryStop, TransportOption, Coupon, PageContent, ImportantInfoSection, UrgencyPoint, Booking, Review, UserProfile, Guide, BlogPost, CommunicationSettings, SiteSettings, BookingLog, TourLabel, Category, TourType, LocationMeta, Inquiry } from '../types';
import RichTextEditor from '../components/RichTextEditor';
import { sendBookingEmail } from '../lib/emailService';
import { sendWhatsAppNotification, getWhatsAppLink, generateBookingMessage, sendCustomWhatsApp } from '../lib/whatsappService';
import * as LucideIcons from 'lucide-react';
const Icons = LucideIcons;
import { 
  Plus, Edit2, Trash2, Save, X, Check,
  Layout, Image as ImageIcon, DollarSign, Map as MapIcon, 
  Info, List, CheckCircle, ChevronRight, 
  PlusCircle, MinusCircle, MessageCircle, Database,
  Upload, Loader2, BarChart3, FileText, TrendingUp, 
  MessageSquare, Monitor, Users, CreditCard, Settings, Wallet,
  Calendar as CalendarIcon, LayoutGrid, Clock, Briefcase, Star,
  Layers, Users2, ChevronDown, PieChart, Tag, MapPin, Globe,
  ShieldAlert, BookOpen, ShieldCheck, Phone, CheckCheck, Copy,
  Sparkles, Wand2, Lightbulb, LogOut, LifeBuoy,
  Camera, Compass, Waves, Mountain, Sun, Tent,
  Bike, Bus, Car, Plane, Sailboat, Palmtree, Navigation, Activity,
  User, CheckCircle2, AlertCircle, FileCode, Terminal, ChevronLeft,
  Share2, Printer, XCircle, ExternalLink, UserCheck, ArrowRight,
  ArrowLeft, Clock4, Ban, Bot,
  Zap, Send, Mail, Search
} from 'lucide-react';

import { cn, formatPrice } from '../lib/utils';
import { escapeHtml, safeHexColor, safeImageUrl } from '../lib/htmlSanitizer';
import { useDashboardFont } from '../hooks/useDashboardFont';
import { uploadImage, offloadTourPayloadInlineMedia, getRecentUploadedMedia, ensureEmailSafeLogoPng, isEmailUnsafeLogoUrl } from '../lib/r2Media';
import { resolveTourFormat, resolveTourLocationZone } from '../lib/tourFilters';
import SimpleAnalyticsDashboard from '../components/Admin/SimpleAnalyticsDashboard';
import PackageBuilder from '../components/Admin/PackageBuilder';
import {
  normalizeSingleTandemPricing,
  isSingleTandemBooking,
  calculateSingleTandemBreakdown,
  formatBookingGuestsSummary,
  getCheapestPackagePricing,
  getTourStartingPriceInfo,
} from '../lib/pricingUtils';
import SmartImage from '../components/SmartImage';
import AiProvidersSettingsSection from '../components/Admin/AiProvidersSettingsSection';
import TourAddOnsManager from '../components/Admin/TourAddOnsManager';
import ExtendedItineraryManager from '../components/Admin/ExtendedItineraryManager';
import TourTransportUpgradesManager from '../components/Admin/TourTransportUpgradesManager';
import { R2ImageImporter } from '../components/Admin/R2ImageImporter';
import { EmailTemplateEditor } from '../components/Admin/EmailTemplateEditor';
import { getDefaultAiProviderSettings, normalizeAiProviderSettings } from '../lib/aiProviders';
import { useSettings } from '../lib/SettingsContext';
import {
  DEFAULT_BRAND_EMAIL,
  DEFAULT_BRAND_HOST,
  DEFAULT_BRAND_NAME,
  getBrandInitials,
  getBrandSlug,
} from '../lib/brandDefaults';
import { formatPageTitle } from '../lib/seoUtils';

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  boundingbox: string[];
}

const OSMLocationSelector = ({ onLocationSelect }: { onLocationSelect: (url: string) => void }) => {
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchLocation = async (text: string) => {
    if (text.length < 3) return;
    setLoading(true);
    setIsOpen(true);
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(text)}&limit=5`);
      const data = await response.json();
      setResults(data);
    } catch (error) {
      console.error('OSM Search error:', error);
    } finally {
      setLoading(false);
    }
  };

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (queryText) searchLocation(queryText);
    }, 500);
    return () => clearTimeout(timer);
  }, [queryText]);

  const selectPlace = (place: NominatimResult) => {
    const { lat, lon, boundingbox } = place;
    // OSM Embed URL format using bounding box
    const bbox = `${boundingbox[2]},${boundingbox[0]},${boundingbox[3]},${boundingbox[1]}`;
    const embedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`;
    onLocationSelect(embedUrl);
    setQueryText(place.display_name);
    setIsOpen(false);
  };

  return (
    <div className="relative group" ref={dropdownRef}>
      <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-primary transition-colors">
        <Search className="h-4 w-4" />
      </div>
      <input 
        value={queryText}
        onChange={(e) => setQueryText(e.target.value)}
        onFocus={() => queryText && setIsOpen(true)}
        className="w-full rounded-[10px] border-2 border-[#E6DDD0] bg-[#FAF7F2] pl-11 pr-10 py-4 font-bold text-sm focus:border-primary focus:bg-white focus:outline-none transition-all shadow-sm"
        placeholder="Find location on OpenStreetMap..."
      />
      {loading && (
        <div className="absolute right-4 top-1/2 -translate-y-1/2">
          <Loader2 className="h-4 w-4 text-orange-500 animate-spin" />
        </div>
      )}

      {isOpen && results.length > 0 && (
        <div className="absolute z-50 w-full mt-2 bg-white rounded-[10px] shadow-2xl border border-gray-100 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
          {results.map((result) => (
            <button
              key={result.place_id}
              type="button"
              onClick={() => selectPlace(result)}
              className="w-full text-left px-5 py-4 hover:bg-gray-50 flex items-start gap-3 transition-colors border-b border-gray-50 last:border-0"
            >
              <MapPin className="h-4 w-4 text-orange-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-gray-900 line-clamp-1">{result.display_name}</p>
                <p className="text-[10px] text-gray-400 font-medium uppercase tracking-widest">OpenStreetMap Result</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

import { generateTourData, GeneratedTour, generateBlogPostData, GeneratedBlogPost } from '../services/geminiService';
import { COUNTRIES, TIME_SLOTS } from '../constants';
import { 
  format, 
  startOfMonth, 
  endOfMonth, 
  startOfWeek, 
  endOfWeek, 
  eachDayOfInterval, 
  isSameMonth, 
  isSameDay, 
  addMonths, 
  addDays,
  isBefore,
  subMonths, 
  isToday,
  parseISO 
} from '../lib/dateUtils';

import GeneralSettings from '../components/Admin/GeneralSettings';
import PopupManager from '../components/Admin/PopupManager';
import TourListing from '../components/Admin/TourListing';
import BlogManager from '../components/Admin/BlogManager';
import BookingDetailModal from '../components/Admin/BookingDetailModal';
import BookingManagementPanel from '../components/Admin/BookingManager';
import StatsDashboard from '../components/Admin/StatsDashboard';
import BookingReports from '../components/Admin/BookingReports';
import PayoutManager from '../components/Admin/PayoutManager';
import BulkAvailabilityModal from '../components/Admin/BulkAvailabilityModal';
import ImportBooking from '../components/Admin/ImportBooking';
import TicketManager from '../components/Admin/TicketManager';
import GoogleAnalytics from './Dashboard/GoogleAnalytics';
import AIHubManager from '../components/Admin/AIHubManager';
import UserManager from '../components/Admin/UserManager';
import SyncDiagnosticPanel from '../components/Admin/SyncDiagnosticPanel';
import TourJsonGenerator from '../components/Admin/TourJsonGenerator';
import BulkReviewGenerator from '../components/Admin/BulkReviewGenerator';
import MenuBuilder from '../components/Admin/MenuBuilder';
import type { TourJsonOutput } from '../lib/tourJsonTemplate';
import { isAdminRole, isSuperAdminUser } from '../lib/utils';

type MenuId = 'dashboard' | 'tours' | 'all-tours' | 'categories' | 'tour-types' | 'locations' | 'addons' | 'transports' | 'coupons' | 'schedule' | 'blog' | 'ai-hub' | 'analytics' | 'google-analytics' | 'reviews' | 'communication' | 'payments' | 'settings' | 'users' | 'users-superadmins' | 'users-admins' | 'users-suppliers' | 'users-agents' | 'users-customers' | 'payment-settings' | 'pages' | 'urgency-points' | 'timeslots' | 'bookings' | 'import-bookings' | 'guides' | 'overview' | 'inventory' | 'operations' | 'content' | 'tools-group' | 'tour-json-generator' | 'bulk-review-generator' | 'r2-image-importer' | 'settings-group' | 'general-settings' | 'menu-builder' | 'popups-manager' | 'labels' | 'partners' | 'suppliers' | 'agents' | 'company-profile' | 'access-roles' | 'reports' | 'payouts' | 'live-inventory' | 'backup' | 'sync-diagnostics' | 'inquiries' | 'tickets';
type Tab = 'basic' | 'pricing' | 'content' | 'extras' | 'policies';

const FIELD_LABEL = 'block text-xs font-semibold text-[#3C4B43] mb-1.5';
const FIELD_INPUT =
  'w-full h-10 rounded-[8px] border border-[#DDD5C7] bg-white px-3 text-sm font-medium text-[#15231C] placeholder:text-[#98A39D] focus:border-[#163326] focus:ring-2 focus:ring-[#163326]/10 focus:outline-none transition-colors';
const FIELD_SELECT =
  'w-full h-10 rounded-[8px] border border-[#DDD5C7] bg-white px-3 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:ring-2 focus:ring-[#163326]/10 focus:outline-none transition-colors';
const FIELD_TEXTAREA =
  'w-full rounded-[8px] border border-[#DDD5C7] bg-white px-3.5 py-2.5 text-sm font-normal text-[#15231C] placeholder:text-[#98A39D] focus:border-[#163326] focus:ring-2 focus:ring-[#163326]/10 focus:outline-none transition-colors leading-relaxed';

const slugifyTourTitle = (value: string): string =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

const MetaManager = ({ type, items }: { type: 'categories' | 'tour-types' | 'locations' | 'labels', items: (Category | TourType | LocationMeta | TourLabel)[] }) => {
  const [newValue, setNewValue] = useState('');
  const [newIcon, setNewIcon] = useState('');
  const [newColor, setNewColor] = useState('#10b981');
  const [isAdding, setIsAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [uploading, setUploading] = useState(false);
  
  const collectionName = type === 'categories' ? 'categories' : type === 'tour-types' ? 'tourTypes' : type === 'labels' ? 'tourLabels' : 'locationMeta';
  const label = type === 'categories' ? 'Category' : type === 'tour-types' ? 'Tour Type' : type === 'labels' ? 'Label' : 'Location';

  const PRESET_ICONS = [
    'Tag', 'Globe', 'MapPin', 'Camera', 'Compass', 'Waves', 'Mountain', 'Sun', 'Tent', 
    'Bike', 'Bus', 'Car', 'Plane', 'Sailboat', 'Palmtree', 'Navigation', 'Activity'
  ];

  const PRESET_COLORS = [
    '#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#6b7280', '#06b6d4', '#f97316'
  ];

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!newValue.trim()) return;
    try {
      const data = { 
        name: newValue,
        ...(type === 'categories' && { icon: newIcon }),
        ...(type === 'labels' && { color: newColor })
      };

      if (editingItem) {
        await updateDoc(doc(db, collectionName, editingItem.id), data);
        alert(`Success: ${label} updated!`);
      } else {
        await addDoc(collection(db, collectionName), data);
        alert(`Success: ${label} created!`);
      }
      
      setNewValue('');
      setNewIcon('');
      setNewColor('#10b981');
      setIsAdding(false);
      setEditingItem(null);
    } catch (error) {
      console.error(`Error saving ${label}`, error);
      alert(`Error: Failed to save ${label}. Check permissions.`);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      setNewIcon(url);
    } catch (error) {
      console.error("Upload error", error);
      alert("Failed to upload icon");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm(`Delete this ${label}?`)) {
      await deleteDoc(doc(db, collectionName, id));
    }
  };

  const startEdit = (item: any) => {
    setEditingItem(item);
    setNewValue(item.name);
    setNewIcon(item.icon || '');
    setIsAdding(true);
  };

  const IconDisplay = ({ icon, className }: { icon?: string, className?: string }) => {
    if (!icon) {
       if (type === 'categories') return <Tag className={cn("h-5 w-5", className)} />;
       if (type === 'tour-types') return <Globe className={cn("h-5 w-5", className)} />;
       return <MapPin className={cn("h-5 w-5", className)} />;
    }
    
    if (icon.startsWith('http') || icon.startsWith('supabase://') || icon.startsWith('firestore://') || icon.startsWith('data:') || icon.startsWith('/')) {
      return <SmartImage src={icon} alt="" aspectRatio="auto" objectFit="contain" containerClassName={cn("h-5 w-5 bg-transparent", className)} className="h-full w-full object-contain" />;
    }
    
    const IconComponent = (LucideIcons as any)[icon] || (type === 'categories' ? LucideIcons.Tag : type === 'tour-types' ? LucideIcons.Globe : LucideIcons.MapPin);
    return <IconComponent className={cn("h-5 w-5", className)} />;
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">{label} Management</h2>
          <p className="text-gray-500 font-medium">Add and organize your {label.toLowerCase()} descriptors.</p>
        </div>
        <button 
          onClick={() => {
            setIsAdding(true);
            setEditingItem(null);
            setNewValue('');
            setNewIcon('');
          }}
          className="bg-primary text-white px-6 py-3 rounded-[10px] font-bold text-sm tracking-wide flex items-center gap-2 shadow-none"
        >
          <Plus className="h-4 w-4" /> Add New {label}
        </button>
      </div>

      {isAdding && (
        <form onSubmit={handleSave} className="bg-white p-6 rounded-[10px] border border-[#DDD5C7] flex flex-col gap-5 motion-safe:animate-in motion-safe:slide-in-from-top-2">
          <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3">
            <h3 className="text-sm font-bold text-[#15231C]">
              {editingItem ? `Edit ${label}: ${editingItem.name}` : `New ${label}`}
            </h3>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <input 
              autoFocus
              required
              placeholder={`Enter ${label.toLowerCase()} name...`}
              value={newValue}
              onChange={e => setNewValue(e.target.value)}
              className={cn(FIELD_INPUT, "flex-1")}
            />
            <div className="flex gap-2 shrink-0">
              <button type="submit" className="h-10 bg-[#163326] hover:bg-[#1E4433] text-white px-5 rounded-[8px] font-semibold text-xs transition-colors whitespace-nowrap">
                {editingItem ? 'Update' : 'Save'} {label}
              </button>
              <button type="button" onClick={() => {
                setIsAdding(false);
                setEditingItem(null);
              }} className="h-10 px-4 rounded-[8px] border border-[#DDD5C7] text-xs font-semibold text-[#5A6760] hover:bg-[#FAF7F2] transition-colors">Cancel</button>
            </div>
          </div>

          {type === 'categories' && (
            <div className="space-y-3 pt-4 border-t border-[#EFE8DC]">
              <p className="text-xs font-semibold text-[#3C4B43]">Category Icon</p>
              
              <div className="flex flex-wrap gap-2">
                {PRESET_ICONS.map(iconName => (
                  <button
                    key={iconName}
                    type="button"
                    onClick={() => setNewIcon(iconName)}
                    className={cn(
                      "p-3 rounded-[8px] border-2 transition-all",
                      newIcon === iconName ? "bg-primary border-primary text-white shadow-none" : "bg-gray-50 border-gray-50 text-gray-400 hover:border-[#E6DDD0]"
                    )}
                  >
                    <IconDisplay icon={iconName} />
                  </button>
                ))}
                
                <div className="relative">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                    id="icon-upload"
                  />
                  <label 
                    htmlFor="icon-upload"
                    className={cn(
                      "flex items-center justify-center p-3 rounded-[10px] border-2 border-dashed transition-all cursor-pointer h-[46px] w-[46px]",
                      (newIcon.startsWith('http') || newIcon.startsWith('supabase://') || newIcon.startsWith('firestore://') || newIcon.startsWith('data:')) ? "bg-primary border-primary text-white shadow-none" : "border-gray-200 text-gray-400 hover:border-primary hover:text-primary"
                    )}
                  >
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  </label>
                </div>
              </div>

              {(newIcon.startsWith('http') || newIcon.startsWith('supabase://') || newIcon.startsWith('firestore://') || newIcon.startsWith('data:')) && (
                <div className="flex items-center gap-3 p-4 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0]">
                  <SmartImage src={newIcon} alt="Custom icon" aspectRatio="auto" objectFit="contain" containerClassName="h-8 w-8 bg-transparent" className="h-full w-full object-contain" />
                  <p className="text-xs font-bold text-gray-600">Custom image uploaded</p>
                  <button type="button" onClick={() => setNewIcon('')} className="ml-auto text-red-500 font-bold text-xs">Remove</button>
                </div>
              )}
            </div>
          )}
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {items.map(item => (
          <div key={item.id} className="bg-white p-6 rounded-[10px] border border-gray-100 shadow-sm flex items-center justify-between group hover:border-primary transition-all">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 bg-[#FAF7F2] rounded-[10px] flex items-center justify-center text-primary transition-transform group-hover:scale-110">
                <IconDisplay icon={(item as any).icon} />
              </div>
              <span className="font-extrabold text-gray-900 tracking-tight">{item.name}</span>
            </div>
            <div className="flex items-center gap-1">
              <button 
                onClick={() => startEdit(item)}
                className="p-2 text-gray-400 hover:text-primary transition-colors bg-gray-50 rounded-lg"
                title="Edit"
              >
                <Edit2 className="h-4 w-4" />
              </button>
              <button 
                onClick={() => handleDelete(item.id)}
                className="p-2 text-gray-300 hover:text-red-600 transition-colors bg-gray-50 rounded-lg"
                title="Delete"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const CouponManager = ({ items }: { items: Coupon[] }) => {
  const [isAdding, setIsAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<Coupon | null>(null);
  const [formData, setFormData] = useState<Partial<Coupon>>({ 
    code: '', 
    discountType: 'percentage', 
    discountValue: 0, 
    minBookingValue: 0, 
    isActive: true 
  });

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!formData.code?.trim()) return;
    try {
      if (editingItem) {
        await updateDoc(doc(db, 'coupons', editingItem.id), {
          ...formData,
          updatedAt: serverTimestamp()
        });
        alert("Success: Coupon updated!");
      } else {
        await addDoc(collection(db, 'coupons'), { 
          ...formData,
          createdAt: serverTimestamp()
        });
        alert("Success: Coupon created!");
      }
      setFormData({ code: '', discountType: 'percentage', discountValue: 0, minBookingValue: 0, isActive: true });
      setIsAdding(false);
      setEditingItem(null);
    } catch (error) {
      console.error("Error saving Coupon", error);
      alert("Error: Failed to save Coupon.");
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm(`Delete this Coupon?`)) {
      await deleteDoc(doc(db, 'coupons', id));
    }
  };

  const startEdit = (coupon: Coupon) => {
    setEditingItem(coupon);
    setFormData(coupon);
    setIsAdding(true);
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">Coupons</h2>
          <p className="text-gray-500 font-medium">Create and manage discount codes for your tours.</p>
        </div>
        <button 
          onClick={() => {
            setIsAdding(true);
            setEditingItem(null);
            setFormData({ code: '', discountType: 'percentage', discountValue: 0, minBookingValue: 0, isActive: true });
          }}
          className="bg-primary text-white px-6 py-3 rounded-[10px] font-bold text-sm tracking-wide flex items-center gap-2 shadow-none"
        >
          <Plus className="h-4 w-4" /> Add New Coupon
        </button>
      </div>

      {isAdding && (
        <form onSubmit={handleSave} className="bg-white p-8 rounded-[10px] border border-gray-100 space-y-6 motion-safe:animate-in motion-safe:slide-in-from-top-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-black text-primary uppercase tracking-widest">
              {editingItem ? `Editing Coupon: ${editingItem.code}` : 'Create New Coupon'}
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-end">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-500">Coupon Code</label>
              <input 
                required
                placeholder="e.g. SUMMER25"
                value={formData.code}
                onChange={e => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none transition-all font-bold"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-500">Discount Type</label>
              <select 
                value={formData.discountType}
                onChange={e => setFormData({ ...formData, discountType: e.target.value as any })}
                className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none bg-white font-bold"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Amount ($)</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-500">Discount Value</label>
              <input 
                required
                type="number"
                value={formData.discountValue}
                onChange={e => setFormData({ ...formData, discountValue: Number(e.target.value) })}
                className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none transition-all font-bold"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-500">Min. Booking ($)</label>
              <input 
                required
                type="number"
                value={formData.minBookingValue}
                onChange={e => setFormData({ ...formData, minBookingValue: Number(e.target.value) })}
                className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none transition-all font-bold"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 mt-4 pt-6 border-t border-gray-50">
             <button type="button" onClick={() => setIsAdding(false)} className="text-gray-400 font-bold px-4">Cancel</button>
             <button type="submit" className="bg-primary text-white px-10 py-4 rounded-[10px] font-bold text-sm tracking-wide shadow-xl active:scale-95 transition-all">Create Coupon</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {items.map(item => (
          <div key={item.id} className="bg-white p-6 rounded-[10px] border border-gray-100 shadow-sm flex flex-col gap-4 group hover:border-primary transition-all">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="h-12 w-12 bg-[#FAF7F2] rounded-[8px] flex items-center justify-center text-primary">
                  <Tag className="h-6 w-6" />
                </div>
                <div>
                  <span className="font-bold text-gray-900 text-lg tracking-tight block">{item.code}</span>
                  <span className="text-sm font-semibold text-primary">
                    {item.discountType === 'percentage' ? `${item.discountValue}% Off` : `$${item.discountValue} Off`}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button 
                  onClick={() => startEdit(item)}
                  className="p-2 text-gray-400 hover:text-primary transition-colors bg-gray-50 rounded-lg"
                  title="Edit"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
                <button 
                  onClick={() => handleDelete(item.id)}
                  className="p-2 text-gray-300 hover:text-red-500 transition-colors bg-gray-50 rounded-lg"
                  title="Delete"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="pt-4 border-t border-gray-50">
                <p className="text-xs text-gray-400 font-semibold uppercase tracking-wider">Min. Spend: ${item.minBookingValue}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const PageManager = () => {
    const [pages, setPages] = useState<PageContent[]>([]);
    const [editingPage, setEditingPage] = useState<Partial<PageContent> | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const unsubscribe = onSnapshot(collection(db, 'pages'), (snapshot) => {
            setPages(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as PageContent)));
            setLoading(false);
        });
        return unsubscribe;
    }, []);

    const handleSave = async (e: FormEvent) => {
        e.preventDefault();
        if (!editingPage?.title || !editingPage?.slug) return;

        try {
            const pageData = {
                title: editingPage.title,
                slug: editingPage.slug.toLowerCase().replace(/ /g, '-'),
                content: editingPage.content || '',
                seo: editingPage.seo || { title: '', description: '' },
                updatedAt: serverTimestamp()
            };

            if (editingPage.id) {
                await updateDoc(doc(db, 'pages', editingPage.id), pageData);
            } else {
                await addDoc(collection(db, 'pages'), pageData);
            }
            setEditingPage(null);
            alert("Page saved successfully!");
        } catch (err) {
            console.error(err);
            alert("Failed to save page.");
        }
    };

    if (loading) return (
        <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary" /></div>
    );

    return (
        <div className="space-y-8">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-3xl font-black text-gray-900 tracking-tight">Static Pages</h2>
                    <p className="text-gray-500 font-medium">Manage your Terms and Conditions, Privacy Policy, and other content pages.</p>
                </div>
                <button 
                  onClick={() => setEditingPage({ title: '', slug: '', content: '' })}
                  className="bg-primary text-white px-6 py-3 rounded-[10px] font-bold text-sm tracking-wide flex items-center gap-2 shadow-none"
                >
                  <Plus className="h-4 w-4" /> Create New Page
                </button>
            </div>

            {editingPage && (
                <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95, y: 20 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      className="bg-white rounded-[10px] shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
                    >
                        <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                            <h3 className="text-xl font-black text-gray-900 tracking-tight">
                                {editingPage.id ? 'Edit Page' : 'New Page'}
                            </h3>
                            <button onClick={() => setEditingPage(null)} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                                <X className="h-6 w-6 text-gray-400" />
                            </button>
                        </div>
                        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-8 space-y-6">
                            <div className="grid md:grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-xs font-semibold text-gray-500">Page Title</label>
                                    <input 
                                      required
                                      value={editingPage.title}
                                      onChange={e => setEditingPage({ ...editingPage, title: e.target.value })}
                                      className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none font-bold"
                                      placeholder="e.g. Terms and Conditions"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-xs font-semibold text-gray-500">URL Slug</label>
                                    <input 
                                      required
                                      value={editingPage.slug}
                                      onChange={e => setEditingPage({ ...editingPage, slug: e.target.value.toLowerCase().replace(/ /g, '-') })}
                                      className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none font-bold text-gray-500"
                                      placeholder="e.g. terms-and-conditions"
                                      disabled={!!editingPage.id}
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-semibold text-gray-500">Page Content (HTML/Markdown supported)</label>
                                <textarea 
                                  required
                                  rows={10}
                                  value={editingPage.content}
                                  onChange={e => setEditingPage({ ...editingPage, content: e.target.value })}
                                  className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none font-medium min-h-[200px]"
                                  placeholder="Paste your page content here..."
                                />
                            </div>

                            <div className="pt-6 border-t border-gray-100 space-y-4">
                                <div className="flex items-center gap-2 mb-2">
                                    <Icons.Share2 className="h-4 w-4 text-primary" />
                                    <h4 className="text-sm font-black text-gray-900 uppercase tracking-tight">SEO Settings (Custom Meta)</h4>
                                </div>
                                <div className="grid md:grid-cols-2 gap-4">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-gray-400 uppercase">Meta Title</label>
                                        <input 
                                            value={editingPage.seo?.title || ''}
                                            onChange={e => setEditingPage({ ...editingPage, seo: { ...editingPage.seo, title: e.target.value } })}
                                            className="w-full rounded-[8px] border border-gray-100 p-3 text-sm focus:border-primary outline-none"
                                            placeholder="SEO Browser Title"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-gray-400 uppercase">Meta Description</label>
                                        <textarea 
                                            value={editingPage.seo?.description || ''}
                                            onChange={e => setEditingPage({ ...editingPage, seo: { ...editingPage.seo, description: e.target.value } })}
                                            className="w-full rounded-[8px] border border-gray-100 p-3 text-sm focus:border-primary outline-none"
                                            rows={2}
                                            placeholder="Short SEO description..."
                                        />
                                    </div>
                                </div>
                            </div>
                            <div className="flex justify-end gap-3 pt-6 border-t border-gray-100">
                                <button type="button" onClick={() => setEditingPage(null)} className="px-8 py-4 font-bold text-gray-400">Cancel</button>
                                <button type="submit" className="bg-primary text-white px-12 py-4 rounded-[10px] font-bold text-sm tracking-wide shadow-xl active:scale-95 transition-all">
                                    {editingPage.id ? 'Save Changes' : 'Create Page'}
                                </button>
                            </div>
                        </form>
                    </motion.div>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {pages.map(page => (
                    <div key={page.id} className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm transition-all hover:border-primary group hover:shadow-md">
                        <div className="flex items-center justify-between mb-6">
                            <div className="h-14 w-14 rounded-[10px] bg-[#FAF7F2] text-primary flex items-center justify-center transition-transform group-hover:scale-110">
                                <FileText className="h-7 w-7" />
                            </div>
                            <div className="flex gap-2">
                                <button onClick={() => setEditingPage(page)} className="p-2 text-gray-400 hover:text-primary transition-colors hover:bg-gray-50 rounded-lg"><Edit2 className="h-5 w-5" /></button>
                                <button 
                                  onClick={async () => {
                                    if (confirm("Delete this page?")) await deleteDoc(doc(db, 'pages', page.id));
                                  }}
                                  className="p-2 text-gray-400 hover:text-red-600 transition-colors hover:bg-red-50 rounded-lg"
                                >
                                    <Trash2 className="h-5 w-5" />
                                </button>
                            </div>
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 tracking-tight mb-2 group-hover:text-primary transition-colors">{page.title}</h3>
                        <p className="text-sm font-semibold text-primary tracking-tight mb-4">/{page.slug}</p>
                        <p className="text-xs text-gray-500 line-clamp-3 font-medium leading-relaxed">
                            {(page.content || '').replace(/<[^>]*>/g, '').substring(0, 150)}...
                        </p>
                    </div>
                ))}
            </div>
        </div>
    );
};

const BookingTimeManager = () => {
    const [slots, setSlots] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const unsub = onSnapshot(doc(db, 'settings', 'timeslots'), (snap) => {
            if (snap.exists()) {
                setSlots(snap.data().slots || []);
            }
            setLoading(false);
        });
        return unsub;
    }, []);

    const toggleSlot = async (time: string) => {
        const newSlots = slots.includes(time) 
            ? slots.filter(s => s !== time) 
            : [...slots, time].sort();
        
        try {
            await setDoc(doc(db, 'settings', 'timeslots'), { slots: newSlots });
        } catch (err) {
            console.error(err);
        }
    };

    if (loading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary" /></div>;

    return (
        <div className="space-y-8 max-w-4xl mx-auto">
            <div className="flex flex-col gap-1">
                <h2 className="text-3xl font-black text-gray-900 tracking-tight">Global Time Slots</h2>
                <p className="text-gray-500 font-medium">Configure the default available 30-minute intervals for your tours.</p>
            </div>

            <div className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm space-y-8">
                <div className="flex items-center gap-4 p-4 bg-primary/5 rounded-[10px] border border-primary/10">
                    <div className="h-10 w-10 bg-primary text-white rounded-lg flex items-center justify-center">
                        <Clock className="h-5 w-5" />
                    </div>
                    <div>
                        <p className="text-sm font-bold text-gray-900">Default Availability</p>
                        <p className="text-xs text-gray-500 font-medium">Selected slots will be available for customers at checkout by default.</p>
                    </div>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-3">
                    {TIME_SLOTS.map(time => {
                        const isSelected = slots.includes(time);
                        return (
                            <button
                                key={time}
                                onClick={() => toggleSlot(time)}
                                className={cn(
                                    "py-3 rounded-[8px] text-xs font-bold transition-all border-2",
                                    isSelected 
                                        ? "bg-primary text-white border-primary shadow-none" 
                                        : "bg-white text-gray-400 border-gray-50 hover:border-[#E6DDD0]"
                                )}
                            >
                                {time}
                            </button>
                        );
                    })}
                </div>

                <div className="pt-6 border-t border-gray-50 flex items-center justify-between">
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                        {slots.length} Active Slots Selected
                    </p>
                    <button 
                        onClick={async () => {
                            if(confirm("Clear all slots?")) await setDoc(doc(db, 'settings', 'timeslots'), { slots: [] });
                        }}
                        className="text-xs font-bold text-red-500 hover:underline"
                    >
                        Clear All
                    </button>
                </div>
            </div>
        </div>
    );
};

  const AnalyticsManager = ({ bookings, tours }: { bookings: Booking[], tours: Tour[] }) => {
    const [viewMode, setViewMode] = useState<'traffic' | 'sales'>('traffic');

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 pb-5">
          <div>
            <h2 className="text-3xl font-black text-gray-900 tracking-tight text-left">Performance Analytics</h2>
            <p className="text-gray-500 font-medium text-left">Deep dive into your guest interactions, conversions, and booking metrics.</p>
          </div>
          
          <div className="bg-gray-100/60 p-1 rounded-[8px] flex gap-1 self-start select-none">
            <button
              onClick={() => setViewMode('traffic')}
              className={`px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'traffic'
                  ? 'bg-white text-gray-950 shadow-sm'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <Icons.Globe className="w-3.5 h-3.5 text-primary" />
              Guest Traffic
            </button>
            <button
              onClick={() => setViewMode('sales')}
              className={`px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'sales'
                  ? 'bg-white text-gray-950 shadow-sm'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <Icons.DollarSign className="w-3.5 h-3.5 text-primary" />
              Sales & Bookings
            </button>
          </div>
        </div>

        {viewMode === 'traffic' ? (
          <SimpleAnalyticsDashboard />
        ) : (
          <div className="space-y-8 animate-fadeIn text-left">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
               <div className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm">
                  <p className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Total Revenue</p>
                  <h3 className="text-4xl font-black text-gray-900 tracking-tighter">
                    ${bookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0).toLocaleString()}
                  </h3>
                  <div className="mt-4 flex items-center gap-2 text-primary font-bold text-xs">
                     <Icons.TrendingUp className="h-4 w-4" /> Syncing with master systems
                  </div>
               </div>
               <div className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm">
                  <p className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Average Booking Value</p>
                  <h3 className="text-4xl font-black text-gray-900 tracking-tighter">
                    ${bookings.length > 0 ? Math.round(bookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0) / bookings.length) : 0}
                  </h3>
                  <div className="mt-4 flex items-center gap-2 text-blue-600 font-bold text-xs">
                     <Icons.Users className="h-4 w-4" /> Based on {bookings.length} bookings
                  </div>
               </div>
               <div className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm">
                  <p className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Conversion Rate</p>
                  <h3 className="text-4xl font-black text-gray-900 tracking-tighter">3.2%</h3>
                  <div className="mt-4 flex items-center gap-2 text-amber-600 font-bold text-xs">
                     <Icons.Monitor className="h-4 w-4" /> From organic traffic
                  </div>
               </div>
            </div>

            <div className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm">
               <h3 className="font-black text-gray-900 mb-8">Tour Popularity</h3>
               <div className="space-y-6">
                  {tours.slice(0, 5).map((tour, i) => {
                    const tourBookings = bookings.filter(b => b.tourId === tour.id).length;
                    const percentage = bookings.length > 0 ? (tourBookings / bookings.length) * 100 : 0;
                    return (
                      <div key={i} className="space-y-2">
                        <div className="flex justify-between items-end">
                          <span className="font-bold text-sm text-gray-900">{tour.title}</span>
                          <span className="text-xs font-black text-gray-500">{tourBookings} Bookings</span>
                        </div>
                        <div className="h-2 bg-gray-50 rounded-full overflow-hidden">
                          <div className="h-full bg-primary" style={{ width: `${Math.max(percentage * 5, 2)}%` }} />
                        </div>
                      </div>
                    );
                  })}
               </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const ReviewManager = ({ tours }: { tours: Tour[] }) => {
    const [reviews, setReviews] = useState<Review[]>([]);
    const [loading, setLoading] = useState(true);
    const [showAddForm, setShowAddForm] = useState(false);
    const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
    const [newReview, setNewReview] = useState<Partial<Review>>({
      rating: 5,
      userName: '',
      nationality: 'Australia',
      title: '',
      comment: '',
      userPhoto: '',
      images: [],
      tourDate: new Date().toISOString().split('T')[0],
      status: 'approved'
    });
    const [targetTourId, setTargetTourId] = useState('');
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [uploadingImages, setUploadingImages] = useState(false);

    useEffect(() => {
      const q = query(collection(db, 'reviews'), orderBy('createdAt', 'desc'));
      const unsubscribe = onSnapshot(q, 
        (snapshot) => {
          setReviews(snapshot.docs.map(doc => ({ 
            id: doc.id, 
            refPath: doc.ref.path, // Store the path for easier matching
            ...doc.data() 
          } as any)));
          setLoading(false);
        },
        (error) => {
          console.error("Reviews snapshot error:", error);
          setLoading(false);
        }
      );
      return unsubscribe;
    }, []);

    const syncTourReviewStats = async (tourId: string) => {
      if (!tourId) return;
      try {
        // Single-field query avoids requiring a composite index on (tourId, status)
        const reviewsSnap = await getDocs(
          query(collection(db, 'reviews'), where('tourId', '==', tourId))
        );
        const activeReviews = reviewsSnap.docs
          .map(d => d.data() as Review)
          .filter((r: any) => r.status !== 'rejected');

        const count = activeReviews.length;
        const avg = count > 0
          ? parseFloat(
              (
                activeReviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / count
              ).toFixed(1)
            )
          : 0;

        await updateDoc(doc(db, 'tours', tourId), {
          rating: avg,
          reviewsCount: count,
          updatedAt: serverTimestamp(),
        });
      } catch (syncErr) {
        console.warn('Could not sync tour rating summary:', syncErr);
      }
    };

    const handleCreateReview = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!targetTourId || !newReview.userName?.trim() || !newReview.comment?.trim()) {
        alert("Please fill in all required fields.");
        return;
      }

      try {
        const tour = tours.find(t => t.id === targetTourId);
        const safeRating = Math.min(5, Math.max(1, Number(newReview.rating) || 5));
        const reviewData = {
          rating: safeRating,
          userName: newReview.userName.trim(),
          nationality: newReview.nationality || 'Australia',
          title: (newReview.title || '').trim(),
          comment: newReview.comment.trim(),
          userPhoto: newReview.userPhoto || '',
          images: Array.isArray(newReview.images) ? newReview.images : [],
          image: Array.isArray(newReview.images) && newReview.images[0] ? newReview.images[0] : '',
          tourDate: newReview.tourDate || new Date().toISOString().split('T')[0],
          tourId: targetTourId,
          tourTitle: tour?.title || 'Tour',
          status: 'approved',
          isVerified: true,
          label: 'Verified Guest',
          createdAt: serverTimestamp(),
          userId: auth.currentUser?.uid || 'admin'
        };

        await addDoc(collection(db, 'reviews'), reviewData);
        await syncTourReviewStats(targetTourId);

        alert("Review created successfully!");
        setShowAddForm(false);
        setNewReview({
          rating: 5,
          userName: '',
          nationality: 'Australia',
          title: '',
          comment: '',
          userPhoto: '',
          images: [],
          tourDate: new Date().toISOString().split('T')[0],
          status: 'approved'
        });
        setTargetTourId('');
      } catch (err: any) {
        console.error("Error creating review:", err);
        alert(`Error creating review: ${err?.message || 'Please check your permissions and try again.'}`);
      }
    };

    const handleDelete = async (review: any) => {
      if (confirm(`Delete review from ${review.userName}?`)) {
        try {
          const docRef = doc(db, review.refPath);
          const tourId = review.tourId;
          
          await deleteDoc(docRef);
          await syncTourReviewStats(tourId);
          alert("Review deleted.");
        } catch (error) {
          console.error("Error deleting", error);
          alert("Error deleting review.");
        }
      }
    };

    const handleModerate = async (review: any, status: 'approved' | 'rejected') => {
      try {
        const docRef = doc(db, review.refPath);
        await updateDoc(docRef, { status });
        await syncTourReviewStats(review.tourId);
        alert(`Review ${status}!`);
      } catch (error) {
        console.error("Error moderating", error);
        alert("Error updating review status.");
      }
    };

    if (loading) return <div className="flex justify-center p-20"><Icons.Loader2 className="animate-spin text-primary" /></div>;

    return (
      <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">Guest Reviews</h2>
          <p className="text-gray-500 font-medium text-sm">Monitor and moderate all client feedback across all tours.</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
           {/* View Switcher */}
           <div className="flex items-center bg-gray-50 p-1 rounded-[8px] border border-gray-100">
             <button 
               onClick={() => setViewMode('list')}
               className={cn(
                 "p-2 rounded-lg transition-all",
                 viewMode === 'list' ? "bg-white text-primary shadow-sm" : "text-gray-400 hover:text-gray-600"
               )}
               title="List View"
             >
               <Icons.List className="h-4 w-4" />
             </button>
             <button 
               onClick={() => setViewMode('grid')}
               className={cn(
                 "p-2 rounded-lg transition-all",
                 viewMode === 'grid' ? "bg-white text-primary shadow-sm" : "text-gray-400 hover:text-gray-600"
               )}
               title="Grid View"
             >
               <Icons.LayoutGrid className="h-4 w-4" />
             </button>
           </div>

           <button 
             onClick={() => setShowAddForm(!showAddForm)}
             className="bg-primary text-white px-6 py-3 rounded-[10px] font-black text-xs uppercase tracking-widest flex items-center gap-2 shadow-none hover:bg-[#1E4433] transition-all"
           >
             {showAddForm ? <Icons.X className="h-4 w-4" /> : <Icons.Plus className="h-4 w-4" />}
             {showAddForm ? 'Cancel' : 'Write Review'}
           </button>
           <div className="flex items-center gap-4 bg-[#FAF7F2] px-6 py-3 rounded-[10px] border border-[#E6DDD0]">
              <div className="flex flex-col items-center">
                 <span className="text-xl font-black text-primary">{reviews.filter(r => (r as any).status === 'approved').length}</span>
                 <span className="text-[8px] font-black text-gray-400 uppercase tracking-widest leading-none">Approved</span>
              </div>
              <div className="w-px h-6 bg-orange-100" />
              <div className="flex flex-col items-center">
                 <span className="text-xl font-black text-amber-500">{reviews.filter(r => !(r as any).status || (r as any).status === 'pending').length}</span>
                 <span className="text-[8px] font-black text-gray-400 uppercase tracking-widest leading-none">Pending</span>
              </div>
           </div>
        </div>
      </div>

        {showAddForm && (
          <form onSubmit={handleCreateReview} className="bg-white p-8 rounded-[10px] border border-[#E6DDD0] shadow-sm space-y-6 motion-safe:animate-in motion-safe:fade-in">
             <h3 className="font-black text-gray-900 uppercase tracking-widest text-xs">Create Professional Admin Review</h3>
             <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Select Tour</label>
                   <select 
                     value={targetTourId}
                     onChange={e => setTargetTourId(e.target.value)}
                     className="w-full rounded-[8px] border-2 border-gray-50 bg-gray-50/50 p-4 font-bold focus:border-primary focus:bg-white focus:outline-none transition-all"
                   >
                     <option value="">Select Tour...</option>
                     {tours.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                   </select>
                </div>
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Guest Name</label>
                   <input 
                     type="text" 
                     value={newReview.userName}
                     onChange={e => setNewReview({...newReview, userName: e.target.value})}
                     className="w-full rounded-[8px] border-2 border-gray-50 bg-gray-50/50 p-4 font-bold focus:border-primary focus:bg-white focus:outline-none transition-all"
                     placeholder="John Doe"
                   />
                </div>
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Nationality</label>
                   <select 
                     value={newReview.nationality}
                     onChange={e => setNewReview({...newReview, nationality: e.target.value})}
                     className="w-full rounded-[8px] border-2 border-gray-50 bg-gray-50/50 p-4 font-bold focus:border-primary focus:bg-white focus:outline-none transition-all"
                   >
                     {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                   </select>
                </div>
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Guest Avatar</label>
                   <div className="flex items-center gap-4">
                     <div className="h-14 w-14 rounded-full bg-gray-50 border-2 border-dashed border-gray-200 flex items-center justify-center overflow-hidden">
                       {newReview.userPhoto ? (
                         <SmartImage src={newReview.userPhoto} alt="Reviewer avatar" aspectRatio="auto" className="h-full w-full object-cover" />
                       ) : (
                         <Icons.User className="h-6 w-6 text-gray-300" />
                       )}
                     </div>
                     <div className="flex-1">
                       <label className="relative cursor-pointer bg-white border-2 border-gray-100 px-4 py-2 rounded-lg text-[10px] font-bold text-gray-600 hover:border-primary transition-all inline-block">
                         {uploadingAvatar ? (
                           <div className="flex items-center gap-2">
                             <Icons.Loader2 className="h-3 w-3 animate-spin" />
                             Uploading...
                           </div>
                         ) : 'Choose Photo'}
                         <input 
                           type="file" 
                           className="hidden" 
                           accept="image/*"
                           onChange={async (e) => {
                             const file = e.target.files?.[0];
                             if (file) {
                               try {
                                 setUploadingAvatar(true);
                                 const url = await uploadImage(file);
                                 setNewReview({...newReview, userPhoto: url});
                               } catch (err) {
                                 alert("Upload failed");
                               } finally {
                                 setUploadingAvatar(false);
                               }
                             }
                           }}
                         />
                       </label>
                       {newReview.userPhoto && (
                         <button 
                           type="button" 
                           onClick={() => setNewReview({...newReview, userPhoto: ''})}
                           className="ml-2 text-[10px] font-bold text-red-500 underline"
                         >
                           Remove
                         </button>
                       )}
                     </div>
                   </div>
                </div>
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Rating</label>
                   <input 
                     type="number" 
                     min="1" max="5"
                     value={newReview.rating ?? 5}
                     onChange={e => {
                       const val = parseInt(e.target.value, 10);
                       setNewReview({...newReview, rating: Number.isNaN(val) ? 5 : Math.min(5, Math.max(1, val))});
                     }}
                     className="w-full rounded-[8px] border-2 border-gray-50 bg-gray-50/50 p-4 font-bold focus:border-primary focus:bg-white focus:outline-none transition-all"
                   />
                </div>
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Tour Date</label>
                   <input 
                     type="date" 
                     value={newReview.tourDate}
                     onChange={e => setNewReview({...newReview, tourDate: e.target.value})}
                     className="w-full rounded-[8px] border-2 border-gray-50 bg-gray-50/50 p-4 font-bold focus:border-primary focus:bg-white focus:outline-none transition-all"
                   />
                </div>
             </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Review Headline / Highlight</label>
              <input 
                type="text" 
                value={newReview.title || ''}
                onChange={e => setNewReview({...newReview, title: e.target.value})}
                className="w-full rounded-[8px] border-2 border-gray-50 bg-gray-50/50 p-4 font-bold focus:border-primary focus:bg-white focus:outline-none transition-all"
                placeholder="e.g. Unforgettable Sunrise Experience!"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Comment</label>
              <textarea 
                value={newReview.comment}
                onChange={e => setNewReview({...newReview, comment: e.target.value})}
                className="w-full rounded-[8px] border-2 border-gray-50 bg-gray-50/50 p-4 font-bold focus:border-primary focus:bg-white focus:outline-none transition-all h-32"
                placeholder="Write the review content here..."
              />
            </div>

             <div className="space-y-4 pt-4 border-t border-gray-50">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Experience Photos (Optional)</label>
                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
                  {(newReview.images || []).map((img, idx) => (
                    <div key={idx} className="relative aspect-square rounded-[8px] overflow-hidden border border-gray-100 group">
                      <SmartImage src={img} alt="Review photo" aspectRatio="auto" className="h-full w-full object-cover" />
                      <button 
                        type="button"
                        onClick={() => setNewReview({ ...newReview, images: newReview.images?.filter((_, i) => i !== idx) })}
                        className="absolute top-1 right-1 bg-white/90 p-1 rounded-full text-red-500 shadow-sm opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-all"
                      >
                        <Icons.X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <label className="aspect-square rounded-[8px] border-2 border-dashed border-gray-200 flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-primary hover:bg-[#FAF7F2] transition-all">
                    {uploadingImages ? (
                      <Icons.Loader2 className="h-6 w-6 animate-spin text-primary" />
                    ) : (
                      <>
                        <Icons.Camera className="h-6 w-6 text-gray-300" />
                        <span className="text-[8px] font-black text-gray-400 uppercase">Add Photo</span>
                      </>
                    )}
                    <input 
                      type="file" 
                      className="hidden" 
                      multiple 
                      accept="image/*"
                      onChange={async (e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length > 0) {
                          try {
                            setUploadingImages(true);
                            const urls = await Promise.all(files.map(f => uploadImage(f)));
                            setNewReview({ ...newReview, images: [...(newReview.images || []), ...urls] });
                          } catch (err) {
                            alert("Upload failed");
                          } finally {
                            setUploadingImages(false);
                          }
                        }
                      }}
                    />
                  </label>
                </div>
             </div>

             <button type="submit" className="bg-indigo-600 text-white px-8 py-3 rounded-[8px] font-black text-xs uppercase tracking-widest hover:bg-black transition-all">
                Publish Verified Review
             </button>
          </form>
        )}

        <div className={cn(
          "grid gap-6",
          viewMode === 'grid' ? "grid-cols-1 md:grid-cols-2 xl:grid-cols-3" : "grid-cols-1"
        )}>
          {reviews.map(review => {
            const status = (review as any).status || 'pending';
            return (
              <div key={review.id} className={cn(
                "bg-white p-8 rounded-[10px] border shadow-sm flex flex-col gap-6 group transition-all",
                viewMode === 'list' ? "md:flex-row md:items-start" : "flex-col",
                status === 'approved' ? "border-[#E6DDD0]" : status === 'rejected' ? "border-red-100 opacity-60" : "border-amber-200 bg-amber-50/10"
              )}>
                <div className={cn(
                  "h-16 w-16 bg-gray-50 rounded-full flex items-center justify-center shrink-0 border border-gray-100 overflow-hidden",
                  viewMode === 'grid' && "mx-auto"
                )}>
                  {review.userPhoto ? (
                    <SmartImage src={review.userPhoto} alt={review.userName} aspectRatio="auto" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-2xl font-black text-primary">{review.userName.charAt(0)}</span>
                  )}
                </div>
                <div className="flex-1 space-y-4">
                  <div className={cn(
                    "flex flex-col justify-between gap-4",
                    viewMode === 'list' ? "md:flex-row md:items-center" : "items-center text-center"
                  )}>
                    <div className="flex-1">
                      <div className={cn(
                        "flex items-center gap-3",
                        viewMode === 'grid' && "justify-center"
                      )}>
                        <h3 className="font-black text-gray-900 text-lg flex items-center gap-2">
                           {review.userName}
                           {review.nationality && (
                             <span className="text-[10px] font-bold bg-gray-100 text-gray-400 px-2 py-0.5 rounded-full flex items-center gap-1">
                               <Icons.Globe className="h-2.5 w-2.5" /> {review.nationality}
                             </span>
                           )}
                        </h3>
                        <span className={cn(
                          "px-2 py-0.5 rounded-full text-[11px] font-semibold",
                          status === 'approved' ? "bg-orange-100 text-orange-700" : 
                          status === 'rejected' ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                        )}>
                          {status}
                        </span>
                      </div>
                      <p className={cn(
                        "text-xs font-bold text-gray-400 flex flex-wrap items-center gap-2 mt-0.5",
                        viewMode === 'grid' && "justify-center"
                      )}>
                         <span className="flex items-center gap-2"><Icons.Calendar className="h-3 w-3" /> Traveled on {review.tourDate || 'Unknown Date'}</span>
                         {review.tourTitle && <span className="text-primary">• Experience: {review.tourTitle}</span>}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 text-amber-500">
                      {[1, 2, 3, 4, 5].map(s => (
                        <Icons.Star key={s} className={cn("h-4 w-4", review.rating >= s ? "fill-current" : "text-gray-200")} />
                      ))}
                    </div>
                  </div>
                  <div className={cn(
                    "space-y-2",
                    viewMode === 'grid' && "text-center"
                  )}>
                     {review.title && <h4 className={cn("font-black text-gray-900", viewMode === 'list' ? "border-l-2 border-primary pl-3" : "text-lg")}>{review.title}</h4>}
                     <p className="text-gray-600 text-sm leading-relaxed line-clamp-4">{review.comment}</p>
                  </div>
                  
                  {((review as any).images && (review as any).images.length > 0) ? (
                    <div className={cn(
                      "flex flex-wrap gap-2 mt-4",
                      viewMode === 'grid' && "justify-center"
                    )}>
                      {(review as any).images.map((img: string, idx: number) => (
                        <div key={idx} className="h-16 w-16 rounded-lg overflow-hidden border border-gray-100 shadow-sm">
                           <SmartImage src={img} alt="Review photo" aspectRatio="auto" className="h-full w-full object-cover" />
                        </div>
                      ))}
                    </div>
                  ) : review.image && (
                    <div className={cn(
                      "mt-4 rounded-[8px] overflow-hidden border border-gray-100 h-24 w-40 shadow-sm",
                      viewMode === 'grid' && "mx-auto"
                    )}>
                       <SmartImage src={review.image} alt="Review photo" aspectRatio="auto" className="h-full w-full object-cover" />
                    </div>
                  )}
                  
                  <div className="pt-6 border-t border-gray-50 flex items-center justify-end gap-3 flex-wrap">
                    {status !== 'approved' && (
                      <button 
                        onClick={() => handleModerate(review, 'approved')}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-[#1E4433] transition-all shadow-none"
                      >
                        <Check className="h-3 w-3" /> Approve
                      </button>
                    )}
                    {status !== 'rejected' && (
                      <button 
                        onClick={() => handleModerate(review, 'rejected')}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white border-2 border-red-50 text-red-600 text-xs font-semibold hover:bg-red-50 transition-all"
                      >
                        <X className="h-3 w-3" /> Reject
                      </button>
                    )}
                    <button 
                      onClick={() => handleDelete(review)}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white border-2 border-gray-50 text-gray-400 text-xs font-semibold hover:bg-gray-50 transition-all"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {reviews.length === 0 && (
            <div className="p-20 text-center text-gray-400 bg-white rounded-[10px] border border-gray-100 border-dashed">
               No reviews collected yet.
            </div>
          )}
        </div>
      </div>
    );
  };  const PaymentManager = () => {
  const [settings, setSettings] = useState({
    paypalClientId: '',
    paypalSandboxClientId: '',
    paypalMode: 'sandbox' as 'live' | 'sandbox',
    isPaypalEnabled: false,
    creditCardEnabled: false,
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    swiftCode: '',
    bankInstructions: '',
    isPayOnArrivalEnabled: true
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const docRef = doc(db, 'settings', 'payment');
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data() as Record<string, any>;
          const {
            paypalSecret: _ps,
            paypalSandboxSecret: _pss,
            stripeSecretKey: _ssk,
            webhookSecret: _ws,
            ...publicPaymentSettings
          } = data || {};
          setSettings((prev) => ({ ...prev, ...publicPaymentSettings }));
        }
      } catch (err) {
        console.error("Error fetching settings", err);
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const publicPayload = {
        paypalClientId: settings.paypalClientId,
        paypalSandboxClientId: settings.paypalSandboxClientId,
        paypalMode: settings.paypalMode,
        isPaypalEnabled: settings.isPaypalEnabled,
        creditCardEnabled: settings.creditCardEnabled,
        bankName: settings.bankName,
        accountNumber: settings.accountNumber,
        accountHolder: settings.accountHolder,
        swiftCode: settings.swiftCode,
        bankInstructions: settings.bankInstructions,
        isPayOnArrivalEnabled: settings.isPayOnArrivalEnabled,
      };
      await setDoc(doc(db, 'settings', 'payment'), publicPayload);
      alert("Success: Payment configuration saved!");
    } catch (err) {
      console.error(err);
      alert("Error: Failed to save configuration. Check permissions.");
    }
  };

  const [paypalTestResult, setPaypalTestResult] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
  }>({ loading: false });

  const handleTestPayPalConnection = async () => {
    setPaypalTestResult({ loading: true });
    try {
      const token = await auth.currentUser?.getIdToken?.();
      const res = await fetch('/api/admin/paypal/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      setPaypalTestResult({
        loading: false,
        ok: Boolean(data?.ok),
        message: data?.message || data?.error || (res.ok ? 'Connected to PayPal.' : 'PayPal test failed.'),
      });
    } catch (err: any) {
      setPaypalTestResult({
        loading: false,
        ok: false,
        message: err?.message || 'Unable to reach /api/admin/paypal/test.',
      });
    }
  };

  if (loading) return (
    <div className="flex flex-col items-center justify-center p-20 space-y-4">
      <Loader2 className="h-8 w-8 text-primary animate-spin" />
      <p className="text-gray-400 font-bold text-xs tracking-widest uppercase">Loading encrypted settings...</p>
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold text-[#15231C] tracking-tight">Payment Gateways</h2>
        <p className="text-sm text-[#5A6760]">Configure secure customer checkout and automated payouts.</p>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <form onSubmit={handleSave} className="bg-white p-6 md:p-8 rounded-[10px] border border-[#E6DDD0] shadow-sm space-y-8">
            <div className="space-y-7">
              {/* PayPal Header Toggle */}
              <div className="flex items-center justify-between p-5 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0]">
                <div className="flex items-center gap-4">
                  <div className="h-11 w-11 rounded-[8px] bg-[#163326] text-white flex items-center justify-center">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-base font-semibold text-[#15231C]">PayPal Express Checkout</h4>
                    <p className="text-xs text-[#5A6760] font-medium mt-0.5">Primary Gateway</p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="flex bg-white p-1 rounded-lg border border-[#E6DDD0]">
                    <button
                      type="button"
                      onClick={() => setSettings({...settings, paypalMode: 'sandbox'})}
                      className={cn(
                        "px-3 py-1.5 rounded-md text-xs font-semibold transition-all",
                        settings.paypalMode === 'sandbox' 
                          ? "bg-[#FAF7F2] text-[#B86B1E] border border-[#E6DDD0]" 
                          : "text-[#5A6760] hover:text-[#15231C]"
                      )}
                    >
                      Sandbox
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettings({...settings, paypalMode: 'live'})}
                      className={cn(
                        "px-3 py-1.5 rounded-md text-xs font-semibold transition-all",
                        settings.paypalMode === 'live' 
                          ? "bg-[#163326] text-white" 
                          : "text-[#5A6760] hover:text-[#15231C]"
                      )}
                    >
                      Live
                    </button>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer group">
                    <input 
                      type="checkbox" 
                      checked={settings.isPaypalEnabled}
                      onChange={e => setSettings({...settings, isPaypalEnabled: e.target.checked})}
                      className="sr-only" 
                    />
                    <div className={cn(
                      "w-12 h-6 rounded-full transition-colors relative",
                      settings.isPaypalEnabled ? "bg-[#163326]" : "bg-[#D8CFC2]"
                    )}>
                      <span className={cn(
                        "absolute top-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform",
                        settings.isPaypalEnabled ? "translate-x-6" : "translate-x-0"
                      )} />
                    </div>
                  </label>
                </div>
              </div>

              {/* Client ID Section */}
              <div className={cn("space-y-5 transition-all duration-300", !settings.isPaypalEnabled && "opacity-40 grayscale pointer-events-none")}>
                {settings.paypalMode === 'live' ? (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#5A6760] flex items-center gap-1.5">
                        Live PayPal Client ID (Public)
                      </label>
                      <div className="relative group">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                          <CreditCard className="h-4 w-4 text-[#85928B] group-focus-within:text-[#163326] transition-colors" />
                        </div>
                        <input 
                          type="text"
                          placeholder="Enter your Production REST API Client ID (starts with A...)"
                          value={settings.paypalClientId}
                          onChange={e => setSettings({...settings, paypalClientId: e.target.value})}
                          className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 pl-10 focus:border-[#163326] focus:bg-white focus:outline-none transition-all font-mono text-sm text-[#15231C]"
                        />
                      </div>
                      {/^BAA/i.test((settings.paypalClientId || '').trim()) && (
                        <div className="mt-2 rounded-[8px] border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                          <strong>Check your PayPal credential type:</strong> Make sure this is a <strong>REST API App Client ID</strong> from{' '}
                          <a href="https://developer.paypal.com/dashboard/applications/live" target="_blank" rel="noopener noreferrer" className="underline font-semibold">
                            developer.paypal.com → Apps &amp; Credentials → Live
                          </a>{' '}
                          paired with <code className="font-mono">PAYPAL_CLIENT_SECRET</code> in your server environment (not a no-code Hosted Button snippet ID). Save settings and click <strong>Test PayPal Connection</strong> below to verify.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#B86B1E] flex items-center gap-1.5">
                        Sandbox PayPal Client ID (Public)
                      </label>
                      <div className="relative group">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                          <Icons.Terminal className="h-4 w-4 text-[#85928B] group-focus-within:text-[#163326] transition-colors" />
                        </div>
                        <input 
                          type="text"
                          placeholder="Enter your Sandbox REST API Client ID (starts with A...)"
                          value={settings.paypalSandboxClientId || ''}
                          onChange={e => setSettings({...settings, paypalSandboxClientId: e.target.value})}
                          className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 pl-10 focus:border-[#163326] focus:bg-white focus:outline-none transition-all font-mono text-sm text-[#15231C]"
                        />
                      </div>
                      {/^BAA/i.test((settings.paypalSandboxClientId || '').trim()) && (
                        <div className="mt-2 rounded-[8px] border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                          <strong>Check your PayPal credential type:</strong> Ensure this is a Sandbox REST API App Client ID paired with <code className="font-mono">PAYPAL_SANDBOX_CLIENT_SECRET</code>.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleTestPayPalConnection}
                    disabled={paypalTestResult.loading}
                    className="inline-flex items-center gap-2 rounded-[8px] border border-[#163326] bg-white px-3.5 py-2 text-xs font-semibold text-[#163326] hover:bg-[#FAF7F2] transition-colors disabled:opacity-50"
                  >
                    {paypalTestResult.loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    Test PayPal Connection
                  </button>
                  {paypalTestResult.message && (
                    <span
                      className={cn(
                        "text-xs font-medium",
                        paypalTestResult.ok ? "text-emerald-700" : "text-rose-700"
                      )}
                    >
                      {paypalTestResult.message}
                    </span>
                  )}
                </div>
                
                <div className="bg-[#FAF7F2] border border-[#E6DDD0] p-4 rounded-[8px] flex gap-3 text-[#5A6760]">
                  <Info className="h-4 w-4 shrink-0 text-[#163326] mt-0.5" />
                  <p className="text-xs leading-relaxed">
                    {settings.paypalMode === 'live' ? (
                      <>Retrieve your public <span className="text-[#15231C] font-semibold">Live REST API Client ID</span> (starts with <code className="font-mono text-[#15231C]">A...</code>) from <a href="https://developer.paypal.com/dashboard/applications/live" target="_blank" rel="noopener noreferrer" className="text-[#163326] underline font-semibold">developer.paypal.com → Apps &amp; Credentials → Live</a>.</>
                    ) : (
                      <>
                        Test transactions using your public <span className="text-[#15231C] font-semibold">Sandbox REST API Client ID</span>.
                        <span className="text-[#B86B1E] font-medium mt-1 block">Important: Log in with a &ldquo;Personal&rdquo; buyer account from <a href="https://developer.paypal.com/dashboard/accounts" target="_blank" rel="noopener noreferrer" className="underline">PayPal Accounts</a>. You cannot pay using your Business/Merchant account.</span>
                      </>
                    )}
                    <span className="block mt-1.5 text-[#5A6760]">
                      For security, private PayPal Client Secrets are never stored in browser-readable settings. Configure <code className="font-mono text-[#15231C]">PAYPAL_CLIENT_SECRET</code> and <code className="font-mono text-[#15231C]">PAYPAL_SANDBOX_CLIENT_SECRET</code> in your server environment secrets instead.
                    </span>
                  </p>
                </div>
              </div>

              {/* Advanced CC Toggle */}
              <div className={cn("pt-6 border-t border-[#E6DDD0] transition-all duration-300", !settings.isPaypalEnabled && "opacity-0 invisible h-0 overflow-hidden")}>
                <label className="flex items-center gap-3.5 cursor-pointer group p-3.5 hover:bg-[#FAF7F2] rounded-[8px] transition-all">
                  <div className={cn(
                    "h-5 w-5 rounded border flex items-center justify-center transition-all",
                    settings.creditCardEnabled ? "bg-[#163326] border-[#163326] text-white" : "border-[#D6CCBE] bg-white"
                  )}>
                    {settings.creditCardEnabled && <Check className="h-3.5 w-3.5" />}
                  </div>
                  <input 
                    type="checkbox"
                    checked={settings.creditCardEnabled}
                    onChange={e => setSettings({...settings, creditCardEnabled: e.target.checked})}
                    className="hidden"
                  />
                  <div>
                    <span className="text-sm font-semibold text-[#15231C] group-hover:text-[#163326] transition-colors">Direct Card Entry</span>
                    <p className="text-xs text-[#5A6760]">Allow customers to pay via card without leaving checkout</p>
                  </div>
                </label>
              </div>

              {/* Bank Transfer Settings */}
              <div className="pt-6 border-t border-[#E6DDD0] space-y-5">
                <div>
                  <h4 className="text-base font-semibold text-[#15231C] flex items-center gap-2">
                    <Database className="h-4 w-4 text-[#163326]" /> Manual Bank Transfer Details
                  </h4>
                  <p className="text-xs text-[#5A6760] mt-0.5">These details will be shown to customers who choose manual bank transfer.</p>
                </div>

                <div className="grid md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760]">Bank Name</label>
                    <input 
                      type="text"
                      placeholder="e.g. Bank Central Asia (BCA)"
                      value={settings.bankName || ''}
                      onChange={e => setSettings({...settings, bankName: e.target.value})}
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 focus:border-[#163326] focus:bg-white focus:outline-none transition-all text-sm font-medium text-[#15231C]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760]">Account Number</label>
                    <input 
                      type="text"
                      placeholder="e.g. 1234567890"
                      value={settings.accountNumber || ''}
                      onChange={e => setSettings({...settings, accountNumber: e.target.value})}
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 focus:border-[#163326] focus:bg-white focus:outline-none transition-all text-sm font-medium text-[#15231C]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760]">SWIFT Code</label>
                    <input 
                      type="text"
                      placeholder="e.g. BCACIDJA"
                      value={settings.swiftCode || ''}
                      onChange={e => setSettings({...settings, swiftCode: e.target.value})}
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 focus:border-[#163326] focus:bg-white focus:outline-none transition-all text-sm font-medium text-[#15231C]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Account Holder Name</label>
                  <input 
                    type="text"
                    placeholder={`e.g. ${DEFAULT_BRAND_NAME} LLC`}
                    value={settings.accountHolder || ''}
                    onChange={e => setSettings({...settings, accountHolder: e.target.value})}
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 focus:border-[#163326] focus:bg-white focus:outline-none transition-all text-sm font-medium text-[#15231C]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Payment Instructions</label>
                  <textarea 
                    rows={3}
                    placeholder="e.g. Please include your Booking ID as the reference number."
                    value={settings.bankInstructions || ''}
                    onChange={e => setSettings({...settings, bankInstructions: e.target.value})}
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 focus:border-[#163326] focus:bg-white focus:outline-none transition-all text-sm font-medium text-[#15231C]"
                  />
                </div>
              </div>

              {/* Pay on Arrival Settings */}
              <div className="pt-6 border-t border-[#E6DDD0] space-y-4">
                <div className="flex items-center justify-between p-5 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0]">
                  <div className="flex items-center gap-4">
                    <div className="h-11 w-11 rounded-[8px] bg-[#163326] text-white flex items-center justify-center">
                      <DollarSign className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-base font-semibold text-[#15231C]">Pay on Arrival (Cash)</h4>
                      <p className="text-xs text-[#5A6760] mt-0.5">Toggle cash payment availability at checkout</p>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer group">
                    <input 
                      type="checkbox" 
                      checked={settings.isPayOnArrivalEnabled ?? true}
                      onChange={e => setSettings({...settings, isPayOnArrivalEnabled: e.target.checked})}
                      className="sr-only peer" 
                    />
                    <div className="w-12 h-6 bg-[#E6DDD0] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:border-[#E6DDD0] after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-[#163326]"></div>
                  </label>
                </div>
              </div>
            </div>

            <button 
              type="submit"
              className="w-full bg-[#163326] text-white py-3.5 rounded-[10px] font-semibold text-sm hover:bg-[#1E4433] transition-all flex items-center justify-center gap-2.5 active:scale-[0.99]"
            >
              <Save className="h-4 w-4" /> Save Global Configuration
            </button>
          </form>
        </div>

        <div className="space-y-6">
          <div className="bg-gray-900 rounded-[10px] p-8 text-white relative overflow-hidden">
            <div className="absolute -right-8 -bottom-8 h-40 w-40 bg-white/5 rounded-full blur-3xl" />
            <h4 className="text-xl font-bold mb-4 flex items-center gap-2 relative z-10">
              <Star className="h-5 w-5 text-amber-400 fill-current" /> Security Note
            </h4>
            <p className="text-sm text-gray-400 leading-relaxed font-medium relative z-10">
              Clients never store sensitive payment data. We strictly use modern redirect or component-based methods ensuring 
              <span className="text-white font-bold ml-1">PCI-DSS compliance</span> at all times.
            </p>
          </div>

          <div className="rounded-[10px] border border-gray-100 p-8 space-y-4">
            <h4 className="text-xs font-black text-gray-900 tracking-widest uppercase">Transaction Preview</h4>
            <div className="p-4 rounded-[8px] bg-gray-50 space-y-2">
              <div className="flex justify-between text-[10px] font-bold text-gray-400">
                <span>Fee (2.9% + $0.30)</span>
                <span>-$3.20</span>
              </div>
              <div className="flex justify-between text-xs font-black text-primary border-t border-gray-100 pt-2">
                <span>Next Payout Deposit</span>
                <span>$96.80</span>
              </div>
            </div>
            <p className="text-[9px] text-gray-400">Estimated for a $100.00 booking through PayPal Express.</p>
          </div>
        </div>
      </div>
    </div>
  );
};

const UrgencyPointManager = ({ items }: { items: UrgencyPoint[] }) => {
  const [isAdding, setIsAdding] = useState(false);
  const [formData, setFormData] = useState<Partial<UrgencyPoint>>({ 
    title: '', 
    description: '',
    icon: 'ShieldCheck'
  });

  const icons = [
    { name: 'ShieldCheck', icon: ShieldCheck },
    { name: 'Calendar', icon: CalendarIcon },
    { name: 'Info', icon: Info },
    { name: 'CreditCard', icon: CreditCard },
    { name: 'Clock', icon: Clock },
    { name: 'MapPin', icon: MapPin },
    { name: 'CheckCircle', icon: CheckCircle },
    { name: 'MessageSquare', icon: MessageSquare }
  ];

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!formData.title?.trim()) return;
    try {
      await addDoc(collection(db, 'urgencyPoints'), formData);
      setFormData({ title: '', description: '', icon: 'ShieldCheck' });
      setIsAdding(false);
      alert("Success: Urgency Point created!");
    } catch (error) {
      console.error("Error saving Urgency Point", error);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm(`Delete this Urgency Point?`)) {
      await deleteDoc(doc(db, 'urgencyPoints', id));
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">Urgency Points</h2>
          <p className="text-gray-500 font-medium text-sm">Key trust features and urgency highlights shown on tour pages.</p>
        </div>
        <button 
          onClick={() => setIsAdding(true)}
          className="bg-primary text-white px-6 py-3 rounded-[10px] font-bold text-sm flex items-center gap-2 shadow-none active:scale-95 transition-all"
        >
          <Plus className="h-4 w-4" /> Add New Point
        </button>
      </div>

      {isAdding && (
        <form onSubmit={handleCreate} className="bg-white p-8 rounded-[10px] border border-gray-100 space-y-6 motion-safe:animate-in motion-safe:slide-in-from-top-4 shadow-sm">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-500">Feature Title</label>
              <input 
                required 
                value={formData.title} 
                onChange={e => setFormData({ ...formData, title: e.target.value })} 
                className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none transition-all font-bold" 
                placeholder="e.g. Free Cancellation"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-500">Short Description</label>
              <input 
                value={formData.description} 
                onChange={e => setFormData({ ...formData, description: e.target.value })} 
                className="w-full rounded-[10px] border-2 border-gray-50 bg-gray-50/50 p-4 focus:border-primary focus:bg-white focus:outline-none transition-all font-bold" 
                placeholder="e.g. Up to 24 hours before"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-500">Visual Icon</label>
              <div className="flex flex-wrap gap-2">
                {icons.map(ic => (
                  <button 
                    key={ic.name}
                    type="button"
                    onClick={() => setFormData({ ...formData, icon: ic.name })}
                    className={cn(
                      "p-3 rounded-[8px] border-2 transition-all",
                      formData.icon === ic.name ? "bg-primary text-white border-primary shadow-none" : "bg-white text-gray-400 border-gray-50 hover:border-[#E6DDD0]"
                    )}
                  >
                    <ic.icon className="h-5 w-5" />
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-6 border-t border-gray-50">
            <button type="button" onClick={() => setIsAdding(false)} className="px-6 py-3 font-bold text-gray-400 text-sm">Cancel</button>
            <button type="submit" className="bg-primary text-white px-10 py-4 rounded-[8px] font-bold text-sm tracking-wide shadow-xl active:scale-95 transition-all">Save Urgency Point</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {items.map(item => {
          const IconComp = icons.find(ic => ic.name === item.icon)?.icon || ShieldCheck;
          return (
            <div key={item.id} className="bg-white p-6 rounded-[10px] border border-gray-100 shadow-sm flex items-start justify-between group hover:border-primary transition-all">
              <div className="flex gap-4">
                <div className="h-12 w-12 bg-[#FAF7F2] rounded-[8px] flex items-center justify-center text-primary shrink-0 transition-transform group-hover:scale-110">
                  <IconComp className="h-6 w-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-gray-900 tracking-tight text-lg mb-1 truncate">{item.title}</h3>
                  <p className="text-gray-500 text-xs font-medium leading-relaxed">{item.description}</p>
                </div>
              </div>
              <button 
                onClick={() => handleDelete(item.id)} 
                className="p-2 text-gray-300 hover:text-red-500 transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100 shrink-0"
              >
                <Trash2 className="h-5 w-5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const AddOnManager = ({ items }: { items: AddOn[] }) => {
  const [isAdding, setIsAdding] = useState(false);
  const [isUploadingImg, setIsUploadingImg] = useState(false);
  const [formData, setFormData] = useState<Partial<AddOn>>({ name: '', description: '', image: '', price: 0, unit: 'per person' });

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingImg(true);
    try {
      const url = await uploadImage(file, 'general');
      setFormData(prev => ({ ...prev, image: url }));
    } catch (err: any) {
      alert(`Image upload failed: ${err?.message || 'Please try again.'}`);
    } finally {
      setIsUploadingImg(false);
      e.target.value = '';
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!formData.name?.trim()) return;
    try {
      await addDoc(collection(db, 'globalAddOns'), {
        name: formData.name.trim(),
        description: (formData.description || '').trim(),
        image: (formData.image || '').trim(),
        price: Math.max(0, Number(formData.price) || 0),
        unit: formData.unit || 'per person',
        scope: 'global',
      });
      setFormData({ name: '', description: '', image: '', price: 0, unit: 'per person' });
      setIsAdding(false);
      alert("Success: Add-on created!");
    } catch (error) {
      console.error("Error saving Add-on", error);
      alert("Error: Failed to save Add-on. Check permissions.");
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm(`Delete this Add-on?`)) {
      await deleteDoc(doc(db, 'globalAddOns', id));
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">Add Ons</h2>
          <p className="text-gray-500 font-medium">Create reusable add-ons once and assign them across multiple tours.</p>
        </div>
        <button 
          onClick={() => setIsAdding(true)}
          className="bg-primary text-white px-6 py-3 rounded-[10px] font-bold text-sm tracking-wide flex items-center gap-2 shadow-none cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Add New Add-on
        </button>
      </div>

      {isAdding && (
        <form onSubmit={handleCreate} className="bg-white p-6 rounded-[10px] border border-[#DDD5C7] space-y-5 motion-safe:animate-in motion-safe:slide-in-from-top-2">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-2">
              <label className={FIELD_LABEL}>Add-on Name</label>
              <input 
                required
                placeholder="e.g. Airport Transfer"
                value={formData.name}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                className={FIELD_INPUT}
              />
            </div>
            <div>
              <label className={FIELD_LABEL}>Price ($)</label>
              <input 
                required
                type="number"
                min="0"
                step="0.01"
                value={formData.price}
                onChange={e => setFormData({ ...formData, price: Number(e.target.value) })}
                className={cn(FIELD_INPUT, "tabular-nums")}
              />
            </div>
            <div>
              <label className={FIELD_LABEL}>Unit</label>
              <select 
                value={formData.unit}
                onChange={e => setFormData({ ...formData, unit: e.target.value as any })}
                className={FIELD_SELECT}
              >
                <option value="per person">Per Person</option>
                <option value="per booking">Per Booking</option>
                <option value="per car">Per Car</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4 items-start">
            <div>
              <label className={FIELD_LABEL}>Add-on Image</label>
              <label className="relative aspect-[4/3] w-full rounded-[8px] border border-dashed border-[#CFC6B8] bg-[#FAF7F2] overflow-hidden flex flex-col items-center justify-center cursor-pointer hover:border-[#163326] transition-colors">
                {formData.image ? (
                  <SmartImage
                    src={formData.image}
                    alt={formData.name || 'Add-on'}
                    aspectRatio="auto"
                    objectFit="cover"
                    containerClassName="w-full h-full"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-[#64756B]">
                    {isUploadingImg ? <Loader2 className="h-5 w-5 animate-spin text-[#163326]" /> : <Upload className="h-5 w-5" />}
                    <span className="text-xs font-semibold">{isUploadingImg ? 'Uploading...' : 'Upload Image'}</span>
                  </div>
                )}
                <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
              </label>
            </div>
            <div>
              <label className={FIELD_LABEL}>Description</label>
              <textarea 
                placeholder="Short description of this add-on..."
                value={formData.description}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                className={FIELD_TEXTAREA}
                rows={4}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-[#EFE8DC]">
             <button type="button" onClick={() => setIsAdding(false)} className="h-10 px-4 rounded-[8px] border border-[#DDD5C7] text-xs font-semibold text-[#5A6760] hover:bg-[#FAF7F2] cursor-pointer">Cancel</button>
             <button type="submit" disabled={isUploadingImg} className="h-10 bg-[#163326] hover:bg-[#1E4433] text-white px-6 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-50 cursor-pointer">Create Add-on</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {items.map(item => (
          <div key={item.id} className="bg-white rounded-[10px] border border-gray-100 shadow-sm overflow-hidden flex flex-col justify-between group hover:border-primary transition-all">
            {item.image && (
              <div className="aspect-[16/9] w-full bg-[#FAF7F2] border-b border-gray-100 overflow-hidden">
                <SmartImage
                  src={item.image}
                  alt={item.name}
                  aspectRatio="auto"
                  objectFit="cover"
                  containerClassName="w-full h-full"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="p-6 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {!item.image && (
                    <div className="h-10 w-10 bg-[#FAF7F2] rounded-[10px] flex items-center justify-center text-primary shrink-0">
                      <PlusCircle className="h-5 w-5" />
                    </div>
                  )}
                  <div>
                    <span className="font-extrabold text-gray-900 tracking-tight block">{item.name}</span>
                    <span className="text-[10px] font-black text-primary">{formatPrice(item.price)} / {item.unit}</span>
                  </div>
                </div>
                <button 
                  onClick={() => handleDelete(item.id)}
                  className="p-2 text-gray-300 hover:text-red-600 transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="h-5 w-5" />
                </button>
              </div>
              {item.description && (
                <p className="text-xs text-gray-500 font-medium border-t border-gray-50 pt-3">{item.description}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const TransportOptionManager = ({ items }: { items: TransportOption[] }) => {
  const [isAdding, setIsAdding] = useState(false);
  const [formData, setFormData] = useState<Partial<TransportOption>>({
    name: '',
    type: 'private',
    carType: '',
    price: 0,
    priceType: 'per_car',
    description: '',
    maxCapacity: 5,
    upgradesToPrivate: true,
    isUpgrade: true,
  });

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!formData.name?.trim()) return;
    try {
      await addDoc(collection(db, 'globalTransports'), {
        name: formData.name.trim(),
        type: 'private',
        carType: (formData.carType || formData.name).trim(),
        price: Math.max(0, Number(formData.price) || 0),
        priceType: formData.priceType === 'per_person' ? 'per_person' : 'per_car',
        description: (formData.description || '').trim(),
        maxCapacity: formData.maxCapacity ? Math.max(1, Number(formData.maxCapacity)) : 4,
        upgradesToPrivate: formData.upgradesToPrivate !== false,
        isUpgrade: true,
      });
      setFormData({
        name: '',
        type: 'private',
        carType: '',
        price: 0,
        priceType: 'per_car',
        description: '',
        maxCapacity: 5,
        upgradesToPrivate: true,
        isUpgrade: true,
      });
      setIsAdding(false);
    } catch (error) {
      console.error("Error saving Vehicle Upgrade", error);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm(`Delete this Vehicle Upgrade?`)) {
      try {
        await deleteDoc(doc(db, 'globalTransports', id));
      } catch (error) {
        console.error("Error deleting Vehicle Upgrade", error);
      }
    }
  };

  const fleetItems = items.filter((item) => item.type !== 'meet');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#15231C] tracking-tight">Transport Fleet Upgrades</h2>
          <p className="text-sm text-[#5A6760] mt-0.5">
            Define reusable vehicle upgrade tiers (vehicle type, max capacity, and surcharge) to attach to any tour.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsAdding(true)}
          className="bg-[#163326] hover:bg-[#1E4433] text-white px-5 py-2.5 rounded-[8px] font-semibold text-sm flex items-center gap-2 transition-colors self-start sm:self-auto cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Add Vehicle Upgrade
        </button>
      </div>

      {isAdding && (
        <form onSubmit={handleCreate} className="bg-white p-6 rounded-[10px] border border-[#D8CEC0] space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760] block">Vehicle Type / Name *</label>
              <input
                required
                placeholder="e.g. Toyota Innova Reborn, Toyota HiAce, Alphard"
                value={formData.name || ''}
                onChange={(e) => setFormData({ ...formData, name: e.target.value, carType: e.target.value })}
                className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-2.5 text-sm font-semibold text-[#15231C] focus:border-[#163326] focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760] block">Max Capacity *</label>
              <input
                required
                type="number"
                min={1}
                max={60}
                placeholder="5"
                value={formData.maxCapacity || ''}
                onChange={(e) => setFormData({ ...formData, maxCapacity: e.target.value ? Number(e.target.value) : undefined })}
                className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-2.5 text-sm font-semibold text-[#15231C] tabular-nums focus:border-[#163326] focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760] block">Upgrade Price ($) *</label>
              <input
                required
                type="number"
                min={0}
                step="0.01"
                value={formData.price ?? 0}
                onChange={(e) => setFormData({ ...formData, price: Number(e.target.value) })}
                className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-2.5 text-sm font-semibold text-[#15231C] tabular-nums focus:border-[#163326] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3 space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760] block">Pricing Unit</label>
              <select
                value={formData.priceType || 'per_car'}
                onChange={(e) => setFormData({ ...formData, priceType: e.target.value as 'per_car' | 'per_person' })}
                className="w-full rounded-[8px] border border-[#D8CEC0] px-3 py-2.5 text-sm font-semibold text-[#15231C] bg-white focus:border-[#163326] focus:outline-none"
              >
                <option value="per_car">Per Vehicle</option>
                <option value="per_person">Per Person</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760] block">Short Comfort Note (optional)</label>
              <input
                placeholder="e.g. Spacious AC cabin, captain seats & bottled water"
                value={formData.description || ''}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:outline-none"
              />
            </div>

            <label className="flex items-start gap-2.5 pt-4 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.upgradesToPrivate !== false}
                onChange={(e) => setFormData({ ...formData, upgradesToPrivate: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-[#D8CFC0] text-[#163326] focus:ring-[#163326]"
              />
              <span className="text-xs text-[#5A6760]">
                <strong className="text-[#15231C]">Upgrades Shared Transfer to Private Pickup</strong> — collects guest hotel/villa address if selected on a shared package.
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EFE8DC]">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="px-4 py-2 rounded-[8px] border border-[#E6DDD0] bg-white text-xs font-semibold text-[#5A6760] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="bg-[#E85D1A] hover:bg-[#D14E10] text-white px-6 py-2 rounded-[8px] font-semibold text-xs transition-colors cursor-pointer"
            >
              Save Vehicle Upgrade
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {fleetItems.map((item) => (
          <div
            key={item.id}
            className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] flex flex-col justify-between gap-4 hover:border-[#C9BFA9] transition-colors"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center text-[#163326] shrink-0">
                    <Car className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-[#15231C] text-sm block truncate">
                      {item.name}
                    </span>
                    <span className="text-xs text-[#5A6760] block tabular-nums">
                      Up to {item.maxCapacity || 4} passengers
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(item.id)}
                  className="p-1.5 text-[#8E9B94] hover:text-red-600 transition-colors cursor-pointer"
                  aria-label="Delete vehicle upgrade"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              {item.description && (
                <p className="text-xs text-[#5A6760] leading-relaxed">{item.description}</p>
              )}
            </div>

            <div className="border-t border-[#EFE8DC] pt-3 flex items-center justify-between text-xs tabular-nums">
              <span className="font-medium text-[#6B7871]">Upgrade Surcharge</span>
              <span className="text-sm font-bold text-[#E85D1A]">
                +{formatPrice(item.price)} / {item.priceType === 'per_person' ? 'person' : 'vehicle'}
              </span>
            </div>
          </div>
        ))}
        {fleetItems.length === 0 && (
          <div className="col-span-full py-12 text-center rounded-[10px] border border-dashed border-[#D8CEC0] bg-white text-sm text-[#6B7871]">
            No vehicle upgrades in the fleet yet. Click <strong>Add Vehicle Upgrade</strong> to create Innova, HiAce, or Alphard options.
          </div>
        )}
      </div>
    </div>
  );
};

const COLLECTION_METADATA = [
  { id: 'tours', name: 'Tours', desc: 'Tour products, rates, and configurations', category: 'Pillars', icon: Compass },
  { id: 'bookings', name: 'Bookings', desc: 'Customer reservations, tickets, status', category: 'Pillars', icon: Briefcase },
  { id: 'users', name: 'Users & Roles', desc: 'Administrative and partner profiles', category: 'Pillars', icon: Users },
  { id: 'coupons', name: 'Coupons', desc: 'Discount vouchers and codes', category: 'Finance', icon: Tag },
  { id: 'inventory', name: 'Inventory Slots', desc: 'Schedules and pricing templates', category: 'Pillars', icon: CalendarIcon },
  { id: 'guides', name: 'Guides', desc: 'Tour guide logs and register', category: 'Pillars', icon: UserCheck },
  { id: 'reviews', name: 'Reviews', desc: 'Customer testimonials and feedback stars', category: 'Quality', icon: Star },
  { id: 'categories', name: 'Categories', desc: 'Tour categorization groups', category: 'Settings', icon: LayoutGrid },
  { id: 'locationMeta', name: 'Locations', desc: 'Tour regional descriptors', category: 'Settings', icon: MapPin },
  { id: 'tourTypes', name: 'Tour Types', desc: 'Activity tags and categories', category: 'Settings', icon: Layers },
  { id: 'tourLabels', name: 'Labels', desc: 'Badge highlights like "Best Seller"', category: 'Settings', icon: Tag },
  { id: 'urgencyPoints', name: 'Urgency Flashers', desc: 'Urgency counts and details', category: 'Settings', icon: Zap },
  { id: 'popups', name: 'Popups', desc: 'Notification modals and alerts', category: 'Quality', icon: Monitor },
  { id: 'pages', name: 'Pages', desc: 'Custom policy and info web pages', category: 'Content', icon: FileCode },
  { id: 'posts', name: 'Blog Posts', desc: 'Blog news and write-ups', category: 'Content', icon: BookOpen },
  { id: 'globalAddOns', name: 'Add-ons', desc: 'Optional booking supplements', category: 'Settings', icon: PlusCircle },
  { id: 'globalTransports', name: 'Transports', desc: 'Global transport options', category: 'Settings', icon: Car },
  { id: 'payouts', name: 'Payouts', desc: 'Finance splits and transaction receipts', category: 'Finance', icon: Wallet },
  { id: 'partnerSettings', name: 'Profiles & Partners', desc: 'Agent and supplier settings', category: 'Settings', icon: Users2 },
  { id: 'communicationSettings', name: 'Templates', desc: 'Automated email & WhatsApp script blocks', category: 'Settings', icon: MessageSquare },
  { id: 'generalSettings', name: 'Settings', desc: 'Currency configurations, headers, setups', category: 'Settings', icon: Settings }
];

const BackupManager = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Partial backup states
  const [backupMode, setBackupMode] = useState<'full' | 'selective'>('full');
  const [selectedCollections, setSelectedCollections] = useState<string[]>(
    COLLECTION_METADATA.map(c => c.id)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<string>('all');

  // Selective Restore states
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [parsedBackup, setParsedBackup] = useState<any | null>(null);
  const [restoreCollections, setRestoreCollections] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Toggle collection selection for backup
  const toggleCollection = (id: string) => {
    if (selectedCollections.includes(id)) {
      setSelectedCollections(selectedCollections.filter(c => c !== id));
    } else {
      setSelectedCollections([...selectedCollections, id]);
    }
  };

  const selectAllCollections = () => {
    setSelectedCollections(COLLECTION_METADATA.map(c => c.id));
  };

  const clearAllCollections = () => {
    setSelectedCollections([]);
  };

  // Filter collections for dynamic UI
  const filteredCollections = useMemo(() => {
    return COLLECTION_METADATA.filter(c => {
      const matchesSearch = c.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                            c.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            c.desc.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesTab = activeTab === 'all' || c.category.toLowerCase() === activeTab.toLowerCase();
      return matchesSearch && matchesTab;
    });
  }, [searchQuery, activeTab]);

  const handleBackup = async (format: 'json' | 'csv' = 'json') => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    const user = auth.currentUser;
    if (!user) {
      setError('No authenticated user found. Please log in again.');
      setIsLoading(false);
      return;
    }

    if (format === 'json' && backupMode === 'selective' && selectedCollections.length === 0) {
      setError('Please select at least one collection to back up.');
      setIsLoading(false);
      return;
    }
    
    try {
      const token = await user.getIdToken();
      
      // Determine what to backup. CSV specializes in bookings. Partial backup requests specified collections.
      const colParam = format === 'csv' 
        ? 'bookings' 
        : (backupMode === 'full' ? '' : selectedCollections.join(','));

      const response = await fetch(`/api/admin/backup${colParam ? `?collections=${colParam}` : ''}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || errorData.details || 'Backup failed');
      }
      const fullData = await response.json();
      
      let finalBlob: Blob;
      let filename: string;

      if (format === 'csv') {
        // For CSV, we'll specialize in Bookings as it's the most requested
        const bookings = fullData.data.bookings || [];
        if (bookings.length === 0) {
          setSuccess(null);
          setError('No bookings found in the database to export to CSV.');
          setIsLoading(false);
          return;
        }

        const headers = [
          'ID', 'Reference', 'Date', 'Tour', 'Customer Name', 'Customer Email', 'Phone', 
          'Status', 'Total Amount', 'Supplier Name', 'Payment Method'
        ];
        
        const rows = bookings.map((b: any) => [
          b.id,
          b.reference || b.id?.substring(0, 8).toUpperCase(),
          b.date,
          `"${(b.tourTitle || 'N/A').replace(/"/g, '""')}"`,
          `"${(b.customerData?.fullName || 'N/A').replace(/"/g, '""')}"`,
          b.customerData?.email || 'N/A',
          `'${b.customerData?.phone || ''}`, // Force string in Excel
          b.status,
          b.totalAmount,
          `"${(b.supplierName || 'System').replace(/"/g, '""')}"`,
          b.paymentMethod || 'manual'
        ]);

        const csvContent = [
          headers.join(','),
          ...rows.map((r: any) => r.join(','))
        ].join('\n');

        finalBlob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        filename = `bookings-export-${new Date().toISOString().split('T')[0]}.csv`;
      } else {
        finalBlob = new Blob([JSON.stringify(fullData, null, 2)], { type: 'application/json' });
        const prefix = backupMode === 'selective' ? 'partial' : 'full';
        filename = `${prefix}-backup-${new Date().toISOString().split('T')[0]}.json`;
      }

      const url = window.URL.createObjectURL(finalBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      setSuccess(`${format.toUpperCase()} Backup downloaded successfully!`);
    } catch (err: any) {
      setError(err.message || 'Backup failed');
    } finally {
      setIsLoading(false);
    }
  };

  const processSelectedFile = async (file: File) => {
    if (!file.name.endsWith('.json')) {
      setError('Please upload a valid JSON backup file.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed.data) {
        throw new Error('Invalid backup file format. Missing "data" layer.');
      }

      setRestoreFile(file);
      setParsedBackup(parsed);

      const cols = Object.keys(parsed.data).filter(col => {
        return Array.isArray(parsed.data[col]) && parsed.data[col].length > 0;
      });

      setRestoreCollections(cols); // Select all found collections by default
      setSuccess(`Backup file "${file.name}" parsed successfully! Select collections below to restore.`);
      setError(null);
    } catch (err: any) {
      setError(`Failed to read the backup: ${err.message}`);
      setSuccess(null);
      setRestoreFile(null);
      setParsedBackup(null);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processSelectedFile(file);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await processSelectedFile(file);
    }
    e.target.value = '';
  };

  const executeRestore = async () => {
    if (!parsedBackup || !restoreFile) return;

    if (restoreCollections.length === 0) {
      setError('Please select at least one collection to restore.');
      return;
    }

    if (!window.confirm(`WARNING: This will overwrite or merge data in the selected collections (${restoreCollections.join(', ')}). Are you absolutely sure you want to proceed?`)) {
      return;
    }

    setRestoreLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const user = auth.currentUser;
      if (!user) throw new Error('No authenticated user found. Please login again.');
      
      const filteredData: Record<string, any[]> = {};
      for (const col of restoreCollections) {
        if (parsedBackup.data[col]) {
          filteredData[col] = parsedBackup.data[col];
        }
      }

      const token = await user.getIdToken();
      const response = await fetch('/api/admin/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ data: filteredData })
      });

      const result = await response.json();
      
      if (!response.ok) {
        throw new Error(result.error || 'Restore failed');
      }

      const statsMsg = Object.entries(result.stats || {})
        .map(([col, cnt]) => `${COLLECTION_METADATA.find(c => c.id === col)?.name || col}: ${cnt} items`)
        .join(', ');
      
      setSuccess(`Restore completed successfully! Restored details: ${statsMsg}`);
      setRestoreFile(null);
      setParsedBackup(null);
    } catch (err: any) {
      setError(err.message || 'Restore failed');
    } finally {
      setRestoreLoading(false);
    }
  };

  const toggleRestoreCollection = (id: string) => {
    if (restoreCollections.includes(id)) {
      setRestoreCollections(restoreCollections.filter(c => c !== id));
    } else {
      setRestoreCollections([...restoreCollections, id]);
    }
  };

  const categories = ['all', 'Pillars', 'Settings', 'Finance', 'Content', 'Quality'];

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-3xl font-black text-gray-900 tracking-tight">System Backup & Restore</h2>
        <p className="text-gray-500 font-medium">Backup your site data or restore specific sections with complete precision.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Backup Selection & Operations */}
        <div className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm space-y-6 xl:col-span-8">
          <div className="flex items-center gap-4 p-6 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] text-orange-800">
            <div className="h-12 w-12 bg-orange-100 rounded-full flex items-center justify-center shrink-0">
              <Compass className="h-6 w-6" />
            </div>
            <div className="flex-grow">
              <h4 className="font-black text-lg">System Export Options</h4>
              <p className="text-sm font-medium opacity-80">Export all site variables, tours, metadata or configure partial downloads.</p>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-100 pb-6">
            <div className="flex items-center gap-2 bg-gray-50 p-1.5 rounded-[8px] border border-gray-100">
              <button
                onClick={() => setBackupMode('full')}
                className={cn(
                  "px-4 py-2.5 rounded-lg font-black text-xs uppercase tracking-wider transition-all",
                  backupMode === 'full' 
                    ? "bg-white text-gray-900 shadow-sm border border-gray-100" 
                    : "text-gray-500 hover:text-gray-900"
                )}
              >
                Full Backup
              </button>
              <button
                onClick={() => setBackupMode('selective')}
                className={cn(
                  "px-4 py-2.5 rounded-lg font-black text-xs uppercase tracking-wider transition-all",
                  backupMode === 'selective' 
                    ? "bg-white text-primary shadow-sm border border-gray-100" 
                    : "text-gray-500 hover:text-primary"
                )}
              >
                Partial Backup
              </button>
            </div>

            {backupMode === 'selective' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={selectAllCollections}
                  className="text-[10px] font-black uppercase text-gray-500 hover:text-gray-900 tracking-widest bg-gray-50 px-3 py-2 rounded-lg border border-gray-100"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={clearAllCollections}
                  className="text-[10px] font-black uppercase text-gray-400 hover:text-red-500 tracking-widest bg-gray-50 px-3 py-2 rounded-lg border border-gray-100"
                >
                  Clear Selection
                </button>
              </div>
            )}
          </div>

          {backupMode === 'selective' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-grow">
                  <Search className="absolute left-4 top-3.5 h-4 w-4 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search database collections..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-11 pr-4 py-3 placeholder-gray-400 font-medium text-sm rounded-[8px] border-2 border-gray-100 focus:border-primary focus:outline-none transition-all"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
                  {categories.map(cat => (
                    <button
                      key={cat}
                      onClick={() => setActiveTab(cat)}
                      className={cn(
                        "whitespace-nowrap px-3.5 py-2 rounded-[8px] text-xs font-bold transition-all capitalize border",
                        activeTab === cat 
                          ? "bg-primary/5 text-primary border-primary/20" 
                          : "bg-white text-gray-500 border-gray-100 hover:bg-gray-50"
                      )}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {filteredCollections.length === 0 ? (
                <div className="p-8 text-center bg-gray-50 rounded-[8px] border border-dashed border-gray-100 text-gray-400 font-bold text-sm">
                  No collections match your criteria.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[400px] overflow-y-auto pr-1">
                  {filteredCollections.map(col => {
                    const IconComp = col.icon;
                    const isSelected = selectedCollections.includes(col.id);
                    return (
                      <div
                        key={col.id}
                        onClick={() => toggleCollection(col.id)}
                        className={cn(
                          "p-4 rounded-[8px] border-2 transition-all cursor-pointer flex gap-3.5 items-start group relative",
                          isSelected 
                            ? "bg-[#FAF7F2]/40 border-primary shadow-sm" 
                            : "bg-white border-gray-100 hover:border-gray-200"
                        )}
                      >
                        <div className={cn(
                          "h-10 w-10 rounded-lg flex items-center justify-center shrink-0 border",
                          isSelected 
                            ? "bg-primary text-white border-primary" 
                            : "bg-gray-50 text-gray-400 border-gray-100 group-hover:bg-gray-100 group-hover:text-gray-600"
                        )}>
                          <IconComp className="h-5 w-5" />
                        </div>
                        <div className="flex-grow min-w-0 pr-6">
                          <span className="font-extrabold text-gray-900 tracking-tight text-sm block">{col.name}</span>
                          <span className="text-[10px] font-mono text-gray-400 tracking-tight block mt-0.5">{col.id}</span>
                          <p className="text-xs text-gray-400 font-medium leading-relaxed mt-1.5 line-clamp-2">{col.desc}</p>
                        </div>
                        <div className="absolute top-4 right-4 h-5 w-5 rounded-full border-2 flex items-center justify-center transition-all shrink-0">
                          {isSelected && <Check className="h-3 w-3 text-primary stroke-[3]" />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="p-3.5 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] flex items-center gap-3">
                <ShieldCheck className="h-4.5 w-4.5 text-primary stroke-[2.5] shrink-0" />
                <span className="text-xs text-gray-600 font-bold">
                  {selectedCollections.length} of {COLLECTION_METADATA.length} collections selected for backup. ({COLLECTION_METADATA.length - selectedCollections.length} will be omitted).
                </span>
              </div>
            </div>
          )}

            <div className="border-t border-gray-50 pt-6 flex flex-col sm:flex-row gap-4 items-center justify-between">
              <p className="text-xs text-gray-500 font-bold max-w-md">
                {backupMode === 'full' 
                  ? "A Full Backup is highly recommended before performing system imports, running major schema adjustments, or changing system pricing guides." 
                  : `Exporting a partial backup with ${selectedCollections.length} target collections.`}
              </p>
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  onClick={() => handleBackup('json')}
                  disabled={isLoading || restoreLoading}
                  className="bg-primary text-white px-6 py-4 rounded-[8px] font-black text-[11px] uppercase tracking-widest hover:bg-[#1E4433] transition-all shadow-none disabled:opacity-50 flex items-center justify-center gap-3 flex-grow sm:flex-grow-0"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Working...
                    </>
                  ) : (
                    <>
                      <Database className="h-4 w-4" /> Export JSON
                    </>
                  )}
                </button>
                <button
                  onClick={() => handleBackup('csv')}
                  disabled={isLoading || restoreLoading}
                  className="bg-blue-600 text-white px-6 py-4 rounded-[8px] font-black text-[11px] uppercase tracking-widest hover:bg-blue-700 transition-all shadow-xl shadow-blue-50 disabled:opacity-50 flex items-center justify-center gap-3 flex-grow sm:flex-grow-0"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Working...
                    </>
                  ) : (
                    <>
                      <FileText className="h-4 w-4" /> Export Bookings CSV
                    </>
                  )}
                </button>
              </div>
            </div>
        </div>

        {/* Restore Column */}
        <div className="space-y-8 xl:col-span-4">
          {/* Main Restore Upload View */}
          <div className="bg-white p-8 rounded-[10px] border border-gray-100 shadow-sm space-y-6 flex flex-col">
            <div className="flex items-center gap-4 p-6 bg-amber-50 rounded-[10px] border border-amber-100 text-amber-800">
              <div className="h-12 w-12 bg-amber-100 rounded-full flex items-center justify-center shrink-0">
                <Upload className="h-6 w-6" />
              </div>
              <div>
                <h4 className="font-black text-lg">Selective Restore</h4>
                <p className="text-sm font-medium opacity-80">Upload a JSON backup file to browse and import select data blocks.</p>
              </div>
            </div>

            <p className="text-sm text-gray-500 font-medium">
              Upload a previously exported JSON backup file. You can preview the records inside the file and selectively choose which collections to restore into the database.
            </p>

            {/* Draggable upload box */}
            {!parsedBackup ? (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={cn(
                  "p-8 rounded-[10px] border-2 border-dashed flex flex-col items-center justify-center gap-4.5 text-center transition-all bg-gray-50/50 cursor-pointer hover:bg-gray-50 hover:border-amber-400 group relative min-h-[220px]",
                  isDragging ? "border-amber-500 bg-amber-50/30 ring-4 ring-amber-500/10" : "border-gray-200"
                )}
              >
                <input 
                  type="file" 
                  accept=".json" 
                  className="absolute inset-0 opacity-0 cursor-pointer" 
                  onChange={handleFileChange}
                  disabled={isLoading || restoreLoading}
                />
                <div className="h-14 w-14 bg-amber-100/50 text-amber-600 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Upload className="h-6 w-6" />
                </div>
                <div>
                  <span className="font-extrabold text-gray-800 text-sm block">Drag & Drop backup file</span>
                  <span className="text-xs text-gray-400 font-bold mt-1 block">or <span className="text-amber-500 font-extrabold group-hover:underline">browse files</span> on your computer</span>
                </div>
                <span className="text-[10px] font-mono text-gray-300">Supported formats: .json</span>
              </div>
            ) : (
              <div className="border border-gray-100 rounded-[8px] overflow-hidden shadow-sm">
                <div className="p-4.5 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
                  <div className="min-w-0 pr-3">
                    <span className="font-extrabold text-gray-800 text-sm block truncate">{restoreFile?.name}</span>
                    <span className="text-[10px] font-mono text-gray-400 block mt-0.5">Size: {(restoreFile?.size || 0) > 1024 * 1024 ? `${((restoreFile?.size || 0) / (1024 * 1024)).toFixed(2)} MB` : `${((restoreFile?.size || 0) / 1024).toFixed(1)} KB`}</span>
                  </div>
                  <button
                    onClick={() => {
                      setRestoreFile(null);
                      setParsedBackup(null);
                      setError(null);
                    }}
                    className="p-1.5 hover:bg-gray-200 text-gray-400 hover:text-gray-800 transition-all rounded-lg shrink-0"
                  >
                    <X className="h-4.5 w-4.5" />
                  </button>
                </div>

                <div className="p-4 space-y-4">
                  <div>
                    <span className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Preview Backup Contents</span>
                    <p className="text-xs text-gray-400 font-medium mt-1">Select the collections you wish to restore into the database.</p>
                  </div>

                  <div className="space-y-2.5 max-h-[250px] overflow-y-auto pr-1">
                    {Object.keys(parsedBackup.data || {}).map(colId => {
                      const colItems = parsedBackup.data[colId];
                      if (!Array.isArray(colItems) || colItems.length === 0) return null;
                      
                      const colMeta = COLLECTION_METADATA.find(c => c.id === colId);
                      const isSelected = restoreCollections.includes(colId);
                      
                      return (
                        <div
                          key={colId}
                          onClick={() => toggleRestoreCollection(colId)}
                          className={cn(
                            "p-3 rounded-lg border-2 transition-all cursor-pointer flex items-center justify-between",
                            isSelected 
                              ? "bg-amber-50/30 border-amber-500/80" 
                              : "bg-white border-gray-100 hover:border-gray-200"
                          )}
                        >
                          <div className="flex items-center gap-3">
                            <div className={cn(
                              "h-8 w-8 rounded-md flex items-center justify-center shrink-0 border",
                              isSelected ? "bg-amber-500 text-white border-amber-500" : "bg-gray-50 text-gray-400 border-gray-100"
                            )}>
                              {colMeta ? <colMeta.icon className="h-4.5 w-4.5" /> : <Database className="h-4.5 w-4.5" />}
                            </div>
                            <div>
                              <span className="font-extrabold text-sm text-gray-800">{colMeta?.name || colId}</span>
                              <span className="text-[10px] text-gray-400 font-mono block mt-0.5">{colItems.length} records detected</span>
                            </div>
                          </div>
                          
                          <div className={cn(
                            "h-5 w-5 rounded-full border-2 flex items-center justify-center transition-all",
                            isSelected ? "border-amber-500/80 bg-amber-500" : "border-gray-200"
                          )}>
                            {isSelected && <Check className="h-3 w-3 text-white stroke-[3.5]" />}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-3 border-t border-gray-100 flex items-center justify-between">
                    <span className="text-[10px] font-mono text-gray-400">
                      {restoreCollections.length} collections selected
                    </span>
                    <button
                      type="button"
                      onClick={executeRestore}
                      disabled={restoreLoading || restoreCollections.length === 0}
                      className="bg-amber-500 text-white px-5 py-3 rounded-lg text-xs font-semibold hover:bg-amber-600 transition-all disabled:opacity-50 flex items-center gap-2"
                    >
                      {restoreLoading ? (
                        <>
                          <Icons.Loader2 className="h-3 w-3 animate-spin" /> Restoring...
                        </>
                      ) : (
                        <>
                          <Icons.RefreshCw className="h-3 w-3" /> Commit Restore
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {(error || success) && (
        <div className={cn(
          "p-5 rounded-[8px] border-2 font-bold text-sm leading-relaxed shadow-sm",
          error ? "bg-red-50 border-red-200 text-red-600" : "bg-[#FAF7F2] border-[#E6DDD0] text-primary"
        )}>
          {error || success}
        </div>
      )}
    </div>
  );
};

const CommunicationManager = () => {
  const { settings: brandSettings } = useSettings();
  const brandName = brandSettings?.siteName || DEFAULT_BRAND_NAME;
  const brandEmail = brandSettings?.supportEmail || DEFAULT_BRAND_EMAIL;
  const [settings, setSettings] = useState<CommunicationSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{success: boolean, message: string} | null>(null);
  const [testEmailLoading, setTestEmailLoading] = useState(false);
  const [testEmailStatus, setTestEmailStatus] = useState<{success: boolean, message: string} | null>(null);
  const [testWhatsAppLoading, setTestWhatsAppLoading] = useState(false);
  const [testWhatsAppStatus, setTestWhatsAppStatus] = useState<{success: boolean, message: string} | null>(null);

  // WABA Custom Tester State
  const [wabaTestPhone, setWabaTestPhone] = useState('');
  const [wabaTestMode, setWabaTestMode] = useState<'template' | 'text'>('template');
  const [wabaTestTemplateName, setWabaTestTemplateName] = useState('');
  const [wabaTestLanguage, setWabaTestLanguage] = useState('id');
  const [wabaTestBody, setWabaTestBody] = useState(
    `This is a custom test message sent from the ${brandName} admin panel playground.`
  );

  // WhatsApp Session Management
  const [waSessionStatus, setWaSessionStatus] = useState<any>(null);
  const [waSessionLoading, setWaSessionLoading] = useState(false);
  const [waQrCode, setWaQrCode] = useState<string | null>(null);
  const [waActionMessage, setWaActionMessage] = useState<string | null>(null);

  // Email Diagnostic Logs
  const [diagnosticLogs, setDiagnosticLogs] = useState<any[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [emailDiagWarnings, setEmailDiagWarnings] = useState<string[]>([]);

  const resolvedEmailLogoRef = useRef<string>('');

  /**
   * Ensures the brand logo used by emails is a crisp transparent PNG (never WebP),
   * since Gmail's image proxy flattens transparent WebP alpha channels to solid black.
   */
  const ensureSyncedEmailLogo = async (): Promise<string> => {
    const rawLogo = String(brandSettings?.logoURL || '').trim();
    if (!rawLogo) return '';

    const existingEmailLogo = String(brandSettings?.emailLogoURL || '').trim();
    const existingSource = String(brandSettings?.emailLogoSourceURL || '').trim();
    if (
      existingEmailLogo &&
      !isEmailUnsafeLogoUrl(existingEmailLogo) &&
      (!existingSource || existingSource === rawLogo)
    ) {
      resolvedEmailLogoRef.current = existingEmailLogo;
      return existingEmailLogo;
    }

    if (resolvedEmailLogoRef.current && !isEmailUnsafeLogoUrl(resolvedEmailLogoRef.current)) {
      return resolvedEmailLogoRef.current;
    }

    if (!isEmailUnsafeLogoUrl(rawLogo)) {
      resolvedEmailLogoRef.current = rawLogo;
      return rawLogo;
    }

    const convertedPng = await ensureEmailSafeLogoPng(rawLogo);
    if (convertedPng) {
      resolvedEmailLogoRef.current = convertedPng;
      try {
        await setDoc(
          doc(db, 'settings', 'general'),
          { emailLogoURL: convertedPng, emailLogoSourceURL: rawLogo },
          { merge: true }
        );
        await setDoc(
          doc(db, 'settings', 'email_public'),
          { emailLogoURL: convertedPng, updatedAt: new Date().toISOString() },
          { merge: true }
        );
      } catch (err) {
        console.warn('[Admin] Could not persist converted emailLogoURL:', err);
      }
      return convertedPng;
    }

    return rawLogo;
  };

  useEffect(() => {
    const rawLogo = String(brandSettings?.logoURL || '').trim();
    if (!rawLogo || !isEmailUnsafeLogoUrl(rawLogo)) return;
    const existingEmailLogo = String(brandSettings?.emailLogoURL || '').trim();
    const existingSource = String(brandSettings?.emailLogoSourceURL || '').trim();
    if (existingEmailLogo && !isEmailUnsafeLogoUrl(existingEmailLogo) && existingSource === rawLogo) {
      return;
    }
    void ensureSyncedEmailLogo();
  }, [brandSettings?.logoURL, brandSettings?.emailLogoURL, brandSettings?.emailLogoSourceURL]);

  /**
   * Syncs strictly non-secret email metadata (provider, public sender address/name, templates)
   * to settings/email_public so guest checkouts use the verified Resend sender domain even
   * before CONVEX_SERVER_SECRET is configured. Never stores API keys, passwords, or tokens.
   */
  const syncPublicEmailMetadata = async (comm: CommunicationSettings, emailLogoOverride?: string) => {
    try {
      const sender = String(comm?.senderEmail || '').trim();
      const isPlaceholder = !sender || sender.toLowerCase().endsWith('@yourtoursite.com');
      const emailLogo =
        emailLogoOverride ||
        resolvedEmailLogoRef.current ||
        (brandSettings?.emailLogoURL && !isEmailUnsafeLogoUrl(brandSettings.emailLogoURL)
          ? brandSettings.emailLogoURL
          : '');
      const safePayload: Record<string, any> = {
        emailProvider: String(comm?.emailProvider || 'none').trim().toLowerCase(),
        senderName: String(comm?.senderName || '').trim(),
        templates: comm?.templates && typeof comm.templates === 'object' ? comm.templates : {},
        updatedAt: new Date().toISOString(),
      };
      if (emailLogo) {
        safePayload.emailLogoURL = emailLogo;
      }
      if (!isPlaceholder) {
        safePayload.senderEmail = sender;
      }
      await setDoc(doc(db, 'settings', 'email_public'), safePayload, { merge: true });
    } catch (err) {
      console.warn('[Admin] Optional public email metadata sync skipped:', err);
    }
  };

  const fetchDiagnosticLogs = async () => {
    setLogsLoading(true);
    try {
      const q = query(collection(db, 'email_logs'), orderBy('createdAt', 'desc'));
      const logSnap = await getDocs(q);
      const logs = logSnap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setDiagnosticLogs(logs.slice(0, 25)); // Use slice for safe client-side paging limit

      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
      const diagRes = await fetch('/api/admin/email-diagnostic', {
        method: 'GET',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
      }).catch(() => null);
      if (diagRes && diagRes.ok) {
        const diagData: any = await diagRes.json().catch(() => ({}));
        setEmailDiagWarnings(Array.isArray(diagData?.warnings) ? diagData.warnings : []);
      }
    } catch (err) {
      console.error("Error fetching logs:", err);
    } finally {
      setLogsLoading(false);
    }
  };

  const MERGE_TAGS = [
    { tag: '{{customerName}}', description: 'Full name of the customer' },
    { tag: '{{tourTitle}}', description: 'Name of the tour booked' },
    { tag: '{{bookingId}}', description: 'Unique booking reference ID' },
    { tag: '{{date}}', description: 'Date of the tour' },
    { tag: '{{time}}', description: 'Time or time slot of the tour' },
    { tag: '{{guests}}', description: 'Number of guests (Adults + Children)' },
    { tag: '{{totalAmount}}', description: 'Total price of the booking' },
    { tag: '{{paymentMethod}}', description: 'The payment method used' },
    { tag: '{{pickupAddress}}', description: 'Pickup location address' },
    { tag: '{{status}}', description: 'Current status of the booking' },
    { tag: '{{paymentInstructions}}', description: 'Bank details (only for pending email)' },
    { tag: '{{supportPhone}}', description: 'Your company support phone' },
    { tag: '{{whatsappLink}}', description: 'Direct link to chat with support' },
    { tag: '{{guideName}}', description: "Assigned guide's name" },
    { tag: '{{guideWhatsapp}}', description: "Assigned guide's WhatsApp number" },
    { tag: '{{bookingDate}}', description: 'The date of the tour' },
    { tag: '{{customer_name}}', description: 'Full name of the customer' },
    { tag: '{{tour_title}}', description: 'Name of the tour booked' },
    { tag: '{{booking_date}}', description: 'The date of the tour' },
    { tag: '{{guide_name}}', description: "Assigned guide's name" },
    { tag: '{{guide_whatsapp}}', description: "Assigned guide's WhatsApp number" },
  ];

  const handleWhatsAppTemplateChange = (type: keyof CommunicationSettings['whatsappTemplates'], field: 'message' | 'enabled', value: any) => {
    if (!settings) return;
    setSettings({
      ...settings,
      whatsappTemplates: {
        ...settings.whatsappTemplates,
        [type]: {
          ...settings.whatsappTemplates[type],
          [field]: value
        }
      }
    });
  };

  const handleSendTestWhatsApp = async () => {
    if (!settings) return;
    if (!settings.adminNotificationPhone) {
      setTestWhatsAppStatus({ success: false, message: 'Please set an Admin Notification Phone number first in the fields below.' });
      return;
    }
    setTestWhatsAppLoading(true);
    setTestWhatsAppStatus(null);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
      const currentProvider = settings.whatsappProvider || 'openwa';
      
      const bodyData: any = {
        receiver: settings.adminNotificationPhone,
        customMessage: `*WhatsApp Test Message*\n\nThis is a diagnostic connection test notification from your ${brandName} admin panel.\n\nProvider: ${currentProvider.toUpperCase()}\nTime: ${new Date().toLocaleString()}`,
        type: 'test',
        provider: currentProvider,
      };

      if (currentProvider === 'waba') {
        bodyData.wabaAccessToken = settings.wabaAccessToken;
        bodyData.wabaPhoneNumberId = settings.wabaPhoneNumberId;
        bodyData.wabaTemplateName = settings.wabaTemplateName;
        bodyData.wabaLanguageCode = settings.wabaLanguageCode || 'en';
      } else {
        bodyData.token = settings.openwaApiKey;
        bodyData.baseUrl = settings.openwaBaseUrl || '';
        bodyData.sessionId = settings.openwaSessionId;
      }

      const response = await fetch('/api/send-whatsapp', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(idToken ? { 'Authorization': `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify(bodyData)
      });
      
      const data = await response.json();
      if (response.ok && data.success) {
        setTestWhatsAppStatus({ 
          success: true, 
          message: `Test message successfully sent via ${currentProvider.toUpperCase()}! Please check your phone for the receipt.` 
        });
      } else {
        let errorMsg = data.error || 'Failed to send WhatsApp message.';
        // Clean up HTML error messages from nginx or other proxies
        if (errorMsg.includes('<html') || errorMsg.includes('<!DOCTYPE')) {
          errorMsg = 'Received an HTML error page. This usually means the API Base URL is incorrect or the endpoint does not exist (404/405).';
        }
        setTestWhatsAppStatus({ success: false, message: errorMsg });
      }
    } catch (error: any) {
      setTestWhatsAppStatus({ success: false, message: error.message || 'An unexpected error occurred.' });
    } finally {
      setTestWhatsAppLoading(false);
    }
  };

  const handleSendWabaPlayground = async () => {
    if (!settings) return;
    const phoneToUse = wabaTestPhone.trim() || settings.adminNotificationPhone;
    if (!phoneToUse) {
      setTestWhatsAppStatus({ success: false, message: 'Please specify a recipient phone number first.' });
      return;
    }
    setTestWhatsAppLoading(true);
    setTestWhatsAppStatus(null);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
      
      const bodyData: any = {
        receiver: phoneToUse,
        type: 'custom_waba_test',
        provider: 'waba',
        wabaAccessToken: settings.wabaAccessToken,
        wabaPhoneNumberId: settings.wabaPhoneNumberId,
        customMessage: wabaTestBody.trim()
      };

      if (wabaTestMode === 'template') {
        bodyData.wabaTemplateName = wabaTestTemplateName.trim() || settings.wabaTemplateName || 'booking_confirmation';
        bodyData.wabaLanguageCode = wabaTestLanguage.trim() || settings.wabaLanguageCode || 'id';
      }

      const response = await fetch('/api/send-whatsapp', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(idToken ? { 'Authorization': `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify(bodyData)
      });
      
      const data = await response.json();
      if (response.ok && data.success) {
        setTestWhatsAppStatus({ 
          success: true, 
          message: `WABA test message successfully sent to ${phoneToUse}! Mode: ${wabaTestMode.toUpperCase()}.` 
        });
      } else {
        setTestWhatsAppStatus({ success: false, message: data.error || 'WABA test message failed to send.' });
      }
    } catch (error: any) {
      setTestWhatsAppStatus({ success: false, message: error.message || 'An unexpected error occurred.' });
    } finally {
      setTestWhatsAppLoading(false);
    }
  };

  const handleFetchWhatsAppQR = async () => {
    try {
      const user = auth.currentUser;
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/whatsapp-qr', {
        headers: {
          'Authorization': `Bearer ${idToken}`
        }
      });
      const data = await res.json();
      if (data.success && data.data?.qrCode) {
        setWaQrCode(data.data.qrCode);
      } else if (data.error) {
        console.warn('QR code fetch failed:', data.error);
      }
    } catch (err) {
      console.error('Failed to fetch QR:', err);
    }
  };

  const handleCheckWhatsAppStatus = async () => {
    setWaSessionLoading(true);
    setWaActionMessage(null);
    try {
      const user = auth.currentUser;
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/whatsapp-status', {
        headers: {
          'Authorization': `Bearer ${idToken}`
        }
      });
      const data = await res.json();
      if (data.success) {
        setWaSessionStatus(data.data);
        if (data.data?.status === 'qr_ready') {
          await handleFetchWhatsAppQR();
        } else {
          setWaQrCode(null);
        }
      } else {
        setWaActionMessage(`Error: ${data.error}`);
        setWaSessionStatus({ status: 'failed', error: data.error });
      }
    } catch (err: any) {
      setWaActionMessage(`Error: ${err.message}`);
    } finally {
      setWaSessionLoading(false);
    }
  };

  const handleStartWhatsAppSession = async () => {
    setWaSessionLoading(true);
    setWaActionMessage("Starting session, please wait...");
    setWaQrCode(null);
    try {
      const user = auth.currentUser;
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/whatsapp-start', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${idToken}`
        }
      });
      const data = await res.json();
      if (data.success) {
        setWaActionMessage("Session initialization requested successfully. Checking status...");
        setTimeout(() => {
          handleCheckWhatsAppStatus();
        }, 1500);
      } else {
        setWaActionMessage(`Failed to start session: ${data.error}`);
      }
    } catch (err: any) {
      setWaActionMessage(`Error: ${err.message}`);
    } finally {
      setWaSessionLoading(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!settings) return;
    setTestEmailLoading(true);
    setTestEmailStatus(null);
    try {
      const safeEmailLogo = await ensureSyncedEmailLogo();
      await syncPublicEmailMetadata(settings, safeEmailLogo);
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
      const response = await fetch('/api/send-email', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(idToken ? { 'Authorization': `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          to: settings.adminNotificationEmail,
          subject: `Test Email - ${brandName}`,
          html: `<div style="font-family: sans-serif; padding: 20px; border: 2px solid #163326; border-radius: 10px;">
            <h2 style="color: #163326;">Email Configuration Test</h2>
            <p>Success! This is a test email from your <strong>${brandName}</strong> website.</p>
            <p><strong>Provider used:</strong> ${settings.emailProvider.toUpperCase()}</p>
            <p>If you're seeing this, your transactional emails are now working correctly.</p>
            <hr />
            <small>Sent at: ${new Date().toLocaleString()}</small>
          </div>`,
          type: 'test',
          ...(safeEmailLogo ? { extraInfo: { emailLogoUrl: safeEmailLogo } } : {}),
        })
      });

      let data;
      const contentType = response.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        data = await response.json();
      } else {
        const text = await response.text();
        data = { success: false, error: text || 'Server returned an invalid response (500).' };
      }

      if (response.ok && data.success) {
        if (data.skipped) {
          setTestEmailStatus({ 
            success: false, 
            message: `Email was NOT sent because the active provider is configured as 'none' or 'Disabled'. Please select your provider (e.g., Mailjet, Resend, etc.), fill in the credentials, and click 'Save settings' at the bottom of the page before sending a test.`
          });
        } else {
          setTestEmailStatus({ success: true, message: 'Test email sent successfully! Please check your inbox (' + settings.adminNotificationEmail + ').' });
        }
      } else {
        // If it's a known server error string masquerading as HTML
        const displayError = data.error?.includes('A server error occurred') 
          ? 'The Vercel Server crashed while trying to load the email handler. This usually means a missing environment variable or configuration file.'
          : (data.error || 'Failed to send test email.');
          
        setTestEmailStatus({ success: false, message: displayError });
      }
    } catch (error: any) {
      setTestEmailStatus({ success: false, message: error.message || 'An unexpected error occurred.' });
    } finally {
      setTestEmailLoading(false);
      void fetchDiagnosticLogs();
    }
  };

  useEffect(() => {
    const fetchSettings = async () => {
      const docRef = doc(db, 'communicationSettings', 'global');
      const snap = await getDoc(docRef);
      
      const defaults: CommunicationSettings = {
        id: 'settings',
        emailProvider: 'none',
        senderEmail: brandEmail,
        senderName: `${brandName} Bookings`,
        adminNotificationEmail: import.meta.env.VITE_ADMIN_EMAIL || brandEmail,
        adminNotificationPhone: '+10000000000',
        whatsappEnabled: false,
        whatsappProvider: 'openwa',
        wabaAccessToken: '',
        wabaPhoneNumberId: '',
        wabaTemplateName: '',
        wabaLanguageCode: 'en',
        wabaVerifyToken: getBrandSlug(brandName),
        aiAutoFallback: true,
        aiProviders: getDefaultAiProviderSettings(),
        whatsappTemplates: {
          booking_confirmation: {
            message: "Halo {{customerName}}, booking anda untuk {{tourTitle}} pada tanggal {{date}} telah dikonfirmasi. Booking ID: {{bookingId}}",
            enabled: true
          },
          booking_status_updated: {
            message: "Halo {{customerName}}, status booking anda {{bookingId}} telah diperbarui menjadi: {{status}}",
            enabled: true
          },
          admin_notification: {
            message: "New Booking Alert! {{customerName}} booked {{tourTitle}} for {{date}}. Total: {{totalAmount}}",
            enabled: true
          },
          guide_assigned: {
            message: "*Guide Assigned*\n\nHello {{customer_name}}, we have assigned a guide for your tour \"{{tour_title}}\" on {{booking_date}}.\n\n*Your Guide:* {{guide_name}}\n*Guide WhatsApp:* {{guide_whatsapp}}\n\nOur guide will contact you soon for pickup details. Enjoy your trip!",
            enabled: true
          }
        },
        templates: {} as any
      };

      if (snap.exists()) {
        const data = snap.data() as any;
        // Merge templates specifically to ensure new ones are added
        const mergedSettings = { 
          ...defaults, 
          ...data,
          aiAutoFallback: typeof data.aiAutoFallback === 'boolean' ? data.aiAutoFallback : true,
          aiProviders: normalizeAiProviderSettings(data.aiProviders),
          whatsappTemplates: {
            ...defaults.whatsappTemplates,
            ...(data.whatsappTemplates || {})
          }
        };
        setSettings(mergedSettings);
        if (mergedSettings.senderEmail && !String(mergedSettings.senderEmail).toLowerCase().endsWith('@yourtoursite.com')) {
          void syncPublicEmailMetadata(mergedSettings);
        }
      } else {
        await setDoc(docRef, defaults);
        setSettings(defaults);
      }
      setLoading(false);
    };
    fetchSettings();
  }, []);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchDiagnosticLogs();
      }
    });
    return () => unsubscribe();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setIsSaving(true);
    setSaveStatus(null);
    try {
      await setDoc(doc(db, 'communicationSettings', 'global'), settings);
      await syncPublicEmailMetadata(settings);
      setSaveStatus({ success: true, message: "Settings saved successfully!" });
      void fetchDiagnosticLogs();
      setTimeout(() => setSaveStatus(null), 6000);
    } catch (err: any) {
      console.error(err);
      setSaveStatus({ success: false, message: `Error saving settings: ${err.message || err}` });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveTemplatesToDb = async (nextTemplates: CommunicationSettings['templates']) => {
    if (!settings) return;
    const nextSettings: CommunicationSettings = {
      ...settings,
      templates: nextTemplates,
    };
    setSettings(nextSettings);
    await setDoc(doc(db, 'communicationSettings', 'global'), nextSettings);
    await syncPublicEmailMetadata(nextSettings);
  };

  if (loading) return <div className="flex justify-center p-20"><Icons.Loader2 className="animate-spin text-primary" /></div>;
  if (!settings) return null;

  return (
    <div className="space-y-6 max-w-5xl pb-12">
      {/* Unified Page Header */}
      <div>
        <h1 className="text-2xl font-semibold text-[#15231C] tracking-tight">Communication Settings</h1>
        <p className="text-sm text-[#5A6760] mt-1">
          Configure email delivery, WhatsApp notifications, AI providers, and diagnostic tools.
        </p>
      </div>

      {/* Diagnostic Cards: Email & WhatsApp (Unified Modern Surface System) */}
      <div className="space-y-4">
        {/* Email Connection Tester */}
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-start gap-4 max-w-2xl">
              <div className="h-10 w-10 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326] flex items-center justify-center shrink-0 mt-0.5">
                <Icons.Mail className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-[#5A6760]">
                  <span className="font-semibold text-[#B86B1E]">Email Diagnostic</span>
                  <span aria-hidden="true">·</span>
                  <span>Provider: <span className="font-medium text-[#15231C] capitalize">{settings.emailProvider || 'none'}</span></span>
                </div>
                <h3 className="text-base font-semibold text-[#15231C] tracking-tight">Email Connection Tester</h3>
                <p className="text-sm text-[#5A6760]">
                  Verify your Gmail or SMTP settings instantly without making a real booking. We will send a test email to <strong className="font-semibold text-[#15231C]">{settings.adminNotificationEmail}</strong>.
                </p>
              </div>
            </div>
            <button 
              type="button" 
              onClick={handleSendTestEmail}
              disabled={testEmailLoading || settings.emailProvider === 'none'}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 bg-[#163326] hover:bg-[#1E4433] text-white px-5 py-2.5 rounded-[8px] font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0 whitespace-nowrap cursor-pointer"
            >
              {testEmailLoading ? <Icons.Loader2 className="h-4 w-4 animate-spin" /> : <Icons.Send className="h-4 w-4" />}
              {testEmailLoading ? 'Running test...' : 'Send Test Email'}
            </button>
          </div>

          {testEmailStatus && (
            <div className={`mt-5 p-4 rounded-[8px] border ${testEmailStatus.success ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]' : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'}`}>
              <div className="flex items-start gap-3">
                {testEmailStatus.success ? <Icons.CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" /> : <Icons.AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />}
                <div className="space-y-1">
                  <p className="text-sm font-semibold">{testEmailStatus.success ? 'System Online' : 'Connection Refused'}</p>
                  <p className="text-xs opacity-90">{testEmailStatus.message}</p>
                  {!testEmailStatus.success && (
                    <div className="mt-3 bg-white/80 p-3.5 rounded-[8px] text-xs font-mono leading-relaxed border border-[#F2D5D3] text-[#15231C]">
                      <span className="font-semibold text-[#9E3B33] mb-1 block">Quick fix for Gmail:</span>
                      1. Ensure <a href="https://myaccount.google.com/security" target="_blank" className="underline font-semibold">2-Step Verification</a> is ON.<br/>
                      2. Generate a 16-character <strong>App Password</strong>.<br/>
                      3. Use that code instead of your regular password.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {emailDiagWarnings.length > 0 && (
            <div className="mt-4 p-4 rounded-[8px] border border-[#F3D7B3] bg-[#FFF8EE] text-[#8E4F10] space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Icons.AlertCircle className="h-4 w-4 shrink-0" />
                Guest Booking Notification Check
              </div>
              <ul className="space-y-1 text-xs list-disc pl-5">
                {emailDiagWarnings.map((warn, idx) => (
                  <li key={idx}>{warn}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* WhatsApp Connection Tester */}
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-6">
          {settings.whatsappProvider === 'waba' ? (
            <div className="space-y-5">
              <div className="flex items-start gap-4">
                <div className="h-10 w-10 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326] flex items-center justify-center shrink-0 mt-0.5">
                  <Icons.MessageSquare className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#5A6760]">
                    <span className="font-semibold text-[#B86B1E]">WhatsApp Diagnostic</span>
                    <span aria-hidden="true">·</span>
                    <span>Meta Cloud API (WABA)</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#15231C] tracking-tight">WABA Direct Dispatch Tester</h3>
                  <p className="text-sm text-[#5A6760]">
                    Trigger and monitor custom Meta WABA notifications directly. Useful for testing approved templates or session-based messaging.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 bg-[#FAF7F2] p-5 rounded-[8px] border border-[#E6DDD0] text-left">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Recipient Phone Number</label>
                  <input
                    type="text"
                    value={wabaTestPhone}
                    onChange={e => setWabaTestPhone(e.target.value)}
                    placeholder={settings.adminNotificationPhone || 'e.g. +62812345678'}
                    className="w-full rounded-[8px] bg-white border border-[#E6DDD0] px-3.5 py-2.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326] transition-colors font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">Message Mode</label>
                  <select
                    value={wabaTestMode}
                    onChange={e => setWabaTestMode(e.target.value as 'template' | 'text')}
                    className="w-full rounded-[8px] bg-white border border-[#E6DDD0] px-3.5 py-2.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326] transition-colors font-medium cursor-pointer"
                  >
                    <option value="template">Template Message (Meta Approved Template)</option>
                    <option value="text">Standard Text Message (Requires Open Session)</option>
                  </select>
                </div>

                {wabaTestMode === 'template' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760]">Template Name</label>
                    <input
                      type="text"
                      value={wabaTestTemplateName}
                      onChange={e => setWabaTestTemplateName(e.target.value)}
                      placeholder={settings.wabaTemplateName || 'e.g. booking_confirmation'}
                      className="w-full rounded-[8px] bg-white border border-[#E6DDD0] px-3.5 py-2.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326] transition-colors font-mono"
                    />
                  </div>
                )}

                {wabaTestMode === 'template' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760]">Template Language Code</label>
                    <input
                      type="text"
                      value={wabaTestLanguage}
                      onChange={e => setWabaTestLanguage(e.target.value)}
                      placeholder={settings.wabaLanguageCode || 'id'}
                      className="w-full rounded-[8px] bg-white border border-[#E6DDD0] px-3.5 py-2.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326] transition-colors font-mono"
                    />
                  </div>
                )}

                <div className="col-span-full space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760]">
                    {wabaTestMode === 'template'
                      ? 'Template Parameters (Body Variable 1)'
                      : 'Standard Message Text'}
                  </label>
                  <textarea
                    rows={3}
                    value={wabaTestBody}
                    onChange={e => setWabaTestBody(e.target.value)}
                    placeholder="Enter the body message or the template custom string..."
                    className="w-full rounded-[8px] bg-white border border-[#E6DDD0] px-3.5 py-2.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326] transition-colors"
                  />
                  <p className="text-xs text-[#5A6760]">
                    {wabaTestMode === 'template'
                      ? 'Note: Meta approved templates expect dynamic parameters. We will map this message to {{1}}.'
                      : 'Note: Meta requires an active customer-initiated chat window within 24 hours for standard text messages.'}
                  </p>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSendWabaPlayground}
                  disabled={testWhatsAppLoading || !settings.whatsappEnabled}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 bg-[#163326] hover:bg-[#1E4433] text-white px-5 py-2.5 rounded-[8px] font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  {testWhatsAppLoading ? <Icons.Loader2 className="h-4 w-4 animate-spin" /> : <Icons.MessageSquare className="h-4 w-4" />}
                  {testWhatsAppLoading ? 'Sending...' : 'Trigger WABA Dispatch'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="flex items-start gap-4 max-w-2xl">
                <div className="h-10 w-10 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326] flex items-center justify-center shrink-0 mt-0.5">
                  <Icons.Phone className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#5A6760]">
                    <span className="font-semibold text-[#B86B1E]">WhatsApp Diagnostic</span>
                    <span aria-hidden="true">·</span>
                    <span>OpenWA Gateway</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#15231C] tracking-tight">WhatsApp Connection Tester</h3>
                  <p className="text-sm text-[#5A6760]">
                    Verify your OpenWA configuration instantly. We will send a test message to <strong className="font-semibold text-[#15231C] tabular-nums">{settings.adminNotificationPhone || 'No number set'}</strong>.
                  </p>
                </div>
              </div>
              <button 
                type="button" 
                onClick={handleSendTestWhatsApp}
                disabled={testWhatsAppLoading || !settings.whatsappEnabled}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 bg-[#163326] hover:bg-[#1E4433] text-white px-5 py-2.5 rounded-[8px] font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0 whitespace-nowrap cursor-pointer"
              >
                {testWhatsAppLoading ? <Icons.Loader2 className="h-4 w-4 animate-spin" /> : <Icons.MessageSquare className="h-4 w-4" />}
                {testWhatsAppLoading ? 'Sending...' : 'Send Test WhatsApp'}
              </button>
            </div>
          )}

          {testWhatsAppStatus && (
            <div className={`mt-5 p-4 rounded-[8px] border ${testWhatsAppStatus.success ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]' : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'}`}>
              <div className="flex items-start gap-3 text-left">
                {testWhatsAppStatus.success ? <Icons.CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" /> : <Icons.AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />}
                <div className="space-y-1">
                  <p className="text-sm font-semibold">{testWhatsAppStatus.success ? 'WhatsApp Online' : 'Send Failed'}</p>
                  <p className="text-xs opacity-90">{testWhatsAppStatus.message}</p>
                  {!testWhatsAppStatus.success && settings.whatsappProvider !== 'waba' && (
                    <div className="mt-3 bg-white/80 p-3.5 rounded-[8px] text-xs font-mono leading-relaxed border border-[#F2D5D3] text-[#15231C] text-left">
                      <span className="font-semibold text-[#9E3B33] mb-1 block">Quick fix:</span>
                      1. Ensure <strong>OpenWA Base URL</strong> and <strong>Session Name</strong> ({settings.openwaSessionId || 'baliadventours'}) are correct.<br/>
                      2. Verify your <strong>OpenWA API Key</strong>.<br/>
                      3. <strong>Session not running:</strong> Use Live Session Control below to start the session and scan your QR code.
                    </div>
                  )}
                  {!testWhatsAppStatus.success && settings.whatsappProvider === 'waba' && (
                    <div className="mt-3 bg-white/80 p-3.5 rounded-[8px] text-xs font-mono leading-relaxed border border-[#F2D5D3] text-[#15231C] text-left">
                      <span className="font-semibold text-[#9E3B33] mb-1 block">Quick fix for WABA:</span>
                      1. Ensure <strong>WABA Access Token</strong> and <strong>Phone Number ID</strong> are correct.<br/>
                      2. Format the recipient phone number with country code (e.g. 628123456789).<br/>
                      3. In Template Mode, verify the template name and language code are approved in Meta WhatsApp Manager.<br/>
                      4. In Standard Text Mode, confirm the recipient initiated contact within the last 24 hours.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Real-time Session Connector */}
          {settings.whatsappProvider !== 'waba' && (
            <div className="mt-5 pt-5 border-t border-[#EFE8DC]">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-0.5 text-left">
                  <h4 className="text-sm font-semibold text-[#15231C] flex items-center gap-2">
                    <Icons.Settings className="h-4 w-4 text-[#5A6760]" />
                    Live Session Control
                  </h4>
                  <p className="text-xs text-[#5A6760]">
                    Manage the active WhatsApp connection state on your gateway dynamically.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCheckWhatsAppStatus}
                    disabled={waSessionLoading}
                    className="inline-flex min-h-[38px] items-center gap-2 bg-white hover:bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] px-4 py-2 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {waSessionLoading ? <Icons.Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icons.RefreshCw className="h-3.5 w-3.5" />}
                    Check Connection Status
                  </button>
                  <button
                    type="button"
                    onClick={handleStartWhatsAppSession}
                    disabled={waSessionLoading}
                    className="inline-flex min-h-[38px] items-center gap-2 bg-[#FAF7F2] hover:bg-[#EFE8DC] border border-[#E6DDD0] text-[#163326] px-4 py-2 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Icons.Play className="h-3.5 w-3.5" />
                    Initialize / Start Session
                  </button>
                </div>
              </div>

              {waActionMessage && (
                <div className="mt-4 text-xs font-mono bg-[#FAF7F2] border border-[#E6DDD0] p-3 rounded-[8px] text-[#15231C] text-left">
                  {waActionMessage}
                </div>
              )}

              {waSessionStatus && (
                <div className="mt-4 bg-[#FAF7F2] border border-[#E6DDD0] p-4 rounded-[8px] grid grid-cols-1 md:grid-cols-3 gap-4 text-left">
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-[#5A6760]">Session ID</span>
                    <p className="font-mono text-sm font-semibold text-[#15231C]">{waSessionStatus.name || settings.openwaSessionId || 'baliadventours'}</p>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs font-medium text-[#5A6760]">Connection State</span>
                    <p className="text-sm font-semibold uppercase tracking-wide text-[#163326]">{waSessionStatus.status || 'UNKNOWN'}</p>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs font-medium text-[#5A6760]">Linked Phone</span>
                    <p className="text-sm font-semibold text-[#15231C] tabular-nums">{waSessionStatus.phone ? `+${waSessionStatus.phone}` : 'Not linked'}</p>
                  </div>
                </div>
              )}

              {waQrCode && (
                <div className="mt-5 flex flex-col items-center bg-[#FAF7F2] text-[#15231C] p-6 rounded-[10px] max-w-sm mx-auto border border-[#E6DDD0]">
                  <span className="text-xs font-semibold text-[#163326] mb-3">Scan this QR Code via WhatsApp</span>
                  <div className="bg-white p-3 rounded-[8px] border border-[#E6DDD0]">
                    <img src={waQrCode} alt="WhatsApp QR Code" className="w-[200px] h-[200px]" referrerPolicy="no-referrer" />
                  </div>
                  <p className="text-xs text-[#5A6760] text-center mt-3 leading-relaxed">
                    Open WhatsApp on your phone, navigate to Linked Devices, and scan the QR code to authenticate <strong>{settings.openwaSessionId || 'baliadventours'}</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={handleCheckWhatsAppStatus}
                    className="mt-4 w-full bg-[#163326] hover:bg-[#1E4433] text-white py-2.5 rounded-[8px] font-semibold text-xs transition-colors cursor-pointer"
                  >
                    I Scanned It — Verify Connection
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {saveStatus && (
          <div className={`p-4 rounded-[10px] border ${saveStatus.success ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]' : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'} flex items-start gap-3 text-sm`}>
            {saveStatus.success ? <Icons.CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" /> : <Icons.AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />}
            <div className="space-y-0.5">
              <p className="font-semibold">{saveStatus.success ? 'Settings Saved' : 'Error Saving Settings'}</p>
              <p className="text-xs opacity-90">{saveStatus.message}</p>
            </div>
          </div>
        )}

        <AiProvidersSettingsSection
          providers={settings.aiProviders}
          autoFallback={settings.aiAutoFallback ?? true}
          onChange={({ aiProviders, aiAutoFallback }) =>
            setSettings({
              ...settings,
              aiProviders,
              aiAutoFallback,
            })
          }
        />

        <section className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
           <div className="flex items-center gap-3 border-b border-[#EFE8DC] pb-3.5">
              <div className="h-9 w-9 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center text-[#163326]">
                 <Icons.Mail className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#15231C]">Email Provider</h3>
                <p className="text-xs text-[#5A6760]">Configure SMTP or transactional email API credentials.</p>
              </div>
           </div>
           
           <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                 <label className="text-xs font-semibold text-[#5A6760]">Select Provider</label>
                 <select 
                   value={settings.emailProvider}
                   onChange={e => setSettings({ ...settings, emailProvider: e.target.value as any })}
                   className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors"
                 >
                   <option value="none">Disabled (No Emails)</option>
                   <option value="resend">Resend (Recommended)</option>
                   <option value="sendgrid">SendGrid</option>
                   <option value="brevo">Brevo (Sendinblue)</option>
                   <option value="gmail">Gmail SMTP (Direct Method)</option>
                   <option value="enginemailer">Enginemailer</option>
                   <option value="mailjet">Mailjet</option>
                 </select>
              </div>

              {settings.emailProvider === 'gmail' && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760]">Gmail Address</label>
                    <input 
                      type="email"
                      value={settings.gmailUser || ''}
                      onChange={e => setSettings({ ...settings, gmailUser: e.target.value })}
                      placeholder="baliadventours@gmail.com"
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5 lg:col-span-1">
                    <label className="text-xs font-semibold text-[#5A6760]">Google App Password</label>
                    <input 
                      type="password"
                      value={settings.gmailAppPassword || ''}
                      onChange={e => setSettings({ ...settings, gmailAppPassword: e.target.value })}
                      placeholder="xxxx xxxx xxxx xxxx"
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                    />
                  </div>
                  <div className="md:col-span-2 lg:col-span-3 bg-[#FAF7F2] p-4 rounded-[8px] border border-[#E6DDD0]">
                    <div className="flex gap-3">
                      <Icons.Info className="h-5 w-5 text-[#163326] shrink-0 mt-0.5" />
                      <div className="space-y-1.5">
                         <h4 className="font-semibold text-[#15231C] text-sm">How to get a Google App Password</h4>
                         <ul className="text-xs text-[#5A6760] space-y-1 list-disc pl-4 leading-relaxed">
                            <li>Turn on <strong>2-Step Verification</strong> in your Google Account settings.</li>
                            <li>Search for "App Passwords" in your account search bar.</li>
                            <li>Select "Mail" and "Other (Custom name)" and enter your brand name.</li>
                            <li>Copy the 16-character code and paste it here.</li>
                         </ul>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {settings.emailProvider !== 'none' && settings.emailProvider !== 'gmail' && settings.emailProvider !== 'mailjet' && (
                <div className="space-y-1.5 lg:col-span-2">
                   <div className="flex justify-between items-center">
                     <label className="text-xs font-semibold text-[#5A6760]">API Key</label>
                     <span className="text-[11px] font-medium text-[#5A6760]">Env Vars Supported</span>
                   </div>
                   <input 
                     type="password"
                     value={settings.emailApiKey || ''}
                     onChange={e => setSettings({ ...settings, emailApiKey: e.target.value })}
                     placeholder={
                       settings.emailProvider === "resend"
                         ? "Enter your Resend API key (re_...) or use RESEND_API_KEY env var"
                         : settings.emailProvider === "sendgrid"
                         ? "Enter your SendGrid API key or use SENDGRID_API_KEY env var"
                         : settings.emailProvider === "enginemailer"
                         ? "Enter your Enginemailer API key or use ENGINEMAILER_API_KEY env var"
                         : `Enter your ${settings.emailProvider} API key or use BREVO_API_KEY env var`
                     }
                     className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                   />
                   <p className="text-xs text-[#5A6760]">You can also configure API keys as secure environment variables.</p>
                </div>
              )}

              {settings.emailProvider === 'mailjet' && (
                <>
                  <div className="space-y-1.5">
                     <div className="flex justify-between items-center">
                       <label className="text-xs font-semibold text-[#5A6760]">Mailjet API Key (Public)</label>
                       <span className="text-[11px] font-medium text-[#5A6760]">Env Vars Supported</span>
                     </div>
                     <input 
                       type="text"
                       value={settings.emailApiKey?.includes(':') ? settings.emailApiKey.split(':')[0] : (settings.emailApiKey || '')}
                       onChange={e => {
                         const currentSecret = settings.emailApiKey?.includes(':') ? settings.emailApiKey.split(':')[1] : '';
                         setSettings({ ...settings, emailApiKey: `${e.target.value.trim()}:${currentSecret}` });
                       }}
                       placeholder="Enter Mailjet Public API Key"
                       className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                     />
                  </div>
                  <div className="space-y-1.5">
                     <label className="text-xs font-semibold text-[#5A6760]">Mailjet API Secret (Private)</label>
                     <input 
                       type="password"
                       value={settings.emailApiKey?.includes(':') ? settings.emailApiKey.split(':')[1] : ''}
                       onChange={e => {
                         const currentKey = settings.emailApiKey?.includes(':') ? settings.emailApiKey.split(':')[0] : (settings.emailApiKey || '');
                         setSettings({ ...settings, emailApiKey: `${currentKey}:${e.target.value.trim()}` });
                       }}
                       placeholder="Enter Mailjet Private Secret Key"
                       className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                     />
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                 <label className="text-xs font-semibold text-[#5A6760]">Sender Email</label>
                 <input 
                   required
                   type="email"
                   value={settings.senderEmail}
                   onChange={e => setSettings({ ...settings, senderEmail: e.target.value })}
                   className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors"
                 />
              </div>

              <div className="space-y-1.5">
                 <label className="text-xs font-semibold text-[#5A6760]">Sender Name</label>
                 <input 
                   required
                   value={settings.senderName}
                   onChange={e => setSettings({ ...settings, senderName: e.target.value })}
                   className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors"
                 />
              </div>

              <div className="space-y-1.5">
                 <label className="text-xs font-semibold text-[#5A6760]">Admin Notification Email</label>
                 <input 
                   required
                   type="email"
                   value={settings.adminNotificationEmail}
                   onChange={e => setSettings({ ...settings, adminNotificationEmail: e.target.value })}
                   className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors"
                 />
              </div>
           </div>
        </section>

        <section className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
           <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3.5">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center text-[#163326]">
                   <Icons.Phone className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#15231C]">WhatsApp Automation</h3>
                  <p className="text-xs text-[#5A6760]">Configure OpenWA or Meta Cloud API booking notifications.</p>
                </div>
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={settings.whatsappEnabled} 
                  onChange={e => setSettings({ ...settings, whatsappEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-[#E6DDD0] peer-checked:bg-[#163326] rounded-full relative transition-colors after:content-[''] after:absolute after:h-5 after:w-5 after:bg-white after:rounded-full after:top-0.5 after:left-0.5 peer-checked:after:left-5.5 after:transition-all"></div>
                <span className="text-xs font-semibold text-[#5A6760]">Enabled</span>
              </label>
           </div>

           <div className="grid md:grid-cols-2 gap-6">
               <div className="space-y-4">
                 <div className="space-y-1.5">
                   <label className="text-xs font-semibold text-[#5A6760]">WhatsApp Gateway Provider</label>
                   <select 
                     value={settings.whatsappProvider || 'openwa'}
                     onChange={e => setSettings({ ...settings, whatsappProvider: e.target.value as 'openwa' | 'waba' })}
                     className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors cursor-pointer"
                   >
                     <option value="openwa">OpenWA (Self-hosted / REST Gateway)</option>
                     <option value="waba">WABA (WhatsApp Business Platform / Cloud API)</option>
                   </select>
                   <p className="text-xs text-[#5A6760]">Choose between a self-hosted OpenWA instance or Meta Cloud API.</p>
                 </div>

                 <div className="space-y-1.5">
                   <label className="text-xs font-semibold text-[#5A6760]">Admin Notification Phone</label>
                   <input 
                     type="text"
                     value={settings.adminNotificationPhone || ''}
                     onChange={e => setSettings({ ...settings, adminNotificationPhone: e.target.value })}
                     placeholder="+628xxx"
                     className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors tabular-nums"
                   />
                   <p className="text-xs text-[#5A6760]">Phone number that receives new booking alerts.</p>
                 </div>

                 {(settings.whatsappProvider === 'waba') ? (
                   <>
                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">WABA Access Token</label>
                       <input 
                         type="password"
                         value={settings.wabaAccessToken || ''}
                         onChange={e => setSettings({ ...settings, wabaAccessToken: e.target.value })}
                         placeholder="Meta System User token"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                       <p className="text-xs text-[#5A6760]">System User token with whatsapp_business_messaging permissions.</p>
                     </div>

                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">WABA Phone Number ID</label>
                       <input 
                         type="text"
                         value={settings.wabaPhoneNumberId || ''}
                         onChange={e => setSettings({ ...settings, wabaPhoneNumberId: e.target.value })}
                         placeholder="e.g. 104847294829"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                       <p className="text-xs text-[#5A6760]">Displayed in your Meta App Developer console.</p>
                     </div>

                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">Default Template Name (Optional)</label>
                       <input 
                         type="text"
                         value={settings.wabaTemplateName || ''}
                         onChange={e => setSettings({ ...settings, wabaTemplateName: e.target.value })}
                         placeholder="e.g. booking_confirmation"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                       <p className="text-xs text-[#5A6760]">Leave empty for standard text messages, or set an approved WABA template.</p>
                     </div>

                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">Template Language Code</label>
                       <input 
                         type="text"
                         value={settings.wabaLanguageCode || 'id'}
                         onChange={e => setSettings({ ...settings, wabaLanguageCode: e.target.value })}
                         placeholder="e.g. id, en"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                     </div>

                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">WABA Webhook Verify Token</label>
                       <input 
                         type="text"
                         value={settings.wabaVerifyToken || ''}
                         onChange={e => setSettings({ ...settings, wabaVerifyToken: e.target.value })}
                         placeholder="Enter a strong random verify token"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                       <p className="text-xs text-[#5A6760]">Verification Token configured in your Meta Developer App Webhook settings.</p>
                     </div>
                   </>
                 ) : (
                   <>
                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">OpenWA API Key</label>
                       <input 
                         type="password"
                         value={settings.openwaApiKey || ''}
                         onChange={e => setSettings({ ...settings, openwaApiKey: e.target.value })}
                         placeholder="Enter your OpenWA API key"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                       <p className="text-xs text-[#5A6760]">Get this from your OpenWA Dashboard.</p>
                     </div>

                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">OpenWA Session Name</label>
                       <input 
                         type="text"
                         value={settings.openwaSessionId || ''}
                         onChange={e => setSettings({ ...settings, openwaSessionId: e.target.value })}
                         placeholder="e.g. baliadventours"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                       <p className="text-xs text-[#5A6760]">Required for multi-session dashboards. If needed, use the linked number (e.g. 62812...).</p>
                     </div>

                     <div className="space-y-1.5">
                       <label className="text-xs font-semibold text-[#5A6760]">OpenWA Base URL</label>
                       <input 
                         type="text"
                         value={settings.openwaBaseUrl || ''}
                         onChange={e => setSettings({ ...settings, openwaBaseUrl: e.target.value })}
                         placeholder="https://your-openwa-instance.railway.app"
                         className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors font-mono"
                       />
                       <p className="text-xs text-[#5A6760]">The URL of your OpenWA instance.</p>
                     </div>
                   </>
                 )}
               </div>
               
               {settings.whatsappProvider === 'waba' ? (
                 <div className="bg-[#FAF7F2] p-5 rounded-[8px] border border-[#E6DDD0] flex flex-col justify-between">
                   <div className="flex gap-3">
                     <Icons.ShieldCheck className="h-5 w-5 text-[#163326] shrink-0 mt-0.5" />
                     <div className="space-y-2">
                        <h4 className="font-semibold text-[#15231C] text-sm">WABA Cloud API Active</h4>
                        <p className="text-xs text-[#5A6760] leading-relaxed">
                           System uses <strong>WhatsApp Business Platform (Cloud API)</strong> from Meta to deliver transaction notifications.
                        </p>
                        <div className="mt-3 p-3.5 bg-white rounded-[8px] border border-[#E6DDD0] space-y-2">
                           <p className="text-xs font-semibold text-[#163326]">Configuration Guide</p>
                           <ul className="text-xs text-[#5A6760] list-disc pl-4 space-y-1.5">
                             <li>Create a Meta Developer app and enable the <strong>WhatsApp</strong> product.</li>
                             <li className="list-none -ml-4 bg-[#FAF7F2] p-3 rounded-[8px] border border-[#E6DDD0] my-2 space-y-2">
                               <p className="font-semibold text-[#15231C] text-xs">Webhook Configuration (Copy to Meta App):</p>
                               <div className="space-y-2 text-left">
                                 <div>
                                   <span className="font-medium text-[#5A6760] block text-xs">Callback URL</span>
                                   <div className="flex items-center gap-1.5 mt-1">
                                     <code className="bg-white px-2.5 py-1.5 rounded-[6px] border border-[#E6DDD0] text-xs font-mono select-all flex-1 break-all text-[#15231C]">
                                       {typeof window !== 'undefined' ? `${window.location.origin}/api/whatsapp/webhook` : '/api/whatsapp/webhook'}
                                     </code>
                                     <button
                                       type="button"
                                       onClick={() => {
                                         const url = typeof window !== 'undefined' ? `${window.location.origin}/api/whatsapp/webhook` : '/api/whatsapp/webhook';
                                         navigator.clipboard.writeText(url);
                                         alert('Callback URL copied to clipboard!');
                                       }}
                                       className="bg-[#163326] hover:bg-[#1E4433] text-white px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                                     >
                                       Copy
                                     </button>
                                   </div>
                                 </div>
                                 <div>
                                   <span className="font-medium text-[#5A6760] block text-xs">Verify Token</span>
                                   <div className="flex items-center gap-1.5 mt-1">
                                     <code className="bg-white px-2.5 py-1.5 rounded-[6px] border border-[#E6DDD0] text-xs font-mono select-all flex-1 text-[#15231C]">
                                       {settings.wabaVerifyToken || 'Not configured'}
                                     </code>
                                     <button
                                       type="button"
                                       onClick={() => {
                                         if (!settings.wabaVerifyToken) return;
                                         navigator.clipboard.writeText(settings.wabaVerifyToken);
                                         alert('Verify Token copied to clipboard!');
                                       }}
                                       className="bg-[#163326] hover:bg-[#1E4433] text-white px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                                     >
                                       Copy
                                     </button>
                                   </div>
                                 </div>
                               </div>
                             </li>
                             <li>Obtain a permanent <strong>System User Access Token</strong> with <code>whatsapp_business_messaging</code> permission.</li>
                             <li>Configure your WABA <strong>Phone Number ID</strong> from Meta Developer Portal.</li>
                             <li>Create a template with a single body parameter <code>{"{{1}}"}</code> for dynamic booking details.</li>
                           </ul>
                        </div>
                     </div>
                   </div>
                 </div>
               ) : (
                 <div className="bg-[#FAF7F2] p-5 rounded-[8px] border border-[#E6DDD0] flex flex-col justify-between">
                   <div className="flex gap-3">
                     <Icons.ShieldCheck className="h-5 w-5 text-[#163326] shrink-0 mt-0.5" />
                     <div className="space-y-2">
                        <h4 className="font-semibold text-[#15231C] text-sm">OpenWA Gateway Ready</h4>
                        <p className="text-xs text-[#5A6760] leading-relaxed">
                           System uses your self-hosted <strong>OpenWA</strong> server to deliver booking alerts and dispatch updates.
                        </p>
                        <div className="mt-3 p-3.5 bg-white rounded-[8px] border border-[#E6DDD0]">
                           <p className="text-xs font-semibold text-[#163326] mb-1.5">Setup Checklist</p>
                           <ul className="text-xs text-[#5A6760] list-disc pl-4 space-y-1">
                             <li>Get your <strong>API Key</strong> from your self-hosted <strong>OpenWA Dashboard</strong>.</li>
                             <li>Configure the Session ID and verify your server session is active.</li>
                             <li>Ensure the <strong>Base URL</strong> matches your hosted OpenWA instance.</li>
                           </ul>
                        </div>
                     </div>
                   </div>
                 </div>
               )}
            </div>

           <div className="space-y-4 pt-4 border-t border-[#EFE8DC]">
              <h4 className="text-sm font-semibold text-[#15231C]">Automation Templates</h4>
              
              <div className="grid grid-cols-1 gap-3.5">
                {settings.whatsappTemplates && Object.keys(settings.whatsappTemplates).map((key) => {
                   const template = settings.whatsappTemplates[key as keyof typeof settings.whatsappTemplates];
                   return (
                     <div key={key} className="bg-[#FAF7F2] rounded-[8px] p-4 border border-[#E6DDD0] space-y-3">
                        <div className="flex items-center justify-between">
                           <span className="text-xs font-semibold text-[#15231C] capitalize">{key.replace(/_/g, ' ')}</span>
                           <label className="flex items-center gap-2 cursor-pointer">
                              <input 
                                type="checkbox" 
                                checked={template?.enabled}
                                onChange={e => {
                                   const next = { ...settings };
                                   next.whatsappTemplates[key as keyof typeof settings.whatsappTemplates].enabled = e.target.checked;
                                   setSettings(next);
                                }}
                                className="sr-only peer"
                              />
                              <div className="w-9 h-5 bg-[#E6DDD0] peer-checked:bg-[#163326] rounded-full relative transition-colors after:content-[''] after:absolute after:h-4 after:w-4 after:bg-white after:rounded-full after:top-0.5 after:left-0.5 peer-checked:after:left-4.5 after:transition-all"></div>
                           </label>
                        </div>
                        <textarea 
                           rows={3}
                           value={template?.message}
                           onChange={e => {
                              const next = { ...settings };
                              next.whatsappTemplates[key as keyof typeof settings.whatsappTemplates].message = e.target.value;
                              setSettings(next);
                           }}
                           className="w-full bg-white rounded-[8px] border border-[#E6DDD0] p-3 text-sm text-[#15231C] focus:border-[#163326] transition-colors focus:outline-none" 
                        />
                     </div>
                   )
                })}
              </div>
           </div>
        </section>

        <EmailTemplateEditor
          settings={settings}
          onChange={(nextTemplates) =>
            setSettings((prev) => (prev ? { ...prev, templates: nextTemplates } : prev))
          }
          onSaveToDatabase={handleSaveTemplatesToDb}
          siteSettings={brandSettings}
          saving={isSaving}
        />

        <div className="flex justify-end pt-4 border-t border-[#E6DDD0]">
           <button 
             type="submit" 
             disabled={isSaving}
             className="inline-flex min-h-[42px] items-center justify-center gap-2 bg-[#163326] hover:bg-[#1E4433] text-white px-6 py-2.5 rounded-[8px] font-semibold text-sm transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
           >
             {isSaving ? <Icons.Loader2 className="animate-spin h-4 w-4" /> : <Icons.Save className="h-4 w-4" />}
             Save Communication Settings
           </button>
        </div>
      </form>

      {/* Real-time Email Trace & Diagnostic Console */}
      <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#EFE8DC]">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center text-[#163326]">
              <Icons.Terminal className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#15231C]">Email Trace &amp; Log Analyzer</h3>
              <p className="text-xs text-[#5A6760]">Investigate real-time email triggers, supplier alerts, and delivery status.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchDiagnosticLogs}
            disabled={logsLoading}
            className="inline-flex items-center gap-2 bg-[#FAF7F2] hover:bg-[#EFE8DC] text-[#15231C] px-4 py-2 rounded-[8px] font-semibold text-xs transition-colors border border-[#E6DDD0] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {logsLoading ? <Icons.Loader2 className="h-3.5 w-3.5 animate-spin text-[#5A6760]" /> : <Icons.RefreshCw className="h-3.5 w-3.5" />}
            Refresh Trace Logs
          </button>
        </div>

        {logsLoading && diagnosticLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-[#5A6760] gap-2.5">
            <Icons.Loader2 className="h-6 w-6 animate-spin text-[#163326]" />
            <p className="text-xs font-medium">Fetching live delivery records...</p>
          </div>
        ) : diagnosticLogs.length === 0 ? (
          <div className="bg-[#FAF7F2] rounded-[8px] p-8 text-center text-[#5A6760] border border-dashed border-[#D8CEC0]">
            <Icons.MailCheck className="h-8 w-8 mx-auto text-[#9AA39E] mb-2.5" />
            <p className="text-sm font-semibold text-[#15231C]">No dispatch history logged yet</p>
            <p className="text-xs text-[#5A6760] mt-1">Run "Send Test Email" above to populate delivery trace logs.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto border border-[#E6DDD0] rounded-[8px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#FAF7F2] text-[#5A6760] font-semibold border-b border-[#E6DDD0]">
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Trigger / Email Type</th>
                    <th className="px-4 py-3">Recipient (To)</th>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DC]">
                  {diagnosticLogs.map((log) => {
                    const isExpanded = expandedLogId === log.id;
                    const dateDisplay = log.createdAt?.seconds 
                      ? new Date(log.createdAt.seconds * 1000).toLocaleString() 
                      : (log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Just now');

                    return (
                      <>
                        <tr 
                          key={log.id} 
                          onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                          className="hover:bg-[#FAF7F2]/60 cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-3 font-mono text-[#5A6760] tabular-nums">{dateDisplay}</td>
                          <td className="px-4 py-3 font-medium text-[#15231C]">
                            <span className="font-mono bg-[#FAF7F2] border border-[#E6DDD0] px-2 py-0.5 rounded-[4px] text-[#15231C]">
                              {log.type}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[#5A6760] break-all max-w-[200px]">{log.to}</td>
                          <td className="px-4 py-3 font-mono text-[#5A6760] uppercase">{log.provider || 'N/A'}</td>
                          <td className="px-4 py-3">
                            {log.status === 'success' && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] text-xs font-semibold bg-[#E9F5EE] text-[#1F5E3B] border border-[#C4E2D0]">
                                Delivered
                              </span>
                            )}
                            {log.status === 'skipped' && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] text-xs font-semibold bg-[#FFF8EE] text-[#8E4F10] border border-[#F3D7B3]">
                                Skipped
                              </span>
                            )}
                            {log.status === 'failed' && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] text-xs font-semibold bg-[#FDF2F2] text-[#9E3B33] border border-[#F2D5D3]">
                                Failed
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              className="text-[#163326] font-semibold text-xs hover:underline"
                            >
                              {isExpanded ? 'Collapse' : 'Inspect'}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[#FAF7F2]/70">
                            <td colSpan={6} className="p-5 border-b border-[#E6DDD0]">
                              <div className="bg-[#15231C] text-[#FAF7F2] p-5 rounded-[8px] font-mono text-xs space-y-3 max-w-full overflow-x-auto relative leading-relaxed">
                                <span className="absolute top-3.5 right-4 text-[11px] text-[#9AA39E] border border-white/15 px-2 py-0.5 rounded-[4px]">
                                  ID: {log.id}
                                </span>
                                <div>
                                  <p className="text-[#9AA39E] text-[11px]">Subject Line</p>
                                  <p className="text-white font-semibold">{log.subject || 'N/A'}</p>
                                </div>
                                {log.bookingId && (
                                  <div>
                                    <p className="text-[#9AA39E] text-[11px]">Booking Reference</p>
                                    <p className="text-[#E6B87A] font-semibold">#{log.bookingId.toUpperCase()}</p>
                                  </div>
                                )}
                                {log.reason && (
                                  <div>
                                    <p className="text-[#9AA39E] text-[11px]">Decision Reason</p>
                                    <p className={`${log.status === 'failed' ? 'text-rose-300' : 'text-amber-300'} font-semibold`}>
                                      {log.reason}
                                    </p>
                                  </div>
                                )}
                                {log.errorDetails && (
                                  <div>
                                    <p className="text-rose-300 text-[11px] mb-1">Stack Trace / Details</p>
                                    <pre className="bg-black/40 p-3.5 border border-rose-500/20 rounded-[6px] text-rose-200 font-mono text-[11px] leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto">
                                      {log.errorDetails}
                                    </pre>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-[#5A6760]">
              Showing the latest 25 delivery trace attempts. Click any row to inspect payload details.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

const PartnerListing = ({ 
  type, 
  users, 
  onSelect,
  onDelete,
  onViewTours,
  allTours = [],
  resetForm,
  setFormData,
  formData,
  setActiveMenu
}: { 
  type: 'supplier' | 'agent', 
  users: UserProfile[], 
  onSelect: (user: UserProfile) => void,
  onDelete: (user: UserProfile) => void,
  onViewTours?: (user: UserProfile) => void,
  allTours?: Tour[],
  resetForm: () => void,
  setFormData: (f: any) => void,
  formData: any,
  setActiveMenu: (m: any) => void
}) => {
  const filteredUsers = users.filter(u => u.role === type);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-[#15231C] tracking-tight">
          {type === 'supplier' ? 'Official Suppliers' : 'Travel Agents'}
        </h2>
        <p className="text-sm text-[#5A6760] mt-1">
          {type === 'supplier' ? 'Manage your product providers and their tour inventory.' : 'Manage affiliated agents and their booking performance.'}
        </p>
      </div>

      <div className="bg-white rounded-[10px] border border-[#E6DDD0] shadow-sm overflow-hidden">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-[#FAF7F2] border-b border-[#E6DDD0]">
              <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">Name / Company</th>
              <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">Contact Info</th>
              {type === 'supplier' && (
                <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">Tours</th>
              )}
              <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">
                {type === 'supplier' ? 'Commission Rate' : 'Agent Discount'}
              </th>
              <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760] text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0E9DE]">
            {filteredUsers.map(u => (
              <tr key={u.uid} className="hover:bg-[#FAF7F2]/60 transition-colors">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <img src={u.photoURL} className="h-10 w-10 rounded-full border border-[#E6DDD0]" referrerPolicy="no-referrer" />
                    <div>
                      <p className="text-sm font-semibold text-[#15231C]">{u.displayName}</p>
                      <p className="text-xs text-[#5A6760]">{u.companyName || 'Individual'}</p>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4">
                  <p className="text-xs font-medium text-[#15231C]">{u.email}</p>
                  <p className="text-xs text-[#5A6760]">{u.phoneNumber || 'No Phone'}</p>
                </td>
                {type === 'supplier' && (
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1 max-w-xs">
                      {allTours.filter(t => t.supplierId === u.uid).map(t => (
                        <button
                          key={t.id}
                          onClick={() => window.open(`/tours/${t.slug}`, '_blank', 'noopener,noreferrer')}
                          className="bg-gray-100 text-[9px] font-black uppercase text-gray-500 px-2 py-1 rounded-md hover:bg-primary/10 hover:text-primary transition-all whitespace-nowrap"
                          title={t.title}
                        >
                          {t.title}
                        </button>
                      ))}
                      {allTours.filter(t => t.supplierId === u.uid).length === 0 && (
                        <div className="flex flex-col items-center justify-center p-2 bg-gray-50 rounded-lg border border-dashed border-gray-200">
                          <span className="text-[10px] font-black text-gray-400 uppercase tracking-tight">No Tours Assigned</span>
                          <button 
                            onClick={() => {
                              resetForm();
                              setFormData({ ...formData, supplierId: u.uid, supplierName: u.companyName || u.displayName });
                              setActiveMenu('tours');
                            }}
                            className="text-[9px] font-bold text-primary hover:underline mt-1"
                          >
                            + Create First Tour
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                )}
                <td className="px-6 py-4">
                  <span className="text-sm font-black text-primary">
                    {type === 'supplier' ? `${u.commissionRate || 10}%` : `${u.discountRate || 0}%`}
                  </span>
                </td>
                <td className="px-6 py-4 text-right">
                  <div className="flex justify-end gap-2">
                    <button 
                      onClick={() => onSelect(u)}
                      className="bg-primary/10 text-primary hover:bg-primary hover:text-white px-4 py-2 rounded-lg text-xs font-semibold transition-all"
                    >
                      View Details
                    </button>
                    {type === 'supplier' && onViewTours && (
                      <button 
                        onClick={() => onViewTours(u)}
                        className="bg-[#FAF7F2] text-primary hover:bg-primary hover:text-white px-4 py-2 rounded-lg text-xs font-semibold transition-all"
                      >
                        Tours
                      </button>
                    )}
                    <button 
                      onClick={() => onDelete(u)}
                      className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                      title="Delete Partner"
                    >
                      <Icons.Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredUsers.length === 0 && (
              <tr>
                <td colSpan={4} className="px-6 py-12 text-center text-gray-400 font-bold uppercase text-xs tracking-widest">
                  No {type}s found in the system.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default function Admin() {
  const navigate = useNavigate();
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);

  // Client-side image WebP conversion tracker UI notifications
  const [optToast, setOptToast] = useState<{
    originalName: string;
    originalSizeKb: number;
    optimizedSizeKb: number;
    percentSaved: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    const handleOptimized = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail) {
        setOptToast(customEvent.detail);
        // Auto-dismiss after 7 seconds
        setTimeout(() => {
          setOptToast(prev => {
            if (prev?.originalName === customEvent.detail.originalName) {
              return null;
            }
            return prev;
          });
        }, 7000);
      }
    };

    window.addEventListener('image-optimized', handleOptimized);
    return () => {
      window.removeEventListener('image-optimized', handleOptimized);
    };
  }, []);
  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate('/login');
    } catch (error) {
      console.error('Error signing out:', error);
      alert('Failed to log out. Please try again.');
    }
  };

  const handleDeleteUser = async (user: UserProfile) => {
    if (isSuperAdminUser(user)) {
      alert("For security reasons, Superadmin accounts cannot be deleted directly from the dashboard.");
      return;
    }

    const confirmation = window.confirm(
      `Are you sure you want to delete ${user.displayName || user.email}?\n\n` +
      `This will permanently remove their profile, settings, and partner associations. This action cannot be undone.`
    );

    if (!confirmation) return;

    try {
      await deleteDoc(doc(db, 'users', user.uid));
      alert("User profile deleted successfully.");
    } catch (error) {
      console.error("Error deleting user", error);
      alert("Failed to delete user profile. They may have active associations.");
    }
  };

  const [tours, setTours] = useState<Tour[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tourTypes, setTourTypes] = useState<TourType[]>([]);
  const [locations, setLocations] = useState<LocationMeta[]>([]);
  const [labels, setLabels] = useState<TourLabel[]>([]);
  const [globalAddOns, setGlobalAddOns] = useState<AddOn[]>([]);
  const [globalTransports, setGlobalTransports] = useState<TransportOption[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);

  // Reusable Platform-wide Media Gallery Picker state
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [galleryItems, setGalleryItems] = useState<
    Array<{
      url: string;
      label: string;
      category: 'uploaded' | 'tours' | 'blog' | 'other';
      timestamp: number;
    }>
  >([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [uploadingInGallery, setUploadingInGallery] = useState(false);
  const [gallerySelected, setGallerySelected] = useState<string[]>([]);
  const [isMultiSelect, setIsMultiSelect] = useState(false);
  const [galleryCallback, setGalleryCallback] = useState<((urls: string[]) => void) | null>(null);
  const [gallerySearch, setGallerySearch] = useState('');
  const [galleryFilterTab, setGalleryFilterTab] = useState<'all' | 'uploaded' | 'tours' | 'blog' | 'other'>('all');

  const openMediaGallery = async (callback: (urls: string[]) => void, multiSelect = false) => {
    setGalleryCallback(() => callback);
    setIsMultiSelect(multiSelect);
    setGallerySelected([]);
    setGallerySearch('');
    setGalleryFilterTab('all');
    setIsGalleryOpen(true);
    setLoadingGallery(true);

    try {
      const byUrl = new Map<
        string,
        {
          url: string;
          label: string;
          category: 'uploaded' | 'tours' | 'blog' | 'other';
          timestamp: number;
        }
      >();

      const isValidMediaUrl = (url?: string): url is string =>
        typeof url === 'string' &&
        Boolean(url.trim()) &&
        (url.startsWith('http://') ||
          url.startsWith('https://') ||
          url.startsWith('supabase://uploads/') ||
          url.startsWith('firestore://uploads/') ||
          url.startsWith('/'));

      const addItem = (
        rawUrl: string | undefined,
        label: string,
        category: 'uploaded' | 'tours' | 'blog' | 'other',
        timestamp = 0
      ) => {
        const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
        if (!isValidMediaUrl(url)) return;
        const existing = byUrl.get(url);
        if (!existing) {
          byUrl.set(url, { url, label: label || '', category, timestamp });
        } else {
          byUrl.set(url, {
            url,
            label: existing.label || label || '',
            category: existing.category === 'uploaded' ? 'uploaded' : category,
            timestamp: Math.max(existing.timestamp, timestamp),
          });
        }
      };

      const extractHtmlImages = (html?: string): string[] => {
        if (!html || typeof html !== 'string') return [];
        const matches: string[] = [];
        const regex = /<img[^>]+src=["']([^"']+)["']/gi;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(html)) !== null) {
          if (m[1]) matches.push(m[1]);
        }
        return matches;
      };

      const toTimestampMs = (val: any): number => {
        if (!val) return 0;
        if (typeof val === 'number') return val;
        if (typeof val === 'string') {
          const parsed = Date.parse(val);
          return Number.isFinite(parsed) ? parsed : 0;
        }
        if (typeof val?.toMillis === 'function') return val.toMillis();
        if (typeof val?.seconds === 'number') return val.seconds * 1000;
        return 0;
      };

      const scanTourObject = (t: any, fallbackTs = 0) => {
        if (!t) return;
        const label = String(t.title || 'Tour image').trim();
        addItem(t.featuredImage, label, 'tours', fallbackTs);
        if (Array.isArray(t.gallery)) {
          t.gallery.forEach((url: string) => addItem(url, label, 'tours', fallbackTs));
        }
        if (Array.isArray(t.itinerary)) {
          t.itinerary.forEach((day: any) => {
            addItem(day?.image, day?.title || label, 'tours', fallbackTs);
            if (typeof day?.pickup === 'object' && day?.pickup?.image) {
              addItem(day.pickup.image, label, 'tours', fallbackTs);
            }
          });
        }
        if (Array.isArray(t.packages)) {
          t.packages.forEach((pkg: any) => {
            if (Array.isArray(pkg?.itinerary)) {
              pkg.itinerary.forEach((step: any) => {
                addItem(step?.image, step?.title || pkg?.name || label, 'tours', fallbackTs);
              });
            }
          });
        }
        if (Array.isArray(t.whatToExpect)) {
          t.whatToExpect.forEach((w: any) => {
            addItem(w?.image, w?.title || label, 'tours', fallbackTs);
          });
        }
        if (Array.isArray(t.customAddOns)) {
          t.customAddOns.forEach((a: any) => {
            addItem(a?.image, a?.name || label, 'tours', fallbackTs);
          });
        }
        if (Array.isArray(t.addOns)) {
          t.addOns.forEach((a: any) => {
            addItem(a?.image, a?.name || label, 'tours', fallbackTs);
          });
        }
        addItem(t.seo?.ogImage, label, 'tours', fallbackTs);
        extractHtmlImages(t.description).forEach((url) => addItem(url, label, 'tours', fallbackTs));
      };

      // 1. Freshly uploaded images from this session (always right at the top!)
      getRecentUploadedMedia().forEach((item) => {
        addItem(item.url, item.name || 'Uploaded image', 'uploaded', item.createdAtMs);
      });

      // 2. Scan Supabase `uploads` Media Library table (Cloudinary URLs, Storage URLs, and inline DB uploads)
      try {
        const uploadsSnap = await getDocs(collection(db, 'uploads'));
        uploadsSnap.docs.forEach((uploadDoc) => {
          const data: any = uploadDoc.data() || {};
          const ts = toTimestampMs(data.createdAt) || toTimestampMs(data.updatedAt) || 1;
          const label = String(data.name || data.profile || 'Uploaded image').trim();
          if (typeof data.url === 'string' && isValidMediaUrl(data.url)) {
            addItem(data.url, label, 'uploaded', ts);
          } else if (data.dataUrl) {
            addItem(`supabase://uploads/${uploadDoc.id}`, label, 'uploaded', ts);
          }
        });
      } catch (uploadScanErr) {
        console.warn('Could not scan uploads collection:', uploadScanErr);
      }

      // 3. Scan in-memory Tours & active Tour Editor formData
      tours.forEach((t) => scanTourObject(t, toTimestampMs((t as any).updatedAt || (t as any).createdAt)));
      if (formData) scanTourObject(formData, Date.now() - 1000);

      // 4. Scan Blog Posts (featured, gallery, OG, and inline HTML content images)
      try {
        const postsSnap = await getDocs(collection(db, 'posts'));
        postsSnap.docs.forEach((postDoc) => {
          const data: any = postDoc.data() || {};
          const label = String(data.title || 'Blog post').trim();
          const ts = toTimestampMs(data.updatedAt || data.createdAt || data.publishedAt);
          addItem(data.featuredImage, label, 'blog', ts);
          if (Array.isArray(data.gallery)) {
            data.gallery.forEach((url: string) => addItem(url, label, 'blog', ts));
          }
          addItem(data.seo?.ogImage, label, 'blog', ts);
          extractHtmlImages(data.content).forEach((url) => addItem(url, label, 'blog', ts));
        });
      } catch (postsErr) {
        console.warn('Could not scan posts collection:', postsErr);
      }

      // 5. Scan Global Add-Ons & Site Settings images
      if (Array.isArray(globalAddOns)) {
        globalAddOns.forEach((a: any) => addItem(a?.image, a?.name || 'Add-On', 'other', 0));
      }
      if (siteSettings) {
        addItem(siteSettings.logoURL, 'Brand Logo', 'other', 0);
        addItem(siteSettings.ogImage, 'Site OG Image', 'other', 0);
        addItem(siteSettings.companyProfile?.aboutHeroImage, 'About Hero', 'other', 0);
        if (Array.isArray(siteSettings.heroSlides)) {
          siteSettings.heroSlides.forEach((s: any) => {
            addItem(s?.image || s?.imageUrl, s?.title || 'Hero Slide', 'other', 0);
          });
        }
      }

      const sorted = Array.from(byUrl.values()).sort((a, b) => {
        if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
        if (a.category === 'uploaded' && b.category !== 'uploaded') return -1;
        if (b.category === 'uploaded' && a.category !== 'uploaded') return 1;
        return 0;
      });
      setGalleryItems(sorted);
    } catch (err) {
      console.error('Error building media gallery list:', err);
    } finally {
      setLoadingGallery(false);
    }
  };

  const handleUploadInsideGallery = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingInGallery(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const url = await uploadImage(file, 'gallery');
        uploadedUrls.push(url);
        setGalleryItems((prev) => {
          const withoutDup = prev.filter((item) => item.url !== url);
          return [
            {
              url,
              label: file.name || 'Uploaded image',
              category: 'uploaded',
              timestamp: Date.now(),
            },
            ...withoutDup,
          ];
        });
      }
      if (uploadedUrls.length > 0) {
        if (isMultiSelect) {
          setGallerySelected((prev) => Array.from(new Set([...uploadedUrls, ...prev])));
        } else {
          setGallerySelected([uploadedUrls[0]]);
        }
      }
    } catch (err: any) {
      console.error('Gallery direct upload failed:', err);
    } finally {
      setUploadingInGallery(false);
    }
  };

  const filteredGalleryItems = useMemo(() => {
    let result = galleryItems;

    if (galleryFilterTab !== 'all') {
      result = result.filter((item) => item.category === galleryFilterTab);
    }

    if (gallerySearch.trim()) {
      const q = gallerySearch.toLowerCase().trim();
      result = result.filter(
        (item) =>
          item.url.toLowerCase().includes(q) ||
          item.label.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
      );
    }

    return result;
  }, [galleryItems, galleryFilterTab, gallerySearch]);

  const handleToggleSelectImage = (url: string) => {
    if (isMultiSelect) {
      if (gallerySelected.includes(url)) {
        setGallerySelected(prev => prev.filter(u => u !== url));
      } else {
        setGallerySelected(prev => [...prev, url]);
      }
    } else {
      setGallerySelected([url]);
    }
  };

  const handleConfirmPickImages = () => {
    if (galleryCallback && gallerySelected.length > 0) {
      galleryCallback(gallerySelected);
    }
    setIsGalleryOpen(false);
  };

  const CompanyProfile = ({ userData, isAdminEdit = false }: { userData: UserProfile, isAdminEdit?: boolean }) => {
    const [profile, setProfile] = useState<UserProfile>(userData);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
      setProfile(userData);
    }, [userData]);

    const handleSave = async (e: React.FormEvent) => {
      e.preventDefault();
      setSaving(true);
      try {
        await updateDoc(doc(db, 'users', profile.uid), {
          companyName: profile.companyName || '',
          publicEmail: profile.publicEmail || '',
          phoneNumber: profile.phoneNumber || '',
          website: profile.website || '',
          instagramUrl: profile.instagramUrl || '',
          facebookUrl: profile.facebookUrl || '',
          twitterUrl: profile.twitterUrl || '',
          tiktokUrl: profile.tiktokUrl || '',
          updatedAt: serverTimestamp()
        });
        alert("Success: Profile updated!");
        if (isAdminEdit && !profile.uid.includes(currentUserProfile?.uid || '')) {
           // If admin is editing a partner, we might want to refresh the selectedPartner
           setSelectedPartner({...profile});
        }
      } catch (err) {
        console.error(err);
        alert("Error: Failed to update profile.");
      } finally {
        setSaving(false);
      }
    };

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-semibold text-[#15231C] tracking-tight">Edit Profile Information</h2>
          <p className="text-sm text-[#5A6760] mt-1">Public brand details and direct contact channels.</p>
        </div>

        <form onSubmit={handleSave} className="space-y-6">
          <div className="bg-white rounded-[10px] border border-[#E6DDD0] shadow-sm p-6 md:p-8 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Display Name</label>
                <div className="px-3.5 py-2.5 bg-[#FAF7F2] rounded-[8px] text-sm font-medium text-[#5A6760] border border-[#E6DDD0]">
                  {profile.displayName}
                </div>
                <p className="text-xs text-[#85928B]">Primary name is managed by system</p>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Email Address</label>
                <div className="px-3.5 py-2.5 bg-[#FAF7F2] rounded-[8px] text-sm font-medium text-[#5A6760] border border-[#E6DDD0]">
                  {profile.email}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Company / Brand Name</label>
                <input
                  type="text"
                  value={profile.companyName || ''}
                  onChange={e => setProfile({...profile, companyName: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] focus:border-[#163326] focus:bg-white rounded-[8px] py-2.5 px-3.5 text-sm font-medium text-[#15231C] transition-all focus:outline-none"
                  placeholder="Official Brand Name"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Public / Support Email</label>
                <input
                  type="email"
                  value={profile.publicEmail || ''}
                  onChange={e => setProfile({...profile, publicEmail: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] focus:border-[#163326] focus:bg-white rounded-[8px] py-2.5 px-3.5 text-sm font-medium text-[#15231C] transition-all focus:outline-none"
                  placeholder="contact@yourcompany.com"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">WhatsApp / Contact Phone</label>
                <input
                  type="text"
                  value={profile.phoneNumber || ''}
                  onChange={e => setProfile({...profile, phoneNumber: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] focus:border-[#163326] focus:bg-white rounded-[8px] py-2.5 px-3.5 text-sm font-medium text-[#15231C] transition-all focus:outline-none"
                  placeholder="+62 8..."
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Official Website</label>
                <input
                  type="url"
                  value={profile.website || ''}
                  onChange={e => setProfile({...profile, website: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] focus:border-[#163326] focus:bg-white rounded-[8px] py-2.5 px-3.5 text-sm font-medium text-[#15231C] transition-all focus:outline-none"
                  placeholder="https://www.yourwebsite.com"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Instagram</label>
                <input
                  type="text"
                  value={profile.instagramUrl || ''}
                  onChange={e => setProfile({...profile, instagramUrl: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] focus:border-[#163326] focus:bg-white rounded-[8px] py-2.5 px-3.5 text-sm font-medium text-[#15231C] transition-all focus:outline-none"
                  placeholder="@handle"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">Facebook</label>
                <input
                  type="url"
                  value={profile.facebookUrl || ''}
                  onChange={e => setProfile({...profile, facebookUrl: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] focus:border-[#163326] focus:bg-white rounded-[8px] py-2.5 px-3.5 text-sm font-medium text-[#15231C] transition-all focus:outline-none"
                  placeholder="URL"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760]">TikTok</label>
                <input
                  type="text"
                  value={profile.tiktokUrl || ''}
                  onChange={e => setProfile({...profile, tiktokUrl: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] focus:border-[#163326] focus:bg-white rounded-[8px] py-2.5 px-3.5 text-sm font-medium text-[#15231C] transition-all focus:outline-none"
                  placeholder="@handle"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 bg-[#163326] text-white rounded-[8px] text-sm font-semibold hover:bg-[#1E4433] transition-all active:scale-[0.99] disabled:opacity-50"
            >
              {saving ? "Saving Changes..." : "Update Profile"}
            </button>
          </div>
        </form>
      </div>
    );
  };
  const [bookings, setBookings] = useState<Booking[]>([]);
  
  // Auto-complete bookings logic: Mark confirmed bookings as completed 1 day after the tour date
  useEffect(() => {
    if (!bookings.length || !currentUserProfile) return;

    // Only Admin can perform bulk auto-completes to avoid client-side update storms
    // But suppliers should also see their bookings auto-complete for their own view
    const now = new Date();
    
    // Find segments that are ready to be marked as completed
    const readyToComplete = bookings.filter(b => {
      if (b.status !== 'confirmed') return false;
      try {
        const tourDate = parseISO(b.date);
        const completionDate = addDays(tourDate, 1);
        return isBefore(completionDate, now);
      } catch (e) {
        return false;
      }
    });

    if (readyToComplete.length > 0) {
      readyToComplete.forEach(async (b) => {
        try {
          await updateDoc(doc(db, 'bookings', b.id), {
            status: 'completed',
            updatedAt: serverTimestamp()
          });
        } catch (error) {
          // Ignore errors if they happen due to permission issues or concurrent updates
        }
      });
    }
  }, [bookings, currentUserProfile]);

  useDashboardFont();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [urgencyPoints, setUrgencyPoints] = useState<UrgencyPoint[]>([]);
  
  const [activeMenu, setActiveMenu] = useState<MenuId>('dashboard');
  const [expandedMenu, setExpandedMenu] = useState<string | null>('tours');
  const [tourSupplierFilter, setTourSupplierFilter] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('basic');
  const [tourEditorMode, setTourEditorMode] = useState<'quick' | 'full' | 'ai-json'>('quick');
  const [aiJsonSourceTour, setAiJsonSourceTour] = useState<Partial<Tour> | null>(null);
  const [aiJsonSourceMode, setAiJsonSourceMode] = useState<'clone' | 'edit-current'>('clone');
  const [aiPreviewBanner, setAiPreviewBanner] = useState<{
    mode: 'clone' | 'edit-current' | 'new';
    sourceTitle?: string;
  } | null>(null);
  const [aiModalError, setAiModalError] = useState<string | null>(null);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [showAdvancedBasic, setShowAdvancedBasic] = useState(false);
  const [showCustomZoneInput, setShowCustomZoneInput] = useState(false);
  const [showWhatToExpect, setShowWhatToExpect] = useState(false);
  const [isSavingTour, setIsSavingTour] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  // --- PROGRESSIVE WEB APP & NOTIFICATION STATES ---
  const [inAppNotifications, setInAppNotifications] = useState<{
    id: number;
    title: string;
    body: string;
    url: string;
    read: boolean;
    createdAt: Date;
  }[]>([]);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notificationPermissionGranted, setNotificationPermissionGranted] = useState(
    typeof window !== 'undefined' && typeof Notification !== 'undefined'
      ? Notification.permission === 'granted'
      : false
  );
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);

  const isInitialBookingsLoaded = useRef(false);
  const isInitialInquiriesLoaded = useRef(false);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsInstallable(true);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallApp = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    console.log(`PWA installment selection: ${outcome}`);
    setDeferredPrompt(null);
    setIsInstallable(false);
  };

  const requestNotificationPermission = async () => {
    if (!('Notification' in window)) {
      console.warn("Notifications are not supported in this browser.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermissionGranted(permission === 'granted');
      if (permission === 'granted') {
        triggerPWSNotification(
          "Alerts Enabled!",
          "Excellent! You will now receive high-priority desktop & mobile notifications for booking inquiries."
        );
      }
    } catch (err) {
      console.error("Error setting notification permission:", err);
    }
  };

  const triggerPWSNotification = (title: string, body: string, url: string = '/admin') => {
    // 1. Play alert chime
    try {
      const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-600.wav');
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch((err) => {
          console.warn("Audio chime autoplay postponed until click gesture:", err);
        });
      }
    } catch (err) {
      console.warn("Audio chime autoplay postponed until click gesture:", err);
    }

    // 2. Dispatch a system notification
    if (typeof window !== 'undefined' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready.then((reg) => {
          reg.showNotification(title, {
            body,
            vibrate: [200, 100, 200],
            data: { url }
          } as any);
        }).catch(() => {
          new Notification(title, { body });
        });
      } else {
        new Notification(title, { body });
      }
    }

    // 3. Keep in-app feed updated
    setInAppNotifications(prev => [
      { id: Date.now(), title, body, url, read: false, createdAt: new Date() },
      ...prev
    ]);
  };

  const [isUploading, setIsUploading] = useState(false);
  const [isAiBuilding, setIsAiBuilding] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [showAiModal, setShowAiModal] = useState(false);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [selectedCopySourceTourId, setSelectedCopySourceTourId] = useState('');
  const [copyPackages, setCopyPackages] = useState(true);
  const [copyInclusions, setCopyInclusions] = useState(true);
  const [copyFaqs, setCopyFaqs] = useState(true);
  const [copyImportantInfo, setCopyImportantInfo] = useState(true);
  const [copyHighlights, setCopyHighlights] = useState(false);
  const [copyItinerary, setCopyItinerary] = useState(false);
  const [aiGenMode, setAiGenMode] = useState<'complete' | 'partial'>('complete');
  const [commSettings, setCommSettings] = useState<CommunicationSettings | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);
  const [selectedPartner, setSelectedPartner] = useState<UserProfile | null>(null);
  
  // Shared Booking State for Detail Modal
  const [globalSelectedBooking, setGlobalSelectedBooking] = useState<Booking | null>(null);
  const [originalBooking, setOriginalBooking] = useState<Booking | null>(null);
  const [isBookingDetailOpen, setIsBookingDetailOpen] = useState(false);
  const [isEditingTrip, setIsEditingTrip] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [assignBooking, setAssignBooking] = useState<Booking | null>(null);
  const [allGuides, setAllGuides] = useState<Guide[]>([]);
  const [newNote, setNewNote] = useState('');
  const [loadingStates, setLoadingStates] = useState({
    updatingBooking: false,
    deletingBooking: false,
    addingNote: false,
    assigningGuide: false,
    statusUpdating: false,
    sendingWA: false,
  });

  const [formData, setFormData] = useState<Partial<Tour>>({
    title: '',
    slug: '',
    description: '',
    categoryId: '',
    tourTypeId: '',
    tourFormat: 'private',
    locationId: '',
    locationZone: '',
    location: '',
    duration: '',
    regularPrice: 0,
    discountPrice: 0,
    gallery: [],
    featuredImage: '',
    highlights: [],
    whatToExpect: [],
    inclusions: [],
    exclusions: [],
    itinerary: [],
    infoSections: [],
    languages: [],
    packages: [],
    addOnIds: [],
    customAddOns: [],
    addOns: [],
    transportIds: [],
    meetingPoint: '',
    labelIds: [],
    imageLabelId: '',
    belowTitleLabelId: '',
    priceLabelId: '',
    faqs: [],
    locationMapUrl: '',
    importantInfo: '',
    supplierId: '',
    supplierName: '',
    status: 'published'
  });

  const [highlightsText, setHighlightsText] = useState('');
  const [inclusionsText, setInclusionsText] = useState('');
  const [exclusionsText, setExclusionsText] = useState('');
  const [languagesText, setLanguagesText] = useState('');
  
  const handleAiGenerate = async () => {
    if (!aiPrompt.trim()) return;
    setIsAiBuilding(true);
    setAiModalError(null);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : undefined;
      const data = await generateTourData(aiPrompt, 'auto', idToken);
      if (aiGenMode === 'complete') {
        setFormData(prev => ({
          ...prev,
          title: data.title,
          description: data.description,
          duration: data.duration,
          highlights: data.highlights,
          inclusions: data.inclusions,
          exclusions: data.exclusions,
          itinerary: data.itinerary.map(item => ({
            day: item.day,
            title: item.title,
            description: item.description
          })),
          importantInfo: data.importantInfo || ''
        }));
      } else {
        // partial update: update tour copy and itinerary
        setFormData(prev => ({
          ...prev,
          description: data.description,
          highlights: data.highlights,
          inclusions: data.inclusions,
          exclusions: data.exclusions,
          itinerary: Array.isArray(data.itinerary) && data.itinerary.length > 0
            ? data.itinerary.map(item => ({
                day: item.day,
                title: item.title,
                description: item.description
              }))
            : prev.itinerary,
          importantInfo: data.importantInfo || prev.importantInfo || ''
        }));
      }
      setHighlightsText(data.highlights.join('\n'));
      setInclusionsText(data.inclusions.join('\n'));
      setExclusionsText(data.exclusions.join('\n'));
      setShowAiModal(false);
      setAiPrompt('');
      setAiPreviewBanner({ mode: editingId ? 'edit-current' : 'new' });
    } catch (error: any) {
      console.error("AI Generation Error:", error);
      setAiModalError(error?.message || "Failed to generate tour content. Please try again.");
    } finally {
      setIsAiBuilding(false);
    }
  };

  const handleFastCopyContent = () => {
    if (!selectedCopySourceTourId) {
      alert("Please select a source tour first.");
      return;
    }
    const sourceTour = tours.find(t => t.id === selectedCopySourceTourId);
    if (!sourceTour) {
      alert("Selected source tour not found.");
      return;
    }

    setFormData(prev => {
      const updated = { ...prev };
      
      if (copyPackages && sourceTour.packages) {
        const copiedPackages = sourceTour.packages.map(pkg => ({
          ...pkg,
          name: pkg.name || ""
        }));
        updated.packages = copiedPackages;
        const cheapest = getCheapestPackagePricing(copiedPackages, updated.bookingModel || sourceTour.bookingModel || 'tiered');
        if (cheapest.displayPrice > 0) {
          updated.regularPrice = cheapest.displayPrice;
          updated.discountPrice = cheapest.discountInfoPrice;
        }
      }
      
      if (copyInclusions) {
        updated.inclusions = [...(sourceTour.inclusions || [])];
        updated.exclusions = [...(sourceTour.exclusions || [])];
        setInclusionsText((sourceTour.inclusions || []).join('\n'));
        setExclusionsText((sourceTour.exclusions || []).join('\n'));
      }
      
      if (copyFaqs) {
        updated.faqs = sourceTour.faqs ? sourceTour.faqs.map(faq => ({ ...faq })) : [];
      }
      
      if (copyImportantInfo) {
        updated.importantInfo = sourceTour.importantInfo || '';
      }
      
      if (copyHighlights && sourceTour.highlights) {
        updated.highlights = [...(sourceTour.highlights || [])];
        setHighlightsText((sourceTour.highlights || []).join('\n'));
      }
      
      if (copyItinerary && sourceTour.itinerary) {
        updated.itinerary = sourceTour.itinerary ? sourceTour.itinerary.map(item => ({ ...item })) : [];
      }

      if (sourceTour.whatToExpect && sourceTour.whatToExpect.length > 0) {
        updated.whatToExpect = sourceTour.whatToExpect.map(item => ({ ...item }));
      }
      
      return updated;
    });

    setShowCopyModal(false);
    alert(`Successfully copied selected elements from "${sourceTour.title}"! Remember to save or publish the tour.`);
  };

  const [expandedPackages, setExpandedPackages] = useState<number[]>([]);
  const [expandedItinerary, setExpandedItinerary] = useState<number[]>([]);

  useEffect(() => {
    if (!editingId && formData.title) {
        const generatedSlug = formData.title
            .toLowerCase()
            .replace(/[^\w\s-]/g, '') // Remove non-alphanumeric except space and dash
            .replace(/\s+/g, '-') // Replace spaces with dashes
            .replace(/-+/g, '-') // Remove consecutive dashes
            .trim();
        setFormData(prev => ({ ...prev, slug: generatedSlug }));
    }
  }, [formData.title, editingId]);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (!user) {
        setIsAuthorized(false);
        navigate('/login');
        return;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        
        let userData = snap.data() as UserProfile | undefined;
        let userRole = userData?.role;
        const emailLower = (user.email || '').trim().toLowerCase();

        // 1. Check optional configured admin email & settings/access registry
        const configuredAdminEmail = (import.meta.env.VITE_ADMIN_EMAIL || '').trim().toLowerCase();
        let registryRole: 'superadmin' | 'admin' | null = null;
        if (configuredAdminEmail && emailLower === configuredAdminEmail) {
          registryRole = 'superadmin';
        } else if (emailLower) {
          try {
            const accessSnap = await getDoc(doc(db, 'settings', 'access'));
            if (accessSnap.exists()) {
              const accessData = accessSnap.data();
              const superList: string[] = accessData?.superadminEmails || [];
              const adminList: string[] = accessData?.adminEmails || [];
              if (superList.includes(emailLower)) {
                registryRole = 'superadmin';
              } else if (adminList.includes(emailLower)) {
                registryRole = 'admin';
              }
            }
          } catch (accessErr) {
            console.warn('Could not read settings/access registry:', accessErr);
          }
        }

        // 2. If user doc is missing or still 'customer', check if there is a pre-created profile by email
        if (emailLower && (!userRole || userRole === 'customer')) {
          try {
            let emailSnaps = await getDocs(query(collection(db, 'users'), where('email', '==', emailLower)));
            if (emailSnaps.empty && user.email && user.email !== emailLower) {
              emailSnaps = await getDocs(query(collection(db, 'users'), where('email', '==', user.email)));
            }
            const preCreated = emailSnaps.docs.find(
              (d) => d.id !== user.uid && d.data()?.role && d.data()?.role !== 'customer'
            );
            if (preCreated) {
              const preData = preCreated.data();
              const mergedProfile = {
                ...preData,
                uid: user.uid,
                email: emailLower,
                displayName: userData?.displayName || preData.displayName || user.displayName || emailLower,
                photoURL: userData?.photoURL || preData.photoURL || user.photoURL || '',
                role: preData.role,
                isSuperAdmin: preData.role === 'superadmin' || preData.isSuperAdmin === true,
                updatedAt: serverTimestamp(),
              };
              await setDoc(userRef, mergedProfile, { merge: true });
              if (preCreated.id.startsWith('u_') || preCreated.id.startsWith('user_')) {
                try {
                  await deleteDoc(doc(db, 'users', preCreated.id));
                } catch (delErr) {
                  console.warn('Could not delete temporary pre-created profile:', delErr);
                }
              }
              userRole = preData.role;
              userData = mergedProfile as UserProfile;
            }
          } catch (qErr) {
            console.warn('Could not check pre-created profile by email:', qErr);
          }
        }

        // 3. Apply registry upgrade if registry has higher privilege
        if (registryRole === 'superadmin' && userRole !== 'superadmin') {
          const profileData = {
            uid: user.uid,
            email: emailLower || user.email || '',
            displayName: userData?.displayName || user.displayName || 'Superadmin',
            role: 'superadmin' as const,
            isSuperAdmin: true,
            status: 'active' as const,
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, profileData, { merge: true });
          userRole = 'superadmin';
          userData = { ...(userData || {}), ...profileData } as UserProfile;
        } else if (registryRole === 'admin' && userRole !== 'superadmin' && userRole !== 'admin') {
          const profileData = {
            uid: user.uid,
            email: emailLower || user.email || '',
            displayName: userData?.displayName || user.displayName || 'Admin',
            role: 'admin' as const,
            status: 'active' as const,
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, profileData, { merge: true });
          userRole = 'admin';
          userData = { ...(userData || {}), ...profileData } as UserProfile;
        } else if (userData) {
          userData.uid = user.uid;
        }

        if (userRole === 'superadmin' || userRole === 'admin' || userRole === 'supplier' || userRole === 'agent') {
          setCurrentUserProfile(userData || null);
          setIsAuthorized(true);
        } else {
          console.warn("Unauthorized access attempt to dashboard", user.email);
          setIsAuthorized(false);
          alert("Unauthorized access. Dashboard privileges required.");
          navigate('/');
        }
      } catch (err) {
        console.error("Error verifying admin status:", err);
        setIsAuthorized(false);
        navigate('/');
      }
    });
    return unsubscribe;
  }, [navigate]);

  useEffect(() => {
    if (isAuthorized !== true || !currentUserProfile) return;
    
    const isSupplier = currentUserProfile.role === 'supplier';
    const isAgent = currentUserProfile.role === 'agent';

    // Tours Query
    let toursQuery;
    if (isSupplier) {
      toursQuery = query(collection(db, 'tours'), where('supplierId', '==', currentUserProfile.uid), orderBy('createdAt', 'desc'));
    } else if (isAgent) {
      toursQuery = query(collection(db, 'tours'), where('status', 'in', ['published', 'active']), orderBy('createdAt', 'desc'));
    } else {
      toursQuery = query(collection(db, 'tours'), orderBy('createdAt', 'desc'));
    }
    
    let unsubToursFallback: (() => void) | null = null;
    let unsubBookingsFallback: (() => void) | null = null;
    let unsubGuidesFallback: (() => void) | null = null;

    const unsubscribe = onSnapshot(toursQuery, (snapshot) => {
      setTours(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Tour)));
    }, (error) => {
      console.warn("Tours snapshot error:", error);
      if (error.code === 'permission-denied') {
        handleFirestoreError(error, OperationType.LIST, 'tours');
      }
      // Fallback to simpler query if composite index is missing
      if (isSupplier) {
        if (unsubToursFallback) unsubToursFallback();
        unsubToursFallback = onSnapshot(query(collection(db, 'tours'), where('supplierId', '==', currentUserProfile.uid)), (snap) => {
          setTours(snap.docs.map(d => ({ id: d.id, ...d.data() } as Tour)));
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'tours-fallback'));
      } else if (isAgent) {
        if (unsubToursFallback) unsubToursFallback();
        unsubToursFallback = onSnapshot(query(collection(db, 'tours'), where('status', 'in', ['published', 'active'])), (snap) => {
          setTours(snap.docs.map(d => ({ id: d.id, ...d.data() } as Tour)));
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'tours-fallback'));
      }
    });

    // Bookings Query
    let bookingsQuery;
    if (isSupplier) {
      bookingsQuery = query(collection(db, 'bookings'), where('supplierId', '==', currentUserProfile.uid), orderBy('date', 'asc'));
    } else if (isAgent) {
      bookingsQuery = query(collection(db, 'bookings'), where('userId', '==', currentUserProfile.uid), orderBy('date', 'asc'));
    } else {
      bookingsQuery = query(collection(db, 'bookings'), orderBy('date', 'asc'));
    }

    const unsubscribeBookings = onSnapshot(bookingsQuery, (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Booking));
      setBookings(data);

      if (isInitialBookingsLoaded.current) {
        snapshot.docChanges?.().forEach((change: any) => {
          if (change.type === 'added') {
            const booking = change.doc.data() as Booking;
            const tourTitle = booking.tourTitle || "Selected Tour Activity";
            const customerName = booking.customerData?.fullName || "A Customer";
            triggerPWSNotification(
              "New Booking Received!",
              `${customerName} just booked "${tourTitle}". Click to view details.`,
              '/admin'
            );
          }
        });
      } else {
        isInitialBookingsLoaded.current = true;
      }
    }, (error) => {
       console.warn("Bookings snapshot error:", error);
       if (isSupplier) {
         if (unsubBookingsFallback) unsubBookingsFallback();
         unsubBookingsFallback = onSnapshot(query(collection(db, 'bookings'), where('supplierId', '==', currentUserProfile.uid)), (snap) => {
            setBookings(snap.docs.map(d => ({ id: d.id, ...d.data() } as Booking)));
         }, (err) => console.warn('bookings-fallback error:', err));
       } else if (isAgent) {
         if (unsubBookingsFallback) unsubBookingsFallback();
         unsubBookingsFallback = onSnapshot(query(collection(db, 'bookings'), where('userId', '==', currentUserProfile.uid)), (snap) => {
            setBookings(snap.docs.map(d => ({ id: d.id, ...d.data() } as Booking)));
         }, (err) => console.warn('bookings-fallback error:', err));
       }
    });

    const unsubscribeCategories = onSnapshot(collection(db, 'categories'), (snapshot) => {
      setCategories(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Category)));
    }, (error) => console.warn('categories snapshot error:', error));

    const unsubscribeInquiries = onSnapshot(query(collection(db, 'inquiries'), orderBy('createdAt', 'desc')), (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Inquiry));
      setInquiries(data);

      if (isInitialInquiriesLoaded.current) {
        snapshot.docChanges?.().forEach((change: any) => {
          if (change.type === 'added') {
            const inquiry = change.doc.data() as Inquiry;
            const tourTitle = inquiry.planTitle || inquiry.summary || "Selected Tour Package";
            const customerName = inquiry.userName || "Interested traveler";
            triggerPWSNotification(
              "💬 New Trip Inquiry!",
              `${customerName} registered interest for "${tourTitle}". Click to open inquiries.`,
              '/admin'
            );
          }
        });
      } else {
        isInitialInquiriesLoaded.current = true;
      }
    }, (error) => console.warn('inquiries snapshot error:', error));

    const unsubscribeTypes = onSnapshot(collection(db, 'tourTypes'), (snapshot) => {
      setTourTypes(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as TourType)));
    }, (error) => console.warn('tourTypes snapshot error:', error));

    let unsubscribeUsers = () => {};
    let hasSyncedAccessRegistry = false;
    if (!isSupplier && !isAgent) {
      unsubscribeUsers = onSnapshot(collection(db, 'users'), (snapshot) => {
          const loadedUsers = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() } as UserProfile));
          setUsers(loadedUsers);

          if (!hasSyncedAccessRegistry && isAdminRole(currentUserProfile?.role)) {
            hasSyncedAccessRegistry = true;
            const superSet = new Set<string>();
            const adminSet = new Set<string>();
            loadedUsers.forEach((u) => {
              const em = (u.email || '').trim().toLowerCase();
              if (!em) return;
              if (u.role === 'superadmin' || u.isSuperAdmin) {
                superSet.add(em);
              } else if (u.role === 'admin') {
                adminSet.add(em);
              }
            });
            setDoc(
              doc(db, 'settings', 'access'),
              {
                superadminEmails: Array.from(superSet),
                adminEmails: Array.from(adminSet),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {});
          }
      }, (error) => console.warn('users snapshot error:', error));
    }

    const unsubscribeLocations = onSnapshot(collection(db, 'locationMeta'), (snapshot) => {
      setLocations(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as LocationMeta)));
    }, (error) => console.warn('locationMeta snapshot error:', error));

    const unsubscribeAddOns = onSnapshot(collection(db, 'globalAddOns'), (snapshot) => {
      setGlobalAddOns(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AddOn)));
    }, (error) => console.warn('globalAddOns snapshot error:', error));

    const unsubscribeTransports = onSnapshot(collection(db, 'globalTransports'), (snapshot) => {
      setGlobalTransports(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as TransportOption)));
    }, (error) => console.warn('globalTransports snapshot error:', error));

    const unsubscribeCoupons = onSnapshot(collection(db, 'coupons'), (snapshot) => {
      setCoupons(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Coupon)));
    }, (error) => console.warn('coupons snapshot error:', error));

    const unsubscribeUrgency = onSnapshot(collection(db, 'urgencyPoints'), (snapshot) => {
      setUrgencyPoints(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as UrgencyPoint)));
    }, (error) => console.warn('urgencyPoints snapshot error:', error));

    // Filter guides based on supplierId if the user is a supplier
    let guidesQuery;
    if (isSupplier) {
      guidesQuery = query(collection(db, 'guides'), where('supplierId', '==', currentUserProfile.uid), orderBy('name', 'asc'));
    } else {
      guidesQuery = query(collection(db, 'guides'), orderBy('name', 'asc'));
    }
    
    const unsubscribeGuides = onSnapshot(
      guidesQuery, 
      (snapshot) => {
        setAllGuides(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Guide)));
      },
      (error) => {
        console.warn("Guides global snapshot error:", error);
        // Fallback for missing indices
        if (isSupplier) {
          if (unsubGuidesFallback) unsubGuidesFallback();
          unsubGuidesFallback = onSnapshot(query(collection(db, 'guides'), where('supplierId', '==', currentUserProfile.uid)), (snap) => {
             setAllGuides(snap.docs.map(d => ({ id: d.id, ...d.data() } as Guide)));
          }, (err) => console.warn('guides-fallback snapshot error:', err));
        }
      }
    );

    const unsubscribeLabels = onSnapshot(collection(db, 'tourLabels'), (snapshot) => {
      setLabels(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as TourLabel)));
    }, (error) => console.warn('tourLabels snapshot error:', error));

    const unsubscribeComm = onSnapshot(doc(db, 'communicationSettings', 'global'), (snap) => {
      if (snap.exists()) {
        setCommSettings(snap.data() as CommunicationSettings);
      }
    }, (error) => console.warn('communicationSettings snapshot error:', error));

    const unsubscribeSiteSettings = onSnapshot(doc(db, 'settings', 'general'), (snap) => {
      if (snap.exists()) {
        setSiteSettings(snap.data() as SiteSettings);
      }
    }, (error) => console.warn('settings/general snapshot error:', error));

    return () => {
      unsubscribe();
      if (unsubToursFallback) unsubToursFallback();
      if (unsubBookingsFallback) unsubBookingsFallback();
      if (unsubGuidesFallback) unsubGuidesFallback();
      unsubscribeCategories();
      unsubscribeInquiries();
      unsubscribeTypes();
      unsubscribeLocations();
      unsubscribeAddOns();
      unsubscribeTransports();
      unsubscribeCoupons();
      unsubscribeUrgency();
      unsubscribeBookings();
      unsubscribeGuides();
      unsubscribeLabels();
      unsubscribeComm();
      unsubscribeSiteSettings();
      unsubscribeUsers();
    };
  }, [isAuthorized]);

  // Auto-recalculate Price for Admin Manual Updates
  useEffect(() => {
    if (!isEditingTrip || !globalSelectedBooking || tours.length === 0) return;

    const tour = tours.find(t => t.id === globalSelectedBooking.tourId);
    if (!tour) return;

    const pkg = tour.packages.find(p => p.name === globalSelectedBooking.packageName);
    if (!pkg) return;

    let packageTotal = 0;
    let stBreakdown: ReturnType<typeof calculateSingleTandemBreakdown> | null = null;

    if (isSingleTandemBooking(globalSelectedBooking) && globalSelectedBooking.rideOptions) {
      stBreakdown = calculateSingleTandemBreakdown(
        pkg.singleTandem || {
          singleEnabled: true,
          singlePrice: globalSelectedBooking.rideOptions.singlePrice || 0,
          tandemEnabled: true,
          tandemPrice: globalSelectedBooking.rideOptions.tandemPrice || 0,
        },
        globalSelectedBooking.rideOptions.singleCount || 0,
        globalSelectedBooking.rideOptions.tandemCount || 0
      );
      packageTotal = stBreakdown.total;
    } else {
      if (!pkg.tiers || pkg.tiers.length === 0) return;

      const adults = globalSelectedBooking.participants?.adults || 0;
      const children = globalSelectedBooking.participants?.children || 0;

      // Pricing Logic
      const adultTier = pkg.tiers.find(
        (t) => adults >= t.minParticipants && adults <= t.maxParticipants,
      ) || (adults < (pkg.tiers[0]?.minParticipants || 0) ? pkg.tiers[0] : pkg.tiers[pkg.tiers.length - 1]);
      
      const childTier = children > 0 
        ? (pkg.tiers.find((t) => children >= t.minParticipants && children <= t.maxParticipants) || 
           (children < (pkg.tiers[0]?.minParticipants || 0) ? pkg.tiers[0] : pkg.tiers[pkg.tiers.length - 1]))
        : adultTier;

      const adultRate = adultTier?.adultPrice || 0;
      const childRate = childTier?.childPrice || 0;
      
      packageTotal = (adultRate * adults) + (childRate * children);
    }
    
    // Add-ons total
    const addonsTotal = (globalSelectedBooking.selectedAddOns || []).reduce(
      (sum, addon) => sum + (addon.price * addon.quantity), 
      0
    );

    const newTotal = packageTotal + addonsTotal;

    const currentRide = globalSelectedBooking.rideOptions;
    const rideRatesChanged =
      stBreakdown !== null &&
      currentRide !== undefined &&
      (currentRide.singlePrice !== stBreakdown.appliedSingleRate ||
        currentRide.tandemPrice !== stBreakdown.appliedTandemRate ||
        (currentRide.tierLabel || '') !== (stBreakdown.matchedTierLabel || ''));

    // Only update if the price or matched tier rate has actually changed to avoid infinite loops
    if (newTotal !== globalSelectedBooking.totalAmount || rideRatesChanged) {
      setGlobalSelectedBooking(prev => {
        if (!prev) return null;
        if (stBreakdown && prev.rideOptions) {
          return {
            ...prev,
            totalAmount: newTotal,
            rideOptions: {
              ...prev.rideOptions,
              singlePrice: stBreakdown.appliedSingleRate,
              tandemPrice: stBreakdown.appliedTandemRate,
              ...(stBreakdown.matchedTierLabel ? { tierLabel: stBreakdown.matchedTierLabel } : {}),
            },
            pricingBreakdown: {
              adultRate: stBreakdown.appliedSingleRate,
              childRate: stBreakdown.appliedTandemRate,
              singleRate: stBreakdown.appliedSingleRate,
              tandemRate: stBreakdown.appliedTandemRate,
              packageTotal,
            },
          };
        }
        return { ...prev, totalAmount: newTotal };
      });
    }
  }, [
    isEditingTrip,
    globalSelectedBooking?.participants?.adults,
    globalSelectedBooking?.participants?.children,
    globalSelectedBooking?.rideOptions?.singleCount,
    globalSelectedBooking?.rideOptions?.tandemCount,
    globalSelectedBooking?.packageName,
    JSON.stringify(globalSelectedBooking?.selectedAddOns),
    globalSelectedBooking?.tourId,
    tours
  ]);

  const menuItems = useMemo(() => {
    const isSupplier = currentUserProfile?.role === 'supplier';
    const isAgent = currentUserProfile?.role === 'agent';
    
    interface MenuItem {
      id: string;
      label: string;
      icon?: any;
      hidden?: boolean;
      children?: { id: string; label: string; hidden?: boolean }[];
    }

    const items: MenuItem[] = [
      { 
        id: 'dashboard', 
        label: 'Dashboard', 
        icon: Layout,
      },
      { 
        id: 'overview', 
        label: 'Performance', 
        icon: LayoutGrid,
        hidden: isSupplier || isAgent,
        children: [
          { id: 'analytics', label: 'Analytics' },
          { id: 'google-analytics', label: 'Google Analytics' }
        ]
      },
      { 
        id: 'inventory', 
        label: 'Inventory', 
        icon: MapIcon,
        hidden: isAgent,
        children: [
          { id: 'all-tours', label: 'All Tours' },
          { id: 'tours', label: 'Add New Tour' },
          { id: 'live-inventory', label: 'Live Availability' },
          { id: 'categories', label: 'Categories', hidden: isSupplier },
          { id: 'locations', label: 'Location Zones', hidden: isSupplier },
          { id: 'labels', label: 'General Labels', hidden: isSupplier },
          { id: 'addons', label: 'Add Ons', hidden: isSupplier },
          { id: 'transports', label: 'Global Transports', hidden: isSupplier },
          { id: 'urgency-points', label: 'Urgency Features', hidden: isSupplier },
          { id: 'coupons', label: 'Coupons', hidden: isSupplier }
        ].filter(c => !c.hidden)
      },
      { 
        id: 'operations', 
        label: 'Operations', 
        icon: Briefcase,
        children: [
          { id: 'bookings', label: isAgent ? 'My Bookings' : 'Manage Bookings' },
          { id: 'import-bookings', label: 'Import Booking', hidden: isAgent || isSupplier },
          { 
            id: 'inquiries', 
            label: 'Inquiries', 
            hidden: isAgent || isSupplier,
            count: inquiries.filter(i => i.status === 'new').length || undefined 
          },
          { id: 'schedule', label: 'Calendar', hidden: isAgent },
          { id: 'reports', label: 'Booking Reports' }, // Added here
          { id: 'guides', label: 'Guides/Drivers', hidden: isAgent },
          { id: 'timeslots', label: 'Time Slots', hidden: isSupplier || isAgent }
        ].filter(c => !c.hidden)
      },
      {
        id: 'tickets',
        label: 'Support & Tickets',
        icon: LifeBuoy,
        hidden: isSupplier || isAgent
      },
      { 
        id: 'content', 
        label: 'Content', 
        icon: FileText,
        hidden: isSupplier || isAgent,
        children: [
          { id: 'blog', label: 'Travel Blog' },
          { id: 'ai-hub', label: 'AI Travel Hub' },
          { id: 'pages', label: 'Static Pages' },
          { id: 'reviews', label: 'Reviews' },
          { id: 'popups-manager', label: 'Popups' }
        ]
      },
      { 
        id: 'users-group', 
        label: 'Users', 
        icon: Users,
        hidden: isSupplier || isAgent,
        children: [
          { id: 'users', label: 'All Users' },
          { id: 'users-superadmins', label: 'Superadmins' },
          { id: 'users-admins', label: 'Administrators' },
          { id: 'users-suppliers', label: 'Suppliers' },
          { id: 'users-agents', label: 'Agents' },
          { id: 'users-customers', label: 'Customers' }
        ]
      },
      { 
        id: 'finance',
        label: 'Finance',
        icon: Wallet,
        children: [
          { id: 'payouts', label: 'Payouts' }
        ]
      },
      { 
        id: 'tools-group',
        label: 'Tools',
        icon: Icons.Wrench,
        hidden: isAgent,
        children: [
          { id: 'tour-json-generator', label: 'Tour JSON Generator' },
          { id: 'bulk-review-generator', label: 'Bulk AI Review Generator', hidden: isSupplier || isAgent },
          { id: 'r2-image-importer', label: 'Cloudinary Importer', hidden: isSupplier || isAgent }
        ].filter(c => !c.hidden)
      },
      { 
        id: 'settings-group', 
        label: 'Settings', 
        icon: Settings,
        children: [
          { id: 'company-profile', label: 'My Company Profile', hidden: !isSupplier && !isAgent },
          { id: 'payment-settings', label: 'Payments', hidden: isSupplier || isAgent },
          { id: 'communication', label: 'Communication', hidden: isSupplier || isAgent },
          { id: 'access-roles', label: 'User Roles', hidden: isSupplier || isAgent },
          { id: 'general-settings', label: 'General', hidden: isSupplier || isAgent },
          { id: 'menu-builder', label: 'Menu Builder', hidden: isSupplier || isAgent },
          { id: 'sync-diagnostics', label: 'Sync & Cache Diagnostics', hidden: isSupplier || isAgent },
          { id: 'backup', label: 'Full Site Backup', hidden: isSupplier || isAgent }
        ].filter(c => !c.hidden)
      }
    ];

    return items.filter(i => !i.hidden);
  }, [currentUserProfile]);

  const activeMenuItemLabel = useMemo(() => {
    const top = menuItems.find(m => m.id === activeMenu);
    if (top) return top.label;
    const child = menuItems.flatMap(m => m.children || []).find(c => c.id === activeMenu);
    return child?.label || 'Admin Dashboard';
  }, [menuItems, activeMenu]);

  if (isAuthorized === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-4">
          <Icons.Loader2 className="h-12 w-12 text-primary animate-spin" />
          <p className="text-xs font-black text-gray-400 uppercase tracking-widest">Verifying Admin Access...</p>
        </div>
      </div>
    );
  }

  if (isAuthorized === false) {
    return null;
  }

  const handleAssignToGuide = async (booking: Booking, guide: Guide) => {
    if (currentUserProfile?.role === 'supplier' && guide.supplierId !== currentUserProfile.uid) {
        alert("Action restricted: You can only assign guides you have created.");
        return;
    }
    if (!booking) return;

    setLoadingStates(prev => ({ ...prev, assigningGuide: true }));
    try {
      const tourDoc = await getDoc(doc(db, 'tours', booking.tourId));
      const tour = tourDoc.exists() ? tourDoc.data() as Tour : null;
      
      let message = `*Tour Details Assignment*\n\n`;
      message += `Name of guest: ${booking.customerData.fullName}\n`;
      message += `No of guest: ${isSingleTandemBooking(booking) ? formatBookingGuestsSummary(booking) : `${booking.participants.adults} Adults, ${booking.participants.children} Children`}\n`;
      message += `Pick up address: ${booking.customerData.pickupAddress || 'N/A'}\n`;
      message += `Guest Whatsapp Number: ${booking.customerData.phone}\n`;
      message += `Tour date: ${booking.date}\n`;
      message += `Tours: ${booking.tourTitle}\n`;
      message += `Package Booked: ${booking.packageName}\n`;
      if (booking.packageSnapshot?.transferMode) {
        const modeText =
          booking.packageSnapshot.transferMode === 'meet_on_location'
            ? 'Meet on Location'
            : booking.packageSnapshot.transferMode === 'shared_transfer'
            ? 'Shared Transfer'
            : 'Private Pickup';
        message += `Logistics: ${modeText}${booking.packageSnapshot.ticketsIncluded === true ? ' · Tickets Included' : booking.packageSnapshot.ticketsIncluded === false ? ' · Tickets Pay on Site' : ''}\n`;
      }
      if (booking.selectedTransport && booking.selectedTransport.type !== 'meet') {
        message += `Vehicle Upgrade: ${booking.selectedTransport.name}\n`;
      }
      if (booking.selectedExtendedStops && booking.selectedExtendedStops.length > 0) {
        message += `\n*Extended Itinerary Stops:*\n`;
        booking.selectedExtendedStops.forEach((stop) => {
          message += `- ${stop.title}${stop.extraDuration ? ` (${stop.extraDuration})` : ''}\n`;
        });
      }

      if (booking.selectedAddOns && booking.selectedAddOns.length > 0) {
        message += `\n*Extras & Add-ons:*\n`;
        booking.selectedAddOns.forEach(addon => {
          message += `- ${addon.name} (x${addon.quantity})\n`;
        });
      }
      
      if (tour && tour.itinerary && tour.itinerary.length > 0) {
         message += `\n*Itinerary:*\n`;
         tour.itinerary.forEach(item => {
           message += `- ${item.title}\n`;
         });
      }

      const enrichedBookingForWhatsApp = {
        ...booking,
        assignedGuideId: guide.id,
        assignedGuideName: guide.name,
        assignedGuideWhatsapp: guide.whatsapp
      };

      // Send Automated WhatsApp via Whapi to Guide
      try {
        await sendCustomWhatsApp(guide.whatsapp, message, enrichedBookingForWhatsApp, true, false);
        console.log(`[WhatsApp] Auto-sent assignment to guide with Manifest PDF: ${guide.name}`);
      } catch (waErr) {
        console.error('[WhatsApp] Failed to auto-send to guide:', waErr);
      }

      // Send Automated WhatsApp via Whapi to Customer
      try {
        const commSettingsSnap = await getDoc(doc(db, 'communicationSettings', 'global'));
        const commSettings = commSettingsSnap.exists() ? commSettingsSnap.data() as CommunicationSettings : null;
        
        let customerMsg = `*Guide Assigned*\n\nHello ${booking.customerData.fullName}, we have assigned a guide for your tour "${booking.tourTitle}" on ${booking.date}.\n\n*Your Guide:* ${guide.name}\n*Guide WhatsApp:* ${guide.whatsapp}\n\nOur guide will contact you soon for pickup details. Enjoy your trip!`;
        
        if (commSettings?.whatsappTemplates?.guide_assigned?.enabled) {
          const template = commSettings.whatsappTemplates.guide_assigned.message;
          customerMsg = generateBookingMessage(template, {
            ...booking,
            assignedGuideName: guide.name,
            assignedGuideWhatsapp: guide.whatsapp
          });
        }
        
        await sendCustomWhatsApp(booking.customerData.phone || '', customerMsg, enrichedBookingForWhatsApp, false, true);
        console.log(`[WhatsApp] Auto-sent notification to customer with Tour Voucher PDF: ${booking.customerData.fullName}`);
      } catch (waErr) {
        console.error('[WhatsApp] Failed to auto-send to customer:', waErr);
      }

      // Send Email Notification for Guide Assigned
      try {
        await sendBookingEmail('guide_assigned', {
          ...booking,
          assignedGuideName: guide.name,
          assignedGuideWhatsapp: guide.whatsapp
        });
      } catch (emailErr) {
        console.error('Failed to send guide assignment email:', emailErr);
      }

      // Update Booking with assigned guide
      const newLog: BookingLog = {
        timestamp: new Date().toISOString(),
        message: `Guide assigned: ${guide.name} (${guide.whatsapp})`,
        type: 'assignment',
        userName: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin'
      };

      await updateDoc(doc(db, 'bookings', booking.id), {
        assignedGuideId: guide.id,
        assignedGuideName: guide.name,
        assignedGuideWhatsapp: guide.whatsapp,
        updatedAt: serverTimestamp(),
        logs: [
          ...(booking.logs || []),
          newLog
        ]
      });
      setIsAssignOpen(false);
      setAssignBooking(null);
      alert("Success! Guide assigned and WhatsApp notifications sent via API.");
    } catch (error) {
      console.error(error);
      handleFirestoreError(error, 'update' as any, `bookings/${booking?.id}`);
    } finally {
      setLoadingStates(prev => ({ ...prev, assigningGuide: false }));
    }
  };

  const handlePrintManifest = (booking: Booking) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.opener = null;

    const primaryColor = safeHexColor(siteSettings?.primaryColor, '#10b981');
    const logoUrl = safeImageUrl(siteSettings?.logoURL);
    const siteName = siteSettings?.siteName || DEFAULT_BRAND_NAME;

    const manifestHtml = `
      <html>
        <head>
          <title>Tour Manifest - ${escapeHtml(booking.id.toUpperCase())}</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
            
            :root {
              --primary: ${primaryColor};
              --primary-light: ${primaryColor}15;
              --text-main: #1a1a1a;
              --text-muted: #64748b;
              --border-color: #f1f5f9;
            }

            body { 
              font-family: 'Plus Jakarta Sans', sans-serif; 
              color: var(--text-main); 
              line-height: 1.5; 
              padding: 0; 
              margin: 0; 
              background: #fff; 
            }

            .container { 
              max-width: 900px; 
              margin: 20px auto; 
              padding: 40px;
              border: 1px solid var(--border-color);
              border-radius: 24px;
            }

            .header { 
              display: flex; 
              justify-content: space-between; 
              align-items: flex-start; 
              margin-bottom: 40px; 
            }

            .logo-container { 
              display: flex; 
              flex-direction: column;
              gap: 8px;
            }
            
            .logo-img { height: 48px; width: auto; object-fit: contain; }
            .logo-placeholder { 
                background: var(--primary); 
                color: white; 
                padding: 10px 20px; 
                border-radius: 12px; 
                font-weight: 800; 
                font-size: 18px;
                display: block;
            }
            
            .booking-badge {
                background: var(--primary-light);
                color: var(--primary);
                padding: 6px 12px;
                border-radius: 100px;
                font-size: 11px;
                font-weight: 800;
                text-transform: uppercase;
                letter-spacing: 0.05em;
            }

            .manifest-title-area {
                margin-bottom: 40px;
            }
            .manifest-title-area h1 {
                font-size: 38px;
                font-weight: 800;
                margin: 0;
                letter-spacing: -0.04em;
                color: var(--text-main);
            }
            .manifest-title-area p {
                color: var(--text-muted);
                font-weight: 500;
                margin: 4px 0 0;
                font-size: 16px;
            }

            .main-grid {
                display: grid;
                grid-template-columns: 1.8fr 1.2fr;
                gap: 32px;
            }

            .section { margin-bottom: 24px; }
            .section-label {
                font-size: 10px;
                font-weight: 900;
                color: var(--text-muted);
                text-transform: uppercase;
                letter-spacing: 0.12em;
                margin-bottom: 12px;
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .section-label::after {
                content: '';
                flex: 1;
                height: 1px;
                background: var(--border-color);
            }

            .info-card {
                background: #fcfdfe;
                border: 1px solid var(--border-color);
                border-radius: 16px;
                padding: 20px;
            }

            .data-row {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 16px;
            }
            .data-item .label {
                font-size: 9px;
                font-weight: 700;
                color: var(--text-muted);
                text-transform: uppercase;
                margin-bottom: 2px;
                display: block;
            }
            .data-item .value {
                font-size: 13px;
                font-weight: 700;
                color: var(--text-main);
                display: block;
            }
            .data-item.full { grid-column: span 2; }

            .pax-summary {
                display: flex;
                gap: 12px;
                margin-top: 16px;
            }
            .pax-pill {
                background: #fff;
                border: 1px solid var(--border-color);
                border-radius: 12px;
                padding: 10px 16px;
                flex: 1;
                text-align: center;
            }
            .pax-pill .count {
                font-size: 18px;
                font-weight: 800;
                color: var(--primary);
                display: block;
            }
            .pax-pill .label {
                font-size: 9px;
                font-weight: 700;
                color: var(--text-muted);
                text-transform: uppercase;
            }

            .addon-box {
                border: 1px solid var(--border-color);
                border-radius: 16px;
                overflow: hidden;
            }
            .addon-line {
                display: flex;
                justify-content: space-between;
                padding: 10px 16px;
                background: #fff;
                border-bottom: 1px solid var(--border-color);
            }
            .addon-line:last-child { border-bottom: none; }
            .addon-name { font-weight: 600; font-size: 12px; }
            .addon-qty { font-weight: 800; color: var(--primary); }

            .notes-area {
                background: #fff9eb;
                border-radius: 16px;
                padding: 16px;
                color: #854d0e;
                font-size: 12px;
                font-weight: 600;
                border: 1px solid #fef3c7;
                line-height: 1.5;
            }

            .footer {
                margin-top: 40px;
                padding-top: 24px;
                border-top: 1px solid var(--border-color);
                display: flex;
                justify-content: space-between;
                font-size: 10px;
                color: var(--text-muted);
                font-weight: 600;
            }

            @media print {
              body { padding: 0; }
              .container {
                  margin: 0;
                  padding: 10px;
                  border: none;
                  max-width: 100%;
              }
              @page { margin: 1cm; }
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <div class="logo-container">
                ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" class="logo-img" alt="${escapeHtml(siteName)}" onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">` : ''}
                <span class="logo-placeholder" style="${logoUrl ? 'display:none;' : ''}">${escapeHtml(siteName.toUpperCase())}</span>
              </div>
              <div style="text-align: right;">
                <div class="booking-badge">#${escapeHtml(booking.id.toUpperCase())}</div>
                <div style="margin-top: 6px; font-size:11px; font-weight:700; color: var(--text-muted);">Booking Reference</div>
              </div>
            </div>

            <div class="manifest-title-area">
              <h1>Tour Manifest</h1>
              <p>Operational summary for on-ground field team</p>
            </div>

            <div class="main-grid">
              <div class="left-col">
                <div class="section">
                  <div class="section-label">General Information</div>
                  <div class="info-card">
                    <div class="data-row">
                      <div class="data-item full">
                        <span class="label">Tour / Activity Name</span>
                        <span class="value" style="font-size: 16px; color: var(--primary);">${escapeHtml(booking.tourTitle)}</span>
                      </div>
                      <div class="data-item">
                        <span class="label">Package Type</span>
                        <span class="value">${escapeHtml(booking.packageName)}</span>
                      </div>
                      <div class="data-item">
                        <span class="label">Trip Date</span>
                        <span class="value">${escapeHtml(booking.date)}</span>
                      </div>
                      <div class="data-item">
                        <span class="label">Meeting / Pickup</span>
                        <span class="value">${escapeHtml(booking.time || booking.timeSlot || 'TBA')}</span>
                      </div>
                      <div class="data-item">
                        <span class="label">Status</span>
                        <span class="value" style="text-transform: uppercase;">${escapeHtml(booking.status)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="section">
                  <div class="section-label">Participant Details</div>
                  <div class="info-card">
                    <div class="data-row">
                      <div class="data-item">
                        <span class="label">Guest Name</span>
                        <span class="value">${escapeHtml(booking.customerData.fullName)}</span>
                      </div>
                      <div class="data-item">
                        <span class="label">Nationality</span>
                        <span class="value">${escapeHtml(booking.customerData.nationality || 'N/A')}</span>
                      </div>
                      <div class="data-item">
                        <span class="label">Contact Number</span>
                        <span class="value">${escapeHtml(booking.customerData.phone)}</span>
                      </div>
                      <div class="data-item">
                        <span class="label">Email</span>
                        <span class="value">${escapeHtml(booking.customerData.email)}</span>
                      </div>
                    </div>
                    
                    <div class="pax-summary">
                      ${isSingleTandemBooking(booking) ? `
                      <div class="pax-pill">
                        <span class="count">${escapeHtml(booking.rideOptions?.singleCount || 0)}</span>
                        <span class="label">${escapeHtml(booking.rideOptions?.singleLabel || 'Single')}</span>
                      </div>
                      <div class="pax-pill">
                        <span class="count">${escapeHtml(booking.rideOptions?.tandemCount || 0)}</span>
                        <span class="label">${escapeHtml(booking.rideOptions?.tandemLabel || 'Tandem')}</span>
                      </div>
                      <div class="pax-pill" style="background: var(--primary-light); border-color: var(--primary);">
                        <span class="count">${escapeHtml((booking.rideOptions?.singleCount || 0) + (booking.rideOptions?.tandemCount || 0) * 2)}</span>
                        <span class="label" style="color: var(--primary);">Total Pax</span>
                      </div>
                      ` : `
                      <div class="pax-pill">
                        <span class="count">${escapeHtml(booking.participants.adults)}</span>
                        <span class="label">Adults</span>
                      </div>
                      <div class="pax-pill">
                        <span class="count">${escapeHtml(booking.participants.children)}</span>
                        <span class="label">Children</span>
                      </div>
                      <div class="pax-pill" style="background: var(--primary-light); border-color: var(--primary);">
                        <span class="count">${escapeHtml(booking.participants.adults + booking.participants.children)}</span>
                        <span class="label" style="color: var(--primary);">Total Pax</span>
                      </div>
                      `}
                    </div>
                  </div>
                </div>

                <div class="section">
                    <div class="section-label">Pickup & Arrival Info</div>
                    <div class="info-card">
                        <div class="data-item full">
                            <span class="label">Location / Hotel Name</span>
                            <span class="value">${escapeHtml(booking.customerData.pickupAddress || 'No Pickup Requested')}</span>
                        </div>
                    </div>
                </div>
              </div>

              <div class="right-col">
                ${booking.selectedTransport && booking.selectedTransport.type !== 'meet' ? `
                <div class="section">
                  <div class="section-label">Vehicle Upgrade</div>
                  <div class="addon-box">
                    <div class="addon-line">
                      <span class="addon-name">${escapeHtml(booking.selectedTransport.name)}</span>
                      <span class="addon-qty">${booking.selectedTransport.maxCapacity ? `${escapeHtml(booking.selectedTransport.maxCapacity)} pax` : 'Upgraded'}</span>
                    </div>
                  </div>
                </div>
                ` : ''}

                ${booking.selectedExtendedStops && booking.selectedExtendedStops.length > 0 ? `
                <div class="section">
                  <div class="section-label">Extended Itinerary Stops</div>
                  <div class="addon-box">
                    ${booking.selectedExtendedStops.map(stop => `
                      <div class="addon-line">
                        <span class="addon-name">${escapeHtml(stop.title)}</span>
                        <span class="addon-qty">${escapeHtml(stop.extraDuration || '+Stop')}</span>
                      </div>
                    `).join('')}
                  </div>
                </div>
                ` : ''}

                ${booking.selectedAddOns?.length > 0 ? `
                <div class="section">
                  <div class="section-label">Booked Extras & Add-Ons</div>
                  <div class="addon-box">
                    ${booking.selectedAddOns.map(addon => `
                      <div class="addon-line">
                        <span class="addon-name">${escapeHtml(addon.name)}</span>
                        <span class="addon-qty">x${escapeHtml(addon.quantity)}</span>
                      </div>
                    `).join('')}
                  </div>
                </div>
                ` : ''}

                <div class="section">
                    <div class="section-label">Special Requirements</div>
                    <div class="notes-area">
                        ${escapeHtml(booking.customerData.specialRequirements || 'No special requirements noted for this trip.')}
                    </div>
                </div>

                <div class="section">
                    <div class="section-label">Guide Assignment</div>
                    <div class="info-card" style="padding: 16px;">
                        <span class="label" style="font-size: 9px; margin-bottom: 2px;">Assigned Field Team</span>
                        <span class="value">${escapeHtml(booking.assignedGuideName || 'Pending Assignment')}</span>
                        ${booking.assignedGuideWhatsapp ? `<span class="label" style="font-size: 8px; margin-top: 4px;">Contact: ${escapeHtml(booking.assignedGuideWhatsapp)}</span>` : ''}
                    </div>
                </div>
              </div>
            </div>

            <div class="footer">
              <span>Verified Operational Document • ${escapeHtml(siteName)}</span>
              <span>Generated: ${escapeHtml(new Date().toLocaleString())}</span>
            </div>
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 1200);
            };
          </script>
        </body>
      </html>
    `;

    printWindow.document.write(manifestHtml);
    printWindow.document.close();
  };

  const updateBookingStatus = async (id: string, status: 'confirmed' | 'cancelled' | 'pending' | 'review_required' | 'completed') => {
    if (!isAdminRole(currentUserProfile?.role)) {
        alert("Action restricted: Payments and status updates must be processed by the Super Admin.");
        return;
    }
    
    setLoadingStates(prev => ({ ...prev, statusUpdating: true }));
    try {
      await updateDoc(doc(db, 'bookings', id), { status });
      
      // Send Email Notification
      const bookingSnap = await getDoc(doc(db, 'bookings', id));
      if (bookingSnap.exists()) {
         const bookingData = { id: bookingSnap.id, ...bookingSnap.data() } as Booking;
         
         const emailPromises: Promise<any>[] = [];

         if (status === 'confirmed') {
           // Customer: Booking Status Changed from Pending to Confirmed
           emailPromises.push(sendBookingEmail('booking_status_confirmed', bookingData));
           // Admin: Booking Confirmed by Admin
           emailPromises.push(sendBookingEmail('admin_booking_confirmed', bookingData));
           // Supplier: Booking Confirmed by Admin
           emailPromises.push(sendBookingEmail('supplier_booking_confirmed', bookingData));
         } else if (status === 'cancelled') {
           // Customer: Booking Canceled (Approved by admin)
           emailPromises.push(sendBookingEmail('booking_cancelled', bookingData));
           // Admin: Booking Canceled Approved
           emailPromises.push(sendBookingEmail('admin_booking_cancellation_approved', bookingData));
           // Supplier: Booking Canceled Approved
           emailPromises.push(sendBookingEmail('supplier_booking_cancellation_approved', bookingData));
         } else if (status === 'completed') {
           // Customer: Tour Completed, Thank you and Review Request
           emailPromises.push(sendBookingEmail('tour_completed_review_request', bookingData));
           // Admin: Booking Completed
           emailPromises.push(sendBookingEmail('admin_booking_completed', bookingData));
           // Supplier: Booking Completed
           emailPromises.push(sendBookingEmail('supplier_booking_completed', bookingData));
         } else if (status === 'review_required') {
           if (bookingData.cancellationRequested) {
             emailPromises.push(sendBookingEmail('booking_cancellation_request', bookingData));
             emailPromises.push(sendBookingEmail('admin_booking_cancellation_request', bookingData));
             emailPromises.push(sendBookingEmail('supplier_booking_cancellation_request', bookingData));
           } else {
             emailPromises.push(sendBookingEmail('booking_change_request', bookingData));
             emailPromises.push(sendBookingEmail('admin_booking_change_request', bookingData));
             emailPromises.push(sendBookingEmail('supplier_booking_change_request', bookingData));
           }
         } else {
           emailPromises.push(sendBookingEmail('booking_status_updated', bookingData));
         }

         await Promise.all(emailPromises).catch(err => console.error("Error sending role-based status emails:", err));
         
         // Trigger WhatsApp
         await sendWhatsAppNotification('booking_status_updated', bookingData);
      }

      alert(`Booking status changed to ${status} successfully and notifications sent!`);
    } catch (err) {
      console.error(err);
      alert("Failed to update status.");
    } finally {
      setLoadingStates(prev => ({ ...prev, statusUpdating: false }));
    }
  };

  const handleDeleteBooking = async (id: string) => {
    if (!isAdminRole(currentUserProfile?.role)) {
        alert("Action restricted: Only the Super Admin can delete bookings.");
        return;
    }
    if (confirm("Are you sure you want to PERMANENTLY delete this booking? This action cannot be undone.")) {
      setLoadingStates(prev => ({ ...prev, deletingBooking: true }));
      try {
        await deleteDoc(doc(db, 'bookings', id));
        setIsBookingDetailOpen(false);
        setGlobalSelectedBooking(null);
        alert("Booking deleted successfully!");
      } catch (err) {
        console.error(err);
        alert("Failed to delete booking.");
      } finally {
        setLoadingStates(prev => ({ ...prev, deletingBooking: false }));
      }
    }
  };

  const handleAddInternalNote = async () => {
    if (!newNote.trim() || !globalSelectedBooking) return;
    
    setLoadingStates(prev => ({ ...prev, addingNote: true }));
    const newLog: BookingLog = {
      timestamp: new Date().toISOString(),
      message: newNote,
      type: 'note',
      userName: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin'
    };
    
    const updatedLogs = [...(globalSelectedBooking.logs || []), newLog];
    const updatedBooking = { ...globalSelectedBooking, logs: updatedLogs };
    
    setGlobalSelectedBooking(updatedBooking);
    setNewNote('');
    
    try {
      await updateDoc(doc(db, 'bookings', globalSelectedBooking.id), {
        logs: updatedLogs,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.error("Failed to save note:", err);
    } finally {
      setLoadingStates(prev => ({ ...prev, addingNote: false }));
    }
  };

  const handleSaveBookingChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdminRole(currentUserProfile?.role)) {
        alert("Action restricted: Booking modifications must be processed by the Super Admin.");
        return;
    }
    if (!globalSelectedBooking) return;
    setLoadingStates(prev => ({ ...prev, updatingBooking: true }));
    try {
      const { id, ...data } = globalSelectedBooking;
      
      // Handle Auto-logging of changes
      const newLogs: BookingLog[] = [...(globalSelectedBooking.logs || [])];
      const adminName = auth.currentUser?.displayName || auth.currentUser?.email || 'Admin';
      
      if (originalBooking) {
        if (globalSelectedBooking.status !== originalBooking.status) {
          newLogs.push({
            timestamp: new Date().toISOString(),
            message: `Status changed from ${originalBooking.status} to ${globalSelectedBooking.status}`,
            type: 'status_change',
            userName: adminName
          });
        }
        if (globalSelectedBooking.date !== originalBooking.date) {
            newLogs.push({
              timestamp: new Date().toISOString(),
              message: `Tour date changed from ${originalBooking.date} to ${globalSelectedBooking.date}`,
              type: 'system',
              userName: adminName
            });
        }
        if (globalSelectedBooking.paymentStatus !== originalBooking.paymentStatus) {
            newLogs.push({
              timestamp: new Date().toISOString(),
              message: `Payment status changed from ${originalBooking.paymentStatus} to ${globalSelectedBooking.paymentStatus}`,
              type: 'system',
              userName: adminName
            });
        }
        if (globalSelectedBooking.packageName !== originalBooking.packageName) {
            newLogs.push({
              timestamp: new Date().toISOString(),
              message: `Package changed from ${originalBooking.packageName} to ${globalSelectedBooking.packageName}`,
              type: 'system',
              userName: adminName
            });
        }
        if (globalSelectedBooking.participants.adults !== originalBooking.participants.adults || globalSelectedBooking.participants.children !== originalBooking.participants.children) {
            newLogs.push({
              timestamp: new Date().toISOString(),
              message: `Participants updated: ${globalSelectedBooking.participants.adults}A, ${globalSelectedBooking.participants.children}C`,
              type: 'system',
              userName: adminName
            });
        }
      }

      const finalData = { ...data, logs: newLogs };
      await updateDoc(doc(db, 'bookings', id), finalData as any);
      
      // Determine logical change for specific email branding and send to stakeholders
      const emailPromises: Promise<any>[] = [];
      const updatedBookingWithLogs = { ...globalSelectedBooking, logs: newLogs } as Booking;
      
      if (originalBooking) {
        const statusChanged = globalSelectedBooking.status !== originalBooking.status;
        const dateChanged = globalSelectedBooking.date !== originalBooking.date;
        const participantsChanged = 
          globalSelectedBooking.participants.adults !== originalBooking.participants.adults ||
          globalSelectedBooking.participants.children !== originalBooking.participants.children;
        const addOnsChanged = JSON.stringify(globalSelectedBooking.selectedAddOns || []) !== JSON.stringify(originalBooking.selectedAddOns || []);
        
        const isApproved = statusChanged && 
          originalBooking.status === 'review_required' && 
          globalSelectedBooking.status === 'confirmed';

        if (isApproved) {
          // Booking Change Approved
          emailPromises.push(sendBookingEmail('booking_change_approved', updatedBookingWithLogs));
          emailPromises.push(sendBookingEmail('admin_booking_change_approved', updatedBookingWithLogs));
          emailPromises.push(sendBookingEmail('supplier_booking_change_approved', updatedBookingWithLogs));
        } else if (statusChanged) {
          if (globalSelectedBooking.status === 'confirmed') {
            emailPromises.push(sendBookingEmail('booking_status_confirmed', updatedBookingWithLogs));
            emailPromises.push(sendBookingEmail('admin_booking_confirmed', updatedBookingWithLogs));
            emailPromises.push(sendBookingEmail('supplier_booking_confirmed', updatedBookingWithLogs));
          } else if (globalSelectedBooking.status === 'cancelled') {
            emailPromises.push(sendBookingEmail('booking_cancelled', updatedBookingWithLogs));
            emailPromises.push(sendBookingEmail('admin_booking_cancellation_approved', updatedBookingWithLogs));
            emailPromises.push(sendBookingEmail('supplier_booking_cancellation_approved', updatedBookingWithLogs));
          } else if (globalSelectedBooking.status === 'completed') {
            emailPromises.push(sendBookingEmail('tour_completed_review_request', updatedBookingWithLogs));
            emailPromises.push(sendBookingEmail('admin_booking_completed', updatedBookingWithLogs));
            emailPromises.push(sendBookingEmail('supplier_booking_completed', updatedBookingWithLogs));
          } else {
            emailPromises.push(sendBookingEmail('booking_status_updated', updatedBookingWithLogs));
          }
        } else if (dateChanged || participantsChanged || addOnsChanged) {
          // Booking Changed by admin
          emailPromises.push(sendBookingEmail('booking_updated_by_admin', updatedBookingWithLogs));
          emailPromises.push(sendBookingEmail('admin_booking_change_approved', updatedBookingWithLogs));
          emailPromises.push(sendBookingEmail('supplier_booking_change_approved', updatedBookingWithLogs));
        } else if (globalSelectedBooking.paymentStatus !== originalBooking.paymentStatus && globalSelectedBooking.paymentStatus === 'paid') {
          emailPromises.push(sendBookingEmail('booking_payment_received', updatedBookingWithLogs));
        } else {
          // Default fallback
          emailPromises.push(sendBookingEmail('booking_status_updated', updatedBookingWithLogs));
        }
      } else {
        emailPromises.push(sendBookingEmail('booking_status_updated', updatedBookingWithLogs));
      }
      
      // Trigger notifications in the background to ensure instant and ultra-resilient save operations
      Promise.all([
        ...emailPromises,
        sendWhatsAppNotification('booking_status_updated', updatedBookingWithLogs).catch(err => console.error("Error sending WhatsApp save notification:", err))
      ]).catch(err => {
        console.error("Error processing booking save notifications:", err);
      });
      
      alert("Booking updated successfully and notifications sent!");
      setIsBookingDetailOpen(false);

      setOriginalBooking(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `bookings/${globalSelectedBooking?.id}`);
      console.error(err);
      alert("Failed to save booking. " + (err instanceof Error ? err.message : 'Unknown error'));
    } finally {
      setLoadingStates(prev => ({ ...prev, updatingBooking: false }));
    }
  };

  const applyStandardBaliDefaults = () => {
    const isGroup = formData.tourFormat === 'group';
    const defaultInclusions = [
      isGroup ? 'Air-conditioned shared tour transport' : 'Private air-conditioned vehicle with fuel',
      'English-speaking local Bali driver & guide',
      'Hotel pickup & drop-off in main Bali areas',
      'Bottled mineral water',
      'All parking & toll fees',
    ].join('\n');
    const defaultExclusions = [
      'Personal expenses',
      'Lunch & beverages (unless stated in package)',
      'Gratuities / tips (optional)',
    ].join('\n');

    if (!inclusionsText.trim()) setInclusionsText(defaultInclusions);
    if (!exclusionsText.trim()) setExclusionsText(defaultExclusions);

    setFormData((prev) => ({
      ...prev,
      duration: prev.duration?.trim() ? prev.duration : 'Full Day (8–10 Hours)',
      location: prev.location?.trim()
        ? prev.location
        : prev.locationZone?.trim()
        ? `${prev.locationZone.trim()}, Bali`
        : 'Bali, Indonesia',
      timeSlots:
        prev.timeSlots && prev.timeSlots.length > 0
          ? prev.timeSlots
          : ['08:00', '08:30', '09:00'],
      urgencyPointIds:
        prev.urgencyPointIds && prev.urgencyPointIds.length > 0
          ? prev.urgencyPointIds
          : urgencyPoints.map((p) => p.id),
      importantInfo: prev.importantInfo?.trim()
        ? prev.importantInfo
        : 'Free cancellation up to 24 hours before pickup. Please wear comfortable walking shoes and bring sunscreen. Exact pickup time will be confirmed via WhatsApp after booking.',
    }));
  };

  const createQuickStandardPackage = (basePrice: number, comparePrice?: number) => {
    const cleanPrice = Math.max(1, Number(basePrice) || 0);
    const isGroup = formData.tourFormat === 'group';
    const pkg: TourPackage = {
      id: `pkg_${Date.now()}`,
      name: isGroup ? 'Standard Group Tour' : 'Standard Private Tour',
      description: isGroup
        ? 'Shared small-group experience with English-speaking guide and hotel transfers.'
        : 'Private air-conditioned car, English-speaking driver/guide, and flexible itinerary.',
      details: isGroup
        ? 'Shared small-group experience with English-speaking guide and hotel transfers.'
        : 'Private air-conditioned car, English-speaking driver/guide, and flexible itinerary.',
      bookingModel: 'tiered',
      transferMode: isGroup ? 'shared_transfer' : 'private_transfer',
      tiers: [
        {
          minParticipants: 1,
          maxParticipants: 15,
          adultPrice: cleanPrice,
          childPrice: Math.round(cleanPrice * 0.75),
        },
      ],
      inclusions: inclusionsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      exclusions: exclusionsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      itinerary: [],
    };
    setFormData((prev) => ({
      ...prev,
      regularPrice: cleanPrice,
      discountPrice: comparePrice && comparePrice > cleanPrice ? comparePrice : prev.discountPrice,
      packages: [...(prev.packages || []), pkg],
    }));
  };

  const saveTour = async (overrideStatus?: Tour['status']) => {
    if (isSavingTour) return;
    setIsSavingTour(true);
    try {
      if (!auth.currentUser) {
        alert("Your login session has expired. Please sign in again before saving.");
        return;
      }

      const isSupplier = currentUserProfile?.role === 'supplier';
      if (isSupplier && editingId && formData.supplierId && formData.supplierId !== auth.currentUser.uid) {
        alert("Permission denied: this tour is assigned to a different supplier account.");
        return;
      }

      // Hydrate selected global add-ons and merge with tour-specific extras for frontend snapshots
      const sanitizedCustomAddOns: AddOn[] = (formData.customAddOns || [])
        .map((addon, idx) => ({
          id: addon.id || `tour_addon_${Date.now()}_${idx}`,
          name: (addon.name || '').trim(),
          category: addon.category || 'other',
          description: (addon.description || '').trim(),
          image: (addon.image || '').trim(),
          price: Math.max(0, Number(addon.price) || 0),
          unit: (addon.unit === 'per booking' || addon.unit === 'per car' || addon.unit === 'per item' ? addon.unit : 'per person') as AddOn['unit'],
          scope: 'tour' as const,
        }))
        .filter((addon) => addon.name !== '');

      const sanitizedExtendedItinerary: ExtendedItineraryStop[] = (formData.extendedItinerary || [])
        .map((stop, idx) => ({
          id: stop.id || `ext_stop_${Date.now()}_${idx}`,
          title: (stop.title || '').trim(),
          description: (stop.description || '').trim(),
          extraDuration: (stop.extraDuration || '').trim(),
          price: Math.max(0, Number(stop.price) || 0),
          unit: (stop.unit === 'per_person' ? 'per_person' : 'per_booking') as ExtendedItineraryStop['unit'],
          image: (stop.image || '').trim(),
        }))
        .filter((stop) => stop.title !== '');

      const sanitizedCustomTransports: TransportOption[] = (formData.customTransports || [])
        .map((veh, idx) => ({
          id: veh.id || `tour_veh_${Date.now()}_${idx}`,
          name: (veh.name || '').trim(),
          type: 'private' as const,
          carType: (veh.carType || veh.name || '').trim(),
          price: Math.max(0, Number(veh.price) || 0),
          priceType: (veh.priceType === 'per_person' ? 'per_person' : 'per_car') as TransportOption['priceType'],
          description: (veh.description || '').trim(),
          maxCapacity: Math.max(1, Number(veh.maxCapacity) || 4),
          image: (veh.image || '').trim(),
          upgradesToPrivate: veh.upgradesToPrivate !== false,
          isUpgrade: true,
        }))
        .filter((veh) => veh.name !== '');

      const selectedGlobalAddOnObjects: AddOn[] = globalAddOns
        .filter(a => formData.addOnIds?.includes(a.id))
        .map(a => ({ ...a, scope: 'global' as const }));

      const seenAddOnIds = new Set<string>();
      const combinedAddOns: AddOn[] = [...sanitizedCustomAddOns, ...selectedGlobalAddOnObjects].filter(a => {
        if (seenAddOnIds.has(a.id)) return false;
        seenAddOnIds.add(a.id);
        return true;
      });
      const selectedGlobalTransportObjects = globalTransports.filter(t => formData.transportIds?.includes(t.id));
      const seenTransportIds = new Set<string>();
      const combinedTransports = [...sanitizedCustomTransports, ...selectedGlobalTransportObjects].filter((t) => {
        if (seenTransportIds.has(t.id)) return false;
        seenTransportIds.add(t.id);
        return true;
      });

      const activeUid = auth.currentUser.uid;
      const sanitizedTitle = (formData.title || '').trim().slice(0, 200);
      if (!sanitizedTitle) {
        alert("Tour title is required.");
        return;
      }

      const sanitizedSlug = (formData.slug || '').trim() || slugifyTourTitle(sanitizedTitle) || `tour-${Date.now()}`;
      const matchedZone = locations.find((l) => l.id === formData.locationId)?.name || (formData.locationZone || '').trim();
      const sanitizedLocation = (formData.location || (matchedZone ? `${matchedZone}, Bali` : 'Bali, Indonesia')).trim().slice(0, 200);
      const sanitizedDuration = (formData.duration || 'Full Day (8 Hours)').trim().slice(0, 120);
      const cheapestOnSave = getCheapestPackagePricing(
        formData.packages || [],
        formData.bookingModel || 'tiered'
      );
      const sanitizedRegularPrice =
        Math.max(0, Number(formData.regularPrice) || 0) || cheapestOnSave.displayPrice;
      const sanitizedDiscountPrice = Math.max(0, Number(formData.discountPrice) || 0);

      // In Quick Create mode (or when no package exists yet), auto-create one clean standard bookable package
      const basePackages: TourPackage[] =
        (formData.packages && formData.packages.length > 0)
          ? formData.packages
          : sanitizedRegularPrice > 0
          ? [
              {
                id: `pkg_${Date.now()}`,
                name: formData.tourFormat === 'group' ? 'Standard Group Tour' : 'Standard Private Tour',
                description: (formData.description || '').trim() || 'Standard guided Bali tour experience.',
                details: (formData.description || '').trim() || 'Standard guided Bali tour experience.',
                bookingModel: 'tiered',
                transferMode: formData.tourFormat === 'group' ? 'shared_transfer' : 'private_transfer',
                tiers: [
                  {
                    minParticipants: 1,
                    maxParticipants: 15,
                    adultPrice: sanitizedRegularPrice,
                    childPrice: Math.round(sanitizedRegularPrice * 0.75),
                  },
                ],
                inclusions: inclusionsText.split('\n').map((l) => l.trim()).filter(Boolean),
                exclusions: exclusionsText.split('\n').map((l) => l.trim()).filter(Boolean),
                itinerary: [],
              },
            ]
          : [];

      const resolvedZoneName =
        locations.find((l) => l.id === formData.locationId)?.name ||
        (formData.locationZone || '').trim() ||
        resolveTourLocationZone({ location: sanitizedLocation }, locations);

      const resolvedFeaturedImage =
        (formData.featuredImage || '').trim() || (formData.gallery?.[0] || '');

      const nextStatus = isSupplier
        ? (editingId ? (formData.status || 'pending') : 'pending')
        : (overrideStatus || formData.status || 'published');

      const rawDataToSave = {
        ...formData,
        title: sanitizedTitle,
        slug: sanitizedSlug,
        location: sanitizedLocation,
        locationZone: resolvedZoneName,
        duration: sanitizedDuration,
        featuredImage: resolvedFeaturedImage,
        tourFormat: formData.tourFormat === 'group' ? 'group' : 'private',
        regularPrice: sanitizedRegularPrice,
        discountPrice: sanitizedDiscountPrice,
        status: nextStatus,
        ...(isSupplier && {
          supplierId: activeUid,
          supplierName: currentUserProfile?.companyName || currentUserProfile?.displayName || auth.currentUser.displayName || '',
        }),
        customAddOns: sanitizedCustomAddOns,
        addOns: combinedAddOns, // Full objects (tour-specific + selected global) for frontend
        extendedItinerary: sanitizedExtendedItinerary,
        maxExtendedStops: formData.maxExtendedStops && Number(formData.maxExtendedStops) > 0 ? Number(formData.maxExtendedStops) : undefined,
        customTransports: sanitizedCustomTransports,
        transports: combinedTransports, // Full objects for frontend
        highlights: highlightsText.split('\n').filter(line => line.trim() !== ''),
        whatToExpect: (formData.whatToExpect || [])
          .map((item, idx) => ({
            id: item.id || `wte-${idx + 1}`,
            image: (item.image || '').trim(),
            title: (item.title || '').trim(),
            description: (item.description || '').trim(),
          }))
          .filter(item => item.image !== '' || item.description !== '' || item.title !== ''),
        inclusions: inclusionsText.split('\n').filter(line => line.trim() !== ''),
        exclusions: exclusionsText.split('\n').filter(line => line.trim() !== ''),
        languages: languagesText.split('\n').filter(line => line.trim() !== ''),
        bookingModel: formData.bookingModel || 'tiered',
        packages: basePackages.map(pkg => {
          const resolvedModel = pkg.bookingModel || formData.bookingModel || 'tiered';
          return {
            ...pkg,
            name: (pkg.name || '').trim(),
            description: (pkg.description ?? pkg.details ?? '').trim(),
            details: (pkg.description ?? pkg.details ?? '').trim(),
            bookingModel: resolvedModel,
            singleTandem:
              resolvedModel === 'single_tandem' || resolvedModel === 'both' || pkg.singleTandem
                ? normalizeSingleTandemPricing(pkg.singleTandem)
                : undefined,
            inclusions: (pkg.inclusions || []).map(l => l.trim()).filter(l => l !== ''),
            exclusions: (pkg.exclusions || []).map(l => l.trim()).filter(l => l !== ''),
            itinerary: (pkg.itinerary || []).map((step, sIdx) => ({
              ...step,
              stepNumber: step.stepNumber || step.day || sIdx + 1,
              day: step.day || step.stepNumber || sIdx + 1,
              time: (step.time || '').trim(),
              title: (step.title || '').trim(),
              description: (step.description || '').trim(),
              image: step.image || ''
            })).filter(step => step.title !== '' || step.description !== '' || step.image !== ''),
            importantInfo: (pkg.importantInfo || '').trim(),
            importantInfoSections: (pkg.importantInfoSections || []).map(sec => ({
              title: (sec.title || '').trim(),
              content: Array.isArray(sec.content) ? sec.content.map(c => c.trim()).filter(c => c !== '') : []
            })).filter(sec => sec.title !== '' || sec.content.length > 0),
            tiers: (pkg.tiers || []).map(t => ({
              minParticipants: Math.max(1, Number(t.minParticipants) || 1),
              maxParticipants: Math.max(1, Number(t.maxParticipants) || 1),
              adultPrice: Math.max(0, Number(t.adultPrice) || 0),
              childPrice: Math.max(0, Number(t.childPrice) || 0)
            }))
          };
        }),
        infoSections: (formData.infoSections || []).map(section => ({
          ...section,
          content: Array.isArray(section.content) ? section.content.filter(l => l.trim() !== '') : []
        })),
      };

      const {
        id: _ignoredId,
        createdAt: _ignoredCreatedAt,
        updatedAt: _ignoredUpdatedAt,
        cleanedPayload: _ignoredCleaned,
        offloadedCount: _ignoredCount,
        ...cleanFields
      } = rawDataToSave as any;
      const { cleanedPayload: offloadedFields } = await offloadTourPayloadInlineMedia(cleanFields);
      const sanitizedPayload = stripUndefinedDeep(offloadedFields);

      const commitSave = async () => {
        if (editingId) {
          await updateDoc(doc(db, 'tours', editingId), {
            ...sanitizedPayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await addDoc(collection(db, 'tours'), {
            ...sanitizedPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          resetForm();
        }
      };

      try {
        await commitSave();
      } catch (firstErr: any) {
        if (firstErr?.code === 'permission-denied' || String(firstErr?.message || '').toLowerCase().includes('insufficient permissions')) {
          await auth.currentUser.getIdToken(true);
          await commitSave();
        } else {
          throw firstErr;
        }
      }
      try {
        localStorage.removeItem('balitrava_home_tours_cache_v1');
        localStorage.removeItem('balitrava_home_tours_cache_v2');
        localStorage.removeItem('bali_cached_tours');
      } catch {}
      alert("Tour saved and synced to live database!");
    } catch (error: any) {
      console.error("Error saving tour", error);
      const isPermErr =
        error?.code === 'permission-denied' ||
        String(error?.message || '').toLowerCase().includes('insufficient permissions');
      if (isPermErr) {
        const activeEmail = auth.currentUser?.email || 'not signed in';
        const activeRole = currentUserProfile?.role || 'unknown';
        alert(
          `Error saving tour: Missing or insufficient permissions (signed in as ${activeEmail}, role: ${activeRole}). Please ensure your account has Admin, Superadmin, or owning Supplier access and try refreshing.`
        );
      } else {
        alert(`Error saving tour: ${error?.message || 'Check permissions or network connection.'}`);
      }
    } finally {
      setIsSavingTour(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await saveTour();
  };

  const resetForm = () => {
    setEditingId(null);
    setExpandedPackages([]);
    setExpandedItinerary([]);
    setActiveTab('basic');
    setTourEditorMode('quick');
    setAiJsonSourceTour(null);
    setAiPreviewBanner(null);
    setSlugManuallyEdited(false);
    setShowAdvancedBasic(false);
    setShowCustomZoneInput(false);
    setShowWhatToExpect(false);
    setHighlightsText('');
    setInclusionsText('');
    setExclusionsText('');
    setLanguagesText('');
    setFormData({
      title: '', slug: '', description: '', categoryId: '', tourTypeId: '', tourFormat: 'private', locationId: '', locationZone: '',
      location: '', duration: '',
      regularPrice: 0, discountPrice: 0, bookingModel: 'tiered', gallery: [], featuredImage: '',
      highlights: [], whatToExpect: [], inclusions: [], exclusions: [], itinerary: [],
      languages: [], packages: [], addOnIds: [], customAddOns: [], addOns: [], extendedItinerary: [], maxExtendedStops: undefined, transportIds: [], customTransports: [], meetingPoint: '', labelIds: [], 
      imageLabelId: '', belowTitleLabelId: '', priceLabelId: '',
      faqs: [], locationMapUrl: '',
      infoSections: [], importantInfo: '',
      maxCapacity: 0, slotCapacity: 0,
      supplierId: '', supplierName: '', status: currentUserProfile?.role === 'supplier' ? 'pending' : 'published'
    });
  };

  const handleEdit = (tour: Tour) => {
    setEditingId(tour.id);
    setExpandedPackages([]);
    setExpandedItinerary([]);
    setHighlightsText(tour.highlights?.join('\n') || '');
    setInclusionsText(tour.inclusions?.join('\n') || '');
    setExclusionsText(tour.exclusions?.join('\n') || '');
    setLanguagesText(tour.languages?.join('\n') || '');
    const globalIdSet = new Set(tour.addOnIds || []);
    const derivedCustomAddOns: AddOn[] = Array.isArray(tour.customAddOns)
      ? tour.customAddOns
      : (tour.addOns || []).filter((a) => a && a.scope !== 'global' && !globalIdSet.has(a.id));
    const tourPackages = tour.packages || [];
    const tourBookingModel = tour.bookingModel || 'tiered';
    const cheapestPkgPricing = getCheapestPackagePricing(tourPackages, tourBookingModel);
    const resolvedRegularPrice =
      cheapestPkgPricing.displayPrice > 0
        ? cheapestPkgPricing.displayPrice
        : Math.max(0, Number(tour.regularPrice) || 0);
    const existingDiscount = Math.max(0, Number(tour.discountPrice) || 0);
    const existingRegular = Math.max(0, Number(tour.regularPrice) || 0);
    const resolvedDiscountPrice =
      cheapestPkgPricing.displayPrice > 0
        ? existingDiscount > cheapestPkgPricing.displayPrice
          ? existingDiscount
          : existingDiscount > 0 && existingRegular > cheapestPkgPricing.displayPrice
          ? existingRegular
          : cheapestPkgPricing.discountInfoPrice
        : existingDiscount;

    setFormData({
      ...formData, // default values
      ...tour,
      tourFormat: resolveTourFormat(tour, tourTypes),
      locationZone: resolveTourLocationZone(tour, locations),
      regularPrice: resolvedRegularPrice,
      discountPrice: resolvedDiscountPrice,
      bookingModel: tourBookingModel,
      gallery: tour.gallery || [],
      highlights: tour.highlights || [],
      whatToExpect: tour.whatToExpect || [],
      inclusions: tour.inclusions || [],
      exclusions: tour.exclusions || [],
      itinerary: tour.itinerary || [],
      packages: tourPackages,
      addOnIds: tour.addOnIds || [],
      customAddOns: derivedCustomAddOns,
      addOns: tour.addOns || [],
      extendedItinerary: Array.isArray(tour.extendedItinerary) ? tour.extendedItinerary : [],
      maxExtendedStops: tour.maxExtendedStops,
      customTransports: Array.isArray(tour.customTransports) ? tour.customTransports : [],
      transportIds: tour.transportIds || [],
      faqs: tour.faqs || [],
      languages: tour.languages || [],
      labelIds: tour.labelIds || [],
      infoSections: tour.infoSections || []
    });
    setSlugManuallyEdited(true);
    setShowCustomZoneInput(!tour.locationId && Boolean(tour.locationZone));
    setShowWhatToExpect(Boolean(tour.whatToExpect && tour.whatToExpect.length > 0));
    setTourEditorMode('full');
    setActiveTab('basic');
    setActiveMenu('tours');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCloneDirectlyInEditor = (sourceTour: Partial<Tour>) => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...clonedData } = sourceTour as any;
    const baseTitle = String(clonedData.title || 'Untitled Tour').trim().slice(0, 190);
    const newTitle = `${baseTitle} (Copy)`.slice(0, 200);
    const baseSlug = String(
      clonedData.slug || baseTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    ).slice(0, 120);
    const newSlug = `${baseSlug}-copy-${Math.floor(Math.random() * 10000)}`;
    const tourPackages = Array.isArray(clonedData.packages) ? clonedData.packages : [];
    const tourBookingModel = clonedData.bookingModel || 'tiered';
    const cheapestPkgPricing = getCheapestPackagePricing(tourPackages, tourBookingModel);

    setEditingId(null);
    setExpandedPackages([]);
    setExpandedItinerary([]);
    setHighlightsText(Array.isArray(clonedData.highlights) ? clonedData.highlights.join('\n') : '');
    setInclusionsText(Array.isArray(clonedData.inclusions) ? clonedData.inclusions.join('\n') : '');
    setExclusionsText(Array.isArray(clonedData.exclusions) ? clonedData.exclusions.join('\n') : '');
    setLanguagesText(Array.isArray(clonedData.languages) ? clonedData.languages.join('\n') : 'English');

    setFormData((prev) => ({
      ...prev,
      ...clonedData,
      title: newTitle,
      slug: newSlug,
      tourFormat: resolveTourFormat(clonedData as Tour, tourTypes),
      locationZone: resolveTourLocationZone(clonedData as Tour, locations),
      regularPrice:
        cheapestPkgPricing.displayPrice > 0
          ? cheapestPkgPricing.displayPrice
          : Math.max(0, Number(clonedData.regularPrice) || 0),
      discountPrice: Math.max(0, Number(clonedData.discountPrice) || 0),
      bookingModel: tourBookingModel,
      gallery: Array.isArray(clonedData.gallery) ? clonedData.gallery : [],
      highlights: Array.isArray(clonedData.highlights) ? clonedData.highlights : [],
      whatToExpect: Array.isArray(clonedData.whatToExpect) ? clonedData.whatToExpect : [],
      inclusions: Array.isArray(clonedData.inclusions) ? clonedData.inclusions : [],
      exclusions: Array.isArray(clonedData.exclusions) ? clonedData.exclusions : [],
      itinerary: Array.isArray(clonedData.itinerary) ? clonedData.itinerary : [],
      packages: tourPackages,
      addOnIds: Array.isArray(clonedData.addOnIds) ? clonedData.addOnIds : [],
      customAddOns: Array.isArray(clonedData.customAddOns) ? clonedData.customAddOns : [],
      addOns: Array.isArray(clonedData.addOns) ? clonedData.addOns : [],
      extendedItinerary: Array.isArray(clonedData.extendedItinerary) ? clonedData.extendedItinerary : [],
      customTransports: Array.isArray(clonedData.customTransports) ? clonedData.customTransports : [],
      transportIds: Array.isArray(clonedData.transportIds) ? clonedData.transportIds : [],
      faqs: Array.isArray(clonedData.faqs) ? clonedData.faqs : [],
      languages: Array.isArray(clonedData.languages) ? clonedData.languages : ['English'],
      labelIds: Array.isArray(clonedData.labelIds) ? clonedData.labelIds : [],
      infoSections: Array.isArray(clonedData.infoSections) ? clonedData.infoSections : [],
      status: currentUserProfile?.role === 'supplier' ? 'pending' : (clonedData.status || 'published'),
    }));
    setSlugManuallyEdited(false);
    setShowCustomZoneInput(!clonedData.locationId && Boolean(clonedData.locationZone));
    setShowWhatToExpect(Boolean(clonedData.whatToExpect && clonedData.whatToExpect.length > 0));
    setAiPreviewBanner({ mode: 'clone', sourceTitle: baseTitle });
    setTourEditorMode('full');
    setActiveTab('basic');
    setActiveMenu('tours');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCloneTour = (tour: Tour) => {
    setEditingId(null);
    setAiJsonSourceTour(tour);
    setAiJsonSourceMode('clone');
    setAiPreviewBanner(null);
    setTourEditorMode('ai-json');
    setActiveMenu('tours');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to delete this tour?")) {
      await deleteDoc(doc(db, 'tours', id));
      try {
        localStorage.removeItem('balitrava_home_tours_cache_v1');
        localStorage.removeItem('bali_cached_tours');
      } catch {}
    }
  };

  const stripUndefinedDeep = (val: any, seen: WeakSet<object> = new WeakSet()): any => {
    if (Array.isArray(val)) {
      if (seen.has(val)) return [];
      seen.add(val);
      return val.map((item) => stripUndefinedDeep(item, seen)).filter((item) => item !== undefined);
    }
    if (val && typeof val === 'object') {
      if (typeof val.toDate === 'function') {
        try {
          return val.toDate().toISOString();
        } catch {
          return null;
        }
      }
      if (seen.has(val)) return undefined;
      seen.add(val);
      const cleaned: Record<string, any> = {};
      Object.entries(val).forEach(([k, v]) => {
        if (v !== undefined) {
          const next = stripUndefinedDeep(v, seen);
          if (next !== undefined) {
            cleaned[k] = next;
          }
        }
      });
      return cleaned;
    }
    return val;
  };

  const handleExportTours = (toursToExport: Tour[], filenamePrefix = `${getBrandSlug(siteSettings?.siteName)}-tours`) => {
    const cleanList = toursToExport.map((tour) => stripUndefinedDeep(tour));
    const payload = cleanList.length === 1 ? cleanList[0] : cleanList;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().split('T')[0];
    a.href = url;
    a.download = `${filenamePrefix}-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const normalizeImportedTour = (raw: any, existingSlugs: Set<string>): Record<string, any> => {
    const cleaned = stripUndefinedDeep(raw) || {};
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = cleaned;
    const title = String(rest.title || 'Untitled Tour').trim().slice(0, 200) || 'Untitled Tour';
    const location = String(rest.location || '').trim().slice(0, 200);
    const importedPackages = Array.isArray(rest.packages) ? rest.packages : [];
    const cheapestImported = getCheapestPackagePricing(importedPackages, rest.bookingModel || 'tiered');
    const rawRegular = Math.max(0, Number(rest.regularPrice ?? rest.price ?? 0) || 0);
    const rawDiscount = rest.discountPrice !== undefined && rest.discountPrice !== null
      ? Math.max(0, Number(rest.discountPrice) || 0)
      : 0;
    const regularPrice = cheapestImported.displayPrice > 0 ? cheapestImported.displayPrice : rawRegular;
    const discountPrice =
      cheapestImported.displayPrice > 0
        ? rawDiscount > cheapestImported.displayPrice
          ? rawDiscount
          : cheapestImported.discountInfoPrice
        : rawDiscount;

    let baseSlug = String(rest.slug || title)
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || `tour-${Date.now()}`;

    let finalSlug = baseSlug;
    if (existingSlugs.has(finalSlug)) {
      finalSlug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    }
    existingSlugs.add(finalSlug);

    const isSupplierUser = currentUserProfile?.role === 'supplier';
    const normalized: Record<string, any> = {
      ...rest,
      title,
      slug: finalSlug,
      location,
      regularPrice,
      discountPrice,
      gallery: Array.isArray(rest.gallery) ? rest.gallery : [],
      highlights: Array.isArray(rest.highlights) ? rest.highlights : [],
      whatToExpect: Array.isArray(rest.whatToExpect) ? rest.whatToExpect : [],
      inclusions: Array.isArray(rest.inclusions) ? rest.inclusions : [],
      exclusions: Array.isArray(rest.exclusions) ? rest.exclusions : [],
      itinerary: Array.isArray(rest.itinerary) ? rest.itinerary : [],
      packages: Array.isArray(rest.packages) ? rest.packages : [],
      customAddOns: Array.isArray(rest.customAddOns) ? rest.customAddOns : [],
      addOns: Array.isArray(rest.addOns) ? rest.addOns : [],
      faqs: Array.isArray(rest.faqs) ? rest.faqs : [],
      languages: Array.isArray(rest.languages) ? rest.languages : ['English'],
      labelIds: Array.isArray(rest.labelIds) ? rest.labelIds : [],
      infoSections: Array.isArray(rest.infoSections) ? rest.infoSections : [],
      status: isSupplierUser ? 'pending' : (rest.status || 'draft'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (isSupplierUser) {
      normalized.supplierId = currentUserProfile?.uid || auth.currentUser?.uid || '';
      normalized.supplierName = currentUserProfile?.displayName || '';
    }

    return normalized;
  };

  const handleImportTours = async (file: File): Promise<{ imported: number; errors: string[] }> => {
    const text = await file.text();
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { imported: 0, errors: ['Invalid JSON file format.'] };
    }

    let rawItems: any[] = [];
    if (Array.isArray(parsed)) {
      rawItems = parsed;
    } else if (parsed && Array.isArray(parsed.tours)) {
      rawItems = parsed.tours;
    } else if (parsed?.data && Array.isArray(parsed.data.tours)) {
      rawItems = parsed.data.tours;
    } else if (parsed && typeof parsed === 'object' && (parsed.title || parsed.slug || parsed.packages)) {
      rawItems = [parsed];
    }

    if (rawItems.length === 0) {
      return { imported: 0, errors: ['No valid tour objects found in the selected JSON file.'] };
    }

    const existingSlugs = new Set(tours.map((t) => t.slug).filter(Boolean));
    let imported = 0;
    const errors: string[] = [];

    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      try {
        const payload = normalizeImportedTour(item, existingSlugs);
        await addDoc(collection(db, 'tours'), payload);
        imported += 1;
      } catch (err: any) {
        console.error('Error importing tour JSON item:', err);
        errors.push(`${item?.title || 'Untitled'}: ${err?.message || 'Permission or validation error'}`);
      }
    }

    return { imported, errors };
  };

  const handleExportFormTour = () => {
    const clean = stripUndefinedDeep(formData);
    const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const prefix = formData.slug || 'tour-draft';
    a.href = url;
    a.download = `${prefix}-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportTourToEditor = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const raw = Array.isArray(parsed)
        ? parsed[0]
        : Array.isArray(parsed?.tours)
        ? parsed.tours[0]
        : Array.isArray(parsed?.data?.tours)
        ? parsed.data.tours[0]
        : parsed;

      if (!raw || typeof raw !== 'object') {
        alert('No valid tour data found in JSON file.');
        return;
      }

      const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = stripUndefinedDeep(raw);
      setHighlightsText(Array.isArray(rest.highlights) ? rest.highlights.join('\n') : '');
      setInclusionsText(Array.isArray(rest.inclusions) ? rest.inclusions.join('\n') : '');
      setExclusionsText(Array.isArray(rest.exclusions) ? rest.exclusions.join('\n') : '');
      setLanguagesText(Array.isArray(rest.languages) ? rest.languages.join('\n') : '');
      const importedEditorPackages = Array.isArray(rest.packages) ? rest.packages : [];
      const cheapestEditorImport = getCheapestPackagePricing(
        importedEditorPackages,
        rest.bookingModel || 'tiered'
      );
      setFormData((prev) => ({
        ...prev,
        ...rest,
        regularPrice:
          cheapestEditorImport.displayPrice > 0
            ? cheapestEditorImport.displayPrice
            : Math.max(0, Number(rest.regularPrice ?? rest.price ?? prev.regularPrice ?? 0) || 0),
        discountPrice:
          cheapestEditorImport.displayPrice > 0
            ? Number(rest.discountPrice) > cheapestEditorImport.displayPrice
              ? Number(rest.discountPrice)
              : cheapestEditorImport.discountInfoPrice
            : Math.max(0, Number(rest.discountPrice) || 0),
        gallery: Array.isArray(rest.gallery) ? rest.gallery : [],
        highlights: Array.isArray(rest.highlights) ? rest.highlights : [],
        whatToExpect: Array.isArray(rest.whatToExpect) ? rest.whatToExpect : [],
        inclusions: Array.isArray(rest.inclusions) ? rest.inclusions : [],
        exclusions: Array.isArray(rest.exclusions) ? rest.exclusions : [],
        itinerary: Array.isArray(rest.itinerary) ? rest.itinerary : [],
        packages: importedEditorPackages,
        customAddOns: Array.isArray(rest.customAddOns) ? rest.customAddOns : [],
        extendedItinerary: Array.isArray(rest.extendedItinerary) ? rest.extendedItinerary : [],
        maxExtendedStops: Number(rest.maxExtendedStops) || 0,
        customTransports: Array.isArray(rest.customTransports) ? rest.customTransports : [],
        addOns: Array.isArray(rest.addOns) ? rest.addOns : [],
        faqs: Array.isArray(rest.faqs) ? rest.faqs : [],
        languages: Array.isArray(rest.languages) ? rest.languages : ['English'],
        labelIds: Array.isArray(rest.labelIds) ? rest.labelIds : [],
        infoSections: Array.isArray(rest.infoSections) ? rest.infoSections : [],
      }));
      setActiveTab('basic');
    } catch (err) {
      console.error('Failed to import tour JSON into editor:', err);
      alert('Invalid JSON file. Please check the file format and try again.');
    }
  };

  const handleImportGeneratedTourJson = async (
    tourJson: TourJsonOutput
  ): Promise<{ imported: number; id?: string; errors: string[] }> => {
    const existingSlugs = new Set(tours.map((t) => t.slug).filter(Boolean));
    try {
      const payload = normalizeImportedTour(tourJson, existingSlugs);
      const docRef = await addDoc(collection(db, 'tours'), payload);
      return { imported: 1, id: docRef.id, errors: [] };
    } catch (err: any) {
      console.error('Error importing generated tour JSON:', err);
      return {
        imported: 0,
        errors: [`${tourJson?.title || 'Untitled'}: ${err?.message || 'Permission or validation error'}`],
      };
    }
  };

  const handleOpenGeneratedTourInEditor = (
    tourJson: TourJsonOutput,
    existingTourId?: string
  ) => {
    const clean = stripUndefinedDeep(tourJson);
    setEditingId(existingTourId || null);
    setExpandedPackages([]);
    setExpandedItinerary([]);
    setHighlightsText(Array.isArray(clean.highlights) ? clean.highlights.join('\n') : '');
    setInclusionsText(Array.isArray(clean.inclusions) ? clean.inclusions.join('\n') : '');
    setExclusionsText(Array.isArray(clean.exclusions) ? clean.exclusions.join('\n') : '');
    setLanguagesText(Array.isArray(clean.languages) ? clean.languages.join('\n') : 'English');
    const baseDefaults = {
      title: '',
      slug: '',
      description: '',
      categoryId: '',
      tourTypeId: '',
      tourFormat: 'private' as const,
      locationId: '',
      locationZone: '',
      location: '',
      duration: '',
      regularPrice: 0,
      discountPrice: 0,
      bookingModel: 'tiered' as const,
      featuredImage: '',
      addOnIds: [] as string[],
      transportIds: [] as string[],
      meetingPoint: '',
      imageLabelId: '',
      belowTitleLabelId: '',
      priceLabelId: '',
      locationMapUrl: '',
      importantInfo: '',
      maxCapacity: 0,
      slotCapacity: 0,
      supplierId: '',
      supplierName: '',
      status: (currentUserProfile?.role === 'supplier' ? 'pending' : 'published') as Tour['status'],
    };
    const generatedPackages = Array.isArray(clean.packages) ? clean.packages : [];
    const cheapestGenerated = getCheapestPackagePricing(
      generatedPackages,
      clean.bookingModel || 'tiered'
    );
    setFormData({
      ...baseDefaults,
      ...clean,
      tourFormat: resolveTourFormat(clean as Tour, tourTypes),
      locationZone: resolveTourLocationZone(clean as Tour, locations),
      regularPrice:
        cheapestGenerated.displayPrice > 0
          ? cheapestGenerated.displayPrice
          : Math.max(0, Number(clean.regularPrice) || 0),
      discountPrice:
        cheapestGenerated.displayPrice > 0
          ? Number(clean.discountPrice) > cheapestGenerated.displayPrice
            ? Number(clean.discountPrice)
            : cheapestGenerated.discountInfoPrice
          : Math.max(0, Number(clean.discountPrice) || 0),
      gallery: Array.isArray(clean.gallery) ? clean.gallery : [],
      highlights: Array.isArray(clean.highlights) ? clean.highlights : [],
      whatToExpect: Array.isArray(clean.whatToExpect) ? clean.whatToExpect : [],
      inclusions: Array.isArray(clean.inclusions) ? clean.inclusions : [],
      exclusions: Array.isArray(clean.exclusions) ? clean.exclusions : [],
      itinerary: Array.isArray(clean.itinerary) ? clean.itinerary : [],
      packages: generatedPackages,
      customAddOns: Array.isArray((clean as any).customAddOns) ? (clean as any).customAddOns : [],
      extendedItinerary: Array.isArray((clean as any).extendedItinerary) ? (clean as any).extendedItinerary : [],
      addOns: Array.isArray(clean.addOns) ? clean.addOns : [],
      faqs: Array.isArray(clean.faqs) ? clean.faqs : [],
      languages: Array.isArray(clean.languages) && clean.languages.length > 0 ? clean.languages : ['English'],
      labelIds: Array.isArray(clean.labelIds) ? clean.labelIds : [],
      infoSections: Array.isArray(clean.infoSections) ? clean.infoSections : [],
    });
    setSlugManuallyEdited(Boolean(clean.slug));
    setShowCustomZoneInput(!clean.locationId && Boolean(clean.locationZone));
    setShowWhatToExpect(Boolean(Array.isArray(clean.whatToExpect) && clean.whatToExpect.length > 0));
    setTourEditorMode('full');
    setActiveTab('basic');
    setActiveMenu('tours');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePreviewGeneratedJsonInEditor = (
    tourJson: TourJsonOutput,
    meta: { mode: 'clone' | 'edit-current' | 'new'; sourceTitle?: string }
  ) => {
    const targetExistingId = meta.mode === 'edit-current' && editingId ? editingId : undefined;
    handleOpenGeneratedTourInEditor(tourJson, targetExistingId);
    setAiPreviewBanner(meta);
  };

  const handleImportAndOpenTourInEditor = async (
    tourJson: TourJsonOutput
  ): Promise<{ imported: number; id?: string; errors: string[] }> => {
    const result = await handleImportGeneratedTourJson(tourJson);
    if (result.imported > 0 && result.id) {
      handleOpenGeneratedTourInEditor(tourJson, result.id);
    }
    return result;
  };

  // Helper for adding/removing items in arrays
  const addArrayItem = (field: keyof Tour, defaultValue: any) => {
    const current = Array.isArray(formData[field]) ? (formData[field] as any[]) : [];
    const newList = [...current, defaultValue];
    setFormData({ ...formData, [field]: newList });
    
    // Automatically expand the new item
    if (field === 'packages') {
      setExpandedPackages(prev => [...prev, current.length]);
    } else if (field === 'itinerary') {
      setExpandedItinerary(prev => [...prev, current.length]);
    }
  };

  const updateArrayItem = (field: keyof Tour, index: number, value: any) => {
    const current = Array.isArray(formData[field]) ? [...(formData[field] as any[])] : [];
    current[index] = value;
    setFormData({ ...formData, [field]: current });
  };

  const removeArrayItem = (field: keyof Tour, index: number) => {
    const current = Array.isArray(formData[field]) ? [...(formData[field] as any[])] : [];
    current.splice(index, 1);
    setFormData({ ...formData, [field]: current });

    // Update expanded states
    if (field === 'packages') {
      setExpandedPackages(prev => prev.filter(i => i !== index).map(i => i > index ? i - 1 : i));
    } else if (field === 'itinerary') {
      setExpandedItinerary(prev => prev.filter(i => i !== index).map(i => i > index ? i - 1 : i));
    }
  };

  const handleItineraryImageUpload = async (index: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const url = await uploadImage(file, 'itinerary');
      setFormData((prev) => {
        const newItinerary = [...(prev.itinerary || [])];
        if (newItinerary[index]) {
          newItinerary[index] = { ...newItinerary[index], image: url };
        }
        return { ...prev, itinerary: newItinerary };
      });
    } catch (error: any) {
      alert(`Image upload failed: ${error?.message || 'Please check your connection and try again.'}`);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  // Multi-file Gallery Upload with High-Res 'gallery' Profile (1600px HD)
  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    try {
      const urls: string[] = [];
      for (const file of Array.from(files)) {
        const uploadedUrl = await uploadImage(file as File, 'gallery');
        urls.push(uploadedUrl);
      }
      setFormData((prev) => ({
        ...prev,
        gallery: [...(prev.gallery || []), ...urls],
        featuredImage: prev.featuredImage || urls[0] || '',
      }));
    } catch (error: any) {
      alert(`Upload failed: ${error?.message || 'Please check your connection and try again.'}`);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const tabs: { id: Tab; label: string; icon: any }[] = [
    { id: 'basic', label: 'Basics & Media', icon: Layout },
    { id: 'pricing', label: 'Pricing & Packages', icon: DollarSign },
    { id: 'content', label: 'Content & Itinerary', icon: MapIcon },
    { id: 'extras', label: 'Extras & Transport', icon: PlusCircle },
    { id: 'policies', label: 'Policies, FAQ & SEO', icon: ShieldAlert },
  ];

  const seedDummyData = async () => {
    // Get the first supplier to assign dummy tours to if exists
    const firstSupplier = users.find(u => u.role === 'supplier');
    const supplierId = firstSupplier?.uid || '';
    const supplierName = firstSupplier ? (firstSupplier.companyName || firstSupplier.displayName) : '';

    const dummyTours: Partial<Tour>[] = [
      {
        title: "Ultimate Bali Adventure: Jungle & Beaches",
        slug: "ultimate-bali-adventure",
        supplierId,
        supplierName,
        status: 'published',
        description: "Experience the best of Bali in this 7-day comprehensive tour. From the lush jungles of Ubud to the pristine beaches of Uluwatu, this tour covers the island's most iconic spots. You'll visit ancient temples, witness traditional kecak dances, and enjoy world-class surf breaks. Our expert local guides will ensure you get an authentic experience away from the crowds.",
        highlights: ["Sunrise hike at Mount Batur", "Ubud Monkey Forest visit", "Tegalalang Rice Terrace tour", "Surfing lessons in Canggu"],
        inclusions: ["6 nights accommodation", "Daily breakfast", "Private transport"],
        exclusions: ["International flights", "Travel insurance", "Personal expenses"],
        itinerary: [
          { day: 1, title: "Arrival in Denpasar", description: "Pick up from airport and check-in at your hotel in Seminyak." },
          { day: 2, title: "Cultural Ubud", description: "Visit the Monkey Forest and Tegalalang Rice Terraces." }
        ],
        importantInfo: "Bring comfortable walking shoes and swimwear.",
        languages: ["English", "Indonesian"],
        location: "Ubud & Seminyak",
        locationMapUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d1010372!2d114.475!3d-8.45!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x2dd141d3e8101539%3A0x740dfc3444053b6!2sBali!5e0!3m2!1sen!2sid!4v1713480000000!5m2!1sen!2sid",
        duration: "7 Days",
        gallery: [],
        regularPrice: 1200,
        discountPrice: 999,
        packages: [
          {
            name: "Standard Package",
            inclusions: ["Airport Transfer", "Breakfast"],
            exclusions: ["Lunch", "Dinner"],
            tiers: [{ minParticipants: 1, maxParticipants: 10, adultPrice: 999, childPrice: 799 }]
          }
        ],
        faqs: [{ question: "Is it difficult?", answer: "Moderate fitness required." }]
      },
      {
        title: "Nusa Penida Island Escape",
        slug: "nusa-penida-escape",
        supplierId,
        supplierName,
        status: 'published',
        description: "Rugged Nusa islands adventure.",
        highlights: ["Broken Beach", "Angel Billabong"],
        itinerary: [{ day: 1, title: "Arrival", description: "Boat to Nusa." }],
        location: "Nusa Penida",
        duration: "3 Days",
        gallery: [],
        regularPrice: 450,
        packages: [
          {
            name: "Standard",
            inclusions: ["Boat Transfer"],
            exclusions: ["Dinner"],
            tiers: [{ minParticipants: 1, maxParticipants: 10, adultPrice: 450, childPrice: 350 }]
          }
        ]
      }
    ];

    try {
      for (const tour of dummyTours) {
        await addDoc(collection(db, 'tours'), {
          ...tour,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
      
      // Seed urgency points if none exist
      if (urgencyPoints.length === 0) {
        const defaultUrgency = [
          { title: "Free Cancellation", description: "Up to 24 hours in advance", icon: "CheckCircle" },
          { title: "Instant Confirmation", description: "Receive your voucher immediately", icon: "Clock" },
          { title: "No Hidden Fees", description: "All taxes and service fees included", icon: "Calendar" }
        ];
        defaultUrgency.forEach(p => addDoc(collection(db, 'urgencyPoints'), p));
      }

      // Seed a sample page if none exist
      const pagesSnap = await getDocs(collection(db, 'pages'));
      if (pagesSnap.empty) {
        await addDoc(collection(db, 'pages'), {
          title: "Terms and Conditions",
          slug: "terms-and-conditions",
          content: `Welcome to ${siteSettings?.siteName || DEFAULT_BRAND_NAME}. By booking with us, you agree to...`,
          updatedAt: serverTimestamp()
        });
      }
      
      alert("Dummy tours, urgency points, and pages seeded successfully!");
    } catch (error) {
       console.error("Error seeding", error);
       alert("Failed to seed. Make sure you are an admin.");
    }
  };

  const ScheduleCalendar = () => {
    const [viewDate, setViewDate] = useState(new Date());
    const [selectedDate, setSelectedDate] = useState(new Date());
    // Data is managed by parent Admin component
    const loading = false;

    const monthStart = startOfMonth(viewDate);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);

    const calendarDays = eachDayOfInterval({
      start: startDate,
      end: endDate,
    });

    const getBookingsForDay = (day: Date) => {
      return bookings.filter(b => {
        try {
          const bookingDate = parseISO(b.date);
          return isSameDay(bookingDate, day);
        } catch (e) {
          return false;
        }
      });
    };

    const nextMonth = () => setViewDate(addMonths(viewDate, 1));
    const previousMonth = () => setViewDate(subMonths(viewDate, 1));
    const goToToday = () => {
      setViewDate(new Date());
      setSelectedDate(new Date());
    };

    const selectedDayBookings = getBookingsForDay(selectedDate);
    const totalGuests = selectedDayBookings.reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);
    const totalRevenue = selectedDayBookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);

    if (loading) return <div className="flex justify-center p-20"><Icons.Loader2 className="animate-spin text-primary" /></div>;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-[#15231C] tracking-tight">Tour Schedule Calendar</h2>
            <p className="text-sm text-[#5A6760] mt-1">View and manage your tour bookings by date.</p>
          </div>
          <button 
            onClick={() => setActiveMenu('bookings')}
            className="px-4 py-2.5 rounded-[8px] bg-white border border-[#E6DDD0] font-semibold text-xs text-[#15231C] hover:bg-[#FAF7F2] transition-all flex items-center gap-2 self-start sm:self-auto"
          >
            <Icons.List className="h-4 w-4 text-[#5A6760]" /> View All Bookings
          </button>
        </div>

        <div className="bg-white rounded-[10px] border border-[#E6DDD0] shadow-sm overflow-hidden p-6 md:p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2">
              <button onClick={previousMonth} className="p-2 hover:bg-[#FAF7F2] rounded-lg text-[#5A6760] hover:text-[#15231C] transition-all">
                <Icons.ChevronLeft className="h-5 w-5" />
              </button>
              <h3 className="text-lg font-semibold text-[#15231C] min-w-[160px] text-center">
                {format(viewDate, 'MMMM yyyy')}
              </h3>
              <button onClick={nextMonth} className="p-2 hover:bg-[#FAF7F2] rounded-lg text-[#5A6760] hover:text-[#15231C] transition-all">
                <Icons.ChevronRight className="h-5 w-5" />
              </button>
            </div>
            <button 
              onClick={goToToday}
              className="px-4 py-2 rounded-[8px] bg-[#163326] text-white font-semibold text-xs hover:bg-[#1E4433] transition-all flex items-center gap-2"
            >
              <Icons.Calendar className="h-4 w-4" /> Today
            </button>
          </div>

          <div className="grid grid-cols-7 gap-px rounded-[8px] overflow-hidden bg-[#E6DDD0] border border-[#E6DDD0]">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
              <div key={day} className="bg-[#FAF7F2] py-3 text-center">
                <span className="text-xs font-semibold text-[#5A6760]">{day}</span>
              </div>
            ))}
            
            {calendarDays.map((day, idx) => {
              const dayBookings = getBookingsForDay(day);
              const isSelected = isSameDay(day, selectedDate);
              const isCurrentMonth = isSameMonth(day, monthStart);
              const guestsCount = dayBookings.reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);

              return (
                <div 
                  key={idx}
                  onClick={() => setSelectedDate(day)}
                  className={cn(
                    "min-h-[120px] bg-white p-3.5 transition-all cursor-pointer relative",
                    !isCurrentMonth && "bg-[#FAF7F2]/50",
                    isSelected && "ring-2 ring-[#163326] ring-inset z-10 bg-[#FAF7F2]"
                  )}
                >
                  <div className="flex justify-between items-start mb-2">
                    <span className={cn(
                      "text-sm font-semibold transition-colors tabular-nums",
                      !isCurrentMonth ? "text-[#B5AEA2]" : isToday(day) ? "text-[#163326]" : "text-[#5A6760]",
                      isSelected && "text-[#163326]"
                    )}>
                      {format(day, 'd')}
                    </span>
                    {dayBookings.length > 0 && (
                      <div className={cn(
                        "h-2 w-2 rounded-full",
                        dayBookings.some(b => b.status === 'confirmed') ? "bg-[#163326]" : "bg-[#B86B1E]"
                      )} />
                    )}
                  </div>

                  {dayBookings.length > 0 && isCurrentMonth && (
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-[#15231C] leading-tight">
                        {dayBookings.length} booking{dayBookings.length > 1 ? 's' : ''}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-[#5A6760]">
                         <Icons.Users className="h-3 w-3" />
                         {guestsCount} people
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Day Details */}
        <div className="space-y-5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
           <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-[#15231C] tracking-tight">
                  {format(selectedDate, 'EEEE, MMMM d, yyyy')}
                </h3>
                <p className="text-sm text-[#5A6760]">
                  {selectedDayBookings.length} booking{selectedDayBookings.length !== 1 ? 's' : ''} scheduled
                </p>
              </div>
              <div className="flex items-center gap-8 bg-white px-6 py-4 rounded-[10px] border border-[#E6DDD0] shadow-sm">
                 <div className="text-right">
                    <p className="text-xs font-medium text-[#5A6760] mb-0.5">Total Guests</p>
                    <p className="text-xl font-semibold text-[#15231C] tabular-nums">{totalGuests}</p>
                 </div>
                 <div className="w-px h-9 bg-[#E6DDD0]" />
                 <div className="text-right">
                    <p className="text-xs font-medium text-[#5A6760] mb-0.5">Total Revenue</p>
                    <p className="text-xl font-semibold text-[#163326] tabular-nums">{formatPrice(totalRevenue)}</p>
                 </div>
              </div>
           </div>

           <div className="grid gap-4">
              {selectedDayBookings.map(booking => (
                <div key={booking.id} className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] shadow-sm hover:border-[#163326]/40 transition-all group flex flex-col md:flex-row md:items-center justify-between gap-6">
                   <div className="flex items-start gap-4">
                      <div className="h-11 w-11 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] flex items-center justify-center text-[#5A6760] group-hover:text-[#163326] transition-colors shrink-0">
                         <Icons.MapPin className="h-5 w-5" />
                      </div>
                      <div className="space-y-1">
                         <div className="flex items-center gap-2.5 flex-wrap">
                           <h4 className="font-semibold text-[#15231C] text-base">{booking.tourTitle}</h4>
                           <div className="flex gap-2">
                             <span className={cn(
                               "px-2.5 py-0.5 rounded-md text-xs font-semibold capitalize",
                               booking.status === 'confirmed' ? "bg-emerald-50 text-emerald-700" :
                               booking.status === 'cancelled' ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"
                             )}>
                               {booking.status}
                             </span>
                             {booking.bookingSource && (
                               <span className="px-2.5 py-0.5 rounded-md text-xs font-medium bg-[#FAF7F2] text-[#5A6760] border border-[#E6DDD0]">
                                 {booking.bookingSource}
                               </span>
                             )}
                           </div>
                         </div>
                         <div className="grid grid-cols-2 gap-x-8 gap-y-1">
                            <div className="flex items-center gap-2">
                               <span className="text-[10px] font-bold text-gray-400">Guest:</span>
                               <span className="text-xs font-black text-gray-700">{booking.customerData?.fullName || 'Guest'}</span>
                            </div>
                            <div className="flex items-center gap-2">
                               <span className="text-[10px] font-bold text-gray-400">Email:</span>
                               <span className="text-xs font-bold text-gray-700">{booking.customerData?.email || '—'}</span>
                            </div>
                            <div className="flex items-center gap-2">
                               <span className="text-[10px] font-bold text-gray-400">Guests:</span>
                               <span className="text-xs font-black text-gray-700">{(booking.participants?.adults || 0) + (booking.participants?.children || 0)}</span>
                            </div>
                            <div className="flex items-center gap-2">
                               <span className="text-[10px] font-bold text-gray-400">Total:</span>
                               <span className="text-xs font-black text-primary font-mono">{formatPrice(booking.totalAmount || 0)}</span>
                            </div>
                            <div className="flex items-center gap-2">
                               <span className="text-[10px] font-bold text-gray-400">Guide:</span>
                               <span className="text-xs font-black text-primary uppercase tracking-tight">{booking.assignedGuideName || 'Not Assigned'}</span>
                            </div>
                         </div>
                      </div>
                   </div>
                   <button 
                     onClick={() => {
                        setGlobalSelectedBooking(booking);
                        setOriginalBooking(booking);
                        setIsBookingDetailOpen(true);
                     }}
                     className="px-6 py-3 rounded-[8px] border-2 border-gray-50 text-gray-900 font-black text-xs uppercase tracking-widest hover:border-primary hover:text-primary transition-all self-end md:self-center"
                   >
                     View Details
                   </button>
                </div>
              ))}               {selectedDayBookings.length === 0 && (
                <div className="p-12 text-center bg-gray-50/50 rounded-[10px] border border-gray-100 border-dashed">
                  <p className="text-gray-400 font-bold text-sm uppercase tracking-widest">No tours scheduled for this day</p>
                </div>
              )}
           </div>
        </div>
      </div>
    );
  };

  const GuideManager = () => {
    const [guides, setGuides] = useState<Guide[]>([]);
    const [loading, setLoading] = useState(true);
    const [name, setName] = useState('');
    const [whatsapp, setWhatsapp] = useState('');
    const [editingGuide, setEditingGuide] = useState<Guide | null>(null);

    useEffect(() => {
      if (!currentUserProfile) return;
      const isSupplier = currentUserProfile.role === 'supplier';
      
      let q;
      if (isSupplier) {
        q = query(collection(db, 'guides'), where('supplierId', '==', currentUserProfile.uid), orderBy('name', 'asc'));
      } else {
        q = query(collection(db, 'guides'), orderBy('name', 'asc'));
      }

      const unsubscribe = onSnapshot(q, 
        (snapshot) => {
          setGuides(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Guide)));
          setLoading(false);
        },
        (error) => {
          console.error("Guide fetch error:", error);
          // Fallback if index missing
          if (isSupplier) {
            onSnapshot(query(collection(db, 'guides'), where('supplierId', '==', currentUserProfile.uid)), (snap) => {
               setGuides(snap.docs.map(d => ({ id: d.id, ...d.data() } as Guide)));
            });
          }
          setLoading(false);
        }
      );
      return unsubscribe;
    }, [currentUserProfile?.uid]);

    const handleSubmit = async (e: FormEvent) => {
      e.preventDefault();
      if (!currentUserProfile) return;

      try {
        if (editingGuide) {
          await updateDoc(doc(db, 'guides', editingGuide.id), {
            name,
            whatsapp,
          });
          setEditingGuide(null);
        } else {
          await addDoc(collection(db, 'guides'), {
            name,
            whatsapp,
            isActive: true,
            supplierId: currentUserProfile.role === 'supplier' ? currentUserProfile.uid : null,
            createdByAdmin: isAdminRole(currentUserProfile.role)
          });
        }
        setName('');
        setWhatsapp('');
      } catch (err) {
        handleFirestoreError(err, 'write' as any, editingGuide ? `guides/${editingGuide.id}` : 'guides');
      }
    };

    const toggleActive = async (guide: Guide) => {
      await updateDoc(doc(db, 'guides', guide.id), { isActive: !guide.isActive });
    };

    const handleDelete = async (id: string) => {
      if (confirm("Delete this guide?")) {
        try {
          await deleteDoc(doc(db, 'guides', id));
          alert("Guide deleted successfully");
        } catch (error) {
          console.error("Delete failed", error);
          alert("Failed to delete guide. Check permissions.");
        }
      }
    };

    if (loading) return <div className="flex justify-center p-20"><Icons.Loader2 className="animate-spin text-primary" /></div>;

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-[#15231C] tracking-tight">Drivers & Guides</h2>
            <p className="text-sm text-[#5A6760] mt-1">Manage your field team and their contact details.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] shadow-sm flex flex-col md:flex-row gap-4">
          <div className="flex-1 space-y-1.5">
            <label className="text-xs font-semibold text-[#5A6760]">Full Name</label>
            <input 
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Ketut Wijaya"
              className="w-full rounded-[8px] border border-[#E6DDD0] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-all bg-[#FAF7F2]"
            />
          </div>
          <div className="flex-1 space-y-1.5">
            <label className="text-xs font-semibold text-[#5A6760]">WhatsApp Number</label>
            <input 
              required
              value={whatsapp}
              onChange={e => setWhatsapp(e.target.value)}
              placeholder="e.g. 628123456789"
              className="w-full rounded-[8px] border border-[#E6DDD0] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-all bg-[#FAF7F2]"
            />
          </div>
          <div className="flex gap-2 self-end">
            <button type="submit" className="bg-[#163326] text-white px-5 py-2.5 rounded-[8px] font-semibold text-sm hover:bg-[#1E4433] transition-all">
              {editingGuide ? 'Update' : 'Add'} Driver/Guide
            </button>
            {editingGuide && (
              <button 
                type="button" 
                onClick={() => {
                  setEditingGuide(null);
                  setName('');
                  setWhatsapp('');
                }} 
                className="bg-white border border-[#E6DDD0] text-[#5A6760] px-4 py-2.5 rounded-[8px] font-semibold text-sm hover:bg-[#FAF7F2] transition-all"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {guides.map(guide => (
            <div key={guide.id} className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] shadow-sm hover:border-[#163326]/40 transition-all group">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3.5">
                  <div className="h-11 w-11 rounded-full bg-[#FAF7F2] flex items-center justify-center text-[#163326] font-semibold border border-[#E6DDD0]">
                    {guide.name.charAt(0)}
                  </div>
                  <div>
                    <h4 className="font-semibold text-[#15231C]">{guide.name}</h4>
                    <a 
                      href={`https://wa.me/${guide.whatsapp}`} 
                      target="_blank" 
                      rel="noreferrer"
                      className="text-xs font-medium text-[#163326] hover:underline flex items-center gap-1 mt-0.5"
                    >
                      <Phone className="h-3 w-3" /> +{guide.whatsapp}
                    </a>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                   <button 
                      onClick={() => {
                        setEditingGuide(guide);
                        setName(guide.name);
                        setWhatsapp(guide.whatsapp);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="p-2 text-primary hover:bg-[#FAF7F2] rounded-lg transition-all"
                      title="Edit"
                   >
                      <Icons.Edit2 className="h-4 w-4" />
                   </button>
                   <button 
                      onClick={() => toggleActive(guide)}
                      className={cn(
                        "p-2 rounded-lg transition-all",
                        guide.isActive ? "text-primary bg-[#FAF7F2] border border-[#E6DDD0]" : "text-gray-400 bg-gray-50 border border-gray-100"
                      )}
                      title={guide.isActive ? "Active" : "Inactive"}
                   >
                      <CheckCheck className="h-4 w-4" />
                   </button>
                   <button onClick={() => handleDelete(guide.id)} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all">
                      <Trash2 className="h-4 w-4" />
                   </button>
                </div>
              </div>
            </div>
          ))}
          {guides.length === 0 && (
            <div className="col-span-full p-20 text-center bg-gray-50/50 rounded-[10px] border border-gray-100 border-dashed">
               <p className="text-gray-400 font-bold text-xs uppercase tracking-widest">No guides or drivers registered yet.</p>
            </div>
          )}
        </div>
      </div>
    );
  };

  const LiveInventoryManager = () => {
    const [selectedTourId, setSelectedTourId] = useState<string>('all');
    const [selectedDate, setSelectedDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [inventoryItems, setInventoryItems] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [isBulkOpen, setIsBulkOpen] = useState(false);
    const [editingCapacityId, setEditingCapacityId] = useState<string | null>(null);
    const [tempCapacity, setTempCapacity] = useState<number>(0);

    useEffect(() => {
      let q = query(collection(db, "inventory"));
      if (selectedTourId !== 'all') {
        q = query(collection(db, "inventory"), where("tourId", "==", selectedTourId));
      }
      
      const unsub = onSnapshot(q, (snapshot) => {
        const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setInventoryItems(items);
      });
      return () => unsub();
    }, [selectedTourId]);

    const filteredInventory = useMemo(() => {
      // Map existing records by tourId + timeSlot
      const inventoryMap = new Map();
      inventoryItems.forEach(item => {
        if (item.date === selectedDate) {
          inventoryMap.set(`${item.tourId}_${item.timeSlot}`, item);
        }
      });

      // Show all tours or selected tour
      const toursToShow = selectedTourId === 'all' ? tours : tours.filter(t => t.id === selectedTourId);
      
      const dayRecords: any[] = [];
      toursToShow.forEach(tour => {
        const slots = tour.timeSlots?.length ? tour.timeSlots : ['daily'];
        slots.forEach(slot => {
          const existing = inventoryMap.get(`${tour.id}_${slot}`);
          if (existing) {
            dayRecords.push(existing);
          } else if (tour.maxCapacity || tour.slotCapacity) {
             dayRecords.push({
               id: `temp_${tour.id}_${slot}`,
               tourId: tour.id,
               date: selectedDate,
               timeSlot: slot,
               bookedCount: 0,
               maxCapacity: (tour.slotCapacity && slot !== 'daily') ? tour.slotCapacity : (tour.maxCapacity || 999),
               isPlaceholder: true
             });
          }
        });
      });

      return dayRecords;
    }, [inventoryItems, selectedDate, selectedTourId, tours]);

    const handleUpdateCapacity = async (item: any) => {
      if (tempCapacity < item.bookedCount) {
        alert("Capacity cannot be less than already booked spots.");
        return;
      }
      
      setLoading(true);
      try {
        const invId = item.isPlaceholder ? `${item.tourId}_${item.date}_${item.timeSlot}` : item.id;
        const invRef = doc(db, 'inventory', invId);
        
        if (item.isPlaceholder) {
          await setDoc(invRef, {
            tourId: item.tourId,
            date: item.date,
            timeSlot: item.timeSlot,
            bookedCount: 0,
            maxCapacity: tempCapacity,
            updatedAt: serverTimestamp()
          });
        } else {
          await updateDoc(invRef, {
            maxCapacity: tempCapacity,
            updatedAt: serverTimestamp()
          });
        }
        setEditingCapacityId(null);
      } catch (err) {
        console.error(err);
        alert("Failed to update capacity.");
      } finally {
        setLoading(false);
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-[#15231C] tracking-tight">Live Inventory</h2>
            <p className="text-sm text-[#5A6760] mt-1">Real-time occupancy tracking for {selectedDate}.</p>
          </div>
          <div className="flex items-center gap-2.5">
            <button 
              onClick={() => setSelectedDate(format(new Date(), 'yyyy-MM-dd'))}
              className="px-4 py-2.5 bg-white border border-[#E6DDD0] hover:bg-[#FAF7F2] text-[#15231C] rounded-[8px] text-xs font-semibold transition-all"
            >
              Today
            </button>
            <button 
              onClick={() => setIsBulkOpen(true)}
              className="px-4 py-2.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] text-xs font-semibold transition-all flex items-center gap-2"
            >
              <PlusCircle className="h-4 w-4" /> Bulk Setup
            </button>
          </div>
        </div>

        <div className="bg-white rounded-[10px] p-5 border border-[#E6DDD0] shadow-sm">
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5 flex-1 min-w-[220px]">
              <label className="text-xs font-semibold text-[#5A6760]">Filter by Tour</label>
              <select 
                value={selectedTourId}
                onChange={(e) => setSelectedTourId(e.target.value)}
                className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-all"
              >
                <option value="all">All Tours</option>
                {tours.map(t => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </select>
            </div>
            
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#5A6760]">View Date</label>
              <input 
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-all"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {filteredInventory.map((item) => {
            const tour = tours.find(t => t.id === item.tourId);
            const remaining = Math.max(0, item.maxCapacity - item.bookedCount);
            const percentage = Math.min(100, Math.round((item.bookedCount / item.maxCapacity) * 100));
            
            return (
              <div key={item.id} className={cn(
                "bg-white rounded-[10px] border p-6 shadow-sm hover:shadow-md transition-all group",
                item.isPlaceholder ? "border-gray-50 opacity-80" : "border-[#E6DDD0]"
              )}>
                <div className="flex justify-between items-start mb-4">
                  <div className={cn(
                    "h-10 w-10 rounded-[8px] flex items-center justify-center group-hover:scale-110 transition-transform",
                    item.isPlaceholder ? "bg-gray-50 text-gray-400" : "bg-[#FAF7F2] text-primary"
                  )}>
                    <Icons.Database className="h-5 w-5" />
                  </div>
                  <div className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold",
                    remaining === 0 ? "bg-red-50 text-red-600 border border-red-100" :
                    remaining <= 5 ? "bg-[#FAF7F2] text-orange-600 border border-[#E6DDD0]" :
                    "bg-[#FAF7F2] text-primary border border-[#E6DDD0]"
                  )}>
                    {remaining === 0 ? 'Sold Out' : `${remaining} Spots Left`}
                  </div>
                </div>

                <h3 className="font-black text-gray-900 leading-tight mb-1 line-clamp-1">{tour?.title || 'Unknown Tour'}</h3>
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">{item.date}</span>
                  <div className="h-1 w-1 rounded-full bg-gray-200" />
                  <span className="text-[10px] font-black text-primary uppercase tracking-widest">{item.timeSlot}</span>
                </div>

                <div className="space-y-3">
                  <div className="flex justify-between text-xs font-bold text-gray-500">
                    <span>{item.isPlaceholder ? 'Available' : 'Occupancy'}</span>
                    {editingCapacityId === item.id ? (
                      <div className="flex items-center gap-2">
                        <input 
                          type="number"
                          autoFocus
                          value={tempCapacity}
                          onChange={(e) => setTempCapacity(parseInt(e.target.value) || 0)}
                          className="w-16 bg-gray-50 border border-orange-500 rounded px-1 py-0.5 text-center text-xs font-bold outline-none"
                        />
                        <button onClick={() => handleUpdateCapacity(item)} disabled={loading} className="text-orange-500 p-0.5 hover:bg-[#FAF7F2] rounded">
                          {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                        </button>
                        <button onClick={() => setEditingCapacityId(null)} className="text-red-400 p-0.5 hover:bg-red-50 rounded">
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <div 
                        onClick={() => {
                          setTempCapacity(item.maxCapacity);
                          setEditingCapacityId(item.id);
                        }}
                        className="text-gray-900 cursor-pointer hover:bg-gray-50 px-1 rounded transition-colors"
                        title="Click to edit capacity"
                      >
                        {item.bookedCount} / {item.maxCapacity}
                      </div>
                    )}
                  </div>
                  <div className="h-2 w-full bg-gray-50 rounded-full overflow-hidden border border-gray-100">
                    <div 
                      className={cn(
                        "h-full transition-all duration-1000",
                        percentage > 90 ? "bg-red-500" : percentage > 70 ? "bg-orange-500" : "bg-primary"
                      )} 
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>

                <div className="mt-6 pt-6 border-t border-gray-50 flex items-center justify-between">
                   {item.isPlaceholder ? (
                     <div className="text-[9px] font-black text-orange-400 uppercase tracking-widest flex items-center gap-1">
                       <Icons.CheckCircle2 className="h-3 w-3" /> Fully Available
                     </div>
                   ) : (
                     <button 
                       onClick={() => {
                          if (confirm(`Reset inventory for ${tour?.title} on ${item.date}?`)) {
                             updateDoc(doc(db, "inventory", item.id), { bookedCount: 0 });
                          }
                       }}
                       className="text-[9px] font-black text-red-400 uppercase tracking-widest hover:text-red-600 transition-colors"
                     >
                       Reset Count
                     </button>
                   )}
                   <div className="text-[9px] font-black text-gray-200 uppercase tracking-widest">
                     ID: {tour?.id?.substring(0, 4)}
                   </div>
                </div>
              </div>
            );
          })}
          
          {filteredInventory.length === 0 && (
            <div className="col-span-full bg-white p-20 rounded-[10px] border border-dashed border-gray-200 text-center">
              <Icons.Database className="h-10 w-10 text-gray-200 mx-auto mb-4" />
              <p className="text-gray-400 font-bold uppercase text-xs tracking-widest">No tours found with capacity limits.</p>
              <p className="text-[10px] text-gray-400 mt-1 italic">Set a Daily Capacity in the Pricing tab of a tour to track inventory.</p>
            </div>
          )}
        </div>

        <BulkAvailabilityModal 
          isOpen={isBulkOpen}
          onClose={() => setIsBulkOpen(false)}
          tours={tours}
        />
      </div>
    );

  };

  const BookingManager = ({ initialView }: { initialView?: 'list' | 'daily' | 'calendar' }) => {
    if (Date.now() < 0) console.log(OldBookingManagerReserved);
    return (
      <BookingManagementPanel
        setGlobalSelectedBooking={setGlobalSelectedBooking}
        setOriginalBooking={setOriginalBooking}
        setIsBookingDetailOpen={setIsBookingDetailOpen}
        setAssignBooking={setAssignBooking}
        setIsAssignOpen={setIsAssignOpen}
        handlePrintManifest={handlePrintManifest}
        updateBookingStatus={updateBookingStatus}
        handleDeleteBooking={handleDeleteBooking}
        allGuides={allGuides}
        currentUserProfile={currentUserProfile}
        bookings={bookings}
        initialView={initialView}
        tours={tours}
      />
    );
  };

  const OldBookingManagerReserved = ({ initialView }: { initialView?: 'list' | 'daily' | 'calendar' }) => {
    const [viewMode, setViewMode] = useState<'list' | 'daily' | 'calendar'>(initialView || 'list');
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);
    const [filterStatus, setFilterStatus] = useState<string>('all');
    const [filterScheduled, setFilterScheduled] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState('');

    useEffect(() => {
      if (initialView) {
        setViewMode(initialView);
      }
    }, [initialView]);

    // Daily dispatch view states
    const [selectedDailyDate, setSelectedDailyDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [dispatchFilter, setDispatchFilter] = useState<string>('all');

    // Calendar view states
    const [viewDate, setViewDate] = useState(new Date());
    const [selectedDate, setSelectedDate] = useState(new Date());

    const guides = allGuides;

    const daysAroundSelected = useMemo(() => {
      try {
        const pivotStr = selectedDailyDate || format(new Date(), 'yyyy-MM-dd');
        const pivotDate = parseISO(pivotStr);
        return Array.from({ length: 7 }).map((_, i) => {
          const d = addDays(pivotDate, i - 3);
          const dateStr = format(d, 'yyyy-MM-dd');
          const dayName = format(d, 'EEE');
          const dayNum = format(d, 'd');
          
          const count = bookings
            .filter(b => b.date === dateStr)
            .filter(b => {
              if (currentUserProfile?.role === 'supplier') {
                return b.supplierId === currentUserProfile.uid;
              }
              return true;
            })
            .filter(b => b.status !== 'cancelled').length;
          
          return {
            dateStr,
            dayName,
            dayNum,
            count,
            isCurrent: dateStr === selectedDailyDate,
            isToday: dateStr === format(new Date(), 'yyyy-MM-dd')
          };
        });
      } catch (e) {
        return [];
      }
    }, [selectedDailyDate, bookings, currentUserProfile]);

    const dailyStats = useMemo(() => {
      const activeForDay = bookings
        .filter(b => b.date === selectedDailyDate)
        .filter(b => {
          if (currentUserProfile?.role === 'supplier') {
            return b.supplierId === currentUserProfile.uid;
          }
          return true;
        });
      const total = activeForDay.length;
      const cancelledCount = activeForDay.filter(b => b.status === 'cancelled').length;
      const activeCount = total - cancelledCount;
      
      const totalPax = activeForDay
        .filter(b => b.status !== 'cancelled')
        .reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);
        
      const assigned = activeForDay
        .filter(b => b.status !== 'cancelled' && b.assignedGuideId)
        .length;
        
      const unassigned = activeCount - assigned;
      
      return {
        total,
        totalPax,
        assigned,
        activeCount,
        unassigned,
        cancelledCount
      };
    }, [bookings, selectedDailyDate, currentUserProfile]);

    const filteredBookingsForSelectedDay = useMemo(() => {
      const dayBookings = bookings
        .filter(b => b.date === selectedDailyDate)
        .filter(b => {
          if (currentUserProfile?.role === 'supplier') {
            return b.supplierId === currentUserProfile.uid;
          }
          return true;
        });
      
      return dayBookings.filter(b => {
        if (dispatchFilter === 'all') return true;
        if (dispatchFilter === 'unassigned') return b.status !== 'cancelled' && !b.assignedGuideId;
        if (dispatchFilter === 'assigned') return b.status !== 'cancelled' && b.assignedGuideId;
        if (dispatchFilter === 'cancelled') return b.status === 'cancelled';
        return true;
      });
    }, [bookings, selectedDailyDate, dispatchFilter, currentUserProfile]);

    // Calendar Calculations
    const monthStart = startOfMonth(viewDate);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);

    const calendarDays = eachDayOfInterval({
      start: startDate,
      end: endDate,
    });

    const getBookingsForDay = (day: Date) => {
      const dayStr = format(day, 'yyyy-MM-dd');
      return bookings
        .filter(b => b.date === dayStr)
        .filter(b => {
          if (currentUserProfile?.role === 'supplier') {
            return b.supplierId === currentUserProfile.uid;
          }
          return true;
        })
        .filter(b => filterStatus === 'all' || b.status === filterStatus)
        .filter(b => {
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return (
            b.id.toLowerCase().includes(q) || 
            b.customerData.fullName.toLowerCase().includes(q) || 
            b.customerData.email.toLowerCase().includes(q) ||
            (b.tourTitle || '').toLowerCase().includes(q) ||
            (b.customerData.phone || '').toLowerCase().includes(q)
          );
        });
    };

    const nextMonth = () => setViewDate(addMonths(viewDate, 1));
    const previousMonth = () => setViewDate(subMonths(viewDate, 1));
    const goToToday = () => {
      setViewDate(new Date());
      setSelectedDate(new Date());
    };

    const selectedDayBookings = getBookingsForDay(selectedDate);
    const totalGuests = selectedDayBookings.reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);
    const totalRevenue = selectedDayBookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);

    const filteredBookings = useMemo(() => {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const tomorrowStr = format(addDays(new Date(), 1), 'yyyy-MM-dd');

      return bookings
        .filter(b => {
          if (currentUserProfile?.role === 'supplier') {
            return b.supplierId === currentUserProfile.uid;
          }
          return true;
        })
        .filter(b => filterStatus === 'all' || b.status === filterStatus)
        .filter(b => {
          if (filterScheduled === 'all') return true;
          if (filterScheduled === 'today') return b.date === todayStr;
          if (filterScheduled === 'tomorrow') return b.date === tomorrowStr;
          if (filterScheduled === 'other') return b.date !== todayStr && b.date !== tomorrowStr;
          return true;
        })
        .filter(b => {
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return (
            b.id.toLowerCase().includes(q) || 
            b.customerData.fullName.toLowerCase().includes(q) || 
            b.customerData.email.toLowerCase().includes(q) ||
            (b.tourTitle || '').toLowerCase().includes(q) ||
            (b.customerData.phone || '').toLowerCase().includes(q)
          );
        })
        .sort((a, b) => {
          const dateA = new Date(a.date);
          const dateB = new Date(b.date);
          return dateB.getTime() - dateA.getTime(); // newest first
        });
    }, [bookings, filterStatus, filterScheduled, searchQuery, currentUserProfile]);

    const handleQuickStatusChange = async (booking: Booking, newStatus: any) => {
      try {
        const newLog: BookingLog = {
          timestamp: new Date().toISOString(),
          message: `Booking Status updated to: ${newStatus.toUpperCase()}`,
          type: 'status_change',
          userName: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin'
        };

        await updateDoc(doc(db, 'bookings', booking.id), {
          status: newStatus,
          updatedAt: serverTimestamp(),
          logs: [...(booking.logs || []), newLog]
        });
        alert(`Status updated to ${newStatus.toUpperCase()}`);
      } catch (err) {
        console.error(err);
        alert("Failed to change status.");
      }
    };

    // Calculate quick stats
    const stats = useMemo(() => {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const active = bookings.filter(b => {
        if (currentUserProfile?.role === 'supplier') {
          return b.supplierId === currentUserProfile.uid;
        }
        return true;
      });
      const todayBookings = active.filter(b => b.date === todayStr && b.status !== 'cancelled').length;
      const totalAmount = active.filter(b => b.status === 'confirmed' || b.status === 'completed')
                                .reduce((acc, current) => acc + (current.totalAmount || 0), 0);
      return {
        total: active.length,
        pending: active.filter(b => b.status === 'pending').length,
        today: todayBookings,
        revenue: totalAmount
      };
    }, [bookings, currentUserProfile]);


  
    return (
      <div className="space-y-6 text-gray-850 font-sans">
        
        {/* Simple Top KPI Stat Badges */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-[8px] border border-gray-100 shadow-xs">
            <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Total Bookings</p>
            <p className="text-xl font-black text-gray-900 mt-1">{stats.total}</p>
          </div>
          <div className="bg-white p-4 rounded-[8px] border border-gray-100 shadow-xs">
            <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Pending Bookings</p>
            <p className="text-xl font-black text-amber-600 mt-1">{stats.pending}</p>
          </div>
          <div className="bg-white p-4 rounded-[8px] border border-gray-100 shadow-xs">
            <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Active Trips Today</p>
            <p className="text-xl font-black text-primary mt-1">{stats.today}</p>
          </div>
          <div className="bg-white p-4 rounded-[8px] border border-gray-100 shadow-xs">
            <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Settled Revenue</p>
            <p className="text-xl font-black text-primary mt-1">{formatPrice(stats.revenue)}</p>
          </div>
        </div>

        {/* Simplified Header and Filters panel */}
        <div className="bg-white rounded-[10px] p-6 border border-gray-100 shadow-xs space-y-6">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 pb-2">
            <div className="space-y-1">
              <h2 className="text-xl font-black text-gray-900 tracking-tight">
                Booking Management
              </h2>
              <p className="text-xs text-gray-400 font-medium">Simple workspace to manage guest lists, assign guides, and track status.</p>
            </div>

            <div className="flex items-center gap-1 bg-gray-55 p-1 rounded-lg border border-gray-100 self-start xl:self-auto">
              <button 
                onClick={() => setViewMode('list')}
                className={cn(
                  "px-3.5 py-1.5 rounded-md text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer",
                  viewMode === 'list' 
                    ? "bg-white text-primary shadow-xs border border-gray-200" 
                    : "text-gray-400 hover:text-gray-655"
                )}
              >
                <Icons.List className="h-3.5 w-3.5" />
                List View
              </button>
              <button 
                onClick={() => setViewMode('daily')}
                className={cn(
                  "px-3.5 py-1.5 rounded-md text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer",
                  viewMode === 'daily' 
                    ? "bg-white text-primary shadow-xs border border-gray-200" 
                    : "text-gray-400 hover:text-gray-655"
                )}
              >
                <Icons.Clock4 className="h-3.5 w-3.5" />
                Daily/Dispatch
              </button>
              <button 
                onClick={() => setViewMode('calendar')}
                className={cn(
                  "px-3.5 py-1.5 rounded-md text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer",
                  viewMode === 'calendar' 
                    ? "bg-white text-primary shadow-xs border border-gray-200" 
                    : "text-gray-400 hover:text-gray-655"
                )}
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                Calendar View
              </button>
            </div>
            
            <div className="flex-1 max-w-md">
              <div className="relative">
                <Icons.Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input 
                  type="text"
                  placeholder="Search guests, email, or tour..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-11 pr-10 py-2.5 bg-gray-55 border border-transparent rounded-[8px] text-xs font-bold focus:border-primary focus:bg-white focus:ring-0 outline-none transition-all shadow-inner"
                />
                {searchQuery && (
                  <button 
                    onClick={() => setSearchQuery('')}
                    className="absolute right-4 top-1/2 -translate-y-1/2 p-1 hover:bg-gray-200 rounded-full transition-colors"
                  >
                    <Icons.X className="h-3.5 w-3.5 text-gray-400" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-4 border-t border-gray-105">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider block font-sans">By Status:</span>
              <select
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
                className="bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-black uppercase tracking-wider outline-none text-gray-700 font-sans"
              >
                <option value="all">All Statuses</option>
                <option value="pending">🟡 Pending</option>
                <option value="review_required">🟣 Review Required</option>
                <option value="confirmed">🟢 Confirmed</option>
                <option value="completed">💙 Completed</option>
                <option value="cancelled">🔴 Cancelled</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider block font-sans">Scheduled:</span>
              <select
                value={filterScheduled}
                onChange={e => setFilterScheduled(e.target.value)}
                className="bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-black uppercase tracking-wider outline-none text-gray-700 font-sans"
              >
                <option value="all">All Scheduled</option>
                <option value="today">Today</option>
                <option value="tomorrow">Tomorrow</option>
                <option value="other">Other Day</option>
              </select>
            </div>

            <div className="ml-auto text-xs font-bold text-gray-400 uppercase tracking-widest font-sans">
              Showing {filteredBookings.length} bookings
            </div>
          </div>
        </div>
  
        {/* Transparent global backdrop to close any active row dropdown overlay */}
        {openMenuId && (
          <div 
            className="fixed inset-0 z-40 bg-transparent" 
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(null);
            }} 
          />
        )}

        {viewMode === 'list' && (
          <>
            <div className="hidden lg:block bg-white rounded-[10px] border border-gray-100 shadow-sm overflow-hidden min-h-[300px]">
          <div className="overflow-x-auto overflow-y-visible">
            <table className="w-full text-left font-sans border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest min-w-[140px]">ID / Date Info</th>
                  <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest min-w-[160px]">Customer</th>
                  <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest min-w-[200px]">Tour & Package</th>
                  <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest min-w-[100px]">Financials</th>
                  {isAdminRole(currentUserProfile?.role) && (
                    <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest min-w-[120px]">Supplier</th>
                  )}
                  <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest min-w-[100px]">Source</th>
                  <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest min-w-[120px]">Status</th>
                  <th className="px-5 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center min-w-[120px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filteredBookings.map((booking, idx) => {
                  const isLastRows = idx >= filteredBookings.length - 2 && filteredBookings.length > 2;
                  return (
                    <tr 
                      key={booking.id} 
                      className="hover:bg-gray-50/60 transition-colors cursor-pointer group" 
                      onClick={() => { 
                        setGlobalSelectedBooking(booking); 
                        setOriginalBooking(booking); 
                        setIsBookingDetailOpen(true); 
                      }}
                    >
                      <td className="px-5 py-5 border-r border-gray-50">
                        <div className="flex flex-col gap-1">
                          <span className="font-mono text-[10px] font-black text-primary tracking-tighter uppercase leading-none">#{booking.id.slice(-8)}</span>
                          <span className="text-xs font-black text-gray-900 uppercase tracking-tight">{booking.date}</span>
                          {booking.time && (
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <Icons.Clock className="h-3.5 w-3.5 text-gray-300" />
                              <span className="text-[10px] text-gray-400 font-bold">{booking.time}</span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-5 border-r border-gray-50">
                        <div className="flex flex-col">
                          <span className="text-xs font-black text-gray-900 group-hover:text-primary transition-colors leading-tight">{booking.customerData.fullName}</span>
                          <span className="text-[10px] text-gray-400 font-bold tracking-tight mt-0.5">{booking.customerData.email}</span>
                        </div>
                      </td>
                      <td className="px-5 py-5 border-r border-gray-50">
                        <div className="max-w-[220px]">
                          <span className="text-xs font-black text-gray-900 block truncate leading-tight mb-1">{booking.tourTitle}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-bold text-primary uppercase tracking-wider">{booking.packageName}</span>
                          </div>
                          {booking.assignedGuideName && (
                            <div className="mt-1 flex items-center gap-1 bg-blue-50 border border-blue-100 rounded-md py-0.5 px-1.5 w-fit">
                              <Icons.User className="h-2.5 w-2.5 text-blue-500" />
                              <span className="text-[8px] font-black text-blue-600 uppercase tracking-wide">
                                {booking.assignedGuideName}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-5 border-r border-gray-50">
                        <div className="flex flex-col">
                          <span className="text-sm font-black text-gray-900 leading-none mb-1">{formatPrice(booking.totalAmount)}</span>
                          <span className="text-[9px] text-gray-400 font-black uppercase tracking-widest">{(booking.paymentMethod || 'manual').replace('_', ' ')}</span>
                        </div>
                      </td>
                      {isAdminRole(currentUserProfile?.role) && (
                        <td className="px-5 py-5 border-r border-gray-50">
                          <div className="flex flex-col">
                            <span className="text-xs font-black text-blue-600 truncate max-w-[120px]">{booking.supplierName || 'System'}</span>
                            <span className="text-[9px] text-gray-400 font-bold uppercase mt-0.5">Vendor</span>
                          </div>
                        </td>
                      )}
                      <td className="px-5 py-5 border-r border-gray-50">
                        <div className="flex flex-col">
                          <span className={cn(
                            "text-[8px] font-black uppercase px-2 py-0.5 rounded-md w-fit mb-0.5 border tracking-[0.05em]",
                            booking.bookingSource === 'Klook' ? "bg-[#FAF7F2] text-orange-600 border-[#E6DDD0]" :
                            booking.bookingSource === 'Viator' ? "bg-yellow-50 text-yellow-600 border-yellow-100" :
                            booking.bookingSource === 'GetYourGuide' ? "bg-red-50 text-red-600 border-red-100" :
                            booking.bookingSource === 'Manual' ? "bg-purple-50 text-purple-600 border-purple-100" :
                            booking.bookedBy?.role === 'agent' ? "bg-blue-50 text-blue-600 border-blue-100" :
                            "bg-[#FAF7F2] text-primary border-[#E6DDD0]"
                          )}>
                            {booking.bookingSource || (booking.bookedBy ? booking.bookedBy.role : 'Direct')}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-5 border-r border-gray-50">
                        <div className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-[0.05em]",
                          booking.status === 'completed' ? "bg-blue-50 text-blue-700 border border-blue-100" :
                          booking.status === 'confirmed' ? "bg-[#FAF7F2] text-orange-700 border border-[#E6DDD0]" :
                          booking.status === 'cancelled' ? "bg-red-50 text-red-700 border-red-100" :
                          booking.status === 'review_required' ? "bg-blue-50 text-blue-700 border border-blue-100 animate-pulse" :
                          "bg-amber-50 text-amber-700 border-amber-100"
                        )}>
                          <div className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            booking.status === 'completed' ? "bg-blue-500" :
                            booking.status === 'confirmed' ? "bg-orange-500" :
                            booking.status === 'cancelled' ? "bg-red-500" :
                            booking.status === 'review_required' ? "bg-blue-500" :
                            "bg-amber-500"
                          )} />
                          {booking.status.replace('_', ' ')}
                        </div>
                      </td>
                      <td className="px-5 py-5 text-center">
                        <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1">
                            {/* Primary, clean details callout */}
                            <button
                              onClick={() => {
                                setGlobalSelectedBooking(booking);
                                setOriginalBooking(booking);
                                setIsBookingDetailOpen(true);
                              }}
                              className="px-2.5 py-1.5 hover:bg-gray-100 text-gray-700 hover:text-black border border-gray-200 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all"
                              title="Full Details"
                            >
                              Open
                            </button>
                            
                            {/* Interactive, premium actions dropdown menu */}
                            <button
                              onClick={() => setOpenMenuId(openMenuId === booking.id ? null : booking.id)}
                              className={cn(
                                "p-1.5 rounded-lg border transition-all text-gray-500 hover:text-black",
                                openMenuId === booking.id ? "bg-gray-100 border-gray-300" : "bg-white border-gray-200 hover:bg-gray-50"
                              )}
                              title="All Contextual Actions"
                            >
                              <Icons.MoreHorizontal className="h-4 w-4" />
                            </button>
                          </div>

                          {openMenuId === booking.id && (
                            <div className={cn(
                              "absolute right-0 w-60 rounded-[8px] bg-white border border-gray-200 shadow-2xl z-50 overflow-visible py-1 text-left animate-in fade-in slide-in-from-top-1 duration-150",
                              isLastRows ? "bottom-full mb-2" : "top-full mt-2"
                            )}>
                              <div className="px-3.5 py-2 text-[8px] font-black text-gray-400 uppercase border-b border-gray-50 tracking-widest flex justify-between items-center bg-gray-50">
                                <span>Ref: #{booking.id.slice(-6).toUpperCase()}</span>
                                <span className="font-bold text-primary">{booking.date}</span>
                              </div>

                              <button
                                onClick={() => {
                                  setGlobalSelectedBooking(booking);
                                  setOriginalBooking(booking);
                                  setIsBookingDetailOpen(true);
                                  setOpenMenuId(null);
                                }}
                                className="w-full px-4 py-2 text-xs text-gray-700 hover:bg-gray-50 hover:text-black flex items-center gap-2.5 font-bold transition-colors"
                              >
                                <Icons.ExternalLink className="h-3.5 w-3.5 text-gray-400" />
                                Edit Booking Details
                              </button>

                              <button
                                onClick={() => {
                                  handlePrintManifest(booking);
                                  setOpenMenuId(null);
                                }}
                                className="w-full px-4 py-2 text-xs text-gray-700 hover:bg-gray-50 hover:text-black flex items-center gap-2.5 font-bold transition-colors"
                              >
                                <Icons.Printer className="h-3.5 w-3.5 text-gray-400" />
                                Print Manifest Sheet
                              </button>

                              <button
                                disabled={loadingStates.sendingWA}
                                onClick={async () => {
                                  setOpenMenuId(null);
                                  const template = commSettings?.whatsappTemplates?.booking_confirmation?.message || 
                                    "Hello {{customerName}}, your booking for {{tourTitle}} on {{date}} is confirmed.";
                                  const message = generateBookingMessage(template, booking);
                                  try {
                                    await sendCustomWhatsApp(booking.customerData.phone || '', message);
                                    alert("Message sent successfully via Whapi!");
                                  } catch (err) {
                                    console.error('[WhatsApp] API Error:', err);
                                    const link = getWhatsAppLink(booking.customerData.phone || '', message);
                                    window.open(link, '_blank', 'noopener,noreferrer');
                                  }
                                }}
                                className="w-full px-4 py-2 text-xs text-gray-700 hover:bg-gray-50 hover:text-black flex items-center gap-2.5 font-bold transition-colors disabled:opacity-50"
                              >
                                <Icons.MessageSquare className="h-3.5 w-3.5 text-orange-500" />
                                Send Guest WhatsApp
                              </button>

                              <button
                                onClick={() => {
                                  setAssignBooking(booking);
                                  setIsAssignOpen(true);
                                  setOpenMenuId(null);
                                }}
                                className="w-full px-4 py-2 text-xs text-gray-700 hover:bg-gray-50 hover:text-black flex items-center gap-2.5 font-bold transition-colors"
                              >
                                <Icons.Share2 className="h-3.5 w-3.5 text-blue-500" />
                                Assign Guide
                              </button>

                              {(booking.status === 'confirmed' || isAdminRole(currentUserProfile?.role)) && (
                                <div className="border-t border-gray-100 my-1" />
                              )}

                              {booking.status === 'confirmed' && (
                                <button
                                  disabled={loadingStates.statusUpdating}
                                  onClick={async () => {
                                    setOpenMenuId(null);
                                    await updateBookingStatus(booking.id, 'completed');
                                  }}
                                  className="w-full px-4 py-1.5 text-xs text-blue-600 hover:bg-blue-50 flex items-center gap-2.5 font-bold transition-colors disabled:opacity-50"
                                >
                                  {loadingStates.statusUpdating ? <Icons.Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icons.CheckCircle2 className="h-3.5 w-3.5 text-blue-500" />}
                                  Mark as Completed
                                </button>
                              )}

                              {isAdminRole(currentUserProfile?.role) && (
                                <>
                                  {booking.status !== 'confirmed' && booking.status !== 'completed' && (
                                    <button 
                                      onClick={async () => {
                                        setOpenMenuId(null);
                                        await updateBookingStatus(booking.id, 'confirmed');
                                      }} 
                                      className="w-full px-4 py-2 text-xs text-primary hover:bg-[#FAF7F2] flex items-center gap-2.5 font-bold transition-colors"
                                    >
                                      <Icons.CheckCircle className="h-3.5 w-3.5 text-orange-500" />
                                      Confirm Payment
                                    </button>
                                  )}
                                  
                                  {booking.status !== 'cancelled' && (
                                    <button 
                                      onClick={async () => {
                                        setOpenMenuId(null);
                                        await updateBookingStatus(booking.id, 'cancelled');
                                      }} 
                                      className="w-full px-4 py-2 text-xs text-red-650 hover:bg-red-55 flex items-center gap-2.5 font-bold transition-colors"
                                    >
                                      <Icons.XCircle className="h-3.5 w-3.5 text-red-500" />
                                      Cancel Booking
                                    </button>
                                  )}

                                  <button 
                                    onClick={async () => {
                                      setOpenMenuId(null);
                                      if (confirm("Permanently delete this booking record? This structural mutation cannot be undone.")) {
                                        await handleDeleteBooking(booking.id);
                                      }
                                    }} 
                                    className="w-full px-4 py-2 text-xs text-red-705 hover:bg-red-55 flex items-center gap-2.5 font-black transition-colors pt-2 border-t border-gray-100"
                                  >
                                    <Icons.Trash2 className="h-3.5 w-3.5 text-red-600" />
                                    Delete Permanently
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredBookings.length === 0 && (
              <div className="p-20 text-center text-gray-400 font-bold uppercase text-xs tracking-widest">
                No bookings found matching current options.
              </div>
            )}
          </div>
        </div>

        {/* Mobile Interface (md and down) - Beautiful Card Layout */}
        <div className="block lg:hidden space-y-4">
          {filteredBookings.map((booking) => (
            <div 
              key={booking.id}
              className="bg-white rounded-[8px] border border-gray-200 shadow-xs p-5 space-y-4 relative hover:border-primary transition-all cursor-pointer"
              onClick={() => { 
                setGlobalSelectedBooking(booking); 
                setOriginalBooking(booking); 
                setIsBookingDetailOpen(true); 
              }}
            >
              {/* Mobile Card Header */}
              <div className="flex items-center justify-between border-b border-gray-50 pb-3 mt-0.5">
                <div className="flex flex-col">
                  <span className="font-mono text-xs font-black text-primary tracking-tight leading-none uppercase">#{booking.id.slice(-8)}</span>
                  <span className="text-[9px] text-gray-400 font-bold mt-1 uppercase tracking-wider">
                    Source: <span className="text-gray-600 font-black">{booking.bookingSource || 'Direct'}</span>
                  </span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <span className={cn(
                    "px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-[0.05em] border-gray-200 border",
                    booking.status === 'completed' ? "bg-blue-50 text-blue-700" :
                    booking.status === 'confirmed' ? "bg-[#FAF7F2] text-orange-700" :
                    booking.status === 'cancelled' ? "bg-red-50 text-red-700" :
                    booking.status === 'review_required' ? "bg-blue-50 text-blue-700 animate-pulse" :
                    "bg-amber-50 text-amber-700"
                  )}>
                    {booking.status.replace('_', ' ')}
                  </span>
                  
                  {/* Dropdown triggers for mobile card actions */}
                  <div className="relative">
                    <button 
                      onClick={() => setOpenMenuId(openMenuId === booking.id ? null : booking.id)}
                      className={cn(
                        "p-1.5 rounded-lg border transition-all text-gray-500 hover:text-black",
                        openMenuId === booking.id ? "bg-gray-100 border-gray-300" : "bg-white border-gray-200"
                      )}
                    >
                      <Icons.MoreVertical className="h-4 w-4" />
                    </button>
                    
                    {openMenuId === booking.id && (
                      <div className="absolute right-0 mt-2 w-56 rounded-[8px] bg-white border border-gray-200 shadow-xl z-50 overflow-hidden py-1 text-left animate-in fade-in slide-in-from-top-1 duration-150">
                        <button
                          onClick={() => {
                            setGlobalSelectedBooking(booking);
                            setOriginalBooking(booking);
                            setIsBookingDetailOpen(true);
                            setOpenMenuId(null);
                          }}
                          className="w-full px-4 py-2.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 font-bold transition-colors"
                        >
                          <Icons.ExternalLink className="h-3.5 w-3.5 text-gray-400" />
                          View / Edit Details
                        </button>

                        <button
                          onClick={() => {
                            handlePrintManifest(booking);
                            setOpenMenuId(null);
                          }}
                          className="w-full px-4 py-2.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 font-bold transition-colors"
                        >
                          <Icons.Printer className="h-3.5 w-3.5 text-gray-400" />
                          Print Manifest Sheet
                        </button>

                        <button
                          disabled={loadingStates.sendingWA}
                          onClick={async () => {
                            setOpenMenuId(null);
                            const template = commSettings?.whatsappTemplates?.booking_confirmation?.message || 
                              "Hello {{customerName}}, your booking for {{tourTitle}} on {{date}} is confirmed.";
                            const message = generateBookingMessage(template, booking);
                            try {
                              await sendCustomWhatsApp(booking.customerData.phone || '', message);
                              alert("Message sent successfully!");
                            } catch (err) {
                              const link = getWhatsAppLink(booking.customerData.phone || '', message);
                              window.open(link, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className="w-full px-4 py-2.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 font-bold transition-colors"
                        >
                          <Icons.MessageSquare className="h-3.5 w-3.5 text-orange-500" />
                          WhatsApp Customer
                        </button>

                        <button
                          onClick={() => {
                            setAssignBooking(booking);
                            setIsAssignOpen(true);
                            setOpenMenuId(null);
                          }}
                          className="w-full px-4 py-2.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 font-bold transition-colors"
                        >
                          <Icons.Share2 className="h-3.5 w-3.5 text-blue-500" />
                          Assign Guide
                        </button>

                        {(booking.status === 'confirmed' || isAdminRole(currentUserProfile?.role)) && (
                          <div className="border-t border-gray-100 my-1" />
                        )}

                        {booking.status === 'confirmed' && (
                          <button
                            onClick={async () => {
                              setOpenMenuId(null);
                              await updateBookingStatus(booking.id, 'completed');
                            }}
                            className="w-full px-4 py-2.5 text-xs text-blue-600 hover:bg-blue-50 flex items-center gap-2.5 font-bold transition-colors"
                          >
                            <Icons.CheckCircle2 className="h-3.5 w-3.5 text-blue-500" />
                            Mark as Completed
                          </button>
                        )}

                        {isAdminRole(currentUserProfile?.role) && (
                          <>
                            {booking.status !== 'confirmed' && booking.status !== 'completed' && (
                              <button 
                                onClick={async () => {
                                  setOpenMenuId(null);
                                  await updateBookingStatus(booking.id, 'confirmed');
                                }} 
                                className="w-full px-4 py-2.5 text-xs text-primary hover:bg-[#FAF7F2] flex items-center gap-2.5 font-bold transition-colors"
                              >
                                <Icons.CheckCircle className="h-3.5 w-3.5 text-orange-500" />
                                Confirm Payment
                              </button>
                            )}
                            
                            {booking.status !== 'cancelled' && (
                              <button 
                                onClick={async () => {
                                  setOpenMenuId(null);
                                  await updateBookingStatus(booking.id, 'cancelled');
                                }} 
                                className="w-full px-4 py-2.5 text-xs text-red-650 hover:bg-red-50 flex items-center gap-2.5 font-bold transition-colors"
                              >
                                <Icons.XCircle className="h-3.5 w-3.5 text-red-500" />
                                Cancel Booking
                              </button>
                            )}

                            <button 
                              onClick={async () => {
                                setOpenMenuId(null);
                                if (confirm("Permanently delete this booking record?")) {
                                  await handleDeleteBooking(booking.id);
                                }
                              }} 
                              className="w-full px-4 py-2.5 text-xs text-red-700 hover:bg-red-55 flex items-center gap-2.5 font-black transition-colors pt-2 border-t border-gray-100"
                            >
                              <Icons.Trash2 className="h-3.5 w-3.5 text-red-600" />
                              Delete Permanently
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              
              {/* Mobile Card Body details */}
              <div className="grid grid-cols-2 gap-3 pb-1 text-left font-sans">
                <div className="col-span-2">
                  <h5 className="text-[9px] font-black text-gray-400 uppercase tracking-wider">Tour & Package</h5>
                  <p className="text-xs font-black text-gray-900 mt-0.5 leading-tight">{booking.tourTitle}</p>
                  <p className="text-[10px] font-bold text-primary uppercase mt-0.5">{booking.packageName}</p>
                </div>
                
                <div>
                  <h5 className="text-[9px] font-black text-gray-400 uppercase tracking-wider">Customer</h5>
                  <p className="text-xs font-black text-gray-900 mt-0.5 leading-tight truncate">{booking.customerData.fullName}</p>
                  <p className="text-[10px] text-gray-400 tracking-tight mt-0.5 truncate">{booking.customerData.email}</p>
                </div>

                <div>
                  <h5 className="text-[9px] font-black text-gray-400 uppercase tracking-wider">Travel Date</h5>
                  <p className="text-xs font-black text-gray-900 mt-0.5">{booking.date}</p>
                  {booking.time && (
                    <p className="text-[10px] font-bold text-primary">{booking.time}</p>
                  )}
                </div>

                <div>
                  <h5 className="text-[9px] font-black text-gray-400 uppercase tracking-wider">Total Charge</h5>
                  <p className="text-sm font-black text-primary mt-0.5">{formatPrice(booking.totalAmount)}</p>
                </div>

                <div>
                  <h5 className="text-[9px] font-black text-gray-400 uppercase tracking-wider">Payment Method</h5>
                  <p className="text-[10px] font-black text-gray-400 uppercase mt-1">{(booking.paymentMethod || 'manual').replace('_', ' ')}</p>
                </div>

                {booking.assignedGuideName && (
                  <div className="col-span-2 mt-1 bg-gray-50 border border-gray-100 rounded-lg p-2 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Icons.User className="h-3.5 w-3.5 text-blue-500" />
                      <div>
                        <p className="text-[9px] font-black text-gray-400 uppercase tracking-wider">Assigned Guide</p>
                        <p className="text-xs font-black text-blue-600 uppercase leading-none mt-1">{booking.assignedGuideName}</p>
                      </div>
                    </div>
                    {booking.assignedGuideWhatsapp && (
                      <span className="text-[10px] font-bold text-primary bg-[#FAF7F2] border border-[#E6DDD0] px-2 py-0.5 rounded-md">
                        WA Active
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          {filteredBookings.length === 0 && (
            <div className="p-10 text-center text-gray-400 font-bold uppercase text-xs tracking-widest bg-white border border-gray-100 rounded-[8px]">
              No bookings found for the current options.
            </div>
          )}
        </div>
          </>
        )}

        {viewMode === 'daily' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Real-time Dispatch Date Navigation Console */}
            <div className="bg-white rounded-[10px] p-5 border border-gray-100 shadow-sm space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-50 pb-4">
                <div className="space-y-1">
                  <span className="text-[10px] font-black tracking-widest text-primary uppercase">Active Dispatch Date</span>
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => {
                        try {
                          const prev = addDays(parseISO(selectedDailyDate), -1);
                          setSelectedDailyDate(format(prev, 'yyyy-MM-dd'));
                        } catch(e){}
                      }}
                      className="p-1.5 hover:bg-gray-50 border border-gray-100 rounded-lg transition-colors"
                      title="Previous Day"
                    >
                      <Icons.ChevronLeft className="h-4 w-4 text-gray-500" />
                    </button>
                    <h3 className="text-base font-black text-gray-900 tracking-tight select-none">
                      {(() => {
                        try {
                          return format(parseISO(selectedDailyDate), 'EEEE, d MMMM yyyy');
                        } catch (e) {
                          return selectedDailyDate;
                        }
                      })()}
                    </h3>
                    <button 
                      onClick={() => {
                        try {
                          const next = addDays(parseISO(selectedDailyDate), 1);
                          setSelectedDailyDate(format(next, 'yyyy-MM-dd'));
                        } catch(e){}
                      }}
                      className="p-1.5 hover:bg-gray-50 border border-gray-100 rounded-lg transition-colors"
                      title="Next Day"
                    >
                      <Icons.ChevronRight className="h-4 w-4 text-gray-500" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start md:self-auto">
                  <div className="relative">
                    <Icons.CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                    <input 
                      type="date" 
                      value={selectedDailyDate} 
                      onChange={(e) => {
                        if (e.target.value) {
                          setSelectedDailyDate(e.target.value);
                        }
                      }}
                      className="pl-9 pr-3 py-1.5 border border-gray-200 rounded-lg text-xs font-black uppercase tracking-wider text-gray-700 bg-white focus:outline-none focus:border-primary cursor-pointer shadow-xs min-w-[130px]"
                    />
                  </div>
                  <button 
                    onClick={() => setSelectedDailyDate(format(new Date(), 'yyyy-MM-dd'))}
                    className="px-3 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-150 rounded-lg text-[9px] font-black uppercase tracking-wider text-gray-600 transition-colors"
                  >
                    Today
                  </button>
                </div>
              </div>

              {/* Weekly Navigation Strip */}
              <div className="grid grid-cols-7 gap-2">
                {daysAroundSelected.map((day) => (
                  <button
                    key={day.dateStr}
                    onClick={() => setSelectedDailyDate(day.dateStr)}
                    className={cn(
                      "flex flex-col items-center justify-center p-2.5 rounded-[8px] border text-center transition-all relative",
                      day.isCurrent
                        ? "bg-primary/5 border-primary shadow-xs ring-1 ring-primary/20"
                        : "bg-gray-50/50 hover:bg-gray-50 border-gray-100"
                    )}
                  >
                    <span className={cn(
                      "text-[11px] font-semibold",
                      day.isCurrent ? "text-primary" : "text-gray-400"
                    )}>
                      {day.dayName}
                    </span>
                    <span className={cn(
                      "text-sm font-black mt-0.5",
                      day.isCurrent ? "text-primary" : "text-gray-800"
                    )}>
                      {day.dayNum}
                    </span>
                    {day.count > 0 && (
                      <span className={cn(
                        "absolute -top-1.5 -right-1 text-[8px] font-black w-4 h-4 rounded-full flex items-center justify-center border",
                        day.isCurrent
                          ? "bg-primary text-white border-white"
                          : "bg-gray-100 text-gray-600 border-gray-200"
                      )}>
                        {day.count}
                      </span>
                    )}
                    {day.isToday && !day.isCurrent && (
                      <span className="absolute bottom-1 w-1 h-1 bg-primary rounded-full" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Daily Dispatch KPI Summary Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-[8px] border border-gray-100 shadow-xs flex items-center gap-3">
                <div className="p-2.5 bg-gray-50 text-gray-500 rounded-lg">
                  <Icons.Briefcase className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Total Bookings</h4>
                  <p className="text-lg font-black text-gray-900 leading-none mt-1">{dailyStats.total} Jobs</p>
                </div>
              </div>

              <div className="bg-white p-4 rounded-[8px] border border-gray-100 shadow-xs flex items-center gap-3">
                <div className="p-2.5 bg-blue-50/70 text-blue-600 rounded-lg">
                  <Icons.Users className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Active Guest Load</h4>
                  <p className="text-lg font-black text-gray-900 leading-none mt-1">{dailyStats.totalPax} Pax Total</p>
                </div>
              </div>

              <div className="bg-white p-4 rounded-[8px] border border-gray-100 shadow-xs flex items-center gap-3">
                <div className="p-2.5 bg-[#FAF7F2] text-primary rounded-lg">
                  <Icons.CheckCircle className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Guide Dispatched</h4>
                  <p className="text-lg font-black text-gray-900 leading-none mt-1">{dailyStats.assigned} / {dailyStats.activeCount}</p>
                </div>
              </div>

              {/* Safety Dispatch Alert Card */}
              <div className={cn(
                "p-4 rounded-[8px] border shadow-xs flex items-center gap-3 transition-colors",
                dailyStats.unassigned > 0 
                  ? "bg-amber-50/50 border-amber-200 text-amber-800" 
                  : (dailyStats.activeCount > 0 
                    ? "bg-[#FAF7F2] border-[#E6DDD0] text-orange-800"
                    : "bg-gray-50 border-gray-100 text-gray-500")
              )}>
                <div className={cn(
                  "p-2.5 rounded-lg",
                  dailyStats.unassigned > 0 ? "bg-amber-100 text-amber-700" : "bg-orange-100/80 text-orange-700"
                )}>
                  {dailyStats.unassigned > 0 ? (
                    <Icons.ShieldAlert className="h-5 w-5 animate-pulse" />
                  ) : (
                    <Icons.ShieldCheck className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Dispatch Safety Check</h4>
                  <p className="text-xs font-bold leading-normal mt-0.5">
                    {dailyStats.unassigned > 0 ? (
                      <span className="text-amber-800 tracking-tight font-black">{dailyStats.unassigned} Needs Guide Assignment!</span>
                    ) : (
                      dailyStats.activeCount > 0 ? (
                        <span className="text-orange-700 tracking-tight font-black">All Bookings Fully Dispatched!</span>
                      ) : (
                        <span className="text-gray-500 font-bold">No active tours on this day</span>
                      )
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Audit Dispatch Sub-tabs + Filter Panel */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-[8px] border border-gray-100 shadow-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: 'All Bookings', count: dailyStats.total, color: 'text-gray-600 bg-gray-50 border-gray-100' },
                  { id: 'unassigned', label: '⚠️ Unassigned Only', count: dailyStats.unassigned, color: 'text-amber-700 bg-amber-50 border-amber-150', highlight: dailyStats.unassigned > 0 },
                  { id: 'assigned', label: '✅ Scheduled (Assigned)', count: dailyStats.assigned, color: 'text-blue-700 bg-blue-50 border-blue-100' },
                  { id: 'cancelled', label: 'Cancelled Tours', count: dailyStats.cancelledCount, color: 'text-red-700 bg-red-50 border-red-100' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setDispatchFilter(tab.id)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 border transition-all",
                      dispatchFilter === tab.id
                        ? "bg-primary text-white border-primary shadow-xs"
                        : "bg-white text-gray-500 border-gray-100 hover:text-gray-700 hover:bg-gray-50"
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className={cn(
                      "px-1.5 py-0.5 rounded-md text-[8px] font-black",
                      dispatchFilter === tab.id 
                        ? "bg-white/20 text-white" 
                        : (tab.highlight ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-600")
                    )}>
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>
              
              <div className="text-[10px] font-black text-gray-400 uppercase tracking-widest pr-2">
                Showing {filteredBookingsForSelectedDay.length} of {dailyStats.total} Bookings
              </div>
            </div>

            {/* Selected Date Listings Grid */}
            {filteredBookingsForSelectedDay.length === 0 ? (
              <div className="p-20 text-center bg-white border border-gray-100 rounded-[10px] flex flex-col items-center justify-center space-y-3">
                <Icons.Briefcase className="h-8 w-8 text-gray-300" />
                <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">
                  No bookings matching current dispatch filter on this day.
                </p>
                <button 
                  onClick={() => setDispatchFilter('all')}
                  className="px-3 py-1 bg-gray-50 text-[10px] font-bold text-primary uppercase border border-gray-200 rounded-md hover:bg-gray-100 transition-colors"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5">
                {filteredBookingsForSelectedDay.map((booking) => (
                  <div 
                    key={booking.id}
                    onClick={() => {
                      setGlobalSelectedBooking(booking);
                      setOriginalBooking(booking);
                      setIsBookingDetailOpen(true);
                    }}
                    className={cn(
                      "bg-white rounded-[8px] border p-5 flex flex-col justify-between hover:shadow-md transition-all cursor-pointer group space-y-4",
                      booking.status === 'cancelled'
                        ? "border-red-100 opacity-75 hover:border-red-300"
                        : (!booking.assignedGuideId 
                          ? "border-amber-200 bg-amber-50/10 hover:border-amber-450" 
                          : "border-gray-100 hover:border-primary")
                    )}
                  >
                    <div className="space-y-3.5">
                      {/* Booking Card Header */}
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-mono text-[10px] font-black text-primary tracking-tighter uppercase leading-none">
                            #{booking.id.slice(-8)}
                          </span>
                          <div className="flex items-center gap-1.5 mt-1">
                            <Icons.Clock className="h-3 w-3 text-gray-400" />
                            <span className="text-[10px] text-gray-400 font-bold">{booking.time || "No set time"}</span>
                          </div>
                        </div>

                        <div className={cn(
                          "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-[0.05em] border",
                          booking.status === 'completed' ? "bg-blue-50 text-blue-700 border-blue-100" :
                          booking.status === 'confirmed' ? "bg-[#FAF7F2] text-orange-700 border-[#E6DDD0] animate-pulse" :
                          booking.status === 'cancelled' ? "bg-red-50 text-red-700 border-red-100" :
                          booking.status === 'review_required' ? "bg-amber-50 text-amber-700 border-amber-100 animate-pulse" :
                          "bg-amber-50 text-amber-700 border-amber-100"
                        )}>
                          {booking.status.replace('_', ' ')}
                        </div>
                      </div>

                      {/* Tour Package Details */}
                      <div className="space-y-1">
                        <h4 className="text-xs font-black text-gray-900 group-hover:text-primary transition-colors line-clamp-2 leading-snug">
                          {booking.tourTitle}
                        </h4>
                        <p className="text-[9px] font-black text-primary uppercase tracking-wider">
                          {booking.packageName}
                        </p>
                      </div>

                      {/* Pax & Customer Directory Details */}
                      <div className="bg-gray-50/60 rounded-lg p-2.5 border border-gray-100/60 space-y-1.5 text-xs">
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Guest Lead</span>
                          <span className="font-black text-gray-800 text-[11px] truncate max-w-[150px]">
                            {booking.customerData.fullName}
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">WhatsApp</span>
                          <span className="font-bold text-gray-600 text-[10px] truncate max-w-[150px]">
                            {booking.customerData.phone || "No Whatsapp"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Travel Capacity</span>
                          <span className="font-black text-primary text-[11px]">
                            {(booking.participants?.adults || 0) + (booking.participants?.children || 0)} Passengers ({booking.participants?.adults || 0} A, {booking.participants?.children || 0} C)
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Integrated Interactive Dispatcher (Guide assignment) */}
                    <div className="pt-3.5 border-t border-gray-50 space-y-3">
                      {booking.status !== 'cancelled' ? (
                        <div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-between">
                            <label className="text-[9px] font-black text-gray-400 uppercase tracking-wider">
                              Guide / Driver Assigned
                            </label>
                            {booking.assignedGuideId ? (
                              <span className="text-[8px] font-black text-primary uppercase bg-[#FAF7F2] border border-[#E6DDD0] px-1 py-0.2 rounded">
                                Dispatched
                              </span>
                            ) : (
                              <span className="text-[8px] font-black text-amber-600 uppercase bg-amber-50 border border-amber-100 px-1 py-0.2 rounded">
                                Needs Assignment
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <select
                              value={booking.assignedGuideId || ''}
                              onChange={async (e) => {
                                const val = e.target.value;
                                if (!val) {
                                  try {
                                    await updateDoc(doc(db, 'bookings', booking.id), {
                                      assignedGuideId: null,
                                      assignedGuideName: null,
                                      assignedGuideWhatsapp: null,
                                    });
                                    // Append logging event
                                    const timelineRef = collection(db, 'bookings', booking.id, 'timeline');
                                    await addDoc(timelineRef, {
                                      status: booking.status,
                                      message: `Guide unassigned by scheduler`,
                                      notes: '',
                                      timestamp: new Date(),
                                      userId: currentUserProfile?.uid || 'system',
                                      userName: currentUserProfile?.displayName || 'Admin'
                                    });
                                  } catch(err) {
                                    console.error("Failed to unassign guide", err);
                                  }
                                } else {
                                  const selectedGuide = guides.find(g => g.id === val);
                                  if (selectedGuide) {
                                    await handleAssignToGuide(booking, selectedGuide);
                                  }
                                }
                              }}
                              className={cn(
                                "w-full pl-3 pr-8 py-2 rounded-lg text-xs font-bold outline-none border transition-all appearance-none cursor-pointer bg-no-repeat bg-[right_8px_center]",
                                booking.assignedGuideId 
                                  ? "bg-blue-50/50 text-blue-700 border-blue-200 focus:border-blue-400" 
                                  : "bg-amber-50/50 text-amber-700 border-amber-200 focus:border-amber-400"
                              )}
                              style={{
                                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%234B5563' stroke-width='2'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' d='M19 9l-7 7-7-7' /%3E%3C/svg%3E")`,
                                backgroundSize: '12px'
                              }}
                            >
                              <option value="">-- No Guide / Driver --</option>
                              {guides.map(guide => (
                                <option key={guide.id} value={guide.id}>
                                  {guide.name} {guide.whatsapp ? `(+${guide.whatsapp})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-red-50 border border-red-100 rounded-lg p-2.5 text-center text-red-700 text-[10px] font-black uppercase tracking-wider">
                          Booking Cancelled - No Guide Needed
                        </div>
                      )}

                      {/* Price & Contact details footer */}
                      <div className="flex items-center justify-between pt-1">
                        <div>
                          <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest leading-none">Total Booked Vol</p>
                          <p className="text-sm font-black text-gray-900 mt-1">{formatPrice(booking.totalAmount)}</p>
                        </div>

                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setGlobalSelectedBooking(booking);
                            setOriginalBooking(booking);
                            setIsBookingDetailOpen(true);
                          }}
                          className="px-3.5 py-2 bg-gray-50 hover:bg-gray-100 border border-gray-150 text-[9px] font-black uppercase tracking-wider rounded-lg text-gray-655 flex items-center gap-1 transition-colors"
                        >
                          Details & Logs
                          <Icons.ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {viewMode === 'calendar' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Calendar Grid Section */}
            <div className="bg-white rounded-[10px] border border-gray-100 shadow-sm overflow-hidden p-6 md:p-8">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-2">
                  <button 
                    onClick={previousMonth} 
                    className="p-2 hover:bg-gray-50 border border-gray-100 rounded-lg text-gray-500 hover:text-black transition-colors"
                    type="button"
                  >
                    <Icons.ChevronLeft className="h-4 w-4" />
                  </button>
                  <h3 className="text-base font-black text-gray-900 min-w-[140px] text-center uppercase tracking-wider">
                    {format(viewDate, 'MMMM yyyy')}
                  </h3>
                  <button 
                    onClick={nextMonth} 
                    className="p-2 hover:bg-gray-50 border border-gray-100 rounded-lg text-gray-500 hover:text-black transition-colors"
                    type="button"
                  >
                    <Icons.ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <button 
                  onClick={goToToday}
                  className="px-4 py-2 rounded-lg bg-primary text-white font-black text-[10px] uppercase tracking-wider hover:bg-[#1E4433] transition-colors flex items-center gap-1.5 shadow-none cursor-pointer"
                  type="button"
                >
                  <Icons.Calendar className="h-3.5 w-3.5" /> Today
                </button>
              </div>

              <div className="grid grid-cols-7 gap-px rounded-[8px] overflow-hidden bg-gray-150 border border-gray-150 shadow-inner">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                  <div key={day} className="bg-gray-50 py-3 text-center">
                    <span className="text-[9px] font-black text-gray-400 uppercase tracking-widest">{day}</span>
                  </div>
                ))}
                
                {calendarDays.map((day, idx) => {
                  const dayBookings = getBookingsForDay(day);
                  const isSelected = isSameDay(day, selectedDate);
                  const isCurrentMonth = isSameMonth(day, monthStart);
                  const guestsCount = dayBookings.reduce((sum, b) => sum + ((b.participants?.adults || 0) + (b.participants?.children || 0)), 0);

                  return (
                    <div 
                      key={idx}
                      onClick={() => setSelectedDate(day)}
                      className={cn(
                        "min-h-[105px] bg-white p-2.5 transition-all cursor-pointer relative flex flex-col justify-between hover:bg-primary/[0.02]",
                        !isCurrentMonth && "bg-gray-50/20 text-gray-350",
                        isSelected && "ring-2 ring-primary ring-inset z-10 bg-primary/[0.03]"
                      )}
                    >
                      <div className="flex justify-between items-start">
                        <span className={cn(
                          "text-xs font-black transition-colors",
                          !isCurrentMonth ? "text-gray-300" : isToday(day) ? "text-primary font-extrabold" : "text-gray-650",
                          isSelected && "text-primary font-black"
                        )}>
                          {format(day, 'd')}
                        </span>
                        {dayBookings.length > 0 && isCurrentMonth && (
                          <span className={cn(
                            "flex h-2 w-2 rounded-full",
                            dayBookings.some(b => b.status === 'pending') ? "bg-amber-500" : "bg-orange-500"
                          )} />
                        )}
                      </div>

                      {dayBookings.length > 0 && isCurrentMonth && (
                        <div className="space-y-0.5">
                          <div className="text-[9px] font-black text-gray-900 leading-none">
                            {dayBookings.length} Job{dayBookings.length > 1 ? 's' : ''}
                          </div>
                          <div className="text-[8px] font-bold text-gray-400 flex items-center gap-0.5">
                            <Icons.Users className="h-2 w-2" />
                            {guestsCount} Pax
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Day KPI + Detail Pane */}
            <div className="space-y-6 flex-1">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-gray-905 tracking-tight flex items-center gap-2">
                    <Icons.Calendar className="h-5 w-5 text-primary" />
                    {format(selectedDate, 'EEEE, MMMM d, yyyy')}
                  </h3>
                  <p className="text-xs text-gray-400 font-bold uppercase mt-1 tracking-wider">
                    {selectedDayBookings.length} booking{selectedDayBookings.length !== 1 ? 's' : ''} scheduled
                  </p>
                </div>
                <div className="flex items-center gap-6 bg-white px-5 py-3 rounded-[8px] border border-gray-100 shadow-xs self-start md:self-auto text-xs font-black">
                  <div className="text-right">
                    <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Total Guests</p>
                    <p className="text-base font-black text-gray-950">{totalGuests} Pax</p>
                  </div>
                  <div className="w-px h-8 bg-gray-100" />
                  <div className="text-right">
                    <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Day Revenue</p>
                    <p className="text-base font-black text-primary font-mono">{formatPrice(totalRevenue)}</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5">
                {selectedDayBookings.map(booking => (
                  <div 
                    key={booking.id} 
                    onClick={() => {
                        setGlobalSelectedBooking(booking);
                        setOriginalBooking(booking);
                        setIsBookingDetailOpen(true);
                    }}
                    className={cn(
                      "bg-white p-5 rounded-[8px] border flex flex-col justify-between hover:border-primary/50 hover:shadow-md transition-all cursor-pointer group space-y-4",
                      booking.status === 'cancelled'
                        ? "border-red-100 opacity-75 hover:border-red-350"
                        : (!booking.assignedGuideId 
                          ? "border-amber-200 bg-amber-50/10 hover:border-amber-450" 
                          : "border-gray-100 hover:border-primary")
                    )}
                  >
                    <div className="space-y-3.5 flex-1">
                      {/* Booking Card Header */}
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-mono text-[10px] font-black text-primary tracking-tighter uppercase leading-none">
                            #{booking.id.slice(-8)}
                          </span>
                          <div className="flex items-center gap-1.5 mt-1">
                            <Icons.Clock className="h-3 w-3 text-gray-400" />
                            <span className="text-[10px] text-gray-400 font-bold">{booking.time || "No set time"}</span>
                          </div>
                        </div>

                        <div className={cn(
                          "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-[0.05em] border",
                          booking.status === 'completed' ? "bg-blue-50 text-blue-700 border-blue-100" :
                          booking.status === 'confirmed' ? "bg-[#FAF7F2] text-orange-700 border-[#E6DDD0]" :
                          booking.status === 'cancelled' ? "bg-red-50 text-red-700 border-red-100" :
                          "bg-amber-50 text-amber-700 border-amber-100"
                        )}>
                          {booking.status.replace('_', ' ')}
                        </div>
                      </div>

                      {/* Tour Package Details */}
                      <div className="space-y-1">
                        <h4 className="text-xs font-black text-gray-900 group-hover:text-primary transition-colors line-clamp-2 leading-snug">
                          {booking.tourTitle}
                        </h4>
                        <p className="text-[9px] font-black text-primary uppercase tracking-wider">
                          {booking.packageName}
                        </p>
                      </div>

                      {/* Guest info card */}
                      <div className="bg-gray-50/60 rounded-lg p-2.5 border border-gray-100/60 space-y-1.5 text-xs">
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Guest Lead</span>
                          <span className="font-black text-gray-800 text-[11px] truncate max-w-[150px]">
                            {booking.customerData.fullName}
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">WhatsApp</span>
                          <span className="font-bold text-gray-600 text-[10px] truncate max-w-[150px]">
                            {booking.customerData.phone || "No Whatsapp"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Travel Capacity</span>
                          <span className="font-black text-primary text-[11px]">
                            {(booking.participants?.adults || 0) + (booking.participants?.children || 0)} Passengers ({booking.participants?.adults || 0} A, {booking.participants?.children || 0} C)
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Integrated Guide Selector */}
                    <div className="pt-3 border-t border-gray-50 space-y-3">
                      {booking.status !== 'cancelled' ? (
                        <div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-between">
                            <label className="text-[9px] font-black text-gray-400 uppercase tracking-wider">
                              Guide / Driver Assigned
                            </label>
                            {booking.assignedGuideId ? (
                              <span className="text-[8px] font-black text-primary uppercase bg-[#FAF7F2] border border-[#E6DDD0] px-1 py-0.2 rounded">
                                Dispatched
                              </span>
                            ) : (
                              <span className="text-[8px] font-black text-amber-600 uppercase bg-amber-50 border border-amber-100 px-1 py-0.2 rounded">
                                Needs Assignment
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <select
                              value={booking.assignedGuideId || ''}
                              onChange={async (e) => {
                                const val = e.target.value;
                                if (!val) {
                                  try {
                                    await updateDoc(doc(db, 'bookings', booking.id), {
                                      assignedGuideId: null,
                                      assignedGuideName: null,
                                      assignedGuideWhatsapp: null,
                                    });
                                    const timelineRef = collection(db, 'bookings', booking.id, 'timeline');
                                    await addDoc(timelineRef, {
                                      status: booking.status,
                                      message: `Guide unassigned by scheduler`,
                                      notes: '',
                                      timestamp: new Date(),
                                      userId: currentUserProfile?.uid || 'system',
                                      userName: currentUserProfile?.displayName || 'Admin'
                                    });
                                  } catch(err) {
                                    console.error(err);
                                  }
                                } else {
                                  const selectedGuide = guides.find(g => g.id === val);
                                  if (selectedGuide) {
                                    await handleAssignToGuide(booking, selectedGuide);
                                  }
                                }
                              }}
                              className={cn(
                                "w-full pl-3 pr-8 py-2 rounded-lg text-xs font-bold outline-none border transition-all appearance-none cursor-pointer bg-no-repeat bg-[right_8px_center]",
                                booking.assignedGuideId 
                                  ? "bg-blue-50/50 text-blue-700 border-blue-200 focus:border-blue-400" 
                                  : "bg-amber-50/50 text-amber-700 border-amber-200 focus:border-amber-400"
                              )}
                              style={{
                                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%234B5563' stroke-width='2'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' d='M19 9l-7 7-7-7' /%3E%3C/svg%3E")`,
                                backgroundSize: '12px'
                              }}
                            >
                              <option value="">-- No Guide / Driver --</option>
                              {guides.map(guide => (
                                <option key={guide.id} value={guide.id}>
                                  {guide.name} {guide.whatsapp ? `(+${guide.whatsapp})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-red-50 border border-red-100 rounded-lg p-2.5 text-center text-red-750 text-[10px] font-black uppercase tracking-wider">
                          Booking Cancelled - No Guide Needed
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-1">
                        <div>
                          <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest leading-none">Total Booked Vol</p>
                          <p className="text-sm font-black text-gray-900 mt-1">{formatPrice(booking.totalAmount)}</p>
                        </div>

                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setGlobalSelectedBooking(booking);
                            setOriginalBooking(booking);
                            setIsBookingDetailOpen(true);
                          }}
                          className="px-3.5 py-2 bg-gray-50 hover:bg-gray-100 border border-gray-150 text-[9px] font-black uppercase tracking-wider rounded-lg text-gray-655 flex items-center gap-1 transition-colors"
                        >
                          Details & Logs
                          <Icons.ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {selectedDayBookings.length === 0 && (
                  <div className="col-span-full p-12 text-center bg-gray-50/50 rounded-[8px] border border-gray-150 border-dashed">
                    <p className="text-gray-400 font-bold text-xs uppercase tracking-widest">No tours scheduled for this day</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const InquiryManager = () => {
    const [filterStatus, setFilterStatus] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(null);

    const filteredInquiries = useMemo(() => {
      return inquiries
        .filter(i => filterStatus === 'all' || i.status === filterStatus)
        .filter(i => {
           if (!searchQuery.trim()) return true;
           const q = searchQuery.toLowerCase();
           return (
             i.userName.toLowerCase().includes(q) ||
             i.userEmail.toLowerCase().includes(q) ||
             (i.planTitle || '').toLowerCase().includes(q)
           );
        });
    }, [filterStatus, searchQuery]);

    const updateInquiryStatus = async (id: string, status: Inquiry['status']) => {
      try {
        await updateDoc(doc(db, 'inquiries', id), { 
          status,
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        console.error("Failed to update inquiry status:", err);
        alert("Failed to update status. Check permissions.");
      }
    };

    const handleDeleteInquiry = async (id: string) => {
      if (confirm("Are you sure you want to delete this inquiry?")) {
        try {
          await deleteDoc(doc(db, 'inquiries', id));
        } catch (err) {
          console.error("Failed to delete inquiry:", err);
          alert("Failed to delete inquiry.");
        }
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-[#15231C] tracking-tight">Trip Inquiries</h2>
            <p className="text-sm text-[#5A6760] mt-1">Manage user-generated travel plans and follow-ups.</p>
          </div>
        </div>

        <div className="bg-white rounded-[10px] p-5 border border-[#E6DDD0] shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Icons.Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#85928B]" />
              <input 
                placeholder="Search inquiries..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-all"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['all', 'new', 'followed_up', 'converted', 'cancelled'].map(s => (
                <button 
                  key={s}
                  onClick={() => setFilterStatus(s)}
                  className={cn(
                    "px-3.5 py-2 rounded-[8px] text-xs font-semibold capitalize transition-all",
                    filterStatus === s ? "bg-[#163326] text-white" : "bg-[#FAF7F2] text-[#5A6760] hover:text-[#15231C] border border-[#E6DDD0]"
                  )}
                >
                  {s.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-[10px] border border-[#E6DDD0] shadow-sm overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAF7F2] border-b border-[#E6DDD0]">
                <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">Date</th>
                <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">Customer</th>
                <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">Plan Details</th>
                <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760]">Status</th>
                <th className="px-6 py-3.5 text-xs font-semibold text-[#5A6760] text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0E9DE]">
              {filteredInquiries.map(inquiry => (
                <tr key={inquiry.id} className="hover:bg-[#FAF7F2]/60 transition-colors group">
                  <td className="px-6 py-4">
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-[#15231C]">
                        {inquiry.createdAt?.toDate ? format(inquiry.createdAt.toDate(), 'dd MMM yyyy') : 'Recently'}
                      </span>
                      <span className="text-xs text-[#5A6760] tabular-nums">
                        {inquiry.createdAt?.toDate ? format(inquiry.createdAt.toDate(), 'HH:mm') : '-'}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col">
                      <span className="text-sm font-semibold text-[#15231C] group-hover:text-[#163326] transition-colors">{inquiry.userName}</span>
                      <span className="text-xs text-[#5A6760]">{inquiry.userEmail}</span>
                      {inquiry.userPhone && <span className="text-xs text-[#163326] font-medium mt-0.5">{inquiry.userPhone}</span>}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="max-w-xs">
                      <span className="text-sm font-medium text-[#15231C] block truncate">{inquiry.planTitle}</span>
                      <p className="text-xs text-[#5A6760] line-clamp-1 mt-0.5">{inquiry.summary}</p>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold capitalize",
                      inquiry.status === 'new' ? "bg-blue-50 text-blue-700" :
                      inquiry.status === 'followed_up' ? "bg-amber-50 text-amber-700" :
                      inquiry.status === 'converted' ? "bg-emerald-50 text-emerald-700" :
                      "bg-[#FAF7F2] text-[#5A6760]"
                    )}>
                      <div className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        inquiry.status === 'new' ? "bg-blue-600" :
                        inquiry.status === 'followed_up' ? "bg-amber-600" :
                        inquiry.status === 'converted' ? "bg-emerald-600" :
                        "bg-[#85928B]"
                      )} />
                      {inquiry.status.replace('_', ' ')}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex justify-center gap-2">
                      <button 
                        onClick={() => setSelectedInquiry(inquiry)}
                        className="p-2 text-gray-400 hover:text-primary hover:bg-[#FAF7F2] rounded-lg transition-all"
                        title="View Full Plan"
                      >
                        <Icons.ExternalLink className="h-4 w-4" />
                      </button>
                      <button 
                        onClick={async () => {
                          const msg = `Hello ${inquiry.userName}, I saw your generated trip plan: ${inquiry.planTitle}. I'd love to help you customize it!`;
                          try {
                            await sendCustomWhatsApp(inquiry.userPhone || '', msg);
                            updateInquiryStatus(inquiry.id, 'followed_up');
                            alert("Follow-up message sent successfully via Whapi!");
                          } catch (err) {
                            console.error('[WhatsApp] API Error:', err);
                            const link = getWhatsAppLink(inquiry.userPhone || '', msg);
                            window.open(link, '_blank', 'noopener,noreferrer');
                          }
                        }}
                        className="p-2 text-orange-500 hover:bg-[#FAF7F2] rounded-lg transition-all"
                        title="Follow up via WhatsApp API"
                      >
                        <Icons.MessageSquare className="h-4 w-4" />
                      </button>
                      <select 
                        value={inquiry.status}
                        onChange={(e) => updateInquiryStatus(inquiry.id, e.target.value as any)}
                        className="text-[11px] font-semibold bg-gray-50 border-none rounded-lg px-2 py-1 outline-none text-gray-500 cursor-pointer"
                      >
                        <option value="new">Mark New</option>
                        <option value="followed_up">Followed Up</option>
                        <option value="converted">Converted</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <button 
                        onClick={() => handleDeleteInquiry(inquiry.id)}
                        className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                        title="Delete"
                      >
                        <Icons.Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filteredInquiries.length === 0 && (
            <div className="p-20 text-center text-gray-400 font-bold uppercase text-xs tracking-widest border-t border-gray-50">
              No inquiries found.
            </div>
          )}
        </div>

        {/* Inquiry Detail Modal */}
        <AnimatePresence>
          {selectedInquiry && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
              onClick={() => setSelectedInquiry(null)}
            >
              <motion.div 
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="bg-white w-full max-w-4xl max-h-[90vh] rounded-[10px] shadow-2xl overflow-hidden flex flex-col"
                onClick={e => e.stopPropagation()}
              >
                <div className="bg-gray-900 p-8 text-white flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-4">
                    <div className="h-14 w-14 bg-primary/20 rounded-[10px] flex items-center justify-center text-primary border border-primary/20">
                      <Icons.Map className="h-8 w-8" />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black tracking-tight">{selectedInquiry.planTitle}</h3>
                      <p className="text-gray-400 font-bold text-xs uppercase tracking-widest mt-1">AI Generated Itinerary Inquery</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setSelectedInquiry(null)}
                    className="h-10 w-10 bg-white/10 rounded-full flex items-center justify-center hover:bg-white/20 transition-colors"
                  >
                    <Icons.X className="h-6 w-6" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-10 space-y-10 scrollbar-hide">
                  <div className="grid md:grid-cols-2 gap-10">
                    <div className="space-y-6">
                      <div>
                        <h4 className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-4">Customer Profile</h4>
                        <div className="bg-gray-50 rounded-[10px] p-6 border border-gray-100 space-y-4">
                          <div className="flex justify-between items-center py-2 border-b border-gray-200/50">
                            <span className="text-xs font-bold text-gray-500">Name</span>
                            <span className="text-sm font-black text-gray-900">{selectedInquiry.userName}</span>
                          </div>
                          <div className="flex justify-between items-center py-2 border-b border-gray-200/50">
                            <span className="text-xs font-bold text-gray-500">Email</span>
                            <span className="text-sm font-black text-gray-900">{selectedInquiry.userEmail}</span>
                          </div>
                          <div className="flex justify-between items-center py-2">
                            <span className="text-xs font-bold text-gray-500">Phone</span>
                            <span className="text-sm font-black text-primary">{selectedInquiry.userPhone || 'Not Provided'}</span>
                          </div>
                        </div>
                      </div>

                      <div>
                        <h4 className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-4">Trip Preferences</h4>
                        <div className="bg-[#FAF7F2] rounded-[10px] p-6 border border-[#E6DDD0]/50 grid grid-cols-2 gap-4">
                          {selectedInquiry.formData && Object.entries(selectedInquiry.formData).map(([key, value]) => {
                            if (['name', 'email', 'phone', 'isConsent'].includes(key)) return null;
                            const labels: Record<string, string> = {
                              from: 'Traveling From',
                              tripTiming: 'Trip Timing',
                              duration: 'Duration (Days)',
                              persons: 'Number of People',
                              interests: 'Interests',
                              places: 'Preferred Places',
                              food: 'Food Preferences',
                              hotspots: 'Must Visit',
                              experience: 'Vibe/Experience',
                              hotelType: 'Hotel Style',
                              budget: 'Budget Range'
                            };
                            return (
                              <div key={key} className="space-y-1">
                                <p className="text-[8px] font-black text-primary uppercase tracking-widest leading-none">{labels[key] || key}</p>
                                <p className="text-xs font-extrabold text-gray-900 capitalize">{String(value)}</p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-6">
                      <h4 className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                        <Icons.Sparkles className="h-3 w-3 text-amber-500" />
                        AI Summary
                      </h4>
                      <div className="bg-amber-50/30 rounded-[10px] p-6 border border-amber-100/50">
                        <p className="text-sm font-bold text-gray-800 leading-relaxed italic">
                          "{selectedInquiry.summary}"
                        </p>
                      </div>
                      
                      <div className="pt-4 border-t border-gray-100 mt-6">
                         <h4 className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-4">Full Itinerary</h4>
                         <div className="space-y-4 max-h-[500px] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-gray-100 scrollbar-track-transparent">
                            {selectedInquiry.itinerary?.dailyPlans?.map((day: any, idx: number) => (
                              <div key={idx} className="p-4 bg-white border border-gray-100 rounded-[8px] shadow-sm hover:border-primary/20 transition-colors">
                                <h5 className="text-xs font-black text-gray-900 mb-2 flex items-center gap-2">
                                  <span className="h-5 w-5 rounded bg-primary/10 text-primary flex items-center justify-center text-[10px]">D{day.day}</span>
                                  {day.title}
                                </h5>
                                <div className="space-y-2 ml-7 border-l-2 border-gray-50 pl-4 py-1">
                                   {day.activities?.map((activity: any, aIdx: number) => (
                                     <div key={aIdx} className="space-y-0.5">
                                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-tight">{activity.time}</p>
                                        <p className="text-[11px] text-gray-700 font-bold leading-tight">{activity.title}</p>
                                        <p className="text-[10px] text-gray-500 font-medium leading-relaxed italic">{activity.description}</p>
                                     </div>
                                   ))}
                                   {day.accommodationRecommendation && (
                                     <div className="mt-3 p-2 bg-[#FAF7F2] rounded-lg border border-[#E6DDD0]/50">
                                       <p className="text-[8px] font-black text-primary uppercase tracking-widest">Recommended Stay</p>
                                       <p className="text-[10px] font-bold text-gray-900">{day.accommodationRecommendation.name}</p>
                                     </div>
                                   )}
                                </div>
                              </div>
                            ))}
                            {!selectedInquiry.itinerary?.dailyPlans && (
                              <p className="text-xs text-gray-400 italic">Itinerary details missing or in legacy format.</p>
                            )}
                         </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-8 bg-gray-50 border-t border-gray-100 shrink-0 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Inquiry ID:</span>
                    <code className="text-xs font-bold text-gray-600 bg-white px-3 py-1 rounded-lg border border-gray-200">
                      {selectedInquiry.id}
                    </code>
                  </div>
                  <div className="flex gap-4">
                    <button 
                      onClick={() => setSelectedInquiry(null)}
                      className="px-6 py-3 rounded-[8px] font-black text-xs text-gray-500 hover:bg-gray-100 transition-all uppercase tracking-widest"
                    >
                      Close Window
                    </button>
                    <button 
                      onClick={async () => {
                        const msg = `Hi ${selectedInquiry.userName}, I'm following up on your ${selectedInquiry.planTitle} trip plan!`;
                        try {
                          await sendCustomWhatsApp(selectedInquiry.userPhone || '', msg);
                          alert("Follow-up sent successfully via Whapi!");
                        } catch (err) {
                          console.error('[WhatsApp] API Error:', err);
                          window.open(getWhatsAppLink(selectedInquiry.userPhone || '', msg), '_blank', 'noopener,noreferrer');
                        }
                      }}
                      className="px-8 py-3 bg-primary text-white rounded-[8px] font-black text-xs hover:bg-[#1E4433] transition-all shadow-none uppercase tracking-widest flex items-center gap-2"
                    >
                      <Icons.Send className="h-4 w-4" /> Send Offer
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const adminSiteName = siteSettings?.siteName || DEFAULT_BRAND_NAME;
  const adminWorkspaceLabel = isAdminRole(currentUserProfile?.role)
    ? 'Admin Dashboard'
    : currentUserProfile?.role === 'supplier'
      ? 'Supplier Portal'
      : currentUserProfile?.role === 'agent'
        ? 'Agent Portal'
        : 'Workspace';
  const adminPageTitle = formatPageTitle(adminWorkspaceLabel, adminSiteName, siteSettings?.pageTitleFormat);

  return (
    <div className="admin-dashboard-shell flex min-h-screen bg-white text-[#15231C] relative">
      <Helmet>
        <title>{adminPageTitle}</title>
        <meta property="og:site_name" content={adminSiteName} />
      </Helmet>
      {/* Mobile Sidebar Backdrop Overlay */}
      {isSidebarOpen && (
        <div 
          onClick={() => setIsSidebarOpen(false)}
          className="md:hidden fixed inset-0 bg-black/30 z-45 transition-opacity backdrop-blur-sm"
        />
      )}

      {/* Sidebar */}
      <aside 
        className={cn(
          "fixed inset-y-0 left-0 z-50 bg-white border-r border-[#E6DDD0] transition-all duration-300",
          isSidebarOpen ? "w-64 translate-x-0" : "w-20 -translate-x-full md:translate-x-0"
        )}
      >
        <div className="flex flex-col h-full">
          <div className="px-5 py-5 border-b border-[#E6DDD0] flex items-center gap-3">
            <div className="bg-[#163326] h-9 w-9 rounded-[8px] flex items-center justify-center shrink-0">
              <span className="text-white font-bold text-sm tracking-tight">
                {getBrandInitials(siteSettings?.siteName)}
              </span>
            </div>
            {isSidebarOpen && (
              <div className="min-w-0">
                <span className="block font-bold text-[#15231C] tracking-tight text-sm truncate">
                  {isAdminRole(currentUserProfile?.role)
                    ? `${(siteSettings?.siteName || DEFAULT_BRAND_NAME).replace(/\.[a-z]{2,}$/i, '')} Admin`
                    : currentUserProfile?.role === 'supplier'
                    ? 'Supplier Portal'
                    : currentUserProfile?.role === 'agent'
                    ? 'Agent Portal'
                    : 'Operations'}
                </span>
                <span className="block text-[11px] font-medium text-[#64756B] truncate">
                  Workspace &amp; Dispatch
                </span>
              </div>
            )}
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto scrollbar-hide">
            {menuItems.map((item) => {
              const isActive = activeMenu === item.id;
              const isChildActive = item.children?.some(c => activeMenu === c.id);
              const isExpanded = expandedMenu === item.id;

              return (
                <div key={item.id} className="space-y-1">
                  <button
                    onClick={() => {
                        setSelectedPartner(null);
                        if (item.children) {
                            if (!isSidebarOpen) {
                                setIsSidebarOpen(true);
                                setExpandedMenu(item.id);
                            } else {
                                setExpandedMenu(isExpanded ? null : item.id);
                            }
                        } else {
                            setActiveMenu(item.id as MenuId);
                            setExpandedMenu(null);
                        }
                        if (item.id === 'tours') setActiveTab('basic');
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[8px] transition-colors group text-sm font-semibold",
                      !item.children && isActive
                        ? "bg-[#163326] text-white"
                        : isActive || isChildActive
                        ? "bg-[#FAF7F2] text-[#163326] border border-[#E6DDD0]"
                        : "text-[#64756B] hover:bg-[#FAF7F2] hover:text-[#15231C]"
                    )}
                  >
                    <item.icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        !item.children && isActive
                          ? "text-white"
                          : isActive || isChildActive
                          ? "text-[#163326]"
                          : "text-[#64756B] group-hover:text-[#15231C]"
                      )}
                    />
                    {isSidebarOpen && <span className="truncate">{item.label}</span>}
                    {isSidebarOpen && item.children && (
                        <ChevronDown className={cn("ml-auto h-4 w-4 opacity-60 transition-transform", isExpanded && "rotate-180")} />
                    )}
                  </button>
                  {isSidebarOpen && isExpanded && item.children && (
                    <div className="ml-4 pl-3 border-l border-[#E6DDD0] space-y-0.5 py-1">
                      {item.children.map((child) => (
                        <button
                          key={child.id}
                          onClick={() => {
                            setSelectedPartner(null);
                            if (child.id === 'tours') {
                                resetForm();
                                setActiveMenu('tours');
                            } else {
                                setActiveMenu(child.id as MenuId);
                            }
                          }}
                          className={cn(
                            "w-full text-left px-3 py-2 text-xs font-semibold rounded-[8px] transition-colors flex items-center justify-between",
                            activeMenu === child.id
                              ? "bg-[#163326] text-white"
                              : "text-[#64756B] hover:text-[#15231C] hover:bg-[#FAF7F2]"
                          )}
                        >
                          <span className="truncate">{child.label}</span>
                          {(child as any).count && (
                            <span
                              className={cn(
                                "text-[10px] px-1.5 py-0.5 rounded-[6px] font-bold tabular-nums",
                                activeMenu === child.id
                                  ? "bg-white/20 text-white"
                                  : "bg-[#FBF3E8] text-[#B86B1E]"
                              )}
                            >
                              {(child as any).count}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="px-3 py-2 border-t border-[#E6DDD0]">
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[8px] transition-colors text-[#9E3B33] hover:bg-[#FDF2F2] text-sm font-semibold"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {isSidebarOpen && <span>Log Out</span>}
            </button>
          </div>

          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-4 border-t border-[#E6DDD0] text-[#64756B] hover:text-[#15231C] transition-colors flex justify-center"
            aria-label={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          >
            {isSidebarOpen ? <ChevronRight className="h-4 w-4 rotate-180" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className={cn(
        "flex-1 transition-all duration-300 min-h-screen min-w-0 overflow-x-hidden pb-16 md:pb-0",
        isSidebarOpen ? "md:pl-64" : "md:pl-20"
      )}>
        {/* Dynamic Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E6DDD0] px-4 md:px-8 py-3.5 flex items-center justify-between gap-4">
           <div className="flex items-center gap-3">
              {/* Hamburger Toggle on Mobile */}
              <button 
                onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                className="md:hidden p-2 -ml-2 rounded-[8px] text-[#64756B] hover:text-[#15231C] hover:bg-[#FAF7F2] transition-colors focus:outline-none"
              >
                <Icons.Menu className="h-5 w-5" />
              </button>
              <h2 className="text-base md:text-lg font-bold tracking-tight text-[#15231C] truncate">
                {activeMenuItemLabel}
              </h2>
           </div>
           <div className="flex items-center gap-2.5 shrink-0">
              {/* Unified Notification Center */}
              <div className="relative">
                <button
                  onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                  className="relative p-2 rounded-[8px] border border-[#E6DDD0] hover:bg-[#FAF7F2] text-[#64756B] hover:text-[#15231C] transition-colors bg-white cursor-pointer"
                  title="Notifications"
                >
                  <Icons.Bell className="h-4 w-4" />
                  {inAppNotifications.some(n => !n.read) && (
                    <span className="absolute -top-1.5 -right-1.5 bg-[#9E3B33] text-white text-[10px] font-bold h-4 min-w-[16px] px-1 rounded-[6px] flex items-center justify-center border border-white tabular-nums">
                      {inAppNotifications.filter(n => !n.read).length}
                    </span>
                  )}
                </button>

                {/* Notifications Panel Dropdown */}
                {isNotificationsOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsNotificationsOpen(false)} />
                    <div className="absolute right-0 mt-2 w-72 md:w-96 bg-white rounded-[10px] border border-[#E6DDD0] shadow-lg z-50 p-4 md:p-5 overflow-hidden max-h-[450px] flex flex-col">
                      <div className="flex items-center justify-between pb-3 border-b border-[#E6DDD0]">
                        <div className="flex items-center gap-2">
                          <Icons.Bell className="h-4 w-4 text-[#163326]" />
                          <h4 className="text-sm font-bold text-[#15231C]">Notifications</h4>
                        </div>
                        <div className="flex gap-3">
                          {inAppNotifications.length > 0 && (
                            <button 
                              onClick={() => setInAppNotifications(prev => prev.map(n => ({ ...n, read: true })))}
                              className="text-xs font-semibold text-[#163326] hover:underline"
                            >
                              Mark read
                            </button>
                          )}
                          <button 
                            onClick={() => setInAppNotifications([])}
                            className="text-xs font-semibold text-[#9E3B33] hover:underline"
                          >
                            Clear all
                          </button>
                        </div>
                      </div>

                      {/* Permission status prompt inside center */}
                      {!notificationPermissionGranted && (
                        <div className="mt-3 p-3 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-center">
                          <p className="text-xs text-[#15231C] font-medium mb-2">Enable browser notifications for instant booking updates.</p>
                          <button
                            onClick={requestNotificationPermission}
                            className="w-full bg-[#163326] text-white text-xs font-semibold py-2 rounded-[8px] hover:bg-[#1E4433] transition-colors cursor-pointer"
                          >
                            Enable Notifications
                          </button>
                        </div>
                      )}

                      {/* Notification list */}
                      <div className="mt-3 overflow-y-auto space-y-2 max-h-[260px] flex-1 pr-1">
                        {inAppNotifications.length === 0 ? (
                          <div className="py-6 text-center text-[#64756B]">
                            <Icons.Inbox className="h-7 w-7 mx-auto opacity-40 mb-2" />
                            <p className="text-xs font-semibold text-[#15231C]">No notifications yet</p>
                            <p className="text-xs text-[#64756B] mt-0.5">Booking and inquiry alerts appear here.</p>
                          </div>
                        ) : (
                          inAppNotifications.map(notification => (
                            <div 
                              key={notification.id}
                              className={cn(
                                "p-3 rounded-[8px] border text-left transition-colors cursor-pointer",
                                notification.read ? "bg-[#FAF7F2]/50 border-[#E6DDD0]" : "bg-[#EEF4F0] border-[#CFE0D5]"
                              )}
                              onClick={() => {
                                setInAppNotifications(prev => prev.map(n => n.id === notification.id ? { ...n, read: true } : n));
                                setActiveMenu(notification.url.includes('inquiries') ? 'inquiries' : 'bookings');
                                setIsNotificationsOpen(false);
                              }}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <h5 className="text-xs font-bold text-[#15231C] leading-tight">{notification.title}</h5>
                                {!notification.read && <span className="h-2 w-2 rounded-full bg-[#163326] shrink-0 mt-1" />}
                              </div>
                              <p className="text-xs text-[#64756B] mt-1 leading-normal">{notification.body}</p>
                              <span className="text-[11px] text-[#64756B] mt-1.5 block tabular-nums">
                                {new Date(notification.createdAt).toLocaleTimeString()}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <button 
                onClick={seedDummyData} 
                className="flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#FAF7F2] text-[#15231C] text-xs font-semibold hover:bg-[#EFE8DC] transition-colors border border-[#E6DDD0]"
              >
                <Database className="h-3.5 w-3.5 text-[#B86B1E]" /> <span className="hidden sm:inline">Seed</span>
              </button>
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#FDF2F2] text-[#9E3B33] text-xs font-semibold hover:bg-[#F9E3E1] transition-colors border border-[#F2D5D3]"
                title="Log Out"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Log Out</span>
              </button>
              <div className="h-9 w-9 rounded-[8px] bg-[#FAF7F2] flex items-center justify-center border border-[#E6DDD0] overflow-hidden shrink-0">
                {auth.currentUser?.photoURL ? (
                  <img src={auth.currentUser.photoURL} className="h-full w-full object-cover" alt="" />
                ) : (
                  <Icons.User className="h-4 w-4 text-[#64756B]" />
                )}
              </div>
           </div>
        </header>

        <div className="p-4 md:p-8">
          {/* Dashboard View */}
          {activeMenu === 'dashboard' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold text-[#15231C] tracking-tight">
                    {isAdminRole(currentUserProfile?.role) ? 'Executive Dashboard' : 
                     currentUserProfile?.role === 'supplier' ? 'Supplier Dashboard' : 
                     currentUserProfile?.role === 'agent' ? 'Agent Portal' : 'Admin Dashboard'}
                  </h1>
                  <p className="text-sm text-[#5A6760] mt-1">Daily performance, revenue metrics, and scheduled departures.</p>
                </div>
              </div>

              <StatsDashboard bookings={bookings} tours={tours} users={users} inquiries={inquiries} role={currentUserProfile?.role} />

              {/* Quick Actions and Profile Preview */}
              {(currentUserProfile?.role === 'supplier' || currentUserProfile?.role === 'agent' || isAdminRole(currentUserProfile?.role)) && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="lg:col-span-2 bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6">
                    <h3 className="font-bold text-[#15231C] mb-4 text-base">
                       Quick Actions
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                       {isInstallable && (
                         <div className="sm:col-span-3 p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] flex flex-col md:flex-row items-center gap-4 justify-between">
                           <div className="flex items-center gap-3 w-full md:w-auto">
                             <div className="p-2.5 bg-white rounded-[8px] border border-[#E6DDD0] text-[#163326] shrink-0">
                               <Icons.Download className="h-5 w-5" />
                             </div>
                             <div className="text-left">
                               <h4 className="font-bold text-sm text-[#15231C]">
                                 Install {siteSettings?.siteName || DEFAULT_BRAND_NAME} Web App
                               </h4>
                               <p className="text-xs text-[#64756B] max-w-md mt-0.5">Add the application to your home screen for quick access and booking notifications.</p>
                             </div>
                           </div>
                           <button
                             onClick={handleInstallApp}
                             className="w-full md:w-auto shrink-0 bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold px-4 py-2.5 rounded-[8px] cursor-pointer transition-colors"
                           >
                             Install Web App
                           </button>
                         </div>
                       )}
                       {isAdminRole(currentUserProfile.role) && (
                         <>
                           <button 
                             onClick={() => setActiveMenu('bookings')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] hover:border-[#163326]/30 text-[#15231C] flex items-center gap-3.5 transition-colors text-left group"
                           >
                             <div className="h-10 w-10 bg-[#163326] text-white rounded-[8px] flex items-center justify-center shrink-0">
                               <Briefcase className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm text-[#15231C]">Manage Bookings</span>
                               <span className="block text-xs text-[#64756B]">Dispatch &amp; manifests</span>
                             </div>
                           </button>
                           <button 
                             onClick={() => setActiveMenu('inquiries')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] hover:border-[#163326]/30 text-[#15231C] flex items-center gap-3.5 transition-colors text-left group"
                           >
                             <div className="h-10 w-10 bg-white border border-[#E6DDD0] text-[#163326] rounded-[8px] flex items-center justify-center shrink-0 relative">
                               <Icons.MessageSquare className="h-5 w-5" />
                               {inquiries.some(i => i.status === 'new') && (
                                 <span className="absolute -top-1 -right-1 h-2.5 w-2.5 bg-[#B86B1E] rounded-full border border-white" />
                               )}
                             </div>
                             <div>
                               <span className="block font-bold text-sm text-[#15231C]">Trip Inquiries</span>
                               <span className="block text-xs text-[#64756B] tabular-nums">
                                 {inquiries.filter(i => i.status === 'new').length} new requests
                               </span>
                             </div>
                           </button>
                           <button 
                             onClick={() => setActiveMenu('tours')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] hover:border-[#163326]/30 text-[#15231C] flex items-center gap-3.5 transition-colors text-left group"
                           >
                             <div className="h-10 w-10 bg-white border border-[#E6DDD0] text-[#163326] rounded-[8px] flex items-center justify-center shrink-0">
                               <Icons.Map className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm text-[#15231C]">Add New Tour</span>
                               <span className="block text-xs text-[#64756B]">Create package listing</span>
                             </div>
                           </button>
                         </>
                       )}
                       {currentUserProfile.role === 'supplier' && (
                         <>
                           <button 
                             onClick={() => setActiveMenu('tours')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#15231C] flex items-center gap-3.5 transition-colors text-left"
                           >
                             <div className="h-10 w-10 bg-[#163326] text-white rounded-[8px] flex items-center justify-center shrink-0">
                              <Icons.Map className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm">Add New Tour</span>
                               <span className="block text-xs text-[#64756B]">Create listing</span>
                             </div>
                           </button>
                           <button 
                             onClick={() => setActiveMenu('bookings')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#15231C] flex items-center gap-3.5 transition-colors text-left"
                           >
                             <div className="h-10 w-10 bg-white border border-[#E6DDD0] text-[#163326] rounded-[8px] flex items-center justify-center shrink-0">
                               <Briefcase className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm">Manage Bookings</span>
                               <span className="block text-xs text-[#64756B]">View reservations</span>
                             </div>
                           </button>
                           <button 
                             onClick={() => setActiveMenu('company-profile')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#15231C] flex items-center gap-3.5 transition-colors text-left"
                           >
                             <div className="h-10 w-10 bg-white border border-[#E6DDD0] text-[#163326] rounded-[8px] flex items-center justify-center shrink-0">
                               <Icons.Settings className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm">Edit Profile</span>
                               <span className="block text-xs text-[#64756B]">Company details</span>
                             </div>
                           </button>
                         </>
                       )}
                       {currentUserProfile.role === 'agent' && (
                         <>
                           <button 
                             onClick={() => navigate('/')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#15231C] flex items-center gap-3.5 transition-colors text-left"
                           >
                             <div className="h-10 w-10 bg-[#163326] text-white rounded-[8px] flex items-center justify-center shrink-0">
                               <TrendingUp className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm">Explore Tours</span>
                               <span className="block text-xs text-[#64756B]">Browse catalog</span>
                             </div>
                           </button>
                           <button 
                             onClick={() => setActiveMenu('bookings')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#15231C] flex items-center gap-3.5 transition-colors text-left"
                           >
                             <div className="h-10 w-10 bg-white border border-[#E6DDD0] text-[#163326] rounded-[8px] flex items-center justify-center shrink-0">
                               <CalendarIcon className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm">My Bookings</span>
                               <span className="block text-xs text-[#64756B]">Client reservations</span>
                             </div>
                           </button>
                           <button 
                             onClick={() => setActiveMenu('company-profile')}
                             className="p-4 rounded-[10px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#15231C] flex items-center gap-3.5 transition-colors text-left"
                           >
                             <div className="h-10 w-10 bg-white border border-[#E6DDD0] text-[#163326] rounded-[8px] flex items-center justify-center shrink-0">
                               <Icons.User className="h-5 w-5" />
                             </div>
                             <div>
                               <span className="block font-bold text-sm">Edit Profile</span>
                               <span className="block text-xs text-[#64756B]">Agency details</span>
                             </div>
                           </button>
                         </>
                       )}
                    </div>
                  </div>

                  <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6 flex flex-col justify-between">
                    <div>
                      <h3 className="font-bold text-[#15231C] mb-4 text-base">
                        Your Account Profile
                      </h3>
                      <div className="flex items-center gap-3.5 mb-5">
                        <div className="h-12 w-12 rounded-[8px] border border-[#E6DDD0] overflow-hidden bg-[#FAF7F2] flex items-center justify-center shrink-0">
                          {currentUserProfile?.photoURL ? (
                            <img 
                              src={currentUserProfile.photoURL} 
                              className="h-full w-full object-cover" 
                              referrerPolicy="no-referrer"
                              alt=""
                            />
                          ) : (
                            <Icons.User className="h-5 w-5 text-[#64756B]" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-[#15231C] leading-snug truncate text-sm">
                            {currentUserProfile?.companyName || currentUserProfile?.displayName || 'Loading...'}
                          </p>
                          <p className="text-xs font-medium text-[#64756B] capitalize">
                            {currentUserProfile?.role || 'User'} Account
                          </p>
                        </div>
                      </div>
                      
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between p-3 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] gap-2">
                          <span className="font-medium text-[#64756B] shrink-0">WhatsApp</span>
                          <span className="font-semibold text-[#15231C] truncate tabular-nums">{currentUserProfile?.phoneNumber || 'Not Set'}</span>
                        </div>
                        <div className="flex items-center justify-between p-3 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] gap-2">
                          <span className="font-medium text-[#64756B] shrink-0">Public Email</span>
                          <span className="font-semibold text-[#15231C] truncate">{currentUserProfile?.publicEmail || currentUserProfile?.email || 'Not Set'}</span>
                        </div>
                      </div>
                    </div>

                    <button 
                      onClick={() => setActiveMenu('company-profile')}
                      className="mt-4 w-full py-2.5 rounded-[8px] bg-[#163326] text-white font-semibold text-xs hover:bg-[#1E4433] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      Manage Profile <Icons.ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                 <div className="lg:col-span-2">
                    {/* Scheduled Tours Section */}
                    <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6 overflow-hidden min-w-0 h-full flex flex-col justify-between">
                       <div>
                         <div className="flex items-center justify-between mb-5 pb-3 border-b border-[#E6DDD0]">
                           <div>
                              <h3 className="font-bold text-[#15231C] text-base">Scheduled Departures</h3>
                              <p className="text-xs text-[#64756B]">Departures scheduled for today and tomorrow</p>
                           </div>
                           <CalendarIcon className="h-4 w-4 text-[#64756B] shrink-0" />
                         </div>
                         
                         <div className="space-y-2.5">
                            {(() => {
                               const today = format(new Date(), 'yyyy-MM-dd');
                               const tom = format(addDays(new Date(), 1), 'yyyy-MM-dd');
                               
                               const scheduledBookings = bookings.filter(b => b.date === today || b.date === tom);
                               
                               if (scheduledBookings.length === 0) {
                                   return (
                                     <div className="rounded-[8px] border border-dashed border-[#E6DDD0] bg-[#FAF7F2] py-10 px-4 text-center">
                                       <p className="text-sm font-medium text-[#64756B]">No tours scheduled for today or tomorrow.</p>
                                     </div>
                                   );
                               }

                               return scheduledBookings.map((booking, idx) => (
                                  <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] hover:border-[#163326]/40 transition-colors gap-3 overflow-hidden min-w-0">
                                     <div className="flex items-center gap-3 min-w-0">
                                        <div className={cn(
                                           "h-9 px-2.5 rounded-[6px] flex items-center justify-center font-bold text-xs shrink-0",
                                           booking.date === today
                                             ? "bg-[#FBF3E8] text-[#B86B1E] border border-[#EAD3B5]"
                                             : "bg-[#EEF4F0] text-[#163326] border border-[#CFE0D5]"
                                        )}>
                                           {booking.date === today ? 'Today' : 'Tomorrow'}
                                        </div>
                                        <div className="min-w-0">
                                           <p className="font-bold text-[#15231C] text-sm truncate">{booking.tourTitle || 'Tour Booking'}</p>
                                           <p className="text-xs text-[#64756B] truncate tabular-nums">{booking.customerData?.fullName || 'Guest'} · {(booking.participants?.adults || 0) + (booking.participants?.children || 0)} Guests</p>
                                        </div>
                                     </div>
                                     <div className="text-left sm:text-right shrink-0 tabular-nums">
                                        <p className="font-bold text-[#15231C] text-sm">{booking.timeSlot || booking.time || '08:00'}</p>
                                        <p className="text-xs font-medium text-[#64756B] capitalize">{booking.status}</p>
                                     </div>
                                  </div>
                               ));
                            })()}
                         </div>
                       </div>
                    </div>
                 </div>

                 <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6 flex flex-col justify-between overflow-hidden min-w-0">
                    <div>
                      <div className="flex items-center justify-between mb-5 pb-3 border-b border-[#E6DDD0]">
                        <div>
                          <h3 className="font-bold text-[#15231C] text-base">Active Tour Catalog</h3>
                          <p className="text-xs text-[#64756B]">Confirmed bookings by tour</p>
                        </div>
                      </div>
                      <div className="space-y-3.5">
                         {tours.slice(0, 4).map((tour, i) => {
                           const realBookingCount = bookings.filter(
                             (b) => (b.tourId === tour.id || b.tourTitle === tour.title) && b.status !== 'cancelled'
                           ).length;
                           return (
                             <div key={i} className="flex items-center gap-3 p-2 rounded-[8px] hover:bg-[#FAF7F2] transition-colors min-w-0">
                                <div className="h-11 w-11 rounded-[8px] overflow-hidden shrink-0 border border-[#E6DDD0] bg-[#FAF7F2]">
                                  <SmartImage src={tour.featuredImage || tour.gallery?.[0] || ''} alt={tour.title} aspectRatio="auto" className="h-full w-full object-cover" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="font-semibold text-sm text-[#15231C] truncate" title={tour.title}>{tour.title}</p>
                                  <p className="text-xs font-medium text-[#64756B] mt-0.5 tabular-nums">
                                    {realBookingCount} {realBookingCount === 1 ? 'Booking' : 'Bookings'} · {formatPrice(getTourStartingPriceInfo(tour).price)}
                                  </p>
                                </div>
                             </div>
                           );
                         })}
                      </div>
                    </div>
                    <button 
                      onClick={() => setActiveMenu('schedule')}
                      className="w-full mt-6 py-2.5 rounded-[8px] bg-[#163326] text-white font-semibold text-xs hover:bg-[#1E4433] transition-colors flex items-center justify-center gap-2 cursor-pointer shrink-0"
                    >
                      <CalendarIcon className="h-3.5 w-3.5" /> View Schedule Calendar
                    </button>
                 </div>
              </div>
            </div>
          )}

          {/* Tour List View */}
          {activeMenu === 'all-tours' && (
            <div className="space-y-6">
              {tourSupplierFilter && (
                <div className="bg-[#FAF7F2] border border-[#E6DDD0] p-4 rounded-[10px] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 bg-white border border-[#E6DDD0] rounded-[8px] flex items-center justify-center text-[#163326]">
                      <Icons.Users className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-[#64756B]">Filtered by Supplier</p>
                      <p className="text-sm font-bold text-[#15231C]">{users.find(u => u.uid === tourSupplierFilter)?.displayName || 'Unknown Supplier'}</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setTourSupplierFilter(null)}
                    className="px-3.5 py-2 bg-white border border-[#E6DDD0] text-[#15231C] rounded-[8px] text-xs font-semibold hover:bg-[#163326] hover:text-white transition-colors"
                  >
                    Clear Filter
                  </button>
                </div>
              )}
              <SyncDiagnosticPanel
                compact
                tours={tours}
                onToursRefreshed={(freshTours) => setTours(freshTours)}
                onOpenFullDiagnostics={
                  isAdminRole(currentUserProfile?.role)
                    ? () => setActiveMenu('sync-diagnostics')
                    : undefined
                }
              />
              <TourListing 
                tours={tourSupplierFilter ? tours.filter(t => t.supplierId === tourSupplierFilter) : tours}
                categories={categories}
                locations={locations}
                tourTypes={tourTypes}
                handleEdit={handleEdit}
                handleDelete={handleDelete}
                handleCloneTour={handleCloneTour}
                handleExportTours={handleExportTours}
                handleImportTours={handleImportTours}
                resetForm={resetForm}
                setActiveMenu={setActiveMenu}
              />
            </div>
          )}

          {/* Meta Management (Categories, Types, Locations) */}
          {activeMenu === 'analytics' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <AnalyticsManager bookings={bookings} tours={tours} />
            </div>
          )}

          {activeMenu === 'google-analytics' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <GoogleAnalytics />
            </div>
          )}
          {['categories', 'tour-types', 'locations', 'labels'].includes(activeMenu) && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
               <MetaManager 
                 type={activeMenu as 'categories' | 'tour-types' | 'locations' | 'labels'}
                 items={
                   activeMenu === 'categories' ? categories : 
                   activeMenu === 'tour-types' ? tourTypes : 
                   activeMenu === 'labels' ? labels :
                   locations
                 }
               />
            </div>
          )}
          {activeMenu === 'addons' && (
             <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
                <AddOnManager items={globalAddOns} />
             </div>
          )}
          {activeMenu === 'transports' && (
             <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
                <TransportOptionManager items={globalTransports} />
             </div>
          )}
          {activeMenu === 'bookings' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <BookingManagementPanel
                setGlobalSelectedBooking={setGlobalSelectedBooking}
                setOriginalBooking={setOriginalBooking}
                setIsBookingDetailOpen={setIsBookingDetailOpen}
                setAssignBooking={setAssignBooking}
                setIsAssignOpen={setIsAssignOpen}
                handlePrintManifest={handlePrintManifest}
                updateBookingStatus={updateBookingStatus}
                handleDeleteBooking={handleDeleteBooking}
                allGuides={allGuides}
                currentUserProfile={currentUserProfile}
                bookings={bookings}
                tours={tours}
              />
            </div>
          )}
          {activeMenu === 'import-bookings' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <ImportBooking 
                onSuccess={() => setActiveMenu('bookings')}
                commSettings={commSettings}
              />
            </div>
          )}
          {activeMenu === 'inquiries' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <InquiryManager />
            </div>
          )}
          {activeMenu === 'tickets' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <TicketManager />
            </div>
          )}
          {activeMenu === 'live-inventory' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
               <LiveInventoryManager />
            </div>
          )}
          {activeMenu === 'guides' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <GuideManager />
            </div>
          )}
          {activeMenu === 'schedule' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
              <BookingManagementPanel
                setGlobalSelectedBooking={setGlobalSelectedBooking}
                setOriginalBooking={setOriginalBooking}
                setIsBookingDetailOpen={setIsBookingDetailOpen}
                setAssignBooking={setAssignBooking}
                setIsAssignOpen={setIsAssignOpen}
                handlePrintManifest={handlePrintManifest}
                updateBookingStatus={updateBookingStatus}
                handleDeleteBooking={handleDeleteBooking}
                allGuides={allGuides}
                currentUserProfile={currentUserProfile}
                bookings={bookings}
                initialView="calendar"
                tours={tours}
              />
            </div>
          )}
          {activeMenu === 'reports' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
               <BookingReports currentUserProfile={currentUserProfile} />
            </div>
          )}
          {activeMenu === 'payouts' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
               <PayoutManager currentUserProfile={currentUserProfile} />
            </div>
          )}
          {activeMenu === 'coupons' && (
             <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
                <CouponManager items={coupons} />
             </div>
          )}
          {activeMenu === 'pages' && (
             <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
                <PageManager />
             </div>
          )}
          {activeMenu === 'blog' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
               <BlogManager commSettings={commSettings} openMediaGallery={openMediaGallery} />
            </div>
          )}
          {activeMenu === 'ai-hub' && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
               <AIHubManager />
            </div>
          )}
          {(['users', 'users-superadmins', 'users-admins', 'users-suppliers', 'users-agents', 'users-customers'] as MenuId[]).includes(activeMenu) && (
            <div className="space-y-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
               <UserManager 
                 users={users} 
                 setUsers={setUsers} 
                 onDeleteUser={handleDeleteUser} 
                 allTours={tours}
                 bookings={bookings}
                 currentUserProfile={currentUserProfile}
                 resetForm={resetForm}
                 setFormData={setFormData}
                 formData={formData}
                 setActiveMenu={setActiveMenu}
                 setTourSupplierFilter={setTourSupplierFilter}
                 roleFilter={
                   activeMenu === 'users-superadmins' ? 'superadmin' :
                   activeMenu === 'users-admins' ? 'admin' :
                   activeMenu === 'users-suppliers' ? 'supplier' :
                   activeMenu === 'users-agents' ? 'agent' :
                   activeMenu === 'users-customers' ? 'customer' :
                   undefined
                 }
               />
            </div>
          )}
          {activeMenu === 'access-roles' && (
            <div className="space-y-6">
                <div className="bg-white p-6 sm:p-8 rounded-[10px] border border-[#E6DDD0]">
                    <div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-2">
                        <div className="flex items-center gap-3.5">
                          <div className="h-11 w-11 rounded-[8px] bg-[#163326] text-white flex items-center justify-center shrink-0">
                            <Icons.ShieldCheck className="h-5 w-5" />
                          </div>
                          <div>
                            <h2 className="text-xl sm:text-2xl font-bold text-[#15231C] tracking-tight">Access Control &amp; User Roles</h2>
                            <p className="text-sm text-[#64756B]">Five-tier role hierarchy governing platform ownership, administration, partners, and guests.</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveMenu('users')}
                          className="px-4 py-2.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] text-xs font-semibold transition-colors self-start sm:self-auto"
                        >
                          Open User Directory
                        </button>
                      </div>
                      
                      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5 mt-8">
                          {[
                              { 
                                role: 'Superadmin', 
                                id: 'users-superadmins',
                                icon: Icons.ShieldAlert,
                                permissions: [
                                  'Root system ownership & governance',
                                  'Promote or revoke Administrator roles',
                                  'Database backup & selective restore',
                                  'Payment gateway & security credentials',
                                  'Protected from unauthorized deletion'
                                ]
                              },
                              { 
                                role: 'Administrator', 
                                id: 'users-admins',
                                icon: Icons.ShieldCheck,
                                permissions: [
                                  'Manage daily operations & bookings',
                                  'Approve suppliers, agents & customers',
                                  'Full tour catalog & pricing control',
                                  'Financial reporting & payout processing',
                                  'Blog, AI Hub, and review moderation'
                                ]
                              },
                              { 
                                role: 'Supplier / Partner', 
                                id: 'users-suppliers',
                                icon: Icons.Store,
                                permissions: [
                                  'Manage company tours & packages',
                                  'View & update assigned booking status',
                                  'Assign company drivers & guides',
                                  'Automated commission & payout tracking',
                                  'Company profile & settlement setup'
                                ]
                              },
                              { 
                                role: 'Travel Agent', 
                                id: 'users-agents',
                                icon: Icons.Briefcase,
                                permissions: [
                                  'Wholesale B2B discount rates',
                                  'Book tours on behalf of agency clients',
                                  'Manage agency reservation manifest',
                                  'Net rate & commission dashboard',
                                  'Priority booking confirmation'
                                ]
                              },
                              { 
                                role: 'Customer / Traveler', 
                                id: 'users-customers',
                                icon: Icons.Users,
                                permissions: [
                                  'Book public tours & custom packages',
                                  'Track personal reservations & vouchers',
                                  'Submit verified tour reviews & photos',
                                  'Save AI trip plans & favorite wishlist',
                                  'Direct support ticket messaging'
                                ]
                              }
                          ].map((r, i) => (
                              <div key={i} className="flex flex-col p-5 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] hover:border-[#163326]/40 transition-colors">
                                  <div className="flex items-center justify-between mb-4">
                                    <div className="h-10 w-10 rounded-[8px] bg-white border border-[#E6DDD0] text-[#163326] flex items-center justify-center">
                                        <r.icon className="h-5 w-5" />
                                    </div>
                                    <button 
                                      onClick={() => setActiveMenu(r.id as MenuId)}
                                      className="text-xs font-semibold text-[#163326] hover:underline flex items-center gap-1.5"
                                    >
                                      Manage {r.role}s <Icons.ArrowRight className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                  
                                  <h3 className="text-base font-bold text-[#15231C] mb-2">{r.role}</h3>
                                  <div className="space-y-2 mt-1">
                                    {r.permissions.map((p, pi) => (
                                      <div key={pi} className="flex items-center gap-2 text-xs text-[#3C4B43] font-medium">
                                        <Icons.CheckCircle2 className="h-3.5 w-3.5 text-[#1F5E3B] shrink-0" />
                                        {p}
                                      </div>
                                    ))}
                                  </div>
                              </div>
                          ))}
                      </div>

                      <div className="mt-8 p-4 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] flex items-center gap-3">
                        <Icons.Info className="h-4 w-4 text-[#64756B] shrink-0" />
                        <p className="text-xs text-[#64756B]">
                          Role permissions are enforced via Firestore Security Rules. Assign user roles from the Users menu.
                        </p>
                      </div>
                    </div>
                </div>
            </div>
          )}
          {activeMenu === 'urgency-points' && (
             <div className="space-y-8">
                <UrgencyPointManager items={urgencyPoints} />
             </div>
          )}
          {activeMenu === 'reviews' && (
            <div className="space-y-8">
              <ReviewManager tours={tours} />
            </div>
          )}
          {activeMenu === 'communication' && (
            <div className="space-y-8">
              <CommunicationManager />
            </div>
          )}
          {activeMenu === 'payment-settings' && (
             <div className="space-y-8">
                <PaymentManager />
             </div>
          )}
          {activeMenu === 'company-profile' && currentUserProfile && (
             <div className="space-y-8">
                <CompanyProfile userData={currentUserProfile} />
             </div>
          )}
          {activeMenu === 'general-settings' && (
             <div className="space-y-8">
                <GeneralSettings openMediaGallery={openMediaGallery} />
             </div>
          )}
          {activeMenu === 'menu-builder' && (
             <div className="space-y-8">
                <MenuBuilder />
             </div>
          )}
          {activeMenu === 'tour-json-generator' && (
             <div className="space-y-8">
                <TourJsonGenerator
                  defaultSupplierName={siteSettings?.siteName || DEFAULT_BRAND_NAME}
                  defaultContactEmail={siteSettings?.supportEmail || DEFAULT_BRAND_EMAIL}
                  defaultContactPhone={siteSettings?.supportPhone || '+1 (555) 010-2000'}
                  existingTours={tours}
                  onImportTourJson={handleImportGeneratedTourJson}
                  onOpenInEditor={handleOpenGeneratedTourInEditor}
                  onImportAndOpenInEditor={handleImportAndOpenTourInEditor}
                  onPreviewInEditor={handlePreviewGeneratedJsonInEditor}
                  onSkipAiOpenClone={handleOpenCloneDirectlyInEditor}
                />
             </div>
          )}
          {activeMenu === 'bulk-review-generator' && (
             <div className="space-y-8">
                <BulkReviewGenerator
                  tours={tours}
                  onNavigateToReviews={() => setActiveMenu('reviews')}
                />
             </div>
          )}
          {activeMenu === 'r2-image-importer' && (
             <div className="space-y-8">
                <R2ImageImporter />
             </div>
          )}
          {activeMenu === 'sync-diagnostics' && (
             <div className="space-y-8">
                <SyncDiagnosticPanel
                  tours={tours}
                  onToursRefreshed={(freshTours) => setTours(freshTours)}
                />
             </div>
          )}
          {activeMenu === 'backup' && (
             <div className="space-y-8">
                <BackupManager />
             </div>
          )}
          {activeMenu === 'popups-manager' && (
             <div className="space-y-8">
                <PopupManager />
             </div>
          )}
          {activeMenu === 'timeslots' && (
             <div className="space-y-8">
                <BookingTimeManager />
             </div>
          )}
          {/* Add/Edit Tour View */}
          {activeMenu === 'tours' && (() => {
            const cheapestPkgPricing = getCheapestPackagePricing(
              formData.packages || [],
              formData.bookingModel || 'tiered'
            );
            const effectiveCover = formData.featuredImage || formData.gallery?.[0] || '';
            const missingEssentials: string[] = [];
            if (!formData.title?.trim()) missingEssentials.push('Title');
            if (!(Number(formData.regularPrice) > 0 || cheapestPkgPricing.displayPrice > 0)) missingEssentials.push('Price');
            if (!effectiveCover) missingEssentials.push('Cover photo');

            const advancedCountParts: string[] = [];
            if (formData.timeSlots?.length) advancedCountParts.push(`${formData.timeSlots.length} time slots`);
            if (formData.labelIds?.length) advancedCountParts.push(`${formData.labelIds.length} labels`);
            if (formData.urgencyPointIds?.length) advancedCountParts.push(`${formData.urgencyPointIds.length} trust points`);
            if (formData.locationMapUrl) advancedCountParts.push('Map set');

            const handleTitleChange = (nextTitle: string) => {
              setFormData((prev) => ({
                ...prev,
                title: nextTitle,
                ...(!editingId && !slugManuallyEdited ? { slug: slugifyTourTitle(nextTitle) } : {}),
              }));
            };

            const handleZoneSelectChange = (val: string) => {
              if (val === '__custom__') {
                setShowCustomZoneInput(true);
                setFormData((prev) => ({ ...prev, locationId: '' }));
                return;
              }
              setShowCustomZoneInput(false);
              const matchedLoc = locations.find((l) => l.id === val);
              setFormData((prev) => ({
                ...prev,
                locationId: val,
                locationZone: matchedLoc?.name || '',
                location: prev.location?.trim() ? prev.location : (matchedLoc?.name ? `${matchedLoc.name}, Bali` : ''),
              }));
            };

            const renderClassificationRow = () => (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <div>
                  <label className={FIELD_LABEL}>Category</label>
                  <select
                    value={formData.categoryId || ''}
                    onChange={(e) => setFormData({ ...formData, categoryId: e.target.value })}
                    className={FIELD_SELECT}
                  >
                    <option value="">Select category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={FIELD_LABEL}>Destination / Location Zone</label>
                  <select
                    value={showCustomZoneInput ? '__custom__' : (formData.locationId || '')}
                    onChange={(e) => handleZoneSelectChange(e.target.value)}
                    className={FIELD_SELECT}
                  >
                    <option value="">Select location zone</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                    <option value="__custom__">+ Custom zone...</option>
                  </select>
                  {showCustomZoneInput && (
                    <input
                      type="text"
                      placeholder="Type custom zone (e.g. Ubud, Nusa Penida)"
                      value={formData.locationZone || ''}
                      onChange={(e) => setFormData({ ...formData, locationZone: e.target.value })}
                      className={cn(FIELD_INPUT, 'mt-2')}
                    />
                  )}
                </div>

                <div>
                  <label className={FIELD_LABEL}>Tour Type</label>
                  <div className="grid grid-cols-2 h-10 p-1 rounded-[8px] bg-[#F4F0E8] border border-[#DDD5C7]">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, tourFormat: 'private' })}
                      className={cn(
                        'rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                        (formData.tourFormat || 'private') === 'private'
                          ? 'bg-[#163326] text-white'
                          : 'text-[#5A6760] hover:text-[#15231C]'
                      )}
                    >
                      Private
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, tourFormat: 'group' })}
                      className={cn(
                        'rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                        formData.tourFormat === 'group'
                          ? 'bg-[#163326] text-white'
                          : 'text-[#5A6760] hover:text-[#15231C]'
                      )}
                    >
                      Group Tour
                    </button>
                  </div>
                </div>
              </div>
            );

            const renderPhotoGalleryBlock = () => (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-[#15231C]">Cover Photo &amp; Gallery</h4>
                    <p className="text-xs text-[#64756B]">Click any photo to set it as the cover image. First uploaded photo is selected automatically.</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="relative h-9 px-3.5 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                      {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Upload Photos
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleFileUpload}
                        className="sr-only"
                        disabled={isUploading}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        openMediaGallery((urls) => {
                          setFormData((prev) => ({
                            ...prev,
                            gallery: [...(prev.gallery || []), ...urls],
                            featuredImage: prev.featuredImage || urls[0] || '',
                          }));
                        }, true);
                      }}
                      className="h-9 px-3.5 rounded-[8px] bg-white border border-[#DDD5C7] hover:bg-[#FAF7F2] text-[#15231C] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-[#163326]" />
                      Media Library
                    </button>
                  </div>
                </div>

                {formData.gallery && formData.gallery.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                    {formData.gallery.map((url, i) => {
                      const isFeatured = effectiveCover === url;
                      return (
                        <div
                          key={`${url}-${i}`}
                          onClick={() => setFormData({ ...formData, featuredImage: url })}
                          className={cn(
                            'relative aspect-[4/3] overflow-hidden rounded-[8px] bg-[#F4F0E8] group border cursor-pointer transition-colors',
                            isFeatured ? 'border-[#163326] ring-2 ring-[#163326]/20' : 'border-[#DDD5C7] hover:border-[#163326]/50'
                          )}
                        >
                          <SmartImage src={url} alt={`Gallery image ${i + 1}`} aspectRatio="auto" className="h-full w-full object-cover" />
                          {isFeatured && (
                            <span className="absolute top-1.5 left-1.5 bg-[#163326] text-white text-[10px] font-semibold px-2 py-0.5 rounded-[5px]">
                              Cover
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const remaining = (formData.gallery || []).filter((_, idx) => idx !== i);
                              setFormData({
                                ...formData,
                                gallery: remaining,
                                featuredImage: isFeatured ? (remaining[0] || '') : formData.featuredImage,
                              });
                            }}
                            title="Remove photo"
                            className="absolute top-1.5 right-1.5 h-6 w-6 rounded-[6px] bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-[8px] border border-dashed border-[#CFC6B8] bg-[#FAF7F2]/60 py-8 px-4 text-center">
                    <p className="text-xs font-medium text-[#64756B]">
                      No photos yet. Upload at least one landscape photo or pick from your Media Library.
                    </p>
                  </div>
                )}
              </div>
            );

            return (
              <div className="space-y-4">
                {/* Clean Unified Editor Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 rounded-[10px] border border-[#E6DDD0]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {/* Quick vs Full vs AI JSON Generator Mode Switch */}
                    <div className="inline-flex items-center p-1 rounded-[8px] bg-[#F4F0E8] border border-[#DDD5C7]">
                      <button
                        type="button"
                        onClick={() => setTourEditorMode('quick')}
                        className={cn(
                          'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                          tourEditorMode === 'quick'
                            ? 'bg-[#163326] text-white'
                            : 'text-[#5A6760] hover:text-[#15231C]'
                        )}
                      >
                        Quick Create
                      </button>
                      <button
                        type="button"
                        onClick={() => setTourEditorMode('full')}
                        className={cn(
                          'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                          tourEditorMode === 'full'
                            ? 'bg-[#163326] text-white'
                            : 'text-[#5A6760] hover:text-[#15231C]'
                        )}
                      >
                        Full Editor
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (formData.title?.trim() || (formData.packages && formData.packages.length > 0)) {
                            setAiJsonSourceTour({
                              ...formData,
                              id: editingId || undefined,
                              highlights: highlightsText
                                .split('\n')
                                .map((s) => s.trim())
                                .filter(Boolean),
                              inclusions: inclusionsText
                                .split('\n')
                                .map((s) => s.trim())
                                .filter(Boolean),
                              exclusions: exclusionsText
                                .split('\n')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            });
                            setAiJsonSourceMode(editingId ? 'edit-current' : 'clone');
                          }
                          setTourEditorMode('ai-json');
                        }}
                        className={cn(
                          'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5',
                          tourEditorMode === 'ai-json'
                            ? 'bg-[#163326] text-white'
                            : 'text-[#5A6760] hover:text-[#15231C]'
                        )}
                      >
                        <Sparkles className={cn('h-3.5 w-3.5', tourEditorMode === 'ai-json' ? 'text-[#F6C48A]' : 'text-[#B86B1E]')} />
                        AI JSON Generator
                      </button>
                    </div>

                    <div className="hidden sm:block h-5 w-px bg-[#E6DDD0]" />

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCopySourceTourId('');
                        setShowCopyModal(true);
                      }}
                      className="h-9 px-3 rounded-[8px] bg-white border border-[#DDD5C7] text-[#15231C] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FAF7F2] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5 text-[#5A6760]" />
                      Copy From Tour
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="h-9 px-3 rounded-[8px] bg-white border border-[#DDD5C7] text-[#5A6760] hover:text-[#15231C] hover:bg-[#FAF7F2] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                      <Icons.Upload className="h-3.5 w-3.5" /> Import JSON
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleImportTourToEditor(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleExportFormTour}
                      className="h-9 px-3 rounded-[8px] bg-white border border-[#DDD5C7] text-[#5A6760] hover:text-[#15231C] hover:bg-[#FAF7F2] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Icons.Download className="h-3.5 w-3.5" /> Export JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMenu('all-tours')}
                      className="h-9 px-3 rounded-[8px] text-[#5A6760] hover:text-[#15231C] hover:bg-[#FAF7F2] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <List className="h-3.5 w-3.5" /> All Tours
                    </button>
                    {editingId && (
                      <button
                        type="button"
                        onClick={resetForm}
                        className="h-9 px-3 rounded-[8px] text-[#9E3B33] hover:bg-[#FDF2F2] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel Edit
                      </button>
                    )}
                  </div>
                </div>

                {/* Preview Banner when loaded from Tour JSON Generator */}
                {tourEditorMode !== 'ai-json' && aiPreviewBanner && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-[10px] border border-[#C4E2D0] bg-[#EEF4F0] text-[#163326] text-xs">
                    <div className="flex items-start gap-2.5">
                      <Sparkles className="h-4 w-4 text-[#1F5E3B] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">
                          {aiPreviewBanner.mode === 'clone'
                            ? `Previewing cloned tour draft${aiPreviewBanner.sourceTitle ? ` from "${aiPreviewBanner.sourceTitle}"` : ''} — Not published yet`
                            : aiPreviewBanner.mode === 'edit-current'
                            ? 'Previewing AI-updated tour draft — Review changes before saving'
                            : 'Previewing AI-generated tour draft — Not published yet'}
                        </p>
                        <p className="text-[#455F52] mt-0.5">
                          Review your description, highlights, itinerary, and packages across the tabs below, make any tweaks, then click{' '}
                          <span className="font-semibold text-[#163326]">{editingId ? 'Update Tour' : 'Publish Tour'}</span>.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAiJsonSourceTour({
                            ...formData,
                            id: editingId || undefined,
                            highlights: highlightsText
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                            inclusions: inclusionsText
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                            exclusions: exclusionsText
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          });
                          setAiJsonSourceMode(editingId ? 'edit-current' : 'clone');
                          setTourEditorMode('ai-json');
                        }}
                        className="px-3 py-1.5 rounded-[7px] bg-white border border-[#C4E2D0] text-[#163326] hover:bg-[#FAF7F2] font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Refine Again with AI
                      </button>
                      <button
                        type="button"
                        aria-label="Dismiss preview notice"
                        onClick={() => setAiPreviewBanner(null)}
                        className="p-1 text-[#455F52] hover:text-[#163326] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Main Editor Surface */}
                {tourEditorMode === 'ai-json' ? (
                  <TourJsonGenerator
                    embedded
                    defaultSupplierName={siteSettings?.siteName || DEFAULT_BRAND_NAME}
                    defaultContactEmail={siteSettings?.supportEmail || DEFAULT_BRAND_EMAIL}
                    defaultContactPhone={siteSettings?.supportPhone || '+1 (555) 010-2000'}
                    existingTours={tours}
                    initialSourceTour={aiJsonSourceTour}
                    initialSourceMode={aiJsonSourceMode}
                    onImportTourJson={handleImportGeneratedTourJson}
                    onOpenInEditor={handleOpenGeneratedTourInEditor}
                    onImportAndOpenInEditor={handleImportAndOpenTourInEditor}
                    onPreviewInEditor={handlePreviewGeneratedJsonInEditor}
                    onSkipAiOpenClone={handleOpenCloneDirectlyInEditor}
                  />
                ) : (
                <form
                  onSubmit={handleSubmit}
                  className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden"
                >
                  {tourEditorMode === 'quick' ? (
                    /* ======================== QUICK CREATE MODE (60-SECOND SINGLE PAGE) ======================== */
                    <div className="p-5 sm:p-8 space-y-8">
                      {/* Header + 1-Click Defaults */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-[#ECE5D8]">
                        <div>
                          <h2 className="text-lg font-bold text-[#15231C] tracking-tight">
                            {editingId ? 'Quick Edit Tour' : 'Quick Tour Setup'}
                          </h2>
                          <p className="text-xs text-[#64756B] mt-0.5">
                            Fill the essentials below to publish fast. URL slug, cover photo, and a standard bookable package are generated automatically.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={applyStandardBaliDefaults}
                          className="h-9 px-3.5 rounded-[8px] border border-[#DDD5C7] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#163326] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <CheckCircle className="h-3.5 w-3.5 text-[#163326]" />
                          Fill Bali Standard Defaults
                        </button>
                      </div>

                      {/* 01. Core Details & Classification */}
                      <section className="space-y-4">
                        <h3 className="text-xs font-bold text-[#64756B]">01. Core Details &amp; Classification</h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div className="md:col-span-2">
                            <label className={FIELD_LABEL}>Tour Title *</label>
                            <input
                              required
                              placeholder="e.g. Bali: Tanah Lot, Jatiluwih Rice Terrace & Ulun Danu Temple"
                              value={formData.title}
                              onChange={(e) => handleTitleChange(e.target.value)}
                              className={FIELD_INPUT}
                            />
                          </div>
                          <div>
                            <label className={FIELD_LABEL}>Status</label>
                            <select
                              value={formData.status}
                              onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                              className={FIELD_SELECT}
                            >
                              <option value="published">Published</option>
                              <option value="draft">Draft</option>
                              <option value="pending">Pending Review</option>
                            </select>
                          </div>
                        </div>

                        {renderClassificationRow()}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className={FIELD_LABEL}>Duration</label>
                            <input
                              placeholder="e.g. Full Day (8–10 Hours)"
                              value={formData.duration}
                              onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
                              className={FIELD_INPUT}
                            />
                          </div>
                          <div>
                            <label className={FIELD_LABEL}>Detailed Location</label>
                            <input
                              placeholder="e.g. Ubud, Bali, Indonesia"
                              value={formData.location}
                              onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                              className={FIELD_INPUT}
                            />
                          </div>
                        </div>
                      </section>

                      {/* 02. Pricing & Quick Package */}
                      <section className="space-y-4 pt-6 border-t border-[#ECE5D8]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-bold text-[#64756B]">02. Pricing &amp; Bookable Package</h3>
                          <button
                            type="button"
                            onClick={() => {
                              setTourEditorMode('full');
                              setActiveTab('pricing');
                            }}
                            className="text-xs font-semibold text-[#163326] hover:underline underline-offset-4 cursor-pointer"
                          >
                            Open Multi-Package Builder →
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <label className={FIELD_LABEL}>Starting Price (USD) *</label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#64756B]">$</span>
                              <input
                                type="number"
                                min="0"
                                placeholder="55"
                                value={formData.regularPrice || ''}
                                onChange={(e) => setFormData({ ...formData, regularPrice: Number(e.target.value) })}
                                className={cn(FIELD_INPUT, 'pl-7 tabular-nums')}
                              />
                            </div>
                          </div>
                          <div>
                            <label className={FIELD_LABEL}>Compare-at Price (Optional)</label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#64756B]">$</span>
                              <input
                                type="number"
                                min="0"
                                placeholder="75"
                                value={formData.discountPrice || ''}
                                onChange={(e) => setFormData({ ...formData, discountPrice: Number(e.target.value) })}
                                className={cn(FIELD_INPUT, 'pl-7 tabular-nums')}
                              />
                            </div>
                          </div>
                          <div>
                            <label className={FIELD_LABEL}>Daily Capacity (Optional)</label>
                            <input
                              type="number"
                              min="0"
                              placeholder="e.g. 20"
                              value={formData.maxCapacity || ''}
                              onChange={(e) => setFormData({ ...formData, maxCapacity: Number(e.target.value) })}
                              className={cn(FIELD_INPUT, 'tabular-nums')}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 rounded-[8px] bg-[#FAF7F2] border border-[#ECE5D8] text-xs text-[#5A6760]">
                          {formData.packages && formData.packages.length > 0 ? (
                            <>
                              <span>
                                <strong className="text-[#15231C] tabular-nums">{formData.packages.length}</strong> package(s) configured
                                {cheapestPkgPricing.displayPrice > 0 ? ` · Starting from $${cheapestPkgPricing.displayPrice}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setTourEditorMode('full');
                                  setActiveTab('pricing');
                                }}
                                className="font-semibold text-[#163326] hover:underline cursor-pointer"
                              >
                                Edit packages
                              </button>
                            </>
                          ) : (
                            <>
                              <span>
                                No custom packages yet — saving will automatically create a bookable{' '}
                                <strong className="text-[#15231C]">
                                  {formData.tourFormat === 'group' ? 'Standard Group Tour' : 'Standard Private Tour'}
                                </strong>{' '}
                                package using your starting price.
                              </span>
                              {Number(formData.regularPrice) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => createQuickStandardPackage(Number(formData.regularPrice), Number(formData.discountPrice))}
                                  className="font-semibold text-[#163326] hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  Create now &amp; customize
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </section>

                      {/* 03. Photos */}
                      <section className="pt-6 border-t border-[#ECE5D8]">
                        {renderPhotoGalleryBlock()}
                      </section>

                      {/* 04. Overview, Highlights & Inclusions */}
                      <section className="space-y-4 pt-6 border-t border-[#ECE5D8]">
                        <h3 className="text-xs font-bold text-[#64756B]">04. Overview, Highlights &amp; Inclusions</h3>
                        <div>
                          <label className={FIELD_LABEL}>Overview Description</label>
                          <textarea
                            rows={3}
                            placeholder="Write one clear paragraph explaining what makes this Bali tour special..."
                            value={formData.description}
                            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                            className={FIELD_TEXTAREA}
                          />
                        </div>

                        <div>
                          <label className={FIELD_LABEL}>Tour Highlights (One per line)</label>
                          <textarea
                            rows={4}
                            placeholder={'Explore Tanah Lot ocean temple\nWalk through UNESCO Jatiluwih rice terraces\nVisit lakeside Ulun Danu Beratan Temple'}
                            value={highlightsText}
                            onChange={(e) => setHighlightsText(e.target.value)}
                            className={FIELD_TEXTAREA}
                          />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className={FIELD_LABEL}>What&apos;s Included (One per line)</label>
                            <textarea
                              rows={4}
                              placeholder={'Private A/C vehicle with fuel\nEnglish-speaking driver & guide\nHotel pickup & drop-off'}
                              value={inclusionsText}
                              onChange={(e) => setInclusionsText(e.target.value)}
                              className={FIELD_TEXTAREA}
                            />
                          </div>
                          <div>
                            <label className={FIELD_LABEL}>What&apos;s Excluded (One per line)</label>
                            <textarea
                              rows={4}
                              placeholder={'Personal expenses\nLunch & drinks\nGratuities (optional)'}
                              value={exclusionsText}
                              onChange={(e) => setExclusionsText(e.target.value)}
                              className={FIELD_TEXTAREA}
                            />
                          </div>
                        </div>
                      </section>

                      {/* Gentle handoff to Full Editor */}
                      <div className="pt-4 border-t border-[#ECE5D8] flex flex-wrap items-center justify-between gap-2 text-xs text-[#64756B]">
                        <span>Want to add a day-by-day itinerary, multiple packages, extras, vehicle upgrades, labels, FAQs, or SEO?</span>
                        <button
                          type="button"
                          onClick={() => setTourEditorMode('full')}
                          className="font-semibold text-[#163326] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                        >
                          Switch to Full Editor (5 sections) →
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* ======================== FULL EDITOR MODE (SIMPLIFIED 5 SECTIONS) ======================== */
                    <div className="flex flex-col">
                      {/* Horizontal 5-Section Navigation Bar */}
                      <div className="border-b border-[#E6DDD0] bg-[#FAF7F2]/70 px-4 sm:px-6 overflow-x-auto scrollbar-none">
                        <div className="flex items-center gap-1 min-w-max">
                          {tabs.map((tab, idx) => {
                            const isActive = activeTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={cn(
                                  'relative flex items-center gap-2 px-3.5 py-3.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border-b-2 -mb-px',
                                  isActive
                                    ? 'border-[#163326] text-[#163326]'
                                    : 'border-transparent text-[#64756B] hover:text-[#15231C]'
                                )}
                              >
                                <span className={cn('tabular-nums text-[11px]', isActive ? 'text-[#163326]' : 'text-[#98A39D]')}>
                                  0{idx + 1}
                                </span>
                                <span>{tab.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="p-5 sm:p-8 space-y-8">
                        {/* SECTION 1: BASICS & MEDIA */}
                        {activeTab === 'basic' && (
                          <div className="space-y-8">
                            {/* Core Identity */}
                            <div className="space-y-4">
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="md:col-span-2">
                                  <label className={FIELD_LABEL}>Tour Title *</label>
                                  <input
                                    required
                                    placeholder="e.g. Bali Tropical Jungle Trek"
                                    value={formData.title}
                                    onChange={(e) => handleTitleChange(e.target.value)}
                                    className={FIELD_INPUT}
                                  />
                                </div>
                                {isAdminRole(currentUserProfile?.role) ? (
                                  <div>
                                    <label className={FIELD_LABEL}>Approval Status</label>
                                    <select
                                      value={formData.status}
                                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                                      className={FIELD_SELECT}
                                    >
                                      <option value="published">Published</option>
                                      <option value="pending">Pending Review</option>
                                      <option value="draft">Draft</option>
                                      <option value="rejected">Rejected</option>
                                    </select>
                                  </div>
                                ) : (
                                  <div>
                                    <label className={FIELD_LABEL}>Duration</label>
                                    <input
                                      placeholder="e.g. Full Day (8–10 Hours)"
                                      value={formData.duration}
                                      onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
                                      className={FIELD_INPUT}
                                    />
                                  </div>
                                )}
                              </div>

                              {renderClassificationRow()}

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                  <label className={FIELD_LABEL}>Detailed Location</label>
                                  <input
                                    placeholder="e.g. Ubud, Bali"
                                    value={formData.location}
                                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                                    className={FIELD_INPUT}
                                  />
                                </div>
                                <div>
                                  <label className={FIELD_LABEL}>Duration</label>
                                  <input
                                    placeholder="e.g. 7–8 Hours"
                                    value={formData.duration}
                                    onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
                                    className={FIELD_INPUT}
                                  />
                                </div>
                              </div>

                              <div>
                                <label className={FIELD_LABEL}>Overview Description (One Paragraph)</label>
                                <textarea
                                  rows={3}
                                  placeholder="Write one concise paragraph summarizing what travelers can expect on this tour..."
                                  value={formData.description}
                                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                  className={FIELD_TEXTAREA}
                                />
                              </div>
                            </div>

                            {/* Cover Photo & Gallery */}
                            <div className="pt-6 border-t border-[#ECE5D8]">
                              {renderPhotoGalleryBlock()}
                            </div>

                            {/* Collapsible Advanced Display, Schedule, Labels & Map */}
                            <div className="pt-6 border-t border-[#ECE5D8]">
                              <button
                                type="button"
                                onClick={() => setShowAdvancedBasic((v) => !v)}
                                className="w-full flex items-center justify-between gap-4 py-2 text-left cursor-pointer group"
                              >
                                <div>
                                  <h4 className="text-sm font-bold text-[#15231C] group-hover:text-[#163326]">
                                    Display Labels, Schedule, Supplier &amp; Map
                                  </h4>
                                  <p className="text-xs text-[#64756B] mt-0.5">
                                    {advancedCountParts.length > 0
                                      ? advancedCountParts.join(' · ')
                                      : 'Optional card badges, urgency features, departure times, URL slug, supplier & map'}
                                  </p>
                                </div>
                                <ChevronDown
                                  className={cn(
                                    'h-4 w-4 text-[#64756B] transition-transform duration-200 shrink-0',
                                    showAdvancedBasic && 'rotate-180'
                                  )}
                                />
                              </button>

                              {showAdvancedBasic && (
                                <div className="mt-5 space-y-6 pt-5 border-t border-[#EFE8DC]">
                                  {/* Slug, Supplier, Optional Sub-Type */}
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <div>
                                      <label className={FIELD_LABEL}>Tour Slug (URL)</label>
                                      <input
                                        placeholder="auto-generated-from-title"
                                        value={formData.slug}
                                        onChange={(e) => {
                                          setSlugManuallyEdited(true);
                                          setFormData({ ...formData, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') });
                                        }}
                                        className={cn(FIELD_INPUT, 'font-mono text-xs')}
                                      />
                                    </div>
                                    {isAdminRole(currentUserProfile?.role) && (
                                      <div>
                                        <label className={FIELD_LABEL}>Assigned Supplier</label>
                                        <select
                                          value={formData.supplierId}
                                          onChange={(e) => {
                                            const s = users.find((u) => u.uid === e.target.value);
                                            setFormData({
                                              ...formData,
                                              supplierId: e.target.value,
                                              supplierName: s ? (s.companyName || s.displayName) : '',
                                              supplierEmail: s ? (s.publicEmail || s.email) : '',
                                            });
                                          }}
                                          className={FIELD_SELECT}
                                        >
                                          <option value="">No Supplier (Direct)</option>
                                          {users.filter((u) => u.role === 'supplier').map((s) => {
                                            const email = s.publicEmail || s.email;
                                            return (
                                              <option key={s.uid} value={s.uid}>
                                                {s.companyName || s.displayName} ({email || 'No email'})
                                              </option>
                                            );
                                          })}
                                        </select>
                                        {formData.supplierId && !users.find((u) => u.uid === formData.supplierId)?.email && !users.find((u) => u.uid === formData.supplierId)?.publicEmail && (
                                          <p className="text-[11px] text-rose-600 font-medium mt-1">
                                            Warning: This supplier has no email configured for notifications.
                                          </p>
                                        )}
                                      </div>
                                    )}
                                    {tourTypes.length > 0 && (
                                      <div>
                                        <label className={FIELD_LABEL}>Sub-Type Tag (Optional)</label>
                                        <select
                                          value={formData.tourTypeId || ''}
                                          onChange={(e) => setFormData({ ...formData, tourTypeId: e.target.value })}
                                          className={FIELD_SELECT}
                                        >
                                          <option value="">None</option>
                                          {tourTypes.map((t) => (
                                            <option key={t.id} value={t.id}>{t.name}</option>
                                          ))}
                                        </select>
                                      </div>
                                    )}
                                  </div>

                                  {/* Card Badge Labels & Placements */}
                                  <div className="space-y-4 pt-4 border-t border-[#EFE8DC]">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <h5 className="text-xs font-bold text-[#15231C]">Card Labels &amp; Placement</h5>
                                      <span className="text-xs text-[#64756B]">Choose where badges appear on tour cards</span>
                                    </div>

                                    {labels.length > 0 ? (
                                      <>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                                          {labels.map((l) => {
                                            const checked = formData.labelIds?.includes(l.id) || false;
                                            return (
                                              <label
                                                key={l.id}
                                                className={cn(
                                                  'flex items-center gap-2 h-10 px-3 rounded-[8px] border transition-colors cursor-pointer',
                                                  checked ? 'border-[#163326] bg-[#EEF4F0]/60' : 'border-[#DDD5C7] bg-white hover:bg-[#FAF7F2]'
                                                )}
                                              >
                                                <input
                                                  type="checkbox"
                                                  className="sr-only"
                                                  checked={checked}
                                                  onChange={(e) => {
                                                    const ids = formData.labelIds || [];
                                                    const newIds = e.target.checked ? [...ids, l.id] : ids.filter((id) => id !== l.id);
                                                    const updates: any = { labelIds: newIds };
                                                    if (!e.target.checked) {
                                                      if (formData.imageLabelId === l.id) updates.imageLabelId = '';
                                                      if (formData.belowTitleLabelId === l.id) updates.belowTitleLabelId = '';
                                                      if (formData.priceLabelId === l.id) updates.priceLabelId = '';
                                                    }
                                                    setFormData({ ...formData, ...updates });
                                                  }}
                                                />
                                                <div
                                                  className={cn(
                                                    'h-4 w-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors',
                                                    checked ? 'bg-[#163326] border-[#163326] text-white' : 'border-[#CFC6B8] bg-white'
                                                  )}
                                                >
                                                  {checked && <Check className="h-3 w-3" />}
                                                </div>
                                                <span className="text-xs font-semibold text-[#15231C] truncate">{l.name}</span>
                                              </label>
                                            );
                                          })}
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                          <div>
                                            <label className={FIELD_LABEL}>On Image (Top-Left)</label>
                                            <select
                                              value={formData.imageLabelId || ''}
                                              onChange={(e) => {
                                                const nextId = e.target.value;
                                                const ids = formData.labelIds || [];
                                                setFormData({
                                                  ...formData,
                                                  imageLabelId: nextId,
                                                  labelIds: nextId && !ids.includes(nextId) ? [...ids, nextId] : ids,
                                                });
                                              }}
                                              className={FIELD_SELECT}
                                            >
                                              <option value="">No Label</option>
                                              {labels.map((l) => (
                                                <option key={l.id} value={l.id}>{l.name}</option>
                                              ))}
                                            </select>
                                          </div>
                                          <div>
                                            <label className={FIELD_LABEL}>Below Title</label>
                                            <select
                                              value={formData.belowTitleLabelId || ''}
                                              onChange={(e) => {
                                                const nextId = e.target.value;
                                                const ids = formData.labelIds || [];
                                                setFormData({
                                                  ...formData,
                                                  belowTitleLabelId: nextId,
                                                  labelIds: nextId && !ids.includes(nextId) ? [...ids, nextId] : ids,
                                                });
                                              }}
                                              className={FIELD_SELECT}
                                            >
                                              <option value="">No Label</option>
                                              {labels.map((l) => (
                                                <option key={l.id} value={l.id}>{l.name}</option>
                                              ))}
                                            </select>
                                          </div>
                                          <div>
                                            <label className={FIELD_LABEL}>Next to Price</label>
                                            <select
                                              value={formData.priceLabelId || ''}
                                              onChange={(e) => {
                                                const nextId = e.target.value;
                                                const ids = formData.labelIds || [];
                                                setFormData({
                                                  ...formData,
                                                  priceLabelId: nextId,
                                                  labelIds: nextId && !ids.includes(nextId) ? [...ids, nextId] : ids,
                                                });
                                              }}
                                              className={FIELD_SELECT}
                                            >
                                              <option value="">No Label</option>
                                              {labels.map((l) => (
                                                <option key={l.id} value={l.id}>{l.name}</option>
                                              ))}
                                            </select>
                                          </div>
                                        </div>
                                      </>
                                    ) : (
                                      <p className="text-xs text-[#64756B]">No labels yet. Create them in Inventory → General Labels.</p>
                                    )}
                                  </div>

                                  {/* Urgency Features */}
                                  {urgencyPoints.length > 0 && (
                                    <div className="space-y-3 pt-4 border-t border-[#EFE8DC]">
                                      <div className="flex items-center justify-between">
                                        <h5 className="text-xs font-bold text-[#15231C]">Trust &amp; Urgency Features</h5>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setFormData({
                                              ...formData,
                                              urgencyPointIds:
                                                (formData.urgencyPointIds?.length || 0) === urgencyPoints.length
                                                  ? []
                                                  : urgencyPoints.map((p) => p.id),
                                            })
                                          }
                                          className="text-xs font-semibold text-[#163326] hover:underline cursor-pointer"
                                        >
                                          {(formData.urgencyPointIds?.length || 0) === urgencyPoints.length ? 'Clear all' : 'Select all'}
                                        </button>
                                      </div>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                        {urgencyPoints.map((point) => {
                                          const checked = formData.urgencyPointIds?.includes(point.id) || false;
                                          return (
                                            <label
                                              key={point.id}
                                              className={cn(
                                                'flex items-start gap-2.5 p-3 rounded-[8px] border transition-colors cursor-pointer',
                                                checked ? 'border-[#163326] bg-[#EEF4F0]/60' : 'border-[#DDD5C7] bg-white hover:bg-[#FAF7F2]'
                                              )}
                                            >
                                              <input
                                                type="checkbox"
                                                className="sr-only"
                                                checked={checked}
                                                onChange={(e) => {
                                                  const ids = formData.urgencyPointIds || [];
                                                  setFormData({
                                                    ...formData,
                                                    urgencyPointIds: e.target.checked ? [...ids, point.id] : ids.filter((id) => id !== point.id),
                                                  });
                                                }}
                                              />
                                              <div
                                                className={cn(
                                                  'h-4 w-4 rounded-[4px] border flex items-center justify-center mt-0.5 shrink-0 transition-colors',
                                                  checked ? 'bg-[#163326] border-[#163326] text-white' : 'border-[#CFC6B8] bg-white'
                                                )}
                                              >
                                                {checked && <Check className="h-3 w-3" />}
                                              </div>
                                              <div className="min-w-0">
                                                <p className="text-xs font-semibold text-[#15231C] truncate">{point.title}</p>
                                                <p className="text-[11px] text-[#64756B] line-clamp-1">{point.description}</p>
                                              </div>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {/* Available Time Slots */}
                                  <div className="space-y-3 pt-4 border-t border-[#EFE8DC]">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <h5 className="text-xs font-bold text-[#15231C]">
                                        Available Time Slots ({formData.timeSlots?.length || 0} selected)
                                      </h5>
                                      <div className="flex items-center gap-3 text-xs">
                                        <button
                                          type="button"
                                          onClick={() => setFormData({ ...formData, timeSlots: ['08:00', '08:30', '09:00'] })}
                                          className="font-semibold text-[#163326] hover:underline cursor-pointer"
                                        >
                                          Morning (08:00–09:00)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setFormData({ ...formData, timeSlots: ['08:00', '09:00', '10:00', '13:00', '14:00'] })}
                                          className="font-semibold text-[#163326] hover:underline cursor-pointer"
                                        >
                                          Day Slots
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setFormData({ ...formData, timeSlots: [] })}
                                          className="font-semibold text-[#64756B] hover:text-[#15231C] cursor-pointer"
                                        >
                                          Clear
                                        </button>
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2 tabular-nums">
                                      {TIME_SLOTS.map((time) => (
                                        <button
                                          key={time}
                                          type="button"
                                          onClick={() => {
                                            const slots = formData.timeSlots || [];
                                            setFormData({
                                              ...formData,
                                              timeSlots: slots.includes(time) ? slots.filter((s) => s !== time) : [...slots, time].sort(),
                                            });
                                          }}
                                          className={cn(
                                            'h-9 rounded-[8px] text-xs font-semibold border transition-colors cursor-pointer',
                                            formData.timeSlots?.includes(time)
                                              ? 'bg-[#163326] text-white border-[#163326]'
                                              : 'bg-white text-[#5A6760] border-[#DDD5C7] hover:border-[#163326]'
                                          )}
                                        >
                                          {time}
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Map Builder */}
                                  <div className="space-y-3 pt-4 border-t border-[#EFE8DC]">
                                    <h5 className="text-xs font-bold text-[#15231C]">Location Map (OpenStreetMap)</h5>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                                      <div>
                                        <label className={FIELD_LABEL}>Search Location</label>
                                        <OSMLocationSelector
                                          onLocationSelect={(embedUrl) => {
                                            setFormData({ ...formData, locationMapUrl: embedUrl });
                                          }}
                                        />
                                      </div>
                                      <div>
                                        <label className={FIELD_LABEL}>Map Embed URL</label>
                                        <input
                                          placeholder="https://www.openstreetmap.org/export/embed.html?..."
                                          value={formData.locationMapUrl}
                                          onChange={(e) => setFormData({ ...formData, locationMapUrl: e.target.value })}
                                          className={cn(FIELD_INPUT, 'font-mono text-xs')}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* SECTION 2: PRICING & PACKAGES */}
                        {activeTab === 'pricing' && (
                          <div className="space-y-8">
                            <div className="space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div>
                                  <label className={FIELD_LABEL}>Display Price (Starts From)</label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#64756B]">$</span>
                                    <input
                                      type="number"
                                      min="0"
                                      value={formData.regularPrice || ''}
                                      onChange={(e) => setFormData({ ...formData, regularPrice: Number(e.target.value) })}
                                      className={cn(FIELD_INPUT, 'pl-7 font-bold tabular-nums')}
                                    />
                                  </div>
                                </div>
                                <div>
                                  <label className={FIELD_LABEL}>Compare-at Price (Optional)</label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#64756B]">$</span>
                                    <input
                                      type="number"
                                      min="0"
                                      placeholder="Optional"
                                      value={formData.discountPrice || ''}
                                      onChange={(e) => setFormData({ ...formData, discountPrice: Number(e.target.value) })}
                                      className={cn(FIELD_INPUT, 'pl-7 tabular-nums')}
                                    />
                                  </div>
                                </div>
                                <div>
                                  <label className={FIELD_LABEL}>Daily Capacity</label>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="e.g. 20"
                                    value={formData.maxCapacity || ''}
                                    onChange={(e) => setFormData({ ...formData, maxCapacity: Number(e.target.value) })}
                                    className={cn(FIELD_INPUT, 'tabular-nums')}
                                  />
                                </div>
                                <div>
                                  <label className={FIELD_LABEL}>Capacity Per Slot (Optional)</label>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="Uses daily cap"
                                    value={formData.slotCapacity || ''}
                                    onChange={(e) => setFormData({ ...formData, slotCapacity: Number(e.target.value) })}
                                    className={cn(FIELD_INPUT, 'tabular-nums')}
                                  />
                                </div>
                              </div>

                              {cheapestPkgPricing.cheapestPackage && (
                                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-3.5 rounded-[8px] bg-[#FAF7F2] border border-[#ECE5D8] text-xs text-[#5A6760]">
                                  <span>
                                    Cheapest package:{' '}
                                    <strong className="text-[#15231C]">
                                      {cheapestPkgPricing.cheapestPackage.name?.trim() || `Package ${cheapestPkgPricing.cheapestPackageIndex + 1}`}
                                    </strong>{' '}
                                    · From <strong className="tabular-nums text-[#15231C]">${cheapestPkgPricing.displayPrice}</strong>
                                    {cheapestPkgPricing.discountInfoPrice > 0 ? ` · Compare-at $${cheapestPkgPricing.discountInfoPrice}` : ''}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFormData((prev) => ({
                                        ...prev,
                                        regularPrice: cheapestPkgPricing.displayPrice,
                                        discountPrice: cheapestPkgPricing.discountInfoPrice,
                                      }))
                                    }
                                    className="font-semibold text-[#163326] hover:underline underline-offset-4 cursor-pointer"
                                  >
                                    Sync display price
                                  </button>
                                </div>
                              )}
                            </div>

                            <div className="pt-6 border-t border-[#ECE5D8]">
                              <PackageBuilder
                                packages={formData.packages || []}
                                onChange={(updatedPackages) => {
                                  const cheapest = getCheapestPackagePricing(
                                    updatedPackages,
                                    formData.bookingModel || 'tiered'
                                  );
                                  setFormData((prev) => ({
                                    ...prev,
                                    packages: updatedPackages,
                                    ...(cheapest.displayPrice > 0
                                      ? {
                                          regularPrice: cheapest.displayPrice,
                                          discountPrice: cheapest.discountInfoPrice,
                                        }
                                      : {}),
                                  }));
                                }}
                                tourBookingModel={formData.bookingModel || 'tiered'}
                                tourMeetingPoint={formData.meetingPoint || ''}
                                onTourBookingModelChange={(model) => {
                                  const cheapest = getCheapestPackagePricing(formData.packages || [], model);
                                  setFormData((prev) => ({
                                    ...prev,
                                    bookingModel: model,
                                    ...(cheapest.displayPrice > 0
                                      ? {
                                          regularPrice: cheapest.displayPrice,
                                          discountPrice: cheapest.discountInfoPrice,
                                        }
                                      : {}),
                                  }));
                                }}
                                openMediaGallery={openMediaGallery}
                              />
                            </div>
                          </div>
                        )}

                        {/* SECTION 3: CONTENT & ITINERARY (Highlights + Incl/Excl + Itinerary + What to Expect) */}
                        {activeTab === 'content' && (
                          <div className="space-y-8">
                            {/* Highlights + Side-by-Side Inclusions / Exclusions */}
                            <div className="space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-sm font-bold text-[#15231C]">Highlights &amp; Inclusions</h3>
                                <button
                                  type="button"
                                  onClick={applyStandardBaliDefaults}
                                  className="h-8 px-3 rounded-[8px] border border-[#DDD5C7] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#163326] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <CheckCircle className="h-3.5 w-3.5" />
                                  Fill Bali Standard Defaults
                                </button>
                              </div>

                              <div>
                                <label className={FIELD_LABEL}>Tour Highlights (One per line)</label>
                                <textarea
                                  rows={5}
                                  placeholder={'Visit sacred temples\nSunset dinner on the beach\nPrivate jungle trek'}
                                  value={highlightsText}
                                  onChange={(e) => setHighlightsText(e.target.value)}
                                  className={FIELD_TEXTAREA}
                                />
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                  <label className={FIELD_LABEL}>General Inclusions (One per line)</label>
                                  <textarea
                                    rows={6}
                                    value={inclusionsText}
                                    onChange={(e) => setInclusionsText(e.target.value)}
                                    placeholder={'Private A/C vehicle\nEnglish-speaking driver & guide\nHotel pickup & drop-off'}
                                    className={FIELD_TEXTAREA}
                                  />
                                </div>
                                <div>
                                  <label className={FIELD_LABEL}>General Exclusions (One per line)</label>
                                  <textarea
                                    rows={6}
                                    value={exclusionsText}
                                    onChange={(e) => setExclusionsText(e.target.value)}
                                    placeholder={'Personal expenses\nGratuities\nLunch (unless specified)'}
                                    className={FIELD_TEXTAREA}
                                  />
                                </div>
                              </div>
                            </div>

                            {/* Day-by-Day Itinerary */}
                            <div className="space-y-4 pt-6 border-t border-[#ECE5D8]">
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <h3 className="text-sm font-bold text-[#15231C]">Day-by-Day Itinerary</h3>
                                  <p className="text-xs text-[#64756B]">Optional schedule stops shown on the tour detail page.</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => addArrayItem('itinerary', { day: (formData.itinerary?.length || 0) + 1, title: '', description: '' })}
                                  className="h-9 px-3.5 rounded-[8px] bg-[#163326] text-white hover:bg-[#1E4433] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                >
                                  <PlusCircle className="h-3.5 w-3.5" /> Add Day / Stop
                                </button>
                              </div>

                              {formData.itinerary && formData.itinerary.length > 0 ? (
                                <div className="space-y-3">
                                  {formData.itinerary.map((item, i) => {
                                    const isOpen = expandedItinerary.includes(i);
                                    return (
                                      <div key={i} className="border border-[#DDD5C7] rounded-[8px] bg-white overflow-hidden">
                                        <div
                                          className="px-4 py-3 bg-[#FAF7F2] flex items-center justify-between cursor-pointer hover:bg-[#F3EDE2] transition-colors"
                                          onClick={() => setExpandedItinerary((prev) => (prev.includes(i) ? prev.filter((idx) => idx !== i) : [...prev, i]))}
                                        >
                                          <div className="flex items-center gap-3 min-w-0">
                                            <span
                                              className={cn(
                                                'h-7 w-7 rounded-[6px] flex items-center justify-center font-bold text-xs shrink-0 tabular-nums',
                                                isOpen ? 'bg-[#163326] text-white' : 'bg-white text-[#163326] border border-[#DDD5C7]'
                                              )}
                                            >
                                              {item.day}
                                            </span>
                                            <div className="min-w-0">
                                              <p className="font-semibold text-sm text-[#15231C] truncate">{item.title || `Day ${item.day}`}</p>
                                              {!isOpen && item.description && (
                                                <p className="text-xs text-[#64756B] truncate">{item.description}</p>
                                              )}
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                removeArrayItem('itinerary', i);
                                              }}
                                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-[6px] transition-colors cursor-pointer"
                                              title="Delete Day"
                                            >
                                              <Trash2 className="h-4 w-4" />
                                            </button>
                                            <ChevronDown className={cn('h-4 w-4 text-[#64756B] transition-transform', isOpen && 'rotate-180')} />
                                          </div>
                                        </div>

                                        {isOpen && (
                                          <div className="p-5 space-y-4 border-t border-[#ECE5D8]">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                              <div>
                                                <label className={FIELD_LABEL}>Day / Stop Title</label>
                                                <input
                                                  placeholder="e.g. Morning Temple Visit & Rice Terraces"
                                                  value={item.title}
                                                  onChange={(e) => updateArrayItem('itinerary', i, { ...item, title: e.target.value })}
                                                  className={FIELD_INPUT}
                                                />
                                              </div>
                                              <div>
                                                <label className={FIELD_LABEL}>Pickup / Arrival Note (Optional)</label>
                                                <input
                                                  placeholder="e.g. 08:30 AM at Hotel Lobby"
                                                  value={typeof item.pickup === 'object' ? item.pickup?.description : item.pickup || ''}
                                                  onChange={(e) =>
                                                    updateArrayItem('itinerary', i, {
                                                      ...item,
                                                      pickup: { ...(typeof item.pickup === 'object' ? item.pickup : {}), description: e.target.value },
                                                    })
                                                  }
                                                  className={FIELD_INPUT}
                                                />
                                              </div>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                                              <div className="md:col-span-2">
                                                <label className={FIELD_LABEL}>Description</label>
                                                <textarea
                                                  placeholder="Describe what guests will experience..."
                                                  rows={4}
                                                  value={item.description}
                                                  onChange={(e) => updateArrayItem('itinerary', i, { ...item, description: e.target.value })}
                                                  className={FIELD_TEXTAREA}
                                                />
                                              </div>
                                              <div>
                                                <label className={FIELD_LABEL}>Stop Photo (Optional)</label>
                                                <div className="aspect-[16/10] rounded-[8px] bg-[#FAF7F2] border border-[#DDD5C7] overflow-hidden relative group flex items-center justify-center">
                                                  {item.image ? (
                                                    <>
                                                      <SmartImage src={item.image} alt="Itinerary preview" aspectRatio="auto" className="h-full w-full object-cover" />
                                                      <div className="absolute inset-0 bg-black/45 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            openMediaGallery((urls) => {
                                                              if (urls[0]) updateArrayItem('itinerary', i, { ...item, image: urls[0] });
                                                            }, false);
                                                          }}
                                                          className="px-2.5 py-1.5 rounded-[6px] bg-white text-[#15231C] text-xs font-semibold cursor-pointer"
                                                        >
                                                          Change
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => updateArrayItem('itinerary', i, { ...item, image: '' })}
                                                          className="px-2.5 py-1.5 rounded-[6px] bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                                                        >
                                                          Remove
                                                        </button>
                                                      </div>
                                                    </>
                                                  ) : (
                                                    <div className="flex items-center gap-2 p-2">
                                                      <label className="px-2.5 py-1.5 rounded-[6px] bg-white border border-[#DDD5C7] text-xs font-semibold text-[#15231C] hover:bg-[#FAF7F2] cursor-pointer">
                                                        Upload
                                                        <input type="file" accept="image/*" onChange={(e) => handleItineraryImageUpload(i, e)} className="sr-only" />
                                                      </label>
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          openMediaGallery((urls) => {
                                                            if (urls[0]) updateArrayItem('itinerary', i, { ...item, image: urls[0] });
                                                          }, false);
                                                        }}
                                                        className="px-2.5 py-1.5 rounded-[6px] bg-white border border-[#DDD5C7] text-xs font-semibold text-[#163326] hover:bg-[#EEF4F0] cursor-pointer"
                                                      >
                                                        Library
                                                      </button>
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="py-6 text-center rounded-[8px] border border-dashed border-[#CFC6B8] bg-[#FAF7F2]/50 text-xs text-[#64756B]">
                                  No itinerary stops yet. Click <strong>Add Day / Stop</strong> if you want a detailed step-by-step schedule.
                                </div>
                              )}
                            </div>

                            {/* Collapsible What to Expect Photo Cards */}
                            <div className="pt-6 border-t border-[#ECE5D8]">
                              <button
                                type="button"
                                onClick={() => setShowWhatToExpect((v) => !v)}
                                className="w-full flex items-center justify-between gap-4 py-1 text-left cursor-pointer"
                              >
                                <div>
                                  <h3 className="text-sm font-bold text-[#15231C]">
                                    What to Expect Photo Cards ({(formData.whatToExpect || []).length})
                                  </h3>
                                  <p className="text-xs text-[#64756B]">Optional photo + 1–2 sentence visual highlights below the overview.</p>
                                </div>
                                <ChevronDown className={cn('h-4 w-4 text-[#64756B] transition-transform', showWhatToExpect && 'rotate-180')} />
                              </button>

                              {showWhatToExpect && (
                                <div className="mt-4 space-y-4">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const current = formData.whatToExpect || [];
                                        setFormData({
                                          ...formData,
                                          whatToExpect: [...current, { id: `wte-${Date.now()}`, image: '', title: '', description: '' }],
                                        });
                                      }}
                                      className="h-9 px-3.5 rounded-[8px] bg-[#163326] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#1E4433] cursor-pointer"
                                    >
                                      <PlusCircle className="h-3.5 w-3.5" /> Add Card
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        openMediaGallery((urls) => {
                                          const current = formData.whatToExpect || [];
                                          const newItems = urls.map((url, idx) => ({
                                            id: `wte-${Date.now()}-${idx}`,
                                            image: url,
                                            title: '',
                                            description: '',
                                          }));
                                          setFormData({ ...formData, whatToExpect: [...current, ...newItems] });
                                        }, true);
                                      }}
                                      className="h-9 px-3.5 rounded-[8px] bg-white border border-[#DDD5C7] text-[#15231C] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FAF7F2] cursor-pointer"
                                    >
                                      <ImageIcon className="h-3.5 w-3.5 text-[#163326]" /> Add From Library
                                    </button>
                                  </div>

                                  {(formData.whatToExpect || []).map((item, idx) => (
                                    <div key={item.id || idx} className="rounded-[8px] border border-[#DDD5C7] bg-[#FAF7F2]/40 p-4 flex flex-col sm:flex-row gap-4 items-start">
                                      <div className="w-full sm:w-40 shrink-0 space-y-2">
                                        <div className="aspect-[16/10] w-full rounded-[6px] overflow-hidden bg-[#ECE5D8] border border-[#DDD5C7] flex items-center justify-center">
                                          {item.image ? (
                                            <SmartImage src={item.image} alt={item.title || `Item ${idx + 1}`} aspectRatio="auto" className="w-full h-full object-cover" />
                                          ) : (
                                            <ImageIcon className="h-5 w-5 text-[#98A39D]" />
                                          )}
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                          <label className="flex-1 cursor-pointer text-center py-1.5 px-2 rounded-[6px] bg-white border border-[#DDD5C7] hover:border-[#163326] text-[11px] font-semibold text-[#15231C]">
                                            Upload
                                            <input
                                              type="file"
                                              accept="image/*"
                                              className="sr-only"
                                              onChange={async (e) => {
                                                const file = e.target.files?.[0];
                                                if (!file) return;
                                                try {
                                                  setIsUploading(true);
                                                  const url = await uploadImage(file, 'gallery');
                                                  const next = [...(formData.whatToExpect || [])];
                                                  next[idx] = { ...next[idx], image: url };
                                                  setFormData({ ...formData, whatToExpect: next });
                                                } catch (err) {
                                                  console.error('Upload failed', err);
                                                } finally {
                                                  setIsUploading(false);
                                                }
                                              }}
                                            />
                                          </label>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              openMediaGallery((urls) => {
                                                if (!urls[0]) return;
                                                const next = [...(formData.whatToExpect || [])];
                                                next[idx] = { ...next[idx], image: urls[0] };
                                                setFormData({ ...formData, whatToExpect: next });
                                              }, false);
                                            }}
                                            className="flex-1 py-1.5 px-2 rounded-[6px] bg-white border border-[#DDD5C7] hover:bg-[#EEF4F0] text-[11px] font-semibold text-[#163326] cursor-pointer"
                                          >
                                            Library
                                          </button>
                                        </div>
                                      </div>

                                      <div className="flex-1 w-full space-y-2.5">
                                        <div className="flex items-center justify-between">
                                          <span className="text-xs font-semibold text-[#64756B]">Card #{idx + 1}</span>
                                          <button
                                            type="button"
                                            onClick={() => setFormData({ ...formData, whatToExpect: (formData.whatToExpect || []).filter((_, i) => i !== idx) })}
                                            className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                                          >
                                            Remove
                                          </button>
                                        </div>
                                        <input
                                          type="text"
                                          placeholder="Short title (e.g. Tukad Cepung Waterfall)"
                                          value={item.title || ''}
                                          onChange={(e) => {
                                            const next = [...(formData.whatToExpect || [])];
                                            next[idx] = { ...next[idx], title: e.target.value };
                                            setFormData({ ...formData, whatToExpect: next });
                                          }}
                                          className={FIELD_INPUT}
                                        />
                                        <textarea
                                          rows={2}
                                          placeholder="1–2 sentences describing this experience..."
                                          value={item.description || ''}
                                          onChange={(e) => {
                                            const next = [...(formData.whatToExpect || [])];
                                            next[idx] = { ...next[idx], description: e.target.value };
                                            setFormData({ ...formData, whatToExpect: next });
                                          }}
                                          className={FIELD_TEXTAREA}
                                        />
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* SECTION 4: EXTRAS & TRANSPORT */}
                        {activeTab === 'extras' && (
                          <div className="space-y-8">
                            <ExtendedItineraryManager
                              items={formData.extendedItinerary || []}
                              onChange={(next) => setFormData({ ...formData, extendedItinerary: next })}
                              maxStops={formData.maxExtendedStops}
                              onMaxStopsChange={(maxExtendedStops) => setFormData({ ...formData, maxExtendedStops })}
                              formatPrice={formatPrice}
                              openMediaGallery={openMediaGallery}
                            />

                            <div className="border-t border-[#ECE5D8] pt-6">
                              <TourAddOnsManager
                                items={formData.customAddOns || []}
                                onChange={(next) => setFormData({ ...formData, customAddOns: next })}
                                formatPrice={formatPrice}
                                openMediaGallery={openMediaGallery}
                              />
                            </div>

                            <div className="space-y-3 border-t border-[#ECE5D8] pt-6">
                              <div>
                                <h4 className="font-bold text-[#15231C] text-sm">
                                  Reusable Global Extras ({(formData.addOnIds || []).length} selected)
                                </h4>
                                <p className="text-xs text-[#64756B] mt-0.5">Attach shared add-ons from your Global Add-Ons library.</p>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                {globalAddOns.map((addon) => {
                                  const isSelected = formData.addOnIds?.includes(addon.id);
                                  return (
                                    <div
                                      key={addon.id}
                                      onClick={() => {
                                        const currentIds = formData.addOnIds || [];
                                        const newIds = isSelected ? currentIds.filter((id) => id !== addon.id) : [...currentIds, addon.id];
                                        setFormData({ ...formData, addOnIds: newIds });
                                      }}
                                      className={cn(
                                        'p-3.5 rounded-[8px] border transition-colors cursor-pointer flex items-center gap-3',
                                        isSelected ? 'border-[#163326] bg-[#EEF4F0]/60' : 'border-[#DDD5C7] bg-white hover:bg-[#FAF7F2]'
                                      )}
                                    >
                                      <div className={cn('h-4 w-4 rounded-[4px] border flex items-center justify-center shrink-0', isSelected ? 'bg-[#163326] border-[#163326]' : 'border-[#CFC6B8] bg-white')}>
                                        {isSelected && <Check className="h-3 w-3 text-white" />}
                                      </div>
                                      {addon.image && (
                                        <div className="h-10 w-12 rounded-[6px] overflow-hidden border border-[#DDD5C7] bg-[#FAF7F2] shrink-0">
                                          <SmartImage src={addon.image} alt={addon.name} aspectRatio="auto" objectFit="cover" containerClassName="w-full h-full" className="w-full h-full object-cover" />
                                        </div>
                                      )}
                                      <div className="min-w-0">
                                        <p className="font-semibold text-[#15231C] text-xs truncate">{addon.name}</p>
                                        <p className="text-xs font-semibold text-[#B86B1E] tabular-nums">{formatPrice(addon.price)} / {addon.unit}</p>
                                      </div>
                                    </div>
                                  );
                                })}
                                {globalAddOns.length === 0 && (
                                  <div className="col-span-full py-6 text-center text-[#64756B] text-xs border border-dashed border-[#CFC6B8] rounded-[8px] bg-[#FAF7F2]/50">
                                    No global add-ons yet. Create tour-specific extras directly above.
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="border-t border-[#ECE5D8] pt-6">
                              <TourTransportUpgradesManager
                                customTransports={formData.customTransports || []}
                                onChangeCustomTransports={(next) => setFormData({ ...formData, customTransports: next })}
                                globalTransports={globalTransports}
                                selectedGlobalIds={formData.transportIds || []}
                                onChangeSelectedGlobalIds={(nextIds) => setFormData({ ...formData, transportIds: nextIds })}
                                formatPrice={formatPrice}
                                openMediaGallery={openMediaGallery}
                              />
                            </div>

                            {/* Fallback Default Meeting Point */}
                            {(() => {
                              const rawAddress = formData.meetingPoint || '';
                              const urlRegex = /(https?:\/\/[^\s]+)/g;
                              const match = rawAddress.match(urlRegex);
                              const currentLink = match ? match[0] : '';
                              const currentTitle = rawAddress.replace(urlRegex, '').replace(/^[\s\-,.:;]+|[\s\-,.:;]+$/g, '').trim();

                              return (
                                <div className="space-y-3 border-t border-[#ECE5D8] pt-6">
                                  <div>
                                    <h4 className="font-bold text-sm text-[#15231C]">Fallback Tour Meeting Point</h4>
                                    <p className="text-xs text-[#64756B]">Used if a package leaves Meeting Point blank.</p>
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                      <label className={FIELD_LABEL}>Location Title / Address</label>
                                      <input
                                        placeholder={`e.g. ${siteSettings?.siteName || DEFAULT_BRAND_NAME} Central Meeting Point`}
                                        value={currentTitle}
                                        onChange={(e) => {
                                          const newTitle = e.target.value;
                                          setFormData({ ...formData, meetingPoint: currentLink ? `${newTitle}\n${currentLink}` : newTitle });
                                        }}
                                        className={FIELD_INPUT}
                                      />
                                    </div>
                                    <div>
                                      <label className={FIELD_LABEL}>Google Maps Link</label>
                                      <input
                                        placeholder="https://maps.app.goo.gl/..."
                                        value={currentLink}
                                        onChange={(e) => {
                                          const newLink = e.target.value;
                                          setFormData({ ...formData, meetingPoint: newLink ? `${currentTitle}\n${newLink}` : currentTitle });
                                        }}
                                        className={FIELD_INPUT}
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        )}

                        {/* SECTION 5: POLICIES, FAQ & SEO */}
                        {activeTab === 'policies' && (
                          <div className="space-y-8">
                            {/* Policy & Terms */}
                            <div className="space-y-3">
                              <h3 className="text-sm font-bold text-[#15231C]">Policy &amp; Terms</h3>
                              <textarea
                                rows={4}
                                placeholder="General cancellation policy, age rules, and terms for this tour..."
                                value={formData.importantInfo || ''}
                                onChange={(e) => setFormData({ ...formData, importantInfo: e.target.value })}
                                className={FIELD_TEXTAREA}
                              />
                            </div>

                            {/* Dynamic Info Sections */}
                            <div className="space-y-4 pt-6 border-t border-[#ECE5D8]">
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <h3 className="text-sm font-bold text-[#15231C]">Important Info Sections</h3>
                                  <p className="text-xs text-[#64756B]">Add structured lists like &ldquo;What to Bring&rdquo; or &ldquo;Know Before You Go&rdquo;.</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => addArrayItem('infoSections', { title: '', content: [] })}
                                  className="h-9 px-3.5 rounded-[8px] bg-white border border-[#DDD5C7] hover:bg-[#FAF7F2] text-[#15231C] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                >
                                  <Plus className="h-3.5 w-3.5" /> Add Section
                                </button>
                              </div>

                              {(formData.infoSections || []).length > 0 ? (
                                <div className="space-y-3">
                                  {formData.infoSections?.map((section, sIdx) => (
                                    <div key={sIdx} className="p-4 bg-[#FAF7F2]/60 rounded-[8px] border border-[#DDD5C7] space-y-3 relative">
                                      <button
                                        type="button"
                                        onClick={() => removeArrayItem('infoSections', sIdx)}
                                        className="absolute top-3.5 right-3.5 text-rose-600 hover:text-rose-700 cursor-pointer"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                      <div className="pr-8">
                                        <label className={FIELD_LABEL}>Section Title</label>
                                        <input
                                          placeholder="e.g. What to Bring"
                                          value={section.title}
                                          onChange={(e) => {
                                            const newSections = [...(formData.infoSections || [])];
                                            newSections[sIdx] = { ...newSections[sIdx], title: e.target.value };
                                            setFormData({ ...formData, infoSections: newSections });
                                          }}
                                          className={FIELD_INPUT}
                                        />
                                      </div>
                                      <div>
                                        <label className={FIELD_LABEL}>Items (One per line)</label>
                                        <textarea
                                          rows={3}
                                          placeholder={'Sunscreen & sunglasses\nComfortable walking shoes'}
                                          value={Array.isArray(section.content) ? section.content.join('\n') : ''}
                                          onChange={(e) => {
                                            const newSections = [...(formData.infoSections || [])];
                                            newSections[sIdx] = { ...newSections[sIdx], content: e.target.value.split('\n') };
                                            setFormData({ ...formData, infoSections: newSections });
                                          }}
                                          className={FIELD_TEXTAREA}
                                        />
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-[#64756B]">No custom info sections added yet.</p>
                              )}
                            </div>

                            {/* FAQs */}
                            <div className="space-y-4 pt-6 border-t border-[#ECE5D8]">
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <h3 className="text-sm font-bold text-[#15231C]">Frequently Asked Questions</h3>
                                  <p className="text-xs text-[#64756B]">Answer common guest questions before they book.</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => addArrayItem('faqs', { question: '', answer: '' })}
                                  className="h-9 px-3.5 rounded-[8px] bg-white border border-[#DDD5C7] hover:bg-[#FAF7F2] text-[#15231C] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                >
                                  <PlusCircle className="h-3.5 w-3.5" /> Add FAQ
                                </button>
                              </div>

                              {(formData.faqs || []).length > 0 ? (
                                <div className="space-y-3">
                                  {formData.faqs?.map((faq, fIdx) => (
                                    <div key={fIdx} className="p-4 bg-[#FAF7F2]/60 rounded-[8px] border border-[#DDD5C7] space-y-3 relative">
                                      <button
                                        type="button"
                                        onClick={() => removeArrayItem('faqs', fIdx)}
                                        className="absolute top-3.5 right-3.5 text-rose-600 hover:text-rose-700 cursor-pointer"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                      <div className="pr-8">
                                        <label className={FIELD_LABEL}>Question</label>
                                        <input
                                          placeholder="e.g. Is lunch included?"
                                          value={faq.question}
                                          onChange={(e) => {
                                            const newFaqs = [...(formData.faqs || [])];
                                            newFaqs[fIdx] = { ...faq, question: e.target.value };
                                            setFormData({ ...formData, faqs: newFaqs });
                                          }}
                                          className={FIELD_INPUT}
                                        />
                                      </div>
                                      <div>
                                        <label className={FIELD_LABEL}>Answer</label>
                                        <textarea
                                          placeholder="Write a clear, helpful answer..."
                                          rows={2}
                                          value={faq.answer}
                                          onChange={(e) => {
                                            const newFaqs = [...(formData.faqs || [])];
                                            newFaqs[fIdx] = { ...faq, answer: e.target.value };
                                            setFormData({ ...formData, faqs: newFaqs });
                                          }}
                                          className={FIELD_TEXTAREA}
                                        />
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-[#64756B]">No FAQs added yet.</p>
                              )}
                            </div>

                            {/* SEO Settings */}
                            <div className="space-y-4 pt-6 border-t border-[#ECE5D8]">
                              <div>
                                <h3 className="text-sm font-bold text-[#15231C]">Search Engine Optimization (Optional)</h3>
                                <p className="text-xs text-[#64756B]">Leave blank to auto-generate from tour title, description, and cover photo.</p>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-4">
                                  <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                      <label className="text-xs font-semibold text-[#3C4B43]">Meta Title</label>
                                      <span className={cn('text-xs tabular-nums', (formData.seo?.title || '').length > 60 ? 'text-[#B86B1E] font-semibold' : 'text-[#64756B]')}>
                                        {(formData.seo?.title || '').length} / 60
                                      </span>
                                    </div>
                                    <input
                                      value={formData.seo?.title || ''}
                                      onChange={(e) => setFormData({ ...formData, seo: { ...formData.seo, title: e.target.value } })}
                                      className={FIELD_INPUT}
                                      placeholder="Recommended: Max 60 characters"
                                    />
                                  </div>
                                  <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                      <label className="text-xs font-semibold text-[#3C4B43]">Meta Description</label>
                                      <span className={cn('text-xs tabular-nums', (formData.seo?.description || '').length > 160 ? 'text-[#B86B1E] font-semibold' : 'text-[#64756B]')}>
                                        {(formData.seo?.description || '').length} / 160
                                      </span>
                                    </div>
                                    <textarea
                                      rows={3}
                                      value={formData.seo?.description || ''}
                                      onChange={(e) => setFormData({ ...formData, seo: { ...formData.seo, description: e.target.value } })}
                                      className={FIELD_TEXTAREA}
                                      placeholder="Short summary for Google search results..."
                                    />
                                  </div>
                                </div>

                                <div className="space-y-4">
                                  <div>
                                    <label className={FIELD_LABEL}>Keywords</label>
                                    <input
                                      value={formData.seo?.keywords || ''}
                                      onChange={(e) => setFormData({ ...formData, seo: { ...formData.seo, keywords: e.target.value } })}
                                      className={FIELD_INPUT}
                                      placeholder="e.g. bali private tour, tanah lot, jatiluwih"
                                    />
                                  </div>
                                  <div>
                                    <label className={FIELD_LABEL}>Social Share Image (OG Image)</label>
                                    <div className="flex gap-3 items-center">
                                      <input
                                        value={formData.seo?.ogImage || ''}
                                        onChange={(e) => setFormData({ ...formData, seo: { ...formData.seo, ogImage: e.target.value } })}
                                        placeholder="Defaults to Cover Photo"
                                        className={cn(FIELD_INPUT, 'flex-1')}
                                      />
                                      {effectiveCover && !formData.seo?.ogImage && (
                                        <button
                                          type="button"
                                          onClick={() => setFormData({ ...formData, seo: { ...formData.seo, ogImage: effectiveCover } })}
                                          className="h-10 px-3 rounded-[8px] border border-[#DDD5C7] bg-[#FAF7F2] hover:bg-[#EEF4F0] text-xs font-semibold text-[#163326] whitespace-nowrap cursor-pointer"
                                        >
                                          Use Cover
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <div className="p-3.5 rounded-[8px] bg-[#FAF7F2] border border-[#ECE5D8] space-y-1">
                                    <p className="text-[11px] text-[#64756B] truncate">
                                      {typeof window !== 'undefined' ? window.location.host : DEFAULT_BRAND_HOST} › tours › {formData.slug || slugifyTourTitle(formData.title || '') || 'tour-slug'}
                                    </p>
                                    <p className="text-sm font-semibold text-[#163326] line-clamp-1">
                                      {formData.seo?.title || formData.title || `Tour Title – ${siteSettings?.siteName || DEFAULT_BRAND_NAME}`}
                                    </p>
                                    <p className="text-xs text-[#5A6760] line-clamp-2">
                                      {formData.seo?.description || formData.description || 'Discover this curated Bali experience with a local specialist.'}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Sticky Bottom Save Bar */}
                  <div className="sticky bottom-0 z-20 bg-white/95 backdrop-blur-sm border-t border-[#E6DDD0] px-5 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#64756B]">
                      {missingEssentials.length === 0 ? (
                        <span className="font-semibold text-[#1F5E3B]">Ready to publish</span>
                      ) : (
                        <span>
                          Recommended before publishing:{' '}
                          <span className="font-semibold text-[#15231C]">{missingEssentials.join(' · ')}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 ml-auto">
                      {isAdminRole(currentUserProfile?.role) && (
                        <button
                          type="button"
                          disabled={isSavingTour}
                          onClick={() => void saveTour('draft')}
                          className="h-10 px-4 rounded-[8px] border border-[#DDD5C7] bg-white hover:bg-[#FAF7F2] text-[#15231C] text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          Save as Draft
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={isSavingTour}
                        className="h-10 px-6 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {isSavingTour ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        {editingId ? 'Update Tour' : 'Publish Tour'}
                      </button>
                    </div>
                  </div>
                </form>
                )}
              </div>
            );
          })()}

      {/* Supplier & Agent Management */}
      {(activeMenu === 'suppliers' || activeMenu === 'agents') && (
        <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
          {selectedPartner ? (
            <div className="space-y-8">
              <button 
                onClick={() => setSelectedPartner(null)}
                className="flex items-center gap-2 text-xs font-black text-gray-400 uppercase tracking-widest hover:text-primary transition-all"
              >
                <Icons.ArrowLeft className="h-4 w-4" /> Back to Listing
              </button>

              <div className="bg-white rounded-[10px] border border-gray-100 p-10 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 right-0 p-10 opacity-[0.03]">
                  <Icons.Users className="h-40 w-40" />
                </div>
                
                <div className="relative flex flex-col md:flex-row md:items-center gap-8 border-b border-gray-100 pb-10 mb-10">
                  <img src={selectedPartner.photoURL} className="h-24 w-24 rounded-[10px] border-4 border-gray-50 shadow-sm" referrerPolicy="no-referrer" />
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                       <h3 className="text-3xl font-black text-gray-900 tracking-tight">{selectedPartner.displayName}</h3>
                       <span className={cn(
                         "px-3 py-1 rounded-full text-xs font-semibold",
                         selectedPartner.role === 'supplier' ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"
                       )}>
                         {selectedPartner.role}
                       </span>
                    </div>
                    <p className="text-gray-500 font-medium tracking-tight">Joined {selectedPartner.createdAt?.toDate ? format(selectedPartner.createdAt.toDate(), 'MMMM d, yyyy') : 'Unknown'}</p>
                    <div className="flex flex-wrap gap-6 mt-6">
                      <div className="flex items-center gap-3 bg-gray-50 px-4 py-2 rounded-[8px]">
                        <Icons.Mail className="h-4 w-4 text-primary" />
                        <span className="text-xs font-black text-gray-700 tracking-tight">{selectedPartner.email}</span>
                      </div>
                      <div className="flex items-center gap-3 bg-gray-50 px-4 py-2 rounded-[8px]">
                        <Icons.Phone className="h-4 w-4 text-primary" />
                        <span className="text-xs font-black text-gray-700 tracking-tight">{selectedPartner.phoneNumber || 'No Whatsapp'}</span>
                      </div>
                      <div className="flex items-center gap-3 bg-gray-50 px-4 py-2 rounded-[8px]">
                        <Icons.Briefcase className="h-4 w-4 text-primary" />
                        <span className="text-xs font-black text-gray-700 tracking-tight">{selectedPartner.companyName || 'No Company Name'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    <button 
                      onClick={() => setSelectedPartner({...selectedPartner, _isEditing: !(selectedPartner as any)._isEditing} as any)}
                      className={cn(
                        "px-6 py-3 rounded-[10px] text-xs font-semibold transition-all shadow-sm",
                        (selectedPartner as any)._isEditing ? "bg-primary text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      )}
                    >
                      {(selectedPartner as any)._isEditing ? 'View Stats' : 'Edit Company Details'}
                    </button>
                  </div>
                </div>

                <div className="grid lg:grid-cols-12 gap-10">
                  <div className="lg:col-span-8 space-y-10">
                    {(selectedPartner as any)._isEditing ? (
                       <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-4">
                          <CompanyProfile userData={selectedPartner} isAdminEdit={true} />
                       </div>
                    ) : (
                       <div className="relative grid md:grid-cols-2 gap-10">
                        <div className="space-y-10">
                           {selectedPartner.role === 'supplier' ? (
                             <div className="space-y-6">
                                <h4 className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                                  <Icons.Map className="h-5 w-5 text-primary" /> Owned Tours ({tours.filter(t => t.supplierId === selectedPartner.uid).length})
                                </h4>
                                <div className="space-y-3">
                                   {tours.filter(t => t.supplierId === selectedPartner.uid).slice(0, 5).map(tour => (
                                     <div key={tour.id} className="p-4 bg-gray-50 rounded-[10px] border border-gray-100 flex items-center justify-between hover:border-primary transition-all group">
                                        <div className="flex items-center gap-3">
                                           <div className="h-10 w-10 rounded-[10px] overflow-hidden shadow-sm shrink-0">
                                             <SmartImage src={tour.featuredImage || tour.gallery?.[0] || ''} alt={tour.title} aspectRatio="auto" className="h-full w-full object-cover" />
                                           </div>
                                           <div>
                                              <p className="text-sm font-black text-gray-900 group-hover:text-primary transition-colors">{tour.title}</p>
                                              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">{tour.location}</p>
                                           </div>
                                        </div>
                                        <Icons.ArrowRight className="h-4 w-4 text-gray-300" />
                                     </div>
                                   ))}
                                </div>
                             </div>
                           ) : (
                             <div className="space-y-6">
                                <h4 className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                                  <Icons.Briefcase className="h-5 w-5 text-primary" /> Agent Bookings ({bookings.filter(b => b.userId === selectedPartner.uid).length})
                                </h4>
                                <div className="space-y-3">
                                   {bookings.filter(b => b.userId === selectedPartner.uid).slice(0, 5).map(booking => (
                                     <div key={booking.id} className="p-4 bg-gray-50 rounded-[10px] border border-gray-100 flex items-center justify-between hover:border-primary transition-all group">
                                        <div>
                                           <p className="text-sm font-black text-gray-900 group-hover:text-primary transition-colors">{booking.tourTitle}</p>
                                           <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">{booking.date} • {booking.participants?.adults || 0} Pax</p>
                                        </div>
                                        <span className="text-[10px] font-black uppercase text-primary bg-[#FAF7F2] px-2 py-0.5 rounded-md">{booking.status}</span>
                                     </div>
                                   ))}
                                </div>
                             </div>
                           )}

                           <div className="space-y-6">
                              <h4 className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                                <Icons.BarChart3 className="h-5 w-5 text-primary" /> Performance metrics
                              </h4>
                              <div className="grid grid-cols-2 gap-4">
                                <div className="p-6 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0]">
                                   <p className="text-xs font-bold text-primary uppercase tracking-widest mb-1">Total Value</p>
                                   <p className="text-2xl font-black text-orange-900">
                                     {formatPrice(bookings.filter(b => (selectedPartner.role === 'supplier' ? b.supplierId : b.userId) === selectedPartner.uid && b.status === 'confirmed').reduce((acc, b) => acc + b.totalAmount, 0))}
                                   </p>
                                </div>
                                <div className="p-6 bg-blue-50 rounded-[10px] border border-blue-100">
                                   <p className="text-xs font-bold text-blue-600 uppercase tracking-widest mb-1">Share Value</p>
                                   <p className="text-2xl font-black text-blue-900">
                                     {selectedPartner.role === 'supplier' 
                                       ? formatPrice(bookings.filter(b => b.supplierId === selectedPartner.uid && b.status === 'confirmed').reduce((acc, b) => acc + (b.supplierEarnings || 0), 0))
                                       : formatPrice(bookings.filter(b => b.userId === selectedPartner.uid && b.status === 'confirmed').reduce((acc, b) => acc + (b.agentDiscount || 0), 0))}
                                   </p>
                                </div>
                              </div>
                           </div>
                        </div>

                        <div className="p-8 bg-gray-50 rounded-[10px] border border-gray-100">
                           <div className="flex items-center gap-3 mb-6 text-gray-900">
                              <Icons.Lock className="h-4 w-4" />
                              <h5 className="font-black text-sm uppercase tracking-widest">Financial Setup</h5>
                           </div>
                           <div className="space-y-6">
                              <div className="flex items-center justify-between p-4 bg-white rounded-[10px] border border-gray-100">
                                 <span className="text-sm font-medium text-gray-500">{selectedPartner.role === 'supplier' ? 'Commission Rate' : 'Discount Rate'}</span>
                                 <span className="text-lg font-black text-gray-900">{selectedPartner.role === 'supplier' ? selectedPartner.commissionRate : selectedPartner.discountRate}%</span>
                              </div>
                              <button 
                                onClick={() => setActiveMenu('users')}
                                className="w-full py-4 bg-white border border-gray-200 rounded-[10px] text-xs font-semibold hover:border-primary transition-all text-gray-600 shadow-sm"
                              >
                                Update Financial Terms
                              </button>
                           </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-4 space-y-6">
                    <div className="bg-gray-50 rounded-[10px] p-8 border border-gray-100">
                      <h4 className="text-xs font-black text-gray-900 uppercase tracking-widest mb-6">Partner Info</h4>
                      <div className="space-y-4">
                        <div className="p-4 bg-white rounded-[10px] border border-gray-100">
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Company</p>
                          <p className="text-sm font-bold text-gray-900">{selectedPartner.companyName || 'N/A'}</p>
                        </div>
                        <div className="p-4 bg-white rounded-[10px] border border-gray-100">
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Public Email</p>
                          <p className="text-sm font-bold text-gray-900">{selectedPartner.publicEmail || selectedPartner.email}</p>
                        </div>
                        <div className="p-4 bg-white rounded-[10px] border border-gray-100">
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">WhatsApp</p>
                          <p className="text-sm font-bold text-gray-900">{selectedPartner.phoneNumber || 'N/A'}</p>
                        </div>
                      </div>
                      
                      {! (selectedPartner as any)._isEditing && (
                        <button 
                          onClick={() => setSelectedPartner({...selectedPartner, _isEditing: true} as any)}
                          className="w-full mt-6 py-4 border-2 border-dashed border-gray-200 rounded-[10px] text-[10px] font-black uppercase text-gray-400 hover:border-primary hover:text-primary transition-all"
                        >
                          Quick Edit Profile
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <PartnerListing 
              type={activeMenu === 'suppliers' ? 'supplier' : 'agent'} 
              users={users} 
              onSelect={setSelectedPartner} 
              onDelete={handleDeleteUser}
              resetForm={resetForm}
              setFormData={setFormData}
              formData={formData}
              setActiveMenu={setActiveMenu}
              onViewTours={(u) => {
                setTourSupplierFilter(u.uid);
                setActiveMenu('all-tours');
              }}
              allTours={tours}
            />
          )}
        </div>
      )}

      {/* Other Views Placeholders */}
        {['schedule', 'payments'].includes(activeMenu) && (
           <div className="h-[70vh] flex flex-col items-center justify-center bg-white rounded-[10px] border border-gray-100 border-dashed motion-safe:animate-in motion-safe:fade-in">
              <div className="h-20 w-20 bg-[#FAF7F2] rounded-full flex items-center justify-center mb-6">
                {menuItems.find(m => m.id === activeMenu)?.icon && (
                  (() => {
                    const Icon = menuItems.find(m => m.id === activeMenu)?.icon;
                    return <Icon className="h-10 w-10 text-primary" />;
                  })()
                )}
              </div>
              <h3 className="text-2xl font-black tracking-tight text-gray-900 mb-2">
                {activeMenuItemLabel} Module
              </h3>
              <p className="text-gray-400 font-medium">This professional suite is currently being optimized for your workflow.</p>
           </div>
        )}

        </div>
      </main>

      {/* Global Booking Modals */}
      <AnimatePresence>
        {isAssignOpen && assignBooking && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAssignOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-md bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl p-6 space-y-5"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[#E6DDD0]">
                <h3 className="text-lg font-bold text-[#15231C]">Assign Driver or Guide</h3>
                <button onClick={() => setIsAssignOpen(false)} className="text-[#64756B] hover:text-[#15231C]">
                  <Icons.X className="h-5 w-5" />
                </button>
              </div>
              
              <p className="text-xs text-[#64756B]">Select an available guide to assign and notify via WhatsApp.</p>

              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1 scrollbar-hide">
                {allGuides.map(guide => {
                  const isAlreadyBooked = bookings.some(b => 
                    b.assignedGuideId === guide.id && 
                    b.date === assignBooking.date && 
                    b.id !== assignBooking.id &&
                    b.status !== 'cancelled'
                  );

                  return (
                    <button 
                      key={guide.id}
                      disabled={isAlreadyBooked || loadingStates.assigningGuide}
                      onClick={() => handleAssignToGuide(assignBooking, guide)}
                      className={cn(
                        "w-full p-3.5 rounded-[8px] border transition-colors text-left group flex items-center justify-between",
                        (isAlreadyBooked || loadingStates.assigningGuide)
                          ? "bg-[#FAF7F2] border-[#E6DDD0] opacity-60 cursor-not-allowed" 
                          : "border-[#E6DDD0] hover:border-[#163326] hover:bg-[#FAF7F2]"
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "h-9 w-9 rounded-[8px] flex items-center justify-center font-bold text-sm transition-colors",
                          (isAlreadyBooked || loadingStates.assigningGuide)
                            ? "bg-[#E6DDD0] text-[#64756B]" 
                            : "bg-[#EEF4F0] text-[#163326] group-hover:bg-[#163326] group-hover:text-white"
                        )}>
                          {loadingStates.assigningGuide ? <Icons.Loader2 className="h-4 w-4 animate-spin" /> : guide.name.charAt(0)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                             <p className={cn("font-bold text-sm", isAlreadyBooked ? "text-[#64756B]" : "text-[#15231C]")}>{guide.name}</p>
                             {isAlreadyBooked && (
                               <span className="text-[10px] font-semibold bg-[#FDF2F2] text-[#9E3B33] border border-[#F2D5D3] px-1.5 py-0.5 rounded-[6px]">Unavailable Today</span>
                             )}
                          </div>
                          <p className="text-xs text-[#64756B] tabular-nums">+{guide.whatsapp}</p>
                        </div>
                      </div>
                      {!isAlreadyBooked && <Icons.ArrowRight className="h-4 w-4 text-[#163326]" />}
                      {isAlreadyBooked && <Icons.Ban className="h-4 w-4 text-[#64756B]" />}
                    </button>
                  );
                })}
                {allGuides.length === 0 && (
                  <p className="text-center py-8 text-xs font-medium text-[#64756B]">No active guides found.</p>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <BookingDetailModal 
        isOpen={isBookingDetailOpen}
        onClose={() => { setIsBookingDetailOpen(false); setIsEditingTrip(false); }}
        booking={globalSelectedBooking}
        setBooking={setGlobalSelectedBooking}
        isEditingTrip={isEditingTrip}
        setIsEditingTrip={setIsEditingTrip}
        tours={tours}
        newNote={newNote}
        setNewNote={setNewNote}
        handleAddInternalNote={handleAddInternalNote}
        handleSaveBookingChange={handleSaveBookingChange}
        handlePrintManifest={handlePrintManifest}
        handleDeleteBooking={handleDeleteBooking}
        sendBookingEmail={sendBookingEmail}
        formatPrice={formatPrice}
        userRole={currentUserProfile?.role}
        loadingStates={loadingStates}
        updateBookingStatus={updateBookingStatus}
        onAssignGuide={(b) => { setAssignBooking(b); setIsAssignOpen(true); }}
      />

      <AnimatePresence>
        {showAiModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !isAiBuilding && setShowAiModal(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="relative w-full max-w-xl bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden shadow-xl"
            >
              <div className="bg-[#163326] p-6 text-white">
                <div className="flex items-center gap-3.5">
                  <div className="p-2.5 bg-white/10 rounded-[8px]">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">AI Tour Draft Assistant</h3>
                    <p className="text-white/75 text-xs">Describe your tour concept to generate structured copy and itinerary details.</p>
                  </div>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="space-y-2.5">
                  <label className="text-xs font-semibold text-[#64756B] flex items-center gap-1.5">
                    <Wand2 className="h-3.5 w-3.5 text-[#B86B1E]" /> Tour Prompt or Outline
                  </label>
                  <textarea
                    rows={5}
                    placeholder="e.g. Create a full-day private tour in Ubud featuring Tegalalang Rice Terrace, Sacred Monkey Forest, and Tirta Empul water temple."
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    className="w-full rounded-[8px] border border-[#E6DDD0] p-4 focus:border-[#163326] focus:outline-none bg-[#FAF7F2] text-sm leading-relaxed"
                  />
                </div>

                {editingId && (
                  <div className="space-y-2 p-4 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0]">
                    <label className="text-xs font-semibold text-[#64756B] block">Generation Mode</label>
                    <div className="grid grid-cols-2 gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setAiGenMode('partial')}
                        className={cn(
                          "px-3 py-2.5 rounded-[8px] text-xs font-semibold transition-colors border",
                          aiGenMode === 'partial'
                            ? "bg-[#163326] text-white border-[#163326]"
                            : "bg-white text-[#64756B] border-[#E6DDD0] hover:text-[#15231C]"
                        )}
                      >
                        Rewrite Copy Only
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiGenMode('complete')}
                        className={cn(
                          "px-3 py-2.5 rounded-[8px] text-xs font-semibold transition-colors border",
                          aiGenMode === 'complete'
                            ? "bg-[#163326] text-white border-[#163326]"
                            : "bg-white text-[#64756B] border-[#E6DDD0] hover:text-[#15231C]"
                        )}
                      >
                        Complete Rebuild
                      </button>
                    </div>
                  </div>
                )}

                {aiModalError && (
                  <div className="rounded-[8px] border border-[#F2D5D3] bg-[#FDF2F2] px-3.5 py-2.5 text-xs font-medium text-[#9E3B33]">
                    {aiModalError}
                  </div>
                )}

                <div className="flex gap-3">
                  <button
                    disabled={isAiBuilding}
                    onClick={() => {
                      setAiModalError(null);
                      setShowAiModal(false);
                    }}
                    className="flex-1 px-6 py-3 rounded-[8px] border border-[#E6DDD0] font-semibold text-xs text-[#64756B] hover:bg-[#FAF7F2] transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={isAiBuilding || !aiPrompt.trim()}
                    onClick={handleAiGenerate}
                    className="flex-[2] bg-[#163326] text-white px-6 py-3 rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isAiBuilding ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Generating Draft...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        Generate Tour Content
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {showCopyModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowCopyModal(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="relative w-full max-w-xl bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden shadow-xl z-10"
            >
              <div className="bg-[#163326] p-6 text-white">
                <div className="flex items-center gap-3.5">
                  <div className="p-2.5 bg-white/10 rounded-[8px]">
                    <Copy className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">Copy Elements From Existing Tour</h3>
                    <p className="text-white/75 text-xs">Reuse packages, inclusions, FAQs, or policies from another tour.</p>
                  </div>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#64756B] block">Source Tour</label>
                  <select
                    value={selectedCopySourceTourId}
                    onChange={(e) => setSelectedCopySourceTourId(e.target.value)}
                    className="w-full rounded-[8px] border border-[#E6DDD0] p-3 focus:border-[#163326] focus:outline-none bg-[#FAF7F2] font-semibold text-sm text-[#15231C] cursor-pointer"
                  >
                    <option value="">Choose an existing tour to copy from</option>
                    {tours
                      .filter(t => t.id !== editingId)
                      .map(t => (
                        <option key={t.id} value={t.id}>{t.title}</option>
                      ))
                    }
                  </select>
                </div>

                <div className="space-y-2.5">
                  <label className="text-xs font-semibold text-[#64756B] block">Elements to Copy</label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className={cn(
                      "flex items-center gap-2.5 p-3 border rounded-[8px] cursor-pointer select-none transition-colors",
                      copyPackages ? "bg-[#EEF4F0] border-[#163326] text-[#15231C]" : "bg-white border-[#E6DDD0] text-[#64756B] hover:bg-[#FAF7F2]"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={copyPackages} 
                        onChange={() => setCopyPackages(!copyPackages)}
                        className="rounded accent-[#163326]"
                      />
                      <span className="text-xs font-semibold">Packages &amp; Pricing</span>
                    </label>

                    <label className={cn(
                      "flex items-center gap-2.5 p-3 border rounded-[8px] cursor-pointer select-none transition-colors",
                      copyInclusions ? "bg-[#EEF4F0] border-[#163326] text-[#15231C]" : "bg-white border-[#E6DDD0] text-[#64756B] hover:bg-[#FAF7F2]"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={copyInclusions} 
                        onChange={() => setCopyInclusions(!copyInclusions)}
                        className="rounded accent-[#163326]"
                      />
                      <span className="text-xs font-semibold">Inclusions &amp; Exclusions</span>
                    </label>

                    <label className={cn(
                      "flex items-center gap-2.5 p-3 border rounded-[8px] cursor-pointer select-none transition-colors",
                      copyFaqs ? "bg-[#EEF4F0] border-[#163326] text-[#15231C]" : "bg-white border-[#E6DDD0] text-[#64756B] hover:bg-[#FAF7F2]"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={copyFaqs} 
                        onChange={() => setCopyFaqs(!copyFaqs)}
                        className="rounded accent-[#163326]"
                      />
                      <span className="text-xs font-semibold">FAQs &amp; Policies</span>
                    </label>

                    <label className={cn(
                      "flex items-center gap-2.5 p-3 border rounded-[8px] cursor-pointer select-none transition-colors",
                      copyImportantInfo ? "bg-[#EEF4F0] border-[#163326] text-[#15231C]" : "bg-white border-[#E6DDD0] text-[#64756B] hover:bg-[#FAF7F2]"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={copyImportantInfo} 
                        onChange={() => setCopyImportantInfo(!copyImportantInfo)}
                        className="rounded accent-[#163326]"
                      />
                      <span className="text-xs font-semibold">Important Info / Terms</span>
                    </label>

                    <label className={cn(
                      "flex items-center gap-2.5 p-3 border rounded-[8px] cursor-pointer select-none transition-colors",
                      copyHighlights ? "bg-[#EEF4F0] border-[#163326] text-[#15231C]" : "bg-white border-[#E6DDD0] text-[#64756B] hover:bg-[#FAF7F2]"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={copyHighlights} 
                        onChange={() => setCopyHighlights(!copyHighlights)}
                        className="rounded accent-[#163326]"
                      />
                      <span className="text-xs font-semibold">Highlights</span>
                    </label>

                    <label className={cn(
                      "flex items-center gap-2.5 p-3 border rounded-[8px] cursor-pointer select-none transition-colors",
                      copyItinerary ? "bg-[#EEF4F0] border-[#163326] text-[#15231C]" : "bg-white border-[#E6DDD0] text-[#64756B] hover:bg-[#FAF7F2]"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={copyItinerary} 
                        onChange={() => setCopyItinerary(!copyItinerary)}
                        className="rounded accent-[#163326]"
                      />
                      <span className="text-xs font-semibold">Itinerary</span>
                    </label>
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCopyModal(false)}
                    className="flex-1 px-6 py-3 rounded-[8px] border border-[#E6DDD0] font-semibold text-xs text-[#64756B] hover:bg-[#FAF7F2] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!selectedCopySourceTourId}
                    onClick={handleFastCopyContent}
                    className="flex-[2] bg-[#163326] text-white px-6 py-3 rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Copy className="h-4 w-4" />
                    Copy Selected Items
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {/* Reusable Platform Media Gallery Modal */}
        {isGalleryOpen && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
              onClick={() => setIsGalleryOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="relative w-full max-w-4xl bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden shadow-xl z-10 flex flex-col max-h-[90vh]"
            >
              {/* Header */}
              <div className="bg-[#163326] p-6 text-white relative shrink-0">
                <button 
                  type="button"
                  onClick={() => setIsGalleryOpen(false)} 
                  className="absolute top-5 right-5 p-2 rounded-[8px] bg-white/10 hover:bg-white/20 transition-colors text-white"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="flex items-center gap-3.5">
                  <div className="p-2.5 bg-white/10 rounded-[8px]">
                    <ImageIcon className="h-5 w-5 text-white" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">
                      Media Library
                    </h3>
                    <p className="text-white/75 text-xs mt-0.5">Select from images uploaded across your tours, blogs, and itineraries.</p>
                  </div>
                </div>
              </div>

              {/* Subheader / Search, Upload & Filter Tabs */}
              <div className="p-4 border-b border-[#E6DDD0] flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between bg-[#FAF7F2] shrink-0">
                <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64756B]" />
                    <input
                      type="text"
                      placeholder="Search filename, tour, blog, or URL..."
                      value={gallerySearch}
                      onChange={(e) => setGallerySearch(e.target.value)}
                      className="w-full bg-white border border-[#E6DDD0] rounded-[8px] pl-10 pr-4 py-2 text-xs font-medium focus:outline-none focus:border-[#163326]"
                    />
                  </div>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0">
                    {uploadingInGallery ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{uploadingInGallery ? 'Uploading...' : 'Upload to Library'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple={isMultiSelect}
                      disabled={uploadingInGallery}
                      onChange={(e) => {
                        void handleUploadInsideGallery(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex gap-1.5 overflow-x-auto scrollbar-none py-0.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'uploaded', label: 'Uploaded' },
                      { id: 'tours', label: 'Tours' },
                      { id: 'blog', label: 'Blog' },
                      { id: 'other', label: 'Other' },
                    ] as const
                  ).map((tab) => {
                    const count =
                      tab.id === 'all'
                        ? galleryItems.length
                        : galleryItems.filter((item) => item.category === tab.id).length;
                    return (
                      <button
                        type="button"
                        key={tab.id}
                        onClick={() => setGalleryFilterTab(tab.id)}
                        className={cn(
                          'px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors border shrink-0 cursor-pointer tabular-nums',
                          galleryFilterTab === tab.id
                            ? 'bg-[#163326] border-[#163326] text-white'
                            : 'bg-white border-[#E6DDD0] text-[#64756B] hover:text-[#15231C]'
                        )}
                      >
                        {tab.label} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Image Grid Content */}
              <div className="flex-1 overflow-y-auto p-6 bg-white">
                {loadingGallery ? (
                  <div className="flex flex-col items-center justify-center py-20 gap-3">
                    <Loader2 className="h-7 w-7 text-[#163326] animate-spin" />
                    <p className="text-xs font-medium text-[#64756B]">Loading media library...</p>
                  </div>
                ) : filteredGalleryItems.length === 0 ? (
                  <div className="text-center py-16 border border-dashed border-[#E6DDD0] rounded-[10px] bg-[#FAF7F2]">
                    <ImageIcon className="h-8 w-8 text-[#64756B]/50 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-[#15231C] mb-1">No images found</p>
                    <p className="text-xs text-[#64756B]">Try another filter or upload a new image directly to the library above.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                    {filteredGalleryItems.map((item) => {
                      const isSelected = gallerySelected.includes(item.url);
                      return (
                        <div
                          key={item.url}
                          onClick={() => handleToggleSelectImage(item.url)}
                          title={item.label || item.url}
                          className={cn(
                            'relative aspect-square rounded-[10px] overflow-hidden cursor-pointer group border-2 transition-all bg-[#FAF7F2]',
                            isSelected
                              ? 'border-[#163326] ring-2 ring-[#163326]/20'
                              : 'border-[#E6DDD0] hover:border-[#163326]/50'
                          )}
                        >
                          <SmartImage src={item.url} alt={item.label || 'Media library item'} aspectRatio="auto" className="h-full w-full object-cover" />
                          <div
                            className={cn(
                              'absolute inset-0 bg-black/40 transition-opacity flex items-center justify-center',
                              isSelected ? 'opacity-100 bg-[#163326]/30' : 'opacity-100 md:opacity-0 md:group-hover:opacity-100'
                            )}
                          >
                            {isSelected ? (
                              <div className="h-8 w-8 rounded-[8px] bg-[#163326] text-white flex items-center justify-center">
                                <Check className="h-4 w-4 stroke-[3]" />
                              </div>
                            ) : (
                              <span className="bg-white text-[#15231C] px-3 py-1.5 rounded-[8px] text-xs font-semibold">
                                {isMultiSelect ? 'Select' : 'Choose'}
                              </span>
                            )}
                          </div>

                          {item.label && (
                            <div className="absolute bottom-2 left-2 right-10 pointer-events-none">
                              <span className="inline-block max-w-full truncate rounded-[6px] bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white">
                                {item.label}
                              </span>
                            </div>
                          )}

                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="absolute bottom-2 right-2 p-1.5 rounded-[6px] bg-black/60 hover:bg-black/85 text-white/90 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex items-center justify-center"
                            title="Open direct image link"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="p-4 md:p-6 border-t border-[#E6DDD0] flex items-center justify-between bg-[#FAF7F2] shrink-0">
                <div className="leading-tight tabular-nums">
                  <span className="text-xs font-semibold text-[#15231C]">
                    Selected {gallerySelected.length} {isMultiSelect ? '' : '(Max 1)'} image{gallerySelected.length !== 1 ? 's' : ''}
                  </span>
                </div>
                
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setIsGalleryOpen(false)}
                    className="px-5 py-2.5 rounded-[8px] border border-[#E6DDD0] font-semibold text-xs text-[#64756B] hover:bg-white transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={gallerySelected.length === 0}
                    onClick={handleConfirmPickImages}
                    className="px-6 py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors cursor-pointer disabled:opacity-50 tabular-nums"
                  >
                    Use Selected ({gallerySelected.length})
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Floating Image Converter Success Status Dashboard */}
      <AnimatePresence>
        {optToast && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="fixed bottom-6 right-6 z-[9999] bg-white border border-gray-100 p-4 rounded-[8px] shadow-none/10 max-w-sm w-full font-sans overflow-hidden flex flex-col gap-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-orange-500/10 flex items-center justify-center text-primary">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-gray-900 tracking-tight">WebP Converter Active</h4>
                  <p className="text-[10px] font-bold text-gray-405 text-primary">Successfully Optimized</p>
                </div>
              </div>
              <button 
                onClick={() => setOptToast(null)}
                className="text-gray-300 hover:text-gray-500 transition-colors p-0.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="bg-gray-50 rounded-lg p-2.5 flex flex-col gap-1.5 text-xs font-mono">
              <div className="flex justify-between items-center text-gray-500 text-[10px]">
                <span>Original file</span>
                <span className="truncate max-w-[120px] font-semibold" title={optToast.originalName}>{optToast.originalName}</span>
              </div>
              <div className="flex justify-between items-center text-gray-500 text-[10px]">
                <span>Format converted</span>
                <span className="font-extrabold text-primary bg-[#FAF7F2] px-1.5 py-0.5 rounded text-[9px] uppercase">webp</span>
              </div>
              <div className="h-px bg-gray-100" />
              <div className="flex justify-between items-center">
                <span className="text-gray-600 font-bold">Size saved</span>
                <span className="text-primary font-black">-{optToast.percentSaved}%</span>
              </div>
              <div className="flex justify-between items-center text-[10px]">
                <span className="text-gray-400">File footprint</span>
                <span className="text-gray-700 font-bold">
                  {optToast.originalSizeKb > 1024 ? `${(optToast.originalSizeKb/1024).toFixed(1)} MB` : `${optToast.originalSizeKb} KB`} → <span className="text-primary font-black">{optToast.optimizedSizeKb > 1024 ? `${(optToast.optimizedSizeKb/1024).toFixed(1)} MB` : `${optToast.optimizedSizeKb} KB`}</span>
                </span>
              </div>
            </div>
            
            <div className="flex items-center gap-1.5 text-[9px] font-semibold text-gray-400 select-none">
              <Check className="h-3 w-3 text-orange-500" />
              <span>Reduced raw footprint for lightning-fast loads!</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
