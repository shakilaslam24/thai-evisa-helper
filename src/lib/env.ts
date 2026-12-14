import "server-only";
import path from "node:path";
import { resolveDatabaseUrl } from "./db-url";

/**
 * Server-side environment. Read once, validated once.
 * Nothing here is ever sent to the browser — the only public value is
 * NEXT_PUBLIC_SITE_URL, which Next inlines at build time by name.
 */

function required(name: string, value: string | undefined): string {
  if (!value || value.trim() === "") {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`,
    );
  }
  return value.trim();
}

const isProduction = process.env.NODE_ENV === "production";

/** Dev-only fallback so `npm run dev` works before .env is written. */
const DEV_SESSION_SECRET = "dreamfly-development-secret-do-not-use-in-production";

/**
 * Is the site actually reached over https?
 *
 * This decides the session cookie's `Secure` flag, and NODE_ENV is the wrong
 * question: `npm start` is production mode, but a local review runs it over
 * http://localhost. Chrome treats localhost as a secure context and keeps a
 * Secure cookie anyway; Safari discards it, so every click after signing in
 * landed back on the login page — and every Chromium test passed.
 */
const isSecureOrigin = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().startsWith("https://");

export const env = {
  isProduction,
  isSecureOrigin,
  databaseUrl: resolveDatabaseUrl(process.env.DATABASE_URL),
  // Required in production: a missing value would publish localhost canonical
  // URLs, a localhost sitemap and localhost Open Graph tags — silently, and to
  // Google. Better to refuse to start.
  siteUrl: (isProduction
    ? required("NEXT_PUBLIC_SITE_URL", process.env.NEXT_PUBLIC_SITE_URL)
    : (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000")
  ).replace(/\/+$/, ""),
  sessionSecret: isProduction
    ? required("SESSION_SECRET", process.env.SESSION_SECRET)
    : process.env.SESSION_SECRET?.trim() || DEV_SESSION_SECRET,
  // NOT inside public/: Next indexes that directory at boot, so uploads added
  // later would 404 until a restart. Served by src/app/uploads/[...path].
  uploadDir: process.env.UPLOAD_DIR ?? "./data/uploads",
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 8 * 1024 * 1024),
  trustProxy: process.env.TRUST_PROXY === "1",
} as const;

/**
 * Absolute path of the upload directory.
 *
 * UPLOAD_DIR is a runtime setting — on a server it points at a mounted volume
 * — so Turbopack cannot resolve it at build time and warns that it has to
 * trace the whole project for filesystem dependencies, which slows every
 * build. Nothing under this path is a module: it is a directory of images
 * written after the build, and served by src/app/uploads/[...path]. The ignore
 * comment says exactly that, in the one place the path is worked out.
 */
export function uploadRoot(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.uploadDir);
}
