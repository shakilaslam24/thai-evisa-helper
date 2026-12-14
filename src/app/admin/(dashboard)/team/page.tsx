import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/guard";
import { PageBody, PageHeader } from "@/components/admin/ui";
import { TeamManager } from "@/components/admin/team-manager";
import { deleteTeamMemberAction } from "./actions";

export const metadata = { title: "Team" };

export default async function TeamPage() {
  // Admins and owners only. An editor who guesses the URL lands back on the
  // dashboard with a message rather than a blank screen.
  const actor = await requireAdmin("admin");

  const members = await db.adminUser.findMany({
    orderBy: [{ isActive: "desc" }, { role: "asc" }, { name: "asc" }],
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      _count: { select: { assignedEnquiries: true, sentReplies: true } },
    },
  });

  return (
    <>
      <PageHeader
        title="Team"
        description="Who can sign in to this panel, and what each of them is allowed to do. Passwords are stored hashed and can never be read back — to help someone who is locked out, set a new one here."
      />
      <PageBody>
        <TeamManager
          actor={{ id: actor.id, role: actor.role }}
          members={members.map((member) => ({
            id: member.id,
            email: member.email,
            name: member.name,
            role: member.role,
            isActive: member.isActive,
            lastLoginAt: member.lastLoginAt ? member.lastLoginAt.toISOString() : null,
            assignedCount: member._count.assignedEnquiries,
            replyCount: member._count.sentReplies,
          }))}
          deleteAction={deleteTeamMemberAction}
        />
      </PageBody>
    </>
  );
}
