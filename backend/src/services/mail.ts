import { Resend } from "resend";
import { env } from "../config/env";

// Linked rather than attached: an image attachment on a first-contact email is
// a spam signal.
const LOGO_URL = `${env.APP_URL}/assets/images/strx.png`;

/** Escape user-supplied text (workspace names, display names, titles) before
 *  it goes into email HTML — stops markup injection and the broken/odd HTML
 *  that spam filters penalise. */
function esc(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let resend: Resend | null = null;

function getClient(): Resend {
  if (resend) return resend;
  if (!env.RESEND_API_KEY) {
    throw new Error("Email is not configured — set RESEND_API_KEY in the backend .env to enable sending.");
  }
  resend = new Resend(env.RESEND_API_KEY);
  return resend;
}

const FROM_ADDRESS = () => `${env.MAIL_FROM_NAME} <${env.MAIL_FROM_EMAIL}>`;

interface SendMailOptions {
  to: string;
  replyTo?: string;
  subject: string;
  text?: string;
  html: string;
}

async function sendMail(options: SendMailOptions): Promise<void> {
  const client = getClient();
  const { error } = await client.emails.send({
    from: FROM_ADDRESS(),
    ...options,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export interface WorkspaceInviteEmailInput {
  toEmail: string;
  workspaceName: string;
  inviterName: string;
  roleLabel: string;
  acceptUrl: string;
}

// Invitation email for the by-email workspace invite flow (PmxWorkspaceEmailInviteModel).
// Callers treat a thrown error here as non-fatal — the invitation row is
// created regardless, and the UI falls back to "copy this link" messaging —
// so this function is intentionally a thin, throwing wrapper with no
// internal try/catch of its own.
export async function sendWorkspaceInviteEmail(input: WorkspaceInviteEmailInput): Promise<void> {
  const inviter = esc(input.inviterName);
  const workspace = esc(input.workspaceName);
  const role = esc(input.roleLabel);
  const url = esc(input.acceptUrl);
  await sendMail({
    to: input.toEmail,
    // Plain, specific subject — no quotes or urgency wording, which phishing
    // filters key on for "X invited you" mails.
    subject: `${input.inviterName} invited you to ${input.workspaceName} on STAROX`,
    text: [
      `Hi,`,
      "",
      `${input.inviterName} invited you to join the ${input.workspaceName} workspace on STAROX Teamspace as ${input.roleLabel}.`,
      "",
      `Accept the invitation: ${input.acceptUrl}`,
      "",
      "The invitation expires in 7 days.",
      "",
      "If you weren't expecting this, you can ignore this email and nothing will change.",
      "",
      `— STAROX (${env.APP_URL})`,
    ].join("\n"),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; color: #1a1a1a; background: #ffffff;">
        <img src="${LOGO_URL}" alt="STAROX" width="40" height="40" style="display: block; margin-bottom: 24px;" />
        <h1 style="font-size: 18px; font-weight: 700; margin: 0 0 12px;">Join ${workspace} on STAROX</h1>
        <p style="font-size: 14px; line-height: 1.6; color: #444444; margin: 0 0 20px;">
          <strong>${inviter}</strong> invited you to join the <strong>${workspace}</strong> workspace on STAROX Teamspace as <strong>${role}</strong>.
        </p>
        <a href="${url}" style="display: inline-block; background: #0ea5e9; color: #ffffff; font-size: 14px; font-weight: 600; text-decoration: none; padding: 10px 20px; border-radius: 10px;">
          Accept invitation
        </a>
        <p style="font-size: 12px; line-height: 1.6; color: #888888; margin: 20px 0 0;">
          Or open this link: <a href="${url}" style="color: #0ea5e9; word-break: break-all;">${url}</a><br />
          The invitation expires in 7 days.
        </p>
        <p style="font-size: 12px; color: #999999; margin-top: 28px; border-top: 1px solid #eeeeee; padding-top: 16px;">
          If you weren't expecting this, you can ignore this email and nothing will change.<br />
          <a href="${env.APP_URL}" style="color: #999999;">STAROX</a>
        </p>
      </div>
    `,
  });
}

export interface TaskAssignedEmailInput {
  toEmail: string;
  assignerName: string;
  taskTitle: string;
  dueDate?: string; // pre-formatted, e.g. "Sep 4"
  openUrl: string;
}

// Task assignment email (Execution Board). Same non-fatal-at-call-site
// convention as sendFormAssignedEmail — the assignment and notification row
// are already committed before this is called.
export async function sendTaskAssignedEmail(input: TaskAssignedEmailInput): Promise<void> {
  await sendMail({
    to: input.toEmail,
    subject: `You've been assigned: ${input.taskTitle}`,
    text: [
      `${input.assignerName} assigned you a task on STAROX Teamspace.`,
      "",
      input.taskTitle,
      input.dueDate ? `Due: ${input.dueDate}` : null,
      "",
      `Open it: ${input.openUrl}`,
    ].filter((line): line is string => line !== null).join("\n"),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; color: #1a1a1a; background: #ffffff;">
        <img src="${LOGO_URL}" alt="STAROX" width="40" height="40" style="display: block; margin-bottom: 24px;" />
        <h1 style="font-size: 18px; font-weight: 700; margin: 0 0 12px;">You've been assigned a task</h1>
        <p style="font-size: 14px; line-height: 1.6; color: #444444; margin: 0 0 8px;">
          <strong>${input.assignerName}</strong> assigned you a task on STAROX Teamspace.
        </p>
        <p style="font-size: 15px; font-weight: 600; color: #1a1a1a; margin: 12px 0 4px;">${input.taskTitle}</p>
        ${input.dueDate ? `<p style="font-size: 13px; color: #888888; margin: 0 0 20px;">Due: ${input.dueDate}</p>` : `<div style="margin-bottom: 20px;"></div>`}
        <a href="${input.openUrl}" style="display: inline-block; background: #0ea5e9; color: #ffffff; font-size: 14px; font-weight: 600; text-decoration: none; padding: 10px 20px; border-radius: 10px;">
          Open task
        </a>
        <p style="font-size: 12px; color: #999999; margin-top: 28px; border-top: 1px solid #eeeeee; padding-top: 16px;">
          You're receiving this because email notifications are enabled for your account in this workspace.
        </p>
      </div>
    `,
  });
}

export interface FormAssignedEmailInput {
  toEmail: string;
  workspaceName: string;
  assignerName: string;
  formTitle: string;
  dueDate?: string; // pre-formatted, e.g. "Sep 3"
  openUrl: string;
}

// Assignment email for Forms (PmxFormSubmissionModel.assigneeUserId). Same
// non-fatal-at-call-site convention as sendWorkspaceInviteEmail — the
// assignment, notification row, and linked task are all already committed
// before this is called, so a thrown error here never blocks the assignment
// itself.
export async function sendFormAssignedEmail(input: FormAssignedEmailInput): Promise<void> {
  await sendMail({
    to: input.toEmail,
    subject: `You have been assigned a new request in "${input.workspaceName}"`,
    text: [
      `${input.assignerName} assigned you a request in "${input.workspaceName}" on STAROX Teamspace.`,
      "",
      `Request: ${input.formTitle}`,
      input.dueDate ? `Due: ${input.dueDate}` : null,
      "",
      `Open it: ${input.openUrl}`,
    ].filter((line): line is string => line !== null).join("\n"),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; color: #1a1a1a; background: #ffffff;">
        <img src="${LOGO_URL}" alt="STAROX" width="40" height="40" style="display: block; margin-bottom: 24px;" />
        <h1 style="font-size: 18px; font-weight: 700; margin: 0 0 12px;">You've been assigned a new request</h1>
        <p style="font-size: 14px; line-height: 1.6; color: #444444; margin: 0 0 8px;">
          <strong>${input.assignerName}</strong> assigned you a request in <strong>${input.workspaceName}</strong>.
        </p>
        <p style="font-size: 15px; font-weight: 600; color: #1a1a1a; margin: 12px 0 4px;">${input.formTitle}</p>
        ${input.dueDate ? `<p style="font-size: 13px; color: #888888; margin: 0 0 20px;">Due: ${input.dueDate}</p>` : `<div style="margin-bottom: 20px;"></div>`}
        <a href="${input.openUrl}" style="display: inline-block; background: #0ea5e9; color: #ffffff; font-size: 14px; font-weight: 600; text-decoration: none; padding: 10px 20px; border-radius: 10px;">
          Open request
        </a>
        <p style="font-size: 12px; color: #999999; margin-top: 28px; border-top: 1px solid #eeeeee; padding-top: 16px;">
          You're receiving this because email notifications are enabled for your account in this workspace.
        </p>
      </div>
    `,
  });
}

export interface WireDigestItem {
  senderName: string;
  conversationName: string;
  conversationType: "channel" | "dm";
  snippet: string;
  openUrl: string;
}

export interface WireDigestEmailInput {
  toEmail: string;
  recipientName: string;
  workspaceName: string;
  items: WireDigestItem[];
  unsubscribeUrl: string;
  settingsUrl: string;
}

export async function sendWireDigestEmail(input: WireDigestEmailInput): Promise<void> {
  const count = input.items.length;
  const subject = `[${input.workspaceName}] ${count} unread message${count > 1 ? "s" : ""} on Wire`;

  const itemRowsHtml = input.items
    .map((item) => {
      const header = item.conversationType === "channel" ? `#${item.conversationName}` : item.senderName;
      return `
        <div style="margin-bottom: 16px; padding: 12px 14px; background: #fafafa; border: 1px solid #eaeaea; border-radius: 8px;">
          <div style="font-size: 13px; font-weight: 600; color: #0ea5e9; margin-bottom: 4px;">
            ${header}
          </div>
          <p style="font-size: 13.5px; line-height: 1.5; color: #222222; margin: 0 0 8px;">
            <strong>${item.senderName}:</strong> ${item.snippet}
          </p>
          <a href="${item.openUrl}" style="font-size: 12px; color: #0ea5e9; text-decoration: none; font-weight: 500;">
            Reply in Wire &rarr;
          </a>
        </div>
      `;
    })
    .join("");

  const textLines = [
    `Unread messages in ${input.workspaceName} on STAROX Wire:`,
    "",
    ...input.items.map(
      (i) => `• [${i.conversationType === "channel" ? "#" + i.conversationName : i.senderName}] ${i.senderName}: ${i.snippet} (${i.openUrl})`
    ),
    "",
    `Manage notification preferences: ${input.settingsUrl}`,
    `Unsubscribe from Wire email notifications: ${input.unsubscribeUrl}`,
  ].join("\n");

  await sendMail({
    to: input.toEmail,
    subject,
    text: textLines,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; color: #1a1a1a; background: #ffffff;">
        <img src="${LOGO_URL}" alt="STAROX" width="36" height="36" style="display: block; margin-bottom: 20px;" />
        <h1 style="font-size: 18px; font-weight: 700; margin: 0 0 8px;">You have unread messages in ${input.workspaceName}</h1>
        <p style="font-size: 13px; line-height: 1.5; color: #555555; margin: 0 0 20px;">
          Here is a summary of what you missed while away from Wire:
        </p>
        <div style="margin-bottom: 24px;">
          ${itemRowsHtml}
        </div>
        <div style="border-top: 1px solid #eeeeee; padding-top: 16px; font-size: 11.5px; color: #888888; line-height: 1.6;">
          <p style="margin: 0 0 6px;">
            You received this because email notifications are enabled in your STAROX Wire settings.
          </p>
          <p style="margin: 0;">
            <a href="${input.unsubscribeUrl}" style="color: #666666; text-decoration: underline;">Unsubscribe from email digests</a>
            &nbsp;·&nbsp;
            <a href="${input.settingsUrl}" style="color: #666666; text-decoration: underline;">Notification settings</a>
          </p>
        </div>
      </div>
    `,
  });
}

