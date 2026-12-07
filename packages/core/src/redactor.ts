export const SENSITIVE_KEY = /authorization|cookie|set-cookie|token|secret|password|passwd|api[-_]?key|credit/i;

export const REDACTED = '[REDACTED]';

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

export function redactHeaders(
  headers: Record<string, string | string[] | number | undefined> | Headers,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    headers.forEach((value, key) => {
      const k = key.toLowerCase();
      out[k] = isSensitiveKey(k) ? REDACTED : value;
    });
    return out;
  }

  for (const [rawKey, rawVal] of Object.entries(headers)) {
    if (rawVal === undefined) continue;
    const key = rawKey.toLowerCase();
    if (isSensitiveKey(key)) {
      out[key] = REDACTED;
    } else if (Array.isArray(rawVal)) {
      out[key] = rawVal.join(', ');
    } else {
      out[key] = String(rawVal);
    }
  }
  return out;
}

export function redactQuery(
  params: URLSearchParams | Record<string, unknown>,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (params instanceof URLSearchParams) {
    params.forEach((value, key) => {
      out[key] = isSensitiveKey(key) ? REDACTED : value;
    });
    return out;
  }

  for (const [key, rawVal] of Object.entries(params)) {
    if (rawVal === undefined || rawVal === null) continue;
    if (isSensitiveKey(key)) {
      out[key] = REDACTED;
    } else if (Array.isArray(rawVal)) {
      out[key] = rawVal.map((v) => String(v)).join(', ');
    } else {
      out[key] = String(rawVal);
    }
  }
  return out;
}

export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.search) return parsed.toString();
    let changed = false;
    const nextParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      if (isSensitiveKey(key)) {
        nextParams.append(key, REDACTED);
        changed = true;
      } else {
        nextParams.append(key, value);
      }
    });
    if (changed) {
      parsed.search = nextParams.toString();
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

export function redactAttributes(
  attrs: Record<string, string | number | boolean | null>,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (isSensitiveKey(key)) {
      out[key] = REDACTED;
    } else if (typeof value === 'string' && (key === 'http.url' || key === 'url')) {
      out[key] = redactUrl(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function redactDeep(value: unknown, depth = 4): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (depth <= 0) return '[MaxDepth]';
  if (Array.isArray(value)) {
    return value.map((item) => redactDeep(item, depth - 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(key)) {
      out[key] = REDACTED;
    } else {
      out[key] = redactDeep(val, depth - 1);
    }
  }
  return out;
}
