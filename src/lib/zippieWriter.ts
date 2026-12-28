import "server-only";

// Zippie's writing tools: pick the next Calendar pieces, research Google's top 10, write an outline or a whole
// article, and check how it's going, plus Autopilot, which does the same on a schedule. They start the same background
// jobs as the Write button (writerServer.ts), so the outline, the draft and the quota work the same way.
// ctx.db is the admin client: every query is scoped to ctx.ws by hand.

import type { SupabaseClient } from "@supabase/supabase-js";
import { autopilotDue, cleanAutopilot, rankPicks, type Autopilot, type OutlineSection, type PieceStatus, type Pick, type WriterCard } from "./contentPicks";
import { DRAFT_GROUPS, draftGroups, loadDrafts } from "./draftList";
import { dfsReady } from "./dataforseo";
import { runSerp } from "./brief";
import { entitlement, requireActive, requireTrack, requireWriter, take } from "./entitlements";
import { ToolError } from "./mcp/protocol";
import { kindLabel } from "./moduleCatalog";
import { draftQuota, periodOf, TASK_COST } from "./plans";
import { editSections, type BriefRow } from "./writerBrief";
import { stepLabel } from "./writeFlow";
import { startBrief, startDraft } from "./writerServer";
import { applyEdits } from "./draftEdits";
import { insertThread, linkPiece, writingProject } from "./writingChatsServer";
import { addVisuals } from "./visuals/add";
import { visualsOf } from "./visuals/server";
import { brandOf, findOwn } from "./zippieBrand";
import type { ToolCtx, ToolEmit, ZippieTool } from "./zippieTools";

type Item = { id: string; site_id: string; keyword: string; status: string; extra: Record<string, unknown> | null };

const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const today = () => new Date().toISOString().slice(0, 10);

const brandArg = { type: "string", description: "The brand it belongs to. Leave out for the brand on screen." };

/** The calendar piece the person means: by id, or by keyword on the brand's plan (an exact match first). */
async function findItem(ctx: ToolCtx, args: Record<string, unknown>): Promise<Item> {
  const id = str(args.item_id, 60);
  const keyword = str(args.keyword, 200).toLowerCase();
  if (!id && !keyword) throw new ToolError("Say which piece: its keyword, or its id from get_content_plan or pick_content.");
  const find = async (sites: string[] | null) => {
    let q = ctx.db.from("calendar_items").select("id, site_id, keyword, status, extra").eq("workspace_id", ctx.ws);
    if (sites) q = q.in("site_id", sites);
    q = id ? q.eq("id", id) : q.ilike("keyword", `%${keyword.replace(/[%,]/g, "")}%`);
    const { data, error } = await q.limit(10);
    if (error) throw new Error(error.message);
    return (data ?? []) as Item[];
  };
  const rows = id ? await find(null) : await findOwn(ctx, args.brand, find);
  const exact = rows.filter((r) => r.keyword.toLowerCase() === keyword);
  const pick = id ? rows : exact.length ? exact : rows;
  if (!pick.length) throw new ToolError(`"${keyword || id}" isn't in the Content plan. Add it with add_to_content_plan first, then write it.`);
  if (pick.length > 1) throw new ToolError(`More than one piece matches: ${pick.map((r) => `"${r.keyword}" (${r.id})`).join(", ")}. Ask which one, then pass its item_id.`);
  // Every writer tool finds its piece here, so this is where the chat records that it worked on it (writingChats.ts).
  await linkPiece(ctx.db, ctx.ws, ctx.threadId, pick[0].id, ctx.userId);
  return pick[0];
}

/** Why a check turned the request down, in its own words. */
const refusal = async (res: Response, otherwise: string) => ((await res.json().catch(() => ({}))) as { error?: string }).error ?? otherwise;

/** Writing spends: the plan must have the writer, the workspace must be active and the server set up. */
async function writable(ws: string): Promise<string | null> {
  const blocked = (await requireWriter(ws)) ?? (await requireActive(ws));
  if (blocked) return ((await blocked.json().catch(() => ({}))) as { error?: string }).error ?? "Writing isn't available on this plan.";
  if (!process.env.ANTHROPIC_API_KEY) return "ANTHROPIC_API_KEY is not set on the server.";
  if (!dfsReady()) return "DataForSEO is not set up, so the writer can't research. Add DFS_LOGIN and DFS_PASSWORD to the server's settings.";
  return null;
}

async function canWrite(ctx: ToolCtx) {
  if (!ctx.canEdit) throw new ToolError("Only editors and admins can start writing.");
  const why = await writable(ctx.ws);
  if (why) throw new ToolError(why);
}

/**
 * Put the piece in Drafts (as the Write button does). The draft follows its outline on its own; for an outline asked
 * for on its own (write_outline, Autopilot set to stop at the outline), mark it to stop there (writerServer.ts).
 */
async function markItem(db: SupabaseClient, item: Item, outlineOnly: boolean, more: Record<string, unknown> = {}) {
  const extra: Record<string, unknown> = { ...(item.extra ?? {}), in_writer_at: item.extra?.in_writer_at ?? new Date().toISOString(), ...more };
  delete extra.draft_after_outline;
  if (outlineOnly) extra.outline_only = true;
  else delete extra.outline_only;
  const { error } = await db.from("calendar_items").update({ extra }).eq("id", item.id);
  if (error) throw new Error(error.message);
}

async function briefOf(db: SupabaseClient, ws: string, itemId: string) {
  const { data } = await db.from("writer_briefs").select("*").eq("item_id", itemId).eq("workspace_id", ws).maybeSingle();
  return data as BriefRow | null;
}

async function draftOf(db: SupabaseClient, ws: string, itemId: string) {
  const { data } = await db.from("writer_drafts").select("id, status, step, error, doc_id, words").eq("item_id", itemId).eq("workspace_id", ws).maybeSingle();
  return data as { id: string; status: string; step: string; error: string | null; doc_id: string | null; words: number | null } | null;
}

async function outline(db: SupabaseClient, ws: string, userId: string | null, item: Item, note: string | null, outlineOnly: boolean, more: Record<string, unknown> = {}) {
  await markItem(db, item, outlineOnly, more);
  const out = await startBrief(db, { workspaceId: ws, item, userId, note });
  if (!out.ok) throw new ToolError(out.error);
  return out.briefId;
}

/** The brand's site (one per brand). */
async function siteOf(db: SupabaseClient, ws: string, brandId: string) {
  const { data } = await db.from("sites").select("id, profile").eq("workspace_id", ws).eq("brand_id", brandId).limit(1).maybeSingle();
  if (!data) throw new ToolError("This brand has no Calendar yet. Build the Content Plan in Calendar first.");
  return data as { id: string; profile: Record<string, unknown> | null };
}

/** The best pieces on a site's Calendar to write next (contentPicks.ts). */
export async function loadPicks(db: SupabaseClient, ws: string, siteId: string, n: number): Promise<Pick[]> {
  const { data, error } = await db.from("calendar_items").select("id, keyword, volume, difficulty, stage, due_date, status").eq("workspace_id", ws).eq("site_id", siteId).neq("status", "published").limit(1000);
  if (error) throw new Error(error.message);
  const items = (data ?? []) as { id: string; keyword: string; volume: number | null; difficulty: number | null; stage: string | null; due_date: string | null; status: string }[];
  if (!items.length) return [];
  const { data: briefs } = await db.from("writer_briefs").select("item_id").eq("workspace_id", ws).in("item_id", items.map((i) => i.id));
  const written = new Set(((briefs ?? []) as { item_id: string }[]).map((b) => b.item_id));
  return rankPicks(items.map((i) => ({ ...i, written: written.has(i.id) })), today(), n);
}

/** A ready draft whose doc the visual agent is working on shows Adding visuals, and its card keeps asking. */
async function draftState(db: SupabaseClient, d: { status: string; step: string; doc_id: string | null }) {
  if (d.status === "generating") return { status: stepLabel("draft", d.step), busy: true };
  const visuals = d.status === "ready" && d.doc_id ? await visualsOf(db, d.doc_id).catch(() => null) : null;
  return visuals?.status === "running" ? { status: stepLabel("draft", "visuals"), busy: true } : { status: d.status, busy: false };
}

/** Where one piece stands: the outline's headings with their searches, H3s and planned blocks, and the draft. */
export async function pieceStatus(db: SupabaseClient, ws: string, itemId: string): Promise<PieceStatus | null> {
  const { data: item } = await db.from("calendar_items").select("id, keyword, site_id").eq("id", itemId).eq("workspace_id", ws).maybeSingle();
  if (!item) return null;
  const { data: site } = await db.from("sites").select("brand_id").eq("id", item.site_id).maybeSingle();
  const [b, d] = await Promise.all([briefOf(db, ws, itemId), draftOf(db, ws, itemId)]);
  const brief = b?.brief ?? null;
  const volumes = new Map((brief?.research.searches ?? []).map((q) => [q.keyword, q.volume ?? 0]));
  return {
    item_id: item.id,
    keyword: item.keyword,
    site_id: item.site_id,
    brand_id: (site?.brand_id as string | null | undefined) ?? null,
    outline: b
      ? {
          brief_id: b.id,
          status: b.status === "generating" ? stepLabel("brief", b.step) : b.status,
          busy: b.status === "generating",
          error: b.error,
          title: brief?.h1 ?? null,
          words: brief?.wordTarget ?? null,
          headings: (brief?.outline ?? []).map((o) => ({
            h2: o.h2,
            searches_a_month: (o.searches ?? []).reduce((n, q) => n + (volumes.get(q) ?? 0), 0) || null,
            subheadings: o.h3.map((h) => h.title),
            blocks: (brief?.modules ?? []).filter((m) => m.placement.toLowerCase() === o.h2.toLowerCase()).map((m) => ({ id: m.title, label: `${kindLabel(m.type)}: ${m.title}` })),
          })),
        }
      : null,
    draft: d ? { ...(await draftState(db, d)), error: d.error, words: d.words, doc_id: d.doc_id } : null,
  };
}

const DOC_REF_CHARS = 200; // an id, or a title to search for

/** The article to add visuals to: by id, else by title among the brand's drafts (the newest match), else the draft on screen. */
async function articleOf(ctx: ToolCtx, doc: string, brand: unknown): Promise<{ id: string; title: string }> {
  const ref = doc || (ctx.where?.kind === "outline" ? "" : (ctx.where?.id ?? ""));
  if (!ref) throw new ToolError("Say which draft: its id or its title.");
  const docs = () => ctx.db.from("docs").select("id, title, site_id").eq("workspace_id", ctx.ws);
  // A title is not an id: the database refuses it as one, and the title search finds it.
  const byId = await docs().eq("id", ref).maybeSingle();
  const like = `%${ref.replaceAll("%", "").replaceAll(",", "")}%`;
  const titled = async (sites: string[] | null) => ((await (sites ? docs().in("site_id", sites) : docs()).ilike("title", like).order("updated_at", { ascending: false }).limit(10)).data ?? []) as { id: string; title: string; site_id: string }[];
  const hit = !byId.error && byId.data ? byId.data : (await findOwn(ctx, brand, titled))[0];
  if (!hit) throw new ToolError("No draft found with that id or title.");
  return hit as { id: string; title: string };
}

/** Show a card under the reply now, and keep it in the result so the chat shows it again when reopened. */
function card(emit: ToolEmit, c: WriterCard) {
  emit({ type: "writer", card: c });
  return c;
}

/** How many drafts Zippie reads at once. The card shows them all. */
const DRAFTS_READ = 60;

export const WRITER_TOOLS: ZippieTool[] = [
  {
    name: "show_drafts",
    label: "Opening Drafts",
    description:
      "Every draft in progress for a brand, as a live card in this chat: outlines to review, drafts ready to publish, ones being written and ones that need attention, each opening with one click. Also gives you each one's title, words, due date and next step. Use it whenever someone asks to see, list or check their drafts, asks what's ready or what waits on them, or types /drafts. The card shows the list, so don't repeat it: say what matters most and what to do first.",
    input_schema: {
      type: "object",
      properties: { brand: { type: "string" }, group: { type: "string", enum: DRAFT_GROUPS.map((g) => g.id), description: "Only these: attention, outline (to review), ready (to publish) or writing. All of them by default." } },
    },
    async run(ctx, args, emit) {
      const brand = await brandOf(ctx, args.brand);
      const site = await siteOf(ctx.db, ctx.ws, brand.id);
      const { pieces, previews } = await loadDrafts(ctx.db, site.id);
      const group = DRAFT_GROUPS.find((g) => g.id === args.group)?.id ?? null;
      const groups = draftGroups(pieces).filter((g) => !group || g.id === group);
      if (!groups.length) return { brand: brand.name, drafts: [], note: "No drafts here. Offer pick_content to choose what to write next." };
      const drafts = groups.flatMap((g) =>
        g.pieces.map((p) => ({
          item_id: p.id,
          title: previews.get(p.id)?.title ?? p.keyword,
          keyword: p.keyword,
          group: g.label,
          words: previews.get(p.id)?.words || null,
          due: p.due_date,
          late: Boolean(p.due_date && p.due_date < today()),
          problem: p.needs,
          next_step: p.next?.label ?? null,
        })),
      );
      return { brand: brand.name, total: drafts.length, drafts: drafts.slice(0, DRAFTS_READ), writer_card: card(emit, { view: "drafts", brand: brand.name, site_id: site.id, group }) };
    },
  },
  {
    name: "pick_content",
    label: "Picking from the Calendar",
    description:
      "The best pieces on the brand's Content plan to write next, best first, with a short reason each: not written yet, weighed by searches, how easy they are to rank for, funnel stage and how soon they're due. Shows them as a card with Write buttons. Use it whenever someone wants to write without naming a keyword.",
    input_schema: { type: "object", properties: { brand: { type: "string" }, count: { type: "integer", minimum: 1, maximum: 10, description: "How many picks, 3 by default." } } },
    async run(ctx, args, emit) {
      const brand = await brandOf(ctx, args.brand);
      const site = await siteOf(ctx.db, ctx.ws, brand.id);
      const picks = await loadPicks(ctx.db, ctx.ws, site.id, Number(args.count) || 3);
      if (!picks.length) return { brand: brand.name, picks: [], note: "Nothing left to write on the Calendar. Build or refresh the plan in Calendar, or add a keyword." };
      return { brand: brand.name, picks, writer_card: card(emit, { view: "picks", brand: brand.name, picks }) };
    },
  },
  {
    name: "top_results",
    label: "Reading Google's top 10 results",
    description:
      "Google's top 10 results now for one piece from the Content plan, in the brand's market, with every page read: its headings, length and what it uses, plus the questions people ask, related searches and the AI Overview. Saved on the piece. Pass the piece's keyword or item_id. Uses 20 tasks.",
    input_schema: { type: "object", properties: { keyword: { type: "string" }, item_id: { type: "string" }, brand: brandArg } },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can research a piece.");
      if (!dfsReady()) throw new ToolError("DataForSEO is not set up on the server, so Google's results can't be read.");
      const denied = await requireTrack(ctx.ws, "seo");
      if (denied) throw new ToolError(await refusal(denied, "Research isn't available on this plan."));
      const item = await findItem(ctx, args);
      const took = await take(ctx.ws, "tasks", TASK_COST.serp, { refundIfFree: false });
      if (!took.ok) throw new ToolError(await refusal(took.response, "There aren't enough tasks left for this research."));
      try {
        const { serp } = await runSerp(ctx.db, item.id);
        return { keyword: item.keyword, item_id: item.id, ...serp };
      } catch (e) {
        await took.giveBack();
        throw e;
      }
    },
  },
  {
    name: "write_outline",
    label: "Starting the outline",
    description:
      "Start the writer on one piece from the Content plan: it researches Google's top pages, People Also Ask and the searches people make, then writes an outline whose headings come from those searches, with interactive blocks where they help. Takes a few minutes and runs in the background; the outline lands in Drafts for review. Pass the piece's keyword or item_id. A note steers it (\"focus on restaurants\"). Writing it again replaces the outline.",
    input_schema: { type: "object", properties: { keyword: { type: "string" }, item_id: { type: "string" }, brand: brandArg, note: { type: "string", description: "One line to steer the outline." } } },
    async run(ctx, args, emit) {
      await canWrite(ctx);
      const item = await findItem(ctx, args);
      const briefId = await outline(ctx.db, ctx.ws, ctx.userId, item, str(args.note, 300) || null, true);
      return { started: "outline", keyword: item.keyword, item_id: item.id, brief_id: briefId, takes: "about 3 to 6 minutes", writer_card: card(emit, { view: "piece", item_id: item.id, keyword: item.keyword }) };
    },
  },
  {
    name: "write_article",
    label: "Starting the article",
    description:
      "Write a whole article for one piece from the Content plan. With no outline yet, it writes the outline first and then the draft, without stopping. With an outline ready, it writes the draft from it. Runs in the background (about 10 to 20 minutes from scratch) and counts as one of the month's drafts; the article lands in Drafts. A finished article is only written again with again: true: a new outline from the same research, then a new article, not counted; the old text stays in its version history. Pass the keyword or item_id. A note steers the draft.",
    input_schema: { type: "object", properties: { keyword: { type: "string" }, item_id: { type: "string" }, brand: brandArg, note: { type: "string", description: "One line to steer the draft." }, again: { type: "boolean", description: "True to write a finished article again, once the person said to replace it." } } },
    async run(ctx, args, emit) {
      await canWrite(ctx);
      const item = await findItem(ctx, args);
      const note = str(args.note, 300) || null;
      const show = () => card(emit, { view: "piece", item_id: item.id, keyword: item.keyword });
      const [draft, b] = await Promise.all([draftOf(ctx.db, ctx.ws, item.id), briefOf(ctx.db, ctx.ws, item.id)]);
      if (draft?.status === "generating") return { already: "writing the draft", keyword: item.keyword, step: stepLabel("draft", draft.step), writer_card: show() };
      const redo = draft?.status === "ready" && args.again === true;
      if (draft?.status === "ready" && b?.status === "generating") return { already: "writing it again", keyword: item.keyword, step: stepLabel("brief", b.step), writer_card: show() };
      if (draft?.status === "ready" && !redo) return { already: "has a draft", keyword: item.keyword, title: b?.brief?.h1 ?? null, words: draft.words, next: "Ask before writing it again, then pass again: true. A new outline and article replace this one, hand edits too; its text stays in the version history.", writer_card: show() };
      if (b && (redo || ((b.status === "ready" || b.status === "approved") && b.brief))) {
        const e = await entitlement(ctx.ws);
        const out = await startDraft(ctx.db, { brief: b, ...draftQuota(e.limits, periodOf("tasks", new Date(), e.anchor)), note, confirm: redo, userId: ctx.userId });
        if (!out.ok) throw new ToolError(out.error);
        if (redo && b.status !== "ready") return { started: "a new outline, then the article again", keyword: item.keyword, takes: "about 10 to 20 minutes", writer_card: show() };
        return { started: "draft from the outline", keyword: item.keyword, takes: "about 5 to 10 minutes", writer_card: show() };
      }
      if (b?.status === "generating") {
        await markItem(ctx.db, item, false);
        return { started: "the draft will follow the outline being written now", keyword: item.keyword, step: stepLabel("brief", b.step), writer_card: show() };
      }
      const briefId = await outline(ctx.db, ctx.ws, ctx.userId, item, note, false);
      return { started: "outline, then the draft right after", keyword: item.keyword, brief_id: briefId, takes: "about 10 to 20 minutes", writer_card: show() };
    },
  },
  {
    name: "writing_status",
    label: "Checking the writer",
    description: "Where the writer is on one piece from the Content plan: the outline (its headings, the searches each answers, its subheadings and planned blocks) and the draft (step and words). Shows a card that keeps updating. Pass the keyword or item_id.",
    input_schema: { type: "object", properties: { keyword: { type: "string" }, item_id: { type: "string" }, brand: brandArg } },
    async run(ctx, args, emit) {
      const item = await findItem(ctx, args);
      const status = await pieceStatus(ctx.db, ctx.ws, item.id);
      return { ...status, writer_card: card(emit, { view: "piece", item_id: item.id, keyword: item.keyword }) };
    },
  },
  {
    name: "edit_outline",
    label: "Preparing changes to the outline",
    description:
      "Change an outline's sections from the Writer: move, rename, merge, remove or add sections and set their subheadings (\"merge 3 and 4\", \"add a pricing section\", \"make #2 a question\"). Call writing_status first to see the sections in order. Send the whole new list of sections in order: for each one kept, `section` is its number in that list (from 1), with a new `h2` only when it changes; a new section has no `section` and needs an `h2`. Give `h3` only to change its subheadings. Sections left out are removed. Shows the old and new headings on a card; nothing changes until the person presses Apply. Only for an outline with no draft being written.",
    input_schema: {
      type: "object",
      properties: {
        keyword: { type: "string" },
        item_id: { type: "string" },
        brand: brandArg,
        sections: {
          type: "array",
          maxItems: 30,
          items: { type: "object", properties: { section: { type: "integer", minimum: 1 }, h2: { type: "string" }, h3: { type: "array", items: { type: "string" } } } },
        },
        why: { type: "string", description: "One line on what changes." },
      },
      required: ["sections"],
    },
    async run(ctx, args, emit) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can change outlines.");
      const item = await findItem(ctx, args);
      const [b, d] = await Promise.all([briefOf(ctx.db, ctx.ws, item.id), draftOf(ctx.db, ctx.ws, item.id)]);
      if (!b?.brief || (b.status !== "ready" && b.status !== "approved")) throw new ToolError(b?.status === "generating" ? `The outline for "${item.keyword}" is still being written.` : `"${item.keyword}" has no outline yet. Start one with write_outline.`);
      if (d?.status === "generating") throw new ToolError(`The draft for "${item.keyword}" is being written from this outline, so it can't change now.`);
      const sections: OutlineSection[] = (Array.isArray(args.sections) ? args.sections : []).slice(0, 30).map((x) => {
        const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
        const n = Number(o.section);
        return { from: Number.isInteger(n) && n >= 1 ? n - 1 : null, h2: str(o.h2, 200), ...(Array.isArray(o.h3) ? { h3: o.h3.filter((h): h is string => typeof h === "string").map((h) => h.trim().slice(0, 200)).filter(Boolean) } : {}) };
      });
      const after = editSections(b.brief, sections);
      if (after === b.brief) throw new ToolError("No sections to keep or add: send the whole new list of sections in order.");
      // The card carries the list as editSections kept it, so Apply saves exactly what the card shows.
      const kept = sections.filter((s, i, all) => (s.from === null ? Boolean(s.h2) : Boolean(b.brief!.outline[s.from]) && all.findIndex((y) => y.from === s.from) === i));
      return {
        before: b.brief.outline.map((o) => o.h2),
        after: after.outline.map((o) => o.h2),
        note: "A card with the old and new outline is in the chat; nothing changes until the person presses Apply.",
        writer_card: card(emit, { view: "outline_edit", item_id: item.id, keyword: item.keyword, brief_id: b.id, before: b.brief.outline.map((o) => o.h2), sections: kept, why: str(args.why, 200) || undefined }),
      };
    },
  },
  {
    name: "publish_article",
    label: "Getting it ready to publish",
    description:
      "Get a finished article from the Writer ready to publish to the brand's site. Shows a card with Publish, which opens the Publish panel: the person picks the site, draft or live, and the date there, and nothing goes out until they press Publish. Pass the keyword or item_id. Needs a finished draft.",
    input_schema: { type: "object", properties: { keyword: { type: "string" }, item_id: { type: "string" }, brand: brandArg } },
    async run(ctx, args, emit) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can publish.");
      const item = await findItem(ctx, args);
      const d = await draftOf(ctx.db, ctx.ws, item.id);
      if (!d?.doc_id || d.status !== "ready") throw new ToolError(d?.status === "generating" ? `"${item.keyword}" is still being written (${stepLabel("draft", d.step)}). Publish it once it's done.` : `"${item.keyword}" has no finished draft yet. Write it first with write_article.`);
      return { ready: true, keyword: item.keyword, note: "A card with Publish is in the chat. The person picks the site, draft or live, and the date there.", writer_card: card(emit, { view: "publish", item_id: item.id, keyword: item.keyword }) };
    },
  },
  {
    name: "revise_draft",
    label: "Preparing changes to the draft",
    description:
      "Change the text of a finished draft from the Writer: each edit swaps an exact piece of the article's text (find) for new text (replace), with a short why. Read the draft first with read_draft and copy each find exactly, long enough to appear only once and inside one run of text (not across a link or bold word). Shows the changes on a card; nothing changes until the person presses Apply. Up to 20 edits.",
    input_schema: {
      type: "object",
      properties: {
        keyword: { type: "string" },
        item_id: { type: "string" },
        brand: brandArg,
        edits: { type: "array", maxItems: 20, items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" }, why: { type: "string" } }, required: ["find", "replace"] } },
      },
      required: ["edits"],
    },
    async run(ctx, args, emit) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can change drafts.");
      const item = await findItem(ctx, args);
      const d = await draftOf(ctx.db, ctx.ws, item.id);
      if (!d?.doc_id || d.status !== "ready") throw new ToolError(`"${item.keyword}" has no finished draft to change yet.`);
      const { data: doc } = await ctx.db.from("docs").select("id, title, content").eq("id", d.doc_id).eq("workspace_id", ctx.ws).maybeSingle();
      if (!doc) throw new ToolError("The draft was deleted.");
      const edits = (Array.isArray(args.edits) ? args.edits : [])
        .slice(0, 20)
        .map((e) => e as Record<string, unknown>)
        .map((e) => ({ find: str(e.find, 2000), replace: typeof e.replace === "string" ? e.replace.slice(0, 4000) : "", why: str(e.why, 200) }));
      const check = applyEdits(doc.content as Record<string, unknown>, edits);
      const ok = check.applied.map((i) => edits[i]);
      const missed = check.missed.map((m) => ({ find: edits[m.index].find.slice(0, 120), why: m.why }));
      if (!ok.length) throw new ToolError(`None of the edits match the draft exactly: ${missed.map((m) => `"${m.find}" (${m.why})`).join("; ")}. Read it again with read_draft and copy the text exactly.`);
      return { ready: ok.length, missed, note: "A card with the changes is in the chat; nothing changes until the person presses Apply.", writer_card: card(emit, { view: "revise", doc_id: doc.id, title: doc.title ?? item.keyword, edits: ok }) };
    },
  },
  {
    name: "add_visuals",
    label: "Starting the visuals",
    description: `Add screenshots, charts and diagrams to an article in Drafts where they help the reader, and a featured image when it has none. Runs in the background for a few minutes and only fills parts that have no visual yet; the article as it was is kept in its history. Uses ${TASK_COST.visuals} tasks, given back when visuals are already going in. Pass the draft's id or title in doc, or leave it out for the draft on screen.`,
    input_schema: { type: "object", properties: { doc: { type: "string", description: "The draft's id or title. Leave out for the draft on screen." }, brand: brandArg } },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can add visuals.");
      const doc = await articleOf(ctx, str(args.doc, DOC_REF_CHARS), args.brand);
      const out = await addVisuals(ctx.db, { workspaceId: ctx.ws, docId: doc.id, by: ctx.userId });
      if ("refused" in out) throw new ToolError(((await out.refused.json().catch(() => ({}))) as { error?: string }).error ?? "There aren't enough tasks left to add visuals.");
      if (!out.ok) throw new ToolError(out.error);
      return {
        started: out.started,
        run_id: out.runId,
        doc_id: doc.id,
        title: doc.title,
        note: out.started ? "The visuals go in over the next few minutes; the article in Drafts updates when they're done." : "Visuals are already going in on this article, so nothing new started and no tasks were used.",
      };
    },
  },
  {
    name: "refresh_page",
    label: "Refreshing the page from its Search Console data",
    description:
      "Refresh a live page on the brand's site so it wins back Google clicks. Reads the page, lines up its sections with the page's Search Console searches now and 28 days before (Analytics), keeps the sections that still rank, rewrites the ones that slipped, adds sections for searches no section answers, and writes a new SEO title and meta description when the click rate is weak. Shows the changes on a card; nothing changes until the person presses Apply, then they publish it from the card. Pass the page's address (or path like /blog/x), or the item_id of an update piece on the Calendar. Uses 100 tasks. Use it for Analytics Opportunities (Page 2, Losing clicks, Two pages compete) and Calendar update pieces.",
    input_schema: { type: "object", properties: { url: { type: "string", description: "The live page, like https://site.com/blog/x or /blog/x." }, item_id: { type: "string" }, brand: { type: "string" } } },
    async run(ctx, args, emit) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can refresh pages.");
      if (!process.env.ANTHROPIC_API_KEY) throw new ToolError("ANTHROPIC_API_KEY is not set on the server.");
      const blocked = (await requireWriter(ctx.ws)) ?? (await requireActive(ctx.ws));
      if (blocked) throw new ToolError(((await blocked.json().catch(() => ({}))) as { error?: string }).error ?? "Refreshing pages isn't available on this plan.");
      let url = str(args.url, 1000);
      const itemId = str(args.item_id, 60) || null;
      let whose = args.brand;
      if (itemId) {
        const { data } = await ctx.db.from("calendar_items").select("site_id, url, current_url").eq("id", itemId).eq("workspace_id", ctx.ws).maybeSingle();
        url ||= (data?.url as string | null) ?? (data?.current_url as string | null) ?? "";
        const { data: site } = data ? await ctx.db.from("sites").select("brand_id").eq("id", data.site_id).maybeSingle() : { data: null };
        whose = site?.brand_id ?? whose;
      }
      if (!url) throw new ToolError("Say which page to refresh: its address, or the item_id of an update piece with a live address.");
      const b = await brandOf(ctx, whose);
      const { prepareRefresh } = await import("./pageRefreshServer");
      const r = await prepareRefresh(ctx.db, { ws: ctx.ws, userId: ctx.userId, brandId: b.id, url, itemId });
      await linkPiece(ctx.db, ctx.ws, ctx.threadId, r.refresh.item_id, ctx.userId);
      return {
        ready: r.edits.length,
        kept: r.refresh.keep,
        rewritten: r.refresh.rewrite,
        new_sections: r.refresh.add.map((a) => a.h2),
        new_title: r.refresh.seo?.title ?? null,
        note: "A card with the changes is in the chat. Nothing changes until the person presses Apply; then Publish on the card sends the refreshed page to their site.",
        writer_card: card(emit, { view: "revise", doc_id: r.doc_id, title: r.title, edits: r.edits, refresh: r.refresh }),
      };
    },
  },
];

// ─────────────── Autopilot ───────────────
/**
 * Autopilot, from the worker's schedule tick (every 10 minutes): for each brand whose Autopilot is due in its
 * workspace's time zone, pick the best pieces and start them as write_article does (or only the outline), as the
 * person who turned it on. The day is saved first, so a slow tick never runs a brand twice. A note lands in a Writer
 * chat for that day.
 */
export async function runAutopilots(db: SupabaseClient, now = new Date()) {
  const { data, error } = await db.from("sites").select("id, workspace_id, brand_id, profile").eq("profile->autopilot->>on", "true").limit(500);
  if (error) throw new Error(error.message);
  for (const site of (data ?? []) as { id: string; workspace_id: string; brand_id: string | null; profile: Record<string, unknown> | null }[]) {
    try {
      const a = cleanAutopilot(site.profile?.autopilot);
      const { data: w, error: zoneError } = await db.from("workspaces").select("timezone").eq("id", site.workspace_id).maybeSingle();
      if (zoneError) throw new Error(zoneError.message);
      const { due, day } = autopilotDue(a, now, (w as { timezone?: string | null } | null)?.timezone);
      if (!due) continue;
      const fresh = await db.from("sites").select("profile").eq("id", site.id).maybeSingle();
      // The whole profile is written back below, so it must have been read.
      const profile = (fresh.data as { profile?: Record<string, unknown> } | null)?.profile;
      if (fresh.error || !profile) throw new Error(fresh.error?.message ?? "The site's profile couldn't be read.");
      if (cleanAutopilot(profile.autopilot).lastRun === day) continue;
      const { error: markError } = await db.from("sites").update({ profile: { ...profile, autopilot: { ...a, lastRun: day } } }).eq("id", site.id);
      if (markError) throw new Error(markError.message);
      await autopilotRun(db, site.workspace_id, site.id, site.brand_id, a, day);
    } catch (e) {
      console.error("Autopilot failed:", site.id, e instanceof Error ? e.message : e);
    }
  }
}

async function autopilotRun(db: SupabaseClient, ws: string, siteId: string, brandId: string | null, a: Autopilot, day: string) {
  if (!a.by) return;
  const blocked = await writable(ws);
  const picks = blocked ? [] : await loadPicks(db, ws, siteId, a.count);
  // The day's chat first, so a piece published later (writerPublish.ts) can say so in it.
  // It goes into the Content writing folder, marked as Autopilot's (writingChats.ts).
  const project = await writingProject(db, ws, a.by);
  const { data: t } = await insertThread(db, { workspace_id: ws, title: `Autopilot · ${day}`, created_by: a.by, project_id: project, kind: "autopilot", brand_id: brandId });
  const thread = (t as { id: string } | null)?.id ?? null;
  const publish = a.stop === "draft" && a.after !== "keep" ? { publish_after: a.after } : {};
  const started: string[] = [];
  const failed: string[] = [];
  for (const p of picks) {
    try {
      const { data } = await db.from("calendar_items").select("id, site_id, keyword, status, extra").eq("id", p.item_id).maybeSingle();
      if (!data) continue;
      await outline(db, ws, a.by, data as Item, null, a.stop === "outline", { ...publish, ...(thread ? { autopilot_thread: thread } : {}) });
      if (thread) await linkPiece(db, ws, thread, p.item_id, a.by);
      started.push(p.keyword);
    } catch (e) {
      failed.push(`${p.keyword}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const brand = brandId ? ((await db.from("brands").select("name").eq("id", brandId).maybeSingle()).data as { name: string } | null)?.name : null;
  const what = a.stop === "outline" ? "the outline, for your review" : a.after === "live" ? "the outline and the draft, then publishing it on its Calendar date" : a.after === "draft" ? "the outline and the draft, then sending it to your site as a draft" : "the outline, then the draft";
  const text = blocked
    ? `Zippie's Autopilot didn't run today: ${blocked}`
    : !picks.length
      ? `Zippie's Autopilot found nothing left to write on ${brand ?? "the"} Calendar today. Build or refresh the plan in Calendar.`
      : [`Zippie's Autopilot started ${started.length === 1 ? "1 piece" : `${started.length} pieces`} for ${brand ?? "your brand"} today, writing ${what}:`, ...started.map((k) => `- **${k}**`), ...(failed.length ? ["", "These didn't start:", ...failed.map((f) => `- ${f}`)] : []), "", "Zippie adds a line here as each one is done. Ask how they're going any time."].join("\n");
  const best = brandId && !blocked ? await bestLine(db, brandId).catch(() => null) : null;
  const full = best ? `${text}\n\n${best}` : text;
  if (thread) await db.from("ask_messages").insert({ thread_id: thread, workspace_id: ws, role: "assistant", content: full, text: full });
}

/** "Your best post lately: …", from Analytics' before-and-after results, when Google is connected and one has clicks. */
async function bestLine(db: SupabaseClient, brandId: string): Promise<string | null> {
  const { googleFor, articleResults, bestResult } = await import("./seoAnalyticsServer");
  const g = await googleFor(db, brandId);
  if (!g?.conn) return null;
  const best = bestResult(await articleResults(db, brandId, g.state, { limit: 20 }));
  const r = best?.result;
  if (!best || !r) return null;
  const signups = r.conversions.after ? ` and ${r.conversions.after} sign-up${r.conversions.after === 1 ? "" : "s"}` : "";
  const was = r.clicks.change !== null ? ` (${r.clicks.change >= 0 ? "+" : ""}${Math.round(r.clicks.change * 100)}% on the ${best.days} days before)` : "";
  return `Your best post lately: **${best.keyword}** brought ${r.clicks.after} clicks${signups} in the ${best.days} days since it ${best.event === "refreshed" ? "was refreshed" : "went live"}${was}.`;
}
