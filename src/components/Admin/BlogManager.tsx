import React, { FormEvent, useEffect, useState } from 'react';
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
} from '../../lib/convexDb';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  Plus,
  Edit2,
  Trash2,
  X,
  Sparkles,
  ImagePlus,
  Lightbulb,
  Loader2,
  Upload,
  Image as ImageIcon,
  Share2,
  Wand2,
  FileStack,
} from 'lucide-react';
import { db } from '../../lib/convexDb';
import { auth } from '../../lib/convexAuth';
import {
  AI_PROVIDER_MAP,
  type AiProviderPreference,
  type AiProvidersStatusResponse,
} from '../../lib/aiProviders';
import { findSimilarExistingPost } from '../../lib/blogTopicMatcher';
import { BlogPost } from '../../types';
import { cn } from '../../lib/utils';
import { uploadImage } from '../../lib/r2Media';
import { generateBlogPostData, suggestFreshBlogTopics } from '../../services/geminiService';
import SmartImage from '../SmartImage';
import RichTextEditor from '../RichTextEditor';
import BulkBlogCreatorModal, { BLOG_STYLE_OPTIONS } from './BulkBlogCreatorModal';

interface BlogManagerProps {
  commSettings?: {
    geminiApiKey?: string;
    aiAutoFallback?: boolean;
    aiProviders?: {
      id: string;
      enabled: boolean;
      priority: number;
      model: string;
    }[];
  } | null;
  openMediaGallery: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

const BlogManager: React.FC<BlogManagerProps> = ({ commSettings, openMediaGallery }) => {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPost, setEditingPost] = useState<Partial<BlogPost> | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBlogStyle, setAiBlogStyle] = useState<string>('Journal');
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProviderPreference>('auto');
  const [providerStatus, setProviderStatus] = useState<AiProvidersStatusResponse | null>(null);
  const [aiModalError, setAiModalError] = useState<string | null>(null);
  const [isSuggestingTopic, setIsSuggestingTopic] = useState(false);
  const [isUploadingFeaturedImage, setIsUploadingFeaturedImage] = useState(false);
  const [blogImageError, setBlogImageError] = useState<string | null>(null);
  const [isSavingPost, setIsSavingPost] = useState(false);

  const similarExistingPostMatch = aiPrompt.trim()
    ? findSimilarExistingPost(
        aiPrompt,
        posts.map((p) => ({
          id: p.id,
          title: p.title,
          slug: p.slug,
          category: p.category,
          tags: p.tags,
          status: p.status,
        })),
        0.44
      )
    : null;

  const handleSuggestSingleUnusedTopic = async () => {
    setIsSuggestingTopic(true);
    setAiModalError(null);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const res = await suggestFreshBlogTopics(
        {
          count: 3,
          styles: [aiBlogStyle],
          excludeTopics: posts.map((p) => p.title).filter(Boolean),
          providerPreference: aiProvider,
        },
        token
      );
      const first = res.topics?.[0];
      if (first?.topic) {
        setAiPrompt(first.topic);
      }
    } catch (err: any) {
      setAiModalError(err?.message || 'Could not suggest an unused topic.');
    } finally {
      setIsSuggestingTopic(false);
    }
  };

  useEffect(() => {
    if (!isAiModalOpen) return;
    let cancelled = false;
    (async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
        if (!token) return;
        const res = await fetch('/api/ai/providers', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as AiProvidersStatusResponse;
        if (!cancelled) setProviderStatus(data);
      } catch {
        // Non-blocking: auto fallback still works on server
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAiModalOpen]);

  const handleFeaturedImageFile = async (file?: File | null) => {
    if (!file) return;
    setIsUploadingFeaturedImage(true);
    setBlogImageError(null);
    try {
      const url = await uploadImage(file, 'hero');
      setEditingPost((prev) => (prev ? { ...prev, featuredImage: url } : { featuredImage: url }));
    } catch (err: any) {
      console.error('Blog featured image upload error:', err);
      setBlogImageError(err?.message || 'Failed to upload image. Please try another file.');
    } finally {
      setIsUploadingFeaturedImage(false);
    }
  };

  const handleGenerateBlog = async () => {
    if (!aiPrompt.trim()) return;
    setIsGenerating(true);
    setAiModalError(null);
    setBlogImageError(null);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const styledPrompt = `Write this Bali travel blog article in the "${aiBlogStyle}" style.\nTopic: ${aiPrompt.trim()}`;
      const genData = await generateBlogPostData(styledPrompt, aiProvider, token);
      setEditingPost((prev) => ({
        ...prev,
        title: genData.title,
        excerpt: genData.excerpt,
        content: genData.content,
        category: genData.category || aiBlogStyle,
        tags: genData.tags,
        slug: genData.title
          .toLowerCase()
          .replace(/[^\w\s-]/g, '')
          .replace(/\s+/g, '-')
          .replace(/-+/g, '-'),
      }));
      setIsAiModalOpen(false);
      setAiPrompt('');
    } catch (err: any) {
      const msg = err?.message || 'Failed to generate blog post.';
      setAiModalError(msg);
      setBlogImageError(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setPosts(snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() } as BlogPost)));
        setLoading(false);
      },
      (error) => {
        console.error('Posts fetch error:', error);
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleSavePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPost?.title || !editingPost?.slug) return;
    setIsSavingPost(true);
    setBlogImageError(null);

    const cleanPayload: Record<string, any> = {
      title: editingPost.title.trim(),
      slug: editingPost.slug.trim(),
      category: editingPost.category || 'Travel Guide',
      author: editingPost.author || 'Editorial Team',
      status: editingPost.status || 'draft',
      featuredImage: editingPost.featuredImage || '',
      tags: Array.isArray(editingPost.tags) ? editingPost.tags : [],
      excerpt: editingPost.excerpt || '',
      content: editingPost.content || '',
      seo: {
        title: editingPost.seo?.title || '',
        description: editingPost.seo?.description || '',
      },
      updatedAt: serverTimestamp(),
    };

    if (editingPost.status === 'published') {
      cleanPayload.publishedAt = editingPost.publishedAt || serverTimestamp();
    }

    if (!editingPost.id) {
      cleanPayload.createdAt = serverTimestamp();
    }

    try {
      if (editingPost.id) {
        await updateDoc(doc(db, 'posts', editingPost.id), cleanPayload);
      } else {
        await addDoc(collection(db, 'posts'), cleanPayload);
      }
      setIsModalOpen(false);
      setEditingPost(null);
    } catch (err: any) {
      console.error('Error saving post:', err);
      setBlogImageError(err?.message || 'Failed to save article.');
    } finally {
      setIsSavingPost(false);
    }
  };

  const handleDeletePost = async (id: string) => {
    if (confirm('Delete this post?')) {
      await deleteDoc(doc(db, 'posts', id));
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center p-20">
        <Loader2 className="h-6 w-6 animate-spin text-[#163326]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#15231C] tracking-tight">Blog Articles</h2>
          <p className="text-sm text-[#64756B]">Create and manage your stories and travel guides.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setIsBulkModalOpen(true)}
            className="bg-[#FAF7F2] hover:bg-[#F3EDE2] text-[#163326] border border-[#E6DDD0] px-4 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors"
          >
            <FileStack className="h-4 w-4 text-[#B86B1E]" /> Bulk AI Blog Creator
          </button>
          <button
            type="button"
            onClick={() => {
              setBlogImageError(null);
              setEditingPost({ status: 'draft', tags: [] });
              setIsModalOpen(true);
            }}
            className="bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors"
          >
            <Plus className="h-4 w-4" /> New Article
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {posts.map((post) => (
          <div
            key={post.id}
            className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden group hover:border-[#163326]/40 transition-colors flex flex-col"
          >
            <div className="aspect-video relative overflow-hidden bg-[#F3EDE2]">
              <SmartImage
                src={post.featuredImage || ''}
                alt={post.title}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute top-3 right-3 flex gap-1.5 z-10">
                <button
                  type="button"
                  onClick={() => {
                    setBlogImageError(null);
                    setEditingPost(post);
                    setIsModalOpen(true);
                  }}
                  className="p-2 bg-white/95 rounded-[8px] text-[#15231C] border border-[#E6DDD0] shadow-sm hover:bg-[#163326] hover:text-white transition-colors"
                  title="Edit Article"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePost(post.id)}
                  className="p-2 bg-white/95 rounded-[8px] text-[#9E3B33] border border-[#F2D5D3] shadow-sm hover:bg-[#9E3B33] hover:text-white transition-colors"
                  title="Delete Article"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="absolute bottom-3 left-3">
                <span
                  className={cn(
                    'px-2.5 py-0.5 rounded-[6px] text-[11px] font-semibold capitalize border',
                    post.status === 'published'
                      ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]'
                      : 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]'
                  )}
                >
                  {post.status}
                </span>
              </div>
            </div>
            <div className="p-5 flex-1 flex flex-col">
              <div className="flex items-center gap-2 mb-2">
                <span className="px-2 py-0.5 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[6px] text-[11px] font-semibold text-[#163326]">
                  {post.category || 'Travel Guide'}
                </span>
              </div>
              <h3 className="font-bold text-[#15231C] text-base line-clamp-1 mb-1.5">{post.title}</h3>
              <p className="text-xs text-[#64756B] line-clamp-2 leading-relaxed">{post.excerpt}</p>
            </div>
          </div>
        ))}
      </div>

      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl p-6 sm:p-8 space-y-6 scrollbar-hide"
            >
              <div className="flex justify-between items-center pb-4 border-b border-[#E6DDD0]">
                <div className="flex items-center gap-3">
                  <h3 className="text-lg font-bold text-[#15231C]">
                    {editingPost?.id ? 'Edit Article' : 'New Article'}
                  </h3>
                  {!editingPost?.id && (
                    <button
                      type="button"
                      onClick={() => setIsAiModalOpen(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#FAF7F2] text-[#163326] text-xs font-semibold hover:bg-[#EEF4F0] transition-colors border border-[#E6DDD0]"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#B86B1E]" /> AI Write
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1.5 rounded-[8px] text-[#64756B] hover:text-[#15231C] hover:bg-[#FAF7F2] transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSavePost} className="space-y-6">
                <div className="grid md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#64756B]">Title</label>
                    <input
                      required
                      value={editingPost?.title || ''}
                      onChange={(e) =>
                        setEditingPost((prev) => ({
                          ...prev,
                          title: e.target.value,
                          slug: e.target.value
                            .toLowerCase()
                            .replace(/[^\w\s-]/g, '')
                            .replace(/\s+/g, '-')
                            .replace(/-+/g, '-'),
                        }))
                      }
                      placeholder="Article Title"
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 font-medium text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#64756B]">Slug</label>
                    <input
                      required
                      value={editingPost?.slug || ''}
                      onChange={(e) => setEditingPost((prev) => ({ ...prev, slug: e.target.value }))}
                      placeholder="url-slug"
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 font-medium text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid md:grid-cols-3 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#64756B]">Category</label>
                    <input
                      value={editingPost?.category || ''}
                      onChange={(e) => setEditingPost((prev) => ({ ...prev, category: e.target.value }))}
                      placeholder="e.g. Travel Tips"
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 font-medium text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#64756B]">Author</label>
                    <input
                      value={editingPost?.author || ''}
                      onChange={(e) => setEditingPost((prev) => ({ ...prev, author: e.target.value }))}
                      placeholder="Author Name"
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 font-medium text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#64756B]">Status</label>
                    <select
                      value={editingPost?.status || 'draft'}
                      onChange={(e) =>
                        setEditingPost((prev) => ({
                          ...prev,
                          status: e.target.value as any,
                          publishedAt:
                            e.target.value === 'published'
                              ? prev?.publishedAt || serverTimestamp()
                              : null,
                        }))
                      }
                      className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 font-medium text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Published</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="text-xs font-semibold text-[#64756B]">Featured Image</label>
                  <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
                    <label className="h-28 w-44 shrink-0 bg-[#FAF7F2] border border-dashed border-[#D5C9B7] hover:border-[#163326] rounded-[10px] overflow-hidden relative group cursor-pointer flex items-center justify-center">
                      {editingPost?.featuredImage ? (
                        <SmartImage
                          src={editingPost.featuredImage}
                          alt="Featured preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-[#64756B] gap-1 p-2 text-center">
                          <ImagePlus className="h-6 w-6" />
                          <span className="text-[11px] font-medium">Click to Upload</span>
                        </div>
                      )}
                      <div
                        className={cn(
                          'absolute inset-0 bg-black/45 transition-opacity flex items-center justify-center',
                          isUploadingFeaturedImage ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        )}
                      >
                        {isUploadingFeaturedImage ? (
                          <Loader2 className="h-6 w-6 text-white animate-spin" />
                        ) : (
                          <Upload className="h-6 w-6 text-white" />
                        )}
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingFeaturedImage}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void handleFeaturedImageFile(file);
                          }
                          e.target.value = '';
                        }}
                        className="sr-only"
                      />
                    </label>
                    <div className="flex-1 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-[#64756B]">
                          Upload from device, pick from gallery, or paste image URL
                        </p>
                        <div className="flex items-center gap-2">
                          <label className="bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-semibold px-3 py-1.5 rounded-[8px] flex items-center gap-1.5 transition-colors cursor-pointer">
                            {isUploadingFeaturedImage ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                <span>Uploading...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="h-3.5 w-3.5" />
                                <span>Upload Image</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              disabled={isUploadingFeaturedImage}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  void handleFeaturedImageFile(file);
                                }
                                e.target.value = '';
                              }}
                              className="sr-only"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              openMediaGallery((urls) => {
                                if (urls[0]) {
                                  setEditingPost((prev) =>
                                    prev ? { ...prev, featuredImage: urls[0] } : { featuredImage: urls[0] }
                                  );
                                }
                              }, false);
                            }}
                            className="bg-[#FAF7F2] hover:bg-[#E6DDD0]/60 text-[#15231C] text-xs font-semibold px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <ImageIcon className="h-3.5 w-3.5 text-[#163326]" />
                            Pick from Gallery
                          </button>
                        </div>
                      </div>
                      <input
                        value={editingPost?.featuredImage || ''}
                        onChange={(e) =>
                          setEditingPost((prev) => ({ ...prev, featuredImage: e.target.value }))
                        }
                        placeholder="https://... or upload an image above"
                        className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 font-medium text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                      />
                      {blogImageError && (
                        <p className="text-xs font-semibold text-[#9E3B33]">{blogImageError}</p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#64756B]">Tags (Comma separated)</label>
                  <input
                    value={editingPost?.tags?.join(', ') || ''}
                    onChange={(e) =>
                      setEditingPost((prev) => ({
                        ...prev,
                        tags: e.target.value
                          .split(',')
                          .map((t) => t.trim())
                          .filter(Boolean),
                      }))
                    }
                    placeholder="e.g. Travel, Bali, Adventure"
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 font-medium text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#64756B]">Short Excerpt</label>
                  <textarea
                    rows={2}
                    value={editingPost?.excerpt || ''}
                    onChange={(e) => setEditingPost((prev) => ({ ...prev, excerpt: e.target.value }))}
                    placeholder="Brief summary for archive page..."
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#64756B]">Full Content</label>
                  <RichTextEditor
                    content={editingPost?.content || ''}
                    onChange={(html) => setEditingPost((prev) => ({ ...prev, content: html }))}
                    placeholder="Start writing your article..."
                    openMediaGallery={openMediaGallery}
                  />
                </div>

                <div className="pt-5 border-t border-[#E6DDD0] space-y-4">
                  <div className="flex items-center gap-2">
                    <Share2 className="h-4 w-4 text-[#163326]" />
                    <h4 className="text-sm font-bold text-[#15231C]">SEO Settings (Custom Meta)</h4>
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">Meta Title</label>
                      <input
                        value={editingPost?.seo?.title || ''}
                        onChange={(e) =>
                          setEditingPost((prev) => ({
                            ...prev,
                            seo: { ...prev?.seo, title: e.target.value },
                          }))
                        }
                        className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none"
                        placeholder="SEO Browser Title"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">Meta Description</label>
                      <textarea
                        value={editingPost?.seo?.description || ''}
                        onChange={(e) =>
                          setEditingPost((prev) => ({
                            ...prev,
                            seo: { ...prev?.seo, description: e.target.value },
                          }))
                        }
                        className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 px-3.5 py-2.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none"
                        rows={2}
                        placeholder="Short SEO description..."
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSavingPost || isUploadingFeaturedImage}
                  className="w-full bg-[#163326] hover:bg-[#1E4433] text-white py-3.5 rounded-[8px] font-semibold text-sm transition-colors disabled:opacity-50"
                >
                  {isSavingPost ? 'Saving Article...' : 'Save Article'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isAiModalOpen && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAiModalOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="relative w-full max-w-lg bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl p-6 sm:p-8 space-y-5"
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] flex items-center justify-center text-[#163326]">
                    <Sparkles className="h-4 w-4 text-[#B86B1E]" />
                  </div>
                  <h3 className="text-lg font-bold text-[#15231C]">AI Article Draft</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAiModalOpen(false)}
                  className="p-1.5 rounded-[8px] text-[#64756B] hover:text-[#15231C] hover:bg-[#FAF7F2]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-4">
                <p className="text-sm text-[#64756B] leading-relaxed">
                  Describe the topic you want to write about (e.g. "Best waterfalls in Ubud for first-time visitors").
                </p>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#64756B] block">
                    AI Provider (from Communication Settings)
                  </label>
                  <select
                    value={aiProvider}
                    onChange={(e) => setAiProvider(e.target.value as AiProviderPreference)}
                    disabled={isGenerating}
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/60 px-3 py-2 text-xs font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none"
                  >
                    <option value="auto">
                      {providerStatus && providerStatus.activeChain.length > 0
                        ? `Auto (${providerStatus.activeChain
                            .map((id) => {
                              const p = providerStatus.providers.find((x) => x.id === id);
                              const label = AI_PROVIDER_MAP[id]?.shortName || id;
                              return p?.model ? `${label}: ${p.model}` : label;
                            })
                            .join(' → ')})`
                        : 'Auto (Settings → Communication → AI Providers)'}
                    </option>
                    {(providerStatus?.providers || [])
                      .filter((p) => p.configured)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.model})
                        </option>
                      ))}
                  </select>
                </div>

                {aiModalError && (
                  <div className="rounded-[8px] border border-[#F2D5D3] bg-[#FDF2F2] px-3.5 py-2.5 text-xs text-[#9E3B33]">
                    {aiModalError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#64756B] block">Blog Style</label>
                  <select
                    value={aiBlogStyle}
                    onChange={(e) => setAiBlogStyle(e.target.value)}
                    disabled={isGenerating}
                    className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/60 px-3 py-2 text-xs font-medium text-[#15231C] focus:border-[#163326] focus:bg-white outline-none"
                  >
                    {BLOG_STYLE_OPTIONS.map((style) => (
                      <option key={style} value={style}>
                        {style}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#64756B]">
                      Article Topic (checked against {posts.length} existing posts)
                    </label>
                    <button
                      type="button"
                      disabled={isSuggestingTopic || isGenerating}
                      onClick={handleSuggestSingleUnusedTopic}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#B86B1E] hover:text-[#163326] disabled:opacity-50"
                    >
                      {isSuggestingTopic ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Lightbulb className="h-3.5 w-3.5" />
                      )}
                      {isSuggestingTopic ? 'Finding fresh idea...' : 'Suggest Unused Topic'}
                    </button>
                  </div>
                  <textarea
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="Describe your article ideas or click Suggest Unused Topic..."
                    className="w-full h-32 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]/50 p-3.5 text-sm text-[#15231C] focus:border-[#163326] focus:bg-white outline-none transition-colors resize-none"
                    disabled={isGenerating}
                  />
                  {similarExistingPostMatch && (
                    <div className="rounded-[8px] border border-amber-300 bg-amber-50 px-3 py-2 flex items-start gap-2 text-xs text-amber-900">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        This topic overlaps with existing post{' '}
                        <strong>&ldquo;{similarExistingPostMatch.match.title}&rdquo;</strong>. Click{' '}
                        <strong>Suggest Unused Topic</strong> for a fresh non-existent idea.
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleGenerateBlog}
                  disabled={isGenerating || !aiPrompt.trim()}
                  className="w-full bg-[#163326] hover:bg-[#1E4433] text-white py-3 rounded-[8px] font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Generating...
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-4 w-4" /> Generate Draft
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isBulkModalOpen && (
          <BulkBlogCreatorModal
            existingPosts={posts.map((p) => ({
              id: p.id,
              title: p.title,
              slug: p.slug,
              category: p.category,
              tags: p.tags,
              status: p.status,
            }))}
            commSettings={commSettings}
            onClose={() => setIsBulkModalOpen(false)}
            openMediaGallery={openMediaGallery}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default BlogManager;
