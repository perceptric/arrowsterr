import { errorResponse } from "@/lib/errorsServer";
import { adminClient, requireRole } from "@/lib/serverAuth";
import { addVisuals } from "@/lib/visuals/add";
import { visualsOf } from "@/lib/visuals/server";

// The editor's Add visuals (docs/draft-visuals-design.md, section 3). The run works in the background as an agent_run
// job; the editor asks how it stands until it's done.
//   POST { workspaceId, docId }            editors: start the visual agent on the article, or find the run already on
//                                          it. Takes TASK_COST.visuals tasks, given back when no new run starts.
//                                          Returns { runId, started }.
//   GET ?workspaceId=&docId=               anyone in the workspace: visualsOf, the article's latest run
//                                          ({ status: none | running | done | failed, placed?, notes? }).
const NOT_FOUND = 404;
const SERVER = 500;
const fail = (error: string, status: number) => Response.json({ error }, { status });
const ID_CHARS = 60;
const idOf = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, ID_CHARS) : "");

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "editor");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return fail("Add SUPABASE_SECRET_KEY to the server's settings.", SERVER);
  const ws = String(body.workspaceId);
  try {
    // Read as the caller, so another workspace's article is not found and no tasks are taken for it.
    const { data: doc, error } = await auth.sb.from("docs").select("id").eq("id", idOf(body.docId)).eq("workspace_id", ws).maybeSingle();
    if (error) return errorResponse(error, "api/visuals");
    if (!doc) return fail("Article not found.", NOT_FOUND);
    const out = await addVisuals(db, { workspaceId: ws, docId: doc.id as string, by: auth.userId });
    if ("refused" in out) return out.refused;
    return out.ok ? Response.json({ runId: out.runId, started: out.started }) : fail(out.error, out.status);
  } catch (err) {
    return errorResponse(err, "api/visuals");
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const auth = await requireRole(request, url.searchParams.get("workspaceId"), "viewer");
  if ("denied" in auth) return auth.denied;
  const ws = String(url.searchParams.get("workspaceId"));
  try {
    const { data: doc, error } = await auth.sb.from("docs").select("id").eq("id", idOf(url.searchParams.get("docId"))).eq("workspace_id", ws).maybeSingle();
    if (error) return errorResponse(error, "api/visuals");
    if (!doc) return fail("Article not found.", NOT_FOUND);
    // Members read runs (108_visual_agent.sql), so the caller's own client is enough.
    return Response.json(await visualsOf(auth.sb, doc.id as string));
  } catch (err) {
    return errorResponse(err, "api/visuals");
  }
}
