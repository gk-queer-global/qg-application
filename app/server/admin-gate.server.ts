import { BearerTokenAuthenticator, Principal, type Clock } from '@queerglobal/hub-edge';
import { createCookie, type Cookie } from 'react-router';
import { SignInRefusedError } from './errors.server';

/** Port: keeps an admin signed in between page requests. */
export interface AdminSessionStore {
  /** The principal the request's session proves (anonymous when none or expired). */
  principalOf(request: Request): Promise<Principal>;
  /** A `Set-Cookie` value that starts an admin session. */
  open(): Promise<string>;
  /** A `Set-Cookie` value that ends the session. */
  close(): Promise<string>;
}

interface SessionPayload {
  readonly role: 'admin';
  /** Expiry, in milliseconds since the epoch. Checked on the server, not only by the browser. */
  readonly expiresAt: number;
}

/** Options for {@link SignedCookieAdminSessionStore}. */
export interface SignedCookieOptions {
  /** Send the cookie over HTTPS only. True in production; false for plain-http local dev. */
  readonly secure: boolean;
  /** Session length. Default 8 hours. */
  readonly maxAgeSeconds?: number;
}

/**
 * Stateless admin sessions in an HttpOnly, SameSite=Strict cookie signed
 * with HMAC-SHA-256 (React Router's `createCookie` signing).
 *
 * Why a cookie and not the token on every request: the pages are plain HTML
 * forms that work without JavaScript, so a per-request token would have to
 * live in every form (readable by any script on the page) or be typed again
 * for every click. The cookie is unreadable from scripts (HttpOnly), never
 * sent cross-site (SameSite=Strict), expires on the server's clock, and holds
 * no secret: only a role, an expiry and a signature. The signing key is
 * derived from `ADMIN_TOKEN`, so rotating the token signs everyone out and no
 * second secret needs managing. The JSON API ignores the cookie and keeps
 * requiring `Authorization: Bearer`, so the cookie cannot be used for CSRF
 * against the API.
 */
export class SignedCookieAdminSessionStore implements AdminSessionStore {
  static readonly COOKIE_NAME = 'qg_admin';
  static readonly DEFAULT_MAX_AGE_SECONDS = 8 * 60 * 60;

  readonly #cookie: Cookie | undefined;
  readonly #maxAgeSeconds: number;

  constructor(
    adminToken: string | undefined,
    private readonly clock: Clock,
    options: SignedCookieOptions,
  ) {
    this.#maxAgeSeconds = options.maxAgeSeconds ?? SignedCookieAdminSessionStore.DEFAULT_MAX_AGE_SECONDS;
    this.#cookie = adminToken
      ? createCookie(SignedCookieAdminSessionStore.COOKIE_NAME, {
          httpOnly: true,
          sameSite: 'strict',
          secure: options.secure,
          path: '/',
          maxAge: this.#maxAgeSeconds,
          secrets: [`qg-admin-session-v1:${adminToken}`],
        })
      : undefined;
  }

  async principalOf(request: Request): Promise<Principal> {
    if (!this.#cookie) return Principal.anonymous();
    const payload: unknown = await this.#cookie.parse(request.headers.get('Cookie'));
    return SignedCookieAdminSessionStore.#isValid(payload, this.clock.now().getTime()) ? Principal.admin() : Principal.anonymous();
  }

  async open(): Promise<string> {
    if (!this.#cookie) throw new SignInRefusedError();
    const payload: SessionPayload = { role: 'admin', expiresAt: this.clock.now().getTime() + this.#maxAgeSeconds * 1000 };
    return this.#cookie.serialize(payload);
  }

  async close(): Promise<string> {
    const cookie = this.#cookie ?? createCookie(SignedCookieAdminSessionStore.COOKIE_NAME, { path: '/' });
    return cookie.serialize('', { maxAge: 0, expires: new Date(0) });
  }

  static #isValid(payload: unknown, now: number): payload is SessionPayload {
    if (typeof payload !== 'object' || payload === null) return false;
    const candidate = payload as Partial<SessionPayload>;
    return candidate.role === 'admin' && typeof candidate.expiresAt === 'number' && candidate.expiresAt > now;
  }
}

/**
 * Admin sign-in for the pages: checks a typed token against `ADMIN_TOKEN`
 * (constant-time, via the hub's authenticator) and hands out sessions.
 * With no `ADMIN_TOKEN` configured nobody can sign in (fails closed).
 */
export class AdminGate {
  constructor(
    private readonly authenticator: BearerTokenAuthenticator,
    private readonly sessions: AdminSessionStore,
  ) {}

  /**
   * A `Set-Cookie` value for a correct token.
   * @throws SignInRefusedError when the token is wrong or no token is configured.
   */
  async signIn(candidate: unknown): Promise<string> {
    if (typeof candidate !== 'string' || !(await this.authenticator.isAdminToken(candidate.trim()))) throw new SignInRefusedError();
    return this.sessions.open();
  }

  /** A `Set-Cookie` value that signs the browser out. */
  async signOut(): Promise<string> {
    return this.sessions.close();
  }

  /** Who the page request comes from. */
  async principalOf(request: Request): Promise<Principal> {
    return this.sessions.principalOf(request);
  }
}
