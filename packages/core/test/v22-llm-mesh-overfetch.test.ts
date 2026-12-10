import { describe, expect, it } from 'vitest';
import type { Span, Trace } from '@nerve-xray/shared';
import {
  detectLlmProvider,
  estimateLlmCostUsd,
  extractLlmRequestMeta,
  extractLlmResponseMetrics,
} from '../src/collectors/llm.js';
import {
  formatTraceparent,
  linkDistributedTraces,
  parseTraceparent,
} from '../src/traceparent.js';
import { analyzeV22Anomalies } from '../src/analyzers/v22.js';

function makeSpan(overrides: Partial<Span> & Pick<Span, 'id' | 'kind'>): Span {
  return {
    traceId: 'trace-1',
    parentId: 'root',
    name: 'span',
    startTime: 0,
    endTime: 10,
    durationMs: 10,
    status: 'ok',
    attributes: {},
    ...overrides,
  };
}

function makeTrace(overrides: Partial<Trace> & Pick<Trace, 'id'>): Trace {
  return {
    method: 'GET',
    route: '/api/test',
    statusCode: 200,
    startedAt: 1000,
    durationMs: 100,
    status: 'ok',
    spans: [],
    anomalies: [],
    metadata: { headers: {}, query: {} },
    ...overrides,
  };
}

describe('LLM Collector (v2.2.0)', () => {
  it('detects all supported LLM providers from URLs', () => {
    expect(detectLlmProvider('https://api.openai.com/v1/chat/completions')).toBe('openai');
    expect(detectLlmProvider('https://api.anthropic.com/v1/messages')).toBe('anthropic');
    expect(
      detectLlmProvider(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      ),
    ).toBe('gemini');
    expect(
      detectLlmProvider(
        'https://us-central1-aiplatform.googleapis.com/v1/projects/p/locations/us-central1/publishers/google/models/gemini-2.5-pro:generateContent',
      ),
    ).toBe('gemini');
    expect(detectLlmProvider('https://api.mistral.ai/v1/chat/completions')).toBe('mistral');
    expect(detectLlmProvider('https://api.cohere.com/v2/chat')).toBe('cohere');
    expect(detectLlmProvider('https://api.cohere.ai/v1/chat')).toBe('cohere');
    expect(detectLlmProvider('http://localhost:11434/api/chat')).toBe('ollama');
    expect(detectLlmProvider('http://127.0.0.1:11434/api/generate')).toBe('ollama');
    expect(detectLlmProvider('https://api.github.com/users')).toBeNull();
    expect(detectLlmProvider('')).toBeNull();
  });

  it('extracts request metadata including Gemini URL models and Ollama /api/chat payloads', () => {
    expect(
      extractLlmRequestMeta('https://api.openai.com/v1/chat/completions', {
        model: 'gpt-4o',
        stream: true,
      }),
    ).toEqual({
      provider: 'openai',
      model: 'gpt-4o',
      streaming: true,
    });

    expect(
      extractLlmRequestMeta(
        'https://api.anthropic.com/v1/messages',
        JSON.stringify({ model: 'claude-3-7-sonnet-20250219', stream: false }),
      ),
    ).toEqual({
      provider: 'anthropic',
      model: 'claude-3-7-sonnet-20250219',
      streaming: false,
    });

    expect(
      extractLlmRequestMeta(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse',
        { contents: [{ parts: [{ text: 'hi' }] }] },
      ),
    ).toEqual({
      provider: 'gemini',
      model: 'gemini-2.5-pro',
      streaming: true,
    });

    expect(
      extractLlmRequestMeta('http://gpu-box.internal:8080/api/chat', {
        model: 'llama3.2:latest',
        messages: [{ role: 'user', content: 'hello' }],
      }),
    ).toEqual({
      provider: 'ollama',
      model: 'llama3.2:latest',
    });

    expect(
      extractLlmRequestMeta('http://gpu-box.internal:8080/api/generate', {
        model: 'qwen2.5:14b',
        prompt: 'explain',
        stream: true,
      }),
    ).toEqual({
      provider: 'ollama',
      model: 'qwen2.5:14b',
      streaming: true,
    });

    expect(extractLlmRequestMeta('https://example.com/health', '{bad json')).toBeNull();
  });

  it('calculates accurate USD costs per 1M tokens and returns 0 for ollama', () => {
    // gpt-4o: $2.50/1M in, $10.00/1M out
    expect(estimateLlmCostUsd('openai', 'gpt-4o', 1_000_000, 500_000)).toBeCloseTo(7.5, 6);
    // gpt-4o-mini: $0.15/1M in, $0.60/1M out (must not match gpt-4o)
    expect(estimateLlmCostUsd('openai', 'gpt-4o-mini-2024-07-18', 1_000_000, 1_000_000)).toBeCloseTo(
      0.75,
      6,
    );
    // o1 & o3-mini
    expect(estimateLlmCostUsd('openai', 'o1', 100_000, 100_000)).toBeCloseTo(7.5, 6);
    expect(estimateLlmCostUsd('openai', 'o3-mini', 1_000_000, 1_000_000)).toBeCloseTo(5.5, 6);
    // Anthropic
    expect(estimateLlmCostUsd('anthropic', 'claude-3-5-sonnet-20241022', 1_000_000, 1_000_000)).toBeCloseTo(
      18.0,
      6,
    );
    expect(estimateLlmCostUsd('anthropic', 'claude-3-7-sonnet-20250219', 500_000, 500_000)).toBeCloseTo(
      9.0,
      6,
    );
    expect(estimateLlmCostUsd('anthropic', 'claude-3-5-haiku-20241022', 1_000_000, 1_000_000)).toBeCloseTo(
      4.8,
      6,
    );
    // Gemini
    expect(estimateLlmCostUsd('gemini', 'gemini-2.5-pro', 1_000_000, 1_000_000)).toBeCloseTo(11.25, 6);
    expect(estimateLlmCostUsd('gemini', 'gemini-2.5-flash', 1_000_000, 1_000_000)).toBeCloseTo(0.75, 6);
    // Mistral & Cohere
    expect(estimateLlmCostUsd('mistral', 'mistral-large-latest', 1_000_000, 1_000_000)).toBeCloseTo(
      8.0,
      6,
    );
    expect(estimateLlmCostUsd('cohere', 'command-r-plus', 1_000_000, 1_000_000)).toBeCloseTo(12.5, 6);
    // Ollama always 0
    expect(estimateLlmCostUsd('ollama', 'llama3.2', 50_000, 20_000)).toBe(0);
    // Unknown model & non-finite inputs
    expect(estimateLlmCostUsd('openai', 'totally-unknown-model', 1000, 1000)).toBeUndefined();
    expect(estimateLlmCostUsd('openai', 'gpt-4o', Number.NaN, 100)).toBeUndefined();
  });

  it('extracts metrics from OpenAI, Anthropic, Gemini, Ollama, Mistral, Cohere JSON and SSE payloads', () => {
    const openai = extractLlmResponseMetrics(
      'openai',
      'gpt-4o',
      {
        model: 'gpt-4o',
        usage: { prompt_tokens: 2000, completion_tokens: 500, total_tokens: 2500 },
      },
      120,
    );
    expect(openai).toEqual({
      provider: 'openai',
      model: 'gpt-4o',
      promptTokens: 2000,
      completionTokens: 500,
      totalTokens: 2500,
      estimatedCostUsd: 0.01,
      ttftMs: 120,
    });

    const openaiSse = [
      'data: {"id":"1","model":"gpt-4o-mini","choices":[{"delta":{"content":"Hi"}}]}',
      '',
      'data: {"id":"1","model":"gpt-4o-mini","choices":[],"usage":{"prompt_tokens":1000,"completion_tokens":200,"total_tokens":1200}}',
      '',
      'data: [DONE]',
    ].join('\n');
    expect(extractLlmResponseMetrics('openai', 'gpt-4o-mini', openaiSse, 45)).toEqual({
      provider: 'openai',
      model: 'gpt-4o-mini',
      promptTokens: 1000,
      completionTokens: 200,
      totalTokens: 1200,
      estimatedCostUsd: 0.00027,
      ttftMs: 45,
      streaming: true,
    });

    const anthropicSse = [
      'event: message_start',
      'data: {"type":"message_start","message":{"model":"claude-3-5-sonnet-20241022","usage":{"input_tokens":1500,"output_tokens":1}}}',
      'event: message_delta',
      'data: {"type":"message_delta","usage":{"output_tokens":400}}',
    ].join('\n');
    expect(extractLlmResponseMetrics('anthropic', 'claude-3-5-sonnet', anthropicSse)).toEqual({
      provider: 'anthropic',
      model: 'claude-3-5-sonnet-20241022',
      promptTokens: 1500,
      completionTokens: 400,
      totalTokens: 1900,
      estimatedCostUsd: 0.0105,
      streaming: true,
    });

    const gemini = extractLlmResponseMetrics('gemini', 'gemini-2.5-flash', {
      modelVersion: 'gemini-2.5-flash',
      usageMetadata: {
        promptTokenCount: 1000,
        candidatesTokenCount: 500,
        totalTokenCount: 1500,
      },
    });
    expect(gemini).toEqual({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
      estimatedCostUsd: 0.00045,
    });

    const ollamaNdjson = [
      '{"model":"llama3.2","response":"Hello","done":false}',
      '{"model":"llama3.2","response":"","done":true,"prompt_eval_count":42,"eval_count":18}',
    ].join('\n');
    expect(extractLlmResponseMetrics('ollama', 'llama3.2', ollamaNdjson)).toEqual({
      provider: 'ollama',
      model: 'llama3.2',
      promptTokens: 42,
      completionTokens: 18,
      totalTokens: 60,
      estimatedCostUsd: 0,
      streaming: true,
    });

    const cohere = extractLlmResponseMetrics('cohere', 'command-r-plus', {
      meta: { billed_units: { input_tokens: 1000, output_tokens: 500 } },
    });
    expect(cohere).toEqual({
      provider: 'cohere',
      model: 'command-r-plus',
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
      estimatedCostUsd: 0.0075,
    });

    expect(extractLlmResponseMetrics('openai', 'gpt-4o', 'not-valid-json')).toBeNull();
    expect(extractLlmResponseMetrics('openai', 'gpt-4o', null)).toBeNull();
  });
});

describe('W3C Traceparent & Distributed Trace Mesh (v2.2.0)', () => {
  it('strictly parses valid traceparent headers and rejects malformed or all-zero IDs', () => {
    expect(
      parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'),
    ).toEqual({
      version: '00',
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      parentId: '00f067aa0ba902b7',
      flags: '01',
    });

    expect(
      parseTraceparent(['  00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00  ']),
    ).toEqual({
      version: '00',
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      parentId: '00f067aa0ba902b7',
      flags: '00',
    });

    // All-zero traceId or parentId
    expect(
      parseTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01'),
    ).toBeNull();
    expect(
      parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01'),
    ).toBeNull();
    // Invalid version / uppercase / short / undefined
    expect(
      parseTraceparent('01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'),
    ).toBeNull();
    expect(
      parseTraceparent('00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01'),
    ).toBeNull();
    expect(parseTraceparent('bad-header')).toBeNull();
    expect(parseTraceparent(undefined)).toBeNull();
  });

  it('deterministically formats UUIDs, arbitrary strings, and zero IDs into valid traceparent headers', () => {
    const fromUuid = formatTraceparent(
      '550e8400-e29b-41d4-a716-446655440000',
      '00f067aa0ba902b7',
      true,
    );
    expect(fromUuid).toBe('00-550e8400e29b41d4a716446655440000-00f067aa0ba902b7-01');
    expect(parseTraceparent(fromUuid)).not.toBeNull();

    const arb1 = formatTraceparent('req-custom-1', 'span-alpha', false);
    const arb2 = formatTraceparent('req-custom-1', 'span-alpha', false);
    expect(arb1).toBe(arb2);
    expect(parseTraceparent(arb1)).toMatchObject({ version: '00', flags: '00' });

    const fromZeros = formatTraceparent(
      '00000000-0000-0000-0000-000000000000',
      '0000000000000000',
    );
    expect(parseTraceparent(fromZeros)).not.toBeNull();
  });

  it('links distributed traces via parentTraceId, traceparent, and http-out spans (multi-hop)', () => {
    const tpAB = '00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1111111111111111-01';
    const tpBC = '00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-2222222222222222-01';

    const serviceA = makeTrace({
      id: 'trace-a',
      startedAt: 1000,
      spans: [
        makeSpan({
          id: 'span-a-out',
          traceId: 'trace-a',
          kind: 'http-out',
          attributes: { traceparent: tpAB },
        }),
      ],
    });

    const serviceB = makeTrace({
      id: 'trace-b',
      startedAt: 1010,
      traceparent: tpAB,
      spans: [
        makeSpan({
          id: 'span-b-out',
          traceId: 'trace-b',
          kind: 'http-out',
          attributes: { traceparent: tpBC },
        }),
      ],
    });

    const serviceC = makeTrace({
      id: 'trace-c',
      startedAt: 1020,
      traceparent: tpBC,
    });

    const serviceD = makeTrace({
      id: 'trace-d',
      startedAt: 1030,
      parentTraceId: 'trace-b',
    });

    const links = linkDistributedTraces([serviceA, serviceB, serviceC, serviceD]);
    expect(links).toEqual([
      {
        parentTraceId: 'trace-a',
        childTraceId: 'trace-b',
        remoteTraceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
      {
        parentTraceId: 'trace-b',
        childTraceId: 'trace-c',
        remoteTraceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
      {
        parentTraceId: 'trace-b',
        childTraceId: 'trace-d',
        remoteTraceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
    ]);
  });
});

describe('v2.2.0 Analyzers (LLM_STORM, EXPENSIVE_LLM, OVERFETCH_PAYLOAD)', () => {
  it('detects LLM_STORM warning (3-4 calls) and critical (>= 5 calls or >= 2000ms)', () => {
    const warnTrace = makeTrace({
      id: 't-storm-warn',
      spans: [
        makeSpan({ id: 'l1', kind: 'llm', durationMs: 300, startTime: 0, endTime: 300 }),
        makeSpan({ id: 'l2', kind: 'llm', durationMs: 350, startTime: 300, endTime: 650 }),
        makeSpan({ id: 'l3', kind: 'llm', durationMs: 250, startTime: 650, endTime: 900 }),
      ],
    });
    const warnAnomalies = analyzeV22Anomalies(warnTrace);
    const stormWarn = warnAnomalies.find((a) => a.type === 'LLM_STORM');
    expect(stormWarn).toBeDefined();
    expect(stormWarn?.severity).toBe('warning');
    expect(stormWarn?.affectedSpanIds).toEqual(['l1', 'l2', 'l3']);

    const critCountTrace = makeTrace({
      id: 't-storm-crit-count',
      spans: [1, 2, 3, 4, 5].map((i) =>
        makeSpan({ id: `l${i}`, kind: 'llm', durationMs: 100, startTime: i * 100 }),
      ),
    });
    expect(analyzeV22Anomalies(critCountTrace).find((a) => a.type === 'LLM_STORM')?.severity).toBe(
      'critical',
    );

    const critDurationTrace = makeTrace({
      id: 't-storm-crit-dur',
      spans: [
        makeSpan({ id: 'l1', kind: 'llm', durationMs: 800, startTime: 0 }),
        makeSpan({ id: 'l2', kind: 'llm', durationMs: 700, startTime: 800 }),
        makeSpan({ id: 'l3', kind: 'llm', durationMs: 600, startTime: 1500 }),
      ],
    });
    expect(
      analyzeV22Anomalies(critDurationTrace).find((a) => a.type === 'LLM_STORM')?.severity,
    ).toBe('critical');

    const okTrace = makeTrace({
      id: 't-storm-ok',
      spans: [
        makeSpan({ id: 'l1', kind: 'llm', durationMs: 200 }),
        makeSpan({ id: 'l2', kind: 'llm', durationMs: 200 }),
      ],
    });
    expect(analyzeV22Anomalies(okTrace)).toHaveLength(0);
  });

  it('detects EXPENSIVE_LLM via cost thresholds and 8000+ token threshold', () => {
    const warnByCost = makeTrace({
      id: 't-cost-warn',
      spans: [
        makeSpan({
          id: 'l1',
          kind: 'llm',
          attributes: { 'llm.cost_usd': 0.03, 'llm.total_tokens': 2000 },
        }),
      ],
    });
    expect(analyzeV22Anomalies(warnByCost).find((a) => a.type === 'EXPENSIVE_LLM')?.severity).toBe(
      'warning',
    );

    const critByCost = makeTrace({
      id: 't-cost-crit',
      spans: [
        makeSpan({
          id: 'l1',
          kind: 'llm',
          attributes: {
            'llm.provider': 'openai',
            'llm.model': 'o1',
            'llm.prompt_tokens': 5000,
            'llm.completion_tokens': 1000,
          },
        }),
      ],
    });
    // o1: 5k * $15/1M + 1k * $60/1M = 0.075 + 0.06 = $0.135 >= $0.10
    expect(analyzeV22Anomalies(critByCost).find((a) => a.type === 'EXPENSIVE_LLM')?.severity).toBe(
      'critical',
    );

    const warnByTokens = makeTrace({
      id: 't-tok-warn',
      spans: [
        makeSpan({
          id: 'l1',
          kind: 'llm',
          attributes: { 'llm.total_tokens': 8500, 'llm.cost_usd': 0.005 },
        }),
      ],
    });
    expect(analyzeV22Anomalies(warnByTokens).find((a) => a.type === 'EXPENSIVE_LLM')?.severity).toBe(
      'warning',
    );
  });

  it('detects OVERFETCH_PAYLOAD for oversized HTTP responseBytes and slow/large SELECT * queries', () => {
    const warnPayload = makeTrace({
      id: 't-payload-warn',
      responseBytes: 600_000,
      spans: [makeSpan({ id: 'root', kind: 'http-in', parentId: null })],
    });
    const warnRes = analyzeV22Anomalies(warnPayload);
    expect(warnRes.find((a) => a.type === 'OVERFETCH_PAYLOAD')?.severity).toBe('warning');

    const critPayload = makeTrace({
      id: 't-payload-crit',
      responseBytes: 2_500_000,
      spans: [makeSpan({ id: 'root', kind: 'http-in', parentId: null })],
    });
    expect(
      analyzeV22Anomalies(critPayload).find((a) => a.type === 'OVERFETCH_PAYLOAD')?.severity,
    ).toBe('critical');

    const slowSelectStar = makeTrace({
      id: 't-select-slow',
      spans: [
        makeSpan({
          id: 'db1',
          kind: 'db',
          durationMs: 45,
          attributes: { 'db.statement': 'SELECT * FROM orders WHERE user_id = ?' },
        }),
      ],
    });
    const slowRes = analyzeV22Anomalies(slowSelectStar);
    expect(slowRes.find((a) => a.type === 'OVERFETCH_PAYLOAD')?.affectedSpanIds).toEqual(['db1']);

    const manyRowsSelectStar = makeTrace({
      id: 't-select-rows',
      spans: [
        makeSpan({
          id: 'db2',
          kind: 'db',
          durationMs: 12,
          attributes: { 'db.statement': 'SELECT u.* FROM users u', 'db.rows': 250 },
        }),
      ],
    });
    expect(
      analyzeV22Anomalies(manyRowsSelectStar).find((a) => a.type === 'OVERFETCH_PAYLOAD')
        ?.affectedSpanIds,
    ).toEqual(['db2']);

    const safeQueries = makeTrace({
      id: 't-safe',
      responseBytes: 1024,
      spans: [
        makeSpan({
          id: 'db3',
          kind: 'db',
          durationMs: 80,
          attributes: { 'db.statement': 'SELECT id, email FROM users', 'db.rows': 500 },
        }),
        makeSpan({
          id: 'db4',
          kind: 'db',
          durationMs: 60,
          attributes: { 'db.statement': 'SELECT COUNT(*) FROM orders', 'db.rows': 1 },
        }),
        makeSpan({
          id: 'db5',
          kind: 'db',
          durationMs: 10,
          attributes: { 'db.statement': 'SELECT * FROM settings', 'db.rows': 5 },
        }),
      ],
    });
    expect(analyzeV22Anomalies(safeQueries)).toHaveLength(0);
  });
});
