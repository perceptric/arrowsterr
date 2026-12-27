import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { brandOfPage } from "./brandKnowledge";
import { before121 } from "./brandTasks";
import { withoutStyle } from "./writerPersona";

// Knowledge pages for one brand's work (supabase/121_brand_separation.sql): the brand's own, then those marked All
// brands (brand_id null). Zippie's chats and the writer both read them here, so neither sees another client's page.

type Page = { kind: string; source: string; brand_id?: string | null; name?: string; content?: string };

/**
 * The pages work on this brand may read, its own first. No brand: only the ones for every brand.
 * An older persona page comes without its style lists: how to write comes from the samples (styleSamples.ts).
 * `cols` needs kind and source, for the days before 121 runs, when a page's brand is the one whose site it came from.
 */
export async function knowledgeFor<T extends Page>(db: SupabaseClient, ws: string, brandId: string | null, cols: string): Promise<T[]> {
  const pages = (c: string) => db.from("ask_knowledge").select(c).eq("workspace_id", ws);
  const all = await (brandId ? pages(`${cols}, brand_id`).or(`brand_id.is.null,brand_id.eq.${brandId}`).order("brand_id", { nullsFirst: false }) : pages(`${cols}, brand_id`).is("brand_id", null)).order("created_at");
  if (!all.error) return ((all.data ?? []) as unknown as T[]).map(withoutStyle);
  if (!before121(all.error)) return [];
  const [old, brands] = await Promise.all([pages(cols).order("created_at"), db.from("brands").select("id, domain").eq("workspace_id", ws)]);
  return ((old.data ?? []) as unknown as T[]).filter((p) => [null, brandId].includes(brandOfPage(p, brands.data ?? []))).map(withoutStyle);
}

/** Add Knowledge pages, each for its brand. Before 121 runs they're saved without one, and it gives them theirs. */
export async function addKnowledge(db: SupabaseClient, rows: Record<string, unknown>[], cols: string) {
  const made = await db.from("ask_knowledge").insert(rows).select(cols);
  if (!before121(made.error)) return made;
  return db.from("ask_knowledge").insert(rows.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== "brand_id")))).select(cols.replace(/,? *\bbrand_id\b/, ""));
}
