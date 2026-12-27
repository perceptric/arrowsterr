import "server-only";

// The brand a Zippie tool is about, shared by zippieTools.ts and zippieWriter.ts (kept apart so neither imports the other).
// Zippie works on the chat's brand and asks when it isn't clear: it never falls back to another one.

import { brandNames, matchBrand } from "./brandPick";
import { ToolError } from "./mcp/protocol";
import type { ToolCtx } from "./zippieTools";

export type BrandRef = { id: string; name: string; domain: string };

const str = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export async function brandsOf(ctx: Pick<ToolCtx, "db" | "ws">): Promise<BrandRef[]> {
  const { data } = await ctx.db.from("brands").select("id, name, domain").eq("workspace_id", ctx.ws).order("created_at");
  return (data ?? []) as BrandRef[];
}

/** The brand named, else the chat's, else the only one. Null when it isn't clear. */
function clear(ctx: ToolCtx, all: BrandRef[], arg: unknown): BrandRef | null {
  const named = str(arg, 200);
  if (named) return matchBrand(all, named);
  return matchBrand(all, ctx.where?.brandId || ctx.where?.brand || "") ?? (all.length === 1 ? all[0] : null);
}

/** The brand a tool is about: the one named, else the chat's, else the only one. Asks when it isn't clear. */
export async function brandOf(ctx: ToolCtx, arg: unknown): Promise<BrandRef> {
  const all = await brandsOf(ctx);
  if (!all.length) throw new ToolError("This workspace has no brands yet.");
  const hit = clear(ctx, all, arg);
  if (!hit) throw new ToolError(`Say which brand: ${brandNames(all)}.`);
  return hit;
}

/** The Content plan's website for a brand, as a list for `in`. */
export async function siteIdsOf(ctx: Pick<ToolCtx, "db" | "ws">, brandId: string): Promise<string[]> {
  const { data } = await ctx.db.from("sites").select("id").eq("workspace_id", ctx.ws).eq("brand_id", brandId);
  return ((data ?? []) as { id: string }[]).map((s) => s.id);
}

/**
 * Find pieces or drafts by name in the brand's own plan. When only other brands have one, or it isn't clear which brand
 * and several do, it says whose they are and asks. `find` gets the site ids to look in, or null for every brand's.
 */
export async function findOwn<T extends { site_id: string }>(ctx: ToolCtx, arg: unknown, find: (siteIds: string[] | null) => Promise<T[]>): Promise<T[]> {
  const all = await brandsOf(ctx);
  const brand = clear(ctx, all, arg);
  if (str(arg) && !brand) throw new ToolError(`Say which brand: ${brandNames(all)}.`);
  const own = brand ? await find(await siteIdsOf(ctx, brand.id)) : [];
  if (own.length) return own;
  const rows = await find(null);
  if (!rows.length) return [];
  const { data } = await ctx.db.from("sites").select("id, brand_id").eq("workspace_id", ctx.ws).in("id", [...new Set(rows.map((r) => r.site_id))]);
  const whose = new Set(((data ?? []) as { brand_id: string | null }[]).map((s) => s.brand_id));
  if (!brand && whose.size === 1) return rows;
  const names = all.filter((b) => whose.has(b.id)).map((b) => b.name);
  throw new ToolError(brand ? `${brand.name} has nothing by that name. ${names.join(" and ") || "Another brand"} does. Ask if they mean that one, then pass its brand.` : `More than one brand has that: ${names.join(", ")}. Ask which one, then pass its brand.`);
}
