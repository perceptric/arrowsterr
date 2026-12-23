import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { seal, unseal } from "./google";

// A publishing site's keys (cms_connections.config) are encrypted before they are saved, with the same key as Google's
// tokens (google.ts), so a copy of the database alone can't sign in to a customer's website. The column holds
// { sealed: "…" }. Sites saved before this hold their keys as plain JSON: openConfig reads both, and the worker
// encrypts the old ones (sealOldSites).

export type CmsConfig = Record<string, string>;

/** A site's keys, ready to save. */
export const sealConfig = (config: CmsConfig) => ({ sealed: seal(JSON.stringify(config)) });

/** A site's keys from the database, encrypted or from before. */
export function openConfig(saved: unknown): CmsConfig {
  const config = (saved ?? {}) as CmsConfig;
  if (typeof config.sealed !== "string") return config;
  try {
    return JSON.parse(unseal(config.sealed)) as CmsConfig;
  } catch {
    // GOOGLE_TOKEN_KEY (or SUPABASE_SECRET_KEY, when that is not set) changed since the site was connected.
    throw new Error("This site's saved sign-in can't be read anymore. Connect the site again.");
  }
}

/** Encrypt the sites saved before keys were encrypted. Safe to run again: it only touches rows that are still plain. */
export async function sealOldSites(db: SupabaseClient, limit = 200): Promise<number> {
  const { data, error } = await db.from("cms_connections").select("id, config").is("config->>sealed", null).limit(limit);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    // The filter is checked again here, so a token renewed in between is never overwritten by the older one.
    const res = await db.from("cms_connections").update({ config: sealConfig((row.config ?? {}) as CmsConfig) }).eq("id", row.id).is("config->>sealed", null);
    if (res.error) throw new Error(res.error.message);
  }
  return data?.length ?? 0;
}
