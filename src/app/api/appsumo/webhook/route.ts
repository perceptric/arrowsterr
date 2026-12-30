import { signedByAppSumo, syncLicense, tierOf } from "@/lib/appsumo";
import { errorResponse } from "@/lib/errorsServer";
import { adminClient } from "@/lib/serverAuth";

// AppSumo calls this when a license is bought, activated, moved to another tier or refunded (docs/appsumo.md).
// It sends an event again, up to 5 times, until it gets { success: true }, so that's only said once the event is saved.
const EVENTS = new Set(["purchase", "activate", "upgrade", "downgrade", "deactivate"]);

type Event = { license_key?: string; prev_license_key?: string; parent_license_key?: string; event?: string; created_at?: number; tier?: number; partner_plan_name?: string; extra?: { reason?: string }; test?: boolean };

export async function POST(request: Request) {
  const raw = Buffer.from(await request.arrayBuffer());
  if (!signedByAppSumo(raw, request.headers.get("x-appsumo-timestamp"), request.headers.get("x-appsumo-signature"))) return Response.json({ error: "Bad signature." }, { status: 401 });
  let e: Event;
  try {
    e = JSON.parse(raw.toString("utf8")) as Event;
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }
  const done = () => Response.json({ success: true, event: e.event });
  // We sell no add-ons or subscriptions on AppSumo, so what's left (migrate, renewed, past_due) changes nothing.
  if (!EVENTS.has(e.event ?? "") || e.parent_license_key) return done();
  const tier = tierOf(e);
  if (!e.license_key || !Number.isFinite(e.created_at) || !tier) return errorResponse(new Error(`AppSumo ${e.event}: no license key, time or known tier (${e.tier}, ${e.partner_plan_name}).`), "api/appsumo/webhook", { status: 422 });
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  try {
    const { data: ws, error } = await db.rpc("appsumo_event", {
      p_key: e.license_key,
      p_event: e.event,
      p_tier: tier,
      p_plan_name: e.partner_plan_name ?? null,
      p_prev: e.prev_license_key ?? null,
      p_reason: e.extra?.reason ?? null,
      p_at: e.created_at,
      p_test: e.test === true,
    });
    if (error) throw new Error(error.message);
    if (ws && !e.test) await syncLicense(db, ws as string);
    return done();
  } catch (err) {
    return errorResponse(err, "api/appsumo/webhook");
  }
}
