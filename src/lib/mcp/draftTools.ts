import "server-only";
import type { Brand } from "../db";
import { brandVoiceText, DraftError, getBrief, getDraft, listDrafts, publishDraft, saveDraft, scoreOf, type DraftScope, type DraftSummary } from "../drafts";
import { requireTrack } from "../entitlements";
import { TASK_COST } from "../plans";
import { addVisuals } from "../visuals/add";
import { visualsOf } from "../visuals/server";
import { brandTasks } from "./brandUsage";
import { planError, textResult, ToolError, type ToolResult } from "./protocol";
import type { Ctx, Tool } from "./tools";

// Drafts from the person's own AI (docs/drafts-api.md): read a piece's brief and the brand's voice, write anywhere,
// push the draft to Drafts, score it against the house style and the brief, fix it, and publish it. Every tool takes
// the brand first, so a brand key only ever reaches its own brand's drafts (tests/brandKeys.test.ts).

type PickBrand = (ctx: Ctx, arg: unknown) => Promise<Brand>;

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const brandArg = { type: "string", description: "The brand's name, domain or id. Optional when the workspace has one brand, or when you pass a draft id." };
const draftArg = { type: "string", description: "The draft's id, or the external_id you gave it. list_drafts shows both." };
const markdownArg = { type: "string", description: "The whole draft in Markdown: one # H1, ## H2 sections, lists, tables, links and images. Front matter (title, keyword, description, slug between --- lines) is read too." };

/** A brand key's answers never link to the app (whiteLabel.ts). */
const shown = (ctx: Ctx, d: DraftSummary) => (ctx.brandId ? { ...d, app_url: undefined } : d);

/** Writing drafts is part of SEO Research. */
async function needSeo(ctx: Ctx) {
  const locked = await requireTrack(ctx.ws, "seo");
  if (locked) throw await planError(locked, "locked");
}

/** How the draft's visuals stand (visuals/server.ts). A draft no run has touched, or a server without runs yet, has none. */
const visualsFor = async (ctx: Ctx, docId: string) => {
  try {
    return await visualsOf(ctx.db, docId);
  } catch {
    return { status: "none" as const };
  }
};

/** The service's errors as tool errors, so the person sees the message. */
async function run<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof DraftError) throw new ToolError(e.message);
    throw e;
  }
}

export function draftTools(pickBrand: PickBrand): Tool[] {
  /** The brand named, or the only one. A draft id alone is enough with a workspace key: the draft says its brand. */
  const scope = async (ctx: Ctx, args: Record<string, unknown>, draftGiven = false): Promise<{ s: DraftScope; brand: Brand | null }> => {
    if (!args.brand && draftGiven && !ctx.brandId) return { s: { db: ctx.db, ws: ctx.ws, brandId: null }, brand: null };
    const brand = await pickBrand(ctx, args.brand);
    return { s: { db: ctx.db, ws: ctx.ws, brandId: brand.id }, brand };
  };
  const meta = (args: Record<string, unknown>) => ({ metaTitle: str(args.meta_title, 300), description: str(args.meta_description, 400), slug: str(args.slug, 120) });

  return [
    {
      name: "get_brand_voice",
      title: "Brand voice",
      description: "How the brand writes. For a brand that writes from sample articles, the articles themselves: write the way they're written. For the rest, its tone, words, reader, persona, guidelines, house rules and a sample. Read this before you write a draft.",
      inputSchema: { type: "object", properties: { brand: brandArg } },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(ctx, args) {
        const { s, brand } = await scope(ctx, args);
        const text = await run(() => brandVoiceText(s, brand!));
        return { content: [{ type: "text", text }], structuredContent: { brand: { name: brand!.name, domain: brand!.domain }, voice: text } } satisfies ToolResult;
      },
    },
    {
      name: "get_brief",
      title: "Content brief",
      description:
        "The brief for a Content Plan piece: H1 and title options, meta description, slug, word target, reader, angle, the outline with points per section, names and terms to use, FAQs, internal links, the call to action and the sources the research read. Give a draft id, a piece id from get_content_plan, or the keyword.",
      inputSchema: {
        type: "object",
        properties: {
          brand: brandArg,
          keyword: { type: "string", description: "The piece's keyword on the Content Plan." },
          item_id: { type: "string", description: "The piece's id from get_content_plan." },
          draft: { type: "string", description: "A draft's id or external_id: its piece's brief." },
        },
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(ctx, args) {
        const { s, brand } = await scope(ctx, args, Boolean(args.draft || args.item_id));
        const b = await run(() => getBrief(s, { draft: str(args.draft), itemId: str(args.item_id, 60), keyword: str(args.keyword, 200), brandId: brand?.id ?? null }));
        if (!b.markdown) return textResult({ item_id: b.item_id, keyword: b.keyword, title: b.title, brief: null }, `"${b.keyword}" has no brief yet. Its working title is "${b.title}". Write from the keyword, the brand voice and your own research, or make a brief in Drafts first.`);
        return { content: [{ type: "text", text: b.markdown }], structuredContent: { item_id: b.item_id, keyword: b.keyword, brief: b.markdown } };
      },
    },
    {
      name: "list_drafts",
      title: "List drafts",
      description: "The brand's drafts, newest change first: id, title, keyword, status (Draft, Ready, CMS draft or Published), words, where it came from and its external_id.",
      inputSchema: {
        type: "object",
        properties: {
          brand: brandArg,
          limit: { type: "number", description: "How many. Default 25, max 100.", minimum: 1, maximum: 100 },
          since: { type: "string", description: "Only drafts changed after this time (ISO 8601)." },
          source: { type: "string", enum: ["mcp", "api", "upload", "gdoc", "drive", "url"], description: "Only drafts from here." },
        },
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(ctx, args) {
        const { s, brand } = await scope(ctx, args);
        const since = str(args.since, 40);
        const drafts = await run(() => listDrafts(s, { brandId: brand!.id, limit: Number(args.limit) || 25, since: since && !Number.isNaN(Date.parse(since)) ? new Date(since).toISOString() : null, source: str(args.source, 10) || null }));
        return textResult({ brand: { name: brand!.name, domain: brand!.domain }, drafts: drafts.map((d) => shown(ctx, d)) }, `${drafts.length} draft${drafts.length === 1 ? "" : "s"}.`);
      },
    },
    {
      name: "get_draft",
      title: "Read a draft",
      description: "One draft's text as Markdown (or HTML), with its title, keyword, status and meta title, description and slug, and how its visuals stand (add_visuals): none, running, done or failed, with how many went in and how many notes were left.",
      inputSchema: { type: "object", properties: { brand: brandArg, draft: draftArg, format: { type: "string", enum: ["markdown", "html", "both"], description: "Default markdown." } }, required: ["draft"] },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(ctx, args) {
        const { s } = await scope(ctx, args, true);
        const format = (["markdown", "html", "both"] as const).find((f) => f === args.format) ?? "markdown";
        const d = await run(() => getDraft(s, str(args.draft), format));
        return textResult({ ...(shown(ctx, d) as unknown as Record<string, unknown>), visuals: await visualsFor(ctx, d.id) });
      },
    },
    {
      name: "create_draft",
      title: "Push a new draft",
      description:
        "Add a draft you wrote to the brand's Drafts, in Markdown. It's tied to the keyword's Content Plan piece (made if needed), opens in the editor, and can be scored and published. Give an external_id (like a file path) so pushing again updates the same draft. Read get_brand_voice and get_brief first.",
      inputSchema: {
        type: "object",
        properties: {
          brand: brandArg,
          title: { type: "string", description: "The H1. Defaults to the Markdown's # heading." },
          markdown: markdownArg,
          keyword: { type: "string", description: "The search the piece targets. Defaults to the title." },
          external_id: { type: "string", description: "Your own id for it: a file path, a doc id. The same id again updates this draft." },
          meta_title: { type: "string", description: "The title for search results." },
          meta_description: { type: "string", description: "The description for search results." },
          slug: { type: "string", description: "The URL slug." },
        },
        required: ["markdown"],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async run(ctx, args) {
        const { s, brand } = await scope(ctx, args);
        await needSeo(ctx);
        if (!str(args.markdown, 10)) throw new ToolError("Send the draft as markdown.");
        const r = await run(() =>
          saveDraft(s, { brandId: brand!.id, title: str(args.title), markdown: String(args.markdown), keyword: str(args.keyword, 200), externalId: str(args.external_id), meta: meta(args), source: "mcp" }),
        );
        return textResult({ ...shown(ctx, r.draft), created: r.created }, `${r.created ? "Added" : "Updated"} "${r.draft.title}" (${r.draft.words} words). Run score_draft to check it.`);
      },
    },
    {
      name: "update_draft",
      title: "Update a draft",
      description: "Replace a draft's text with new Markdown, or change its title or meta. The old text is kept in the draft's version history, so a person can bring it back.",
      inputSchema: {
        type: "object",
        properties: {
          brand: brandArg,
          draft: draftArg,
          markdown: markdownArg,
          title: { type: "string", description: "A new H1." },
          meta_title: { type: "string", description: "The title for search results." },
          meta_description: { type: "string", description: "The description for search results." },
          slug: { type: "string", description: "The URL slug." },
        },
        required: ["draft"],
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      async run(ctx, args) {
        const { s } = await scope(ctx, args, true);
        await needSeo(ctx);
        const md = typeof args.markdown === "string" && args.markdown.trim() ? args.markdown : null;
        const m = meta(args);
        if (!md && !str(args.title) && !m.metaTitle && !m.description && !m.slug) throw new ToolError("Send new markdown, a title or meta to change.");
        const r = await run(() => saveDraft(s, { ref: str(args.draft), markdown: md, title: str(args.title), meta: m, source: "mcp" }));
        return textResult(shown(ctx, r.draft) as unknown as Record<string, unknown>, `Updated "${r.draft.title}" (${r.draft.words} words).`);
      },
    },
    {
      name: "score_draft",
      title: "Score a draft",
      description: "Check a draft: a 0 to 100 score, words against the brief's target, the brief's sections and terms it covers or misses, house style problems with the words that tripped them, and what to fix first. Fix them and call update_draft.",
      inputSchema: { type: "object", properties: { brand: brandArg, draft: draftArg }, required: ["draft"] },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(ctx, args) {
        const { s } = await scope(ctx, args, true);
        const r = await run(() => scoreOf(s, str(args.draft)));
        return textResult({ draft: shown(ctx, r.draft), ...r.score }, `Score ${r.score.score}/100.${r.score.fixes.length ? ` Fix first: ${r.score.fixes[0]}` : ""}`);
      },
    },
    {
      name: "add_visuals",
      title: "Add visuals",
      description: `Add screenshots, charts and diagrams to a draft where they help the reader, and a featured image when it has none. Runs in the background for a few minutes and only fills parts that have no visual yet; the old text is kept in the draft's version history. get_draft shows how the visuals stand. Uses ${TASK_COST.visuals} tasks, and none when visuals are already going in.`,
      inputSchema: { type: "object", properties: { brand: brandArg, draft: draftArg }, required: ["draft"] },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      tasks: TASK_COST.visuals,
      async run(ctx, args) {
        const { s } = await scope(ctx, args, true);
        await needSeo(ctx);
        const d = await run(() => getDraft(s, str(args.draft)));
        const out = await addVisuals(ctx.db, { workspaceId: ctx.ws, docId: d.id });
        if ("refused" in out) throw await planError(out.refused);
        if (!out.ok) throw new ToolError(out.error);
        // The tasks were taken only for a new run (a run already going gave them back): a partner's report counts them.
        if (out.started) brandTasks(ctx, TASK_COST.visuals);
        const said = out.started ? "The visuals go in over the next few minutes." : "Visuals are already going in, so nothing new started.";
        return textResult({ draft: { id: d.id, title: d.title }, run_id: out.runId, started: out.started }, `"${d.title}": ${said} Call get_draft to see when they're done.`);
      },
    },
    {
      name: "publish_draft",
      title: "Publish a draft",
      description: "Send a draft to the brand's connected website: as a draft there (the default), or live. Live goes out on the piece's Calendar date when that's still ahead. Confirm with the person first, and only publish live when they ask.",
      inputSchema: { type: "object", properties: { brand: brandArg, draft: draftArg, live: { type: "boolean", description: "true publishes it live. Default false: a draft on the site." } }, required: ["draft"] },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
      async run(ctx, args) {
        const { s } = await scope(ctx, args, true);
        await needSeo(ctx);
        const r = await run(() => publishDraft(s, str(args.draft), args.live === true));
        return textResult({ draft: shown(ctx, r.draft), result: r.result }, `"${r.draft.title}": ${r.result}.`);
      },
    },
  ];
}
