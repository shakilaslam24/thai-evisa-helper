import { NextResponse, type NextRequest } from "next/server";

/**
 * Routes site-verification files to the handler that serves them.
 *
 * Google Business Profile and Search Console verify ownership by asking for a
 * file at the very root of the site — googleXXXX.html with one line inside.
 * The filename is chosen by Google, so it cannot be a route in the codebase,
 * and it cannot be a dynamic route at the root either: that would swallow
 * every unmatched path and take the designed 404 page with it.
 *
 * So the match is made here, narrowly, and only for paths that look like a
 * verification file. Everything else never reaches this and behaves exactly as
 * before. robots.txt, sitemap.xml and manifest.webmanifest are real routes
 * that happen to fit the shape, so they are named and excluded — there is a
 * test that keeps them working.
 */
export const config = {
  matcher: [
    "/((?!_next|api|admin|uploads|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest).*\\.(?:html|txt))",
  ],
};

export default function proxy(request: NextRequest) {
  const file = request.nextUrl.pathname.replace(/^\//, "");
  return NextResponse.rewrite(
    new URL(`/site-verification/${encodeURIComponent(file)}`, request.url),
  );
}
