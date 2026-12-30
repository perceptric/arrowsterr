import { ENGINES, type Engine } from "@/lib/engines";
import { forgetEntitlement } from "@/lib/entitlements";
import { errorResponse } from "@/lib/errorsServer";
import { dailyAnswers, limitsFor, PLANS, type Extras, type PlanId } from "@/lib/plans";
import { adminClient, requireRole } from "@/lib/serverAuth";

// Pick the AIs a plan with a choice checks (Plan.enginePicks).
//   { engines: ["ChatGPT", "Claude", "Perplexity"] }
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "admin");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  const { data: w, error } = await db.from("workspaces").select("plan, extras").eq("id", body.workspaceId).maybeSingle();
  if (error || !w) return errorResponse(error ?? new Error("Workspace not found."), "api/billing/engines");
  const plan = w.plan as PlanId;
  const picks = PLANS[plan].enginePicks;
  if (!picks) return Response.json({ error: "Your plan's AI tools are already set." }, { status: 400 });
  const engines = Array.isArray(body.engines) ? ENGINES.filter((e: Engine) => body.engines.includes(e)) : [];
  if (engines.length !== picks || body.engines.length !== picks) return Response.json({ error: `Pick ${picks} AI tools.` }, { status: 400 });
  const extras: Extras = { ...((w.extras ?? {}) as Extras), engines };
  const { error: saveError } = await db.from("workspaces").update({ extras, daily_answer_limit: dailyAnswers(limitsFor(plan, extras)) }).eq("id", body.workspaceId);
  if (saveError) return errorResponse(saveError, "api/billing/engines");
  forgetEntitlement(body.workspaceId);
  return Response.json({ engines });
}
