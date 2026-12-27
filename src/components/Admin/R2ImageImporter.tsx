import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clipboard,
  Cloud,
  CloudUpload,
  Database,
  FileJson,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import { auth } from '../../lib/convexAuth';

interface ImporterStatus {
  d1Configured: boolean;
  cloudinaryConfigured: boolean;
  cloudName: string | null;
  defaultFolder: string;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  migratableCollections: string[];
}

type ImportSourceKind =
  | 'old_cloudinary'
  | 'r2_media'
  | 'firebase_storage'
  | 'internal_upload_ref'
  | 'external_url';

interface ScanItem {
  url: string;
  kind: ImportSourceKind;
  sourceCloudName?: string;
  occurrences: number;
  collections: string[];
  sampleDocIds: string[];
}

interface ScanResult {
  targetCloudName: string | null;
  targetFolder: string;
  totalDocsScanned: number;
  docsWithMigratableImages: number;
  alreadyOnTargetCloudinary: number;
  toursWithNoImages: number;
  detectedOldCloudNames: Array<{ cloudName: string; count: number }>;
  countsByKind: Record<ImportSourceKind, number>;
  collectionBreakdown: Array<{
    collection: string;
    totalDocs: number;
    docsWithImages: number;
    uniqueImages: number;
  }>;
  items: ScanItem[];
}

interface TransferLogEntry {
  sourceUrl: string;
  cloudinaryUrl?: string;
  status: 'transferred' | 'skipped_already_target' | 'failed';
  error?: string;
  sourceCloudName?: string;
}

interface RewriteSummary {
  docsChecked: number;
  docsUpdated: number;
  totalReplacements: number;
  dryRun: boolean;
}

interface JsonImportItem {
  id?: string;
  fileName?: string;
  mimeType?: string;
  dataUrl?: string;
  base64?: string;
  url?: string;
  secure_url?: string;
  originalRefs?: string[];
}

async function adminApiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Request failed (${res.status})`);
  }
  return data as T;
}

function extractUrlsFromPastedText(raw: string): string[] {
  const matches = raw.match(/https:\/\/[^\s"'<>\\`)\]]+/gi) || [];
  const unique = new Set<string>();
  for (const m of matches) {
    const cleaned = m.replace(/[.,;:'")\]}]+$/, '').trim();
    if (cleaned.length > 10 && cleaned.length <= 2048) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique);
}

function parseJsonExportForImport(raw: any): JsonImportItem[] {
  const items: JsonImportItem[] = [];
  const seenUrls = new Set<string>();

  const pushRecord = (obj: any, fallbackIdx: number) => {
    if (!obj || typeof obj !== 'object') return;
    const dataUrl = typeof obj.dataUrl === 'string' && obj.dataUrl.startsWith('data:image/') ? obj.dataUrl : undefined;
    const base64 = typeof obj.base64 === 'string' && obj.base64.length > 40 ? obj.base64 : undefined;
    const secureUrl =
      typeof obj.secure_url === 'string' && obj.secure_url.startsWith('https://')
        ? obj.secure_url.trim()
        : undefined;
    const url =
      typeof obj.url === 'string' && obj.url.startsWith('https://') ? obj.url.trim() : undefined;

    if (dataUrl || base64) {
      items.push({
        id: typeof obj.id === 'string' ? obj.id : `upload_${fallbackIdx}`,
        fileName: typeof obj.name === 'string' ? obj.name : typeof obj.fileName === 'string' ? obj.fileName : undefined,
        mimeType: typeof obj.contentType === 'string' ? obj.contentType : typeof obj.mimetype === 'string' ? obj.mimetype : undefined,
        dataUrl,
        base64,
      });
      return;
    }

    const remote = secureUrl || url;
    if (remote && !seenUrls.has(remote)) {
      seenUrls.add(remote);
      items.push({
        id: typeof obj.public_id === 'string' ? obj.public_id : typeof obj.id === 'string' ? obj.id : `img_${fallbackIdx}`,
        fileName: typeof obj.filename === 'string' ? obj.filename : typeof obj.name === 'string' ? obj.name : undefined,
        secure_url: secureUrl,
        url,
      });
    }
  };

  // 1. Direct array of upload/resource objects
  if (Array.isArray(raw)) {
    raw.forEach((entry, idx) => pushRecord(entry, idx + 1));
  } else if (raw && typeof raw === 'object') {
    // 2. Cloudinary resources export (`{ resources: [...] }`)
    if (Array.isArray(raw.resources)) {
      raw.resources.forEach((entry: any, idx: number) => pushRecord(entry, idx + 1));
    }
    // 3. Site backup JSON (`{ data: { uploads: [...], tours: [...] } }`)
    if (raw.data && typeof raw.data === 'object') {
      if (Array.isArray(raw.data.uploads)) {
        raw.data.uploads.forEach((entry: any, idx: number) => pushRecord(entry, idx + 1));
      }
      // Also extract any res.cloudinary.com or image URLs embedded in tours/posts/settings inside backup JSON
      const serialized = JSON.stringify(raw.data);
      const cloudinaryMatches =
        serialized.match(/https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/[^\s"'<>\\`)\]]+/gi) || [];
      cloudinaryMatches.forEach((m, idx) => {
        const clean = m.replace(/[.,;:'")\]}]+$/, '').trim();
        if (!seenUrls.has(clean)) {
          seenUrls.add(clean);
          items.push({ id: `backup_cloud_${idx + 1}`, secure_url: clean });
        }
      });
    }
    // 4. Direct `{ uploads: [...] }` or `{ items: [...] }`
    if (Array.isArray(raw.uploads)) {
      raw.uploads.forEach((entry: any, idx: number) => pushRecord(entry, idx + 1));
    }
    if (Array.isArray(raw.items)) {
      raw.items.forEach((entry: any, idx: number) => pushRecord(entry, idx + 1));
    }
  }

  return items;
}

const KIND_LABELS: Record<ImportSourceKind, string> = {
  old_cloudinary: 'Old Cloudinary',
  r2_media: 'Cloudflare R2',
  firebase_storage: 'Firebase Storage',
  internal_upload_ref: 'Legacy Upload Ref',
  external_url: 'External HTTPS',
};

export const R2ImageImporter: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'scan' | 'paste' | 'json'>('scan');

  // Connection status
  const [status, setStatus] = useState<ImporterStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingConn, setTestingConn] = useState(false);

  // Target settings
  const [targetFolder, setTargetFolder] = useState('balitrava');
  const [oldSiteOrigin, setOldSiteOrigin] = useState('');
  const [showAdvancedSource, setShowAdvancedSource] = useState(false);

  // Tab 1: Auto-Scan D1 state
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<string>('all');

  // Tab 2: Bulk Paste state
  const [pasteInput, setPasteInput] = useState('');
  const pastedUrls = useMemo(() => extractUrlsFromPastedText(pasteInput), [pasteInput]);

  // Tab 3: JSON Export Upload state
  const [jsonFileName, setJsonFileName] = useState('');
  const [jsonItems, setJsonItems] = useState<JsonImportItem[]>([]);
  const [jsonParseError, setJsonParseError] = useState<string | null>(null);

  // Migration execution state
  const [isMigrating, setIsMigrating] = useState(false);
  const [isRewriting, setIsRewriting] = useState(false);
  const [progress, setProgress] = useState({ total: 0, processed: 0, transferred: 0, failed: 0 });
  const [urlMap, setUrlMap] = useState<Record<string, string>>({});
  const [transferLogs, setTransferLogs] = useState<TransferLogEntry[]>([]);
  const [rewriteSummary, setRewriteSummary] = useState<RewriteSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedMap, setCopiedMap] = useState(false);
  const abortRef = useRef(false);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const data = await adminApiFetch<ImporterStatus>('/api/admin/cloudinary-migration/status');
      setStatus(data);
      if (data.defaultFolder) {
        setTargetFolder(data.defaultFolder);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Could not load Cloudinary importer status.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult(null);
    setActionError(null);
    try {
      const res = await adminApiFetch<{ ok: boolean; message: string }>(
        '/api/admin/cloudinary-migration/test',
        { method: 'POST', body: '{}' }
      );
      setTestResult(res);
      await loadStatus();
    } catch (err: any) {
      setTestResult({ ok: false, message: err?.message || 'Connection test failed.' });
    } finally {
      setTestingConn(false);
    }
  };

  const handleScanDatabase = async () => {
    setScanning(true);
    setScanError(null);
    setActionError(null);
    setRewriteSummary(null);
    try {
      const result = await adminApiFetch<ScanResult>('/api/admin/cloudinary-migration/scan');
      setScanResult(result);
      setSelectedSourceFilter('all');
    } catch (err: any) {
      setScanError(err?.message || 'Failed to scan Cloudflare D1 database.');
    } finally {
      setScanning(false);
    }
  };

  const filteredScanItems = useMemo(() => {
    if (!scanResult) return [];
    if (selectedSourceFilter === 'all') return scanResult.items;
    if (selectedSourceFilter.startsWith('cloud:')) {
      const target = selectedSourceFilter.slice('cloud:'.length).toLowerCase();
      return scanResult.items.filter(
        (item) => item.kind === 'old_cloudinary' && item.sourceCloudName?.toLowerCase() === target
      );
    }
    return scanResult.items.filter((item) => item.kind === selectedSourceFilter);
  }, [scanResult, selectedSourceFilter]);

  const runRewriteInD1 = async (mappingToApply: Record<string, string>) => {
    const count = Object.keys(mappingToApply).length;
    if (count === 0) {
      setActionError('No imported image mappings are ready to write to D1 yet.');
      return;
    }
    setIsRewriting(true);
    setActionError(null);
    try {
      const res = await adminApiFetch<RewriteSummary>('/api/admin/cloudinary-migration/rewrite', {
        method: 'POST',
        body: JSON.stringify({ urlMap: mappingToApply }),
      });
      setRewriteSummary(res);
      if (scanResult) {
        void handleScanDatabase();
      }
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update image URLs in Cloudflare D1.');
    } finally {
      setIsRewriting(false);
    }
  };

  const runUrlBatchImport = async (urlsToImport: string[], autoRewriteD1: boolean) => {
    if (!status?.cloudinaryConfigured) {
      setActionError(
        'Configure your new Cloudinary account secrets (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) before importing.'
      );
      return;
    }
    const cleanList = Array.from(new Set(urlsToImport.map((u) => u.trim()).filter(Boolean)));
    if (cleanList.length === 0) {
      setActionError('No image URLs selected for import.');
      return;
    }

    abortRef.current = false;
    setIsMigrating(true);
    setActionError(null);
    setRewriteSummary(null);
    setTransferLogs([]);
    setProgress({ total: cleanList.length, processed: 0, transferred: 0, failed: 0 });

    const accumulatedMap: Record<string, string> = { ...urlMap };
    let processed = 0;
    let transferred = 0;
    let failed = 0;

    const BATCH_SIZE = 5;
    try {
      for (let i = 0; i < cleanList.length; i += BATCH_SIZE) {
        if (abortRef.current) break;
        const batch = cleanList.slice(i, i + BATCH_SIZE);
        const res = await adminApiFetch<{
          results: TransferLogEntry[];
          urlMap: Record<string, string>;
          transferred: number;
          failed: number;
        }>('/api/admin/cloudinary-migration/transfer', {
          method: 'POST',
          body: JSON.stringify({
            urls: batch,
            folder: targetFolder.trim() || 'balitrava',
            oldSiteOrigin: oldSiteOrigin.trim() || undefined,
          }),
        });

        processed += batch.length;
        transferred += res.transferred || 0;
        failed += res.failed || 0;
        Object.assign(accumulatedMap, res.urlMap || {});
        setUrlMap({ ...accumulatedMap });
        setTransferLogs((prev) => [...(res.results || []), ...prev]);
        setProgress({ total: cleanList.length, processed, transferred, failed });
      }

      if (autoRewriteD1 && Object.keys(accumulatedMap).length > 0 && !abortRef.current) {
        await runRewriteInD1(accumulatedMap);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Batch import interrupted.');
    } finally {
      setIsMigrating(false);
    }
  };

  const handleJsonFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setJsonFileName(file.name);
    setJsonParseError(null);
    setJsonItems([]);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const extracted = parseJsonExportForImport(parsed);
      if (extracted.length === 0) {
        setJsonParseError(
          'No importable image entries were found in this JSON file. Expected Cloudinary resources (secure_url/url), site backup JSON, or uploads records (dataUrl/base64).'
        );
      } else {
        setJsonItems(extracted);
      }
    } catch (err: any) {
      setJsonParseError(`Invalid JSON file: ${err?.message || 'Could not parse.'}`);
    }
  };

  const runJsonBatchImport = async (autoRewriteD1: boolean) => {
    if (!status?.cloudinaryConfigured) {
      setActionError('Configure your new Cloudinary credentials before importing JSON assets.');
      return;
    }
    if (jsonItems.length === 0) return;

    abortRef.current = false;
    setIsMigrating(true);
    setActionError(null);
    setRewriteSummary(null);
    setTransferLogs([]);
    setProgress({ total: jsonItems.length, processed: 0, transferred: 0, failed: 0 });

    const accumulatedMap: Record<string, string> = { ...urlMap };
    let processed = 0;
    let transferred = 0;
    let failed = 0;

    const BATCH_SIZE = 5;
    try {
      for (let i = 0; i < jsonItems.length; i += BATCH_SIZE) {
        if (abortRef.current) break;
        const batch = jsonItems.slice(i, i + BATCH_SIZE);
        const res = await adminApiFetch<{
          results: Array<{
            id: string;
            sourceRef: string;
            cloudinaryUrl?: string;
            status: 'imported' | 'failed';
            error?: string;
          }>;
          urlMap: Record<string, string>;
          imported: number;
          failed: number;
        }>('/api/admin/cloudinary-migration/import-json-batch', {
          method: 'POST',
          body: JSON.stringify({
            items: batch,
            folder: targetFolder.trim() || 'balitrava',
          }),
        });

        processed += batch.length;
        transferred += res.imported || 0;
        failed += res.failed || 0;
        Object.assign(accumulatedMap, res.urlMap || {});
        setUrlMap({ ...accumulatedMap });
        const mappedLogs: TransferLogEntry[] = (res.results || []).map((r) => ({
          sourceUrl: r.sourceRef,
          cloudinaryUrl: r.cloudinaryUrl,
          status: r.status === 'imported' ? 'transferred' : 'failed',
          error: r.error,
        }));
        setTransferLogs((prev) => [...mappedLogs, ...prev]);
        setProgress({ total: jsonItems.length, processed, transferred, failed });
      }

      if (autoRewriteD1 && Object.keys(accumulatedMap).length > 0 && !abortRef.current) {
        await runRewriteInD1(accumulatedMap);
      }
    } catch (err: any) {
      setActionError(err?.message || 'JSON batch import failed.');
    } finally {
      setIsMigrating(false);
    }
  };

  const handleCopyUrlMap = () => {
    if (Object.keys(urlMap).length === 0) return;
    navigator.clipboard.writeText(JSON.stringify(urlMap, null, 2));
    setCopiedMap(true);
    setTimeout(() => setCopiedMap(false), 2000);
  };

  const mappedCount = Object.keys(urlMap).length;
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
                <CloudUpload className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Cloudinary Account Image Importer
                </h2>
                <p className="text-sm text-slate-500">
                  Migrate photos from your old Cloudinary account (or legacy R2 / Firebase URLs) into your new Cloudinary account and rewrite links across Cloudflare D1 SQLite.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testingConn || statusLoading}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {testingConn ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              )}
              Test Cloudinary Connection
            </button>
            <button
              type="button"
              onClick={handleScanDatabase}
              disabled={scanning || isMigrating}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Scan D1 Database
            </button>
          </div>
        </div>

        {/* Target Connection Summary */}
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>Database Backend</span>
              <Database className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              {statusLoading ? (
                <span className="text-sm text-slate-400">Checking...</span>
              ) : status?.d1Configured ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span className="text-sm font-bold text-slate-900">Cloudflare D1 SQLite Ready</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  <span className="text-sm font-bold text-amber-800">D1 Binding Missing</span>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>New Cloudinary Account</span>
              <Cloud className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              {statusLoading ? (
                <span className="text-sm text-slate-400">Checking...</span>
              ) : status?.cloudinaryConfigured ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span className="font-mono text-sm font-bold text-slate-900">
                    {status.cloudName}
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-rose-500" />
                  <span className="text-sm font-bold text-rose-700">Credentials Not Set</span>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>Target Cloudinary Folder</span>
              <FolderOpen className="h-4 w-4 text-slate-400" />
            </div>
            <input
              type="text"
              value={targetFolder}
              onChange={(e) => setTargetFolder(e.target.value)}
              placeholder="balitrava"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-mono text-slate-800 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Connection Test Banner */}
        {testResult && (
          <div
            className={`mt-4 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              testResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}

        {/* Setup Guide when Cloudinary credentials aren't configured yet */}
        {!statusLoading && status && !status.cloudinaryConfigured && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="space-y-2">
                <p className="font-semibold">
                  Connect your new Cloudinary account to enable uploads and migration
                </p>
                <p className="text-xs text-amber-800">
                  Add your new Cloudinary credentials as server-side secrets (never exposed to browsers):
                </p>
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs text-emerald-300">
{`# Cloudflare Workers / Pages Secrets
npx wrangler secret put CLOUDINARY_CLOUD_NAME
npx wrangler secret put CLOUDINARY_API_KEY
npx wrangler secret put CLOUDINARY_API_SECRET

# Or in your local .env file for development:
CLOUDINARY_CLOUD_NAME=your_new_cloud_name
CLOUDINARY_API_KEY=your_new_api_key
CLOUDINARY_API_SECRET=your_new_api_secret
CLOUDINARY_UPLOAD_FOLDER=balitrava`}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mode Tabs */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap border-b border-slate-200 px-4 pt-3">
          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className={`mr-2 inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition ${
              activeTab === 'scan'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Database className="h-4 w-4" />
            Auto-Scan D1 Database
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className={`mr-2 inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition ${
              activeTab === 'paste'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Link2 className="h-4 w-4" />
            Bulk Paste URLs / Tour JSON
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('json')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition ${
              activeTab === 'json'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileJson className="h-4 w-4" />
            Upload JSON Export
          </button>
        </div>

        <div className="p-6">
          {/* TAB 1: Auto-Scan D1 */}
          {activeTab === 'scan' && (
            <div className="space-y-5">
              {scanError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                  {scanError}
                </div>
              )}

              {!scanResult ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-slate-900">
                    Detect Old Cloudinary Account Images Automatically
                  </h3>
                  <p className="mt-1 max-w-lg text-sm text-slate-500">
                    Click <strong>Scan D1 Database</strong> to find every photo still pointing to your old Cloudinary account (or legacy R2 / Firebase links) across tours, blog posts, galleries, settings, and guides.
                  </p>
                  <button
                    type="button"
                    onClick={handleScanDatabase}
                    disabled={scanning}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    Scan D1 Database Now
                  </button>
                </div>
              ) : (
                <>
                  {/* Scan Summary Cards */}
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Old Cloudinary Images
                      </p>
                      <p className="mt-1 text-2xl font-bold text-amber-600">
                        {scanResult.countsByKind.old_cloudinary}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {scanResult.detectedOldCloudNames.length > 0
                          ? scanResult.detectedOldCloudNames.map((c) => c.cloudName).join(', ')
                          : 'None detected'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Other Legacy Images
                      </p>
                      <p className="mt-1 text-2xl font-bold text-slate-900">
                        {scanResult.countsByKind.r2_media +
                          scanResult.countsByKind.firebase_storage +
                          scanResult.countsByKind.internal_upload_ref}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        R2: {scanResult.countsByKind.r2_media} · Firebase: {scanResult.countsByKind.firebase_storage}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Already on New Cloud
                      </p>
                      <p className="mt-1 text-2xl font-bold text-emerald-600">
                        {scanResult.alreadyOnTargetCloudinary}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {scanResult.targetCloudName || 'Target not set'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        D1 Docs Scanned
                      </p>
                      <p className="mt-1 text-2xl font-bold text-slate-900">
                        {scanResult.totalDocsScanned}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {scanResult.docsWithMigratableImages} docs need URL updates
                      </p>
                    </div>
                  </div>

                  {/* Source Filter Chips */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedSourceFilter('all')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        selectedSourceFilter === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      All Migratable ({scanResult.items.length})
                    </button>
                    {scanResult.detectedOldCloudNames.map((entry) => (
                      <button
                        key={entry.cloudName}
                        type="button"
                        onClick={() => setSelectedSourceFilter(`cloud:${entry.cloudName}`)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          selectedSourceFilter === `cloud:${entry.cloudName}`
                            ? 'bg-amber-600 text-white'
                            : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        Old Cloudinary: {entry.cloudName} ({entry.count})
                      </button>
                    ))}
                    {scanResult.countsByKind.r2_media > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedSourceFilter('r2_media')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          selectedSourceFilter === 'r2_media'
                            ? 'bg-sky-600 text-white'
                            : 'bg-sky-50 text-sky-800 hover:bg-sky-100'
                        }`}
                      >
                        Cloudflare R2 ({scanResult.countsByKind.r2_media})
                      </button>
                    )}
                    {scanResult.countsByKind.firebase_storage > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedSourceFilter('firebase_storage')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          selectedSourceFilter === 'firebase_storage'
                            ? 'bg-orange-600 text-white'
                            : 'bg-orange-50 text-orange-800 hover:bg-orange-100'
                        }`}
                      >
                        Firebase Storage ({scanResult.countsByKind.firebase_storage})
                      </button>
                    )}
                  </div>

                  {/* Optional Legacy Origin (for relative /api/media/ or /api/uploads/) */}
                  {(scanResult.countsByKind.r2_media > 0 ||
                    scanResult.countsByKind.internal_upload_ref > 0) && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedSource((v) => !v)}
                        className="text-xs font-semibold text-slate-700 underline"
                      >
                        {showAdvancedSource ? 'Hide' : 'Configure'} Legacy Site Origin (only needed for relative /api/media/ or /api/uploads/ paths)
                      </button>
                      {showAdvancedSource && (
                        <div className="mt-3">
                          <label className="block text-xs font-semibold text-slate-600">
                            Previous Website Domain (HTTPS)
                          </label>
                          <input
                            type="url"
                            value={oldSiteOrigin}
                            onChange={(e) => setOldSiteOrigin(e.target.value)}
                            placeholder="https://old-domain.com"
                            className="mt-1 w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Primary Action Bar */}
                  {filteredScanItems.length === 0 ? (
                    <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                      <span>
                        All scanned images in this filter are already hosted on your target Cloudinary account!
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <div className="text-sm text-slate-700">
                          Ready to import <strong>{filteredScanItems.length}</strong> unique images into{' '}
                          <span className="font-mono font-semibold text-emerald-700">
                            {status?.cloudName || 'new-cloudinary'}
                          </span>
                          {' '}and rewrite matching links in D1.
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {isMigrating ? (
                            <button
                              type="button"
                              onClick={() => {
                                abortRef.current = true;
                              }}
                              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
                            >
                              <PauseCircle className="h-4 w-4" />
                              Stop After Current Batch
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                runUrlBatchImport(
                                  filteredScanItems.map((i) => i.url),
                                  true
                                )
                              }
                              disabled={!status?.cloudinaryConfigured || isRewriting}
                              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <Play className="h-4 w-4" />
                              Import to New Cloudinary & Update D1
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Preview List of Discovered Images */}
                      <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 bg-slate-100 text-slate-600">
                            <tr>
                              <th className="px-3 py-2.5 font-semibold">Source</th>
                              <th className="px-3 py-2.5 font-semibold">Image URL</th>
                              <th className="px-3 py-2.5 font-semibold">Collections</th>
                              <th className="px-3 py-2.5 text-right font-semibold">Refs</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredScanItems.slice(0, 100).map((item) => (
                              <tr key={item.url} className="hover:bg-slate-50">
                                <td className="whitespace-nowrap px-3 py-2">
                                  <span className="inline-block rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                                    {item.sourceCloudName
                                      ? `Old: ${item.sourceCloudName}`
                                      : KIND_LABELS[item.kind]}
                                  </span>
                                </td>
                                <td className="max-w-md truncate px-3 py-2 font-mono text-slate-600">
                                  {item.url}
                                </td>
                                <td className="px-3 py-2 text-slate-500">
                                  {item.collections.join(', ')}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold text-slate-700">
                                  {item.occurrences}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {filteredScanItems.length > 100 && (
                          <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs text-slate-500">
                            Showing first 100 of {filteredScanItems.length} images. All {filteredScanItems.length} will be imported.
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 2: Bulk Paste URLs / Tour JSON */}
          {activeTab === 'paste' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Paste old Cloudinary URLs (one per line), a list of public HTTPS photo links, or an entire Tour JSON payload. Every detected image will be downloaded, verified, uploaded to your new Cloudinary account, and optionally rewritten in D1.
              </p>
              <textarea
                rows={7}
                value={pasteInput}
                onChange={(e) => setPasteInput(e.target.value)}
                placeholder={'https://res.cloudinary.com/old-account/image/upload/v12345/bali/mount-batur.jpg\nhttps://res.cloudinary.com/old-account/image/upload/v12345/bali/ubud-swing.jpg'}
                className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-slate-600">
                  Detected <strong>{pastedUrls.length}</strong> unique HTTPS image URLs
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={pastedUrls.length === 0 || isMigrating || !status?.cloudinaryConfigured}
                    onClick={() => runUrlBatchImport(pastedUrls, false)}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <CloudUpload className="h-4 w-4" />
                    Import to Cloudinary Only
                  </button>
                  <button
                    type="button"
                    disabled={pastedUrls.length === 0 || isMigrating || !status?.cloudinaryConfigured}
                    onClick={() => runUrlBatchImport(pastedUrls, true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Play className="h-4 w-4" />
                    Import & Rewrite Matching URLs in D1
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Upload JSON Export */}
          {activeTab === 'json' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Upload a Cloudinary Media Library JSON export (<code>resources</code> with <code>secure_url</code>), a site backup JSON, or a legacy <code>uploads</code> JSON export to batch-import photos into your new Cloudinary account.
              </p>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-8 text-center transition hover:border-emerald-400 hover:bg-emerald-50/30">
                <Upload className="h-8 w-8 text-slate-400" />
                <span className="mt-2 text-sm font-semibold text-slate-800">
                  {jsonFileName ? `Selected: ${jsonFileName}` : 'Choose a .json export file'}
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  Supports Cloudinary JSON exports, site backups, and base64/dataUrl upload archives
                </span>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={handleJsonFileUpload}
                  className="hidden"
                />
              </label>

              {jsonParseError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
                  {jsonParseError}
                </div>
              )}

              {jsonItems.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <div className="text-sm text-emerald-900">
                    Found <strong>{jsonItems.length}</strong> importable image records in{' '}
                    <span className="font-mono">{jsonFileName}</span>.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isMigrating || !status?.cloudinaryConfigured}
                      onClick={() => runJsonBatchImport(false)}
                      className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                    >
                      <CloudUpload className="h-4 w-4" />
                      Import to Cloudinary Only
                    </button>
                    <button
                      type="button"
                      disabled={isMigrating || !status?.cloudinaryConfigured}
                      onClick={() => runJsonBatchImport(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Play className="h-4 w-4" />
                      Import & Rewrite Matching URLs in D1
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Live Progress, Rewrite Summary & Transfer Log */}
      {(isMigrating || progress.total > 0 || actionError || rewriteSummary || mappedCount > 0) && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {actionError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{actionError}</span>
            </div>
          )}

          {progress.total > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-slate-900">
                  {isMigrating
                    ? `Importing images to Cloudinary (${progress.processed} / ${progress.total})...`
                    : `Import batch finished (${progress.processed} / ${progress.total})`}
                </span>
                <span className="text-xs font-semibold text-slate-600">
                  Transferred: <span className="text-emerald-700">{progress.transferred}</span> · Failed:{' '}
                  <span className="text-rose-600">{progress.failed}</span>
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {rewriteSummary && (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>
                Updated <strong>{rewriteSummary.docsUpdated}</strong> D1 documents (
                <strong>{rewriteSummary.totalReplacements}</strong> image URL references rewritten out of{' '}
                {rewriteSummary.docsChecked} documents checked).
              </span>
            </div>
          )}

          {mappedCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <span className="text-xs font-semibold text-slate-600">
                {mappedCount} verified old → new Cloudinary URL mappings collected in this session
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyUrlMap}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Clipboard className="h-3.5 w-3.5" />
                  {copiedMap ? 'Copied Mapping JSON!' : 'Copy Mapping JSON'}
                </button>
                <button
                  type="button"
                  disabled={isRewriting || isMigrating}
                  onClick={() => runRewriteInD1(urlMap)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {isRewriting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Apply Mapping to D1 Database
                </button>
              </div>
            </div>
          )}

          {transferLogs.length > 0 && (
            <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold">Source URL</th>
                    <th className="px-3 py-2 font-semibold">New Cloudinary URL / Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transferLogs.map((log, idx) => (
                    <tr key={`${log.sourceUrl}-${idx}`}>
                      <td className="whitespace-nowrap px-3 py-2">
                        {log.status === 'transferred' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Imported
                          </span>
                        ) : log.status === 'skipped_already_target' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-700">
                            <ImageIcon className="h-3.5 w-3.5" /> Already on Target
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-600">
                            <XCircle className="h-3.5 w-3.5" /> Failed
                          </span>
                        )}
                      </td>
                      <td className="max-w-xs truncate px-3 py-2 font-mono text-slate-500">
                        {log.sourceUrl}
                      </td>
                      <td className="max-w-sm truncate px-3 py-2">
                        {log.cloudinaryUrl ? (
                          <a
                            href={log.cloudinaryUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-emerald-700 hover:underline"
                          >
                            <ArrowRight className="h-3 w-3 shrink-0" />
                            {log.cloudinaryUrl}
                          </a>
                        ) : (
                          <span className="text-rose-600">{log.error || 'Error'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
