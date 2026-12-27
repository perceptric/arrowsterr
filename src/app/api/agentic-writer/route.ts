import { dfsReady } from "@/lib/dataforseo";
import { entitlement, requireActive, requireWriter } from "@/lib/entitlements";
import { queueReady } from "@/lib/jobs";
import { draftQuota, periodOf } from "@/lib/plans";
import { adminClient, requireRole } from "@/lib/serverAuth";
import { editBrief, type BriefRow } from "@/lib/writerBrief";
import { loadResearch, startBrief, startDraft } from "@/lib/writerServer";
import { barOf } from "@/lib/draftTerms";
import { errorResponse } from "@/lib/errorsServer";
import { NOT_READY } from "@/lib/errors";

// The Agentic Writer's actions (supabase/050_agentic_writer.sql). Lists and progress are read by the browser.
//   { action: "start", siteId, keyword, note? }      New draft from a keyword: the keyword goes on the Content Plan
//                                                    (or the piece already there is used), then the research and outline
//   { action: "brief", itemId, note? }               Write draft: research and outline in the background; the draft
//                                                    starts on its own when the outline is done (docs/drafts-plan.md)
//   { action: "draft", briefId, note?, confirm? }    Write draft from an outline that has none yet, or Write again: a
//                                                    finished article gets a new outline, then a new text (confirm:
//                                                    replace hand edits). A ready outline is approved and used as it is.
//   { action: "remove", itemId }                     take a topic out of the writer; its brief and draft stay
//   { action: "edit", briefId, patch }               the outline screen's edits (editBrief): headings, points, facts
//                                                    dropped, visuals and modules turned off, H1, slug and meta
//   { action: "bar", briefId }                       the editor's bar (draftTerms.ts) for a brief written before it
//                                                    was saved with one, read from the research and kept
const ACTIONS = ["start", "brief", "draft", "remove", "edit", "bar"];
/** The longest keyword New draft takes. */
const MAX_KEYWORD = 200;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
// Runs of spaces, tabs and line breaks, folded to one space: matches "  " in "best  crm", rejects "bestcrm".
// https://regex101.com/?regex=%5Cs%2B&testString=best%20%20crm&flags=g
const SPACES = /\s+/g;
const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const ws = body.workspaceId as string;
  const auth = await requireRole(request, ws, "editor");
  if ("denied" in auth) return auth.denied;
  const action = String(body.action ?? "");
  if (!ACTIONS.includes(action)) return fail("Unknown action.", 400);
  const db = adminClient();
  if (!db) return fail("Add SUPABASE_SECRET_KEY to the server's settings.", 500);
  const { data: me } = await auth.sb.auth.getUser();
  const userId = me.user?.id ?? null;

  // Checked as the caller, so another workspace's topic or brief is not found.
  const item = async () => {
    const { data } = await auth.sb.from("calendar_items").select("id, site_id, keyword, extra").eq("id", String(body.itemId ?? "")).eq("workspace_id", ws).maybeSingle();
    return data as { id: string; site_id: string; keyword: string; extra: Record<string, unknown> | null } | null;
  };
  const brief = async () => {
    const { data, error } = await auth.sb.from("writer_briefs").select("*").eq("id", String(body.briefId ?? "")).eq("workspace_id", ws).maybeSingle();
    if (error) throw new Error(error.message);
    return data as BriefRow | null;
  };

  try {
    if (action === "remove") {
      const it = await item();
      if (!it) return fail("Topic not found.", 404);
      const extra = { ...(it.extra ?? {}) };
      delete extra.in_writer_at;
      delete extra.write_queued_at;
      const { error } = await db.from("calendar_items").update({ extra }).eq("id", it.id);
      if (error) return errorResponse(error, "api/agentic-writer");
      return Response.json({ ok: true });
    }

    if (action === "edit") {
      const b = await brief();
      if (!b?.brief) return fail("Outline not found.", 404);
      if (b.status === "generating") return fail("This outline is still being written.", 409);
      const next = editBrief(b.brief, body.patch);
      // An outline changed after its article was written is ready again, so Write again uses it instead of a new one.
      const written = await db.from("writer_drafts").select("id").eq("item_id", b.item_id).eq("status", "ready").maybeSingle();
      if (written.error) return errorResponse(written.error, "api/agentic-writer");
      const { error } = await db.from("writer_briefs").update({ brief: next, ...(written.data ? { status: "ready" } : {}), updated_at: new Date().toISOString() }).eq("id", b.id).neq("status", "generating");
      if (error) return errorResponse(error, "api/agentic-writer");
      return Response.json({ ok: true, brief: next });
    }

    if (action === "bar") {
      const b = await brief();
      if (!b?.brief) return fail("Outline not found.", 404);
      if (b.brief.bar || !b.research_run_id) return Response.json({ bar: b.brief.bar ?? null });
      const pack = await loadResearch(db, b.research_run_id);
      const bar = barOf(b.brief.entities, pack.pages, b.brief.research.sources, pack.answers);
      const { error } = await db.from("writer_briefs").update({ brief: { ...b.brief, bar } }).eq("id", b.id);
      if (error) return errorResponse(error, "api/agentic-writer");
      return Response.json({ bar });
    }

    // Generating spends: the plan must have the writer, and the workspace must be active.
    const blocked = (await requireWriter(ws)) ?? (await requireActive(ws));
    if (blocked) return blocked;
    if (!process.env.ANTHROPIC_API_KEY) return fail("ANTHROPIC_API_KEY is not set on the server.", 500);
    if (!(await queueReady())) return fail(NOT_READY, 500);

    if (action === "start") {
      if (!dfsReady()) return fail("DataForSEO is not set up. Add DFS_LOGIN and DFS_PASSWORD to the server's settings.", 500);
      const keyword = String(body.keyword ?? "")
        .replace(SPACES, " ")
        .trim()
        .slice(0, MAX_KEYWORD);
      if (!keyword) return fail("Type a keyword to write about.", BAD_REQUEST);
      const { data: site } = await auth.sb.from("sites").select("id").eq("id", String(body.siteId ?? "")).eq("workspace_id", ws).maybeSingle();
      if (!site) return fail("Website not found.", NOT_FOUND);
      const added = await db.from("calendar_items").upsert({ workspace_id: ws, site_id: site.id, keyword, secondary: [], source: "drafts" }, { onConflict: "site_id,keyword", ignoreDuplicates: true });
      if (added.error) return errorResponse(added.error, "api/agentic-writer");
      const { data: it, error } = await db.from("calendar_items").select("id, site_id, keyword").eq("site_id", site.id).eq("keyword", keyword).maybeSingle();
      if (error || !it) return errorResponse(error ?? new Error("The keyword didn't save. Try again."), "api/agentic-writer");
      const out = await startBrief(db, { workspaceId: ws, item: it, userId, note: typeof body.note === "string" ? body.note : null });
      return out.ok ? Response.json(out) : fail(out.error, out.status);
    }

    if (action === "brief") {
      if (!dfsReady()) return fail("DataForSEO is not set up. Add DFS_LOGIN and DFS_PASSWORD to the server's settings.", 500);
      const it = await item();
      if (!it) return fail("Topic not found.", 404);
      const out = await startBrief(db, { workspaceId: ws, item: it, userId, note: typeof body.note === "string" ? body.note : null });
      return out.ok ? Response.json(out) : fail(out.error, out.status);
    }

    // action === "draft"
    const b = await brief();
    if (!b) return fail("Brief not found.", 404);
    const e = await entitlement(ws);
    const out = await startDraft(db, {
      brief: b,
      ...draftQuota(e.limits, periodOf("tasks", new Date(), e.anchor)),
      note: typeof body.note === "string" ? body.note : null,
      confirm: body.confirm === true,
      userId,
    });
    return out.ok ? Response.json(out) : Response.json({ error: out.error, edited: out.edited ?? false, limit: out.status === 429 }, { status: out.status });
  } catch (err) {
    return errorResponse(err, "api/agentic-writer");
  }
}
