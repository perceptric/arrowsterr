import { apiAuth } from "@/lib/integrations";
import { draftFailure, getBrief } from "@/lib/drafts";

// The brief for a draft's Content Plan piece, as JSON and as Markdown an AI can write from. brief is null before the
// piece has one.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiAuth(request);
  if ("denied" in a) return a.denied;
  const { id } = await params;
  try {
    return Response.json(await getBrief(a, { draft: decodeURIComponent(id) }));
  } catch (e) {
    return draftFailure(e, "api/v1/drafts/[id]/brief");
  }
}
