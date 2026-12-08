import { requireTrack } from "@/lib/entitlements";
import { apiAuth } from "@/lib/integrations";
import { draftFailure, publishDraft } from "@/lib/drafts";

// Send a draft to the brand's connected website. { live: true } publishes it (on the piece's Calendar date when that's
// still ahead); the default sends it as a draft on the site.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiAuth(request);
  if ("denied" in a) return a.denied;
  const locked = await requireTrack(a.ws, "seo");
  if (locked) return locked;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { live?: unknown };
  try {
    return Response.json(await publishDraft(a, decodeURIComponent(id), body.live === true));
  } catch (e) {
    return draftFailure(e, "api/v1/drafts/[id]/publish");
  }
}
