/**
 * Response headers for every rendered page. A strict Content-Security-Policy
 * with a per-response nonce (React Router passes it to its inline scripts),
 * plus the usual hardening headers. The CSP is only sent for production
 * builds: Vite's dev server injects scripts that carry no nonce.
 */
export class SecurityHeaders {
  private constructor(
    /** Nonce for inline scripts in this response. */
    readonly nonce: string,
    private readonly strictCsp: boolean,
  ) {}

  /** Fresh headers with a random 128-bit nonce. */
  static create(options: { readonly strictCsp: boolean }): SecurityHeaders {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return new SecurityHeaders(btoa(String.fromCharCode(...bytes)), options.strictCsp);
  }

  /** The Content-Security-Policy value. */
  get contentSecurityPolicy(): string {
    return [
      "default-src 'self'",
      `script-src 'self' 'nonce-${this.nonce}' 'strict-dynamic'`,
      "style-src 'self'",
      "img-src 'self' data:",
      "connect-src 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "object-src 'none'",
    ].join('; ');
  }

  /** Adds the headers to a response's header set. */
  applyTo(headers: Headers): void {
    if (this.strictCsp) headers.set('Content-Security-Policy', this.contentSecurityPolicy);
    else headers.set('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  }
}
