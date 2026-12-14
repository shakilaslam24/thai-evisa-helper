"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/guard";
import {
  pageSeoSchema,
  verificationFileDeleteSchema,
  verificationFileSchema,
} from "@/lib/validation/admin";
import {
  fail,
  formValues,
  ok,
  parseForm,
  revalidatePublic,
  type ActionState,
} from "@/lib/admin/actions";

const PATH_FOR: Record<string, string> = {
  home: "/",
  visa: "/visa",
  tours: "/tours",
  "air-ticket-hotel": "/air-ticket-hotel",
  b2b: "/b2b",
  about: "/about",
  contact: "/contact",
};

export async function savePageSeoAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseForm(pageSeoSchema, formData);
  if (!parsed.success) return parsed.state;

  const { pageKey, ...data } = parsed.data;
  await db.pageSeo.upsert({
    where: { pageKey },
    update: data,
    create: { pageKey, ...data },
  });

  await audit({
    user,
    action: "update",
    entityType: "PageSeo",
    entityId: pageKey,
    summary: `Updated SEO for ${pageKey}`,
  });

  revalidatePath("/admin/seo");
  const path = PATH_FOR[pageKey];
  revalidatePublic(...(path ? [path] : []));
  return ok("SEO saved.");
}

/**
 * Site-verification files.
 *
 * Google Business Profile and Search Console prove ownership by asking for a
 * file at the root of the site. The filename is theirs, so it cannot be in the
 * codebase — an administrator adds it here and it is served immediately, with
 * no deploy.
 */
export async function addVerificationFileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin("admin");
  const parsed = parseForm(verificationFileSchema, formData);
  if (!parsed.success) return parsed.state;

  const { path, content, note } = parsed.data;
  const clash = await db.verificationFile.findUnique({ where: { path }, select: { id: true } });
  if (clash) {
    return fail(
      "A file with that name is already here. Remove it first if the provider issued a new one.",
      { path: "Already in use." },
      formValues(formData),
    );
  }

  await db.verificationFile.create({ data: { path, content, note } });
  await audit({
    user,
    action: "create",
    entityType: "VerificationFile",
    summary: `Added verification file ${path}`,
  });

  revalidatePath("/admin/seo");
  return ok(`Now serving /${path}. Go back to the provider and press verify.`);
}

export async function deleteVerificationFileAction(formData: FormData): Promise<void> {
  const user = await requireAdmin("admin");
  const parsed = verificationFileDeleteSchema.safeParse({ id: String(formData.get("id") ?? "") });
  if (!parsed.success) return;

  const removed = await db.verificationFile
    .delete({ where: { id: parsed.data.id }, select: { path: true } })
    .catch(() => null);
  if (!removed) return;

  await audit({
    user,
    action: "delete",
    entityType: "VerificationFile",
    summary: `Removed verification file ${removed.path}`,
  });

  revalidatePath("/admin/seo");
}
