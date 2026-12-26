import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { entitlement } from "./entitlements";
import { reportLimits } from "./plans";
import { nextRun, scheduleProblem, type ScheduleInput, type When } from "./schedules";

// Adding, pausing and resuming scheduled email reports, for the Email reports page (api/schedules) and Zippie (zippiePlatform.ts).

export const SCHEDULE_COLS = "id, brand_id, name, pages, design, params, cadence, weekday, monthday, hour, timezone, recipients, subject, active, next_run_at, last_run_at, created_at";
type Refused = { error: string; status: number; limit?: true };

/** Why one more schedule can't be on under the plan, or null. except is a schedule that doesn't count. */
async function overLimit(db: SupabaseClient, ws: string, except: string | null): Promise<Refused | null> {
  let q = db.from("report_schedules").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("active", true);
  if (except) q = q.neq("id", except);
  const { count, error } = await q;
  if (error) throw error;
  const problem = scheduleProblem(count ?? 0, reportLimits((await entitlement(ws)).plan).schedules);
  return problem ? { ...problem, status: 429 } : null;
}

/** A checked schedule (cleanSchedule) as its columns, with its next send worked out. */
export const scheduleFields = (s: ScheduleInput) => ({
  brand_id: s.brandId,
  name: s.name,
  pages: s.pages,
  design: s.design,
  params: s.params,
  cadence: s.cadence,
  weekday: s.weekday,
  monthday: s.monthday,
  hour: s.hour,
  timezone: s.timezone,
  recipients: s.recipients,
  subject: s.subject,
  next_run_at: nextRun(s, Date.now()).toISOString(),
  updated_at: new Date().toISOString(),
});

/** Add a schedule, turned on. */
export async function addSchedule(db: SupabaseClient, ws: string, userId: string | null, s: ScheduleInput): Promise<{ schedule: Record<string, unknown> } | Refused> {
  const problem = await overLimit(db, ws, null);
  if (problem) return problem;
  const { data, error } = await db.from("report_schedules").insert({ ...scheduleFields(s), workspace_id: ws, active: true, created_by: userId }).select(SCHEDULE_COLS).single();
  if (error) throw error;
  return { schedule: data as Record<string, unknown> };
}

/** Pause a schedule, or turn it back on from its next due time after now. */
export async function turnSchedule(db: SupabaseClient, ws: string, id: string, active: boolean): Promise<{ schedule: Record<string, unknown> } | Refused> {
  const { data } = await db.from("report_schedules").select(SCHEDULE_COLS).eq("id", id).eq("workspace_id", ws).maybeSingle();
  if (!data) return { error: "That schedule is gone.", status: 404 };
  const problem = active ? await overLimit(db, ws, id) : null;
  if (problem) return problem;
  const patch = { active, updated_at: new Date().toISOString(), ...(active ? { next_run_at: nextRun(data as unknown as When, Date.now()).toISOString() } : {}) };
  const { data: row, error } = await db.from("report_schedules").update(patch).eq("id", id).eq("workspace_id", ws).select(SCHEDULE_COLS).single();
  if (error) throw error;
  return { schedule: row as Record<string, unknown> };
}
