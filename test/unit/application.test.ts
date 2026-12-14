import { NotFoundError, Principal, UnauthorizedError, ValidationError, InvalidTransitionError } from '@queerglobal/hub-edge';
import { describe, expect, it } from 'vitest';
import { DESCRIPTORS } from '../../app/server/application.server';
import { Decision } from '../../app/server/decision.server';
import { memoryApplication, UNIT_ADMIN_TOKEN } from '../support/memory-application';
import { apiRequest, TEST_ORIGIN } from '../support/requests';

describe('Application wiring', () => {
  it('loads the Resource descriptor from YAML through the Vite plugin', () => {
    expect(DESCRIPTORS).toHaveLength(1);
    expect(DESCRIPTORS[0]).toMatchObject({ name: 'resource', apiName: 'api', schemaName: 'Resource', lifecycle: { initial: 'pending' }, query: { filters: ['kind'] } });
  });

  it('routes /health and /api to the hub and everything else to pages', () => {
    const { hub } = memoryApplication().build();
    expect(hub.owns(new URL(`${TEST_ORIGIN}/health`))).toBe(true);
    expect(hub.owns(new URL(`${TEST_ORIGIN}/api/resource/abc`))).toBe(true);
    expect(hub.owns(new URL(`${TEST_ORIGIN}/`))).toBe(false);
    expect(hub.owns(new URL(`${TEST_ORIGIN}/admin`))).toBe(false);
    expect(hub.owns(new URL(`${TEST_ORIGIN}/resources/abc`))).toBe(false);
  });

  it('serves the API flow: submit, hidden, approve, public', async () => {
    const { build } = memoryApplication();
    const created = await build().hub.handle(apiRequest('POST', '/api/resource', { json: { title: 'Clinic', kind: 'medical' } }));
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect((await build().hub.handle(apiRequest('GET', `/api/resource/${id}`))).status).toBe(404);
    expect((await build().hub.handle(apiRequest('POST', `/api/resource/${id}/approve`, { token: UNIT_ADMIN_TOKEN }))).status).toBe(200);
    expect((await build().hub.handle(apiRequest('GET', `/api/resource/${id}`))).status).toBe(200);
    expect((await build().hub.handle(apiRequest('DELETE', `/api/resource/${id}`, { token: UNIT_ADMIN_TOKEN }))).status).toBe(405);
  });

  it('fails closed without ADMIN_TOKEN', async () => {
    const { build } = memoryApplication({ adminToken: undefined });
    expect((await build().hub.handle(apiRequest('GET', '/api/resource?status=pending', { token: '' }))).status).toBe(401);
    expect((await build().hub.handle(apiRequest('GET', '/api/resource?status=pending', { token: 'undefined' }))).status).toBe(401);
  });

  it('treats an empty ADMIN_TOKEN like a missing one', async () => {
    const { build } = memoryApplication({ adminToken: '' });
    expect((await build().hub.handle(apiRequest('GET', '/api/resource?status=pending', { token: '' }))).status).toBe(401);
    await expect(build().admin.signIn('')).rejects.toThrow();
  });
});

describe('ResourceDirectory (pages and API share one service)', () => {
  const seed = async () => {
    const context = memoryApplication();
    const { directory } = context.build();
    const clinic = await directory.submit({ title: 'Youth clinic', kind: 'medical', description: 'Hormone care for youth' });
    context.clock.advance(1000);
    const fund = await directory.submit({ title: 'Name change fund', kind: 'financial' });
    context.clock.advance(1000);
    const hidden = await directory.submit({ title: 'Youth drop-in', kind: 'community' });
    await directory.decide(clinic.id, Decision.APPROVE, Principal.admin());
    await directory.decide(fund.id, Decision.APPROVE, Principal.admin());
    return { ...context, directory, clinic, fund, hidden };
  };

  it('lists approved resources newest first and ignores a status parameter', async () => {
    const { directory, clinic, fund } = await seed();
    const page = await directory.search(new URLSearchParams('status=pending'));
    expect(page.items.map((resource) => resource.id)).toEqual([fund.id, clinic.id]);
    expect(page.total).toBe(2);
  });

  it('searches words in title and description and filters by kind', async () => {
    const { directory, clinic, fund } = await seed();
    expect((await directory.search(new URLSearchParams('q=YOUTH'))).items.map((resource) => resource.id)).toEqual([clinic.id]);
    expect((await directory.search(new URLSearchParams('kind=financial'))).items.map((resource) => resource.id)).toEqual([fund.id]);
    expect((await directory.search(new URLSearchParams('kind=financial&q=youth'))).total).toBe(0);
  });

  it('rejects out-of-range paging', async () => {
    const { directory } = await seed();
    await expect(directory.search(new URLSearchParams('limit=1000'))).rejects.toBeInstanceOf(ValidationError);
  });

  it('hides pending resources from the public and shows them to admins', async () => {
    const { directory, hidden } = await seed();
    await expect(directory.find(hidden.id, Principal.anonymous())).rejects.toBeInstanceOf(NotFoundError);
    expect((await directory.find(hidden.id, Principal.admin())).status).toBe('pending');
  });

  it('gives admins the queue by state and refuses everyone else', async () => {
    const { directory, hidden } = await seed();
    expect((await directory.queue('pending', Principal.admin())).items.map((resource) => resource.id)).toEqual([hidden.id]);
    expect((await directory.queue('approved', Principal.admin())).total).toBe(2);
    await expect(directory.queue('pending', Principal.anonymous())).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('decides once; a second decision is a conflict', async () => {
    const { directory, hidden } = await seed();
    expect((await directory.decide(hidden.id, Decision.REJECT, Principal.admin())).status).toBe('rejected');
    await expect(directory.decide(hidden.id, Decision.APPROVE, Principal.admin())).rejects.toBeInstanceOf(InvalidTransitionError);
    await expect(directory.decide(hidden.id, Decision.APPROVE, Principal.anonymous())).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('validates submissions with the contract schema', async () => {
    const { directory } = await seed();
    await expect(directory.submit({ title: 'ab', kind: 'medical' })).rejects.toBeInstanceOf(ValidationError);
    await expect(directory.submit({ title: 'Valid title', kind: 'medical', status: 'approved' })).rejects.toBeInstanceOf(ValidationError);
  });
});
