import { claimFor, licenseOfCode } from "@/lib/appsumo";
import { errorResponse } from "@/lib/errorsServer";
import { adminClient } from "@/lib/serverAuth";
import { originOf } from "@/lib/stripe";

// Someone came back from AppSumo with a one-time code (/appsumo). No sign-in yet: they may not have an account.
//   { code } → { claim } to activate the license with, or { linked: true } when a workspace already has it
export async function POST(request: Request) {
  const { code } = await request.json().catch(() => ({}));
  if (typeof code !== "string" || !code) return Response.json({ error: "Open Arrowsterr from your AppSumo account." }, { status: 400 });
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  try {
    // Must match the OAuth redirect URL saved in AppSumo's Partner Portal.
    const license = await licenseOfCode(code, `${originOf(request)}/appsumo`);
    if (!license) return Response.json({ error: "That link was already used. Open Arrowsterr from your AppSumo account again." }, { status: 400 });
    if (license.status === "deactivated") return Response.json({ error: "This license was refunded or replaced. Open your newest one from your AppSumo account." }, { status: 400 });
    const { data, error } = await db.from("appsumo_licenses").select("workspace_id").eq("license_key", license.key).maybeSingle();
    if (error) throw new Error(error.message);
    return Response.json(data?.workspace_id ? { linked: true } : { claim: claimFor(license.key) });
  } catch (e) {
    return errorResponse(e, "api/appsumo/license");
  }
}
