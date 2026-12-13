import { parse, type HTMLElement } from 'node-html-parser';

/** One page as a browser would end up seeing it, after redirects. */
export class Page {
  readonly #root: HTMLElement;

  constructor(
    readonly status: number,
    readonly url: string,
    readonly html: string,
    readonly headers: Headers,
    /** Every response on the way, first to last (redirects included). */
    readonly hops: readonly { readonly status: number; readonly url: string; readonly location: string | null }[],
  ) {
    this.#root = parse(html);
  }

  /** The first element matching a CSS selector, or throws with the selector in the message. */
  one(selector: string): HTMLElement {
    const element = this.#root.querySelector(selector);
    if (!element) throw new Error(`no element matches ${selector} on ${this.url}`);
    return element;
  }

  all(selector: string): HTMLElement[] {
    return this.#root.querySelectorAll(selector);
  }

  has(selector: string): boolean {
    return this.#root.querySelector(selector) !== null;
  }

  /** Visible text of the body (scripts left out), whitespace collapsed. */
  get text(): string {
    const body = parse(this.html).querySelector('body');
    if (!body) return '';
    for (const script of body.querySelectorAll('script')) script.remove();
    return body.textContent.replace(/\s+/gu, ' ').trim();
  }

  get title(): string {
    return this.#root.querySelector('title')?.textContent ?? '';
  }

  /** The label element for a form control id. */
  labelFor(id: string): HTMLElement {
    return this.one(`label[for="${id}"]`);
  }
}

/**
 * A minimal browser for server-rendered pages: keeps cookies, follows
 * redirects (POST then 302/303 becomes GET, like browsers), sends `Origin`
 * on form posts and submits forms as `application/x-www-form-urlencoded`.
 * No JavaScript runs, which is exactly the progressive-enhancement baseline.
 */
export class HtmlClient {
  readonly #cookies = new Map<string, string>();
  readonly #baseUrl: string;

  constructor(baseUrl: string) {
    this.#baseUrl = baseUrl;
  }

  /** The raw `Set-Cookie` values seen, newest last. */
  readonly setCookies: string[] = [];

  async get(path: string): Promise<Page> {
    return this.#navigate('GET', new URL(path, this.#baseUrl).toString(), undefined, {});
  }

  async post(path: string, form: Record<string, string>, options: { origin?: string } = {}): Promise<Page> {
    return this.#navigate('POST', new URL(path, this.#baseUrl).toString(), new URLSearchParams(form), { Origin: options.origin ?? new URL(this.#baseUrl).origin });
  }

  cookie(name: string): string | undefined {
    return this.#cookies.get(name);
  }

  async #navigate(method: string, url: string, body: URLSearchParams | undefined, extraHeaders: Record<string, string>): Promise<Page> {
    const hops: { status: number; url: string; location: string | null }[] = [];
    let currentMethod = method;
    let currentUrl = url;
    let currentBody = body;
    for (let redirects = 0; redirects < 10; redirects += 1) {
      const headers = new Headers({ Accept: 'text/html', ...extraHeaders });
      if (this.#cookies.size > 0) headers.set('Cookie', [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; '));
      if (currentBody) headers.set('Content-Type', 'application/x-www-form-urlencoded');
      const response = await fetch(currentUrl, { method: currentMethod, headers, redirect: 'manual', ...(currentBody ? { body: currentBody } : {}) });
      this.#remember(response.headers.getSetCookie());
      const location = response.headers.get('Location');
      hops.push({ status: response.status, url: currentUrl, location });
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        currentUrl = new URL(location, currentUrl).toString();
        if (response.status !== 307 && response.status !== 308) {
          currentMethod = 'GET';
          currentBody = undefined;
          delete extraHeaders['Origin'];
        }
        continue;
      }
      return new Page(response.status, currentUrl, await response.text(), response.headers, hops);
    }
    throw new Error(`too many redirects from ${url}`);
  }

  #remember(setCookies: readonly string[]): void {
    for (const setCookie of setCookies) {
      this.setCookies.push(setCookie);
      const [pair = ''] = setCookie.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = /max-age=0/iu.test(setCookie) || value === '';
      if (expired) this.#cookies.delete(name);
      else this.#cookies.set(name, value);
    }
  }
}
