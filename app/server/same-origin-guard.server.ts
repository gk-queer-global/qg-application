import { CrossSiteRequestError } from './errors.server';

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses state-changing form posts sent from another site, using the
 * `Origin` and `Sec-Fetch-Site` headers browsers attach (OWASP's "verifying
 * origin with standard headers" CSRF defence). Defence in depth: React
 * Router already answers 400 to action posts whose `Origin` is foreign
 * (its `allowedActionOrigins` check), and the session cookie is
 * SameSite=Strict; this guard also catches `Sec-Fetch-Site: cross-site`
 * and keeps the rule in our code where it is tested. Requests without either header (non-browser
 * clients) pass: they carry no ambient cookie a forger could borrow.
 */
export class SameOriginGuard {
  /** @throws CrossSiteRequestError when an unsafe request comes from another origin. */
  assert(request: Request): void {
    if (SAFE_METHODS.has(request.method.toUpperCase())) return;
    const origin = request.headers.get('Origin');
    if (origin !== null && origin !== 'null' && origin !== new URL(request.url).origin) throw new CrossSiteRequestError();
    if (origin === 'null') throw new CrossSiteRequestError();
    const site = request.headers.get('Sec-Fetch-Site');
    if (site === 'cross-site' || site === 'same-site') throw new CrossSiteRequestError();
  }
}
