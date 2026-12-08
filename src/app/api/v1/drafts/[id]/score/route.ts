import { apiAuth } from "@/lib/integrations";
import { draftFailure, scoreOf } from "@/lib/drafts";

// A draft's score: 0 to 100, words against the brief's target, the brief's sections and terms, house style problems
// and what to fix first (draftScore.ts).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiAuth(request);
  if ("denied" in a) return a.denied;
  const { id } = await params;
  try {
    const r = await scoreOf(a, decodeURIComponent(id));
    return Response.json({ draft: r.draft, ...r.score });
  } catch (e) {
    return draftFailure(e, "api/v1/drafts/[id]/score");
  }
}
