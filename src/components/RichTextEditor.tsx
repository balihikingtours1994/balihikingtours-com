import React, { useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import {
  Heading1,
  Heading2,
  Heading3,
  Bold,
  Italic,
  List,
  ListOrdered,
  Quote,
  Link as LinkIcon,
  Image as ImageIcon,
  Upload,
  Loader2,
  Undo,
  Redo,
  Check,
  X,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { safeHrefUrl, safeImageUrl } from '../lib/htmlSanitizer';
import { uploadImage } from '../lib/r2Media';
import { resolveFirebaseMediaUrl } from '../lib/r2Media';

interface RichTextEditorProps {
  content: string;
  onChange: (content: string) => void;
  placeholder?: string;
  openMediaGallery?: (callback: (urls: string[]) => void, multiSelect?: boolean) => void;
}

const MenuButton = ({
  onClick,
  active,
  disabled,
  children,
  title,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  title?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={cn(
      'p-2 rounded-[8px] transition-all cursor-pointer disabled:opacity-40',
      active ? 'bg-orange-100 text-primary' : 'text-gray-500 hover:bg-gray-100'
    )}
  >
    {children}
  </button>
);

export default function RichTextEditor({
  content,
  onChange,
  placeholder,
  openMediaGallery,
}: RichTextEditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showImageUrlInput, setShowImageUrlInput] = useState(false);
  const [imageUrlDraft, setImageUrlDraft] = useState('');
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrlDraft, setLinkUrlDraft] = useState('');

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3],
        },
        link: false,
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: 'text-primary underline font-bold',
        },
      }),
      Image.configure({
        allowBase64: true,
        HTMLAttributes: {
          class: 'rounded-[10px] shadow-md max-w-full h-auto my-6',
        },
      }),
      Placeholder.configure({
        placeholder: placeholder || 'Start writing your story...',
      }),
    ],
    content,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
    editorProps: {
      attributes: {
        class:
          'prose prose-orange max-w-none focus:outline-none min-h-[360px] p-4 text-gray-700 leading-relaxed',
      },
    },
  });

  // Update editor content when prop changes (e.g. from AI generation or opening a different post)
  useEffect(() => {
    if (editor && content !== editor.getHTML()) {
      editor.commands.setContent(content);
    }
  }, [content, editor]);

  if (!editor) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingImage(true);
    setUploadError(null);
    try {
      const uploadedUrl = await uploadImage(file, 'general');
      const renderableUrl = (await resolveFirebaseMediaUrl(uploadedUrl)) || uploadedUrl;
      editor.chain().focus().setImage({ src: renderableUrl, alt: file.name }).run();
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to upload image.');
    } finally {
      setIsUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleInsertImageUrl = async () => {
    const trimmed = imageUrlDraft.trim();
    if (!trimmed) return;
    const resolved = (await resolveFirebaseMediaUrl(trimmed)) || trimmed;
    const safeSrc = safeImageUrl(resolved);
    if (!safeSrc) {
      setUploadError('Please enter a valid http(s) or site-relative image URL.');
      return;
    }
    setUploadError(null);
    editor.chain().focus().setImage({ src: safeSrc }).run();
    setImageUrlDraft('');
    setShowImageUrlInput(false);
  };

  const toggleLinkInput = () => {
    const previousUrl = editor.getAttributes('link').href || '';
    setLinkUrlDraft(previousUrl);
    setShowLinkInput((prev) => !prev);
    setShowImageUrlInput(false);
  };

  const handleApplyLink = () => {
    const trimmed = linkUrlDraft.trim();
    if (trimmed === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const safeHref = safeHrefUrl(trimmed);
      if (!safeHref) {
        setUploadError('Links must start with https://, http://, mailto:, tel:, or /.');
        return;
      }
      setUploadError(null);
      editor.chain().focus().extendMarkRange('link').setLink({ href: safeHref }).run();
    }
    setShowLinkInput(false);
  };

  return (
    <div className="border border-gray-200 rounded-[10px] overflow-hidden bg-white focus-within:border-primary transition-all">
      {/* Hidden File Input for Direct Image Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 p-2 bg-gray-50 border-b border-gray-100">
        <MenuButton
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          active={editor.isActive('heading', { level: 1 })}
          title="Heading 1"
        >
          <Heading1 size={18} />
        </MenuButton>
        <MenuButton
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          active={editor.isActive('heading', { level: 2 })}
          title="Heading 2"
        >
          <Heading2 size={18} />
        </MenuButton>
        <MenuButton
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          active={editor.isActive('heading', { level: 3 })}
          title="Heading 3"
        >
          <Heading3 size={18} />
        </MenuButton>

        <div className="w-[1px] h-6 bg-gray-200 mx-1" />

        <MenuButton
          onClick={() => editor.chain().focus().toggleBold().run()}
          active={editor.isActive('bold')}
          title="Bold"
        >
          <Bold size={18} />
        </MenuButton>
        <MenuButton
          onClick={() => editor.chain().focus().toggleItalic().run()}
          active={editor.isActive('italic')}
          title="Italic"
        >
          <Italic size={18} />
        </MenuButton>

        <div className="w-[1px] h-6 bg-gray-200 mx-1" />

        <MenuButton
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          active={editor.isActive('bulletList')}
          title="Bullet List"
        >
          <List size={18} />
        </MenuButton>
        <MenuButton
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          active={editor.isActive('orderedList')}
          title="Ordered List"
        >
          <ListOrdered size={18} />
        </MenuButton>
        <MenuButton
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          active={editor.isActive('blockquote')}
          title="Blockquote"
        >
          <Quote size={18} />
        </MenuButton>

        <div className="w-[1px] h-6 bg-gray-200 mx-1" />

        <MenuButton
          onClick={toggleLinkInput}
          active={editor.isActive('link') || showLinkInput}
          title="Insert or Edit Link"
        >
          <LinkIcon size={18} />
        </MenuButton>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploadingImage}
          title="Upload Image from Device"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-xs font-semibold bg-white border border-gray-200 text-gray-700 hover:border-primary hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
        >
          {isUploadingImage ? (
            <>
              <Loader2 size={15} className="animate-spin text-primary" />
              <span>Uploading...</span>
            </>
          ) : (
            <>
              <Upload size={15} />
              <span>Upload Image</span>
            </>
          )}
        </button>

        {openMediaGallery && (
          <button
            type="button"
            onClick={() =>
              openMediaGallery(async (urls) => {
                if (!urls[0]) return;
                const resolved = (await resolveFirebaseMediaUrl(urls[0])) || urls[0];
                editor.chain().focus().setImage({ src: resolved }).run();
              }, false)
            }
            title="Choose Image from Media Library"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-xs font-semibold bg-white border border-gray-200 text-gray-700 hover:border-primary hover:text-primary transition-colors cursor-pointer"
          >
            <ImageIcon size={15} />
            <span>Gallery</span>
          </button>
        )}

        <MenuButton
          onClick={() => {
            setShowImageUrlInput((prev) => !prev);
            setShowLinkInput(false);
          }}
          active={showImageUrlInput}
          title="Insert Image by URL"
        >
          <ImageIcon size={18} />
        </MenuButton>

        <div className="w-[1px] h-6 bg-gray-200 mx-1" />

        <MenuButton
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
          title="Undo"
        >
          <Undo size={18} />
        </MenuButton>
        <MenuButton
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
          title="Redo"
        >
          <Redo size={18} />
        </MenuButton>
      </div>

      {/* Inline Image URL Bar (replaces blocked window.prompt) */}
      {showImageUrlInput && (
        <div className="flex items-center gap-2 px-3 py-2 bg-gray-50/80 border-b border-gray-100">
          <input
            type="url"
            value={imageUrlDraft}
            onChange={(e) => setImageUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleInsertImageUrl();
              }
            }}
            placeholder="Paste image URL (https://...)"
            className="flex-1 rounded-[8px] border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium focus:border-primary outline-none"
          />
          <button
            type="button"
            onClick={() => void handleInsertImageUrl()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-primary text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            <Check size={14} /> Insert
          </button>
          <button
            type="button"
            onClick={() => setShowImageUrlInput(false)}
            className="p-1.5 rounded-[8px] text-gray-400 hover:text-gray-700 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Inline Link URL Bar (replaces blocked window.prompt) */}
      {showLinkInput && (
        <div className="flex items-center gap-2 px-3 py-2 bg-gray-50/80 border-b border-gray-100">
          <input
            type="url"
            value={linkUrlDraft}
            onChange={(e) => setLinkUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyLink();
              }
            }}
            placeholder="Paste link URL (https://... or leave empty to remove)"
            className="flex-1 rounded-[8px] border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium focus:border-primary outline-none"
          />
          <button
            type="button"
            onClick={handleApplyLink}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-primary text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            <Check size={14} /> Apply
          </button>
          <button
            type="button"
            onClick={() => setShowLinkInput(false)}
            className="p-1.5 rounded-[8px] text-gray-400 hover:text-gray-700 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {uploadError && (
        <div className="px-3 py-2 bg-red-50 border-b border-red-100 text-xs font-medium text-red-700 flex items-center justify-between">
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="text-red-500 hover:text-red-800"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <EditorContent editor={editor} className="bg-white" />
    </div>
  );
}
