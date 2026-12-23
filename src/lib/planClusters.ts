// The Content plan's clusters (supabase/082 and 109): reading them, saving a change, and what to do with a brief that
// was typed but isn't saved yet.

import type { SupabaseClient } from "@supabase/supabase-js";

export type DbError = { message: string; code?: string } | null;

export function fail(error: DbError) {
  if (error) throw new Error(error.message);
}

/** True when the error says a migration hasn't run yet: a missing column or table. */
export const missing = (error: DbError) => Boolean(error && (error.code === "42703" || error.code === "42P01" || error.code === "PGRST205"));

export type PlanCluster = { id: string; name: string; pillar: string | null; owner_id: string | null; launch_on: string | null; brief: string | null };

/** The site's clusters. Before 109 they have no owner, date or brief. Any other error throws: a failed read must never pass for a deleted cluster or an empty brief. */
export async function listPlanClusters(sb: SupabaseClient, siteId: string): Promise<PlanCluster[]> {
  const full = await sb.from("content_clusters").select("id, name, pillar, owner_id, launch_on, brief").eq("site_id", siteId).is("archived_at", null).order("position");
  if (!full.error) return (full.data ?? []) as PlanCluster[];
  if (!missing(full.error)) fail(full.error);
  const old = await sb.from("content_clusters").select("id, name, pillar").eq("site_id", siteId).is("archived_at", null).order("position");
  fail(old.error);
  return ((old.data ?? []) as Pick<PlanCluster, "id" | "name" | "pillar">[]).map((c) => ({ ...c, owner_id: null, launch_on: null, brief: null }));
}

/** The cluster isn't as the screen shows it, so the screen should read it again. */
export class ClusterChanged extends Error {}

/** Save a change to a cluster. With `from`, the brief the change started from, it never saves over a newer brief. */
export async function saveCluster(sb: SupabaseClient, id: string, change: Partial<Pick<PlanCluster, "owner_id" | "launch_on" | "brief" | "name">>, from?: string | null) {
  if (from !== undefined) {
    const now = await sb.from("content_clusters").select("brief").eq("id", id).maybeSingle();
    fail(now.error);
    if (now.data && now.data.brief !== from && now.data.brief !== change.brief) throw new ClusterChanged("Someone else changed the brief.");
  }
  const res = await sb.from("content_clusters").update(change).eq("id", id).select("id");
  fail(res.error);
  // The database gives no error when the cluster is gone or the person may not edit it. It just changes nothing.
  if (!res.data?.length) throw new ClusterChanged("This cluster was deleted, or you can't edit it anymore.");
}

/** A brief someone typed that isn't saved yet, and the saved brief it started from. */
export type KeptBrief = { text: string; from: string | null };

/** The words as they're stored: no spaces around them, and null when there are none. */
export const briefText = (text: string) => text.trim() || null;

/** Whether kept words are the saved ones already, can be saved, or would replace a brief that changed since. */
export function briefState(kept: KeptBrief | null, saved: string | null): "saved" | "unsaved" | "changed" {
  if (!kept || briefText(kept.text) === saved) return "saved";
  return kept.from === saved ? "unsaved" : "changed";
}
