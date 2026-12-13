import "server-only";
import type { KeyScope } from "../keyScope";

// A brand key's tasks, counted on its brand for the partner's usage report (supabase/098_partner.sql). The MCP server
// counts each call's task and the fresh data a tool paid for (server.ts); a tool that takes its own tasks for work it
// starts, such as add_visuals, counts them itself.

const MONTH_CHARS = 7; // "2026-12", the start of an ISO date
// Before 098_partner.sql the database says one of these is missing, e.g. 'function public.add_brand_tasks(...) does not exist'.
const NOT_YET = ["add_brand_tasks", "brand_usage"];

async function addBrandTasks(ctx: KeyScope, brandId: string, n: number) {
  try {
    const { error } = await ctx.db.rpc("add_brand_tasks", { p_brand: brandId, p_ws: ctx.ws, p_period: new Date().toISOString().slice(0, MONTH_CHARS), p_n: n });
    if (error && !NOT_YET.some((name) => error.message.includes(name))) console.error("Brand tasks:", error.message);
  } catch (e) {
    console.error("Brand tasks:", e instanceof Error ? e.message : e);
  }
}

/** Count a brand key's tasks on its brand. A workspace key's are the workspace's own. Never blocks or fails a call. */
export function brandTasks(ctx: KeyScope, n: number) {
  if (ctx.brandId) void addBrandTasks(ctx, ctx.brandId, n);
}
