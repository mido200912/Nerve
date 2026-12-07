import { describe, expect, it } from 'vitest';
import { REDACTED, redactHeaders, redactUrl } from '../src/redactor';

describe('redactor', () => {
  it('masks sensitive headers while keeping non-sensitive headers intact', () => {
    const result = redactHeaders({
      Authorization: 'Bearer super-secret',
      Cookie: 'session=xyz',
      'X-Api-Key': 'key-123',
      Accept: 'application/json',
    });

    expect(result.authorization).toBe(REDACTED);
    expect(result.cookie).toBe(REDACTED);
    expect(result['x-api-key']).toBe(REDACTED);
    expect(result.accept).toBe('application/json');
  });

  it('masks sensitive query parameters in URLs while preserving others', () => {
    const out = redactUrl('http://a/b?token=abc&page=2');
    expect(out).not.toContain('abc');
    expect(out).toContain('page=2');
    expect(out).toContain('REDACTED');
  });
});
