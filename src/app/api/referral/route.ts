import { errorResponse } from "@/lib/errorsServer";
import { refFrom, saveRef } from "@/lib/referral";
import { adminClient, requireRole } from "@/lib/serverAuth";

// Saves the affiliate who sent this new workspace, from the cookie their link left (src/lib/referral.ts).
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "admin");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  try {
    await saveRef(db, body.workspaceId, refFrom(request.headers.get("cookie")));
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e, "api/referral");
  }
}
