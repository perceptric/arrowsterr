import { requireTrack } from "@/lib/entitlements";
import { apiAuth } from "@/lib/integrations";
import { draftFailure, listDrafts, saveDraft } from "@/lib/drafts";
import { draftBody } from "./body";

// Drafts (docs/drafts-api.md). GET lists the workspace's drafts, newest change first: ?brand_id=…&limit=…&since=…&source=…
// POST adds one: { brand_id, markdown or html, title?, keyword?, external_id?, meta_title?, meta_description?, slug? }.
// With an external_id that's already there, POST updates that draft instead (200, created: false).
export async function GET(request: Request) {
  const a = await apiAuth(request);
  if ("denied" in a) return a.denied;
  const q = new URL(request.url).searchParams;
  const since = q.get("since");
  try {
    const drafts = await listDrafts(a, { brandId: q.get("brand_id"), limit: Number(q.get("limit")) || 50, since: since && !Number.isNaN(Date.parse(since)) ? new Date(since).toISOString() : null, source: q.get("source") });
    return Response.json({ drafts });
  } catch (e) {
    return draftFailure(e, "api/v1/drafts");
  }
}

export async function POST(request: Request) {
  const a = await apiAuth(request);
  if ("denied" in a) return a.denied;
  const locked = await requireTrack(a.ws, "seo");
  if (locked) return locked;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = await saveDraft(a, { ...draftBody(body), brandId: typeof body.brand_id === "string" ? body.brand_id : null, keyword: typeof body.keyword === "string" ? body.keyword : null, externalId: typeof body.external_id === "string" ? body.external_id : null, source: "api" });
    return Response.json({ draft: r.draft, created: r.created }, { status: r.created ? 201 : 200 });
  } catch (e) {
    return draftFailure(e, "api/v1/drafts");
  }
}
