import { entitlement } from "@/lib/entitlements";
import { userIdOf } from "@/lib/reportServer";
import { cleanSchedule } from "@/lib/schedules";
import { addSchedule, SCHEDULE_COLS, scheduleFields, turnSchedule } from "@/lib/schedulesServer";
import { adminClient, requireRole } from "@/lib/serverAuth";
import { errorResponse } from "@/lib/errorsServer";

// Scheduled reports (docs/reports.md, section 32.4). Editors only; members read schedules and their sends directly.
// The plan decides how many schedules may be on (Free 0, Starter 2, Pro 10, Agency unlimited).
//   save: { id?, schedule }  add a schedule, or change one. Its next send is worked out here.
//   pause: { id, active }    pause, or turn back on (from the next due time after now).
//   delete: { id }
const refused = ({ status, ...body }: { error: string; status: number; limit?: true }) => Response.json(body, { status });

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "editor");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  const workspaceId = body.workspaceId as string;
  const id = typeof body.id === "string" && body.id ? body.id : null;

  try {
    if (body.action === "delete") {
      const { error } = await db.from("report_schedules").delete().eq("id", id ?? "").eq("workspace_id", workspaceId);
      return error ? errorResponse(error, "api/schedules") : Response.json({ ok: true });
    }

    if (body.action === "pause") {
      const r = await turnSchedule(db, workspaceId, id ?? "", Boolean(body.active));
      return "error" in r ? refused(r) : Response.json(r);
    }

    const clean = cleanSchedule(body.schedule, (await entitlement(workspaceId)).limits.historyDays);
    if ("error" in clean) return Response.json({ error: clean.error }, { status: 400 });
    const s = clean.value;
    const { data: brand } = await db.from("brands").select("id").eq("id", s.brandId).eq("workspace_id", workspaceId).maybeSingle();
    if (!brand) return Response.json({ error: "That brand is not in this workspace." }, { status: 404 });
    if (id) {
      const { data: row, error } = await db.from("report_schedules").update(scheduleFields(s)).eq("id", id).eq("workspace_id", workspaceId).select(SCHEDULE_COLS).maybeSingle();
      if (error) return errorResponse(error, "api/schedules");
      return row ? Response.json({ schedule: row }) : Response.json({ error: "That schedule is gone." }, { status: 404 });
    }
    const r = await addSchedule(db, workspaceId, await userIdOf(auth.sb, request), s);
    return "error" in r ? refused(r) : Response.json(r);
  } catch (e) {
    return errorResponse(e, "api/schedules");
  }
}
