import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Outbound email for replies sent from the enquiry workspace.
 *
 * The connection lives entirely in the environment, never in the database and
 * never in the admin panel: an SMTP password is a secret, and the brief is
 * explicit that secrets stay out of the browser and out of the repository. The
 * admin panel shows whether email is configured and who it sends as — it can
 * never read or change the password.
 *
 * Replies are plain text on purpose. A consultancy's answer is a letter, not a
 * newsletter, and plain text cannot carry markup a customer's mail client has
 * to be trusted to sanitise.
 */

export type EmailConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
};

export function emailConfig(): EmailConfig | null {
  const host = (process.env.SMTP_HOST ?? "").trim();
  const user = (process.env.SMTP_USER ?? "").trim();
  const password = process.env.SMTP_PASSWORD ?? "";
  if (!host || !user || !password) return null;

  const port = Number((process.env.SMTP_PORT ?? "587").trim()) || 587;
  // Falls back to the login address, which is what a small team almost always
  // wants and what Gmail requires anyway — it refuses to send as anyone else.
  const from = (process.env.SMTP_FROM ?? "").trim() || user;
  return { host, port, user, password, from };
}

export function isEmailConfigured(): boolean {
  return emailConfig() !== null;
}

/** Describes the sender without ever revealing the password. */
export function emailSenderSummary(): { configured: boolean; from: string; host: string } {
  const config = emailConfig();
  return config
    ? { configured: true, from: config.from, host: `${config.host}:${config.port}` }
    : { configured: false, from: "", host: "" };
}

let cached: Transporter | null = null;

function transport(config: EmailConfig): Transporter {
  // One connection pool per process. Nodemailer reconnects on its own.
  cached ??= nodemailer.createTransport({
    host: config.host,
    port: config.port,
    // 465 is implicit TLS; 587 upgrades with STARTTLS. Never plain.
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.password },
  });
  return cached;
}

export type SendResult = { ok: true } | { ok: false; error: string };

/**
 * Sends one reply. Never throws: a failure is a value, so the caller can store
 * it against the reply and show the administrator what went wrong.
 */
export async function sendReplyEmail(input: {
  to: string;
  subject: string;
  body: string;
  /** Appears as "Karim (DreamFly Consultancy)" so the customer knows who wrote. */
  senderName: string;
  companyName: string;
  /** Where a customer's answer should land. */
  replyTo?: string;
}): Promise<SendResult> {
  const config = emailConfig();
  if (!config) {
    return {
      ok: false,
      error: "Email is not configured on the server (SMTP_HOST / SMTP_USER / SMTP_PASSWORD).",
    };
  }

  const displayName = input.senderName.trim()
    ? `${input.senderName.trim()} · ${input.companyName}`
    : input.companyName;

  try {
    await transport(config).sendMail({
      from: { name: displayName, address: config.from },
      to: input.to,
      replyTo: input.replyTo?.trim() || config.from,
      subject: input.subject,
      text: input.body,
    });
    return { ok: true };
  } catch (error) {
    // The message can carry the host and the account, which is fine to show an
    // administrator, but never the password — nodemailer does not include it.
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message.slice(0, 500) };
  }
}

/** Proves the credentials work, without sending anything to a customer. */
export async function verifyEmailConnection(): Promise<SendResult> {
  const config = emailConfig();
  if (!config) return { ok: false, error: "Email is not configured on the server." };
  try {
    await transport(config).verify();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
    };
  }
}
