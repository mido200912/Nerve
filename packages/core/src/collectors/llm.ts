import type { LlmMetrics } from '@nerve-xray/shared';

interface ModelPricing {
  pattern: string;
  inputPer1M: number;
  outputPer1M: number;
}

// Ordered from most-specific to least-specific so prefix/substring matching
// resolves e.g. `gpt-4o-mini` before `gpt-4o`.
const MODEL_PRICING_TABLE: readonly ModelPricing[] = [
  { pattern: 'gpt-4o-mini', inputPer1M: 0.15, outputPer1M: 0.6 },
  { pattern: 'gpt-4o', inputPer1M: 2.5, outputPer1M: 10.0 },
  { pattern: 'gpt-4-turbo', inputPer1M: 10.0, outputPer1M: 30.0 },
  { pattern: 'gpt-4', inputPer1M: 30.0, outputPer1M: 60.0 },
  { pattern: 'gpt-3.5-turbo', inputPer1M: 0.5, outputPer1M: 1.5 },
  { pattern: 'o3-mini', inputPer1M: 1.1, outputPer1M: 4.4 },
  { pattern: 'o1-mini', inputPer1M: 1.1, outputPer1M: 4.4 },
  { pattern: 'o1', inputPer1M: 15.0, outputPer1M: 60.0 },
  { pattern: 'claude-3-7-sonnet', inputPer1M: 3.0, outputPer1M: 15.0 },
  { pattern: 'claude-3.7-sonnet', inputPer1M: 3.0, outputPer1M: 15.0 },
  { pattern: 'claude-3-5-sonnet', inputPer1M: 3.0, outputPer1M: 15.0 },
  { pattern: 'claude-3.5-sonnet', inputPer1M: 3.0, outputPer1M: 15.0 },
  { pattern: 'claude-3-5-haiku', inputPer1M: 0.8, outputPer1M: 4.0 },
  { pattern: 'claude-3.5-haiku', inputPer1M: 0.8, outputPer1M: 4.0 },
  { pattern: 'claude-3-opus', inputPer1M: 15.0, outputPer1M: 75.0 },
  { pattern: 'gemini-2.5-pro', inputPer1M: 1.25, outputPer1M: 10.0 },
  { pattern: 'gemini-2.5-flash', inputPer1M: 0.15, outputPer1M: 0.6 },
  { pattern: 'gemini-2.0-flash', inputPer1M: 0.1, outputPer1M: 0.4 },
  { pattern: 'gemini-1.5-pro', inputPer1M: 1.25, outputPer1M: 5.0 },
  { pattern: 'gemini-1.5-flash', inputPer1M: 0.075, outputPer1M: 0.3 },
  { pattern: 'mistral-large', inputPer1M: 2.0, outputPer1M: 6.0 },
  { pattern: 'command-r-plus', inputPer1M: 2.5, outputPer1M: 10.0 },
];

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeParseJson(value: unknown): JsonRecord | null {
  if (isRecord(value)) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseUrlSafely(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    try {
      return new URL(rawUrl, 'http://localhost');
    } catch {
      return null;
    }
  }
}

function toFiniteNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractModelFromGeminiUrl(rawUrl: string): string | undefined {
  const match = rawUrl.match(/\/models\/([^/:?#]+)/i);
  if (!match?.[1]) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function isOllamaPayload(body: JsonRecord | null): boolean {
  if (!body) return false;
  const model = asNonEmptyString(body['model']);
  if (!model) return false;
  if (
    'messages' in body ||
    'prompt' in body ||
    'options' in body ||
    'keep_alive' in body ||
    'stream' in body ||
    'format' in body
  ) {
    return true;
  }
  return model.includes(':');
}

/**
 * Identifies the LLM provider from an outbound request URL.
 */
export function detectLlmProvider(url: string): LlmMetrics['provider'] | null {
  if (typeof url !== 'string' || url.trim().length === 0) return null;

  const parsed = parseUrlSafely(url);
  const host = parsed ? parsed.host.toLowerCase() : url.toLowerCase();
  const hostname = parsed ? parsed.hostname.toLowerCase() : '';
  const port = parsed ? parsed.port : '';

  if (hostname === 'api.openai.com' || host.includes('api.openai.com')) {
    return 'openai';
  }
  if (hostname === 'api.anthropic.com' || host.includes('api.anthropic.com')) {
    return 'anthropic';
  }
  if (
    hostname === 'generativelanguage.googleapis.com' ||
    hostname === 'aiplatform.googleapis.com' ||
    hostname.endsWith('.aiplatform.googleapis.com') ||
    host.includes('generativelanguage.googleapis.com') ||
    host.includes('aiplatform.googleapis.com')
  ) {
    return 'gemini';
  }
  if (hostname === 'api.mistral.ai' || host.includes('api.mistral.ai')) {
    return 'mistral';
  }
  if (
    hostname === 'api.cohere.com' ||
    hostname === 'api.cohere.ai' ||
    host.includes('api.cohere.com') ||
    host.includes('api.cohere.ai')
  ) {
    return 'cohere';
  }
  if (
    host === 'localhost:11434' ||
    host === '127.0.0.1:11434' ||
    host === '[::1]:11434' ||
    port === '11434'
  ) {
    return 'ollama';
  }

  return null;
}

/**
 * Estimates USD cost for an LLM call using built-in per-1M token pricing.
 */
export function estimateLlmCostUsd(
  provider: LlmMetrics['provider'],
  model: string,
  promptTokens: number,
  completionTokens: number,
): number | undefined {
  if (!Number.isFinite(promptTokens) || !Number.isFinite(completionTokens)) {
    return undefined;
  }

  if (provider === 'ollama') {
    return 0;
  }

  const safePrompt = Math.max(0, promptTokens);
  const safeCompletion = Math.max(0, completionTokens);
  const normalizedModel = String(model ?? '')
    .toLowerCase()
    .trim()
    .replace(/^models\//, '')
    .replace(/^(?:openai|anthropic|google|mistral|cohere)\//, '');

  if (!normalizedModel) return undefined;

  for (const entry of MODEL_PRICING_TABLE) {
    if (normalizedModel.includes(entry.pattern)) {
      const cost =
        (safePrompt / 1_000_000) * entry.inputPer1M +
        (safeCompletion / 1_000_000) * entry.outputPer1M;
      return Number(cost.toFixed(8));
    }
  }

  return undefined;
}

/**
 * Extracts LLM provider, model, and streaming mode from an outbound request URL and body.
 */
export function extractLlmRequestMeta(
  url: string,
  bodyTextOrObj?: unknown,
): { provider: LlmMetrics['provider']; model: string; streaming?: boolean } | null {
  try {
    if (typeof url !== 'string' || url.trim().length === 0) return null;

    const body = safeParseJson(bodyTextOrObj);
    let provider = detectLlmProvider(url);

    if (!provider) {
      const parsed = parseUrlSafely(url);
      const pathname = (parsed?.pathname ?? url).toLowerCase();
      if (
        (pathname.endsWith('/api/chat') || pathname.endsWith('/api/generate')) &&
        isOllamaPayload(body)
      ) {
        provider = 'ollama';
      }
    }

    if (!provider) return null;

    let model = asNonEmptyString(body?.['model']);
    if (!model && provider === 'gemini') {
      model = extractModelFromGeminiUrl(url);
    }

    let streaming: boolean | undefined;
    if (typeof body?.['stream'] === 'boolean') {
      streaming = body['stream'];
    } else if (provider === 'gemini') {
      const lowerUrl = url.toLowerCase();
      if (lowerUrl.includes(':streamgeneratecontent') || lowerUrl.includes('alt=sse')) {
        streaming = true;
      }
    }

    return {
      provider,
      model: model ?? 'unknown',
      ...(streaming !== undefined ? { streaming } : {}),
    };
  } catch {
    return null;
  }
}

interface ExtractedChunkFields {
  model?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  hasUsage: boolean;
  hasRecognizedShape: boolean;
}

function extractFieldsFromObject(obj: JsonRecord): ExtractedChunkFields {
  let model =
    asNonEmptyString(obj['model']) ??
    asNonEmptyString(obj['modelVersion']);

  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  let totalTokens: number | undefined;
  let hasUsage = false;
  let hasRecognizedShape = Boolean(model);

  if (
    'choices' in obj ||
    'candidates' in obj ||
    'content' in obj ||
    'message' in obj ||
    'response' in obj
  ) {
    hasRecognizedShape = true;
  }

  // OpenAI / Mistral / Cohere v2 / Anthropic delta usage
  const usage = isRecord(obj['usage']) ? obj['usage'] : null;
  if (usage) {
    hasRecognizedShape = true;
    const pOpenAi = toFiniteNonNegativeNumber(usage['prompt_tokens']);
    const cOpenAi = toFiniteNonNegativeNumber(usage['completion_tokens']);
    const tOpenAi = toFiniteNonNegativeNumber(usage['total_tokens']);
    const pAnth = toFiniteNonNegativeNumber(usage['input_tokens']);
    const cAnth = toFiniteNonNegativeNumber(usage['output_tokens']);

    if (pOpenAi !== undefined) {
      promptTokens = pOpenAi;
      hasUsage = true;
    } else if (pAnth !== undefined) {
      promptTokens = pAnth;
      hasUsage = true;
    }

    if (cOpenAi !== undefined) {
      completionTokens = cOpenAi;
      hasUsage = true;
    } else if (cAnth !== undefined) {
      completionTokens = cAnth;
      hasUsage = true;
    }

    if (tOpenAi !== undefined) {
      totalTokens = tOpenAi;
      hasUsage = true;
    }

    // Cohere v2 nested usage.tokens / usage.billed_units
    const cohereTokens = isRecord(usage['tokens'])
      ? usage['tokens']
      : isRecord(usage['billed_units'])
        ? usage['billed_units']
        : null;
    if (cohereTokens) {
      const inTok = toFiniteNonNegativeNumber(cohereTokens['input_tokens']);
      const outTok = toFiniteNonNegativeNumber(cohereTokens['output_tokens']);
      if (inTok !== undefined) {
        promptTokens = promptTokens ?? inTok;
        hasUsage = true;
      }
      if (outTok !== undefined) {
        completionTokens = completionTokens ?? outTok;
        hasUsage = true;
      }
    }
  }

  // Anthropic SSE message_start: { type: 'message_start', message: { model, usage: { input_tokens, output_tokens } } }
  const msgObj = isRecord(obj['message']) ? obj['message'] : null;
  if (msgObj) {
    model = model ?? asNonEmptyString(msgObj['model']);
    const msgUsage = isRecord(msgObj['usage']) ? msgObj['usage'] : null;
    if (msgUsage) {
      hasRecognizedShape = true;
      const inTok = toFiniteNonNegativeNumber(msgUsage['input_tokens']);
      const outTok = toFiniteNonNegativeNumber(msgUsage['output_tokens']);
      if (inTok !== undefined) {
        promptTokens = promptTokens ?? inTok;
        hasUsage = true;
      }
      if (outTok !== undefined) {
        completionTokens = completionTokens ?? outTok;
        hasUsage = true;
      }
    }
  }

  // Gemini usageMetadata
  const usageMeta = isRecord(obj['usageMetadata']) ? obj['usageMetadata'] : null;
  if (usageMeta) {
    hasRecognizedShape = true;
    const pGem = toFiniteNonNegativeNumber(usageMeta['promptTokenCount']);
    const cGem = toFiniteNonNegativeNumber(usageMeta['candidatesTokenCount']);
    const tGem = toFiniteNonNegativeNumber(usageMeta['totalTokenCount']);
    if (pGem !== undefined) {
      promptTokens = pGem;
      hasUsage = true;
    }
    if (cGem !== undefined) {
      completionTokens = cGem;
      hasUsage = true;
    }
    if (tGem !== undefined) {
      totalTokens = tGem;
      hasUsage = true;
    }
  }

  // Ollama prompt_eval_count / eval_count
  const pOllama = toFiniteNonNegativeNumber(obj['prompt_eval_count']);
  const cOllama = toFiniteNonNegativeNumber(obj['eval_count']);
  if (pOllama !== undefined) {
    promptTokens = pOllama;
    hasUsage = true;
    hasRecognizedShape = true;
  }
  if (cOllama !== undefined) {
    completionTokens = cOllama;
    hasUsage = true;
    hasRecognizedShape = true;
  }

  // Cohere v1 meta.billed_units / meta.tokens (or response.meta.*)
  const respObj = isRecord(obj['response']) ? obj['response'] : null;
  if (respObj) {
    model = model ?? asNonEmptyString(respObj['model']);
  }
  const meta = isRecord(obj['meta'])
    ? obj['meta']
    : respObj && isRecord(respObj['meta'])
      ? respObj['meta']
      : null;
  if (meta) {
    const unitSource = isRecord(meta['tokens'])
      ? meta['tokens']
      : isRecord(meta['billed_units'])
        ? meta['billed_units']
        : null;
    if (unitSource) {
      hasRecognizedShape = true;
      const inTok = toFiniteNonNegativeNumber(unitSource['input_tokens']);
      const outTok = toFiniteNonNegativeNumber(unitSource['output_tokens']);
      if (inTok !== undefined) {
        promptTokens = promptTokens ?? inTok;
        hasUsage = true;
      }
      if (outTok !== undefined) {
        completionTokens = completionTokens ?? outTok;
        hasUsage = true;
      }
    }
  }

  // Cohere v2 streaming delta.usage
  const delta = isRecord(obj['delta']) ? obj['delta'] : null;
  if (delta && isRecord(delta['usage'])) {
    const nested = extractFieldsFromObject({ usage: delta['usage'] });
    if (nested.hasUsage) {
      promptTokens = promptTokens ?? nested.promptTokens;
      completionTokens = completionTokens ?? nested.completionTokens;
      totalTokens = totalTokens ?? nested.totalTokens;
      hasUsage = true;
      hasRecognizedShape = true;
    }
  }

  return {
    model,
    promptTokens,
    completionTokens,
    totalTokens,
    hasUsage,
    hasRecognizedShape,
  };
}

function parseStreamingChunks(text: string): JsonRecord[] | null {
  const lines = text.split(/\r?\n/);
  const chunks: JsonRecord[] = [];
  let sawSseDataPrefix = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('data:')) {
      sawSseDataPrefix = true;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      const parsed = safeParseJson(payload);
      if (parsed) chunks.push(parsed);
    }
  }

  if (sawSseDataPrefix) {
    return chunks.length > 0 ? chunks : null;
  }

  // Fallback for NDJSON streams (e.g., Ollama /api/chat streaming)
  if (lines.length > 1) {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const parsed = safeParseJson(line);
      if (parsed) chunks.push(parsed);
    }
    if (chunks.length > 1) {
      return chunks;
    }
  }

  return null;
}

/**
 * Extracts normalized token usage, model, streaming state, and estimated USD cost
 * from an LLM JSON or SSE/NDJSON response payload.
 */
export function extractLlmResponseMetrics(
  provider: LlmMetrics['provider'],
  fallbackModel: string,
  bodyTextOrJson: unknown,
  ttftMs?: number,
): LlmMetrics | null {
  try {
    if (bodyTextOrJson === undefined || bodyTextOrJson === null) return null;

    let streaming: boolean | undefined;
    let objects: JsonRecord[] = [];

    if (isRecord(bodyTextOrJson)) {
      objects = [bodyTextOrJson];
    } else if (typeof bodyTextOrJson === 'string') {
      const single = safeParseJson(bodyTextOrJson);
      if (single) {
        objects = [single];
      } else {
        const streamChunks = parseStreamingChunks(bodyTextOrJson);
        if (!streamChunks || streamChunks.length === 0) return null;
        objects = streamChunks;
        streaming = true;
      }
    } else {
      return null;
    }

    let resolvedModel: string | undefined;
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let totalTokens: number | undefined;
    let hasUsage = false;
    let hasRecognizedShape = false;

    for (const obj of objects) {
      const fields = extractFieldsFromObject(obj);
      if (fields.model) resolvedModel = fields.model;
      if (fields.promptTokens !== undefined) promptTokens = fields.promptTokens;
      if (fields.completionTokens !== undefined) completionTokens = fields.completionTokens;
      if (fields.totalTokens !== undefined) totalTokens = fields.totalTokens;
      if (fields.hasUsage) hasUsage = true;
      if (fields.hasRecognizedShape) hasRecognizedShape = true;
    }

    if (!hasUsage && !hasRecognizedShape) {
      return null;
    }

    if (totalTokens === undefined && promptTokens !== undefined && completionTokens !== undefined) {
      totalTokens = promptTokens + completionTokens;
    }

    const model = resolvedModel ?? asNonEmptyString(fallbackModel) ?? 'unknown';
    const estimatedCostUsd =
      promptTokens !== undefined || completionTokens !== undefined
        ? estimateLlmCostUsd(provider, model, promptTokens ?? 0, completionTokens ?? 0)
        : provider === 'ollama'
          ? 0
          : undefined;

    const metrics: LlmMetrics = {
      provider,
      model,
    };

    if (promptTokens !== undefined) metrics.promptTokens = promptTokens;
    if (completionTokens !== undefined) metrics.completionTokens = completionTokens;
    if (totalTokens !== undefined) metrics.totalTokens = totalTokens;
    if (estimatedCostUsd !== undefined) metrics.estimatedCostUsd = estimatedCostUsd;
    if (typeof ttftMs === 'number' && Number.isFinite(ttftMs) && ttftMs >= 0) {
      metrics.ttftMs = ttftMs;
    }
    if (streaming !== undefined) metrics.streaming = streaming;

    return metrics;
  } catch {
    return null;
  }
}
