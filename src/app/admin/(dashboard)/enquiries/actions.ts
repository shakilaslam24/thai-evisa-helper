"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/guard";
import {
  enquiryAssignSchema,
  enquiryFollowUpSchema,
  enquiryNoteSchema,
  enquiryReplySchema,
  enquiryUpdateSchema,
} from "@/lib/validation/admin";
import { fail, formValues, ok, parseForm, type ActionState } from "@/lib/admin/actions";
import { sendReplyEmail } from "@/lib/email";
import { getSettings } from "@/lib/settings";

export async function updateEnquiryStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseForm(enquiryUpdateSchema, formData);
  if (!parsed.success) return parsed.state;

  const { id, status } = parsed.data;
  await db.enquiry.update({
    where: { id },
    data: { status, archived: status === "archived" },
  });

  await audit({
    user,
    action: "status_change",
    entityType: "Enquiry",
    entityId: id,
    summary: `Enquiry marked ${status.replace(/_/g, " ")}`,
  });

  revalidatePath("/admin/enquiries");
  revalidatePath(`/admin/enquiries/${id}`);
  revalidatePath("/admin");
  return ok("Status updated.");
}

export async function addEnquiryNoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseForm(enquiryNoteSchema, formData);
  if (!parsed.success) return parsed.state;

  await db.enquiryNote.create({
    data: {
      enquiryId: parsed.data.enquiryId,
      body: parsed.data.body,
      authorName: user.name,
    },
  });

  revalidatePath(`/admin/enquiries/${parsed.data.enquiryId}`);
  return ok("Note added.");
}

/**
 * Replies to the customer by email, from the company address.
 *
 * The reply is written down before it is sent and updated afterwards, so a
 * failed send is visible and retryable rather than lost. Everything a customer
 * was told lives beside the enquiry: who wrote it, when, and from where.
 */
export async function sendEnquiryReplyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseForm(enquiryReplySchema, formData);
  if (!parsed.success) return parsed.state;

  const { enquiryId, subject, body } = parsed.data;
  const enquiry = await db.enquiry.findUnique({
    where: { id: enquiryId },
    select: { id: true, email: true, name: true, status: true },
  });
  if (!enquiry) return fail("That enquiry no longer exists.");
  if (!enquiry.email.trim()) {
    return fail(
      "This enquiry has no email address, so there is nowhere to reply to. Use the phone or WhatsApp buttons instead.",
      {},
      formValues(formData),
    );
  }

  const settings = await getSettings();
  const reply = await db.enquiryReply.create({
    data: {
      enquiryId,
      toEmail: enquiry.email.trim(),
      subject,
      body,
      sentByUserId: user.id,
      sentByName: user.name,
      status: "queued",
    },
  });

  const result = await sendReplyEmail({
    to: enquiry.email.trim(),
    subject,
    body,
    senderName: user.name,
    companyName: settings.companyName,
    replyTo: settings.email,
  });

  await db.enquiryReply.update({
    where: { id: reply.id },
    data: result.ok
      ? { status: "sent", sentAt: new Date(), error: "" }
      : { status: "failed", error: result.error },
  });

  await audit({
    user,
    action: "update",
    entityType: "Enquiry",
    entityId: enquiryId,
    summary: result.ok
      ? `Replied by email to ${enquiry.name}`
      : `Email reply to ${enquiry.name} failed`,
  });

  revalidatePath(`/admin/enquiries/${enquiryId}`);
  revalidatePath("/admin/enquiries");

  if (!result.ok) {
    return fail(`The email did not send: ${result.error}`, {}, formValues(formData));
  }

  // A reply is the first contact, so save the extra click.
  if (enquiry.status === "new") {
    await db.enquiry.update({ where: { id: enquiryId }, data: { status: "contacted" } });
    revalidatePath("/admin");
  }

  return ok("Reply sent.");
}

/** Hands an enquiry to a colleague, or takes it back. */
export async function assignEnquiryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseForm(enquiryAssignSchema, formData);
  if (!parsed.success) return parsed.state;

  const { id, assignedToId } = parsed.data;
  const assignee = assignedToId
    ? await db.adminUser.findUnique({ where: { id: assignedToId }, select: { name: true } })
    : null;
  if (assignedToId && !assignee) return fail("That team member no longer exists.");

  await db.enquiry.update({ where: { id }, data: { assignedToId: assignedToId || null } });
  await audit({
    user,
    action: "update",
    entityType: "Enquiry",
    entityId: id,
    summary: assignee ? `Assigned to ${assignee.name}` : "Assignment cleared",
  });

  revalidatePath(`/admin/enquiries/${id}`);
  revalidatePath("/admin/enquiries");
  return ok(assignee ? `Assigned to ${assignee.name}.` : "Assignment cleared.");
}

/** Sets the date the team said it would chase this one, or clears it. */
export async function setEnquiryFollowUpAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = parseForm(enquiryFollowUpSchema, formData);
  if (!parsed.success) return parsed.state;

  const { id, followUpAt } = parsed.data;
  let when: Date | null = null;
  if (followUpAt) {
    // End of the chosen day in the server's timezone, so "follow up on the
    // 20th" stays true all day rather than lapsing at midnight.
    const parsedDate = new Date(`${followUpAt}T23:59:59`);
    if (Number.isNaN(parsedDate.getTime())) return fail("That date could not be read.");
    when = parsedDate;
  }

  await db.enquiry.update({ where: { id }, data: { followUpAt: when } });
  await audit({
    user,
    action: "update",
    entityType: "Enquiry",
    entityId: id,
    summary: when ? `Follow-up set for ${followUpAt}` : "Follow-up cleared",
  });

  revalidatePath(`/admin/enquiries/${id}`);
  revalidatePath("/admin/enquiries");
  revalidatePath("/admin");
  return ok(when ? "Follow-up set." : "Follow-up cleared.");
}

/**
 * CSV export of the current filter.
 *
 * Values are escaped and any leading =, +, - or @ is neutralised, so a crafted
 * enquiry cannot become a live formula when the file is opened in a spreadsheet.
 */
export async function exportEnquiriesAction(
  formData: FormData,
): Promise<{ filename: string; csv: string }> {
  const user = await requireAdmin("admin");

  const type = String(formData.get("type") ?? "");
  const status = String(formData.get("status") ?? "");

  const rows = await db.enquiry.findMany({
    where: {
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });

  const headers = [
    "Created",
    "Type",
    "Name",
    "Phone",
    "WhatsApp",
    "Email",
    "Service",
    "Destination",
    "Message",
    "Status",
    "Source Page",
    "UTM Source",
    "UTM Medium",
    "UTM Campaign",
    "UTM Content",
    "UTM Term",
    "Referrer",
  ];

  const escape = (value: unknown): string => {
    const text = String(value ?? "");
    // Neutralise spreadsheet formula injection.
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const lines = [
    headers.join(","),
    ...rows.map((row) =>
      [
        row.createdAt.toISOString(),
        row.type,
        row.name,
        row.phone,
        row.whatsapp,
        row.email,
        row.service,
        row.destination,
        row.message,
        row.status,
        row.sourcePage,
        row.utmSource,
        row.utmMedium,
        row.utmCampaign,
        row.utmContent,
        row.utmTerm,
        row.referrer,
      ]
        .map(escape)
        .join(","),
    ),
  ];

  await audit({
    user,
    action: "update",
    entityType: "Enquiry",
    summary: `Exported ${rows.length} enquiries to CSV`,
  });

  return {
    filename: `dreamfly-enquiries-${new Date().toISOString().slice(0, 10)}.csv`,
    csv: `﻿${lines.join("\r\n")}`,
  };
}
