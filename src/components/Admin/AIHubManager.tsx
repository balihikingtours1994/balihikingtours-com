import React, { useState, useEffect } from 'react';
import { 
  db,
  auth,
  handleFirestoreError,
  OperationType 
} from '../../lib/convexDb';
import { 
  collection, 
  getDocs, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  query, 
  orderBy, 
  serverTimestamp 
} from '../../lib/convexDb';
import { 
  Sparkles, 
  Plus, 
  Search, 
  Trash2, 
  Edit, 
  Check, 
  X, 
  HelpCircle, 
  BookOpen, 
  Lightbulb, 
  Eye, 
  ThumbsUp, 
  Loader2, 
  RefreshCcw, 
  Globe 
} from 'lucide-react';

interface FAQ {
  id: string;
  question: string;
  answer: string;
  category: string;
  isPublished: boolean;
  views: number;
  helpfulCount: number;
  createdAt?: any;
}

interface TravelTip {
  id: string;
  title: string;
  content: string;
  category: string;
  isPublished: boolean;
  createdAt?: any;
}

export default function AIHubManager() {
  const [activeTab, setActiveTab] = useState<'faq' | 'tips'>('faq');
  const [faqs, setFaqs] = useState<FAQ[]>([]);
  const [tips, setTips] = useState<TravelTip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Editing state
  const [editingFaq, setEditingFaq] = useState<Partial<FAQ> | null>(null);
  const [editingTip, setEditingTip] = useState<Partial<TravelTip> | null>(null);

  // AI Generator state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiCategory, setAiCategory] = useState('Logistics');
  const [generating, setGenerating] = useState(false);
  const [generatedFaqs, setGeneratedFaqs] = useState<{ question: string; answer: string }[]>([]);
  const [generatedTip, setGeneratedTip] = useState<{ title: string; content: string } | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);

  // Search/Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Fetch Data Function
  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const faqsQuery = query(collection(db, 'aiFaqs'), orderBy('helpfulCount', 'desc'));
      const faqsSnap = await getDocs(faqsQuery);
      const loadedFaqs = faqsSnap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as FAQ[];

      const tipsQuery = query(collection(db, 'aiTips'), orderBy('category', 'asc'));
      const tipsSnap = await getDocs(tipsQuery);
      const loadedTips = tipsSnap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as TravelTip[];

      setFaqs(loadedFaqs);
      setTips(loadedTips);
    } catch (err: any) {
      console.error("Error fetching AI Hub Content", err);
      setError("Failed to fetch data from database. Make sure security rules allow access.");
      handleFirestoreError(err, OperationType.LIST, 'aiFaqs/aiTips');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Save/Update FAQ
  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFaq?.question || !editingFaq?.answer || !editingFaq?.category) return;

    try {
      if (editingFaq.id) {
        // Update existing
        const docRef = doc(db, 'aiFaqs', editingFaq.id);
        await updateDoc(docRef, {
          question: editingFaq.question,
          answer: editingFaq.answer,
          category: editingFaq.category,
          isPublished: editingFaq.isPublished ?? true
        });
      } else {
        // Add new
        await addDoc(collection(db, 'aiFaqs'), {
          question: editingFaq.question,
          answer: editingFaq.answer,
          category: editingFaq.category,
          isPublished: editingFaq.isPublished ?? true,
          views: 0,
          helpfulCount: 0,
          createdAt: serverTimestamp()
        });
      }
      setEditingFaq(null);
      fetchData();
    } catch (err) {
      console.error(err);
      alert("Failed to save FAQ.");
      handleFirestoreError(err, editingFaq.id ? OperationType.UPDATE : OperationType.CREATE, editingFaq.id ? `aiFaqs/${editingFaq.id}` : 'aiFaqs');
    }
  };

  // Delete FAQ
  const handleDeleteFaq = async (id: string) => {
    if (!confirm("Are you sure you want to delete this FAQ?")) return;
    try {
      await deleteDoc(doc(db, 'aiFaqs', id));
      fetchData();
    } catch (err) {
      console.error(err);
      alert("Failed to delete FAQ.");
      handleFirestoreError(err, OperationType.DELETE, `aiFaqs/${id}`);
    }
  };

  // Save/Update Tip
  const handleSaveTip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTip?.title || !editingTip?.content || !editingTip?.category) return;

    try {
      if (editingTip.id) {
        const docRef = doc(db, 'aiTips', editingTip.id);
        await updateDoc(docRef, {
          title: editingTip.title,
          content: editingTip.content,
          category: editingTip.category,
          isPublished: editingTip.isPublished ?? true
        });
      } else {
        await addDoc(collection(db, 'aiTips'), {
          title: editingTip.title,
          content: editingTip.content,
          category: editingTip.category,
          isPublished: editingTip.isPublished ?? true,
          createdAt: serverTimestamp()
        });
      }
      setEditingTip(null);
      fetchData();
    } catch (err) {
      console.error(err);
      alert("Failed to save Travel Tip.");
      handleFirestoreError(err, editingTip.id ? OperationType.UPDATE : OperationType.CREATE, editingTip.id ? `aiTips/${editingTip.id}` : 'aiTips');
    }
  };

  // Delete Tip
  const handleDeleteTip = async (id: string) => {
    if (!confirm("Are you sure you want to delete this Travel Tip?")) return;
    try {
      await deleteDoc(doc(db, 'aiTips', id));
      fetchData();
    } catch (err) {
      console.error(err);
      alert("Failed to delete Travel Tip.");
      handleFirestoreError(err, OperationType.DELETE, `aiTips/${id}`);
    }
  };

  // AI Content Generator Endpoint Request
  const handleGenerateAIContent = async () => {
    if (!aiPrompt.trim()) return;
    setGenerating(true);
    setGeneratedFaqs([]);
    setGeneratedTip(null);

    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const response = await fetch('/api/admin/generate-ai-hub', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({
          type: activeTab,
          prompt: aiPrompt,
          category: aiCategory
        })
      });

      const resData = await response.json();
      if (!response.ok) {
        throw new Error(resData.error || "Generation failed");
      }

      if (activeTab === 'faq') {
        setGeneratedFaqs(resData.data || []);
      } else {
        setGeneratedTip(resData.data || null);
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Failed to generate AI contents. Check your active AI providers in Communication Settings.");
    } finally {
      setGenerating(false);
    }
  };

  const handleApplyGeneratedFaq = async (item: { question: string; answer: string }) => {
    try {
      await addDoc(collection(db, 'aiFaqs'), {
        question: item.question,
        answer: item.answer,
        category: aiCategory,
        isPublished: true,
        views: 0,
        helpfulCount: 0,
        createdAt: serverTimestamp()
      });
      setGeneratedFaqs(prev => prev.filter(f => f.question !== item.question));
      fetchData();
    } catch (err) {
      console.error(err);
      alert("Failed to add FAQ");
      handleFirestoreError(err, OperationType.CREATE, 'aiFaqs');
    }
  };

  const handleApplyGeneratedTip = async () => {
    if (!generatedTip) return;
    try {
      await addDoc(collection(db, 'aiTips'), {
        title: generatedTip.title,
        content: generatedTip.content,
        category: aiCategory,
        isPublished: true,
        createdAt: serverTimestamp()
      });
      setGeneratedTip(null);
      setShowAiModal(false);
      fetchData();
    } catch (err) {
      console.error(err);
      alert("Failed to add Tip");
      handleFirestoreError(err, OperationType.CREATE, 'aiTips');
    }
  };

  const filteredFaqs = faqs.filter(faq => {
    const matchesSearch = faq.question.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          faq.answer.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter ? faq.category === categoryFilter : true;
    return matchesSearch && matchesCategory;
  });

  const filteredTips = tips.filter(tip => {
    const matchesSearch = tip.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          tip.content.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter ? tip.category === categoryFilter : true;
    return matchesSearch && matchesCategory;
  });

  const categories = activeTab === 'faq' 
    ? ['Logistics', 'Culture', 'Safety', 'Attractions', 'General']
    : ['Adventure', 'Culture', 'Budget', 'Food', 'Logistics', 'Packing'];

  return (
    <div id="ai-hub-manager-root" className="bg-white rounded-[10px] border border-[#E6DDD0] p-6 space-y-6 text-[#15231C]">
      {/* Title Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[#E6DDD0] pb-5">
        <div>
          <h1 className="text-2xl font-bold text-[#15231C] tracking-tight">
            Travel Hub & FAQ Manager
          </h1>
          <p className="text-sm text-[#64756B] mt-0.5">
            Create, review, and organize Bali travel FAQs and practical tips.
          </p>
        </div>
        <div className="flex gap-2.5">
          <button
            onClick={() => {
              setAiPrompt('');
              setGeneratedFaqs([]);
              setGeneratedTip(null);
              setAiCategory(categories[0]);
              setShowAiModal(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#163326] text-white hover:bg-[#1E4433] transition-colors rounded-[8px] text-xs font-semibold"
          >
            <Sparkles className="h-4 w-4 text-[#B86B1E]" />
            Generate Drafts
          </button>
          <button
            onClick={() => {
              if (activeTab === 'faq') {
                setEditingFaq({ question: '', answer: '', category: 'Logistics', isPublished: true });
              } else {
                setEditingTip({ title: '', content: '', category: 'Logistics', isPublished: true });
              }
            }}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] hover:bg-[#E6DDD0]/40 transition-colors rounded-[8px] text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            Add Entry
          </button>
        </div>
      </div>

      {/* Tabs / Filters Panel */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
          <button
            onClick={() => { setActiveTab('faq'); setCategoryFilter(''); }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-[6px] transition-colors flex items-center gap-2 ${
              activeTab === 'faq' ? 'bg-[#163326] text-white' : 'text-[#64756B] hover:text-[#15231C]'
            }`}
          >
            <HelpCircle className="h-4 w-4" />
            Bali FAQs (<span className="tabular-nums">{faqs.length}</span>)
          </button>
          <button
            onClick={() => { setActiveTab('tips'); setCategoryFilter(''); }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-[6px] transition-colors flex items-center gap-2 ${
              activeTab === 'tips' ? 'bg-[#163326] text-white' : 'text-[#64756B] hover:text-[#15231C]'
            }`}
          >
            <Lightbulb className="h-4 w-4" />
            Travel Tips (<span className="tabular-nums">{tips.length}</span>)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <div className="relative flex-1 md:flex-initial min-w-[200px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#64756B]" />
            <input
              type="text"
              placeholder="Search content..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3.5 py-2 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-xs font-medium w-full text-[#15231C] focus:border-[#163326] focus:bg-white outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 bg-white border border-[#E6DDD0] rounded-[8px] text-xs font-medium text-[#15231C] outline-none"
          >
            <option value="">All Categories</option>
            {categories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>

          <button 
            onClick={fetchData}
            className="p-2 bg-[#FAF7F2] border border-[#E6DDD0] hover:bg-[#E6DDD0]/40 rounded-[8px] text-[#15231C] transition-colors"
            title="Refresh"
          >
            <RefreshCcw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-[#FDF2F2] text-[#9E3B33] text-xs font-semibold rounded-[8px] border border-[#F2D5D3]">
          {error}
        </div>
      )}

      {/* Editor Modal Overlay */}
      {(editingFaq !== null || editingTip !== null) && (
        <div className="fixed inset-0 bg-[#15231C]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] border border-[#E6DDD0] max-w-2xl w-full p-6 space-y-5 relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => { setEditingFaq(null); setEditingTip(null); }}
              className="absolute top-4 right-4 p-1.5 rounded-[6px] border border-[#E6DDD0] text-[#64756B] hover:text-[#15231C] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>

            {editingFaq !== null && (
              <form onSubmit={handleSaveFaq} className="space-y-4">
                <h3 className="text-lg font-bold text-[#15231C] flex items-center gap-2">
                  <HelpCircle className="h-5 w-5 text-[#163326]" />
                  {editingFaq.id ? 'Edit Bali FAQ' : 'Create New FAQ'}
                </h3>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#64756B]">Question</label>
                  <input
                    type="text"
                    required
                    value={editingFaq.question || ''}
                    onChange={(e) => setEditingFaq(prev => ({ ...prev!, question: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-sm font-medium text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                    placeholder="e.g., When is the best time to visit Mount Batur?"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#64756B]">Answer</label>
                  <textarea
                    required
                    rows={5}
                    value={editingFaq.answer || ''}
                    onChange={(e) => setEditingFaq(prev => ({ ...prev!, answer: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                    placeholder="Provide a clear, detailed response..."
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#64756B]">Category</label>
                    <select
                      value={editingFaq.category || 'Logistics'}
                      onChange={(e) => setEditingFaq(prev => ({ ...prev!, category: e.target.value }))}
                      className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-sm font-medium text-[#15231C]"
                    >
                      {['Logistics', 'Culture', 'Safety', 'Attractions', 'General'].map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2.5 mt-6">
                    <input
                      type="checkbox"
                      id="faq-published"
                      checked={editingFaq.isPublished ?? true}
                      onChange={(e) => setEditingFaq(prev => ({ ...prev!, isPublished: e.target.checked }))}
                      className="w-4 h-4 text-[#163326] border-[#D8CFC0] rounded-[4px] focus:ring-[#163326]"
                    />
                    <label htmlFor="faq-published" className="text-xs font-semibold text-[#15231C]">
                      Publish to Travel Hub page
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-2.5 pt-4 border-t border-[#E6DDD0]">
                  <button
                    type="button"
                    onClick={() => setEditingFaq(null)}
                    className="px-4 py-2 border border-[#E6DDD0] text-[#15231C] hover:bg-[#FAF7F2] transition-colors rounded-[8px] text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-[#163326] text-white hover:bg-[#1E4433] transition-colors rounded-[8px] text-xs font-semibold"
                  >
                    {editingFaq.id ? 'Update FAQ' : 'Add FAQ'}
                  </button>
                </div>
              </form>
            )}

            {editingTip !== null && (
              <form onSubmit={handleSaveTip} className="space-y-4">
                <h3 className="text-lg font-bold text-[#15231C] flex items-center gap-2">
                  <Lightbulb className="h-5 w-5 text-[#163326]" />
                  {editingTip.id ? 'Edit Travel Tip' : 'Create New Travel Tip'}
                </h3>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#64756B]">Headline / Title</label>
                  <input
                    type="text"
                    required
                    value={editingTip.title || ''}
                    onChange={(e) => setEditingTip(prev => ({ ...prev!, title: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-sm font-medium text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                    placeholder="e.g., Temple dress code guide"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#64756B]">Tip Content</label>
                  <textarea
                    required
                    rows={5}
                    value={editingTip.content || ''}
                    onChange={(e) => setEditingTip(prev => ({ ...prev!, content: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                    placeholder="Draft practical travel guidance..."
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#64756B]">Category</label>
                    <select
                      value={editingTip.category || 'Logistics'}
                      onChange={(e) => setEditingTip(prev => ({ ...prev!, category: e.target.value }))}
                      className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-sm font-medium text-[#15231C]"
                    >
                      {['Adventure', 'Culture', 'Budget', 'Food', 'Logistics', 'Packing'].map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2.5 mt-6">
                    <input
                      type="checkbox"
                      id="tip-published"
                      checked={editingTip.isPublished ?? true}
                      onChange={(e) => setEditingTip(prev => ({ ...prev!, isPublished: e.target.checked }))}
                      className="w-4 h-4 text-[#163326] border-[#D8CFC0] rounded-[4px] focus:ring-[#163326]"
                    />
                    <label htmlFor="tip-published" className="text-xs font-semibold text-[#15231C]">
                      Publish to Travel Hub page
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-2.5 pt-4 border-t border-[#E6DDD0]">
                  <button
                    type="button"
                    onClick={() => setEditingTip(null)}
                    className="px-4 py-2 border border-[#E6DDD0] text-[#15231C] hover:bg-[#FAF7F2] transition-colors rounded-[8px] text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-[#163326] text-white hover:bg-[#1E4433] transition-colors rounded-[8px] text-xs font-semibold"
                  >
                    {editingTip.id ? 'Update Tip' : 'Add Tip'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* AI GENERATOR MODAL */}
      {showAiModal && (
        <div className="fixed inset-0 bg-[#15231C]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] border border-[#E6DDD0] max-w-3xl w-full p-6 space-y-5 relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowAiModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-[6px] border border-[#E6DDD0] text-[#64756B] hover:text-[#15231C] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 pb-3 border-b border-[#E6DDD0]">
              <Sparkles className="h-5 w-5 text-[#B86B1E]" />
              <h3 className="text-lg font-bold text-[#15231C]">
                Travel Content Draft Generator
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#64756B]">Destination Topic or Keyword</label>
                  <input
                    type="text"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="e.g., Ubud Temples, Uluwatu monkeys, Nyepi"
                    className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-xs font-medium text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#64756B]">Category</label>
                  <select
                    value={aiCategory}
                    onChange={(e) => setAiCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-xs font-medium text-[#15231C] outline-none"
                  >
                    {categories.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateAIContent}
                  disabled={generating || !aiPrompt.trim()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-[#163326] text-white hover:bg-[#1E4433] disabled:opacity-40 transition-colors rounded-[8px] text-xs font-semibold"
                >
                  {generating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating Drafts...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 text-[#B86B1E]" />
                      Generate Drafts
                    </>
                  )}
                </button>
              </div>

              <div className="bg-[#FAF7F2] p-4 rounded-[10px] border border-[#E6DDD0] max-h-[400px] overflow-y-auto">
                <span className="text-xs font-semibold text-[#15231C] block mb-3">
                  Generated Drafts
                </span>

                {generating && (
                  <div className="py-12 flex flex-col items-center justify-center text-[#64756B] text-xs">
                    <Loader2 className="h-6 w-6 animate-spin text-[#163326] mb-2" />
                    Preparing drafts...
                  </div>
                )}

                {!generating && generatedFaqs.length === 0 && !generatedTip && (
                  <div className="py-12 text-center text-[#64756B] text-xs">
                    Enter a topic on the left and click Generate Drafts to review entries.
                  </div>
                )}

                {generatedFaqs.map((faq, index) => (
                  <div key={index} className="p-3 bg-white rounded-[8px] border border-[#E6DDD0] mb-3 space-y-2">
                    <h4 className="text-xs font-bold text-[#15231C] leading-snug">Q: {faq.question}</h4>
                    <p className="text-xs text-[#64756B] line-clamp-3">{faq.answer}</p>
                    <div className="flex justify-end pt-1">
                      <button
                        onClick={() => handleApplyGeneratedFaq(faq)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#163326] text-white hover:bg-[#1E4433] transition-colors rounded-[6px] text-xs font-semibold"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve & Add
                      </button>
                    </div>
                  </div>
                ))}

                {generatedTip && (
                  <div className="p-3 bg-white rounded-[8px] border border-[#E6DDD0] mb-3 space-y-2">
                    <h4 className="text-xs font-bold text-[#163326] leading-snug">{generatedTip.title}</h4>
                    <p className="text-xs text-[#64756B]">{generatedTip.content}</p>
                    <div className="flex justify-end pt-1">
                      <button
                        onClick={handleApplyGeneratedTip}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#163326] text-white hover:bg-[#1E4433] transition-colors rounded-[6px] text-xs font-semibold"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve & Add
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tables & Datagrid */}
      {loading ? (
        <div className="py-20 flex items-center justify-center text-[#64756B] text-xs font-medium gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-[#163326]" />
          Loading content...
        </div>
      ) : activeTab === 'faq' ? (
        <div className="overflow-x-auto rounded-[10px] border border-[#E6DDD0]">
          {filteredFaqs.length === 0 ? (
            <div className="text-center py-14 text-[#64756B] text-xs bg-[#FAF7F2]">
              No matching FAQs found. Click Add Entry or Generate Drafts to add content.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E6DDD0] font-semibold text-[#64756B] bg-[#FAF7F2]">
                  <th className="py-3.5 px-4 w-1/3">Question</th>
                  <th className="py-3.5 px-4 w-1/3">Answer</th>
                  <th className="py-3.5 px-4">Category</th>
                  <th className="py-3.5 px-4 text-center">Engagement</th>
                  <th className="py-3.5 px-4 text-center">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6DDD0]/70">
                {filteredFaqs.map(faq => (
                  <tr key={faq.id} className="hover:bg-[#FAF7F2]/60 transition-colors group">
                    <td className="py-3.5 px-4 font-semibold text-[#15231C] leading-snug">
                      {faq.question}
                    </td>
                    <td className="py-3.5 px-4 text-[#64756B] max-w-sm truncate">
                      {faq.answer}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="px-2.5 py-0.5 bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] rounded-[6px] text-xs font-medium">
                        {faq.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center tabular-nums">
                      <div className="inline-flex items-center gap-3 text-xs text-[#64756B]">
                        <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> {faq.views || 0}</span>
                        <span className="inline-flex items-center gap-1 text-[#163326]"><ThumbsUp className="h-3.5 w-3.5" /> {faq.helpfulCount || 0}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`px-2.5 py-0.5 rounded-[6px] text-xs font-semibold border ${
                        faq.isPublished 
                          ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]' 
                          : 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]'
                      }`}>
                        {faq.isPublished ? 'Published' : 'Draft'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => setEditingFaq(faq)}
                          className="p-1.5 hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] rounded-[6px] transition-colors"
                          title="Edit"
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteFaq(faq.id)}
                          className="p-1.5 hover:bg-[#FDF2F2] text-[#9E3B33] border border-[#E6DDD0] rounded-[6px] transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredTips.length === 0 ? (
            <div className="col-span-full text-center py-14 text-[#64756B] text-xs bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0]">
              No Travel Tips added yet.
            </div>
          ) : (
            filteredTips.map(tip => (
              <div key={tip.id} className="bg-[#FAF7F2] border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="flex justify-between items-start gap-3">
                    <span className="px-2.5 py-0.5 bg-white border border-[#E6DDD0] text-[#163326] rounded-[6px] text-xs font-semibold">
                      {tip.category}
                    </span>
                    <span className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border ${
                      tip.isPublished 
                        ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]' 
                        : 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]'
                    }`}>
                      {tip.isPublished ? 'Published' : 'Draft'}
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-[#15231C] leading-snug">
                    {tip.title}
                  </h3>
                  <p className="text-xs text-[#64756B] line-clamp-4 leading-relaxed">
                    {tip.content}
                  </p>
                </div>

                <div className="flex justify-end gap-1.5 pt-3.5 mt-4 border-t border-[#E6DDD0]">
                  <button
                    onClick={() => setEditingTip(tip)}
                    className="p-1.5 bg-white hover:bg-[#E6DDD0]/30 text-[#15231C] border border-[#E6DDD0] rounded-[6px] transition-colors"
                    title="Edit"
                  >
                    <Edit className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => handleDeleteTip(tip.id)}
                    className="p-1.5 bg-white hover:bg-[#FDF2F2] text-[#9E3B33] border border-[#E6DDD0] rounded-[6px] transition-colors"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
