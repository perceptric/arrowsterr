import "server-only";

// A brand's store on the server (docs/store-skills-plan.md): which connected site it is, and putting an approved
// product fix on it or taking it off again. The rules are in storeEdit.ts.

import type { SupabaseClient } from "@supabase/supabase-js";
import { openConfig } from "./cmsSecrets";
import { freshConfig } from "./cmsTokens";
import { applyChange, undoChange, type Store, type StoreChange } from "./storeEdit";
import { shopifyStore } from "./storeShopify";
import { wooStore } from "./storeWoo";

type ConnRow = { id: string; kind: string; name: string; config: unknown; brand_id: string | null };
export type OpenStore = { id: string; name: string; kind: "shopify" | "woocommerce"; config: Record<string, string>; store: Store };

const COLS = "id, kind, name, config, brand_id";

async function open(db: SupabaseClient, row: ConnRow): Promise<OpenStore> {
  if (row.kind === "shopify") {
    const config = await freshConfig(db, row);
    return { id: row.id, name: row.name, kind: "shopify", config, store: shopifyStore(config) };
  }
  const config = openConfig(row.config);
  return { id: row.id, name: row.name, kind: "woocommerce", config, store: wooStore(config) };
}

/** The brand's store: the one its catalog reads, else a Shopify store it publishes to. Null when it has neither. */
export async function storeOf(db: SupabaseClient, ws: string, brandId: string): Promise<OpenStore | null> {
  const [{ data: sources }, { data: conns }] = await Promise.all([
    db.from("shop_sources").select("kind, cms_connection_id").eq("brand_id", brandId).in("kind", ["shopify", "woocommerce"]),
    db.from("cms_connections").select(COLS).eq("workspace_id", ws).in("kind", ["shopify", "wordpress"]).or(`brand_id.eq.${brandId},brand_id.is.null`).order("created_at"),
  ]);
  const all = (conns ?? []) as ConnRow[];
  const used = new Set((sources ?? []).map((s) => s.cms_connection_id));
  const row = all.find((c) => used.has(c.id)) ?? all.find((c) => c.kind === "shopify" && c.brand_id === brandId) ?? all.find((c) => c.kind === "shopify");
  return row ? open(db, row) : null;
}

type Row = StoreChange & { id: number };
const say = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/** Put a set's approved changes on the store, or take its live ones off again, last one first. */
export async function runStoreSet(db: SupabaseClient, set: { id: string; workspace_id: string; connection_id: string | null }, undo: boolean) {
  const from = undo ? "applied" : "approved";
  const { data } = await db.from("changes").select("id, target_type, target_id, field, before, after").eq("change_set_id", set.id).eq("status", from).order("id", { ascending: !undo });
  const list = (data ?? []) as Row[];
  let store: Store;
  try {
    const { data: conn } = await db.from("cms_connections").select(COLS).eq("id", set.connection_id ?? "").eq("workspace_id", set.workspace_id).maybeSingle();
    if (!conn) throw new Error("That store isn't connected anymore. Connect it again in Content plan, Publishing sites.");
    ({ store } = await open(db, conn as ConnRow));
  } catch (e) {
    await db.from("change_sets").update({ status: undo ? "partly" : "failed", error: say(e) }).eq("id", set.id);
    return;
  }
  let ok = 0;
  for (const c of list) {
    try {
      if (undo) {
        await undoChange(store, c);
        await db.from("changes").update({ status: "undone", error: null }).eq("id", c.id);
      } else await db.from("changes").update({ status: "applied", ...(await applyChange(store, c)), error: null, applied_at: new Date().toISOString() }).eq("id", c.id);
      ok++;
    } catch (e) {
      await db.from("changes").update({ ...(undo ? {} : { status: "failed" }), error: say(e) }).eq("id", c.id);
    }
  }
  const bad = list.length - ok;
  const step = undo ? `${ok} undone${bad ? `, ${bad} kept because the product changed since` : ""}` : `${ok} applied${bad ? `, ${bad} failed` : ""}`;
  const status = undo ? (bad ? "partly" : "undone") : bad ? (ok ? "partly" : "failed") : "applied";
  await db.from("change_sets").update({ status, step, ...(undo ? {} : { applied_at: new Date().toISOString() }) }).eq("id", set.id);
}
