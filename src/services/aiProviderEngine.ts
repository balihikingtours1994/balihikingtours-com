import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_MAP,
  isAiProviderId,
  normalizeAiProviderSettings,
  type AiProviderId,
  type AiProviderPreference,
  type AiProviderRuntimeStatus,
  type AiProviderSetting,
  type AiProvidersStatusResponse,
} from '../lib/aiProviders.ts';
import { getAdminDb } from './convexAdmin.ts';

export interface AiExecutionMeta {
  providerUsed: AiProviderId;
  providerName: string;
  modelUsed: string;
  fellBackFrom?: AiProviderId;
  attemptedProviders?: AiProviderId[];
}

export interface AiImagePart {
  mimeType: string;
  data: string; // raw base64 (without data: prefix)
}

const VISION_CAPABLE_PROVIDERS = new Set<AiProviderId>([
  'gemini',
  'openai',
  'anthropic',
  'openrouter',
  'xai',
  'mistral',
]);

export interface StoredAiRoutingConfig {
  autoFallback: boolean;
  providers: AiProviderSetting[];
}

const DEPRECATED_GEMINI_PREFIXES = [
  'gemini-1.0',
  'gemini-1.5',
  'gemini-2.0',
  'gemini-2.5',
  'gemini-3.0',
  'gemini-3.1',
  'gemini-3-',
  'gemini-pro',
];

const GEMINI_AUTO_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
];
const PROVIDER_REQUEST_TIMEOUT_MS = 55_000;

export function sanitizeGeminiModel(model?: string): string {
  const clean = String(model || '').trim();
  if (!clean) return 'gemini-4-hydrogen';
  const lower = clean.toLowerCase();
  if (lower.startsWith('gemini-4-') || lower.startsWith('gemini-3.5-')) {
    return clean;
  }
  if (lower.includes('flash-lite') || lower.includes('lite')) {
    return 'gemini-3.5-flash-lite';
  }
  if (DEPRECATED_GEMINI_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return 'gemini-4-hydrogen';
  }
  return clean;
}

function isRetryableGeminiModelError(err: any): boolean {
  const status = Number(err?.status ?? err?.statusCode ?? 0);
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    status === 400 ||
    status === 404 ||
    status === 408 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('internal') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('not found') ||
    msg.includes('not_found') ||
    msg.includes('is not supported for generatecontent') ||
    msg.includes('no longer available') ||
    msg.includes('unknown model') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('empty response') ||
    msg.includes('not valid json') ||
    msg.includes('truncated') ||
    msg.includes('thinking')
  );
}

function getAppRefererUrl(env?: Record<string, any>): string {
  const activeEnv = env;
  const fromWorker =
    (activeEnv && typeof activeEnv.VITE_APP_URL === 'string' && activeEnv.VITE_APP_URL.trim()) ||
    (activeEnv && typeof activeEnv.APP_URL === 'string' && activeEnv.APP_URL.trim()) ||
    '';
  if (fromWorker) return fromWorker;
  if (typeof process !== 'undefined' && process.env) {
    const fromProc = (process.env.VITE_APP_URL || process.env.APP_URL || '').trim();
    if (fromProc) return fromProc;
  }
  return 'https://www.baliadventours.com';
}

function normalizeChatMessages(messages: AiChatMessage[]): AiChatMessage[] {
  const cleaned: AiChatMessage[] = [];
  for (const m of messages) {
    const content = String(m?.content || '').trim();
    if (!content) continue;
    const role: 'user' | 'assistant' = m?.role === 'assistant' ? 'assistant' : 'user';
    // Strip leading assistant/model greeting turns (rejected by Gemini & Anthropic)
    if (cleaned.length === 0 && role === 'assistant') continue;
    if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === role) {
      cleaned[cleaned.length - 1] = {
        role,
        content: `${cleaned[cleaned.length - 1].content}\n\n${content}`,
      };
    } else {
      cleaned.push({ role, content });
    }
  }
  if (cleaned.length === 0) {
    return [{ role: 'user', content: 'Hello, can you help me plan a Bali tour?' }];
  }
  return cleaned;
}

function buildGeminiCandidateModels(primaryModel: string, allowFallback: boolean): string[] {
  const primary = sanitizeGeminiModel(primaryModel);
  if (!allowFallback) return [primary];
  const seen = new Set<string>([primary]);
  const list = [primary];
  for (const backup of GEMINI_AUTO_FALLBACK_MODELS) {
    if (!seen.has(backup)) {
      seen.add(backup);
      list.push(backup);
    }
  }
  return list.slice(0, 3);
}

async function withProviderTimeout<T>(
  promise: Promise<T>,
  label: string,
  options?: { hasImages?: boolean }
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          const secs = Math.round(PROVIDER_REQUEST_TIMEOUT_MS / 1000);
          const hint = options?.hasImages
            ? 'Try a faster model in Settings → Communication → AI Providers, or attach fewer/smaller images.'
            : 'Try a faster model (e.g. gemini-3.5-flash-lite) in Settings → Communication → AI Providers, or reduce batch size.';
          const err: any = new Error(`${label} timed out after ${secs}s. ${hint}`);
          err.statusCode = 504;
          reject(err);
        }, PROVIDER_REQUEST_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getProviderEnvKey(id: AiProviderId, env?: Record<string, any>): string {
  const def = AI_PROVIDER_MAP[id];
  if (!def) return '';
  const activeEnv = env;
  const fromWorker =
    activeEnv && typeof activeEnv[def.envVar] === 'string' ? activeEnv[def.envVar].trim() : '';
  if (fromWorker) return fromWorker;

  const fromProcess =
    typeof process !== 'undefined' && process.env ? (process.env[def.envVar] || '').trim() : '';
  if (fromProcess) return fromProcess;

  if (id === 'gemini') {
    const fallbackWorker =
      activeEnv && typeof activeEnv.GOOGLE_API_KEY === 'string'
        ? activeEnv.GOOGLE_API_KEY.trim()
        : '';
    if (fallbackWorker) return fallbackWorker;
    const fallbackProcess =
      typeof process !== 'undefined' && process.env ? (process.env.GOOGLE_API_KEY || '').trim() : '';
    if (fallbackProcess) return fallbackProcess;
  }

  return '';
}

export function getProviderEnvModel(id: AiProviderId, env?: Record<string, any>): string {
  const def = AI_PROVIDER_MAP[id];
  if (!def) return '';
  const activeEnv = env;
  const fromWorker =
    activeEnv && typeof activeEnv[def.modelEnvVar] === 'string'
      ? activeEnv[def.modelEnvVar].trim()
      : '';
  if (fromWorker) return fromWorker;
  return typeof process !== 'undefined' && process.env
    ? (process.env[def.modelEnvVar] || '').trim()
    : '';
}

export function getGeminiServerClient(env?: Record<string, any>): GoogleGenAI | null {
  const apiKey = getProviderEnvKey('gemini', env);
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function loadStoredAiRoutingConfig(
  env?: Record<string, any>
): Promise<StoredAiRoutingConfig> {
  try {
    const db = getAdminDb(env);
    const snap = await db.collection('communicationSettings').doc('global').get();
    if (snap.exists) {
      const data = snap.data() || {};
      const autoFallback =
        typeof data.aiAutoFallback === 'boolean' ? data.aiAutoFallback : true;
      const providers = normalizeAiProviderSettings(data.aiProviders);
      return { autoFallback, providers };
    }
  } catch (err: any) {
    console.warn('[AI Router] Could not read communicationSettings/global:', err?.message || err);
  }
  return {
    autoFallback: true,
    providers: normalizeAiProviderSettings(null),
  };
}

export async function getAiProvidersStatus(
  env?: Record<string, any>
): Promise<AiProvidersStatusResponse> {
  const stored = await loadStoredAiRoutingConfig(env);

  const providers: AiProviderRuntimeStatus[] = stored.providers.map((item) => {
    const def = AI_PROVIDER_MAP[item.id];
    const configured = Boolean(getProviderEnvKey(item.id, env));
    const envModel = getProviderEnvModel(item.id, env);
    const resolvedModel =
      item.id === 'gemini'
        ? sanitizeGeminiModel(item.model || envModel || def.defaultModel)
        : (item.model || envModel || def.defaultModel).trim();

    return {
      id: def.id,
      name: def.name,
      shortName: def.shortName,
      envVar: def.envVar,
      configured,
      enabled: item.enabled,
      priority: item.priority,
      model: resolvedModel,
      defaultModel: def.defaultModel,
      recommendedModels: def.recommendedModels,
      docsUrl: def.docsUrl,
    };
  });

  const configuredProviders = providers.filter((p) => p.configured);
  const enabledConfigured = configuredProviders.filter((p) => p.enabled);
  const activeChain = (enabledConfigured.length > 0 ? enabledConfigured : configuredProviders).map(
    (p) => p.id
  );

  const gemini = providers.find((p) => p.id === 'gemini');
  const openrouter = providers.find((p) => p.id === 'openrouter');

  return {
    autoFallback: stored.autoFallback,
    providers,
    configuredCount: configuredProviders.length,
    activeChain,
    geminiConfigured: Boolean(gemini?.configured),
    openRouterConfigured: Boolean(openrouter?.configured),
    openRouterModel: openrouter?.model || AI_PROVIDER_MAP.openrouter.defaultModel,
  };
}

export function extractJsonObject(rawText: string): any {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('AI model returned an empty response.');
  }
  const fenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (candidate: string): any => {
    try {
      return JSON.parse(candidate);
    } catch {
      // Remove trailing commas before } or ] (common with some open-weight models)
      const cleaned = candidate.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(cleaned);
    }
  };

  try {
    return tryParse(fenced);
  } catch {
    const firstBrace = fenced.indexOf('{');
    const lastBrace = fenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return tryParse(fenced.slice(firstBrace, lastBrace + 1));
    }
    const firstBracket = fenced.indexOf('[');
    const lastBracket = fenced.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return tryParse(fenced.slice(firstBracket, lastBracket + 1));
    }
    throw new Error('AI model response was not valid JSON (possibly truncated).');
  }
}

async function callSingleProviderJson(params: {
  providerId: AiProviderId;
  model: string;
  prompt: string;
  systemInstruction: string;
  responseSchema?: Record<string, any>;
  schemaHint: string;
  images?: AiImagePart[];
  disableModelFallback?: boolean;
  env?: Record<string, any>;
}): Promise<{ parsed: any; modelUsed: string }> {
  const def = AI_PROVIDER_MAP[params.providerId];
  const apiKey = getProviderEnvKey(params.providerId, params.env);
  const images = Array.isArray(params.images)
    ? params.images.filter((img) => img && img.data && img.mimeType)
    : [];

  if (!apiKey) {
    const err: any = new Error(
      `${def.name} is not configured on the server (set ${def.envVar} in environment variables).`
    );
    err.statusCode = 503;
    throw err;
  }

  if (def.protocol === 'gemini') {
    const client = getGeminiServerClient(params.env);
    if (!client) {
      const err: any = new Error('GEMINI_API_KEY is not configured on the server.');
      err.statusCode = 503;
      throw err;
    }
    const model = sanitizeGeminiModel(params.model);
    const contents =
      images.length > 0
        ? {
            parts: [
              ...images.map((img) => ({
                inlineData: {
                  mimeType: img.mimeType,
                  data: img.data,
                },
              })),
              { text: params.prompt },
            ],
          }
        : params.prompt;

    const runGeminiJson = async (targetModel: string) => {
      const isGemini4 = targetModel.toLowerCase().startsWith('gemini-4-');
      const invoke = async (opts: { includeThinking: boolean; includeSchema: boolean }) => {
        const sysPrompt = opts.includeSchema
          ? params.systemInstruction
          : `${params.systemInstruction}\n\nReturn ONLY a single valid JSON object matching this schema:\n${params.schemaHint}`;
        const response = await withProviderTimeout(
          client.models.generateContent({
            model: targetModel,
            contents,
            config: {
              systemInstruction: sysPrompt,
              responseMimeType: 'application/json',
              maxOutputTokens: 16384,
              ...(opts.includeThinking && isGemini4
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              ...(opts.includeSchema && params.responseSchema
                ? { responseSchema: params.responseSchema }
                : {}),
            },
          }),
          `Google Gemini (${targetModel})`,
          { hasImages: images.length > 0 }
        );
        return {
          parsed: extractJsonObject(response.text || ''),
          modelUsed: targetModel,
        };
      };

      try {
        return await invoke({ includeThinking: isGemini4, includeSchema: Boolean(params.responseSchema) });
      } catch (firstErr: any) {
        const status = Number(firstErr?.status ?? firstErr?.statusCode ?? 0);
        const msg = String(firstErr?.message || firstErr || '').toLowerCase();
        const isSchemaOrConfigErr =
          status === 400 ||
          msg.includes('schema') ||
          msg.includes('thinking') ||
          msg.includes('invalid argument') ||
          msg.includes('not valid json');
        if (isSchemaOrConfigErr && (isGemini4 || params.responseSchema)) {
          return await invoke({ includeThinking: false, includeSchema: false });
        }
        throw firstErr;
      }
    };

    const candidateModels = buildGeminiCandidateModels(model, !params.disableModelFallback);
    const startedAt = Date.now();
    let lastError: any = null;
    const modelErrors: string[] = [];

    for (let idx = 0; idx < candidateModels.length; idx++) {
      const targetModel = candidateModels[idx];
      if (idx > 0 && Date.now() - startedAt > 40_000) {
        break;
      }
      try {
        return await runGeminiJson(targetModel);
      } catch (err: any) {
        lastError = err;
        modelErrors.push(`${targetModel}: ${err?.message || err}`);
        const canRetryNext =
          idx < candidateModels.length - 1 && isRetryableGeminiModelError(err);
        if (canRetryNext) {
          console.warn(
            `[AI Router] Gemini model "${targetModel}" failed (${err?.message || err}); switching to "${candidateModels[idx + 1]}".`
          );
          continue;
        }
        throw err;
      }
    }
    if (modelErrors.length > 1) {
      const aggregated: any = new Error(modelErrors.join(' | '));
      aggregated.statusCode = lastError?.statusCode || lastError?.status || 502;
      throw aggregated;
    }
    throw lastError || new Error('Gemini generation failed.');
  }

  if (def.protocol === 'anthropic') {
    const model = params.model || def.defaultModel;
    const userContent: any =
      images.length > 0
        ? [
            ...images.map((img) => ({
              type: 'image',
              source: {
                type: 'base64',
                media_type: img.mimeType,
                data: img.data,
              },
            })),
            { type: 'text', text: params.prompt },
          ]
        : params.prompt;

    const res = await fetch(def.baseUrl || 'https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        system: `${params.systemInstruction}\n\nReturn ONLY a single valid JSON object (no markdown fences, no commentary) matching this structure:\n${params.schemaHint}`,
        messages: [{ role: 'user', content: userContent }],
      }),
    });

    const payload: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        payload?.error?.message ||
        payload?.message ||
        `${def.name} API request failed (HTTP ${res.status})`;
      const err: any = new Error(msg);
      err.statusCode = res.status >= 400 && res.status < 600 ? res.status : 502;
      throw err;
    }

    const text = Array.isArray(payload?.content)
      ? payload.content
          .filter((block: any) => block?.type === 'text')
          .map((block: any) => block?.text || '')
          .join('')
      : '';

    return {
      parsed: extractJsonObject(text),
      modelUsed: payload?.model || model,
    };
  }

  // OpenAI-compatible protocol (OpenRouter, OpenAI, Groq, DeepSeek, Mistral, xAI)
  const model = params.model || def.defaultModel;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (params.providerId === 'openrouter') {
    headers['HTTP-Referer'] = getAppRefererUrl(params.env);
    headers['X-Title'] = 'Bali Hiking Tours Admin';
  }

  const userContent: any =
    images.length > 0
      ? [
          { type: 'text', text: params.prompt },
          ...images.map((img) => ({
            type: 'image_url',
            image_url: {
              url: `data:${img.mimeType};base64,${img.data}`,
              detail: 'high',
            },
          })),
        ]
      : params.prompt;

  const requestBody: Record<string, any> = {
    model,
    max_tokens: 8192,
    messages: [
      {
        role: 'system',
        content: `${params.systemInstruction}\n\nReturn ONLY a single valid JSON object (no markdown fences, no commentary) matching this structure:\n${params.schemaHint}`,
      },
      {
        role: 'user',
        content: userContent,
      },
    ],
  };

  // Reasoning models like deepseek-reasoner may reject response_format: json_object
  if (!model.toLowerCase().includes('reasoner')) {
    requestBody.response_format = { type: 'json_object' };
  }

  let res = await fetch(def.baseUrl!, {
    method: 'POST',
    signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
    headers,
    body: JSON.stringify(requestBody),
  });

  let payload: any = await res.json().catch(() => ({}));

  // If a gateway/model rejects max_tokens or response_format, retry cleanly once without them
  if (!res.ok && res.status === 400) {
    const errText = String(payload?.error?.message || payload?.message || '').toLowerCase();
    const shouldRetry =
      errText.includes('max_tokens') ||
      errText.includes('max_completion_tokens') ||
      errText.includes('response_format');
    if (shouldRetry) {
      const retryBody = { ...requestBody };
      if (errText.includes('max_tokens') || errText.includes('max_completion_tokens')) {
        delete retryBody.max_tokens;
      }
      if (errText.includes('response_format')) {
        delete retryBody.response_format;
      }
      res = await fetch(def.baseUrl!, {
        method: 'POST',
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
        headers,
        body: JSON.stringify(retryBody),
      });
      payload = await res.json().catch(() => ({}));
    }
  }

  if (!res.ok) {
    const msg =
      payload?.error?.message ||
      payload?.message ||
      `${def.name} API request failed (HTTP ${res.status})`;
    const err: any = new Error(msg);
    err.statusCode = res.status >= 400 && res.status < 600 ? res.status : 502;
    throw err;
  }

  const content = payload?.choices?.[0]?.message?.content;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
      ? content.map((c: any) => c?.text || '').join('')
      : '';

  return {
    parsed: extractJsonObject(text),
    modelUsed: payload?.model || model,
  };
}

export async function callStructuredAiJson(params: {
  prompt: string;
  systemInstruction: string;
  responseSchema?: Record<string, any>;
  schemaHint: string;
  providerPreference?: AiProviderPreference | string;
  images?: AiImagePart[];
  env?: Record<string, any>;
}): Promise<{ parsed: any } & AiExecutionMeta> {
  const status = await getAiProvidersStatus(params.env);
  const pref = params.providerPreference || 'auto';
  const hasImages = Array.isArray(params.images) && params.images.length > 0;

  // Direct explicit provider selection
  if (pref !== 'auto' && isAiProviderId(pref)) {
    const target = status.providers.find((p) => p.id === pref);
    const model = target?.model || AI_PROVIDER_MAP[pref].defaultModel;
    const { parsed, modelUsed } = await callSingleProviderJson({
      providerId: pref,
      model,
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      responseSchema: params.responseSchema,
      schemaHint: params.schemaHint,
      images: params.images,
      env: params.env,
    });
    return {
      parsed,
      providerUsed: pref,
      providerName: AI_PROVIDER_MAP[pref].name,
      modelUsed,
      attemptedProviders: [pref],
    };
  }

  // Auto mode: iterate enabled & server-configured providers in saved priority order
  const configured = status.providers.filter((p) => p.configured);
  const enabledConfigured = configured.filter((p) => p.enabled);
  let candidates = enabledConfigured.length > 0 ? enabledConfigured : configured;

  // When screenshots/images are attached, prioritize vision-capable providers first
  if (hasImages && candidates.length > 1) {
    const visionCandidates = candidates.filter((p) => VISION_CAPABLE_PROVIDERS.has(p.id));
    if (visionCandidates.length > 0) {
      candidates = visionCandidates;
    }
  }

  if (candidates.length === 0) {
    const envNames = AI_PROVIDER_CATALOG.map((p) => p.envVar).join(', ');
    const err: any = new Error(
      `No AI provider is configured on the server. Add at least one API key in Cloudflare Workers Secrets or Server Environment Variables (${envNames}).`
    );
    err.statusCode = 503;
    throw err;
  }

  const queue = status.autoFallback ? candidates : [candidates[0]];
  const errors: string[] = [];
  const attempted: AiProviderId[] = [];

  for (let i = 0; i < queue.length; i++) {
    const candidate = queue[i];
    attempted.push(candidate.id);
    try {
      const { parsed, modelUsed } = await callSingleProviderJson({
        providerId: candidate.id,
        model: candidate.model,
        prompt: params.prompt,
        systemInstruction: params.systemInstruction,
        responseSchema: params.responseSchema,
        schemaHint: params.schemaHint,
        images: params.images,
        env: params.env,
      });
      return {
        parsed,
        providerUsed: candidate.id,
        providerName: candidate.name,
        modelUsed,
        fellBackFrom: i > 0 ? queue[0].id : undefined,
        attemptedProviders: attempted,
      };
    } catch (err: any) {
      const reason = err?.message || 'Unknown provider error';
      console.warn(`[AI Router] ${candidate.name} (${candidate.model}) failed:`, reason);
      errors.push(`${candidate.shortName}: ${reason}`);
    }
  }

  const err: any = new Error(
    `All active AI providers failed (${errors.join(' | ')}).`
  );
  err.statusCode = 502;
  throw err;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

async function callSingleProviderText(params: {
  providerId: AiProviderId;
  model: string;
  systemInstruction: string;
  messages: AiChatMessage[];
  env?: Record<string, any>;
}): Promise<{ text: string; modelUsed: string }> {
  const def = AI_PROVIDER_MAP[params.providerId];
  const apiKey = getProviderEnvKey(params.providerId, params.env);

  if (!apiKey) {
    const err: any = new Error(
      `${def.name} is not configured on the server (set ${def.envVar} in environment variables).`
    );
    err.statusCode = 503;
    throw err;
  }

  if (def.protocol === 'gemini') {
    const client = getGeminiServerClient(params.env);
    if (!client) {
      const err: any = new Error('GEMINI_API_KEY is not configured on the server.');
      err.statusCode = 503;
      throw err;
    }
    const model = sanitizeGeminiModel(params.model);
    const normalizedMessages = normalizeChatMessages(params.messages);
    const contents = normalizedMessages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    const runGeminiText = async (targetModel: string) => {
      const isGemini4 = targetModel.toLowerCase().startsWith('gemini-4-');
      const response = await withProviderTimeout(
        client.models.generateContent({
          model: targetModel,
          contents,
          config: {
            systemInstruction: params.systemInstruction,
            ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          },
        }),
        `Google Gemini (${targetModel})`
      );
      const text = String(response.text || '').trim();
      if (!text) throw new Error('Gemini returned an empty response.');
      return { text, modelUsed: targetModel };
    };

    const candidateModels = buildGeminiCandidateModels(model, true);
    const startedAt = Date.now();
    let lastError: any = null;
    const modelErrors: string[] = [];

    for (let idx = 0; idx < candidateModels.length; idx++) {
      const targetModel = candidateModels[idx];
      if (idx > 0 && Date.now() - startedAt > 40_000) {
        break;
      }
      try {
        return await runGeminiText(targetModel);
      } catch (err: any) {
        lastError = err;
        modelErrors.push(`${targetModel}: ${err?.message || err}`);
        const canRetryNext =
          idx < candidateModels.length - 1 && isRetryableGeminiModelError(err);
        if (canRetryNext) {
          console.warn(
            `[AI Text Router] Gemini model "${targetModel}" failed (${err?.message || err}); switching to "${candidateModels[idx + 1]}".`
          );
          continue;
        }
        throw err;
      }
    }
    if (modelErrors.length > 1) {
      const aggregated: any = new Error(modelErrors.join(' | '));
      aggregated.statusCode = lastError?.statusCode || lastError?.status || 502;
      throw aggregated;
    }
    throw lastError || new Error('Gemini text generation failed.');
  }

  if (def.protocol === 'anthropic') {
    const model = params.model || def.defaultModel;
    const res = await fetch(def.baseUrl || 'https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: params.systemInstruction,
        messages: normalizeChatMessages(params.messages).map((m) => ({
          role: m.role,
          content: m.content,
        })),
      }),
    });
    const payload: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        payload?.error?.message ||
        payload?.message ||
        `${def.name} API request failed (HTTP ${res.status})`;
      const err: any = new Error(msg);
      err.statusCode = res.status >= 400 && res.status < 600 ? res.status : 502;
      throw err;
    }
    const text = Array.isArray(payload?.content)
      ? payload.content
          .filter((b: any) => b?.type === 'text')
          .map((b: any) => b?.text || '')
          .join('')
          .trim()
      : '';
    if (!text) throw new Error(`${def.name} returned an empty response.`);
    return { text, modelUsed: payload?.model || model };
  }

  // OpenAI-compatible protocol (OpenRouter, OpenAI, Groq, DeepSeek, Mistral, xAI)
  const model = params.model || def.defaultModel;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (params.providerId === 'openrouter') {
    headers['HTTP-Referer'] = getAppRefererUrl(params.env);
    headers['X-Title'] = 'Bali Hiking Tours';
  }

  const res = await fetch(def.baseUrl!, {
    method: 'POST',
    signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
    headers,
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      messages: [
        { role: 'system', content: params.systemInstruction },
        ...params.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
  });
  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      payload?.error?.message ||
      payload?.message ||
      `${def.name} API request failed (HTTP ${res.status})`;
    const err: any = new Error(msg);
    err.statusCode = res.status >= 400 && res.status < 600 ? res.status : 502;
    throw err;
  }
  const content = payload?.choices?.[0]?.message?.content;
  const text = (
    typeof content === 'string'
      ? content
      : Array.isArray(content)
      ? content.map((c: any) => c?.text || '').join('')
      : ''
  ).trim();
  if (!text) throw new Error(`${def.name} returned an empty response.`);
  return { text, modelUsed: payload?.model || model };
}

export async function callAiText(params: {
  prompt?: string;
  messages?: AiChatMessage[];
  systemInstruction: string;
  providerPreference?: AiProviderPreference | string;
  env?: Record<string, any>;
}): Promise<{ text: string } & AiExecutionMeta> {
  const status = await getAiProvidersStatus(params.env);
  const pref = params.providerPreference || 'auto';
  const messages: AiChatMessage[] =
    Array.isArray(params.messages) && params.messages.length > 0
      ? params.messages
      : [{ role: 'user', content: String(params.prompt || '').trim() }];

  if (pref !== 'auto' && isAiProviderId(pref)) {
    const target = status.providers.find((p) => p.id === pref);
    const model = target?.model || AI_PROVIDER_MAP[pref].defaultModel;
    const { text, modelUsed } = await callSingleProviderText({
      providerId: pref,
      model,
      systemInstruction: params.systemInstruction,
      messages,
      env: params.env,
    });
    return {
      text,
      providerUsed: pref,
      providerName: AI_PROVIDER_MAP[pref].name,
      modelUsed,
      attemptedProviders: [pref],
    };
  }

  const configured = status.providers.filter((p) => p.configured);
  const enabledConfigured = configured.filter((p) => p.enabled);
  const candidates = enabledConfigured.length > 0 ? enabledConfigured : configured;

  if (candidates.length === 0) {
    const envNames = AI_PROVIDER_CATALOG.map((p) => p.envVar).join(', ');
    const err: any = new Error(
      `No AI provider is configured on the server. Add at least one API key in environment variables (${envNames}).`
    );
    err.statusCode = 503;
    throw err;
  }

  const queue = status.autoFallback ? candidates : [candidates[0]];
  const errors: string[] = [];
  const attempted: AiProviderId[] = [];

  for (let i = 0; i < queue.length; i++) {
    const candidate = queue[i];
    attempted.push(candidate.id);
    try {
      const { text, modelUsed } = await callSingleProviderText({
        providerId: candidate.id,
        model: candidate.model,
        systemInstruction: params.systemInstruction,
        messages,
        env: params.env,
      });
      return {
        text,
        providerUsed: candidate.id,
        providerName: candidate.name,
        modelUsed,
        fellBackFrom: i > 0 ? queue[0].id : undefined,
        attemptedProviders: attempted,
      };
    } catch (err: any) {
      const reason = err?.message || 'Unknown provider error';
      console.warn(`[AI Text Router] ${candidate.name} (${candidate.model}) failed:`, reason);
      errors.push(`${candidate.shortName}: ${reason}`);
    }
  }

  const err: any = new Error(`All active AI providers failed (${errors.join(' | ')}).`);
  err.statusCode = 502;
  throw err;
}

export async function testAiProviderConnection(params: {
  providerId: AiProviderId;
  model?: string;
  env?: Record<string, any>;
}): Promise<{
  ok: boolean;
  providerId: AiProviderId;
  providerName: string;
  modelUsed: string;
  latencyMs: number;
  error?: string;
}> {
  const def = AI_PROVIDER_MAP[params.providerId];
  const started = Date.now();
  const status = await getAiProvidersStatus(params.env);
  const current = status.providers.find((p) => p.id === params.providerId);
  const model = (params.model || current?.model || def.defaultModel).trim();

  try {
    const { modelUsed } = await callSingleProviderJson({
      providerId: params.providerId,
      model,
      prompt: 'Reply with {"status":"ok"}',
      systemInstruction: 'Return strictly valid JSON: {"status":"ok"}',
      schemaHint: '{"status":"ok"}',
      disableModelFallback: true,
      env: params.env,
    });
    return {
      ok: true,
      providerId: params.providerId,
      providerName: def.name,
      modelUsed,
      latencyMs: Date.now() - started,
    };
  } catch (err: any) {
    return {
      ok: false,
      providerId: params.providerId,
      providerName: def.name,
      modelUsed: model,
      latencyMs: Date.now() - started,
      error: err?.message || `Connection test failed for ${def.name}.`,
    };
  }
}
