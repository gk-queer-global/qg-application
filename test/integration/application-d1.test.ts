import { Principal } from '@queerglobal/hub-edge';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { Application } from '../../app/server/application.server';
import { Decision } from '../../app/server/decision.server';
import { FakeExecutionContext } from '../support/fakes';
import { apiRequest, cookiePair, pageRequest } from '../support/requests';

/** The composition root exactly as workers/app.ts builds it, on the real local D1 binding. */
const application = (request = pageRequest('GET', '/')) => Application.create(env, new FakeExecutionContext(), request);
const unique = () => `w${crypto.randomUUID().replaceAll('-', '')}`;

describe('Application on local D1 (workerd)', () => {
  it('runs the API contract flow against D1', async () => {
    const word = unique();
    const created = await application().hub.handle(apiRequest('POST', '/api/resource', { json: { title: `Clinic ${word}`, kind: 'medical', link: 'https://example.org' } }));
    expect(created.status).toBe(201);
    const record = (await created.json()) as { id: string; status: string; createdAt: string };
    expect(record.status).toBe('pending');
    expect(record.createdAt).toMatch(/Z$/u);

    expect((await application().hub.handle(apiRequest('GET', `/api/resource/${record.id}`))).status).toBe(404);
    const queue = (await (await application().hub.handle(apiRequest('GET', '/api/resource?status=pending', { token: env.ADMIN_TOKEN }))).json()) as { items: { id: string }[] };
    expect(queue.items.map((item) => item.id)).toContain(record.id);

    expect((await application().hub.handle(apiRequest('POST', `/api/resource/${record.id}/approve`, { token: env.ADMIN_TOKEN }))).status).toBe(200);
    const listed = (await (await application().hub.handle(apiRequest('GET', `/api/resource?q=${word}`))).json()) as { items: { id: string }[]; total: number };
    expect(listed).toMatchObject({ total: 1, items: [{ id: record.id }] });
    expect((await application().hub.handle(apiRequest('POST', `/api/resource/${record.id}/reject`, { token: env.ADMIN_TOKEN }))).status).toBe(409);
  });

  it('stores the row in the layout and with the search text the adapter needs', async () => {
    const word = unique();
    const resource = await application().directory.submit({ title: `Shelter ${word}`, kind: 'housing', description: 'Emergency BEDS' });
    const row = await env.DB.prepare('SELECT status, body, search_text, version, schema_version FROM resource WHERE id = ?').bind(resource.id).first<Record<string, unknown>>();
    expect(row).toMatchObject({ status: 'pending', version: 1, schema_version: 'v1.0.0', search_text: `shelter ${word}\nemergency beds` });
    expect(JSON.parse(String(row?.['body']))).toEqual({ title: `Shelter ${word}`, kind: 'housing', description: 'Emergency BEDS' });
  });

  it('serves pages and API from the same data: a page decision is visible through the API', async () => {
    const word = unique();
    const { directory } = application();
    const housing = await directory.submit({ title: `Beds ${word}`, kind: 'housing', description: 'youth' });
    const legal = await directory.submit({ title: `Aid ${word}`, kind: 'legal' });
    await directory.decide(housing.id, Decision.APPROVE, Principal.admin());
    await directory.decide(legal.id, Decision.REJECT, Principal.admin());

    const search = await application().directory.search(new URLSearchParams(`q=${word}`));
    expect(search.items.map((resource) => resource.id)).toEqual([housing.id]);
    expect((await application().directory.search(new URLSearchParams(`q=${word}&kind=legal`))).total).toBe(0);
    const viaApi = (await (await application().hub.handle(apiRequest('GET', `/api/resource/${legal.id}`, { token: env.ADMIN_TOKEN }))).json()) as { status: string };
    expect(viaApi.status).toBe('rejected');
  });

  it('keeps concurrent page decisions consistent (optimistic locking in D1)', async () => {
    const resource = await application().directory.submit({ title: `Race ${unique()}`, kind: 'event' });
    const outcomes = await Promise.allSettled(
      [Decision.APPROVE, Decision.REJECT, Decision.APPROVE].map((decision) => application().directory.decide(resource.id, decision, Principal.admin())),
    );
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
  });

  it('signs admins in with Web Crypto-signed cookies in workerd', async () => {
    const login = pageRequest('POST', '/admin/login');
    const setCookie = await application(login).admin.signIn(env.ADMIN_TOKEN);
    expect(setCookie).toContain('Secure');
    const cookie = cookiePair(setCookie);
    expect((await application().admin.principalOf(pageRequest('GET', '/admin', { cookie }))).isAdmin).toBe(true);
    expect((await application().admin.principalOf(pageRequest('GET', '/admin', { cookie: `${cookie}x` }))).isAdmin).toBe(false);
  });
});
