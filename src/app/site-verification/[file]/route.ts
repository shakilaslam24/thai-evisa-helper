import { NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * Serves a verification file an administrator added, at the root path the
 * provider asked for. Reached only through src/proxy.ts.
 *
 * Content is stored plain and may not contain angle brackets (the admin form
 * refuses them), so serving it as text/html cannot execute anything. nosniff
 * is set as well, and the response is never cached: a provider re-checks the
 * file later, and an administrator who removes one expects it to be gone.
 */
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const record = await db.verificationFile.findUnique({
    where: { path: decodeURIComponent(file) },
    select: { content: true, path: true },
  });

  if (!record) return new NextResponse("Not found", { status: 404 });

  return new NextResponse(record.content, {
    headers: {
      "content-type": record.path.endsWith(".txt")
        ? "text/plain; charset=utf-8"
        : "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}
