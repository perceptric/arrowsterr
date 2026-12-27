import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { articleSchema, type ArticleFacts } from "./articleSchema";
import type { DocPublishMeta } from "./writerAgent";

/** The structured data an article goes out with: the one a person wrote, or else one made from the article as it is now. */
export async function schemaFor(db: SupabaseClient, brandId: string | null, meta: DocPublishMeta, facts: Omit<ArticleFacts, "brand">): Promise<{ schema: string; schemaAuto: boolean }> {
  if (meta.schema?.trim() && !meta.schemaAuto) return { schema: meta.schema.trim(), schemaAuto: false };
  const { data } = brandId ? await db.from("brands").select("name, domain, logo").eq("id", brandId).maybeSingle() : { data: null };
  const brand = { name: data?.name ?? "", domain: data?.domain ?? "", logo: data?.logo ?? "" };
  return { schema: articleSchema({ ...facts, brand }), schemaAuto: true };
}
