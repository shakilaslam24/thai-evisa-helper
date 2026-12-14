/**
 * Reads whatever Google Maps hands you for an embedded map.
 *
 * "Share → Embed a map" gives a whole block of HTML:
 *
 *   <iframe src="https://www.google.com/maps/embed?pb=…" width="600" …></iframe>
 *
 * The field used to insist on a bare URL, which meant an administrator had to
 * open the snippet, find src="…", and copy the part between the quotes without
 * catching the quote. Getting it wrong produced a validation error that did
 * not explain itself. So: paste the whole thing, or paste just the URL — both
 * work, and what is stored is the URL either way.
 *
 * Only Google's own map embeds are accepted. The address ends up in an iframe
 * on a public page, and "whatever was pasted" is not a good answer for what
 * that iframe may load — a mistaken paste should fail here, with a reason,
 * rather than quietly putting someone else's page on the contact page.
 *
 * No imports: this is shared by the client-side form validation and the server.
 */

export type MapEmbedResult = { ok: true; url: string } | { ok: false; error: string };

const ALLOWED_HOSTS = new Set([
  "www.google.com",
  "google.com",
  "maps.google.com",
  "www.google.com.bd",
  "google.com.bd",
]);

export function parseMapEmbed(input: string): MapEmbedResult {
  const value = input.trim();
  if (!value) return { ok: true, url: "" };

  let candidate = value;

  // An <iframe …> snippet: take its src and undo the entity encoding Google
  // uses for the query string separators.
  if (/<\s*iframe/i.test(value)) {
    const match = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(value);
    if (!match?.[1]) {
      return {
        ok: false,
        error:
          "That looks like an iframe, but it has no src. Copy the whole snippet from Google Maps again.",
      };
    }
    candidate = match[1];
  }

  candidate = candidate.replace(/&amp;/g, "&").trim();

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return {
      ok: false,
      error:
        "That is not a web address. In Google Maps use Share → Embed a map, then paste what it gives you.",
    };
  }

  if (url.protocol !== "https:") {
    return { ok: false, error: "The map address must start with https://." };
  }

  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
    return {
      ok: false,
      error: `Only Google Maps embeds are accepted here, and that address is on ${url.hostname}.`,
    };
  }

  if (!url.pathname.startsWith("/maps/embed")) {
    return {
      ok: false,
      error:
        "That is a Google Maps link, but not an embed. Use Share → Embed a map, not Share → Copy link.",
    };
  }

  return { ok: true, url: url.toString() };
}
