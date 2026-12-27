import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  RefreshCw,
  Server,
  Sparkles,
  Terminal,
  Zap,
} from 'lucide-react';
import {
  AI_PROVIDER_MAP,
  normalizeAiProviderSettings,
  type AiProviderId,
  type AiProviderRuntimeStatus,
  type AiProviderSetting,
  type AiProvidersStatusResponse,
} from '../../lib/aiProviders';
import { auth } from '../../lib/convexAuth';
import { cn } from '../../lib/utils';

interface AiProvidersSettingsSectionProps {
  providers?: AiProviderSetting[];
  autoFallback?: boolean;
  onChange: (next: { aiProviders: AiProviderSetting[]; aiAutoFallback: boolean }) => void;
}

interface ProviderTestState {
  loading: boolean;
  ok?: boolean;
  latencyMs?: number;
  modelUsed?: string;
  error?: string;
}

export default function AiProvidersSettingsSection({
  providers,
  autoFallback = true,
  onChange,
}: AiProvidersSettingsSectionProps) {
  const normalized = useMemo(() => normalizeAiProviderSettings(providers), [providers]);

  const [runtimeMap, setRuntimeMap] = useState<Record<string, AiProviderRuntimeStatus>>({});
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [isWorkerRouteMissing, setIsWorkerRouteMissing] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState<string | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [testStates, setTestStates] = useState<Record<string, ProviderTestState>>({});

  const fetchServerStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    setIsWorkerRouteMissing(false);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      if (!token) {
        setLoadingStatus(false);
        return;
      }
      const res = await fetch('/api/ai/providers', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      const raw = await res.text();
      let data: AiProvidersStatusResponse | { error?: string } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Error(`Server returned HTTP ${res.status} while checking AI providers.`);
      }
      if (!res.ok) {
        if (res.status === 404) {
          setIsWorkerRouteMissing(true);
          setShowSetupGuide(true);
        }
        throw new Error((data as any)?.error || `Failed to load AI provider status (HTTP ${res.status}).`);
      }
      const typed = data as AiProvidersStatusResponse;
      const nextMap: Record<string, AiProviderRuntimeStatus> = {};
      for (const item of typed.providers || []) {
        nextMap[item.id] = item;
      }
      setRuntimeMap(nextMap);
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to verify server AI provider status.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    fetchServerStatus();
  }, [fetchServerStatus]);

  const emitChange = (nextProviders: AiProviderSetting[], nextAutoFallback = autoFallback) => {
    const reindexed = nextProviders.map((item, idx) => ({
      ...item,
      priority: idx + 1,
    }));
    onChange({
      aiProviders: reindexed,
      aiAutoFallback: nextAutoFallback,
    });
  };

  const toggleProvider = (id: AiProviderId) => {
    const next = normalized.map((item) =>
      item.id === id ? { ...item, enabled: !item.enabled } : item
    );
    emitChange(next);
  };

  const updateModel = (id: AiProviderId, model: string) => {
    const next = normalized.map((item) =>
      item.id === id ? { ...item, model } : item
    );
    emitChange(next);
  };

  const moveProvider = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= normalized.length) return;
    const next = [...normalized];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    emitChange(next);
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEnv(key);
      setTimeout(() => setCopiedEnv(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleTestProvider = async (item: AiProviderSetting) => {
    setTestStates((prev) => ({
      ...prev,
      [item.id]: { loading: true },
    }));

    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      if (!token) {
        throw new Error('Admin login session required to run a provider test.');
      }
      const res = await fetch('/api/ai/test-provider', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          providerId: item.id,
          model: item.model,
        }),
      });
      const raw = await res.text();
      let payload: any = {};
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = { ok: false, error: `Server returned HTTP ${res.status}.` };
      }

      if (!res.ok || !payload.ok) {
        setTestStates((prev) => ({
          ...prev,
          [item.id]: {
            loading: false,
            ok: false,
            latencyMs: payload.latencyMs,
            error: payload.error || `Connection failed (HTTP ${res.status}).`,
          },
        }));
        return;
      }

      setTestStates((prev) => ({
        ...prev,
        [item.id]: {
          loading: false,
          ok: true,
          latencyMs: payload.latencyMs,
          modelUsed: payload.modelUsed || item.model,
        },
      }));
    } catch (err: any) {
      setTestStates((prev) => ({
        ...prev,
        [item.id]: {
          loading: false,
          ok: false,
          error: err?.message || 'Test request failed.',
        },
      }));
    }
  };

  const configuredCount = normalized.filter((item) => runtimeMap[item.id]?.configured).length;
  const enabledCount = normalized.filter((item) => item.enabled).length;
  const activeChain = normalized.filter(
    (item) => item.enabled && runtimeMap[item.id]?.configured
  );

  return (
    <section className="bg-white rounded-xl border border-[#E6DDD0] overflow-hidden">
      {/* Section Header */}
      <div className="px-6 py-5 border-b border-[#EFE8DC] flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#FAF7F2]/60">
        <div className="flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-lg bg-[#163326] text-white flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-[#142018] tracking-tight">
              AI Providers & Multi-Provider Fallback
            </h3>
            <p className="text-xs text-[#5E6A62] mt-0.5 leading-relaxed max-w-2xl">
              Enable multiple AI providers and arrange their priority order. If your primary provider
              runs out of credits or fails, requests automatically fall back to the next active provider.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right tabular-nums mr-1">
            <p className="text-xs font-bold text-[#142018]">
              {configuredCount} / {normalized.length} ready
            </p>
            <p className="text-[11px] text-[#6B766E]">{enabledCount} enabled</p>
          </div>
          <button
            type="button"
            onClick={() => setShowSetupGuide((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD2C2] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#163326] transition-colors whitespace-nowrap"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Setup Guide
            {showSetupGuide ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={fetchServerStatus}
            disabled={loadingStatus}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD2C2] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#1E2E24] transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loadingStatus && 'animate-spin')} />
            Refresh Status
          </button>
        </div>
      </div>

      {/* Expandable Server Secret Setup Guide (Cloudflare Workers + AI Studio Secrets) */}
      {(showSetupGuide || configuredCount === 0) && (
        <div className="px-6 py-4 bg-[#F7F3EB] border-b border-[#E6DDD0] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#163326]">
                How to Connect Your AI Provider Keys (Server-Side)
              </h4>
              <p className="text-xs text-[#4C5850] mt-0.5">
                API keys are managed exclusively as server-side secrets so they are never exposed in browser traffic. Choose your environment below:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {/* Option 1: Cloudflare Dashboard */}
            <div className="bg-white rounded-lg border border-[#E6DDD0] p-3.5 space-y-1.5">
              <p className="font-bold text-[#142018]">1. Cloudflare Dashboard (Live Site)</p>
              <ol className="list-decimal list-inside text-[#5E6A62] space-y-1 leading-relaxed">
                <li>
                  Open <strong>Cloudflare → Workers &amp; Pages → baliadventours</strong>.
                </li>
                <li>
                  Go to <strong>Settings → Variables and Secrets → + Add</strong>.
                </li>
                <li>
                  Choose type <strong>Secret</strong>, name it <code className="font-mono text-[#163326]">GEMINI_API_KEY</code> (or <code className="font-mono text-[#163326]">OPENROUTER_API_KEY</code>), and click <strong>Deploy</strong>.
                </li>
              </ol>
            </div>

            {/* Option 2: Wrangler CLI */}
            <div className="bg-white rounded-lg border border-[#E6DDD0] p-3.5 space-y-2">
              <p className="font-bold text-[#142018]">2. Cloudflare Wrangler CLI</p>
              <p className="text-[#5E6A62] leading-relaxed">
                Run these commands from your project root to set your secret and deploy the latest Worker routes:
              </p>
              <div className="flex items-center justify-between gap-2 bg-[#FAF7F2] border border-[#E6DDD0] rounded px-2.5 py-1.5 font-mono text-[11px] text-[#163326]">
                <span className="truncate">npx wrangler secret put GEMINI_API_KEY</span>
                <button
                  type="button"
                  onClick={() => copyText('npx wrangler secret put GEMINI_API_KEY', 'cli-secret')}
                  className="shrink-0 text-[#4C5850] hover:text-[#142018]"
                  title="Copy Wrangler secret command"
                >
                  {copiedEnv === 'cli-secret' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 bg-[#FAF7F2] border border-[#E6DDD0] rounded px-2.5 py-1.5 font-mono text-[11px] text-[#163326]">
                <span className="truncate">npm run build &amp;&amp; npx wrangler deploy</span>
                <button
                  type="button"
                  onClick={() => copyText('npm run build && npx wrangler deploy', 'cli-deploy')}
                  className="shrink-0 text-[#4C5850] hover:text-[#142018]"
                  title="Copy build & deploy command"
                >
                  {copiedEnv === 'cli-deploy' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Option 3: AI Studio / Local .env */}
            <div className="bg-white rounded-lg border border-[#E6DDD0] p-3.5 space-y-1.5">
              <p className="font-bold text-[#142018]">3. AI Studio / Local Server</p>
              <p className="text-[#5E6A62] leading-relaxed">
                In Google AI Studio, open the <strong>Settings &gt; Secrets</strong> panel to attach or check your <code className="font-mono text-[#163326]">GEMINI_API_KEY</code>. For local development, add <code className="font-mono text-[#163326]">GEMINI_API_KEY=...</code> to your <code className="font-mono text-[#163326]">.env</code> file, then click <strong>Refresh Status</strong> above.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Auto-Fallback Routing Bar */}
      <div className="px-6 py-4 border-b border-[#EFE8DC] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoFallback}
            onChange={(e) => emitChange(normalized, e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-[#CFC4B2] accent-[#163326]"
          />
          <div>
            <span className="text-sm font-semibold text-[#142018]">
              Automatic Multi-Provider Fallback
            </span>
            <p className="text-xs text-[#6B766E]">
              Automatically try enabled providers in priority order (#1 → #2 → #3) on quota limits or errors.
            </p>
          </div>
        </label>

        <div className="text-xs text-[#4C5850] bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg px-3.5 py-2 flex items-center gap-2">
          <Zap className="h-3.5 w-3.5 text-[#B86B1E] shrink-0" />
          <span className="font-medium">
            {activeChain.length > 0
              ? `Active chain: ${activeChain
                  .map((p) => AI_PROVIDER_MAP[p.id].shortName)
                  .join(' → ')}`
              : 'No server provider keys detected yet'}
          </span>
        </div>
      </div>

      {statusError && (
        <div className="mx-6 mt-4 p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 space-y-1.5">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>{statusError}</span>
          </div>
          {isWorkerRouteMissing && (
            <p className="text-amber-800 pl-6 leading-relaxed">
              Your Cloudflare Worker code has been updated with the <code className="font-mono">/api/ai/providers</code> and <code className="font-mono">/api/ai/test-provider</code> endpoints. Deploy your latest Worker build (<code className="font-mono font-semibold">npm run build &amp;&amp; npx wrangler deploy</code>) and click <strong>Refresh Status</strong>.
            </p>
          )}
        </div>
      )}

      {/* Provider Priority List */}
      <div className="divide-y divide-[#EFE8DC]">
        {normalized.map((item, idx) => {
          const def = AI_PROVIDER_MAP[item.id];
          const runtime = runtimeMap[item.id];
          const isConfigured = Boolean(runtime?.configured);
          const test = testStates[item.id];
          const isPresetModel = def.recommendedModels.includes(item.model);
          const wranglerCmd = `npx wrangler secret put ${def.envVar}`;

          return (
            <div
              key={item.id}
              className={cn(
                'px-6 py-4 transition-colors',
                item.enabled ? 'bg-white' : 'bg-[#FAF7F2]/40'
              )}
            >
              <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                {/* Left: Priority + Toggle + Identity */}
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  {/* Reorder controls */}
                  <div className="flex flex-col items-center gap-0.5 pt-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveProvider(idx, -1)}
                      disabled={idx === 0}
                      title="Move priority up"
                      className="p-0.5 rounded text-[#6B766E] hover:text-[#142018] hover:bg-[#EFE8DC] disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <span className="text-[11px] font-bold text-[#4C5850] tabular-nums w-5 text-center">
                      #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => moveProvider(idx, 1)}
                      disabled={idx === normalized.length - 1}
                      title="Move priority down"
                      className="p-0.5 rounded text-[#6B766E] hover:text-[#142018] hover:bg-[#EFE8DC] disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Enable switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    aria-label={`Enable ${def.name}`}
                    onClick={() => toggleProvider(item.id)}
                    className={cn(
                      'mt-1 relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none',
                      item.enabled ? 'bg-[#163326]' : 'bg-[#D6CEC2]'
                    )}
                  >
                    <span
                      className={cn(
                        'pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform',
                        item.enabled ? 'translate-x-4' : 'translate-x-0'
                      )}
                    />
                  </button>

                  {/* Provider Title & Server Key Status */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="text-sm font-bold text-[#142018]">{def.name}</span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 text-[11px] font-semibold',
                          isConfigured ? 'text-emerald-700' : 'text-[#7A847D]'
                        )}
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            isConfigured ? 'bg-emerald-500' : 'bg-[#C8BEB0]'
                          )}
                        />
                        {isConfigured ? 'Ready on server' : 'Not configured on server'}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B766E] mt-0.5">{def.tagline}</p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-[11px] text-[#6B766E]">
                      <button
                        type="button"
                        onClick={() => copyText(def.envVar, def.envVar)}
                        className="inline-flex items-center gap-1 font-mono text-[#2C3C32] hover:text-[#163326] bg-[#F5F0E7] border border-[#E6DDD0] rounded px-1.5 py-0.5"
                        title={`Copy environment variable name ${def.envVar}`}
                      >
                        <span>{def.envVar}</span>
                        {copiedEnv === def.envVar ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3 opacity-60" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => copyText(wranglerCmd, `wrangler-${def.id}`)}
                        className="inline-flex items-center gap-1 font-mono text-[#2C3C32] hover:text-[#163326] bg-white border border-[#E6DDD0] rounded px-1.5 py-0.5"
                        title={`Copy Cloudflare Wrangler CLI command: ${wranglerCmd}`}
                      >
                        <Terminal className="h-3 w-3 opacity-70" />
                        <span>wrangler secret put</span>
                        {copiedEnv === `wrangler-${def.id}` ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3 opacity-60" />
                        )}
                      </button>

                      <a
                        href={def.docsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#163326] font-medium hover:underline"
                      >
                        Get API Key
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                </div>

                {/* Right: Model Selection & Test Button */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 lg:w-[400px] shrink-0">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <select
                      aria-label={`${def.name} model`}
                      value={isPresetModel ? item.model : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          updateModel(item.id, e.target.value);
                        }
                      }}
                      className="w-full rounded-lg border border-[#DCD2C2] bg-[#FAF7F2]/60 px-2.5 py-2 text-xs font-medium text-[#142018] focus:border-[#163326] focus:bg-white focus:outline-none"
                    >
                      {def.recommendedModels.map((modelId) => (
                        <option key={modelId} value={modelId}>
                          {modelId}
                        </option>
                      ))}
                      <option value="__custom__">Custom model ID...</option>
                    </select>

                    {(!isPresetModel || item.id === 'openrouter') && (
                      <input
                        type="text"
                        value={item.model}
                        onChange={(e) => updateModel(item.id, e.target.value)}
                        placeholder={def.defaultModel}
                        aria-label={`${def.name} custom model ID`}
                        className="w-full rounded-lg border border-[#DCD2C2] bg-white px-2.5 py-1.5 text-xs font-mono text-[#142018] focus:border-[#163326] focus:outline-none"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTestProvider(item)}
                    disabled={test?.loading || !isConfigured}
                    title={
                      isConfigured
                        ? `Test ${def.name} connection`
                        : `Set ${def.envVar} in Cloudflare Workers Secrets or AI Studio Secrets first`
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD2C2] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#142018] transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {test?.loading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Testing
                      </>
                    ) : (
                      'Test'
                    )}
                  </button>
                </div>
              </div>

              {/* Inline Test Result */}
              {test && !test.loading && (
                <div
                  className={cn(
                    'mt-2.5 lg:ml-[84px] text-xs flex items-center gap-1.5',
                    test.ok ? 'text-emerald-700' : 'text-red-700'
                  )}
                >
                  {test.ok ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="font-medium tabular-nums">
                        Connected ({test.modelUsed}) · {test.latencyMs}ms
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{test.error}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Deployment Setup Footer */}
      <div className="px-6 py-4 bg-[#FAF7F2]/80 border-t border-[#EFE8DC] flex items-start gap-3">
        <Server className="h-4 w-4 text-[#163326] shrink-0 mt-0.5" />
        <p className="text-xs text-[#5E6A62] leading-relaxed">
          <strong className="text-[#142018]">Server-Managed Credentials:</strong> Provider keys are
          stored securely in your Cloudflare Worker secrets (<strong>Workers &amp; Pages → baliadventours → Settings → Variables and Secrets</strong>) or AI Studio <strong>Settings &gt; Secrets</strong> panel. After adding your secret and deploying, click <strong>Refresh Status</strong> above and <strong>Save Communication Settings</strong> below to apply your active providers, models, and fallback priority.
        </p>
      </div>
    </section>
  );
}
