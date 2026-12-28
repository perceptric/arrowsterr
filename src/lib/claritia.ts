// Sends one email through Claritia, our own email service, and checks what it calls back with. The app writes the whole
// email; Claritia delivers it, and keeps its log and its blocked addresses. On when CLARITIA_API_KEY is set. Pure, with
// no imports of ours, so tests/claritia.test.ts runs it.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export type ClaritiaMail = {
  /** "Name <address>", on the domain that's set up in Claritia. */
  from: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string | null;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: string }[];
  /** Tips, digests and alerts people can turn off: a spam complaint about one never stops a sign-in code. */
  optional?: boolean;
};
export type ClaritiaOpts = {
  /** Names this email for good, so sending it again sends nothing new. */
  key?: string;
  /** The email's group in Claritia's Logs. */
  group?: string;
  timeout?: number;
  waits?: number[];
  fetch?: typeof fetch;
};
export type ClaritiaResult =
  | { sent: true }
  /** `permanent`: this email itself is refused, so trying it again can't help. */
  | { sent: false; permanent: boolean; reason: string };

const WAITS = [500, 1500, 4000];
const MAX = { key: 200, subject: 250, name: 100, files: 5, fileChars: 13_900_000 }; // files: 10 MB, as base64

export const claritiaOn = () => Boolean(process.env.CLARITIA_API_KEY?.trim());

/** Whether Claritia takes these files: up to 5, and 10 MB together. */
export const claritiaTakes = (files: { content: string }[] = []) => files.length <= MAX.files && files.reduce((n, f) => n + f.content.length, 0) <= MAX.fileChars;

/** "Name <address>", '"Name" <address>' or a bare address, apart. */
export function senderOf(from: string): { address: string; name: string } {
  const m = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(from);
  return m ? { address: m[2]!.trim(), name: m[1]!.replace(/^"(.*)"$/, "$1").replace(/\\(.)/g, "$1").trim() } : { address: from.trim(), name: "" };
}

/** Sends one email. Never throws. Every try carries the same key, so one call never arrives twice. */
export async function sendClaritia(m: ClaritiaMail, o: ClaritiaOpts = {}): Promise<ClaritiaResult> {
  const apiKey = process.env.CLARITIA_API_KEY?.trim();
  if (!apiKey) return { sent: false, permanent: false, reason: "Email isn't set up." };
  const { address, name } = senderOf(m.from);
  const body = JSON.stringify({
    email: o.group ?? (m.optional ? "tips" : "product"),
    to: m.to,
    from: address,
    ...(name ? { from_name: name.slice(0, MAX.name) } : {}),
    // One line, and no longer than Claritia takes.
    subject: m.subject.replace(/\s+/g, " ").trim().slice(0, MAX.subject),
    html: m.html,
    ...(m.text ? { text: m.text } : {}),
    ...(m.replyTo ? { reply_to: m.replyTo } : {}),
    ...(m.headers ? { headers: m.headers } : {}),
    ...(m.attachments?.length ? { attachments: m.attachments } : {}),
    // When it's never confirmed: twice is better than never for a code or a security note. A tip can be lost.
    ...(m.optional ? { optional: true } : { retry_unclear: true }),
    idempotency_key: (o.key ?? randomUUID()).slice(0, MAX.key),
  });
  const waits = o.waits ?? WAITS;
  for (let i = 0; ; i++) {
    let reason: string;
    try {
      const res = await (o.fetch ?? fetch)(`${process.env.CLARITIA_URL?.trim() || "https://app.tryclaritia.com"}/api/v1/emails/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(o.timeout ?? 15_000),
      });
      const said = (await res.text().catch(() => "")).slice(0, 300);
      if (res.ok) {
        // An address that bounced or complained before. Trying again wouldn't change it.
        if (/"status"\s*:\s*"suppressed"/.test(said)) console.error("mail: not sent, Claritia has the address on its blocked list");
        return { sent: true };
      }
      reason = `Claritia ${res.status}: ${said}`;
      // Only a problem with a field is this email's own. A wrong key, a domain that isn't ready or a full day isn't.
      if (![408, 409, 429].includes(res.status) && res.status < 500) return { sent: false, permanent: said.includes('"invalid_fields"'), reason };
    } catch (e) {
      reason = `Claritia: ${e instanceof Error ? e.message : "no answer"}`;
    }
    if (i >= waits.length) return { sent: false, permanent: false, reason };
    await new Promise((r) => setTimeout(r, waits[i]));
  }
}

/** Whether a call came from Claritia: its claritia-signature header is t=<time>,v1=<hmac of "time.body">, at most five minutes old. */
export function fromClaritia(body: string, header: string | null, secret: string | undefined, now = Date.now()): boolean {
  const t = /(?:^|,)t=(\d+)/.exec(header ?? "")?.[1];
  if (!secret || !t || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const want = createHmac("sha256", secret).update(`${t}.${body}`).digest();
  return [...header!.matchAll(/v1=([0-9a-f]+)/g)].some(([, hex]) => {
    const got = Buffer.from(hex!, "hex");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}
