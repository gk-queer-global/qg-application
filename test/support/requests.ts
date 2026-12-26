/** Origin used by in-process tests. */
export const TEST_ORIGIN = 'https://qg.test';

/** A JSON API request. */
export function apiRequest(method: string, path: string, init: { json?: unknown; token?: string } = {}): Request {
  const headers = new Headers();
  if (init.token !== undefined) headers.set('Authorization', `Bearer ${init.token}`);
  let body: string | undefined;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set('Content-Type', 'application/json');
  }
  return new Request(`${TEST_ORIGIN}${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
}

/** A page request, optionally carrying cookies and form fields. */
export function pageRequest(method: string, path: string, init: { form?: Record<string, string>; cookie?: string; headers?: Record<string, string> } = {}): Request {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set('Cookie', init.cookie);
  const body = init.form ? new URLSearchParams(init.form) : undefined;
  return new Request(`${TEST_ORIGIN}${path}`, { method, headers, ...(body ? { body } : {}) });
}

/** The `name=value` part of a `Set-Cookie` header, for sending back. */
export function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? '';
}
