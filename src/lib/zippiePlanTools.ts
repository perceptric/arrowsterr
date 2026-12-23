import "server-only";
// Zippie's tools for the Content plan (supabase/109_content_projects.sql): read the pieces as tasks, change one
// (status, assignee, dates, priority, a blocked note) and comment on it. Zippie is a teammate on the plan: what it
// changes shows in the piece's history with no person's name, and its comments are marked as Zippie's.
// The chat's database client is the admin one, so every read and write here is held to the chat's workspace.

import { ToolError } from "./mcp/protocol";
import { PLAN_WORDS, planQuery, planWord, readStatus, statusUpdate } from "./piece";
import { brandOf } from "./zippieBrand";
import type { ToolCtx, ZippieTool } from "./zippieTools";

const PRIORITIES = ["high", "medium", "low"] as const;
const ISO_DAY_LENGTH = 10;
const LIST_MAX = 200;
const NOTE_MAX = 500;
const COMMENT_MAX = 4000;
const ID_MAX = 60;
const NAME_MAX = 200;

const str = (v: unknown, n = NAME_MAX) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const today = () => new Date().toISOString().slice(0, ISO_DAY_LENGTH);
// A plain date: matches "2026-12-18"; rejects "Dec 18" and "2026-12-18T10:00". https://regex101.com/?regex=%5E%5Cd%7B4%7D-%5Cd%7B2%7D-%5Cd%7B2%7D%24&testString=2026-12-18
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
// A double quote, to keep it out of a PostgREST filter: matches '"' in 'a"b'; rejects "ab". https://regex101.com/?regex=%22&testString=a%22b
const QUOTE = /"/g;
// Characters with a meaning in a LIKE pattern or a PostgREST list: matches "%" in "50%"; rejects "seo tools". https://regex101.com/?regex=%5B%25%2C_%5D&testString=50%25
const LIKE_CHARS = /[%,_]/g;
// The new task_status column in an error: matches "column task_status does not exist"; rejects "permission denied". https://regex101.com/?regex=task_status&testString=column%20task_status%20does%20not%20exist
const NO_PLAN = /task_status/;

const COLS = "id, keyword, status, task_status, assignee_id, assigned_zippie, reviewer_id, start_date, due_date, priority, labels, blocked_note, cluster_id, rev";
type Row = { id: string; keyword: string; status: string; task_status: string; assignee_id: string | null; assigned_zippie: boolean; reviewer_id: string | null; start_date: string | null; due_date: string | null; priority: string | null; labels: string[]; blocked_note: string | null; cluster_id: string | null; rev: number };

async function membersOf(ctx: ToolCtx): Promise<{ user_id: string; email: string | null }[]> {
  const { data } = await ctx.db.from("workspace_members").select("user_id, email").eq("workspace_id", ctx.ws);
  return (data ?? []) as { user_id: string; email: string | null }[];
}

/** The brand's site ids in this workspace. */
async function sitesOf(ctx: ToolCtx, brandArg: unknown): Promise<{ brand: string; ids: string[] }> {
  const brand = await brandOf(ctx, brandArg);
  const { data } = await ctx.db.from("sites").select("id").eq("workspace_id", ctx.ws).or(`brand_id.eq.${brand.id},domain.eq."${brand.domain.replace(QUOTE, "")}"`);
  return { brand: brand.name, ids: (data ?? []).map((s) => s.id as string) };
}

/** One piece by its id, or by its keyword on the brand's plan. */
async function pieceOf(ctx: ToolCtx, args: Record<string, unknown>): Promise<Row> {
  const id = str(args.item_id, ID_MAX) || (ctx.where?.item ?? "");
  const keyword = str(args.keyword);
  let q = ctx.db.from("calendar_items").select(COLS).eq("workspace_id", ctx.ws);
  if (id) q = q.eq("id", id);
  else if (keyword) q = q.in("site_id", (await sitesOf(ctx, args.brand)).ids).ilike("keyword", keyword.replace(LIKE_CHARS, ""));
  else throw new ToolError("Say which piece: its item_id or its exact keyword.");
  const { data, error } = await q.limit(1).maybeSingle();
  if (error) throw new ToolError(NO_PLAN.test(error.message) ? "The Content plan turns on after the next update." : error.message);
  if (!data) throw new ToolError("No piece on the Content plan matches that.");
  return data as Row;
}

/** A person named in a request: "me", an email, or the start of a teammate's email. */
async function personOf(ctx: ToolCtx, who: string): Promise<string | null> {
  const w = who.toLowerCase();
  if (!w || w === "nobody" || w === "none") return null;
  if (w === "me") return ctx.userId;
  const hit = (await membersOf(ctx)).find((m) => (m.email ?? "").toLowerCase() === w || (m.email ?? "").toLowerCase().startsWith(w));
  if (!hit) throw new ToolError(`Nobody in this workspace matches "${who}".`);
  return hit.user_id;
}

export const PLAN_TOOLS: ZippieTool[] = [
  {
    name: "get_content_tasks",
    label: "Reading the content plan",
    description:
      "The Content plan's pieces as tasks: keyword, status (planned, writing, ready, published, needs_attention), who has it (a teammate's email, Zippie or nobody), start and due dates, priority, labels, the blocked note and whether it's late. Filter by status, by person (\"me\", \"zippie\" or an email) or to late pieces.",
    input_schema: {
      type: "object",
      properties: {
        brand: { type: "string" },
        status: { type: "string", enum: [...PLAN_WORDS] },
        assignee: { type: "string", description: "\"me\", \"zippie\", \"nobody\" or a teammate's email." },
        late: { type: "boolean", description: "Only pieces past their due date and not published." },
      },
    },
    async run(ctx, args) {
      const { brand, ids } = await sitesOf(ctx, args.brand);
      if (!ids.length) return { brand, pieces: [] };
      let q = ctx.db.from("calendar_items").select(COLS).eq("workspace_id", ctx.ws).in("site_id", ids);
      const status = readStatus(str(args.status));
      if (status) {
        const want = planQuery(status === "attention" ? "needs_attention" : status);
        q = q.in("status", want.statuses);
        if (want.blocked !== null) q = want.blocked ? q.eq("task_status", "blocked") : q.neq("task_status", "blocked");
      }
      const who = str(args.assignee).toLowerCase();
      if (who === "zippie") q = q.eq("assigned_zippie", true);
      else if (who === "nobody") q = q.is("assignee_id", null).eq("assigned_zippie", false);
      else if (who) q = q.eq("assignee_id", (await personOf(ctx, who)) ?? "");
      if (args.late === true) q = q.lt("due_date", today()).neq("status", "published");
      const { data, error } = await q.order("due_date", { ascending: true, nullsFirst: false }).limit(LIST_MAX);
      if (error) return { brand, pieces: [], note: "The Content plan turns on after the next update." };
      const emails = new Map((await membersOf(ctx)).map((m) => [m.user_id, m.email]));
      const person = (id: string | null) => (id ? (emails.get(id) ?? "a teammate") : null);
      const now = today();
      return {
        brand,
        pieces: ((data ?? []) as Row[]).map((r) => ({
          item_id: r.id,
          keyword: r.keyword,
          status: planWord(r),
          assignee: r.assigned_zippie ? "Zippie" : person(r.assignee_id),
          reviewer: person(r.reviewer_id),
          start: r.start_date,
          due: r.due_date,
          late: Boolean(r.due_date && r.due_date < now && r.status !== "published"),
          priority: r.priority,
          labels: r.labels,
          blocked_note: r.blocked_note,
        })),
      };
    },
  },
  {
    name: "update_content_task",
    label: "Updating the content plan",
    description:
      "Change one piece on the Content plan: its status, who has it, the reviewer, start or due date (YYYY-MM-DD, or \"none\"), priority or the note on a blocked piece. Name the piece by item_id or its exact keyword. Assigning a piece to Zippie doesn't start writing: use the writer tools for that.",
    input_schema: {
      type: "object",
      properties: {
        brand: { type: "string" },
        item_id: { type: "string" },
        keyword: { type: "string" },
        status: { type: "string", enum: [...PLAN_WORDS] },
        assignee: { type: "string", description: "\"me\", \"zippie\", \"nobody\" or a teammate's email." },
        reviewer: { type: "string", description: "\"me\", \"nobody\" or a teammate's email." },
        start: { type: "string" },
        due: { type: "string" },
        priority: { type: "string", enum: [...PRIORITIES, "none"] },
        blocked_note: { type: "string" },
      },
    },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can change the Content plan.");
      const piece = await pieceOf(ctx, args);
      const change: Record<string, unknown> = {};
      const update = statusUpdate(str(args.status), piece);
      if (update && "status" in update) {
        if (update.status === "published") throw new ToolError("Publish the draft, or add its live link, to mark it published.");
        if (piece.status === "published") throw new ToolError("This piece is published, so its status stays as it is.");
      }
      Object.assign(change, update);
      const assignee = str(args.assignee).toLowerCase();
      if (assignee === "zippie") Object.assign(change, { assigned_zippie: true, assignee_id: null });
      else if (assignee) Object.assign(change, { assigned_zippie: false, assignee_id: await personOf(ctx, assignee) });
      const reviewer = str(args.reviewer);
      if (reviewer) change.reviewer_id = await personOf(ctx, reviewer);
      const dates: [string, string][] = [
        ["start", "start_date"],
        ["due", "due_date"],
      ];
      dates.forEach(([arg, col]) => {
        const v = str(args[arg], ISO_DAY_LENGTH + 1);
        if (v === "none") change[col] = null;
        else if (ISO_DAY.test(v)) change[col] = v;
        else if (v) throw new ToolError(`Give ${arg} as YYYY-MM-DD.`);
      });
      const priority = str(args.priority);
      if (priority === "none") change.priority = null;
      else if ((PRIORITIES as readonly string[]).includes(priority)) change.priority = priority;
      if (typeof args.blocked_note === "string") change.blocked_note = str(args.blocked_note, NOTE_MAX) || null;
      if (!Object.keys(change).length) throw new ToolError("Say what to change.");
      const { data, error } = await ctx.db.from("calendar_items").update(change).eq("id", piece.id).eq("workspace_id", ctx.ws).eq("rev", piece.rev).select(COLS);
      if (error) throw new ToolError(error.message);
      if (!data?.length) throw new ToolError("Someone changed this piece a moment ago. Read it again and retry.");
      const row = data[0] as Row;
      return { item_id: row.id, keyword: row.keyword, status: planWord(row), due: row.due_date, priority: row.priority, assigned_zippie: row.assigned_zippie, changed: Object.keys(change) };
    },
  },
  {
    name: "comment_on_content_task",
    label: "Commenting on the content plan",
    description: "Add a comment from Zippie to one piece on the Content plan, for the team to read in its side panel. Name the piece by item_id or its exact keyword.",
    input_schema: { type: "object", properties: { brand: { type: "string" }, item_id: { type: "string" }, keyword: { type: "string" }, body: { type: "string" } }, required: ["body"] },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can comment on the Content plan.");
      const body = str(args.body, COMMENT_MAX);
      if (!body) throw new ToolError("Write the comment.");
      const piece = await pieceOf(ctx, args);
      const { error } = await ctx.db.from("content_comments").insert({ workspace_id: ctx.ws, item_id: piece.id, author_id: null, by_zippie: true, body });
      if (error) throw new ToolError(error.message);
      return { item_id: piece.id, keyword: piece.keyword, note: "The comment is on the piece now." };
    },
  },
];
