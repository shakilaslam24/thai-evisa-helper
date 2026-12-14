/**
 * Reads whatever a provider hands you for an ownership meta tag.
 *
 * Google Search Console and Google Business Profile show you a whole tag to
 * copy:
 *
 *   <meta name="google-site-verification" content="AbC123…" />
 *
 * Facebook, Bing and Pinterest do the same with their own names. The field
 * only ever wanted the token, so an administrator had to open the tag, find
 * content="…" and copy what was between the quotes. Paste the whole tag now,
 * or paste just the token — both work, and the token is what is stored.
 *
 * No imports: shared by the client-side form validation and the server.
 */

export function parseVerificationToken(input: string): string {
  const value = input.trim();
  if (!value) return "";

  if (/<\s*meta/i.test(value)) {
    const match = /\scontent\s*=\s*["']([^"']*)["']/i.exec(value);
    if (match?.[1]) return match[1].trim();
  }

  // A stray token with quotes around it, which is what half-copying produces.
  return value.replace(/^["']|["']$/g, "").trim();
}
