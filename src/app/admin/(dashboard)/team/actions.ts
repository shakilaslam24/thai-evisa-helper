"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/guard";
import { hashPassword, validatePasswordStrength } from "@/lib/auth/password";
import { teamMemberDeleteSchema, teamMemberSchema } from "@/lib/validation/admin";
import { fail, formValues, ok, parseForm, type ActionState } from "@/lib/admin/actions";

/**
 * Team management.
 *
 * Only an owner or an admin gets here at all, and three rules hold whatever
 * the form says, because the cost of getting them wrong is an agency locked
 * out of its own website:
 *
 *  - Only an owner can create or promote another owner.
 *  - Nobody can remove their own access — no deleting yourself, no demoting
 *    yourself, no deactivating yourself.
 *  - The last active owner cannot be removed, demoted or deactivated.
 */
async function assertNotLastOwner(userId: string, message: string): Promise<string | null> {
  const target = await db.adminUser.findUnique({
    where: { id: userId },
    select: { role: true, isActive: true },
  });
  if (!target || target.role !== "owner" || !target.isActive) return null;

  const owners = await db.adminUser.count({ where: { role: "owner", isActive: true } });
  return owners <= 1 ? message : null;
}

export async function saveTeamMemberAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireAdmin("admin");
  const parsed = parseForm(teamMemberSchema, formData);
  if (!parsed.success) return parsed.state;

  const { id, email, name, role, isActive, password } = parsed.data;
  const normalisedEmail = email.trim().toLowerCase();
  const values = formValues(formData);

  if (role === "owner" && actor.role !== "owner") {
    return fail("Only an owner can grant the owner role.", {}, values);
  }

  if (id) {
    const existing = await db.adminUser.findUnique({ where: { id } });
    if (!existing) return fail("That team member no longer exists.");

    if (existing.id === actor.id) {
      if (role !== existing.role) {
        return fail("You cannot change your own role. Ask another owner.", {}, values);
      }
      if (!isActive) {
        return fail("You cannot deactivate your own account.", {}, values);
      }
    }

    if (existing.role === "owner" && (role !== "owner" || !isActive)) {
      const blocked = await assertNotLastOwner(
        id,
        "This is the last active owner. Promote someone else first.",
      );
      if (blocked) return fail(blocked, {}, values);
    }

    if (existing.role === "owner" && role !== "owner" && actor.role !== "owner") {
      return fail("Only an owner can change another owner.", {}, values);
    }

    const clash = await db.adminUser.findFirst({
      where: { email: normalisedEmail, NOT: { id } },
      select: { id: true },
    });
    if (clash)
      return fail("Another account already uses that email.", { email: "Already in use." }, values);

    let passwordHash: string | undefined;
    if (password.trim()) {
      const weakness = validatePasswordStrength(password);
      if (weakness) return fail(weakness, { password: weakness }, values);
      passwordHash = await hashPassword(password);
    }

    await db.adminUser.update({
      where: { id },
      data: {
        email: normalisedEmail,
        name,
        role,
        isActive,
        ...(passwordHash ? { passwordHash } : {}),
      },
    });

    // A new password, a lost role or a deactivation must end the sessions that
    // were opened under the old terms.
    if (passwordHash || !isActive || role !== existing.role) {
      await db.adminSession.deleteMany({ where: { userId: id } });
    }

    await audit({
      user: actor,
      action: "update",
      entityType: "AdminUser",
      entityId: id,
      summary: `Updated ${name} (${role}${isActive ? "" : ", deactivated"})${passwordHash ? ", password reset" : ""}`,
    });

    revalidatePath("/admin/team");
    return ok("Team member saved.");
  }

  const clash = await db.adminUser.findUnique({ where: { email: normalisedEmail } });
  if (clash)
    return fail("An account with that email already exists.", { email: "Already in use." }, values);

  const weakness = validatePasswordStrength(password);
  if (weakness) return fail(weakness, { password: weakness }, values);

  const created = await db.adminUser.create({
    data: {
      email: normalisedEmail,
      name,
      role,
      isActive,
      passwordHash: await hashPassword(password),
    },
  });

  await audit({
    user: actor,
    action: "create",
    entityType: "AdminUser",
    entityId: created.id,
    summary: `Added ${name} (${role})`,
  });

  revalidatePath("/admin/team");
  return ok(`${name} can now sign in.`);
}

export async function deleteTeamMemberAction(formData: FormData): Promise<void> {
  const actor = await requireAdmin("admin");
  const parsed = teamMemberDeleteSchema.safeParse({ id: String(formData.get("id") ?? "") });
  if (!parsed.success) return;

  const { id } = parsed.data;
  if (id === actor.id) return;

  const target = await db.adminUser.findUnique({
    where: { id },
    select: { name: true, role: true },
  });
  if (!target) return;
  if (target.role === "owner" && actor.role !== "owner") return;
  if (await assertNotLastOwner(id, "last owner")) return;

  // Their work stays: enquiries they were assigned fall back to unassigned and
  // replies they sent keep the name they were sent under.
  await db.adminUser.delete({ where: { id } });

  await audit({
    user: actor,
    action: "delete",
    entityType: "AdminUser",
    entityId: id,
    summary: `Removed ${target.name}`,
  });

  revalidatePath("/admin/team");
}
