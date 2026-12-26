import { BearerTokenAuthenticator } from '@queerglobal/hub-edge';
import { describe, expect, it } from 'vitest';
import { AdminGate, SignedCookieAdminSessionStore } from '../../app/server/admin-gate.server';
import { SignInRefusedError } from '../../app/server/errors.server';
import { FixedClock } from '../support/fakes';
import { cookiePair, pageRequest } from '../support/requests';

const TOKEN = 'unit-admin-token-0123456789';

const gateWith = (token: string | undefined, clock = new FixedClock(), secure = true) =>
  new AdminGate(new BearerTokenAuthenticator(token), new SignedCookieAdminSessionStore(token, clock, { secure }));

describe('AdminGate', () => {
  it('signs in with the admin token and recognises the session cookie', async () => {
    const gate = gateWith(TOKEN);
    const setCookie = await gate.signIn(`  ${TOKEN}  `);
    expect(setCookie).toMatch(/^qg_admin=/u);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('Max-Age=28800');
    expect(setCookie).not.toContain(TOKEN);
    expect((await gate.principalOf(pageRequest('GET', '/admin', { cookie: cookiePair(setCookie) }))).isAdmin).toBe(true);
  });

  it('leaves out Secure for plain-http local development', async () => {
    expect(await gateWith(TOKEN, new FixedClock(), false).signIn(TOKEN)).not.toContain('Secure');
  });

  it.each([['wrong-token'], [''], [undefined], [42]])('refuses %s', async (candidate) => {
    await expect(gateWith(TOKEN).signIn(candidate)).rejects.toBeInstanceOf(SignInRefusedError);
  });

  it('fails closed when no admin token is configured', async () => {
    const gate = gateWith(undefined);
    await expect(gate.signIn('anything')).rejects.toBeInstanceOf(SignInRefusedError);
    expect((await gate.principalOf(pageRequest('GET', '/admin', { cookie: 'qg_admin=forged' }))).isAdmin).toBe(false);
  });

  it('treats requests without a session as anonymous', async () => {
    expect((await gateWith(TOKEN).principalOf(pageRequest('GET', '/admin'))).isAdmin).toBe(false);
  });

  it('ends sessions on the server clock, whatever the browser keeps', async () => {
    const clock = new FixedClock();
    const gate = gateWith(TOKEN, clock);
    const cookie = cookiePair(await gate.signIn(TOKEN));
    clock.advance(8 * 60 * 60 * 1000 - 1);
    expect((await gate.principalOf(pageRequest('GET', '/', { cookie }))).isAdmin).toBe(true);
    clock.advance(1);
    expect((await gate.principalOf(pageRequest('GET', '/', { cookie }))).isAdmin).toBe(false);
  });

  it('rejects tampered cookies and cookies signed for another token', async () => {
    const gate = gateWith(TOKEN);
    const cookie = cookiePair(await gate.signIn(TOKEN));
    const [name, value = ''] = cookie.split('=');
    const [payload = '', signature = ''] = decodeURIComponent(value).split('.');
    const forgedPayload = btoa(JSON.stringify({ role: 'admin', expiresAt: Date.parse('2099-01-01') }));
    expect((await gate.principalOf(pageRequest('GET', '/', { cookie: `${name}=${encodeURIComponent(`${forgedPayload}.${signature}`)}` }))).isAdmin).toBe(false);
    expect((await gateWith('another-token-9876543210').principalOf(pageRequest('GET', '/', { cookie }))).isAdmin).toBe(false);
    expect(payload.length).toBeGreaterThan(0);
  });

  it('signs out by expiring the cookie', async () => {
    const setCookie = await gateWith(TOKEN).signOut();
    expect(setCookie).toMatch(/^qg_admin=;/u);
    expect(setCookie).toContain('Max-Age=0');
    expect(await gateWith(undefined).signOut()).toContain('Max-Age=0');
  });
});
