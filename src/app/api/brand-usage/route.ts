import { before121 } from "@/lib/brandTasks";
import { entitlement } from "@/lib/entitlements";
import { NOT_READY } from "@/lib/errors";
import { errorResponse } from "@/lib/errorsServer";
import { METRICS, periodOf } from "@/lib/plans";
import { adminClient, requireRole } from "@/lib/serverAuth";

const err = (error: string, status = 400) => Response.json({ error }, { status });
const MAX_LIMIT = 1_000_000;

// Where the month's tasks went, brand by brand (src/lib/brandTasks.ts), and each brand's own limit.
//   get: {}                          viewers. used is the whole workspace's; what no brand used is the difference
//   limit: { brandId, limit|null }   admins: most tasks this brand may use a month. Null: only the plan's limit
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, body.action === "limit" ? "admin" : "viewer");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return err("Add SUPABASE_SECRET_KEY to the server's settings.", 500);
  const ws = String(body.workspaceId);

  if (body.action === "get") {
    const e = await entitlement(ws);
    const period = periodOf("tasks", new Date(), e.anchor);
    const [brands, tasks, own, all] = await Promise.all([
      db.from("brands").select("id, name, domain, logo").eq("workspace_id", ws).order("name"),
      db.from("brand_tasks").select("brand_id, tasks").eq("workspace_id", ws).eq("period", period),
      db.from("brand_settings").select("brand_id, task_limit").eq("workspace_id", ws),
      db.from("usage_counters").select("used").eq("workspace_id", ws).eq("metric", "tasks").eq("period", period).maybeSingle(),
    ]);
    if (before121(tasks.error)) return Response.json({ brands: [], used: 0, limit: 0, setup: NOT_READY });
    if (brands.error || tasks.error) return errorResponse(brands.error ?? tasks.error, "api/brand-usage");
    const used = new Map((tasks.data ?? []).map((t) => [t.brand_id, Number(t.tasks)]));
    const limits = new Map((own.data ?? []).map((s) => [s.brand_id, s.task_limit as number | null]));
    return Response.json({
      brands: (brands.data ?? []).map((b) => ({ ...b, used: used.get(b.id) ?? 0, limit: limits.get(b.id) ?? null })),
      used: Number(all.data?.used ?? 0),
      limit: METRICS.tasks.limit(e.limits),
    });
  }

  if (body.action === "limit") {
    const { data: brand } = await db.from("brands").select("id").eq("id", String(body.brandId ?? "")).eq("workspace_id", ws).maybeSingle();
    if (!brand) return err("That brand is not in this workspace.", 404);
    const n = body.limit === null ? null : Math.floor(Number(body.limit));
    if (n !== null && !(n >= 1 && n <= MAX_LIMIT)) return err("Type a number of tasks, like 500. Leave it empty for no limit.");
    const { error } = await db.from("brand_settings").upsert({ brand_id: brand.id, workspace_id: ws, task_limit: n, updated_at: new Date().toISOString() }, { onConflict: "brand_id" });
    if (before121(error)) return err(NOT_READY, 500);
    if (error) return errorResponse(error, "api/brand-usage");
    return Response.json({ ok: true });
  }

  return err("Unknown action.");
}
