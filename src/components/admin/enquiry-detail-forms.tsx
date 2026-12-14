"use client";

import { useActionState } from "react";
import {
  addEnquiryNoteAction,
  assignEnquiryAction,
  sendEnquiryReplyAction,
  setEnquiryFollowUpAction,
  updateEnquiryStatusAction,
} from "@/app/admin/(dashboard)/enquiries/actions";
import { FormMessage, SubmitButton } from "./form-controls";
import { IDLE_STATE } from "./action-state";
import { RestoreValues } from "./restore-values";
import { ENQUIRY_STATUSES } from "@/lib/validation/enquiry";

export function EnquiryStatusForm({ enquiryId, status }: { enquiryId: string; status: string }) {
  const [state, action] = useActionState(updateEnquiryStatusAction, IDLE_STATE);

  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="id" value={enquiryId} />
      <div>
        <label htmlFor="enquiry-status" className="field-label">
          Current status
        </label>
        <select id="enquiry-status" name="status" defaultValue={status} className="input">
          {ENQUIRY_STATUSES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="field-hint">Choosing “Archived” also removes it from the active inbox.</p>
      </div>
      <FormMessage status={state.status} message={state.message} />
      <SubmitButton className="btn btn-primary btn-block">Update status</SubmitButton>
    </form>
  );
}

export function EnquiryNoteForm({ enquiryId }: { enquiryId: string }) {
  const [state, action] = useActionState(addEnquiryNoteAction, IDLE_STATE);

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="enquiryId" value={enquiryId} />
      <div>
        <label htmlFor="note-body" className="sr-only">
          Note
        </label>
        <textarea
          id="note-body"
          name="body"
          rows={3}
          required
          maxLength={2000}
          className="input"
          placeholder="What happened on this enquiry? e.g. Called, sent fee breakdown, waiting on documents."
        />
      </div>
      <FormMessage status={state.status} message={state.message} />
      <div>
        <SubmitButton className="btn btn-outline btn-sm">Add note</SubmitButton>
      </div>
    </form>
  );
}

/**
 * The reply box: an email to the customer, sent from the company address.
 *
 * The subject is prefilled and the signature is added by the server, so the
 * quickest useful reply is type-and-send. When email is not set up the box is
 * still shown, explaining what is missing — hiding it would leave a new member
 * of staff wondering where replies happen.
 */
export function EnquiryReplyForm({
  enquiryId,
  toEmail,
  defaultSubject,
  senderEmail,
  configured,
}: {
  enquiryId: string;
  toEmail: string;
  defaultSubject: string;
  senderEmail: string;
  configured: boolean;
}) {
  const [state, action] = useActionState(sendEnquiryReplyAction, IDLE_STATE);

  if (!toEmail) {
    return (
      <p className="text-[0.875rem] leading-relaxed text-ink-muted">
        This enquiry did not include an email address, so there is nowhere to write to. Use the
        WhatsApp or phone buttons above.
      </p>
    );
  }

  if (!configured) {
    return (
      <div className="rounded-sm border border-line bg-surface-alt p-4">
        <p className="text-[0.875rem] font-semibold text-ink">Email is not set up yet</p>
        <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-muted">
          Replies are sent from the company address over SMTP. An administrator sets{" "}
          <code className="font-mono text-[0.75rem]">SMTP_HOST</code>,{" "}
          <code className="font-mono text-[0.75rem]">SMTP_USER</code> and{" "}
          <code className="font-mono text-[0.75rem]">SMTP_PASSWORD</code> on the server — see
          docs/DEPLOYMENT.md. Until then, reply on WhatsApp or by phone.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-4">
      {/* A reply can be several paragraphs. React 19 clears the form once the
          action returns, so without this a failed send — a wrong password, the
          mail server down — would throw away what was just written. */}
      <RestoreValues state={state} />
      <input type="hidden" name="enquiryId" value={enquiryId} />

      <p className="text-[0.8125rem] text-ink-muted">
        To <span className="font-medium text-ink">{toEmail}</span>, from{" "}
        <span className="font-medium text-ink">{senderEmail}</span>. Your name is signed
        automatically.
      </p>

      <div>
        <label htmlFor="reply-subject" className="field-label">
          Subject
        </label>
        <input
          id="reply-subject"
          name="subject"
          defaultValue={defaultSubject}
          required
          maxLength={200}
          className="input"
        />
      </div>

      <div>
        <label htmlFor="reply-body" className="field-label">
          Message
        </label>
        <textarea
          id="reply-body"
          name="body"
          rows={8}
          required
          maxLength={8000}
          className="input"
          placeholder="Thank you for your enquiry. For a China business visa we will need…"
        />
        <p className="field-hint">
          Plain text. Write it as you would a letter — the customer sees exactly this.
        </p>
      </div>

      <FormMessage status={state.status} message={state.message} />
      <div>
        <SubmitButton className="btn btn-primary">Send reply</SubmitButton>
      </div>
    </form>
  );
}

/** Hands the enquiry to a colleague, so two people do not answer the same one. */
export function EnquiryAssignForm({
  enquiryId,
  assignedToId,
  team,
}: {
  enquiryId: string;
  assignedToId: string | null;
  team: Array<{ id: string; name: string }>;
}) {
  const [state, action] = useActionState(assignEnquiryAction, IDLE_STATE);

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={enquiryId} />
      <div>
        <label htmlFor="enquiry-assignee" className="field-label">
          Handled by
        </label>
        <select
          id="enquiry-assignee"
          name="assignedToId"
          defaultValue={assignedToId ?? ""}
          className="input"
        >
          <option value="">Nobody yet</option>
          {team.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </div>
      <FormMessage status={state.status} message={state.message} />
      <SubmitButton className="btn btn-outline btn-sm btn-block">Save</SubmitButton>
    </form>
  );
}

/** The date the team said it would chase this one. */
export function EnquiryFollowUpForm({
  enquiryId,
  followUpAt,
}: {
  enquiryId: string;
  followUpAt: string;
}) {
  const [state, action] = useActionState(setEnquiryFollowUpAction, IDLE_STATE);

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={enquiryId} />
      <div>
        <label htmlFor="enquiry-followup" className="field-label">
          Follow up on
        </label>
        <input
          id="enquiry-followup"
          type="date"
          name="followUpAt"
          defaultValue={followUpAt}
          className="input"
        />
        <p className="field-hint">
          Leave empty for no reminder. Due ones are listed on the dashboard.
        </p>
      </div>
      <FormMessage status={state.status} message={state.message} />
      <SubmitButton className="btn btn-outline btn-sm btn-block">Save</SubmitButton>
    </form>
  );
}
