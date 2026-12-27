import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Copy,
  Edit2,
  Trash2,
  LayoutGrid,
  List,
  Download,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  Search,
  MapPin,
} from 'lucide-react';
import { Tour, Category, LocationMeta, TourType } from '../../types';
import { cn } from '../../lib/utils';
import SmartImage from '../SmartImage';
import { getTourStartingPriceInfo } from '../../lib/pricingUtils';
import {
  buildCategoryOptions,
  buildLocationZoneOptions,
  getTourFormatLabel,
  matchesTourCategory,
  matchesTourLocationZone,
  resolveTourCategoryName,
  resolveTourFormat,
  resolveTourLocationZone,
} from '../../lib/tourFilters';

interface TourListingProps {
  tours: Tour[];
  categories: Category[];
  locations?: LocationMeta[];
  tourTypes?: TourType[];
  handleEdit: (tour: Tour) => void;
  handleDelete: (id: string) => Promise<void>;
  handleCloneTour: (tour: Tour) => void;
  handleExportTours: (toursToExport: Tour[], filenamePrefix?: string) => void;
  handleImportTours: (file: File) => Promise<{ imported: number; errors: string[] }>;
  resetForm: () => void;
  setActiveMenu: (menu: any) => void;
}

const TourListing = ({
  tours,
  categories,
  locations = [],
  tourTypes = [],
  handleEdit,
  handleDelete,
  handleCloneTour,
  handleExportTours,
  handleImportTours,
  resetForm,
  setActiveMenu,
}: TourListingProps) => {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedZone, setSelectedZone] = useState('all');
  const [selectedFormat, setSelectedFormat] = useState<'all' | 'private' | 'group'>('all');
  const [isImporting, setIsImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const categoryOptions = useMemo(() => buildCategoryOptions(categories, tours), [categories, tours]);
  const zoneOptions = useMemo(() => buildLocationZoneOptions(locations, tours), [locations, tours]);

  const filteredTours = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tours.filter((tour) => {
      if (q) {
        const hay = `${tour.title || ''} ${tour.location || ''} ${tour.locationZone || ''} ${tour.slug || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (selectedCategory !== 'all') {
        const catTarget = selectedCategory.startsWith('cat:') ? selectedCategory.slice(4) : selectedCategory;
        if (!matchesTourCategory(tour, catTarget, categories)) return false;
      }
      if (selectedZone !== 'all') {
        const zoneTarget = selectedZone.startsWith('zone:') ? selectedZone.slice(5) : selectedZone;
        if (!matchesTourLocationZone(tour, zoneTarget, locations)) return false;
      }
      if (selectedFormat !== 'all') {
        if (resolveTourFormat(tour, tourTypes) !== selectedFormat) return false;
      }
      return true;
    });
  }, [tours, searchTerm, selectedCategory, selectedZone, selectedFormat, categories, locations, tourTypes]);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    selectedCategory !== 'all' ||
    selectedZone !== 'all' ||
    selectedFormat !== 'all';

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImporting(true);
    setImportNotice(null);
    try {
      const result = await handleImportTours(file);
      if (result.imported > 0 && result.errors.length === 0) {
        setImportNotice({
          type: 'success',
          message: `Imported ${result.imported} ${result.imported === 1 ? 'tour' : 'tours'} successfully.`,
        });
      } else if (result.imported > 0 && result.errors.length > 0) {
        setImportNotice({
          type: 'error',
          message: `Imported ${result.imported} tour(s), but ${result.errors.length} failed: ${result.errors[0]}`,
        });
      } else {
        setImportNotice({
          type: 'error',
          message: result.errors[0] || 'No valid tours found in the JSON file.',
        });
      }
    } catch (err: any) {
      setImportNotice({
        type: 'error',
        message: err?.message || 'Failed to import JSON file.',
      });
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#15231C] tracking-tight">Tour Catalog</h1>
          <p className="text-sm text-[#64756B]">Manage and update all published and draft tours.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px] flex gap-1">
            <button
              onClick={() => setViewMode('grid')}
              className={cn(
                'p-2 rounded-[6px] transition-colors',
                viewMode === 'grid' ? 'bg-[#163326] text-white' : 'text-[#64756B] hover:text-[#15231C]'
              )}
              title="Grid View"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={cn(
                'p-2 rounded-[6px] transition-colors',
                viewMode === 'list' ? 'bg-[#163326] text-white' : 'text-[#64756B] hover:text-[#15231C]'
              )}
              title="List View"
            >
              <List className="h-4 w-4" />
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={onFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
            className="bg-white hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] px-3.5 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {isImporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4 text-[#163326]" />}
            Import JSON
          </button>
          <button
            type="button"
            disabled={tours.length === 0}
            onClick={() => handleExportTours(filteredTours.length > 0 ? filteredTours : tours, 'tours-export')}
            className="bg-white hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] px-3.5 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-[#163326]" />
            Export JSON
          </button>
          <button
            onClick={() => {
              resetForm();
              setActiveMenu('tours');
            }}
            className="bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" /> Add New Tour
          </button>
        </div>
      </div>

      {/* Filter Bar: Search, Category, Destination/Location Zone, Type (Private | Group Tour) */}
      <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search tours..."
              className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-9 pr-3 py-2 text-xs font-medium text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter by Category"
            className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
          >
            <option value="all">All Categories</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={selectedZone}
            onChange={(e) => setSelectedZone(e.target.value)}
            aria-label="Filter by Destination / Location Zone"
            className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
          >
            <option value="all">All Location Zones</option>
            {zoneOptions.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0]">
            {(['all', 'private', 'group'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setSelectedFormat(fmt)}
                className={cn(
                  'py-1.5 px-2 rounded-[6px] text-[11px] font-bold transition-colors whitespace-nowrap',
                  selectedFormat === fmt
                    ? 'bg-[#163326] text-white'
                    : 'text-[#5A6760] hover:text-[#15231C]'
                )}
              >
                {fmt === 'all' ? 'All Types' : fmt === 'private' ? 'Private' : 'Group'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64756B]">
          <span>
            Showing <strong className="text-[#15231C]">{filteredTours.length}</strong> of {tours.length}{' '}
            {tours.length === 1 ? 'tour' : 'tours'}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedCategory('all');
                setSelectedZone('all');
                setSelectedFormat('all');
              }}
              className="text-xs font-semibold text-[#B86B1E] hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {importNotice && (
        <div
          className={cn(
            'flex items-center justify-between gap-3 px-4 py-3 rounded-[8px] border text-xs font-medium',
            importNotice.type === 'success'
              ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]'
              : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'
          )}
        >
          <div className="flex items-center gap-2">
            {importNotice.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{importNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            className="p-1 rounded-[6px] hover:bg-black/5 transition-colors"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {filteredTours.length === 0 ? (
        <div className="bg-white rounded-[10px] border border-dashed border-[#D8CEC0] py-14 px-6 text-center">
          <MapPin className="h-8 w-8 text-[#B86B1E] mx-auto" />
          <p className="mt-3 text-sm font-bold text-[#15231C]">No tours match your current filters</p>
          <p className="mt-1 text-xs text-[#64756B]">Try adjusting Category, Location Zone, or Tour Type.</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {filteredTours.map((tour) => {
            const catLabel = resolveTourCategoryName(tour, categories) || 'General';
            const zoneLabel = resolveTourLocationZone(tour, locations);
            const formatLabel = getTourFormatLabel(resolveTourFormat(tour, tourTypes));
            return (
              <div
                key={tour.id}
                className="group relative overflow-hidden rounded-[10px] border border-[#E6DDD0] bg-white transition-colors hover:border-[#163326]/40"
              >
                <div className="aspect-[4/3] w-full overflow-hidden relative bg-[#F3EDE2]">
                  <SmartImage
                    src={tour.featuredImage || tour.gallery?.[0] || ''}
                    alt={tour.title}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute top-3 right-3 flex gap-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-10">
                    <button
                      onClick={() => handleExportTours([tour], tour.slug || tour.id)}
                      className="p-2.5 bg-white/95 rounded-[8px] text-[#15231C] border border-[#E6DDD0] shadow-sm hover:bg-[#163326] hover:text-white transition-colors"
                      title="Export Tour JSON"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleCloneTour(tour)}
                      className="p-2.5 bg-white/95 rounded-[8px] text-[#15231C] border border-[#E6DDD0] shadow-sm hover:bg-[#163326] hover:text-white transition-colors"
                      title="Clone & Rewrite with AI JSON Generator"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleEdit(tour)}
                      className="p-2.5 bg-white/95 rounded-[8px] text-[#15231C] border border-[#E6DDD0] shadow-sm hover:bg-[#163326] hover:text-white transition-colors"
                      title="Edit Tour"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(tour.id)}
                      className="p-2.5 bg-white/95 rounded-[8px] text-[#9E3B33] border border-[#F2D5D3] shadow-sm hover:bg-[#9E3B33] hover:text-white transition-colors"
                      title="Delete Tour"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="p-5">
                  <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
                    <span className="px-2 py-0.5 bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] text-[11px] font-medium rounded-[6px]">
                      {catLabel}
                    </span>
                    <span className="px-2 py-0.5 bg-[#EEF4F0] border border-[#C4E2D0] text-[#163326] text-[11px] font-semibold rounded-[6px]">
                      {formatLabel}
                    </span>
                    {tour.status && (
                      <span
                        className={cn(
                          'px-2 py-0.5 text-[11px] font-semibold rounded-[6px] capitalize border',
                          tour.status === 'published'
                            ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]'
                            : tour.status === 'pending'
                            ? 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]'
                            : tour.status === 'draft'
                            ? 'bg-[#FAF7F2] text-[#64756B] border-[#E6DDD0]'
                            : 'bg-[#FDF2F2] text-[#9E3B33] border-[#F2D5D3]'
                        )}
                      >
                        {tour.status}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-[#15231C] text-base group-hover:text-[#163326] transition-colors line-clamp-1">
                    {tour.title}
                  </h3>
                  {zoneLabel && (
                    <p className="text-xs text-[#64756B] mt-1 flex items-center gap-1 truncate">
                      <MapPin className="h-3 w-3 text-[#B86B1E] shrink-0" />
                      <span className="truncate">{zoneLabel}</span>
                    </p>
                  )}
                  {tour.supplierName && (
                    <p className="text-xs text-[#64756B] mt-0.5">Supplier: {tour.supplierName}</p>
                  )}
                  <div className="flex items-center justify-between mt-4 pt-3.5 border-t border-[#E6DDD0]">
                    <div className="flex flex-col">
                      <span className="text-[11px] text-[#64756B]">From</span>
                      <span className="text-lg font-bold text-[#163326] tabular-nums">
                        ${getTourStartingPriceInfo(tour).price}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-[#64756B] block">Duration</span>
                      <span className="text-xs font-semibold text-[#15231C]">{tour.duration}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 mt-3.5 pt-3 border-t border-[#E6DDD0]">
                    <button
                      onClick={() => handleEdit(tour)}
                      className="flex-1 py-2 px-3 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Edit2 className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      onClick={() => handleCloneTour(tour)}
                      className="py-2 px-2.5 bg-[#FAF7F2] hover:bg-[#E6DDD0]/60 text-[#15231C] border border-[#E6DDD0] rounded-[8px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      title="Clone & Rewrite with AI JSON Generator"
                    >
                      <Copy className="h-3.5 w-3.5" /> Clone
                    </button>
                    <button
                      onClick={() => handleExportTours([tour], tour.slug || tour.id)}
                      className="p-2 bg-[#FAF7F2] hover:bg-[#E6DDD0]/60 text-[#15231C] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center transition-colors"
                      title="Export Tour JSON"
                      aria-label="Export Tour JSON"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(tour.id)}
                      className="p-2 bg-[#FDF2F2] hover:bg-[#9E3B33] text-[#9E3B33] hover:text-white border border-[#F2D5D3] rounded-[8px] flex items-center justify-center transition-colors"
                      title="Delete Tour"
                      aria-label="Delete Tour"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-[#FAF7F2] border-b border-[#E6DDD0]">
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B]">Tour Details</th>
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B]">Category</th>
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B]">Location Zone</th>
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B]">Type</th>
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B]">Status</th>
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B] text-right">Price</th>
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/70">
              {filteredTours.map((tour) => {
                const catLabel = resolveTourCategoryName(tour, categories) || 'General';
                const zoneLabel = resolveTourLocationZone(tour, locations) || '—';
                const formatLabel = getTourFormatLabel(resolveTourFormat(tour, tourTypes));
                return (
                  <tr key={tour.id} className="hover:bg-[#FAF7F2]/70 transition-colors group">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3.5">
                        <div className="h-11 w-14 rounded-[6px] overflow-hidden flex-shrink-0 bg-[#F3EDE2] border border-[#E6DDD0]">
                          <SmartImage
                            src={tour.featuredImage || tour.gallery?.[0] || ''}
                            className="h-full w-full object-cover"
                            alt={tour.title}
                          />
                        </div>
                        <div>
                          <p className="font-semibold text-sm text-[#15231C] group-hover:text-[#163326] transition-colors">
                            {tour.title}
                          </p>
                          <p className="text-xs text-[#64756B]">{tour.duration}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="text-xs font-medium text-[#15231C] px-2.5 py-1 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[6px] whitespace-nowrap">
                        {catLabel}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-medium text-[#5A6760] whitespace-nowrap">
                      {zoneLabel}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="text-xs font-semibold text-[#163326] px-2.5 py-1 bg-[#EEF4F0] border border-[#C4E2D0] rounded-[6px] whitespace-nowrap">
                        {formatLabel}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={cn(
                          'px-2.5 py-1 text-xs font-semibold rounded-[6px] capitalize border',
                          tour.status === 'published'
                            ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]'
                            : tour.status === 'pending'
                            ? 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]'
                            : tour.status === 'draft'
                            ? 'bg-[#FAF7F2] text-[#64756B] border-[#E6DDD0]'
                            : 'bg-[#FDF2F2] text-[#9E3B33] border-[#F2D5D3]'
                        )}
                      >
                        {tour.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap tabular-nums">
                      <span className="text-sm font-bold text-[#163326]">
                        ${getTourStartingPriceInfo(tour).price}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleExportTours([tour], tour.slug || tour.id)}
                          className="p-2 text-[#15231C] hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[6px] transition-colors"
                          title="Export JSON"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleCloneTour(tour)}
                          className="p-2 text-[#15231C] hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[6px] transition-colors"
                          title="Clone & Rewrite with AI JSON Generator"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleEdit(tour)}
                          className="p-2 text-[#15231C] hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[6px] transition-colors"
                          title="Edit"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(tour.id)}
                          className="p-2 text-[#9E3B33] hover:bg-[#FDF2F2] border border-[#E6DDD0] rounded-[6px] transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default TourListing;
