export type AiProviderId =
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'deepseek'
  | 'mistral'
  | 'xai';

export type AiProviderPreference = 'auto' | AiProviderId;

export interface AiProviderSetting {
  id: AiProviderId;
  enabled: boolean;
  priority: number;
  model: string;
}

export interface AiProviderDefinition {
  id: AiProviderId;
  name: string;
  shortName: string;
  tagline: string;
  envVar: string;
  modelEnvVar: string;
  defaultModel: string;
  recommendedModels: string[];
  docsUrl: string;
  protocol: 'gemini' | 'openai-compatible' | 'anthropic';
  baseUrl?: string;
}

export interface AiProviderRuntimeStatus {
  id: AiProviderId;
  name: string;
  shortName: string;
  envVar: string;
  configured: boolean;
  enabled: boolean;
  priority: number;
  model: string;
  defaultModel: string;
  recommendedModels: string[];
  docsUrl: string;
}

export interface AiProvidersStatusResponse {
  autoFallback: boolean;
  providers: AiProviderRuntimeStatus[];
  configuredCount: number;
  activeChain: AiProviderId[];
  // Backwards-compatible summary fields
  geminiConfigured: boolean;
  openRouterConfigured: boolean;
  openRouterModel: string;
}

export const AI_PROVIDER_CATALOG: AiProviderDefinition[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    tagline: 'Native structured JSON output & webpage URL context',
    envVar: 'GEMINI_API_KEY',
    modelEnvVar: 'GEMINI_MODEL',
    defaultModel: 'gemini-4-hydrogen',
    recommendedModels: [
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-argon',
    ],
    docsUrl: 'https://aistudio.google.com/apikey',
    protocol: 'gemini',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    tagline: 'Single gateway to Gemini, Claude, GPT, DeepSeek & Llama models',
    envVar: 'OPENROUTER_API_KEY',
    modelEnvVar: 'OPENROUTER_MODEL',
    defaultModel: 'google/gemini-2.5-flash',
    recommendedModels: [
      'google/gemini-2.5-flash',
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-haiku',
      'deepseek/deepseek-chat-v3-0324',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    docsUrl: 'https://openrouter.ai/keys',
    protocol: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    shortName: 'OpenAI',
    tagline: 'GPT-4o & GPT-4.1 series with strict JSON mode',
    envVar: 'OPENAI_API_KEY',
    modelEnvVar: 'OPENAI_MODEL',
    defaultModel: 'gpt-4o-mini',
    recommendedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4.1'],
    docsUrl: 'https://platform.openai.com/api-keys',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    shortName: 'Claude',
    tagline: 'High-accuracy travel editorial writing & document extraction',
    envVar: 'ANTHROPIC_API_KEY',
    modelEnvVar: 'ANTHROPIC_MODEL',
    defaultModel: 'claude-3-5-haiku-latest',
    recommendedModels: [
      'claude-3-5-haiku-latest',
      'claude-3-7-sonnet-latest',
      'claude-sonnet-4-0',
    ],
    docsUrl: 'https://console.anthropic.com/settings/keys',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1/messages',
  },
  {
    id: 'groq',
    name: 'Groq',
    shortName: 'Groq',
    tagline: 'Ultra-fast inference for Llama & Qwen models with generous free tier',
    envVar: 'GROQ_API_KEY',
    modelEnvVar: 'GROQ_MODEL',
    defaultModel: 'llama-3.3-70b-versatile',
    recommendedModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'qwen/qwen3-32b',
    ],
    docsUrl: 'https://console.groq.com/keys',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    tagline: 'Cost-effective structured JSON extraction & multilingual copy',
    envVar: 'DEEPSEEK_API_KEY',
    modelEnvVar: 'DEEPSEEK_MODEL',
    defaultModel: 'deepseek-chat',
    recommendedModels: ['deepseek-chat', 'deepseek-reasoner'],
    docsUrl: 'https://platform.deepseek.com/api_keys',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/chat/completions',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    shortName: 'Mistral',
    tagline: 'Fast European models with reliable JSON output',
    envVar: 'MISTRAL_API_KEY',
    modelEnvVar: 'MISTRAL_MODEL',
    defaultModel: 'mistral-small-latest',
    recommendedModels: ['mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest'],
    docsUrl: 'https://console.mistral.ai/api-keys/',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1/chat/completions',
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    shortName: 'Grok',
    tagline: 'Grok models via OpenAI-compatible JSON endpoint',
    envVar: 'XAI_API_KEY',
    modelEnvVar: 'XAI_MODEL',
    defaultModel: 'grok-3-mini',
    recommendedModels: ['grok-3-mini', 'grok-3'],
    docsUrl: 'https://console.x.ai/',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1/chat/completions',
  },
];

export const AI_PROVIDER_MAP: Record<AiProviderId, AiProviderDefinition> = AI_PROVIDER_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AiProviderId, AiProviderDefinition>
);

export function getDefaultAiProviderSettings(): AiProviderSetting[] {
  return AI_PROVIDER_CATALOG.map((def, idx) => ({
    id: def.id,
    enabled: def.id === 'gemini' || def.id === 'openrouter',
    priority: idx + 1,
    model: def.defaultModel,
  }));
}

export function normalizeAiProviderSettings(
  saved?: Partial<AiProviderSetting>[] | null
): AiProviderSetting[] {
  const byId = new Map<AiProviderId, Partial<AiProviderSetting>>();
  if (Array.isArray(saved)) {
    for (const item of saved) {
      if (item?.id && item.id in AI_PROVIDER_MAP) {
        byId.set(item.id as AiProviderId, item);
      }
    }
  }

  const merged = AI_PROVIDER_CATALOG.map((def, idx) => {
    const existing = byId.get(def.id);
    const rawModel = typeof existing?.model === 'string' ? existing.model.trim() : '';
    return {
      id: def.id,
      enabled:
        typeof existing?.enabled === 'boolean'
          ? existing.enabled
          : def.id === 'gemini' || def.id === 'openrouter',
      priority:
        typeof existing?.priority === 'number' && Number.isFinite(existing.priority)
          ? existing.priority
          : idx + 1,
      model: rawModel || def.defaultModel,
    };
  });

  return merged
    .sort((a, b) => a.priority - b.priority)
    .map((item, idx) => ({ ...item, priority: idx + 1 }));
}

export function isAiProviderId(val: unknown): val is AiProviderId {
  return typeof val === 'string' && val in AI_PROVIDER_MAP;
}
