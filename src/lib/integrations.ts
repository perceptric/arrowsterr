import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hashKey, keyKind, keyOf, makeKey, rowProblem, type KeyRow } from "./apiKeys";
import { entitlement, type Entitlement } from "./entitlements";
import type { KeyScope } from "./keyScope";
import { alertTarget, type EventName } from "./integrationTypes";
import { shares, type Metric } from "./visibility";
import { adminClient } from "./serverAuth";

// Slack alerts, API keys and webhooks. Slack, Zapier and the API are on Pro and up (the plan's `alerts`).

const app = () => process.env.APP_URL?.trim().replace(/\/+$/, "") || "https://app.arrowsterr.com";

/** A new API key. Only its hash is saved, so it is shown once. */
export const newKey = () => makeKey("live");

/** Who an API request is: its workspace, and for a brand key, the one brand it may see. */
export type ApiAccess = KeyScope & { brandId: string | null };
type AuthOpts = { mcp?: boolean; brandKey?: boolean };
type Ent = (ws: string) => Promise<Pick<Entitlement, "readOnly" | "limits">>;

/**
 * The workspace an API request belongs to, from its key. Returns a Response when the key is missing, wrong or not allowed.
 * Brand keys are refused unless the route says it handles them (brandKey), and such a route loads brands only
 * through brandRows or brandById (src/lib/keyScope.ts), so it sees that one brand.
 */
export async function apiAuth(request: Request, opts: AuthOpts = {}): Promise<ApiAccess | { denied: Response }> {
  const db = adminClient();
  if (!db) return { denied: Response.json({ error: "The API is not set up on the server." }, { status: 500 }) };
  return keyAuth(db, keyOf(request), opts);
}

/** apiAuth once the key and database are known. */
export async function keyAuth(db: SupabaseClient, key: string, opts: AuthOpts = {}, ent: Ent = entitlement): Promise<ApiAccess | { denied: Response }> {
  const deny = (error: string, status: number) => ({ denied: Response.json({ error }, { status }) });
  const kind = keyKind(key);
  if (!kind) return deny("Add your API key in the X-API-Key header.", 401);
  if (kind === "partner") return deny("A partner key only works on /api/partner. Use an API key or a brand key here.", 401);
  if (kind === "brand" && !opts.brandKey) return deny("A brand key sees one brand. This endpoint covers the whole workspace, so it needs an API key.", 403);
  // "*" so the check keeps working before the expires_at, partner and brand_id columns exist.
  const { data } = await db.from("api_keys").select("*").eq("hash", hashKey(key)).maybeSingle();
  const problem = rowProblem(kind, data as KeyRow | null);
  if (problem === "expired") return deny("This token expired. Your app should refresh it.", 401);
  if (problem) return deny("This API key is not valid.", 401);
  const row = data as KeyRow;
  const e = await ent(row.workspace_id);
  // A brand key's answers reach a partner's customer, so they never name Arrowsterr's plans (src/lib/mcp/whiteLabel.ts).
  if (e.readOnly) return deny(kind === "brand" ? "This account is read-only right now." : "This workspace is read-only.", 402);
  if (kind === "brand" && !e.limits.partner) return deny("This brand key's workspace no longer has the partner API.", 403);
  if (opts.mcp ? !e.limits.mcp : !e.limits.alerts) return deny(kind === "brand" ? "This key can't use this right now." : opts.mcp ? "The MCP server is on Starter and up." : "The API is on Pro and up.", 403);
  await db.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
  return { db, ws: row.workspace_id, brandId: kind === "brand" ? (row.brand_id ?? null) : null };
}

/** An alert in Microsoft Teams, as an Adaptive Card through a Teams Workflows webhook. */
export async function teamsSend(url: string, text: string, lines: string[] = []) {
  const card = {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.4",
    body: [{ type: "TextBlock", text, weight: "Bolder", size: "Medium", wrap: true }, ...lines.map((l) => ({ type: "TextBlock", text: `• ${l}`, wrap: true, spacing: "Small" }))],
    actions: [{ type: "Action.OpenUrl", title: "Open Arrowsterr", url: app() }],
  };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content: card }] }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Teams returned ${res.status}: ${(await res.text()).slice(0, 120)}`);
}

/** An alert in a Discord channel through a channel webhook. */
export async function discordSend(url: string, text: string, lines: string[] = []) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "Arrowsterr",
      allowed_mentions: { parse: [] },
      embeds: [{ title: text.slice(0, 256), description: lines.map((l) => `• ${l}`).join("\n").slice(0, 4000) || undefined, url: app(), color: 0x0943b0 }],
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Discord returned ${res.status}: ${(await res.text()).slice(0, 120)}`);
}

/** Send one message to the Slack, Teams and Discord channels that are set. Errors are logged and never thrown. */
export async function teamChatSend(to: { slack: string | null; teams: string | null; discord: string | null }, text: string, lines: string[] = []) {
  const failed = (name: string) => (e: unknown) => console.error(`${name} message failed:`, e instanceof Error ? e.message : e);
  await Promise.all([
    to.slack ? slackSend(to.slack, text, lines).catch(failed("Slack")) : null,
    to.teams ? teamsSend(to.teams, text, lines).catch(failed("Teams")) : null,
    to.discord ? discordSend(to.discord, text, lines).catch(failed("Discord")) : null,
  ]);
}

export async function slackSend(url: string, text: string, lines: string[] = []) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `*${text}*${lines.length ? `\n${lines.map((l) => `• ${l}`).join("\n")}` : ""}` } },
        { type: "context", elements: [{ type: "mrkdwn", text: `<${app()}|Open Arrowsterr>` }] },
      ],
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Slack returned ${res.status}: ${(await res.text()).slice(0, 120)}`);
}

/** Send an event to every webhook that listens for it. A webhook that is gone (410) is removed, the way Zapier asks. */
/** The brand an event is about, as every event names it. */
export async function eventBrandOf(db: SupabaseClient, brandId: string | null | undefined): Promise<{ brand?: { id: string; name: string; domain: string } }> {
  const { data } = brandId ? await db.from("brands").select("id, name, domain").eq("id", brandId).maybeSingle() : { data: null };
  return data ? { brand: data as { id: string; name: string; domain: string } } : {};
}

/** The brand's own team chat channels and alert size, each falling back to the workspace's. No brand: the workspace's. */
export async function alertTargetFor(db: SupabaseClient, ws: string, brandId: string | null) {
  const [{ data: cfg }, { data: own }] = await Promise.all([
    // "*" so columns a migration adds are read when they exist, without failing before it.
    db.from("integrations").select("*").eq("workspace_id", ws).maybeSingle(),
    brandId ? db.from("brand_settings").select("*").eq("brand_id", brandId).maybeSingle() : { data: null },
  ]);
  return alertTarget(own, cfg);
}

export async function dispatch(db: SupabaseClient, ws: string, event: EventName, payload: Record<string, unknown>) {
  // Automations listening for this event start first, on every plan (zippieTasksServer.ts). Webhooks are Pro and up.
  await import("./zippieTasksServer").then((m) => m.fireAutomations(db, ws, event, payload)).catch(() => {});
  const e = await entitlement(ws);
  if (!e.limits.alerts) return;
  const { data: hooks } = await db.from("webhooks").select("id, url, event").eq("workspace_id", ws);
  await Promise.all(
    (hooks ?? [])
      .filter((h) => h.event === event || h.event === "*")
      .map(async (h) => {
        try {
          const res = await fetch(h.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event, ...payload }), signal: AbortSignal.timeout(10_000) });
          if (res.status === 410) await db.from("webhooks").delete().eq("id", h.id);
        } catch (err) {
          console.error("Webhook failed:", err instanceof Error ? err.message : err);
        }
      }),
  );
}

/**
 * After a brand's daily numbers are saved: send the day's result to webhooks, and a Slack alert when
 * visibility moved by the brand's alert size (or the workspace's) or a competitor overtook the brand.
 * Only AIs checked on both days are compared, since Claude and Perplexity run weekly.
 */
export async function afterDaily(db: SupabaseClient, ws: string, brandId: string, day: string) {
  const e = await entitlement(ws);
  if (!e.limits.alerts) return;
  const since = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 864e5).toISOString().slice(0, 10);
  const { data } = await db.from("daily_metrics").select("day, engine, named, is_you, answers, mentions").eq("brand_id", brandId).gte("day", since).lte("day", day);
  const rows = (data ?? []) as Metric[];
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const prevDay = days.filter((d) => d < day).pop();
  const { data: brand } = await db.from("brands").select("id, name, domain").eq("id", brandId).maybeSingle();
  if (!brand) return;
  const today = rows.filter((r) => r.day === day);
  const before = prevDay ? rows.filter((r) => r.day === prevDay) : [];
  const on = (list: Metric[]) => new Set(list.filter((r) => r.named === "" && r.answers > 0).map((r) => r.engine));
  const both = prevDay ? new Set([...on(today)].filter((x) => on(before).has(x))) : on(today);
  const now = shares(today, both);
  const was = shares(before, both);
  const you = now.find((x) => x.you)?.visibility ?? 0;
  const youBefore = prevDay ? (was.find((x) => x.you)?.visibility ?? 0) : null;
  const change = youBefore === null ? null : Math.round((you - youBefore) * 10) / 10;
  const rivals = now.filter((x) => !x.you).sort((a, b) => b.visibility - a.visibility);
  const result = {
    brand: { id: brand.id, name: brand.name, domain: brand.domain },
    day,
    visibility: you,
    previous: youBefore,
    change,
    competitors: rivals.slice(0, 5).map((r) => ({ name: r.name, visibility: r.visibility })),
  };
  await dispatch(db, ws, "daily.result", result);
  if (youBefore === null) return;

  const to = await alertTargetFor(db, ws, brandId);
  const { points } = to;
  const reasons: string[] = [];
  if (change !== null && Math.abs(change) >= points) reasons.push(`AI visibility ${change < 0 ? "fell" : "rose"} ${Math.abs(change)} points, to ${you}%`);
  for (const r of rivals) {
    const prev = was.find((x) => x.name.toLowerCase() === r.name.toLowerCase())?.visibility ?? 0;
    if (r.visibility > you && prev <= youBefore) reasons.push(`${r.name} overtook you: ${r.visibility}% vs your ${you}%`);
  }
  if (!reasons.length) return;
  await dispatch(db, ws, "visibility.alert", { ...result, reasons });
  // The email shows each AI's move and the first rival that passed the brand.
  const byEngine = (list: Metric[], e: string) => shares(list.filter((r) => r.engine === e), new Set([e])).find((x) => x.you)?.visibility ?? 0;
  const engines = [...both].sort().map((e) => ({ engine: e, now: byEngine(today, e), was: byEngine(before, e) }));
  const passer = rivals.find((r) => r.visibility > you && (was.find((x) => x.name.toLowerCase() === r.name.toLowerCase())?.visibility ?? 0) <= youBefore);
  const overtaken = passer ? { name: passer.name, visibility: passer.visibility, before: was.find((x) => x.name.toLowerCase() === passer.name.toLowerCase())?.visibility ?? 0 } : null;
  const { emailAlert } = await import("./notify");
  await emailAlert(db, ws, brand, day, { you, before: youBefore, overtaken, engines, prevDay: prevDay! }).catch((err) => console.error("Alert email failed:", err instanceof Error ? err.message : err));
  const title = `${brand.name}: AI visibility ${change! < 0 ? "dropped" : change! > 0 ? "changed" : "alert"}`;
  await teamChatSend(to, title, reasons);
}
