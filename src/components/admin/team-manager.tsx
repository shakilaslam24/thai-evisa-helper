"use client";

import { useActionState, useState } from "react";
import { saveTeamMemberAction } from "@/app/admin/(dashboard)/team/actions";
import { FormMessage, SubmitButton } from "./form-controls";
import { IDLE_STATE } from "./action-state";
import { RestoreValues } from "./restore-values";
import { Panel, StatusBadge } from "./ui";

type Member = {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  assignedCount: number;
  replyCount: number;
};

const ROLE_HELP: Record<string, string> = {
  owner: "Everything, including managing other owners.",
  admin: "Everything except granting the owner role.",
  editor: "Content and enquiries. Cannot manage the team.",
};

const BLANK: Member = {
  id: "",
  email: "",
  name: "",
  role: "editor",
  isActive: true,
  lastLoginAt: null,
  assignedCount: 0,
  replyCount: 0,
};

function formatLastSeen(value: string | null): string {
  if (!value) return "Never signed in";
  return `Last signed in ${new Date(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;
}

/**
 * The team list, and one form that both adds and edits.
 *
 * Two separate forms would mean two sets of rules to keep in step. Selecting a
 * person loads them into the same form; "Add someone" clears it. The password
 * field is the only one that differs between the two cases: required for a new
 * account, left blank on an edit to keep the existing one.
 *
 * The dangerous actions are disabled here as well as refused on the server —
 * you cannot change your own role or lock yourself out — because a disabled
 * control explains itself and a rejected save only frustrates.
 */
export function TeamManager({
  actor,
  members,
  deleteAction,
}: {
  actor: { id: string; role: string };
  members: Member[];
  deleteAction: (formData: FormData) => Promise<void>;
}) {
  const [editing, setEditing] = useState<Member>(BLANK);
  const [state, action] = useActionState(saveTeamMemberAction, IDLE_STATE);
  const isNew = editing.id === "";
  const isSelf = editing.id === actor.id;
  const canGrantOwner = actor.role === "owner";
  const activeCount = members.filter((member) => member.isActive).length;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
      <Panel
        title="People with access"
        description={`${activeCount} active of ${members.length}`}
        footer={
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setEditing(BLANK)}
          >
            Add someone
          </button>
        }
      >
        <ul className="-my-2 divide-y divide-line">
          {members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-[0.9375rem] font-semibold text-ink">
                  {member.name}
                  <StatusBadge value={member.role} />
                  {member.isActive ? null : <StatusBadge value="archived" label="No access" />}
                  {member.id === actor.id ? (
                    <span className="text-[0.75rem] font-normal text-ink-subtle">you</span>
                  ) : null}
                </p>
                <p className="mt-0.5 break-all text-[0.8125rem] text-ink-muted">{member.email}</p>
                <p className="mt-1 text-[0.75rem] text-ink-subtle">
                  {formatLastSeen(member.lastLoginAt)}
                  {member.assignedCount > 0 ? ` · ${member.assignedCount} enquiries assigned` : ""}
                  {member.replyCount > 0 ? ` · ${member.replyCount} replies sent` : ""}
                </p>
              </div>

              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setEditing(member)}
                >
                  Edit
                </button>
                {member.id === actor.id ? null : (
                  <form action={deleteAction}>
                    <input type="hidden" name="id" value={member.id} />
                    <button
                      type="submit"
                      className="btn btn-ghost btn-sm text-[#8c1d18]"
                      onClick={(event) => {
                        if (!confirm(`Remove ${member.name}? They lose access immediately.`)) {
                          event.preventDefault();
                        }
                      }}
                    >
                      Remove
                    </button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title={isNew ? "Add someone" : `Edit ${editing.name}`}
        description={
          isNew
            ? "They sign in at /admin/login with the email and password you set here."
            : "Leave the password blank to keep their current one."
        }
      >
        <form action={action} className="grid gap-4" key={editing.id || "new"}>
          <RestoreValues state={state} />
          <input type="hidden" name="id" value={editing.id} />

          <div>
            <label htmlFor="member-name" className="field-label">
              Full name
            </label>
            <input
              id="member-name"
              name="name"
              defaultValue={editing.name}
              required
              maxLength={120}
              className="input"
              autoComplete="off"
            />
          </div>

          <div>
            <label htmlFor="member-email" className="field-label">
              Email
            </label>
            <input
              id="member-email"
              name="email"
              type="email"
              defaultValue={editing.email}
              required
              className="input"
              autoComplete="off"
            />
            <p className="field-hint">This is what they sign in with.</p>
          </div>

          <div>
            <label htmlFor="member-role" className="field-label">
              Role
            </label>
            {isSelf ? (
              // A disabled control beside a hidden one of the same name is two
              // inputs claiming one field. Say it in words and submit once.
              <>
                <p className="input flex items-center bg-surface-alt text-ink-muted">
                  {editing.role}
                </p>
                <input type="hidden" name="role" value={editing.role} />
              </>
            ) : (
              <select id="member-role" name="role" defaultValue={editing.role} className="input">
                <option value="editor">Editor</option>
                <option value="admin">Admin</option>
                <option value="owner" disabled={!canGrantOwner}>
                  Owner{canGrantOwner ? "" : " — owners only"}
                </option>
              </select>
            )}
            <p className="field-hint">
              {ROLE_HELP[editing.role] ?? ROLE_HELP.editor}
              {isSelf ? " You cannot change your own role — ask another owner." : ""}
            </p>
          </div>

          <div>
            <label htmlFor="member-password" className="field-label">
              {isNew ? "Password" : "New password"}
              {isNew ? null : <span className="optional"> — optional</span>}
            </label>
            <input
              id="member-password"
              name="password"
              type="password"
              required={isNew}
              className="input"
              autoComplete="new-password"
              placeholder={isNew ? "" : "Leave blank to keep the current one"}
            />
            <p className="field-hint">
              At least 12 characters, with an uppercase letter, a lowercase letter and a number.
              Setting a new one signs them out everywhere.
            </p>
          </div>

          {isSelf ? (
            <>
              <p className="text-[0.875rem] text-ink-muted">You cannot remove your own access.</p>
              <input type="hidden" name="isActive" value="on" />
            </>
          ) : (
            <label className="flex items-start gap-2.5 text-[0.875rem] text-ink">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked={editing.isActive}
                className="mt-0.5"
              />
              <span>
                Can sign in
                <span className="mt-0.5 block text-[0.75rem] text-ink-subtle">
                  Turning this off keeps their history and ends their access immediately.
                </span>
              </span>
            </label>
          )}

          <FormMessage status={state.status} message={state.message} />
          <div className="flex gap-2">
            <SubmitButton className="btn btn-primary">
              {isNew ? "Add team member" : "Save changes"}
            </SubmitButton>
            {isNew ? null : (
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(BLANK)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      </Panel>
    </div>
  );
}
