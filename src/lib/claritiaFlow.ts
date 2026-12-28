// The getting-started emails that have a workflow in Claritia (worker-intel/products/arrowsterr.ts in its repo), so the
// team edits them there. Each builder in emails.ts names its workflow's event and the details it shows. While that
// workflow is a draft, or something is wrong with it, the app sends its own copy; while it's paused, nobody gets it.
// Pure, with no imports of ours, so tests/claritiaFlow.test.ts runs it.
import { createHash } from "node:crypto";

export type Detail = string | number | null | undefined;
export type Flow = { event: string; details: Record<string, Detail> };
export type FlowSend = { flow: Flow; to: string; replyTo?: string | null; fromName?: string; headers?: Record<string, string>; optional?: boolean; urgent?: boolean };
/** `sent`: Claritia took it. `paused`: the team stopped this one. `own`: the app sends its own copy. */
export type FlowResult = "sent" | "paused" | "own";

/** What Claritia takes for one detail, and for all of them together. */
const MAX_DETAIL = 2000;
const MAX_ALL = 9500;
const WAITS = [500, 1500, 4000];
const TIMEOUT = 15_000;
const URGENT_TIMEOUT = 1500;

/** The details as Claritia takes them: words only, blanks left out. */
export const detailsOf = (d: Flow["details"]): Record<string, string> =>
  Object.fromEntries(Object.entries(d).flatMap(([k, v]) => (v === null || v === undefined || String(v).trim() === "" ? [] : [[k, String(v).slice(0, MAX_DETAIL)]])));

/**
 * Starts the email's workflow. Throws when Claritia can't say whether it went, so the caller tries again later: the
 * same email carries the same key, so it never arrives twice. An `urgent` one, like a sign-in link, has one quick try:
 * paused, late or refused, the app's own copy goes, because someone locked out is worse than two copies of a link.
 */
export async function startFlow(m: FlowSend, o: { fetch?: typeof fetch; waits?: number[] } = {}): Promise<FlowResult> {
  const apiKey = process.env.CLARITIA_API_KEY?.trim();
  if (!apiKey) return "own";
  const properties = detailsOf(m.flow.details);
  if (JSON.stringify(properties).length > MAX_ALL) return "own";
  const key = createHash("sha256").update(JSON.stringify([m.flow.event, m.to.toLowerCase(), properties])).digest("hex");
  const body = JSON.stringify({
    event: m.flow.event,
    email: m.to,
    properties,
    ...(m.replyTo ? { reply_to: m.replyTo } : {}),
    ...(m.fromName ? { from_name: m.fromName } : {}),
    ...(m.headers ? { headers: m.headers } : {}),
    ...(m.optional ? { optional: true } : {}),
    idempotency_key: `flow:${key}`,
  });
  const waits = m.urgent ? [] : (o.waits ?? WAITS);
  for (let i = 0; ; i++) {
    let reason: string;
    try {
      const res = await (o.fetch ?? fetch)(`${process.env.CLARITIA_URL?.trim() || "https://app.tryclaritia.com"}/api/v1/events`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(m.urgent ? URGENT_TIMEOUT : TIMEOUT),
      });
      const said = await res.text();
      if (res.ok) return ((JSON.parse(said) as { emails?: unknown[] }).emails ?? []).length ? "sent" : "own";
      if (res.status === 409 && said.includes("workflow_paused")) return m.urgent ? "own" : "paused";
      reason = `Claritia ${res.status}: ${said.slice(0, 300)}`;
      if (res.status < 500 && ![408, 409, 429].includes(res.status)) {
        console.error(`mail: ${m.flow.event} went out as the app's own copy. ${reason}`);
        return "own";
      }
    } catch (e) {
      reason = `Claritia: ${e instanceof Error ? e.message : "no answer"}`;
    }
    if (m.urgent) return "own";
    if (i >= waits.length) throw new Error(reason);
    await new Promise((r) => setTimeout(r, waits[i]));
  }
}
