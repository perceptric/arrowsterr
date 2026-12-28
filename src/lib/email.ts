import "server-only";
import { claritiaOn, claritiaTakes, sendClaritia } from "./claritia";
import { startFlow } from "./claritiaFlow";
import type { Email } from "./emailKit";

// Sends email through Claritia, our own email service, when CLARITIA_API_KEY is set, else through Resend
// (RESEND_API_KEY). EMAIL_FROM is the sender, like "Arrowsterr <hello@arrowsterr.com>".

const resendOn = () => Boolean(process.env.RESEND_API_KEY?.trim());
export const emailReady = () => claritiaOn() || resendOn();

/** More for one email: a plain-text copy, files, who replies go to, the sender's name, a key so a retry never sends twice, how long to wait, whether people can turn it off (claritia.ts), and whether someone is locked out without it (claritiaFlow.ts). */
export type EmailExtra = { text?: string; attachments?: { filename: string; content: string }[]; replyTo?: string | null; fromName?: string; idempotencyKey?: string; timeoutMs?: number; optional?: boolean; urgent?: boolean };

const fromWith = (name: string | undefined) => {
  const from = process.env.EMAIL_FROM?.trim() || "Arrowsterr <hello@arrowsterr.com>";
  const clean = name?.replace(/[<>"\r\n]+/g, " ").trim().slice(0, 80);
  if (!clean) return from;
  const address = from.match(/<([^>]+)>/)?.[1] ?? from;
  return `${clean} <${address}>`;
};

const waitFor = (extra: EmailExtra) => (extra.attachments?.length ? 60_000 : 15_000);

/** One email per person, so nobody sees who else got it. Each has its own key: a second try reaches only who's missing. */
async function viaClaritia(to: string[], subject: string, html: string, headers: Record<string, string> | undefined, extra: EmailExtra) {
  const failed: string[] = [];
  for (const [i, address] of to.entries()) {
    const key = extra.idempotencyKey && (to.length > 1 ? `${extra.idempotencyKey}:${i}:${address}` : extra.idempotencyKey);
    const r = await sendClaritia(
      { from: fromWith(extra.fromName), to: address, subject, html, text: extra.text, replyTo: extra.replyTo, headers, attachments: extra.attachments, optional: extra.optional },
      // Someone is waiting when there's a time limit, so one try.
      { key, timeout: extra.timeoutMs ?? waitFor(extra), ...(extra.timeoutMs ? { waits: [] } : {}) },
    );
    if (!r.sent) failed.push(r.reason);
  }
  if (failed.length) throw new Error(failed[0]);
  return true;
}

export async function sendEmail(to: string[], subject: string, html: string, headers?: Record<string, string>, extra: EmailExtra = {}) {
  if (!emailReady() || !to.length) return false;
  // Files too big for Claritia still go through Resend, while it's set up.
  if (claritiaOn() && (claritiaTakes(extra.attachments) || !resendOn())) return viaClaritia(to, subject, html, headers, extra);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      "Content-Type": "application/json",
      ...(extra.idempotencyKey ? { "Idempotency-Key": extra.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: fromWith(extra.fromName),
      to,
      subject,
      html,
      ...(extra.text ? { text: extra.text } : {}),
      ...(extra.attachments?.length ? { attachments: extra.attachments } : {}),
      ...(extra.replyTo ? { reply_to: extra.replyTo } : {}),
      ...(headers ? { headers } : {}),
    }),
    signal: AbortSignal.timeout(extra.timeoutMs ?? waitFor(extra)),
  });
  if (!res.ok) throw new Error(`Resend returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
}

export { esc } from "./emailKit";

/**
 * Send an email built with the kit (src/lib/emailKit.ts): its HTML and its plain-text copy. One with a workflow in
 * Claritia goes through that instead, while it's live there. A paused one counts as done, so the next step isn't held up.
 */
export async function sendBuilt(to: string[], mail: Email, headers?: Record<string, string>, extra: EmailExtra = {}) {
  if (mail.flow && claritiaOn() && to.length === 1) {
    const went = await startFlow({ flow: mail.flow, to: to[0]!, replyTo: extra.replyTo, fromName: extra.fromName, headers, optional: extra.optional, urgent: extra.urgent });
    if (went !== "own") return true;
  }
  return sendEmail(to, mail.subject, mail.html, headers, { text: mail.text, ...extra });
}
