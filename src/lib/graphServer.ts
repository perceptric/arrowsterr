import "server-only";
// Builds and reads each brand's knowledge graph (docs/zippie-graph-plan.md, supabase/119_brand_graph.sql). graph.ts
// decides what goes in; this file reads the brand's rows, saves the result and keeps it fresh:
//   - after each day's AI answers are in, and at least once a day for a brand that's checked daily (the "graph" job)
//   - when Zippie asks and the graph is over 10 minutes old, everything but the AI answers is read again
import type { SupabaseClient } from "@supabase/supabase-js";
import { allRows } from "./allRows";
import { cleanMentions } from "./brandNames";
import type { Chat } from "./chats";
import { topicsOf, type Brand } from "./db";
import { addRun, buildGraph, foldDone, GRAPH_DAYS, newFold, type Answers, type GraphInput } from "./graph";
import { brandBrief, loadGraph, type Graph } from "./graphQuery";
import { enqueue, enqueueMany, finish, type Job } from "./jobs";
import { cleanHost } from "./presence";
import { queryPagesIn } from "./seoAnalyticsServer";
import { cleanSources } from "./sources";

const FRESH_MS = 10 * 60_000;
const DAY_MS = 86400_000;
const RUNS_AT_ONCE = 5; // a run can hold hundreds of answers, so they're read a few at a time
const SEARCHES = 1000;
const PRODUCTS = 3000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A read that must work. A failed one stops the build, so it can't wipe part of a graph. */
async function read<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

/** Count who and what the last 90 days of AI answers named and cited. */
async function readAnswers(db: SupabaseClient, brand: { id: string; name: string }): Promise<Answers> {
  const since = new Date(Date.now() - GRAPH_DAYS * DAY_MS).toISOString();
  const fold = newFold();
  for (let from = 0; ; from += RUNS_AT_ONCE) {
    const runs = await read<{ at: string; chats: Chat[] | null }>(
      db.from("runs").select("at, chats").eq("brand_id", brand.id).gte("at", since).order("at").order("id").range(from, from + RUNS_AT_ONCE - 1),
    );
    for (const r of runs) addRun(fold, r.at, (r.chats ?? []).map((c) => ({ ...c, sources: cleanSources(c.sources ?? []), brands: cleanMentions(c.brands ?? [], [brand.name]) })));
    if (runs.length < RUNS_AT_ONCE) return foldDone(fold);
  }
}

type BrandRow = Pick<Brand, "id" | "workspace_id" | "name" | "domain" | "url" | "prompts" | "topics" | "profile">;

/** Everything about the brand but its AI answers. */
async function readBrand(db: SupabaseClient, b: BrandRow): Promise<Omit<GraphInput, "answers">> {
  const ws = b.workspace_id;
  const since = dayOf(Date.now() - GRAPH_DAYS * DAY_MS);
  const paged = async <T,>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await allRows(page);
    if (error) throw new Error(error.message);
    return data as T[];
  };
  type Item = { id: string; keyword: string; secondary: string[] | null; action: string | null; url: string | null; current_url: string | null; ai_prompt: string | null };
  type Named = { id: string; name: string; brand_id: string | null };
  const sites = (await read<{ id: string }>(db.from("sites").select("id").eq("workspace_id", ws).eq("brand_id", b.id))).map((s) => s.id);
  const [others, items, docs, pubs, catalog, shopPrompts, cards, searches, titles, knowledge, automations, reports, connections] = await Promise.all([
    read<{ name: string; domain: string }>(db.from("brands").select("name, domain").eq("workspace_id", ws).neq("id", b.id)),
    sites.length ? paged<Item>((from, to) => db.from("calendar_items").select("id, keyword, secondary, action, url, current_url, ai_prompt").in("site_id", sites).is("dismissed_at", null).order("id").range(from, to)) : [],
    sites.length ? paged<{ id: string; title: string; calendar_item_id: string }>((from, to) => db.from("docs").select("id, title, calendar_item_id").in("site_id", sites).not("calendar_item_id", "is", null).order("id").range(from, to)) : [],
    paged<{ doc_id: string; url: string }>((from, to) => db.from("doc_publications").select("doc_id, url").eq("workspace_id", ws).not("url", "is", null).order("id").range(from, to)),
    paged<{ id: string; title: string; aliases: string[]; url: string | null; product_type: string | null }>((from, to) => db.from("shop_catalog").select("id, title, aliases, url, product_type").eq("brand_id", b.id).order("id").range(from, to)),
    read<{ id: string; prompt: string }>(db.from("shop_prompts").select("id, prompt").eq("brand_id", b.id).eq("active", true)),
    db.rpc("graph_cards", { p_brand: b.id, p_since: since }).then((r) => (r.error ? Promise.reject(new Error(r.error.message)) : ((r.data ?? []) as GraphInput["cards"]))),
    queryPagesIn(db, b.id, since, dayOf(Date.now()), SEARCHES),
    paged<{ page: string; title: string }>((from, to) => db.from("analytics_page_titles").select("page, title").eq("brand_id", b.id).order("page").range(from, to)),
    read<{ id: string; name: string; kind: string; source: string | null }>(db.from("ask_knowledge").select("id, name, kind, source").eq("workspace_id", ws).eq("scope", "workspace").is("project_id", null)),
    read<Named>(db.from("zippie_tasks").select("id, name, brand_id").eq("workspace_id", ws).or(`brand_id.is.null,brand_id.eq.${b.id}`)),
    read<Named>(db.from("report_schedules").select("id, name, brand_id").eq("workspace_id", ws).eq("brand_id", b.id)),
    read<Named & { kind: string }>(db.from("cms_connections").select("id, name, kind, brand_id").eq("workspace_id", ws).or(`brand_id.is.null,brand_id.eq.${b.id}`)),
  ]);
  const titleOf = new Map(docs.map((d) => [d.calendar_item_id, d]));
  const urlsOf = new Map<string, string[]>();
  for (const p of pubs) urlsOf.set(p.doc_id, [...(urlsOf.get(p.doc_id) ?? []), p.url]);
  const host = (s: string | null | undefined) => cleanHost(s);
  const isShared = (r: Named) => others.length > 0 && !r.brand_id;
  return {
    brand: { id: b.id, name: b.name, domain: b.domain, url: b.url, topics: topicsOf({ topics: b.topics ?? [], prompts: b.prompts ?? [] }) },
    products: b.profile?.products ?? null,
    buyers: b.profile?.card?.who?.length ? b.profile.card.who : b.profile?.customers ? [b.profile.customers] : [],
    rivals: (b.profile?.competitors ?? []).filter((c) => c?.name).map((c) => ({ name: c.name, domain: host(c.domain) || null })),
    shopPrompts,
    catalog: catalog.slice(0, PRODUCTS).map((p) => ({ id: p.id, title: p.title, aliases: p.aliases ?? [], url: p.url, type: p.product_type })),
    cards,
    searches,
    titles,
    pieces: items.map((i) => {
      const doc = titleOf.get(i.id);
      const update = i.action === "update" ? i.current_url : null;
      return { id: i.id, keyword: i.keyword, secondary: i.secondary ?? [], title: doc?.title ?? null, action: i.action, prompt: i.ai_prompt, updates: update, urls: [...new Set([...(i.url ? [i.url] : []), ...(doc ? (urlsOf.get(doc.id) ?? []) : [])])] };
    }),
    // A page read from another brand's site, or named after another brand, stays out of this brand's graph.
    knowledge: knowledge
      .filter((k) => !others.some((o) => (host(k.source) && host(k.source) === host(o.domain)) || (k.name.toLowerCase().includes(o.name.toLowerCase()) && !k.name.toLowerCase().includes(b.name.toLowerCase()))))
      .map((k) => ({ id: k.id, name: k.name, source: k.source ?? "", shared: others.length > 0 && host(k.source) !== host(b.domain) && !k.name.toLowerCase().includes(b.name.toLowerCase()) })),
    automations: automations.map((a) => ({ id: a.id, name: a.name, shared: isShared(a) })),
    reports: reports.map((r) => ({ id: r.id, name: r.name })),
    connections: connections.map((c) => ({ id: c.id, name: c.name, type: c.kind, shared: isShared(c) })),
  };
}

/** Build a brand's graph and save it. `answers`: count the AI answers again, or use the saved count when there is one. */
export async function buildBrandGraph(db: SupabaseClient, brandId: string, answers: "read" | "saved"): Promise<void> {
  const [b] = await read<BrandRow>(db.from("brands").select("id, workspace_id, name, domain, url, prompts, topics, profile").eq("id", brandId).limit(1));
  if (!b) return;
  const kept = answers === "saved" ? (await read<{ answers: Answers | null }>(db.from("graph_builds").select("answers").eq("brand_id", brandId).limit(1)))[0]?.answers : null;
  const [counted, rest] = await Promise.all([kept ?? readAnswers(db, b), readBrand(db, b)]);
  const g = buildGraph({ ...rest, answers: counted });
  const { error } = await db.rpc("graph_save", {
    p_brand: brandId,
    p_things: g.things,
    p_links: g.links,
    p_brief: brandBrief(loadGraph(g), dayOf(Date.now())),
    p_answers: kept ? null : counted,
  });
  if (error) throw new Error(error.message);
}

/** A brand's graph, at most 10 minutes old. The brand must already be checked against the workspace. */
export async function graphOf(db: SupabaseClient, ws: string, brandId: string): Promise<Graph> {
  const [b] = await read<{ built_at: string; answers_at: string | null }>(db.from("graph_builds").select("built_at, answers_at").eq("brand_id", brandId).eq("workspace_id", ws).limit(1));
  const old = (at: string | null | undefined, ms: number) => !at || Date.now() - Date.parse(at) > ms;
  try {
    // The answers are read again by the job; here only when that's fallen behind, or for a brand's first question.
    if (old(b?.answers_at, 2 * DAY_MS)) await buildBrandGraph(db, brandId, "read");
    else if (old(b?.built_at, FRESH_MS)) await buildBrandGraph(db, brandId, "saved");
  } catch (e) {
    // An older graph still answers. With none, say so.
    if (!b) throw e;
    console.error("Graph refresh failed:", e instanceof Error ? e.message : e);
  }
  const { data, error } = await db.rpc("graph_read", { p_brand: brandId, p_ws: ws });
  if (error) throw new Error(error.message);
  return loadGraph(data as Parameters<typeof loadGraph>[0]);
}

/** The saved brief for a brand, or "" when it has no graph yet. */
export async function briefOf(db: SupabaseClient, ws: string, brandId: string): Promise<string> {
  const { data } = await db.from("graph_builds").select("brief").eq("brand_id", brandId).eq("workspace_id", ws).maybeSingle();
  return (data?.brief as string | undefined) ?? "";
}

// ─────────────── the job ───────────────

export async function graph(db: SupabaseClient, job: Job) {
  await buildBrandGraph(db, (job.payload as { brandId: string }).brandId, "read");
  await finish(job.id);
}

/** After a day's AI answers are in. */
export const queueGraph = (brandId: string, workspaceId: string, runId: string) => enqueue("graph", { brandId }, { workspaceId, key: `graph:${brandId}:${runId}`, maxAttempts: 3 });

/** Each tick: brands with no graph yet, and those whose answers were last counted over a day ago (a week when they aren't checked daily). */
export async function queueGraphs(db: SupabaseClient) {
  const brands = await read<{ id: string; workspace_id: string; daily: boolean }>(allRows((from, to) => db.from("brands").select("id, workspace_id, daily").order("id").range(from, to)));
  const builds = await read<{ brand_id: string; answers_at: string | null }>(allRows((from, to) => db.from("graph_builds").select("brand_id, answers_at").order("brand_id").range(from, to)));
  const at = new Map(builds.map((b) => [b.brand_id, b.answers_at]));
  const due = brands.filter((b) => {
    const last = at.get(b.id);
    return !last || Date.now() - Date.parse(last) > (b.daily ? 1.1 : 7) * DAY_MS;
  });
  // Four a minute, so the first fill of every brand doesn't hold up the daily checks. One try per brand every 6 hours.
  const slot = Math.floor(Date.now() / (6 * 3600_000));
  const at4 = (i: number) => new Date(Date.now() + Math.floor(i / 4) * 60_000).toISOString();
  await enqueueMany(due.map((b, i) => ({ kind: "graph" as const, workspace_id: b.workspace_id, key: `graph:${b.id}:${slot}`, payload: { brandId: b.id }, run_at: at4(i) })));
}
