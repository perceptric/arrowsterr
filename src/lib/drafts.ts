import "server-only";

// Drafts from outside Arrowsterr (docs/drafts-api.md). One service behind the MCP draft tools, /api/v1/drafts and the
// importers (a file, a Google Doc, a Drive folder, a live page): list, read, save, score and publish drafts, read a
// piece's brief and the brand's voice. A draft lives in docs like one the writer made, tied to a Content Plan piece,
// so it shows in Drafts, the Editorial Calendar and Publish with nothing else to learn.
//
// Saving is an upsert: a draft with an external_id (the caller's own id: a file id, a path, a CMS id) updates the
// same draft when it is pushed again. Before text is replaced, the old text is kept in doc_versions, so Version history
// can always bring it back. An import that syncs (a Drive folder) never writes over a draft someone edited in the app.

import type { SupabaseClient } from "@supabase/supabase-js";
import { articleStatus, docToMarkdown } from "./articles";
import { loadBrandContext } from "./brandContext";
import { voiceText } from "./brandVoice";
import { docToHtml, type PmNode } from "./docHtml";
import { htmlToDoc, markdownToDoc, type Converted } from "./draftConvert";
import { errorResponse } from "./errorsServer";
import { scoreDraft, type DraftScore } from "./draftScore";
import { allowedTerms } from "./houseLint";
import { BANNED, rulesText } from "./houseRules";
import { dispatch } from "./integrations";
import { importPatch } from "./writerImport";
import type { WriterBrief } from "./writerBrief";
import { personaText } from "./writerPersona";
import { autoPublish } from "./writerPublish";

/** Where a draft came from. */
export type DraftSource = "mcp" | "api" | "upload" | "gdoc" | "drive" | "url";
export const SOURCE_LABEL: Record<DraftSource, string> = { mcp: "your AI (MCP)", api: "the API", upload: "an uploaded file", gdoc: "Google Docs", drive: "Google Drive", url: "a live page" };

/** Who is asking: the workspace, and for a brand key its one brand. db reads with the server's access. */
export type DraftScope = { db: SupabaseClient; ws: string; brandId?: string | null };

export type DraftSummary = {
  id: string;
  title: string;
  keyword: string | null;
  status: string;
  words: number;
  brand_id: string | null;
  source: DraftSource | null;
  external_id: string | null;
  source_url: string | null;
  published_url: string | null;
  updated_at: string;
  app_url: string;
};
export type DraftFull = DraftSummary & { meta: { metaTitle: string; description: string; slug: string }; markdown?: string; html?: string };

export class DraftError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const MAX_DRAFT_CHARS = 400_000;
const MAX_LIST = 100;
const VERSION_KEEP = 50;
const DOC_COLS = "id, workspace_id, site_id, calendar_item_id, title, words, meta, source, external_id, source_url, updated_at, created_at, calendar_items(keyword, status, url)";

const app = () => process.env.APP_URL?.trim().replace(/\/+$/, "") || "https://app.arrowsterr.com";
const cut = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

type Meta = { metaTitle?: string; title?: string; description?: string; slug?: string; status?: string; published?: { url?: string | null; live?: boolean; deleted?: boolean; at: string }[]; imported_at?: string; source_version?: string };
type DocRow = {
  id: string;
  workspace_id: string;
  site_id: string;
  calendar_item_id: string | null;
  title: string;
  words: number;
  meta: Meta | null;
  source: DraftSource | null;
  external_id: string | null;
  source_url: string | null;
  updated_at: string;
  created_at: string;
  calendar_items: { keyword: string; status: string; url: string | null } | { keyword: string; status: string; url: string | null }[] | null;
};
type Site = { id: string; brand_id: string | null; domain: string };

/** The brand's website in Arrowsterr, where its drafts live. */
export async function siteFor(s: DraftScope, brandId: string): Promise<Site> {
  if (s.brandId && s.brandId !== brandId) throw new DraftError("Brand not found.", 404);
  const { data, error } = await s.db.from("sites").select("id, brand_id, domain").eq("workspace_id", s.ws).eq("brand_id", brandId).order("created_at").limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new DraftError("This brand has no website in Drafts yet. Open Drafts in the app once to set it up.", 404);
  return data as Site;
}

/** The sites the caller may see, by id, with their brand. */
async function sitesIn(s: DraftScope, brandId?: string | null): Promise<Map<string, Site>> {
  let q = s.db.from("sites").select("id, brand_id, domain").eq("workspace_id", s.ws);
  const only = s.brandId ?? brandId;
  if (only) q = q.eq("brand_id", only);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as Site[]).map((x) => [x.id, x]));
}

function summary(r: DocRow, brandId: string | null): DraftSummary {
  const plan = (Array.isArray(r.calendar_items) ? r.calendar_items[0] : r.calendar_items) ?? null;
  const live = (r.meta?.published ?? []).filter((p) => p.live && !p.deleted).sort((a, b) => b.at.localeCompare(a.at))[0];
  return {
    id: r.id,
    title: r.title || "Untitled",
    keyword: plan?.keyword ?? null,
    status: articleStatus(r.meta as Parameters<typeof articleStatus>[0], plan ? { status: plan.status as never } : null),
    words: r.words ?? 0,
    brand_id: brandId,
    source: r.source ?? null,
    external_id: r.external_id ?? null,
    source_url: r.source_url ?? null,
    published_url: live?.url ?? plan?.url ?? null,
    updated_at: r.updated_at,
    app_url: `${app()}/drafts?doc=${r.id}${brandId ? `&brand=${brandId}` : ""}`,
  };
}

/** The workspace's drafts, newest change first. */
export async function listDrafts(s: DraftScope, opts: { brandId?: string | null; limit?: number; since?: string | null; source?: string | null } = {}): Promise<DraftSummary[]> {
  const sites = await sitesIn(s, opts.brandId);
  if (!sites.size) return [];
  let q = s.db
    .from("docs")
    .select(DOC_COLS)
    .eq("workspace_id", s.ws)
    .in("site_id", [...sites.keys()])
    .order("updated_at", { ascending: false })
    .limit(Math.min(MAX_LIST, Math.max(1, Math.round(opts.limit ?? 50))));
  if (opts.since) q = q.gt("updated_at", opts.since);
  if (opts.source) q = q.eq("source", opts.source);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as DocRow[]).map((r) => summary(r, sites.get(r.site_id)?.brand_id ?? null));
}

/** One draft by its id or its external_id, when the caller may see it. */
async function findRow(s: DraftScope, ref: string): Promise<{ row: DocRow & { content: PmNode }; site: Site } | null> {
  const key = ref.trim().slice(0, 300);
  if (!key) return null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
  const base = () => s.db.from("docs").select(`${DOC_COLS}, content`).eq("workspace_id", s.ws);
  let { data } = uuid ? await base().eq("id", key).maybeSingle() : { data: null };
  if (!data) ({ data } = await base().eq("external_id", key).maybeSingle());
  if (!data) return null;
  const row = data as unknown as DocRow & { content: PmNode };
  const site = (await sitesIn(s)).get(row.site_id);
  return site ? { row, site } : null;
}

async function mustFind(s: DraftScope, ref: string) {
  const hit = await findRow(s, ref);
  if (!hit) throw new DraftError("No draft with that id or external_id. Call list_drafts (or GET /api/v1/drafts) to see them.", 404);
  return hit;
}

/** A draft with its text as Markdown, HTML or both. */
export async function getDraft(s: DraftScope, ref: string, format: "markdown" | "html" | "both" = "markdown"): Promise<DraftFull> {
  const { row, site } = await mustFind(s, ref);
  const m = row.meta ?? {};
  return {
    ...summary(row, site.brand_id),
    meta: { metaTitle: m.metaTitle || m.title || "", description: m.description || "", slug: m.slug || "" },
    ...(format !== "html" ? { markdown: docToMarkdown(row.content ?? { type: "doc", content: [] }) } : {}),
    ...(format !== "markdown" ? { html: docToHtml(row.content) } : {}),
  };
}

export type DraftInput = {
  /** Which brand a new draft is for. Not needed to update one. */
  brandId?: string | null;
  /** Update this draft (its id or external_id). */
  ref?: string | null;
  /** The caller's own id. Saving again with the same one updates the same draft. */
  externalId?: string | null;
  title?: string | null;
  /** The Content Plan keyword the draft is for. Defaults to the title. */
  keyword?: string | null;
  markdown?: string | null;
  html?: string | null;
  /** Already converted (the importers). */
  doc?: Converted | null;
  meta?: { metaTitle?: string | null; description?: string | null; slug?: string | null };
  sourceUrl?: string | null;
  /** The source's own version (a Drive file's modifiedTime). The same version again changes nothing. */
  sourceVersion?: string | null;
  /** A sync: don't write over a draft someone edited in the app since the last import. */
  keepEdits?: boolean;
  source: DraftSource;
  userId?: string | null;
};
export type SaveResult = { draft: DraftSummary; created: boolean; skipped?: "unchanged" | "edited" };

/** The text given, as the editor's document. Markdown wins when both are sent. */
function convert(input: DraftInput): Converted | null {
  if (input.doc) return input.doc;
  const md = typeof input.markdown === "string" ? input.markdown : null;
  const html = typeof input.html === "string" ? input.html : null;
  const raw = md ?? html;
  if (raw === null) return null;
  if (raw.length > MAX_DRAFT_CHARS) throw new DraftError(`A draft can be up to ${MAX_DRAFT_CHARS.toLocaleString("en-US")} characters.`);
  return md !== null ? markdownToDoc(md, { title: input.title ?? undefined }) : htmlToDoc(html!, { title: input.title ?? undefined });
}

/** The Content Plan piece a new draft belongs to: the keyword's piece, made if needed, and marked as in the writer. */
async function pieceFor(s: DraftScope, site: Site, keyword: string, source: DraftSource, userId: string | null): Promise<string> {
  const now = new Date().toISOString();
  const { data: there, error } = await s.db.from("calendar_items").select("id, status, extra").eq("site_id", site.id).eq("keyword", keyword).maybeSingle();
  if (error) throw new Error(error.message);
  if (there) {
    const { data: doc } = await s.db.from("docs").select("id").eq("calendar_item_id", there.id).maybeSingle();
    if (doc) throw new DraftError(`"${keyword}" already has a draft (id ${doc.id}). Update that one, or send another keyword.`, 409);
    const patch = { ...importPatch(there as { extra?: Record<string, string | number | null> }, now), ...(there.status === "planned" || there.status === "brief" ? { status: "writing" } : {}) };
    await s.db.from("calendar_items").update(patch).eq("id", there.id);
    return there.id as string;
  }
  const { data: made, error: madeError } = await s.db
    .from("calendar_items")
    .insert({ workspace_id: s.ws, site_id: site.id, keyword, secondary: [], source, status: "writing", action: "new", extra: { in_writer_at: now }, created_by: userId })
    .select("id")
    .single();
  if (madeError) {
    if (madeError.code === "23505") return pieceFor(s, site, keyword, source, userId);
    throw new Error(madeError.message);
  }
  return made.id as string;
}

/** Keep the newest copies of a draft's text, oldest dropped first. */
async function keepVersion(s: DraftScope, row: DocRow & { content: PmNode }, source: DraftSource) {
  if (!row.content || !(row.content.content ?? []).length) return;
  await s.db.from("doc_versions").insert({ workspace_id: s.ws, doc_id: row.id, title: row.title, content: row.content, words: row.words, reason: source, label: `Before an update from ${SOURCE_LABEL[source]}`, created_by: null });
  const { data: old } = await s.db.from("doc_versions").select("id").eq("doc_id", row.id).order("created_at", { ascending: false }).range(VERSION_KEEP, VERSION_KEEP + 50);
  if (old?.length) await s.db.from("doc_versions").delete().in("id", old.map((v) => v.id as string));
}

/** Create or update a draft. See DraftInput. */
export async function saveDraft(s: DraftScope, input: DraftInput): Promise<SaveResult> {
  const now = new Date().toISOString();
  const doc = convert(input);
  const externalId = cut(input.externalId, 300) || null;
  const found = input.ref ? await mustFind(s, input.ref) : externalId ? await findRow(s, externalId) : null;
  const metaIn = { ...(doc?.meta ?? {}), ...Object.fromEntries(Object.entries(input.meta ?? {}).filter(([, v]) => typeof v === "string" && v.trim())) } as Converted["meta"];
  const meta: Meta = {
    ...(metaIn.metaTitle ? { metaTitle: cut(metaIn.metaTitle, 300) } : {}),
    ...(metaIn.description ? { description: cut(metaIn.description, 400) } : {}),
    ...(metaIn.slug ? { slug: cut(metaIn.slug, 120).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") } : {}),
  };

  if (found) {
    const { row, site } = found;
    const old = row.meta ?? {};
    if (input.sourceVersion && old.source_version === input.sourceVersion) return { draft: summary(row, site.brand_id), created: false, skipped: "unchanged" };
    if (input.keepEdits && old.imported_at && Date.parse(row.updated_at) > Date.parse(old.imported_at) + 2000) return { draft: summary(row, site.brand_id), created: false, skipped: "edited" };
    const title = cut(input.title, 300) || doc?.title || row.title;
    if (doc) await keepVersion(s, row, input.source);
    const patch = {
      title,
      ...(doc ? { content: doc.content, words: doc.words } : {}),
      meta: { ...old, ...meta, imported_at: now, ...(input.sourceVersion ? { source_version: input.sourceVersion } : {}) },
      ...(externalId && !row.external_id ? { external_id: externalId } : {}),
      ...(input.sourceUrl ? { source_url: cut(input.sourceUrl, 2000) } : {}),
      updated_at: now,
    };
    const { data, error } = await s.db.from("docs").update(patch).eq("id", row.id).eq("workspace_id", s.ws).select(DOC_COLS).single();
    if (error) throw new Error(error.message);
    const out = summary(data as unknown as DocRow, site.brand_id);
    await dispatch(s.db, s.ws, "draft.updated", { draft: out }).catch(() => {});
    return { draft: out, created: false };
  }

  if (input.ref) throw new DraftError("No draft with that id.", 404);
  if (!doc) throw new DraftError("Send the draft's text as markdown or html.");
  const brandId = input.brandId ?? s.brandId ?? null;
  if (!brandId) throw new DraftError("Say which brand the draft is for.");
  const site = await siteFor(s, brandId);
  const title = cut(input.title, 300) || doc.title || "Untitled";
  const keyword = (cut(input.keyword, 200) || doc.meta.keyword || title).toLowerCase().replace(/\s+/g, " ").trim().slice(0, 200);
  const itemId = await pieceFor(s, site, keyword, input.source, input.userId ?? null);
  const row = {
    workspace_id: s.ws,
    site_id: site.id,
    calendar_item_id: itemId,
    title,
    content: doc.content,
    words: doc.words,
    meta: { ...meta, imported_at: now, ...(input.sourceVersion ? { source_version: input.sourceVersion } : {}) },
    source: input.source,
    external_id: externalId,
    source_url: cut(input.sourceUrl, 2000) || null,
    created_by: input.userId ?? null,
  };
  const { data, error } = await s.db.from("docs").insert(row).select(DOC_COLS).single();
  if (error) {
    // Two pushes with the same external_id at once: the second updates the first.
    if (error.code === "23505" && externalId) return saveDraft(s, { ...input, ref: externalId });
    throw new Error(error.message);
  }
  const out = summary(data as unknown as DocRow, site.brand_id);
  await dispatch(s.db, s.ws, "draft.created", { draft: out }).catch(() => {});
  return { draft: out, created: true };
}

/** The writer's brief for a draft's piece, or for a keyword's piece. Null when the piece has none yet. */
async function briefOf(s: DraftScope, itemId: string | null): Promise<WriterBrief | null> {
  if (!itemId) return null;
  const { data } = await s.db.from("writer_briefs").select("brief").eq("workspace_id", s.ws).eq("item_id", itemId).maybeSingle();
  return ((data as { brief: WriterBrief | null } | null)?.brief ?? null) as WriterBrief | null;
}

/** Score a draft: house style, length, and the brief's sections and entities when its piece has a brief. */
export async function scoreOf(s: DraftScope, ref: string): Promise<{ draft: DraftSummary; score: DraftScore }> {
  const { row, site } = await mustFind(s, ref);
  const [brief, brand] = await Promise.all([briefOf(s, row.calendar_item_id), site.brand_id ? s.db.from("brands").select("name, domain").eq("id", site.brand_id).maybeSingle() : Promise.resolve({ data: null })]);
  const b = brand.data as { name: string; domain: string } | null;
  return { draft: summary(row, site.brand_id), score: scoreDraft(row.content ?? { type: "doc", content: [] }, brief, allowedTerms([b?.name, b?.domain, row.title])) };
}

/** Send a draft to the brand's connected site, as a draft there or live. Returns what happened, in a line. */
export async function publishDraft(s: DraftScope, ref: string, live: boolean): Promise<{ draft: DraftSummary; result: string }> {
  const { row } = await mustFind(s, ref);
  const result = await autoPublish(s.db, s.ws, row.id, live);
  const again = await mustFind(s, row.id);
  return { draft: summary(again.row, again.site.brand_id), result };
}

/** A piece's brief as Markdown an AI can write from. */
export function briefMarkdown(keyword: string, b: WriterBrief): string {
  const lines: string[] = [`# Brief: ${keyword}`, "", `H1: ${b.h1}`];
  if (b.titles?.length) lines.push(`Title options: ${b.titles.join(" | ")}`);
  if (b.metaDescription) lines.push(`Meta description: ${b.metaDescription}`);
  if (b.slug) lines.push(`Slug: ${b.slug}`);
  if (b.wordTarget) lines.push(`Word target: about ${b.wordTarget}`);
  if (b.reader) lines.push(`Reader: ${b.reader}`);
  if (b.searchIntent) lines.push(`Search intent: ${b.searchIntent}`);
  if (b.angle) lines.push(`Angle: ${b.angle}`);
  if (b.job) lines.push(`The piece's job: ${b.job}`);
  lines.push("", "## Outline");
  for (const o of b.outline ?? []) {
    lines.push(`### ${o.h2}`);
    for (const p of o.points ?? []) lines.push(`- ${p}`);
    for (const h of o.h3 ?? []) lines.push(`- H3: ${h.title}${h.points?.length ? ` (${h.points.join("; ")})` : ""}`);
  }
  if (b.entities?.length) lines.push("", "## Names and terms to use", b.entities.join(", "));
  if (b.gaps?.length) lines.push("", "## What the top pages miss", ...b.gaps.map((g) => `- ${g}`));
  if (b.faqs?.length) lines.push("", "## FAQ", ...b.faqs.map((f) => `- ${f.question}`));
  if (b.internalLinks?.length) lines.push("", "## Internal links", ...b.internalLinks.map((l) => `- [${l.anchor}](${l.url}) in ${l.where}`));
  if (b.cta?.text) lines.push("", `## Call to action`, `${b.cta.text} (${b.cta.where})`);
  if (b.examples?.length) lines.push("", "## Examples to feature", ...b.examples.map((e) => `- ${e.name} (${e.url}): ${e.opener}`));
  if (b.checks?.length) lines.push("", "## Facts to check before stating them", ...b.checks.map((c) => `- ${c}`));
  const sources = (b.research?.sources ?? []).slice(0, 15);
  if (sources.length) lines.push("", "## Sources the research read", ...sources.map((x) => `${x.n}. ${x.title || x.domain}: ${x.url}`));
  return lines.join("\n");
}

/** A piece's brief by draft id or external_id, Content Plan piece id, or keyword. */
export async function getBrief(s: DraftScope, ref: { draft?: string | null; itemId?: string | null; keyword?: string | null; brandId?: string | null }) {
  let itemId = cut(ref.itemId, 60) || null;
  let keyword = "";
  if (ref.draft) {
    const { row } = await mustFind(s, ref.draft);
    itemId = row.calendar_item_id;
  } else if (!itemId && ref.keyword) {
    const brandId = ref.brandId ?? s.brandId;
    if (!brandId) throw new DraftError("Say which brand the keyword is for.");
    const site = await siteFor(s, brandId);
    const { data } = await s.db.from("calendar_items").select("id").eq("site_id", site.id).eq("keyword", cut(ref.keyword, 200).toLowerCase()).maybeSingle();
    if (!data) throw new DraftError(`"${ref.keyword}" isn't on the Content Plan. Add it with add_to_content_plan first.`, 404);
    itemId = data.id as string;
  }
  if (!itemId) throw new DraftError("Say which draft, Content Plan piece or keyword.");
  const { data: item } = await s.db.from("calendar_items").select("id, keyword, site_id, workspace_id").eq("id", itemId).eq("workspace_id", s.ws).maybeSingle();
  if (!item || !(await sitesIn(s)).has(item.site_id as string)) throw new DraftError("No Content Plan piece with that id.", 404);
  keyword = item.keyword as string;
  const brief = await briefOf(s, itemId);
  return { item_id: itemId, keyword, brief, markdown: brief ? briefMarkdown(keyword, brief) : null };
}

/** How the brand writes: its voice, persona, written guidelines, a sample and the house rules, as one text. */
export async function brandVoiceText(s: DraftScope, brand: { id: string; name: string }): Promise<string> {
  const c = await loadBrandContext(s.db, brand.id);
  const parts = [
    `# How ${brand.name} writes`,
    c.voice ? `## Voice\n${voiceText(c.voice)}` : "## Voice\nNo voice set up yet. Use the house rules and the sample below.",
    c.persona ? `## Writer persona\n${personaText(c.persona)}` : "",
    c.guidelines?.body ? `## Brand guidelines\n${c.guidelines.body.slice(0, 6000)}` : "",
    `## ${rulesText()}`,
    `## Words never to use\n${BANNED.join(", ")}`,
    `## A sample of the voice\n${c.sample.slice(0, 2500)}`,
  ];
  return parts.filter(Boolean).join("\n\n");
}

/** A REST answer for a failed draft call: the service's own message and status, or the usual server error. */
export function draftFailure(e: unknown, where: string): Response {
  if (e instanceof DraftError) return Response.json({ error: e.message }, { status: e.status });
  return errorResponse(e, where);
}
