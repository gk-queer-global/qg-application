import { describe, expect, it, vi } from 'vitest';
import { withStagingAccess } from '../../workers/staging-access';

const password = 'local-test-password';
const basic = 'Basic ' + btoa('reviewer:' + password);
const url = 'https://staging.example.org/assets/app.js';

describe('staging HTTP authentication', () => {
  it.each([undefined, 'Basic malformed', 'Basic ' + btoa('someone:' + password)])('challenges unauthorized access', async header => {
    const serve = vi.fn();
    const request = new Request(url, { headers: header ? { Authorization: header } : {} });
    const response = await withStagingAccess(request, password, serve, 'a'.repeat(40));
    expect(response.headers.has('X-QG-Revision')).toBe(false);
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('Basic');
    expect(await response.text()).toBe('');
    expect(serve).not.toHaveBeenCalled();
  });
  it('fails closed when the binding is missing', async () => {
    const request = new Request(url, { headers: { Authorization: basic } });
    expect((await withStagingAccess(request, undefined, vi.fn())).status).toBe(401);
  });
  it.each([false, true])('strips the staging credential and preserves application authorization', async api => {
    const headers = new Headers({ Authorization: api ? 'Bearer test-admin' : basic });
    if (api) headers.set('X-Staging-Authorization', basic);
    const response = await withStagingAccess(new Request(url, { headers }), password, async clean => {
      expect(clean.headers.get('Authorization')).toBe(api ? 'Bearer test-admin' : null);
      expect(clean.headers.has('X-Staging-Authorization')).toBe(false);
      return new Response('fixture', { status: 201 });
    }, 'a'.repeat(40));
    expect(response.headers.get('X-QG-Revision')).toBe('a'.repeat(40));
    expect(response.status).toBe(201);
    expect(await response.text()).toBe('fixture');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
