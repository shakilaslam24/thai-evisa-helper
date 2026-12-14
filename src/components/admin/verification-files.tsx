"use client";

import { useActionState } from "react";
import { addVerificationFileAction } from "@/app/admin/(dashboard)/seo/actions";
import { FormMessage, SubmitButton } from "./form-controls";
import { IDLE_STATE } from "./action-state";
import { RestoreValues } from "./restore-values";
import { Panel } from "./ui";

type FileRow = { id: string; path: string; content: string; note: string };

/**
 * Verification files, for proving the site belongs to you.
 *
 * Adding a business to Google Maps asks you to verify ownership, and one way
 * is a file at the root of the site. The filename is Google's, so it cannot
 * live in the codebase — it goes here and is served straight away, which is
 * the whole point: no deploy, no developer.
 */
export function VerificationFiles({
  files,
  siteUrl,
  deleteAction,
}: {
  files: FileRow[];
  siteUrl: string;
  deleteAction: (formData: FormData) => Promise<void>;
}) {
  const [state, action] = useActionState(addVerificationFileAction, IDLE_STATE);
  const origin = siteUrl.replace(/\/+$/, "");
  // Without this the banner said "check the highlighted fields" and nothing
  // was highlighted, which tells an administrator nothing at all.
  const fieldError = (name: string) =>
    state.status === "error" ? state.fieldErrors?.[name] : undefined;

  return (
    <Panel
      title="Ownership verification files"
      description="For Google Business Profile, Search Console, Bing and the like, when they ask you to upload a file rather than add a tag."
    >
      {files.length > 0 ? (
        <ul className="mb-6 divide-y divide-line border-b border-line">
          {files.map((file) => (
            <li key={file.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <a
                  href={`${origin}/${file.path}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all font-mono text-[0.8125rem] font-medium text-ink underline-offset-4 hover:underline"
                >
                  /{file.path}
                </a>
                <p className="mt-0.5 break-all font-mono text-[0.75rem] text-ink-subtle">
                  {file.content}
                </p>
                {file.note ? (
                  <p className="mt-1 text-[0.75rem] text-ink-muted">{file.note}</p>
                ) : null}
              </div>
              <form action={deleteAction}>
                <input type="hidden" name="id" value={file.id} />
                <button
                  type="submit"
                  className="btn btn-ghost btn-sm text-[#8c1d18]"
                  onClick={(event) => {
                    if (!confirm(`Remove /${file.path}? Verification may be withdrawn.`)) {
                      event.preventDefault();
                    }
                  }}
                >
                  Remove
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : null}

      <form action={action} className="grid gap-4">
        <RestoreValues state={state} />

        <div>
          <label htmlFor="verification-path" className="field-label">
            Filename
          </label>
          <input
            id="verification-path"
            name="path"
            placeholder="google1a2b3c4d5e6f.html"
            required
            maxLength={120}
            className="input font-mono"
            autoComplete="off"
          />
          <p className="field-hint">
            Exactly as the provider gave it. Just the name — it is served from the root of the site,
            so it ends up at {origin || "https://your-site"}/the-file.html
          </p>
          {fieldError("path") ? <p className="field-error">{fieldError("path")}</p> : null}
        </div>

        <div>
          <label htmlFor="verification-content" className="field-label">
            What goes inside it
          </label>
          <input
            id="verification-content"
            name="content"
            placeholder="google-site-verification: google1a2b3c4d5e6f.html"
            required
            maxLength={2000}
            className="input font-mono"
            autoComplete="off"
          />
          <p className="field-hint">
            Open the file the provider gave you and copy the single line inside it.
          </p>
          {fieldError("content") ? <p className="field-error">{fieldError("content")}</p> : null}
        </div>

        <div>
          <label htmlFor="verification-note" className="field-label">
            What it is for <span className="optional">— optional</span>
          </label>
          <input
            id="verification-note"
            name="note"
            placeholder="Google Business Profile — Gulshan office"
            maxLength={160}
            className="input"
            autoComplete="off"
          />
          <p className="field-hint">So nobody deletes it later wondering what it was.</p>
          {fieldError("note") ? <p className="field-error">{fieldError("note")}</p> : null}
        </div>

        <FormMessage status={state.status} message={state.message} />
        <div>
          <SubmitButton className="btn btn-primary">Add file</SubmitButton>
        </div>
      </form>
    </Panel>
  );
}
