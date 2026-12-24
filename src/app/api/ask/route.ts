import { answer, skillsOf, type AskEvent } from "@/lib/ask";
import { chatFiles, fileProblem, type ChatFile } from "@/lib/chatFiles";
import { pdfPages } from "@/lib/pdfText";
import type { Proposal } from "@/lib/zippieTools";
import type { WriterCard } from "@/lib/contentPicks";
import { pieceStatus } from "@/lib/zippieWriter";
import { askClaude } from "@/lib/claude";
import { cleanTitle, firstLine, titlePrompt } from "@/lib/chatTitle";
import { cleanFollowups, FOLLOWUPS_BLOCK, followupsPrompt, savedFollowups } from "@/lib/followups";
import { before103, chatsOfItem, insertThread, writingPieces, writingProjectId } from "@/lib/writingChatsServer";
import { take } from "@/lib/entitlements";
import { meteredRoute, streamed } from "@/lib/meter";
import { TASK_COST } from "@/lib/plans";
import { adminClient, isEditor, requireRole } from "@/lib/serverAuth";
import { errorResponse, report } from "@/lib/errorsServer";
import { NOT_READY } from "@/lib/errors";

export const maxDuration = 300;

const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const err = (error: string, status = 400) => Response.json({ error }, { status });
const missing = (e: { message: string } | null) => e && /ask_threads|ask_messages|change_sets/.test(e.message);

type Block = { type: string; text?: string; name?: string; content?: unknown; items?: unknown };
type Card = { kind: "changeset" | "setup"; id: string } | { kind: "proposal"; id: string; proposal: Proposal } | { kind: "writer"; id: string; card: WriterCard };

// Zippie. Everyone in the workspace can chat and read; only editors prepare changes.
//   threads: {}                       the workspace's chats, newest first, with the Content writing folder and
//                                     each writing chat's Calendar pieces (writingChats.ts)
//   item_chats: { itemId }            the chats that worked on one Calendar piece, newest first
//   thread: { threadId }              one chat's messages
//   send: { threadId?, message, where? }  answer one message, streamed as one JSON event per line.
//                                     where is the brand and page the person asks from
//   rename: { threadId, title }       delete: { threadId }
async function handle(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "viewer");
  if ("denied" in auth) return auth.denied;
  const db = adminClient();
  if (!db) return err("Add SUPABASE_SECRET_KEY to the server's settings to use Zippie.", 500);
  const ws = String(body.workspaceId);
  const { data: me } = await auth.sb.auth.getUser();
  const userId = me.user?.id ?? "";

  // The Writer's piece card: where one Calendar piece's outline and draft stand (zippieWriter.ts).
  if (body.action === "writer_piece") {
    const piece = await pieceStatus(db, ws, String(body.itemId ?? ""));
    return piece ? Response.json({ piece }) : err("Piece not found.", 404);
  }

  if (body.action === "threads") {
    const list = (cols: string) => db.from("ask_threads").select(cols).eq("workspace_id", ws).order("updated_at", { ascending: false }).limit(100);
    let { data, error } = await list("id, title, created_by, updated_at, project_id, kind, pinned_at, archived_at, task_id");
    // Before 113_zippie_tasks.sql there are no scheduled tasks.
    if (error && /task_id/.test(error.message)) ({ data, error } = await list("id, title, created_by, updated_at, project_id, kind, pinned_at, archived_at"));
    // Before 110_chat_pins.sql there is no pin or archive yet.
    // Before migration 110 has run. Matches "column ask_threads.pinned_at does not exist"; rejects "permission denied".
    // https://regex101.com/?regex=pinned_at%7Carchived_at
    if (error && /pinned_at|archived_at/.test(error.message)) ({ data, error } = await list("id, title, created_by, updated_at, project_id, kind"));
    if (before103(error)) ({ data, error } = await list("id, title, created_by, updated_at, project_id"));
    if (missing(error)) return Response.json({ threads: [], setup: NOT_READY });
    if (error) return errorResponse(error, "api/ask");
    const threads = (data ?? []) as unknown as { id: string }[];
    const [projectId, pieces] = await Promise.all([writingProjectId(db, ws), writingPieces(db, ws, threads.map((t) => t.id)).catch(() => ({}))]);
    return Response.json({ threads, writing: { projectId, pieces } });
  }

  if (body.action === "item_chats") {
    const chats = await chatsOfItem(db, ws, str(body.itemId, 60)).catch(() => []);
    return Response.json({ chats });
  }

  const threadOf = async (id: unknown) => {
    const { data } = await db.from("ask_threads").select("id, title, created_by, project_id").eq("id", str(id, 60)).eq("workspace_id", ws).maybeSingle();
    return data as { id: string; title: string; created_by: string | null; project_id: string | null } | null;
  };

  if (body.action === "thread") {
    const t = await threadOf(body.threadId);
    if (!t) return err("Chat not found.", 404);
    const { data, error } = await db.from("ask_messages").select("id, role, content, text, created_at").eq("thread_id", t.id).order("id").limit(400);
    if (error) return errorResponse(error, "api/ask");
    // Show people the words and which tools ran. Tool results stay on the server, except the change sets
    // they started, which show as cards under the reply that started them.
    type Out = { id: number; role: string; text: string; tools: string[]; cards: Card[]; skill?: string; followups?: string[]; created_at: string };
    const messages: Out[] = [];
    const skills = await skillsOf(db, ws, userId);
    const titleOf = (key: unknown) => skills.find((x) => x.key === key)?.title;
    for (const m of data ?? []) {
      const blocks = (typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as Block[])) ?? [];
      const results = blocks.filter((b) => b.type === "tool_result");
      if (results.length) {
        const owner = [...messages].reverse().find((x) => x.role === "assistant");
        for (const r of results) {
          const raw = typeof r.content === "string" ? r.content : "";
          const set = raw.match(/"change_set_id":"([0-9a-f-]{36})"/)?.[1];
          if (owner && set) owner.cards.push({ kind: "changeset", id: set });
          const setup = raw.match(/"setup":"((?:cms|traffic)(?::[a-z]+)?)"/)?.[1];
          if (owner && setup) owner.cards.push({ kind: "setup", id: setup });
          if (owner && raw.includes('"writer_card"')) {
            try {
              const w = (JSON.parse(raw) as { writer_card?: WriterCard }).writer_card;
              if (w) owner.cards.push({ kind: "writer", id: `${m.id}:${owner.cards.length}`, card: w });
            } catch {
              /* a result cut short: no card */
            }
          }
          if (owner && raw.includes('"proposal"')) {
            try {
              const p = (JSON.parse(raw) as { proposal?: Proposal }).proposal;
              if (p) owner.cards.push({ kind: "proposal", id: `${m.id}:${owner.cards.length}`, proposal: p });
            } catch {
              /* a result cut short: no card */
            }
          }
        }
        continue;
      }
      // Zippie's own notes to itself (a cut reply, an empty one) are saved with no words: they stay out of sight.
      if (m.role === "user" && !m.text) continue;
      const used = blocks.find((b) => b.type === "tool_use" && b.name === "use_skill") as (Block & { input?: { key?: string } }) | undefined;
      messages.push({ id: m.id, role: m.role, text: m.text, tools: blocks.filter((b) => b.type === "tool_use" && b.name !== "use_skill").map((b) => b.name ?? ""), cards: [], skill: used ? titleOf(used.input?.key) : undefined, followups: savedFollowups(blocks), created_at: m.created_at });
    }
    // Several tool turns make one reply on screen: fold assistant turns that follow each other.
    const shown: Out[] = [];
    for (const m of messages) {
      const prev = shown[shown.length - 1];
      // A message sent again after a failed try (saved before Try again stopped saving it twice) shows once.
      if (prev && prev.role === "user" && m.role === "user" && prev.text === m.text && !m.tools.length && !m.cards.length) continue;
      if (prev && prev.role === "assistant" && m.role === "assistant") {
        prev.text = [prev.text, m.text].filter(Boolean).join("\n\n");
        prev.tools.push(...m.tools);
        prev.cards.push(...m.cards);
        prev.skill ??= m.skill;
        prev.followups = m.followups;
      } else shown.push({ ...m, tools: [...m.tools], cards: [...m.cards] });
    }
    return Response.json({ thread: t, messages: shown.filter((m) => m.text || m.tools.length || m.cards.length) });
  }

  if (body.action === "rename" || body.action === "delete" || body.action === "move" || body.action === "pin" || body.action === "archive") {
    const t = await threadOf(body.threadId);
    if (!t) return err("Chat not found.", 404);
    if (t.created_by !== userId && !(await isEditor(auth.sb, ws))) return err("Only the person who started this chat can change it.", 403);
    let projectId: string | null = null;
    if (body.action === "move" && body.projectId) {
      const { data: p } = await db.from("ask_projects").select("id").eq("id", str(body.projectId, 60)).eq("workspace_id", ws).maybeSingle();
      if (!p) return err("Project not found.", 404);
      projectId = p.id;
    }
    const at = body.on ? new Date().toISOString() : null;
    const change: Record<string, Record<string, unknown>> = {
      move: { project_id: projectId },
      rename: { title: str(body.title, 80) || "New chat" },
      // A pin and an archive leave updated_at alone, so the chat keeps its place by day.
      pin: { pinned_at: at },
      archive: { archived_at: at, ...(at ? { pinned_at: null } : {}) },
    };
    const q = body.action === "delete" ? db.from("ask_threads").delete() : db.from("ask_threads").update(change[body.action]);
    const { error } = await q.eq("id", t.id);
    if (error) return errorResponse(error, "api/ask");
    return Response.json({ ok: true });
  }

  if (body.action === "send") {
    const message = str(body.message, 4000);
    if (!message) return err("Type a message.");
    let files: ChatFile[] = [];
    try {
      files = await chatFiles(body.files, pdfPages);
    } catch (e) {
      return fileProblem(e) ?? errorResponse(e, "api/ask files");
    }
    if (!process.env.ANTHROPIC_API_KEY) return err("Add ANTHROPIC_API_KEY to the server's settings to use Zippie.", 500);
    let thread = body.threadId ? await threadOf(body.threadId) : null;
    if (body.threadId && !thread) return err("Chat not found.", 404);
    const took = await take(ws, "tasks", TASK_COST.ai, { refundIfFree: false });
    if (!took.ok) return took.response;
    // A new chat starts with its first line as its name; Haiku names it while the reply streams (chatTitle.ts).
    let named: string | null = null;
    if (!thread) {
      const title = firstLine(message);
      let projectId: string | null = null;
      if (body.projectId) {
        const { data: p } = await db.from("ask_projects").select("id").eq("id", str(body.projectId, 60)).eq("workspace_id", ws).maybeSingle();
        projectId = p?.id ?? null;
      }
      const { data, error } = await insertThread(db, { workspace_id: ws, title, created_by: userId, project_id: projectId, kind: null });
      if (missing(error)) return err(NOT_READY, 500);
      if (error || !data) return errorResponse(error ?? new Error("Could not start a chat."), "api/ask");
      thread = data;
      named = title;
    }
    const canEdit = await isEditor(auth.sb, ws);
    const out = new TransformStream<string, string>();
    const writer = out.writable.getWriter();
    let said = "";
    const line = (x: AskEvent | { type: "thread"; id: string; title: string; projectId: string | null } | { type: "title"; id: string; title: string }) => {
      if (x.type === "text") said += x.text;
      void writer.write(JSON.stringify(x) + "\n").catch(() => {});
    };
    line({ type: "thread", id: thread.id, title: thread.title, projectId: thread.project_id });
    if (thread.project_id) void db.from("ask_projects").update({ updated_at: new Date().toISOString() }).eq("id", thread.project_id);
    const w = body.where && typeof body.where === "object" ? body.where : null;
    const where = w
      ? {
          brand: str(w.brand, 120) || null,
          page: str(w.page, 80),
          id: str(w.id, 60) || null,
          kind: w.kind === "draft" || w.kind === "outline" || w.kind === "piece" ? (w.kind as "draft" | "outline" | "piece") : null,
          item: str(w.item, 60) || null,
          title: str(w.title, 200) || null,
        }
      : null;
    const naming = named ? nameChat(db, thread.id, message, named, line) : Promise.resolve();
    const threadId = thread.id;
    const work = answer({ db, ws, userId, canEdit, threadId: thread.id, projectId: thread.project_id, where }, message, line, str(body.skill, 120) || null, files, body.retry === true && Boolean(body.threadId))
      .then(async () => {
        await suggestNext(db, threadId, message, said, canEdit, line);
        return true;
      })
      .catch((e) => {
        const r = report(e, "api/ask");
        line({ type: "error", error: r.error, ref: r.ref });
        return false;
      })
      .then(async (ok) => {
        await naming;
        return ok;
      })
      .finally(() => writer.close().catch(() => {}));
    const headers = { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" };
    return streamed(new Response(out.readable.pipeThrough(new TextEncoderStream()), { headers }), work);
  }

  return err("Unknown action.");
}

/** Haiku's model for chat names and follow-ups. */
const QUICK_MODEL = "claude-haiku-5-5";
const TITLE_TOKENS = 40;

/**
 * Name a new chat from its first message, the way Claude does, and tell the browser. The name only replaces the first
 * line it started with, so a rename that lands first stays. A failed call keeps the first line.
 */
async function nameChat(db: NonNullable<ReturnType<typeof adminClient>>, id: string, message: string, first: string, line: (x: { type: "title"; id: string; title: string }) => void) {
  try {
    const { text } = await askClaude(titlePrompt(message), { model: QUICK_MODEL, maxTokens: TITLE_TOKENS, effort: "low" });
    const title = cleanTitle(text);
    if (!title || title === first) return;
    const { error } = await db.from("ask_threads").update({ title }).eq("id", id).eq("title", first);
    if (!error) line({ type: "title", id, title });
  } catch {
    /* the chat keeps its first line */
  }
}

const FOLLOWUPS_TOKENS = 200;

/** Write what to ask next, tell the browser, and keep it on the answer's row. A failed call shows none: the answer is already there. */
async function suggestNext(db: NonNullable<ReturnType<typeof adminClient>>, id: string, question: string, answered: string, canEdit: boolean, line: (x: { type: "followups"; items: string[] }) => void) {
  if (!answered.trim()) return;
  try {
    const { text } = await askClaude(followupsPrompt(question, answered, canEdit), { model: QUICK_MODEL, maxTokens: FOLLOWUPS_TOKENS, effort: "low" });
    const items = cleanFollowups(text, question);
    if (!items.length) return;
    line({ type: "followups", items });
    const { data } = await db.from("ask_messages").select("id, content").eq("thread_id", id).eq("role", "assistant").order("id", { ascending: false }).limit(1).maybeSingle();
    if (data && Array.isArray(data.content)) await db.from("ask_messages").update({ content: [...data.content, { type: FOLLOWUPS_BLOCK, items }] }).eq("id", data.id);
  } catch {
    /* the answer stands on its own */
  }
}

export const POST = meteredRoute("Zippie", handle);
