import { describe, expect, it } from 'vitest';
import { Decision } from '../../app/server/decision.server';
import { CrossSiteRequestError } from '../../app/server/errors.server';
import { SameOriginGuard } from '../../app/server/same-origin-guard.server';
import { SecurityHeaders } from '../../app/server/security-headers.server';

describe('Decision', () => {
  it('maps form intents to lifecycle transitions', () => {
    expect(Decision.parse('approve')).toBe(Decision.APPROVE);
    expect(Decision.parse('reject')?.action).toBe('reject');
    expect(Decision.parse('reject')?.outcome).toBe('Rejected');
  });

  it('refuses anything else', () => {
    expect(Decision.parse('delete')).toBeUndefined();
    expect(Decision.parse(null)).toBeUndefined();
    expect(Decision.parse(['approve'])).toBeUndefined();
  });
});

describe('SameOriginGuard', () => {
  const guard = new SameOriginGuard();
  const post = (headers: Record<string, string>) => new Request('https://qg.test/submit', { method: 'POST', headers });

  it('lets same-origin and header-less posts through', () => {
    expect(() => guard.assert(post({ Origin: 'https://qg.test' }))).not.toThrow();
    expect(() => guard.assert(post({ 'Sec-Fetch-Site': 'same-origin' }))).not.toThrow();
    expect(() => guard.assert(post({}))).not.toThrow();
  });

  it.each([
    [{ Origin: 'https://evil.example' }],
    [{ Origin: 'null' }],
    [{ 'Sec-Fetch-Site': 'cross-site' }],
    [{ 'Sec-Fetch-Site': 'same-site' }],
    [{ Origin: 'http://qg.test' }],
  ])('refuses %o', (headers) => {
    expect(() => guard.assert(post(headers))).toThrow(CrossSiteRequestError);
  });

  it('never blocks safe methods', () => {
    expect(() => guard.assert(new Request('https://qg.test/', { headers: { Origin: 'https://evil.example' } }))).not.toThrow();
  });
});

describe('SecurityHeaders', () => {
  it('sends a nonce-based CSP in production', () => {
    const security = SecurityHeaders.create({ strictCsp: true });
    const headers = new Headers();
    security.applyTo(headers);
    expect(security.nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/u);
    expect(headers.get('Content-Security-Policy')).toContain(`'nonce-${security.nonce}'`);
    expect(headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('uses a fresh nonce per response and a relaxed CSP in development', () => {
    expect(SecurityHeaders.create({ strictCsp: true }).nonce).not.toBe(SecurityHeaders.create({ strictCsp: true }).nonce);
    const headers = new Headers();
    SecurityHeaders.create({ strictCsp: false }).applyTo(headers);
    expect(headers.get('Content-Security-Policy')).not.toContain('script-src');
  });
});
