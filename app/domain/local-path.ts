/**
 * A same-site path to send someone to after signing in. Anything that could
 * leave the site (`https://...`, `//evil.example`, `/\evil.example`) falls
 * back to the default, so a crafted `?next=` cannot become an open redirect.
 */
export class LocalPath {
  private constructor(readonly value: string) {}

  static parse(candidate: unknown, fallback: string): LocalPath {
    if (typeof candidate !== 'string') return new LocalPath(fallback);
    const safe = candidate.startsWith('/') && !candidate.startsWith('//') && !candidate.startsWith('/\\') && !/[\u0000-\u001f]/u.test(candidate);
    return new LocalPath(safe ? candidate : fallback);
  }
}
