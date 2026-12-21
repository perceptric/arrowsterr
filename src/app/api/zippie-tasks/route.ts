import { NOT_READY } from "@/lib/errors";
import { errorResponse } from "@/lib/errorsServer";
import { adminClient, isEditor, requireRole } from "@/lib/serverAuth";
import { cleanAutomation, MAX_TASKS, newStep, nextTaskRun, runProblem, stepsOf, type ZippieTask } from "@/lib/zippieTasks";
import { beforeAutomations, RUN_COLS, startRun, TASK_COLS } from "@/lib/zippieTasksServer";

// Automations (src/lib/zippieTasks.ts). Everyone who can chat with Zippie can build one; it runs as them.
// Only the person who made one, or an editor, can change it. Anyone can press Run, and that run is theirs.
//   list: {}                          every automation, newest first, with its last few runs
//   get: { id }                       one automation and its runs
//   create: { automation? }           a new draft, turned off, with one empty Ask Zippie step unless given steps
//   save: { id, automation }          the builder saves as you go. Saving never turns it on or off
//   turn: { id, on }                  turn on (it must be ready) or off
//   run: { id }                       start a run now
//   delete: { id }                    the automation and its runs go; their chats stay
const RUNS = 30;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "viewer");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  const ws = String(body.workspaceId);
  const id = typeof body.id === "string" && body.id ? body.id.slice(0, 60) : null;
  const fail = (e: unknown) => (beforeAutomations(e as { message: string }) ? Response.json({ error: NOT_READY }, { status: 500 }) : errorResponse(e, "api/zippie-tasks"));
  const out = (t: unknown) => ({ ...(t as ZippieTask), steps: stepsOf(t as ZippieTask) });

  try {
    const one = async () => {
      if (!id) return null;
      const { data } = await db.from("zippie_tasks").select(TASK_COLS).eq("id", id).eq("workspace_id", ws).maybeSingle();
      return data ? { ...out(data), workspace_id: ws } : null;
    };
    const mayChange = async (t: { created_by: string | null }) => t.created_by === auth.userId || (await isEditor(auth.sb, ws));
    const gone = () => Response.json({ error: "That automation is gone." }, { status: 404 });
    const notYours = () => Response.json({ error: "Only the person who made this automation, or an editor, can change it." }, { status: 403 });
    const who = async () => ({ me: auth.userId, editor: await isEditor(auth.sb, ws) });

    if (body.action === "list") {
      const { data, error } = await db.from("zippie_tasks").select(TASK_COLS).eq("workspace_id", ws).order("created_at", { ascending: false }).limit(MAX_TASKS);
      if (beforeAutomations(error)) return Response.json({ automations: [], setup: NOT_READY });
      if (error) return fail(error);
      return Response.json({ automations: (data ?? []).map(out), ...(await who()) });
    }

    if (body.action === "get") {
      const t = await one();
      if (!t) return gone();
      const { data: runs } = await db.from("automation_runs").select(RUN_COLS).eq("task_id", t.id).order("created_at", { ascending: false }).limit(RUNS);
      return Response.json({ automation: t, runs: runs ?? [], ...(await who()) });
    }

    if (body.action === "runs") {
      const t = await one();
      if (!t) return gone();
      const { data: runs, error } = await db.from("automation_runs").select(RUN_COLS).eq("task_id", t.id).order("created_at", { ascending: false }).limit(RUNS);
      return error ? fail(error) : Response.json({ runs: runs ?? [] });
    }

    if (body.action === "create") {
      const { count } = await db.from("zippie_tasks").select("id", { count: "exact", head: true }).eq("workspace_id", ws);
      if ((count ?? 0) >= MAX_TASKS) return Response.json({ error: `A workspace can keep ${MAX_TASKS} automations. Delete one you no longer need to make room.` }, { status: 429 });
      const clean = cleanAutomation(body.automation ?? {});
      if ("error" in clean) return Response.json({ error: clean.error }, { status: 400 });
      const v = clean.value;
      if (!v.steps.length) v.steps = [newStep("ask")];
      const { data, error } = await db.from("zippie_tasks").insert({ ...v, prompt: "", active: false, next_run_at: null, workspace_id: ws, created_by: auth.userId }).select(TASK_COLS).single();
      return error ? fail(error) : Response.json({ automation: out(data) });
    }

    if (body.action === "save") {
      const t = await one();
      if (!t) return gone();
      if (!(await mayChange(t))) return notYours();
      const clean = cleanAutomation(body.automation);
      if ("error" in clean) return Response.json({ error: clean.error }, { status: 400 });
      const v = clean.value;
      // While it's on, a change that leaves it unable to run turns it off, and a schedule moves to its new time.
      const on = t.active && !runProblem(v);
      const { data, error } = await db
        .from("zippie_tasks")
        .update({ ...v, active: on, next_run_at: on ? (nextTaskRun(v, Date.now())?.toISOString() ?? null) : null, updated_at: new Date().toISOString() })
        .eq("id", t.id)
        .select(TASK_COLS)
        .single();
      return error ? fail(error) : Response.json({ automation: out(data) });
    }

    if (body.action === "turn") {
      const t = await one();
      if (!t) return gone();
      if (!(await mayChange(t))) return notYours();
      const on = Boolean(body.on);
      if (on) {
        if (t.trigger === "manual") return Response.json({ error: "This one runs when you press Run, so there's nothing to turn on. Pick a schedule or an event to run it on its own." }, { status: 400 });
        const problem = runProblem(t);
        if (problem) return Response.json({ error: problem }, { status: 400 });
      }
      // Turning it on makes it yours: it runs as the person who turned it on.
      const patch = on ? { active: true, created_by: auth.userId, next_run_at: nextTaskRun(t, Date.now())?.toISOString() ?? null } : { active: false, next_run_at: null };
      const { data, error } = await db.from("zippie_tasks").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", t.id).select(TASK_COLS).single();
      return error ? fail(error) : Response.json({ automation: out(data) });
    }

    if (body.action === "run") {
      const t = await one();
      if (!t) return gone();
      const r = await startRun(db, t, "manual", { userId: auth.userId });
      return "error" in r ? Response.json({ error: r.error }, { status: 400 }) : Response.json({ run: r.run });
    }

    if (body.action === "delete") {
      const t = await one();
      if (!t) return gone();
      if (!(await mayChange(t))) return notYours();
      const { error } = await db.from("zippie_tasks").delete().eq("id", t.id);
      return error ? fail(error) : Response.json({ ok: true });
    }

    return Response.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
