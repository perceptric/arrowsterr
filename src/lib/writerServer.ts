import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startArticleResearch } from "./articleResearchServer";
import { loadBrandContext } from "./brandContext";
import { brandOfPage } from "./brandKnowledge";
import { askClaude, askJson, claudeModel } from "./claude";
import { enqueue, finish, retry, type Job } from "./jobs";
import { NOTES_SCHEMA } from "./articleNotes";
import { allSuggestions } from "./kwReport";
import { publishAfterDraft } from "./writerPublish";
import { drive, profileText, WRITER_ROUNDS, promptsFor, runBrief, toPack, type AiView, type ResearchRows, type BriefDeps, type BriefRow, type BriefStore, type Outcome, type ResearchPack, type WriterContext } from "./writerBrief";
import { latestAnswersFor, listRuns, type Profile } from "./db";
import { FLOW_SCHEMA, GAIN_SCHEMA } from "./writerFlow";
import { chainDraft, CHECK_SCHEMA, requestDraft, runDraft, SECTION_SCHEMA, type DraftAsk, type DraftDeps, type DraftRow, type DraftStore, type QuotaStore, type ChainStore } from "./writerDraft";
import { MODULE_SCHEMA } from "./writerModules";
import { ensureBrandSetup } from "./brandSetupServer";
import { entitlement, take } from "./entitlements";
import { draftQuota, periodOf } from "./plans";
import { DEFAULT_SAMPLE } from "./houseRules";
import { pageText } from "./pageText";
import { safeFetch } from "./safeFetch";
import { POLISH_SCHEMA, POLISH_SYSTEM } from "./writerPolish";
import { REVIEW_SCHEMA, STYLE_SYSTEM } from "./writerStyle";
import { REWORD_SCHEMA } from "./writerSamples";
import { samplesFor } from "./styleSamplesServer";
import { draftImages } from "./writerImagesServer";
import { visualAgentOn } from "./aiSettings";
import { cleanSettings, knowledgeBlock, type WriterSettings } from "./writerSettings";

// The database and paid calls behind the Agentic Writer (writerBrief.ts, writerDraft.ts) and its two jobs:
// writer_brief (waits for the article research, then writes the brief) and writer_draft (sections, check, modules, doc).

/** The model every writer call uses. Sonnet 5.5 unless WRITER_MODEL says otherwise. */
export const writerModel = () => process.env.WRITER_MODEL?.trim() || claudeModel();
/**
 * The judge: a stronger model than the writer for the calls that grade the draft (the style review, the fact check
 * and the information gain check). Opus 5.5 unless JUDGE_MODEL says otherwise. Opus 5.5 and Sonnet 5.5 refuse a
 * temperature, so the judge's steadiness comes from effort "high" and a JSON schema.
 */
export const judgeModel = () => process.env.JUDGE_MODEL?.trim() || "claude-opus-5-5";
const ARTICLE_TOKENS = 16_000; // the longest article written in one go (MAX_ONE_GO), and room to think
const judge = () => ({ model: judgeModel(), effort: "high" as const });

const must = <T>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};
const stamp = () => new Date().toISOString();

/**
 * Keep the Editorial Calendar's status in step with the writer: a finished outline (the draft starts right after it)
 * or a finished draft moves a planned piece to Writing. Never moves a piece back, and never past Writing on its own.
 */
async function advanceItem(db: SupabaseClient, table: "writer_briefs" | "writer_drafts", id: string) {
  const row = must(await db.from(table).select("item_id").eq("id", id).maybeSingle()) as { item_id: string } | null;
  if (!row) return;
  await db.from("calendar_items").update({ status: "writing" }).eq("id", row.item_id).in("status", ["planned", "brief"]);
}

// ─────────────── stores ───────────────
export function briefStore(db: SupabaseClient): BriefStore {
  return {
    brief: async (id) => must(await db.from("writer_briefs").select("*").eq("id", id).maybeSingle()) as BriefRow | null,
    update: async (id, patch) => {
      must(await db.from("writer_briefs").update({ ...patch, updated_at: stamp() }).eq("id", id));
      if (patch.status === "ready") await advanceItem(db, "writer_briefs", id);
    },
  };
}

export function draftStore(db: SupabaseClient): DraftStore {
  return {
    draft: async (id) => must(await db.from("writer_drafts").select("*").eq("id", id).maybeSingle()) as DraftRow | null,
    brief: briefStore(db).brief,
    update: async (id, patch) => {
      must(await db.from("writer_drafts").update({ ...patch, updated_at: stamp() }).eq("id", id));
      if (patch.status === "ready") await advanceItem(db, "writer_drafts", id);
    },
    async saveDoc(d, doc, at) {
      type DocRow = { id: string; meta: Record<string, unknown> | null; title: string; content: Record<string, unknown> | null; words: number };
      const cols = "id, meta, title, content, words";
      let mine: DocRow | null = null;
      if (d.doc_id) mine = must(await db.from("docs").select(cols).eq("id", d.doc_id).maybeSingle()) as DocRow | null;
      if (!mine) {
        // A topic has one doc. One this draft made before a crash is reused; an older hand-made one keeps its text
        // and steps aside, so the draft never writes over it.
        const there = must(await db.from("docs").select(cols).eq("calendar_item_id", d.item_id).maybeSingle()) as DocRow | null;
        if (there?.meta?.writer_draft_id === d.id) mine = there;
        else if (there) must(await db.from("docs").update({ calendar_item_id: null }).eq("id", there.id));
      }
      // A person's own meta wins over the draft's, except the FAQ schema the draft made itself: it follows the new FAQ.
      const old = mine?.meta ?? {};
      const schema = doc.meta.schema && (!old.schema || old.schemaAuto) ? { schema: doc.meta.schema, schemaAuto: true } : {};
      const meta = { ...doc.meta, ...old, ...schema, status: "ready", writer_draft_id: d.id };
      const row = { title: doc.title, content: doc.content, words: doc.words, meta, updated_at: at };
      if (mine) {
        // The old text is saved first (053_library_review.sql), so a regenerate can always be undone by hand.
        if (mine.content && Object.keys(mine.content).length)
          await db.from("doc_versions").insert({ workspace_id: d.workspace_id, doc_id: mine.id, title: mine.title, content: mine.content, words: mine.words, reason: "regenerate", created_by: null });
        must(await db.from("docs").update(row).eq("id", mine.id));
        return mine.id;
      }
      const made = must(await db.from("docs").insert({ ...row, workspace_id: d.workspace_id, site_id: d.site_id, calendar_item_id: d.item_id, created_by: null }).select("id").single()) as { id: string };
      return made.id;
    },
  };
}

export function quotaStore(db: SupabaseClient): QuotaStore {
  return {
    draftFor: async (itemId) => must(await db.from("writer_drafts").select("id, status, doc_id, ready_at, version").eq("item_id", itemId).maybeSingle()),
    async editedByHand(d) {
      if (!d.doc_id || !d.ready_at) return false;
      const doc = must(await db.from("docs").select("updated_at").eq("id", d.doc_id).maybeSingle()) as { updated_at: string } | null;
      return Boolean(doc && Date.parse(doc.updated_at) > Date.parse(d.ready_at) + 1000);
    },
    async take(row, limit, scope = "brand") {
      const args = { p_workspace: row.workspace_id, p_brand: row.brand_id, p_site: row.site_id, p_item: row.item_id, p_brief: row.brief_id, p_period: row.period, p_limit: limit, p_user: row.created_by };
      let res = await db.rpc("writer_take_draft", { ...args, p_scope: scope });
      // Before 088_writer_workspace_quota.sql: the old function counts per brand.
      if (res.error && /writer_take_draft|p_scope/.test(res.error.message)) res = await db.rpc("writer_take_draft", args);
      const rows = must(res) as { draft_id: string | null; outcome: "created" | "exists" | "full" }[] | null;
      const r = rows?.[0];
      return { outcome: r?.outcome ?? "full", id: r?.draft_id ?? null };
    },
    async pay(workspaceId, tasks) {
      const t = await take(workspaceId, "tasks", tasks, { refundIfFree: false });
      if (t.ok) return { ok: true as const, giveBack: t.giveBack };
      const body = (await t.response.json().catch(() => ({}))) as { error?: string };
      return { ok: false as const, error: body.error ?? `A new article takes ${tasks} tasks. Buy a task pack to keep going.` };
    },
    async regenerate(id, patch) {
      const cur = must(await db.from("writer_drafts").select("version").eq("id", id).single()) as { version: number };
      const version = cur.version + 1;
      must(
        await db
          .from("writer_drafts")
          .update({ ...patch, version, status: "generating", step: "sections", sections: [], styled: null, checked: null, check_at: null, images: null, modules: [], error: null, started_at: stamp(), updated_at: stamp() })
          .eq("id", id)
          .eq("version", cur.version),
      );
      return version;
    },
  };
}

// ─────────────── the research and the brand ───────────────
/** What the research saved for a run: the pages read, People Also Ask, AI Overview and the AI answers. */
export async function loadResearch(db: SupabaseClient, runId: string): Promise<ResearchPack> {
  const [run, pages, answers] = await Promise.all([
    db.from("article_runs").select("keyword, paa, ai_overview").eq("id", runId).maybeSingle(),
    db.from("article_pages").select("url, final_url, title, source, position, word_count, headings, body").eq("run_id", runId).eq("status", "done").order("position", { ascending: true, nullsFirst: false }),
    db.from("article_ai_answers").select("engine, answer, cited").eq("run_id", runId),
  ]);
  const r = must(run) as ResearchRows["run"] | null;
  if (!r) throw new Error("The research for this topic was deleted.");
  return toPack({ run: r, pages: (must(pages) ?? []) as ResearchRows["pages"], answers: (must(answers) ?? []) as ResearchRows["answers"] });
}

/**
 * The brand, its voice, kit and guidelines, its profile as brand facts, its sitemap for internal links and, with a
 * keyword, what AI answers say about the topic today for the brand's tracked prompts.
 */
export async function loadWriterContext(db: SupabaseClient, siteId: string, brandId: string | null, keyword?: string): Promise<WriterContext> {
  const site = must(await db.from("sites").select("name, domain, brand_id, pages, profile").eq("id", siteId).maybeSingle()) as { name: string; domain: string; brand_id: string | null; pages: { url: string }[] | null; profile: Profile | null } | null;
  if (!site) throw new Error("This topic's website was deleted.");
  const id = brandId ?? site.brand_id;
  const brand = id ? ((must(await db.from("brands").select("name, domain, prompts, profile").eq("id", id).maybeSingle()) as { name: string; domain: string; prompts: string[] | null; profile: Profile | null } | null) ?? null) : null;
  const ctx = id ? await loadBrandContext(db, id) : { voice: null, kit: null, guidelines: null, sample: DEFAULT_SAMPLE };
  const name = brand?.name || site.name;
  const ai = id && keyword ? await loadAiView(db, id, name, brand?.prompts ?? [], keyword).catch(() => null) : null;
  const { settings, knowledge } = id ? await loadWriterSettings(db, id) : { settings: null, knowledge: "" };
  return {
    brand: { name, domain: (brand?.domain || site.domain).replace(/^https?:\/\//, "").replace(/\/.*$/, "") },
    ...ctx,
    sitemap: (Array.isArray(site.pages) ? site.pages : []).map((p) => p?.url).filter((u): u is string => typeof u === "string").slice(0, 400),
    profile: profileText({ ...(brand?.profile ?? {}), ...(site.profile ?? {}) }) || undefined,
    ai,
    settings,
    knowledge: knowledge || undefined,
    ...(id && settings?.samples ? { samples: await samplesFor(db, id) } : {}),
  };
}

/**
 * The brand's Writer settings (115_writer_settings.sql) and the workspace Knowledge pages it reads. Before 115 runs,
 * or with no row, the settings are null and the defaults apply. Personal pages are never read: they belong to one
 * person, and the writer works for the whole team. Nor are pages read from another brand's site.
 */
export async function loadWriterSettings(db: SupabaseClient, brandId: string): Promise<{ settings: WriterSettings | null; knowledge: string }> {
  const brand = (await db.from("brands").select("workspace_id").eq("id", brandId).maybeSingle()).data as { workspace_id: string } | null;
  if (!brand) return { settings: null, knowledge: "" };
  const [row, pages, brands] = await Promise.all([
    db.from("writer_settings").select("settings").eq("brand_id", brandId).maybeSingle(),
    db.from("ask_knowledge").select("id, name, kind, source, content, scope, project_id").eq("workspace_id", brand.workspace_id).order("created_at").limit(60),
    db.from("brands").select("id, domain").eq("workspace_id", brand.workspace_id),
  ]);
  const settings = row.error || !row.data ? null : cleanSettings((row.data as { settings: unknown }).settings);
  const shared = ((pages.error ? [] : pages.data) as { id: string; name: string; kind: string; source: string; content: string; scope?: string; project_id: string | null }[]).filter(
    (p) => (p.scope ?? "workspace") === "workspace" && !p.project_id && [null, brandId].includes(brandOfPage(p, brands.data ?? [])),
  );
  return { settings, knowledge: knowledgeBlock(shared, settings) };
}

/** What AI answers said in the last 60 days for the brand's prompts on this topic, and the pages they cited most. */
async function loadAiView(db: SupabaseClient, brandId: string, brand: string, prompts: string[], keyword: string): Promise<AiView | null> {
  const picked = promptsFor(prompts, keyword);
  if (!picked.length) return null;
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const [answers, runs] = await Promise.all([latestAnswersFor(db, brandId, picked, since), listRuns(db, brandId, 30)]);
  const seen = new Set<string>();
  const latest = answers.filter((a) => a.text && !seen.has(`${a.prompt}|${a.engine}`) && seen.add(`${a.prompt}|${a.engine}`)).slice(0, 6);
  const count = new Map<string, number>();
  for (const r of runs) for (const c of r.chats ?? []) if (picked.includes(c.prompt)) for (const src of c.sources ?? []) count.set(src.url, (count.get(src.url) ?? 0) + 1);
  const cited = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([url, n]) => ({ url, n }));
  const named = (t: string) => t.toLowerCase().includes(brand.toLowerCase());
  return latest.length || cited.length ? { answers: latest.map((a) => ({ engine: a.engine, prompt: a.prompt, text: a.text, named: named(a.text) })), cited } : null;
}

// ─────────────── paid calls ───────────────
const briefDeps = (db: SupabaseClient): BriefDeps => ({
  startResearch: async (b) => (await startArticleResearch(db, { workspaceId: b.workspace_id, itemId: b.item_id })).runId,
  runStatus: async (runId) => must(await db.from("article_runs").select("status, error").eq("id", runId).maybeSingle()),
  research: (runId) => loadResearch(db, runId),
  async context(b) {
    // The brand's kit, guidelines and voice are filled in the first time they're needed (brandSetupServer.ts).
    await ensureBrandSetup(db, b.brand_id);
    // The piece's funnel stage rides along: a BOFU brief is a listicle (listicle.ts).
    const [ctx, item] = await Promise.all([loadWriterContext(db, b.site_id, b.brand_id, b.keyword), db.from("calendar_items").select("stage").eq("id", b.item_id).maybeSingle()]);
    return { ...ctx, stage: ((item.data as { stage?: WriterContext["stage"] } | null)?.stage ?? null) };
  },
  write: (prefix, prompt, schema) => askJson(prompt, schema, { prefix, model: writerModel(), maxTokens: 20000 }),
  // Draft and Write, Phase 1: the fact notes the writer reads, each quoting its page word for word.
  notes: (prefix, prompt) => askJson(prompt, NOTES_SCHEMA, { prefix, model: writerModel(), maxTokens: 8000 }),
  readPage: readExample,
  // The same question list as Research › Keywords › Questions, cached 30 days. The research is United States only.
  searches: async (keyword) => (await allSuggestions(keyword, "United States", true, { total: 0 })).rows.slice(0, 150).map((r) => ({ keyword: r.keyword, volume: r.volume })),
  model: writerModel(),
});

/** A featured example's own page, read plainly (private addresses are refused by safeFetch). */
async function readExample(url: string): Promise<{ title: string; text: string; ok: boolean; error?: string }> {
  const r = await safeFetch(url, { timeout: 15_000, maxBytes: 2_000_000 });
  if (!r.ok) return { title: "", text: "", ok: false, error: r.error ?? `It answered ${r.status}.` };
  const { title, text, words } = pageText(r.body, 4000);
  return words < 40 ? { title, text: "", ok: false, error: "Too little text on the page." } : { title, text, ok: true };
}

const draftDeps = (db: SupabaseClient): DraftDeps => ({
  async context(d, b) {
    if (!b.research_run_id) throw new Error("The brief behind this draft has no research.");
    await ensureBrandSetup(db, d.brand_id);
    const [ctx, pack] = await Promise.all([loadWriterContext(db, d.site_id, d.brand_id, b.keyword), loadResearch(db, b.research_run_id)]);
    return { ctx, pack };
  },
  writeSection: (prefix, prompt) => askJson(prompt, SECTION_SCHEMA, { prefix, model: writerModel(), maxTokens: 4000 }),
  // A brand that writes from sample articles: the whole article in one go (writerSamples.ts).
  async writeArticle(prefix, prompt) {
    const { text, cut } = await askClaude(prompt, { prefix, model: writerModel(), maxTokens: ARTICLE_TOKENS });
    if (cut) throw new Error("The article ran out of room before it ended.");
    return text;
  },
  reword: (prefix, prompt) => askJson(prompt, REWORD_SCHEMA, { prefix, model: writerModel(), maxTokens: 4000 }),
  // The whole-draft pass for flow and repeats, right after the sections (writerFlow.ts).
  flow: (prefix, prompt) => askJson(prompt, FLOW_SCHEMA, { prefix, model: writerModel(), maxTokens: 6000 }),
  // The judge's calls. Opus 5.5 always thinks, so they get room for it.
  check: (prefix, prompt) => askJson(prompt, CHECK_SCHEMA, { prefix, ...judge(), maxTokens: 16000 }),
  gain: (prefix, prompt) => askJson(prompt, GAIN_SCHEMA, { prefix, ...judge(), maxTokens: 12000 }),
  // The writing skills are the cached system prompt, shared by every article's review and fixes.
  // A brand with its own Writer settings sends its own system prompt (writerSettings.ts); it's cached the same way.
  styleReview: (prefix, prompt, system) => askJson(prompt, REVIEW_SCHEMA, { system: system ?? STYLE_SYSTEM, prefix, ...judge(), maxTokens: 16000 }),
  styleFix: (prefix, prompt, system) => askJson(prompt, SECTION_SCHEMA, { system: system ?? STYLE_SYSTEM, prefix, model: writerModel(), maxTokens: 5000 }),
  // The polish pass: five more writing skills as their own cached system prompt (writerPolish.ts).
  polish: (prefix, prompt, system) => askJson(prompt, POLISH_SCHEMA, { system: system ?? POLISH_SYSTEM, prefix, model: writerModel(), maxTokens: 8000 }),
  buildModule: (prefix, prompt) => askJson(prompt, MODULE_SCHEMA, { prefix, model: writerModel(), maxTokens: 12000 }),
  // The picker and the calculator: a small spec, built into the block by code (interactiveTemplates.ts).
  spec: (prefix, prompt, schema) => askJson(prompt, schema, { prefix, model: writerModel(), maxTokens: 3000 }),
  // Screenshots and branded images, made by the worker (writerImagesServer.ts, 057_writer_images.sql).
  images: draftImages(db, writerModel()),
  visuals: draftVisuals(db),
  model: writerModel(),
});

/**
 * With ai_settings.visualAgent on, the visual agent on the draft's saved doc, at no extra tasks. Loaded when used, as
 * visuals/server.ts reads writerModel from here. A server error fails the turn, so the job runs it again (the steps
 * before are saved); an article the run can't use (deleted, or no text) is left as written.
 */
export const draftVisuals = (db: SupabaseClient): NonNullable<DraftDeps["visuals"]> => ({
  on: (workspaceId) => visualAgentOn(db, workspaceId),
  async start(p) {
    const { startVisuals, StartError } = await import("./visuals/server");
    try {
      await startVisuals(db, p);
    } catch (e) {
      if (!(e instanceof StartError)) throw e;
      console.error("Visual agent: the run after the draft didn't start:", e.message);
    }
  },
});

// ─────────────── the queue ───────────────
/** Make sure a brief or draft has a live job for its version. A job that died is woken up again. */
async function queue(db: SupabaseClient, kind: "writer_brief" | "writer_draft", payload: { id: string; version: number }, workspaceId: string) {
  const key = `${kind}:${payload.id}:${payload.version}`;
  const made = await enqueue(kind, payload, { workspaceId, key, maxAttempts: 4 });
  if (made !== null) return;
  await db.from("jobs").update({ status: "queued", attempts: 0, run_at: stamp(), finished_at: null, last_error: null }).eq("key", key).in("status", ["dead", "done"]);
}

/**
 * Generate Brief, or Regenerate it with a note. The topic's research is started (or reused) by the job.
 * An approved brief is locked; a brief being written is left alone.
 */
export async function startBrief(
  db: SupabaseClient,
  opts: { workspaceId: string; item: { id: string; site_id: string; keyword: string }; userId: string | null; note?: string | null },
): Promise<{ ok: true; briefId: string } | { ok: false; status: number; error: string }> {
  const have = must(await db.from("writer_briefs").select("id, status, version").eq("item_id", opts.item.id).maybeSingle()) as { id: string; status: string; version: number } | null;
  if (have?.status === "approved") return { ok: false, status: 409, error: "This piece already has an outline. Write the draft instead." };
  if (have?.status === "generating") {
    await queue(db, "writer_brief", { id: have.id, version: have.version }, opts.workspaceId);
    return { ok: true, briefId: have.id };
  }
  const note = opts.note?.trim().slice(0, 300) || null;
  if (have) {
    const version = have.version + 1;
    // The research stays: a regenerated brief never pays for it again.
    must(await db.from("writer_briefs").update({ status: "generating", step: "research", version, note, error: null, updated_at: stamp() }).eq("id", have.id).eq("version", have.version));
    await queue(db, "writer_brief", { id: have.id, version }, opts.workspaceId);
    return { ok: true, briefId: have.id };
  }
  const site = must(await db.from("sites").select("brand_id").eq("id", opts.item.site_id).maybeSingle()) as { brand_id: string | null } | null;
  const { data, error } = await db
    .from("writer_briefs")
    .insert({ workspace_id: opts.workspaceId, brand_id: site?.brand_id ?? null, site_id: opts.item.site_id, item_id: opts.item.id, keyword: opts.item.keyword, note, created_by: opts.userId })
    .select("id")
    .single();
  if (error?.code === "23505") return startBrief(db, opts); // two clicks at once: use the one that won
  const made = must({ data, error }) as { id: string };
  await queue(db, "writer_brief", { id: made.id, version: 1 }, opts.workspaceId);
  return { ok: true, briefId: made.id };
}

/** Generate Draft or Regenerate it, counted against the brand's month (see requestDraft). */
export async function startDraft(db: SupabaseClient, ask: DraftAsk) {
  const out = await requestDraft(quotaStore(db), ask);
  if (out.ok) await queue(db, "writer_draft", { id: out.draftId, version: out.version }, ask.brief.workspace_id);
  return out;
}

// ─────────────── the jobs ───────────────
const Q = { finish, retry: (id: number, why: string, seconds: number, opts: { count: boolean; payload?: Record<string, unknown> }) => retry(id, why, seconds, opts) };
const payloadOf = (job: Job) => job.payload as { id?: string; version?: number };

/** The outline-to-draft step's database side (chainDraft in writerDraft.ts). */
function chainStore(db: SupabaseClient): ChainStore {
  return {
    brief: async (id) => must(await db.from("writer_briefs").select("*").eq("id", id).maybeSingle()) as (BriefRow & { created_by: string | null }) | null,
    async approve(id) {
      const rows = must(await db.from("writer_briefs").update({ status: "approved", approved_at: stamp(), error: null, updated_at: stamp() }).eq("id", id).eq("status", "ready").select("id")) as { id: string }[] | null;
      return Boolean(rows?.length);
    },
    note: async (id, error) => void must(await db.from("writer_briefs").update({ error: error.slice(0, 1000), updated_at: stamp() }).eq("id", id)),
    queue: async (draftId, version) => {
      const row = must(await db.from("writer_drafts").select("workspace_id").eq("id", draftId).single()) as { workspace_id: string };
      await queue(db, "writer_draft", { id: draftId, version }, row.workspace_id);
    },
  };
}

/** Start the draft for a finished outline, counted against the brand's month like Write draft. */
export async function draftFromOutline(db: SupabaseClient, briefId: string) {
  const row = must(await db.from("writer_briefs").select("workspace_id").eq("id", briefId).maybeSingle()) as { workspace_id: string } | null;
  if (!row) return { state: "skipped" as const, why: "gone" };
  const e = await entitlement(row.workspace_id);
  return chainDraft(chainStore(db), quotaStore(db), briefId, draftQuota(e.limits, periodOf("tasks", new Date(), e.anchor)));
}

/**
 * True once for a piece Zippie was asked to outline only (calendar_items.extra.outline_only, zippieWriter.ts): its
 * outline waits there. The mark is cleared here, so the next outline goes on to the draft as usual.
 */
async function outlineOnly(db: SupabaseClient, briefId: string): Promise<boolean> {
  const row = must(await db.from("writer_briefs").select("item_id").eq("id", briefId).maybeSingle()) as { item_id: string } | null;
  if (!row) return false;
  const item = must(await db.from("calendar_items").select("extra").eq("id", row.item_id).maybeSingle()) as { extra: Record<string, unknown> | null } | null;
  if (!item?.extra?.outline_only) return false;
  const extra = { ...item.extra };
  delete extra.outline_only;
  must(await db.from("calendar_items").update({ extra }).eq("id", row.item_id));
  return true;
}

/**
 * writer_brief: wait for the article research without using up attempts, then write the outline. There's no outline
 * to review (docs/drafts-plan.md): once the outline is written, the draft starts in the same turn.
 */
export async function writerBriefJob(db: SupabaseClient, job: Job) {
  const { id = "", version } = payloadOf(job);
  const step = async (): Promise<Outcome> => {
    const out = await runBrief(briefStore(db), briefDeps(db), id, version);
    if (out.state === "done" && !(await outlineOnly(db, id))) await draftFromOutline(db, id);
    return out;
  };
  await drive(
    job,
    Q,
    step,
    async (error) => {
      await db.from("writer_briefs").update({ status: "failed", error: error.slice(0, 1000), updated_at: stamp() }).eq("id", id).eq("status", "generating");
    },
    WRITER_ROUNDS,
  );
}

/** True while a visual agent run Write draft started for this draft is going (108_visual_agent.sql). Before 108, none is. */
async function visualsGoing(db: SupabaseClient, draftId: string): Promise<boolean> {
  const { data, error } = await db.from("agent_runs").select("id").eq("draft_id", draftId).eq("kind", "visuals").eq("status", "running").limit(1);
  return !error && Boolean(data?.length);
}

/**
 * Autopilot's last step: send the finished draft to the brand's site when its settings say so (writerPublish.ts). A
 * draft whose visual agent run is still going is sent when the run ends instead (visuals/server.ts), with its visuals.
 */
export async function autopilotAfterDraft(db: SupabaseClient, draftId: string) {
  if (await visualsGoing(db, draftId)) return;
  await publishAfterDraft(db, draftId);
}

/** writer_draft: a few steps per turn (sections, check, modules, doc), each saved, until the draft is ready. */
export async function writerDraftJob(db: SupabaseClient, job: Job) {
  const { id = "", version } = payloadOf(job);
  const step = async (): Promise<Outcome> => {
    const out = await runDraft(draftStore(db), draftDeps(db), id, version);
    if (out.state === "done") await autopilotAfterDraft(db, id).catch((e) => console.error("Autopilot publish failed:", e instanceof Error ? e.message : e));
    return out;
  };
  await drive(
    job,
    Q,
    step,
    async (error) => {
      await db.from("writer_drafts").update({ status: "failed", error: error.slice(0, 1000), updated_at: stamp() }).eq("id", id).eq("status", "generating");
    },
    WRITER_ROUNDS,
  );
}
