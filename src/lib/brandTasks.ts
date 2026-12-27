import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "./serverAuth";

// Tasks each brand used in the workspace's month, and its own limit when it has one (supabase/121_brand_separation.sql).
// The month's tasks stay one pool for the workspace: this says where they went. take() in entitlements.ts counts here,
// for the brand of the request or job that's running (meter.ts). Before 121 runs, nothing is counted or blocked.

/** The words of an error that means 121 hasn't run yet. */
export const before121 = (e: { message: string } | null | undefined) => Boolean(e && /brand_id|brand_tasks|task_limit|teams_webhook|discord_webhook/.test(e.message));

const id = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

/** The brand a request or job is about: named outright, or through its website, piece, draft or website fix. Else the brand on screen (openBrand). */
export async function brandOfBody(ws: string, b: Record<string, unknown>): Promise<string | null> {
  const db = adminClient();
  if (!db) return null;
  if (id(b.brandId)) return id(b.brandId);
  const one = async (table: string, col: string, key: string) => ((await db.from(table).select(col).eq("id", key).eq("workspace_id", ws).maybeSingle()).data as Record<string, unknown> | null)?.[col];
  const item = id(b.itemId);
  const doc = id(b.docId);
  const site = id(b.siteId) ?? id(item ? await one("calendar_items", "site_id", item) : doc ? await one("docs", "site_id", doc) : null);
  return (site ? id(await one("sites", "brand_id", site)) : null) ?? id(b.openBrand);
}

/** Count n tasks on a brand. False when that would pass the brand's own limit. */
export async function takeBrandTasks(db: SupabaseClient, brandId: string, ws: string, period: string, n: number): Promise<boolean> {
  const { data, error } = await db.rpc("take_brand_tasks", { p_brand: brandId, p_ws: ws, p_period: period, p_n: n });
  if (error && !before121(error)) console.error("Brand tasks:", error.message);
  return Boolean(error) || data !== false;
}

export async function giveBackBrandTasks(db: SupabaseClient, brandId: string, period: string, n: number) {
  const { error } = await db.rpc("give_back_brand_tasks", { p_brand: brandId, p_period: period, p_n: n });
  if (error && !before121(error)) console.error("Brand tasks:", error.message);
}

/** The answer when a brand is at its own limit. It isn't the plan's limit, so it offers no upgrade. */
export async function brandLimitReached(db: SupabaseClient, brandId: string): Promise<Response> {
  const [brand, own] = await Promise.all([db.from("brands").select("name").eq("id", brandId).maybeSingle(), db.from("brand_settings").select("task_limit").eq("brand_id", brandId).maybeSingle()]);
  const name = (brand.data as { name: string } | null)?.name ?? "This brand";
  const most = (own.data as { task_limit: number | null } | null)?.task_limit;
  const error = `${name} is at its own limit${most ? ` of ${most.toLocaleString("en-US")} tasks` : ""} this month. An admin can raise it in Settings, then Plans & billing.`;
  return Response.json({ error, limit: true, metric: "tasks", boost: null }, { status: 429 });
}
