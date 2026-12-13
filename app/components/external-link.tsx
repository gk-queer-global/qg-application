/**
 * A link to a member-submitted web address. Opens in the same tab and tells
 * search engines and the target nothing about us (`nofollow noopener
 * noreferrer`); the schema already restricts these links to https.
 */
export function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} rel="nofollow noopener noreferrer external">
      {children}
    </a>
  );
}
