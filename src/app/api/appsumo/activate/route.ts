import { readClaim, syncLicense } from "@/lib/appsumo";
import { closeCheckouts } from "@/lib/billing";
import { errorResponse } from "@/lib/errorsServer";
import { canTakeLicense, type PlanId } from "@/lib/plans";
import { adminClient, requireRole } from "@/lib/serverAuth";
import { stripeReady } from "@/lib/stripe";

// Put an AppSumo license on a workspace. The claim proves the license is theirs (/api/appsumo/license).
//   { workspaceId, claim }
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "owner");
  if ("denied" in auth) return auth.denied;
  const key = readClaim(body.claim);
  if (!key) return Response.json({ error: "This activation has expired. Open Arrowsterr from your AppSumo account again.", expired: true }, { status: 400 });
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  const ws = String(body.workspaceId);
  try {
    const read = () => db.from("appsumo_licenses").select("workspace_id, status, test").eq("license_key", key).maybeSingle();
    const { data: license, error } = await read();
    if (error) throw new Error(error.message);
    if (!license) return Response.json({ error: "AppSumo is still setting up your license. Wait a minute, then try again." }, { status: 409 });
    if (license.test || license.status === "deactivated") return Response.json({ error: "This license was refunded or replaced. Open your newest one from your AppSumo account.", expired: true }, { status: 400 });
    if (license.workspace_id !== ws) {
      const { data: w, error: readError } = await db.from("workspaces").select("plan, plan_status, trial_ends_at, stripe_customer_id").eq("id", ws).maybeSingle();
      if (readError || !w) return errorResponse(readError ?? new Error("Workspace not found."), "api/appsumo/activate");
      if (!canTakeLicense({ ...w, plan: w.plan as PlanId })) return Response.json({ error: "This workspace already has a plan. Pick another one, or a new workspace." }, { status: 409 });
      // A plan Checkout left open in another tab would charge for a plan they no longer need.
      if (w.stripe_customer_id && stripeReady()) await closeCheckouts(w.stripe_customer_id);
      // Only a license nobody has yet, so two tabs can't put it on two workspaces.
      const { data: taken, error: saveError } = await db.from("appsumo_licenses").update({ workspace_id: ws, activated_by: auth.userId }).eq("license_key", key).is("workspace_id", null).select("license_key");
      if (saveError) throw new Error(saveError.message);
      if (!taken?.length) return Response.json({ error: "This license is already on another workspace.", expired: true }, { status: 409 });
    }
    await syncLicense(db, ws);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e, "api/appsumo/activate");
  }
}
