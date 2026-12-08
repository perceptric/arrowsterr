import { requireTrack } from "@/lib/entitlements";
import { apiAuth } from "@/lib/integrations";
import { draftFailure, getDraft, saveDraft } from "@/lib/drafts";
import { draftBody } from "../body";

// One draft by its id or external_id (URL-encoded). GET ?format=markdown|html|both. PATCH { markdown or html, title?,
// meta_title?, meta_description?, slug? } replaces what's sent; the old text stays in the draft's version history.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiAuth(request);
  if ("denied" in a) return a.denied;
  const { id } = await params;
  const asked = new URL(request.url).searchParams.get("format");
  const format = (["markdown", "html", "both"] as const).find((f) => f === asked) ?? "markdown";
  try {
    return Response.json({ draft: await getDraft(a, decodeURIComponent(id), format) });
  } catch (e) {
    return draftFailure(e, "api/v1/drafts/[id]");
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiAuth(request);
  if ("denied" in a) return a.denied;
  const locked = await requireTrack(a.ws, "seo");
  if (locked) return locked;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = await saveDraft(a, { ...draftBody(body), ref: decodeURIComponent(id), source: "api" });
    return Response.json({ draft: r.draft });
  } catch (e) {
    return draftFailure(e, "api/v1/drafts/[id]");
  }
}
