import { NOT_READY } from "@/lib/errors";
import { errorResponse } from "@/lib/errorsServer";
import { adminClient, isEditor, requireRole } from "@/lib/serverAuth";
import { cleanTask, MAX_TASKS, nextTaskRun } from "@/lib/zippieTasks";
import { before113, TASK_COLS } from "@/lib/zippieTasksServer";

// Zippie's automations (src/lib/zippieTasks.ts). Everyone who can chat with Zippie can make one; it runs as them.
// Only the person who made a task, or an editor, can change it.
//   list: {}                    the workspace's tasks, newest first, with each task's recent runs (their chats)
//   save: { id?, task }         add a task, or change one. Its next run is worked out here
//   pause: { id, active }       pause, or turn back on from the next due time after now
//   delete: { id }              the task goes; its chats stay
const RUNS = 5;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "viewer");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  const ws = String(body.workspaceId);
  const id = typeof body.id === "string" && body.id ? body.id.slice(0, 60) : null;

  try {
    if (body.action === "list") {
      const { data, error } = await db.from("zippie_tasks").select(TASK_COLS).eq("workspace_id", ws).order("created_at", { ascending: false }).limit(MAX_TASKS);
      if (before113(error)) return Response.json({ tasks: [], runs: {}, setup: NOT_READY });
      if (error) return errorResponse(error, "api/zippie-tasks");
      const ids = (data ?? []).map((t) => (t as { id: string }).id);
      const { data: chats } = ids.length ? await db.from("ask_threads").select("id, title, task_id, updated_at").in("task_id", ids).order("updated_at", { ascending: false }).limit(ids.length * RUNS) : { data: [] };
      const runs: Record<string, { id: string; title: string; updated_at: string }[]> = {};
      for (const c of (chats ?? []) as { id: string; title: string; task_id: string; updated_at: string }[]) {
        const list = (runs[c.task_id] ??= []);
        if (list.length < RUNS) list.push({ id: c.id, title: c.title, updated_at: c.updated_at });
      }
      return Response.json({ tasks: data ?? [], runs, me: auth.userId, editor: await isEditor(auth.sb, ws) });
    }

    const mine = async () => {
      if (!id) return null;
      const { data } = await db.from("zippie_tasks").select(TASK_COLS).eq("id", id).eq("workspace_id", ws).maybeSingle();
      return data as Parameters<typeof nextTaskRun>[0] & { id: string; created_by: string | null } | null;
    };
    const mayChange = async (t: { created_by: string | null }) => t.created_by === auth.userId || (await isEditor(auth.sb, ws));
    const gone = () => Response.json({ error: "That automation is gone." }, { status: 404 });
    const notYours = () => Response.json({ error: "Only the person who made this automation, or an editor, can change it." }, { status: 403 });

    if (body.action === "delete") {
      const t = await mine();
      if (!t) return gone();
      if (!(await mayChange(t))) return notYours();
      const { error } = await db.from("zippie_tasks").delete().eq("id", t.id);
      return error ? errorResponse(error, "api/zippie-tasks") : Response.json({ ok: true });
    }

    if (body.action === "pause") {
      const t = await mine();
      if (!t) return gone();
      if (!(await mayChange(t))) return notYours();
      const active = Boolean(body.active);
      const patch = { active, next_run_at: active ? (nextTaskRun(t, Date.now())?.toISOString() ?? null) : null, updated_at: new Date().toISOString() };
      const { data, error } = await db.from("zippie_tasks").update(patch).eq("id", t.id).select(TASK_COLS).single();
      return error ? errorResponse(error, "api/zippie-tasks") : Response.json({ task: data });
    }

    if (body.action === "save") {
      const clean = cleanTask(body.task);
      if ("error" in clean) return Response.json({ error: clean.error }, { status: 400 });
      const v = clean.value;
      const fields = { ...v, next_run_at: nextTaskRun(v, Date.now())?.toISOString() ?? null, updated_at: new Date().toISOString() };
      if (id) {
        const t = await mine();
        if (!t) return gone();
        if (!(await mayChange(t))) return notYours();
        // Saving a task turns it back on, and it runs as the person who saved it from now on.
        const { data, error } = await db.from("zippie_tasks").update({ ...fields, active: true, created_by: auth.userId }).eq("id", t.id).select(TASK_COLS).single();
        return error ? errorResponse(error, "api/zippie-tasks") : Response.json({ task: data });
      }
      const { count } = await db.from("zippie_tasks").select("id", { count: "exact", head: true }).eq("workspace_id", ws);
      if ((count ?? 0) >= MAX_TASKS) return Response.json({ error: `A workspace can keep ${MAX_TASKS} automations. Delete one you no longer need to make room.` }, { status: 429 });
      const { data, error } = await db.from("zippie_tasks").insert({ ...fields, workspace_id: ws, created_by: auth.userId }).select(TASK_COLS).single();
      if (before113(error)) return Response.json({ error: NOT_READY }, { status: 500 });
      return error ? errorResponse(error, "api/zippie-tasks") : Response.json({ task: data });
    }

    return Response.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return errorResponse(e, "api/zippie-tasks");
  }
}
