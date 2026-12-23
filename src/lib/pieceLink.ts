// Finds the piece a link names. Links in emails and bookmarks name it by itself, by its outline or by its article, and
// it can belong to another brand of the workspace.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PieceLink } from "./contentRoutes.ts";

/** What a link leads to: a piece, an article with no piece, or nothing any more. `brandId` is null when its site has none. */
export type Linked = { kind: "piece" | "doc"; id: string; brandId: string | null } | { kind: "gone" };

const GONE: Linked = { kind: "gone" };
/** The database's code for an id that isn't one, as in a link that was cut short. */
const NOT_AN_ID = "22P02";

/** One row of the workspace, or null when there's none. Throws when it couldn't be read, which says nothing about the row. */
async function find<T>(sb: SupabaseClient, workspaceId: string, table: string, columns: string, id: string): Promise<T | null> {
  const { data, error } = await sb.from(table).select(columns).eq("id", id).eq("workspace_id", workspaceId).maybeSingle();
  if (error?.code === NOT_AN_ID) return null;
  if (error) throw new Error(error.message);
  return data as T | null;
}

/** The piece a link names in this workspace, with its brand. Throws when it couldn't be read. */
export async function pieceIdFor(sb: SupabaseClient, workspaceId: string, link: PieceLink): Promise<Linked> {
  const brandOf = async (siteId: string) => (await find<{ brand_id: string | null }>(sb, workspaceId, "sites", "brand_id", siteId))?.brand_id ?? null;
  const piece = async (id: string): Promise<Linked> => {
    const row = await find<{ site_id: string }>(sb, workspaceId, "calendar_items", "site_id", id);
    return row ? { kind: "piece", id, brandId: await brandOf(row.site_id) } : GONE;
  };
  if (link.by === "item") return piece(link.id);
  if (link.by === "brief") {
    const brief = await find<{ item_id: string }>(sb, workspaceId, "writer_briefs", "item_id", link.id);
    return brief ? piece(brief.item_id) : GONE;
  }
  const doc = await find<{ site_id: string; calendar_item_id: string | null }>(sb, workspaceId, "docs", "site_id, calendar_item_id", link.id);
  if (!doc) return GONE;
  const own = doc.calendar_item_id ? await piece(doc.calendar_item_id) : GONE;
  return own.kind === "gone" ? { kind: "doc", id: link.id, brandId: await brandOf(doc.site_id) } : own;
}
