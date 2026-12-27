import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, doc, setDoc, addDoc, deleteDoc, orderBy, serverTimestamp } from '../../lib/convexDb';
import { db } from '../../lib/convexDb';
import { Popup } from '../../types';
import { 
  Plus, 
  Trash2, 
  Edit2, 
  Loader2,
  Check,
  X,
  Megaphone,
  Clock,
  Layout,
  ToggleLeft,
  ToggleRight
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { motion, AnimatePresence } from 'motion/react';

export default function PopupManager() {
  const [popups, setPopups] = useState<Popup[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPopup, setEditingPopup] = useState<Popup | null>(null);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState<Partial<Popup>>({
    title: '',
    content: '',
    imageURL: '',
    ctaText: '',
    ctaLink: '',
    isActive: true,
    displayDelay: 3,
    type: 'promotion'
  });

  useEffect(() => {
    fetchPopups();
  }, []);

  async function fetchPopups() {
    const q = query(collection(db, 'popups'), orderBy('updatedAt', 'desc'));
    const snap = await getDocs(q);
    setPopups(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Popup)));
    setLoading(false);
  }

  const handleCreate = () => {
    setEditingPopup(null);
    setFormData({
      title: '',
      content: '',
      imageURL: '',
      ctaText: '',
      ctaLink: '',
      isActive: true,
      displayDelay: 3,
      type: 'promotion'
    });
    setIsModalOpen(true);
  };

  const handleEdit = (popup: Popup) => {
    setEditingPopup(popup);
    setFormData(popup);
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this popup?')) return;
    await deleteDoc(doc(db, 'popups', id));
    setPopups(popups.filter(p => p.id !== id));
  };

  const handleToggle = async (popup: Popup) => {
    const updated = { ...popup, isActive: !popup.isActive };
    await setDoc(doc(db, 'popups', popup.id), updated);
    setPopups(popups.map(p => p.id === popup.id ? updated : p));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    
    try {
      if (editingPopup) {
        await setDoc(doc(db, 'popups', editingPopup.id), {
          ...formData,
          updatedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, 'popups'), {
          ...formData,
          updatedAt: serverTimestamp()
        });
      }
      setIsModalOpen(false);
      fetchPopups();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="h-64 flex items-center justify-center"><Loader2 className="animate-spin h-7 w-7 text-[#163326]" /></div>;

  return (
    <div className="space-y-6 text-[#15231C]">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-[#15231C] tracking-tight">Popups & Announcements</h2>
          <p className="text-sm text-[#64756B]">Manage promotional and informational site popups.</p>
        </div>
        <button
          onClick={handleCreate}
          className="flex items-center gap-2 px-4 py-2.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] font-semibold text-xs transition-colors"
        >
          <Plus className="h-4 w-4" />
          Create New Popup
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {popups.map((popup) => (
          <div key={popup.id} className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] flex flex-col">
            <div className="flex justify-between items-start mb-4">
              <div className="p-2.5 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326]">
                <Megaphone className="h-4 w-4" />
              </div>
              <button 
                onClick={() => handleToggle(popup)}
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition-colors",
                  popup.isActive
                    ? "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]"
                    : "bg-[#FAF7F2] text-[#64756B] border-[#E6DDD0]"
                )}
              >
                {popup.isActive ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
                {popup.isActive ? 'Active' : 'Inactive'}
              </button>
            </div>
            
            <h3 className="text-base font-bold text-[#15231C] mb-1.5 truncate">{popup.title}</h3>
            <p className="text-xs text-[#64756B] line-clamp-3 mb-5 flex-1 leading-relaxed">{popup.content}</p>
            
            <div className="flex items-center gap-4 text-xs font-medium text-[#64756B] mb-4 tabular-nums">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                {popup.displayDelay}s delay
              </div>
              <div className="flex items-center gap-1.5 capitalize">
                <Layout className="h-3.5 w-3.5" />
                {popup.type}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-4 border-t border-[#E6DDD0]">
              <button 
                onClick={() => handleEdit(popup)}
                className="flex-1 py-2 bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] rounded-[8px] text-xs font-semibold hover:bg-[#E6DDD0]/40 transition-colors flex items-center justify-center gap-1.5"
              >
                <Edit2 className="h-3.5 w-3.5" /> Edit
              </button>
              <button 
                onClick={() => handleDelete(popup.id)}
                className="flex-1 py-2 bg-[#FDF2F2] border border-[#F2D5D3] text-[#9E3B33] rounded-[8px] text-xs font-semibold hover:bg-[#F2D5D3]/50 transition-colors flex items-center justify-center gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            </div>
          </div>
        ))}

        {popups.length === 0 && (
          <div className="col-span-full py-16 text-center bg-white rounded-[10px] border border-[#E6DDD0]">
            <Megaphone className="h-9 w-9 text-[#64756B] mx-auto mb-3" />
            <h3 className="text-base font-bold text-[#15231C] mb-1">No Popups Configured</h3>
            <p className="text-xs text-[#64756B]">Create your first promotional or informational popup.</p>
          </div>
        )}
      </div>

      {/* Popup Editor Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)}
              className="absolute inset-0 bg-[#15231C]/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="relative w-full max-w-2xl bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden"
            >
              <form onSubmit={handleSubmit}>
                <div className="px-6 py-4 border-b border-[#E6DDD0] flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-[#15231C]">{editingPopup ? 'Edit Popup' : 'New Popup'}</h2>
                    <p className="text-xs text-[#64756B]">Configure popup timing, content, and call-to-action.</p>
                  </div>
                  <button type="button" onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] transition-colors text-[#64756B]">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="p-6 space-y-5 overflow-y-auto max-h-[70vh]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#64756B]">Title</label>
                      <input 
                        required
                        type="text" 
                        value={formData.title}
                        onChange={(e) => setFormData({...formData, title: e.target.value})}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:border-[#163326] focus:bg-white outline-none"
                        placeholder="Save 10% on your first tour!"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#64756B]">Type</label>
                      <select 
                        value={formData.type}
                        onChange={(e) => setFormData({...formData, type: e.target.value as any})}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:border-[#163326] focus:bg-white outline-none"
                      >
                        <option value="promotion">Promotion</option>
                        <option value="newsletter">Newsletter</option>
                        <option value="info">Information</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#64756B]">Content</label>
                    <textarea 
                      required
                      rows={3}
                      value={formData.content}
                      onChange={(e) => setFormData({...formData, content: e.target.value})}
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:border-[#163326] focus:bg-white outline-none"
                      placeholder="Enter the main message of your popup..."
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#64756B]">CTA Button Text</label>
                      <input 
                        type="text" 
                        value={formData.ctaText}
                        onChange={(e) => setFormData({...formData, ctaText: e.target.value})}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:border-[#163326] focus:bg-white outline-none"
                        placeholder="Book Now"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#64756B]">CTA Link</label>
                      <input 
                        type="text" 
                        value={formData.ctaLink}
                        onChange={(e) => setFormData({...formData, ctaLink: e.target.value})}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:border-[#163326] focus:bg-white outline-none"
                        placeholder="/tours"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#64756B]">Display Delay (Seconds)</label>
                      <input 
                        type="number" 
                        value={formData.displayDelay}
                        onChange={(e) => setFormData({...formData, displayDelay: parseInt(e.target.value)})}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm tabular-nums focus:border-[#163326] focus:bg-white outline-none"
                        min="0"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#64756B]">Image URL (Optional)</label>
                      <input 
                        type="text" 
                        value={formData.imageURL}
                        onChange={(e) => setFormData({...formData, imageURL: e.target.value})}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:border-[#163326] focus:bg-white outline-none"
                        placeholder="https://..."
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={formData.isActive}
                      onChange={(e) => setFormData({...formData, isActive: e.target.checked})}
                      className="w-4 h-4 rounded-[4px] border-[#D8CFC0] text-[#163326] focus:ring-[#163326] cursor-pointer" 
                    />
                    <span className="text-xs font-semibold text-[#15231C]">Activate popup immediately</span>
                  </label>
                </div>

                <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#E6DDD0] flex gap-3">
                  <button 
                    type="button" 
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 py-2.5 bg-white border border-[#E6DDD0] rounded-[8px] font-semibold text-xs text-[#15231C] hover:bg-[#E6DDD0]/30 transition-colors"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    disabled={saving}
                    className="flex-[2] py-2.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {editingPopup ? 'Save Changes' : 'Create Popup'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
