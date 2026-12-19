import { backlinkReport } from "@/lib/backlinkReport";
import type { BacklinkReport } from "@/lib/backlinks";
import { dfsReady, NOT_SAVED, savedOnly } from "@/lib/dataforseo";
import { parseTarget, Spend } from "@/lib/keywords";
import { isEditor, requireRole } from "@/lib/serverAuth";
import { meteredRoute } from "@/lib/meter";
import { requireTrack, take } from "@/lib/entitlements";
import { TASK_COST } from "@/lib/plans";
import { errorResponse } from "@/lib/errorsServer";

// Backlink research: who links to a site or one page. Saved and shared for 30 days, so the same target again is free.
// Editors run lookups, which cost money. Viewers see saved results only.
//   { workspaceId, target }  a bare domain for the whole site, or a link with a path for one page

const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;

/** A typed site or page as a target: "acme.com" for the whole site, "https://acme.com/blog/post" for one page. */
function targetOf(input: string): string | null {
  const t = parseTarget(input, "url");
  if (!t) return null;
  // A leading "www.". Matches "www.acme.com"; rejects "acme.com". https://regex101.com/?regex=%5Ewww%5C.&testString=www.acme.com
  const host = t.host.replace(/^www\./, "");
  return t.path ? `https://${t.host}${t.path}` : host;
}

async function handle(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "viewer");
  if ("denied" in auth) return auth.denied;
  const [editor, paid] = await Promise.all([isEditor(auth.sb, body.workspaceId), requireTrack(body.workspaceId, "seo")]);
  if (paid) return paid;
  const target = targetOf(String(body.target ?? ""));
  if (!target) return Response.json({ error: "Enter a site, like acme.com, or a page, like acme.com/blog/post." }, { status: BAD_REQUEST });
  if (editor) {
    const took = await take(body.workspaceId, "tasks", TASK_COST.backlinks);
    if (!took.ok) return took.response;
  }
  if (!dfsReady()) return Response.json({ error: "DataForSEO is not set up. Add DFS_LOGIN and DFS_PASSWORD to the server's settings." }, { status: SERVER_ERROR });
  try {
    const build = () => backlinkReport(target, new Spend());
    let report: BacklinkReport;
    if (editor) report = await build();
    else {
      const r = await savedOnly(build);
      if (r.data === null) throw new Error(NOT_SAVED);
      report = r.data;
    }
    return Response.json(report);
  } catch (e) {
    if (e instanceof Error && e.message === NOT_SAVED) return Response.json({ error: NOT_SAVED, notSaved: true }, { status: NOT_FOUND });
    return errorResponse(e, "api/research/backlinks");
  }
}

export const POST = meteredRoute("backlink research", handle);
