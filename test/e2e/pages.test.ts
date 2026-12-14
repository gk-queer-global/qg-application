import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { HtmlClient, type Page } from '../support/html-client';

const BASE_URL = process.env['E2E_BASE_URL'] ?? 'http://localhost:8787';
const ADMIN_TOKEN = process.env['ADMIN_TOKEN'] ?? '';
const word = () => `e2e${randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** An admin browser, signed in once. */
async function signedInAdmin(): Promise<HtmlClient> {
  const admin = new HtmlClient(BASE_URL);
  const page = await admin.post('/admin/login', { token: ADMIN_TOKEN, next: '/admin' });
  expect(page.status).toBe(200);
  expect(page.url).toBe(`${BASE_URL}/admin`);
  return admin;
}

/** Submits a resource through the page form and returns its title. */
async function submitThroughForm(fields: Record<string, string>): Promise<Page> {
  return new HtmlClient(BASE_URL).post('/submit', fields);
}

/** Finds the id of a resource by its title in the admin queue. */
function idInQueue(queue: Page, title: string): string {
  const heading = queue.all('article h3 a').find((link) => link.textContent.trim() === title);
  if (!heading) throw new Error(`"${title}" is not in the queue at ${queue.url}`);
  return (heading.getAttribute('href') ?? '').split('/').pop() ?? '';
}

beforeAll(() => {
  if (!ADMIN_TOKEN) throw new Error('ADMIN_TOKEN must be set (scripts/e2e.ts sets it)');
});

describe('directory page', () => {
  it('renders an accessible, server-rendered search page with hardening headers', async () => {
    const page = await new HtmlClient(BASE_URL).get('/');
    expect(page.status).toBe(200);
    expect(page.headers.get('Content-Type')).toContain('text/html');
    expect(page.title).toBe('Resource directory | QueerGlobal Resources');
    expect(page.one('html').getAttribute('lang')).toBe('en');
    expect(page.one('a.skip-link').getAttribute('href')).toBe('#main');
    expect(page.one('main#main h1').textContent).toBe('Resource directory');
    expect(page.one('nav[aria-label="Main"] a[aria-current="page"]').textContent).toBe('Directory');
    expect(page.one('form[role="search"]').getAttribute('method')).toBe('get');
    expect(page.labelFor('q').textContent).toBe('Search');
    expect(page.labelFor('kind').textContent).toBe('Kind');
    expect(page.all('select#kind option').map((option) => option.getAttribute('value'))).toEqual(['', 'medical', 'financial', 'business', 'event', 'legal', 'housing', 'community']);
    expect(page.one('[role="status"]').textContent).toMatch(/resources? listed\./u);

    const csp = page.headers.get('Content-Security-Policy') ?? '';
    const nonce = /'nonce-([^']+)'/u.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(page.all('script').every((script) => script.getAttribute('nonce') === nonce)).toBe(true);
    expect(page.headers.get('X-Frame-Options')).toBe('DENY');
    expect(page.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('answers unknown pages with a 404 page', async () => {
    const page = await new HtmlClient(BASE_URL).get('/no-such-page');
    expect(page.status).toBe(404);
    expect(page.one('h1').textContent).toBe('Not found');
  });
});

describe('submit form (no JavaScript)', () => {
  it('shows every schema field with a label, marking required ones', async () => {
    const page = await new HtmlClient(BASE_URL).get('/submit');
    expect(page.status).toBe(200);
    for (const name of ['title', 'kind', 'location', 'link', 'description']) expect(page.labelFor(`field-${name}`).textContent.length).toBeGreaterThan(0);
    expect(page.one('#field-title').getAttribute('required')).toBe('');
    expect(page.one('#field-title').getAttribute('maxlength')).toBe('200');
    expect(page.one('#field-location').hasAttribute('required')).toBe(false);
    expect(page.one('#field-link').getAttribute('type')).toBe('url');
    expect(page.one('#field-link').getAttribute('aria-describedby')).toBe('field-link-hint');
    expect(page.one('form[aria-label="Submit a resource"]').getAttribute('method')).toBe('post');
  });

  it('refuses an invalid submission with an error summary and keeps what was typed', async () => {
    const page = await submitThroughForm({ title: 'ab', kind: '', location: 'Albany', link: 'http://example.org', description: '' });
    expect(page.status).toBe(400);
    expect(page.one('.error-summary').getAttribute('role')).toBe('alert');
    expect(page.all('.error-summary li a').map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
      ['#field-title', 'Title must be at least 3 characters.'],
      ['#field-kind', 'Choose a kind.'],
      ['#field-link', 'Link must start with https://.'],
    ]);
    expect(page.one('#field-title').getAttribute('aria-invalid')).toBe('true');
    expect(page.one('#field-title').getAttribute('aria-describedby')).toBe('field-title-error');
    expect(page.one('#field-title').getAttribute('value')).toBe('ab');
    expect(page.one('#field-location').getAttribute('value')).toBe('Albany');
    expect(page.one('#field-location').hasAttribute('aria-invalid')).toBe(false);
  });

  it('stores a valid submission as pending and redirects to the thank-you page (post/redirect/get)', async () => {
    const title = `Clinic ${word()}`;
    const page = await submitThroughForm({ title, kind: 'medical', location: 'Albany, NY', link: 'https://example.org/clinic', description: 'Walk-in care' });
    expect(page.hops.map((hop) => hop.status)).toEqual([302, 200]);
    expect(page.url).toBe(`${BASE_URL}/submit/thanks`);
    expect(page.one('h1').textContent).toBe('Thank you');

    const search = await new HtmlClient(BASE_URL).get(`/?q=${encodeURIComponent(title)}`);
    expect(search.text).toContain('0 resources match your search.');
    expect(search.text).not.toContain(title);
  });

  it('refuses a cross-site form post and stores nothing', async () => {
    const title = `Forged ${word()}`;
    const page = await new HtmlClient(BASE_URL).post('/submit', { title, kind: 'event' }, { origin: 'https://evil.example' });
    expect([400, 403]).toContain(page.status);
    const admin = await signedInAdmin();
    expect((await admin.get('/admin?status=pending')).text).not.toContain(title);
  });
});

describe('admin review', () => {
  it('sends signed-out visitors to sign-in and refuses a wrong token', async () => {
    const visitor = new HtmlClient(BASE_URL);
    const page = await visitor.get('/admin');
    expect(page.hops[0]).toMatchObject({ status: 302, location: '/admin/login?next=%2Fadmin' });
    expect(page.one('h1').textContent).toBe('Admin sign-in');
    expect(page.one('#token').getAttribute('type')).toBe('password');

    const refused = await visitor.post('/admin/login', { token: 'wrong', next: '/admin' });
    expect(refused.status).toBe(401);
    expect(refused.one('#token-error').textContent).toBe('That admin token was not accepted.');
    expect(visitor.cookie('qg_admin')).toBeUndefined();
  });

  it('signs in with an HttpOnly, SameSite=Strict cookie and ignores off-site next= targets', async () => {
    const admin = new HtmlClient(BASE_URL);
    const page = await admin.post('/admin/login', { token: ADMIN_TOKEN, next: 'https://evil.example/steal' });
    expect(page.url).toBe(`${BASE_URL}/admin`);
    const setCookie = admin.setCookies.find((value) => value.startsWith('qg_admin=')) ?? '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).not.toContain(ADMIN_TOKEN);
    expect(page.one('h1').textContent).toBe('Review queue');
  });

  it('approves a pending resource, which then appears in the public directory and its page', async () => {
    const title = `Mixer ${word()}`;
    await submitThroughForm({ title, kind: 'business', location: 'Schenectady', link: 'https://example.org/mixer', description: 'Monthly networking' });
    const admin = await signedInAdmin();
    const queue = await admin.get('/admin');
    expect(queue.one('nav[aria-label="Filter by status"] a[aria-current="page"]').textContent).toBe('Pending');
    const id = idInQueue(queue, title);

    const decided = await admin.post('/admin', { id, intent: 'approve' });
    expect(decided.hops[0]?.status).toBe(302);
    expect(decided.one('.notice[role="status"]').textContent).toBe(`Approved “${title}”.`);
    expect(decided.text).not.toContain(`Decide on ${title}`);

    const directory = await new HtmlClient(BASE_URL).get(`/?q=${encodeURIComponent(title)}`);
    expect(directory.text).toContain('1 resource match your search.');
    expect(directory.one('ul.results article h2 a').getAttribute('href')).toBe(`/resources/${id}`);

    const detail = await new HtmlClient(BASE_URL).get(`/resources/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.title).toBe(`${title} | QueerGlobal Resources`);
    expect(detail.one('h1').textContent).toBe(title);
    expect(detail.one('dl.details a').getAttribute('href')).toBe('https://example.org/mixer');
    expect(detail.one('dl.details a').getAttribute('rel')).toContain('noopener');
    expect(detail.text).toContain('Monthly networking');

    const again = await admin.post('/admin', { id, intent: 'reject' });
    expect(again.status).toBe(409);
    expect(again.one('h1').textContent).toBe('Already decided');
  });

  it('rejects a pending resource, which stays hidden and shows under Rejected', async () => {
    const title = `Spam ${word()}`;
    await submitThroughForm({ title, kind: 'community' });
    const admin = await signedInAdmin();
    const id = idInQueue(await admin.get('/admin'), title);
    const decided = await admin.post('/admin', { id, intent: 'reject' });
    expect(decided.one('.notice').textContent).toBe(`Rejected “${title}”.`);

    const publicDetail = await new HtmlClient(BASE_URL).get(`/resources/${id}`);
    expect(publicDetail.status).toBe(404);
    const adminDetail = await admin.get(`/resources/${id}`);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.one('.notice .status').textContent).toBe('rejected');
    expect((await admin.get('/admin?status=rejected')).text).toContain(title);
  });

  it('filters the public directory by kind', async () => {
    const tag = word();
    await submitThroughForm({ title: `Beds ${tag}`, kind: 'housing', description: 'youth shelter' });
    await submitThroughForm({ title: `Fund ${tag}`, kind: 'financial', description: 'court fees' });
    const admin = await signedInAdmin();
    const queue = await admin.get('/admin');
    for (const title of [`Beds ${tag}`, `Fund ${tag}`]) await admin.post('/admin', { id: idInQueue(queue, title), intent: 'approve' });

    const all = await new HtmlClient(BASE_URL).get(`/?q=${tag}`);
    expect(all.all('ul.results h2').map((heading) => heading.textContent)).toEqual([`Fund ${tag}`, `Beds ${tag}`]);
    const housing = await new HtmlClient(BASE_URL).get(`/?q=${tag}&kind=housing`);
    expect(housing.all('ul.results h2').map((heading) => heading.textContent)).toEqual([`Beds ${tag}`]);
    expect(housing.one('select#kind option[selected]').getAttribute('value')).toBe('housing');
    expect(housing.one('#q').getAttribute('value')).toBe(tag);
  });

  it('shares data with the JSON API: an API submission is decided in the page queue', async () => {
    const title = `API ${word()}`;
    const created = await fetch(`${BASE_URL}/api/resource`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, kind: 'legal' }) });
    const { id } = (await created.json()) as { id: string };
    const admin = await signedInAdmin();
    expect(idInQueue(await admin.get('/admin'), title)).toBe(id);
    await admin.post('/admin', { id, intent: 'approve' });
    const viaApi = (await (await fetch(`${BASE_URL}/api/resource/${id}`)).json()) as { status: string };
    expect(viaApi.status).toBe('approved');
  });

  it('does not let the session cookie authorize the JSON API', async () => {
    const admin = await signedInAdmin();
    const cookie = `qg_admin=${admin.cookie('qg_admin') ?? ''}`;
    const response = await fetch(`${BASE_URL}/api/resource?status=pending`, { headers: { Cookie: cookie } });
    expect(response.status).toBe(401);
  });

  it('signs out', async () => {
    const admin = await signedInAdmin();
    const page = await admin.post('/admin/logout', {});
    expect(page.url).toBe(`${BASE_URL}/`);
    expect(admin.cookie('qg_admin')).toBeUndefined();
    expect((await admin.get('/admin')).url).toBe(`${BASE_URL}/admin/login?next=%2Fadmin`);
  });
});
