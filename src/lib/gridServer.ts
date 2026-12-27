import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { askJson } from "./claude";
import type { PmNode } from "./docHtml";
import { kindOf } from "./moduleCatalog";
import { contextPrefix, type BriefRow, type PlannedModule, type WriterContext } from "./writerBrief";
import { cellPlan, imageNotes, MODULE_TRIES, sectionNodes, sectionPlain, sourcesFor } from "./writerDraft";
import { MODULE_SCHEMA, modulePrompt, moduleStyle, validateModule, wrapModule } from "./writerModules";
import { writerModel, writeText } from "./writerModel";
import { loadResearch, loadWriterContext } from "./writerServer";
import { markdownBlocks, sectionAgainPrompt } from "./writerSamples";
import { layOut } from "./writerFormat";

// Generate content in the Library grid (docs/content-grid.md): one section at a time, from the brief, its research
// and the brand, run while the person waits on the review screen. Each returns what it made; the browser puts it
// into the doc, so nothing someone is typing gets written over.

export type SectionAsk = { part: { kind: "intro" } | { kind: "section"; h2: string; index: number }; points: string[]; note: string; current: string; module: string | null };

/** The brand and research every call for this article starts with, cached by Claude. */
async function setup(db: SupabaseClient, b: BriefRow) {
  if (!b.brief) throw new Error("This article has no brief yet. Generate the brief first.");
  if (!b.research_run_id) throw new Error("This article's brief has no research. Regenerate the brief.");
  const [ctx, pack] = await Promise.all([loadWriterContext(db, b.site_id, b.brand_id, b.keyword), loadResearch(db, b.research_run_id)]);
  return { ctx, brief: b.brief, prefix: contextPrefix(ctx, pack, sourcesFor(b.brief, pack)) };
}

/** The brand context, for the review screen's check (brandMissing in articleGrid.ts). */
export const brandOf = (db: SupabaseClient, b: Pick<BriefRow, "site_id" | "brand_id">): Promise<WriterContext> => loadWriterContext(db, b.site_id, b.brand_id);

/**
 * One section written from the brief: its plan (with the writer's edited points and note), from the research, the way
 * the brand's samples are written. With a module picked, the module is built from the new text and goes at the section's end.
 * A module that fails its checks twice is left out and named in moduleError; the text still comes back.
 */
export async function generateSection(db: SupabaseClient, b: BriefRow, ask: SectionAsk): Promise<{ nodes: PmNode[]; moduleError: string | null }> {
  const { ctx, brief, prefix } = await setup(db, b);
  const plan = cellPlan(brief, ask.part, ask.points);
  const note = [ask.note.trim(), ask.current.trim() ? `The writer's text so far, to keep what works:\n${ask.current.trim().slice(0, 8000)}` : ""].filter(Boolean).join("\n\n");
  const { text } = await writeText(sectionAgainPrompt(brief, plan.h2, plan.points, b.notes, note || null), { prefix, maxTokens: 6000 });
  const [section] = layOut([{ key: plan.key, h2: plan.h2, blocks: markdownBlocks(text) }], ctx.brand.domain);
  if (!section?.blocks.length) throw new Error("The writer came back empty. Try again, or change the points.");
  const nodes = [...sectionNodes(section), ...imageNotes(brief, plan.h2)] as PmNode[];
  const kind = ask.module ? kindOf(ask.module) : null;
  if (!kind) return { nodes, moduleError: null };
  const planned = brief.modules.find((m) => m.type === kind.id && m.placement.toLowerCase() === plan.h2.toLowerCase());
  const m: PlannedModule = planned ?? { type: kind.id, title: kind.label, purpose: kind.when, placement: plan.h2 || "the intro", inputs: [], outputs: [], data: "From the section and the sources.", why: kind.when };
  let lastError: string | null = null;
  for (let t = 0; t < MODULE_TRIES; t++) {
    const out = (await askJson(modulePrompt(m, { keyword: b.keyword, brand: ctx.brand.name, section: sectionPlain(section), style: moduleStyle(ctx.kit, ctx.guidelines) }, lastError), MODULE_SCHEMA, { prefix, model: writerModel(), maxTokens: 12000 })) as { html?: unknown };
    const html = typeof out?.html === "string" ? out.html.trim() : "";
    const v = validateModule(html);
    if (v.ok) return { nodes: [...nodes, { type: "embed", attrs: { html: wrapModule(html, m, ctx.kit) } }], moduleError: null };
    lastError = v.error;
  }
  return { nodes, moduleError: `The ${kind.label.toLowerCase()} didn't pass its checks: ${lastError}` };
}
