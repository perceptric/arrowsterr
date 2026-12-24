// Questions Zippie asks a brand's knowledge graph (docs/zippie-graph-plan.md, section 4). Pure, so tests can cover it.
// The tools that call it are in zippieGraph.ts.
import type { Kind, Link, Thing } from "./graph.ts";

export type Graph = { builtAt: string | null; things: Map<string, Thing>; out: Map<string, Link[]>; into: Map<string, Link[]> };

export function loadGraph(raw: { built_at?: string | null; things?: Thing[]; links?: Link[] } | null): Graph {
  const g: Graph = { builtAt: raw?.built_at ?? null, things: new Map((raw?.things ?? []).map((t) => [t.key, t])), out: new Map(), into: new Map() };
  const strength = (l: Link) => Number(l.data.shown) || l.times;
  for (const l of [...(raw?.links ?? [])].sort((a, b) => strength(b) - strength(a))) {
    if (!g.out.has(l.from_key)) g.out.set(l.from_key, []);
    if (!g.into.has(l.to_key)) g.into.set(l.to_key, []);
    g.out.get(l.from_key)!.push(l);
    g.into.get(l.to_key)!.push(l);
  }
  return g;
}

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const outOf = (g: Graph, key: string, kind?: string) => (g.out.get(key) ?? []).filter((l) => !kind || l.kind === kind);
const intoOf = (g: Graph, key: string, kind?: string) => (g.into.get(key) ?? []).filter((l) => !kind || l.kind === kind);
const weight = (g: Graph, key: string) => [...outOf(g, key), ...intoOf(g, key)].reduce((n, l) => n + l.times, 0);
export const ofKind = (g: Graph, kind: Kind) => [...g.things.values()].filter((t) => t.kind === kind);
export const brandThing = (g: Graph) => ofKind(g, "brand")[0] ?? null;

/** A thing as Zippie sees it in a list. */
export const brief = (t: Thing) => ({
  id: t.key,
  kind: t.kind,
  name: t.name,
  ...(t.url ? { url: t.url } : {}),
  ...(t.aliases.length ? { also_called: t.aliases.slice(0, 5) } : {}),
  ...(t.data.unsure ? { unsure: "More than one company has this name, and these answers didn't say which." } : {}),
  ...(t.data.shared ? { shared: "Not tied to one brand: every brand in the workspace has it." } : {}),
});

/** Things whose name, other names or address hold the words, best match first. No words: the most linked ones of a kind. */
export function find(g: Graph, query: string, kind?: Kind, limit = 20) {
  const q = plain(query);
  const words = q.split(" ").filter(Boolean);
  const scored: { t: Thing; score: number }[] = [];
  for (const t of g.things.values()) {
    if (kind && t.kind !== kind) continue;
    const names = [t.name, ...t.aliases].map(plain);
    const all = [...names, plain(t.url ?? "")].join(" ");
    const hits = words.filter((w) => all.includes(w)).length;
    const score = !words.length ? 1 : names[0] === q ? 100 : names.includes(q) ? 90 : names.some((n) => n.includes(q)) ? 70 : hits === words.length ? 50 : (hits / words.length) * 30;
    if (score) scored.push({ t, score });
  }
  // Part matches only when nothing holds every word.
  const best = scored.some((s) => s.score >= 50) ? scored.filter((s) => s.score >= 50) : scored;
  const ranked = best.map((s) => ({ ...s, w: weight(g, s.t.key) })).sort((a, b) => b.score - a.score || b.w - a.w);
  return { total: ranked.length, things: ranked.slice(0, limit).map((s) => ({ ...brief(s.t), links: (g.out.get(s.t.key)?.length ?? 0) + (g.into.get(s.t.key)?.length ?? 0) })) };
}

/** A thing by its id, or by a name only one thing has. */
export function resolve(g: Graph, ref: string): { thing: Thing } | { choices: Thing[] } {
  const hit = g.things.get(ref);
  if (hit) return { thing: hit };
  const q = plain(ref);
  const same = [...g.things.values()].filter((t) => [t.name, ...t.aliases].some((n) => plain(n) === q));
  if (same.length === 1) return { thing: same[0] };
  return { choices: same.slice(0, 10) };
}

// How each link reads, from either end.
const SAYS: Record<string, [forward: string, back: string]> = {
  sells: ["sells", "sold by"],
  serves: ["is made for", "is a buyer of"],
  competes_with: ["competes with", "listed as a competitor of"],
  tracks: ["tracks", "tracked by"],
  holds: ["holds the prompt", "in the topic"],
  named: ["AI answers named", "named in AI answers to"],
  cited: ["AI answers cited", "cited in AI answers to"],
  recommended: ["AI recommended", "recommended in AI answers to"],
  owns: ["owns the page", "owned by"],
  lands_on: ["lands on", "reached from the search"],
  targets: ["targets the search", "targeted by the piece"],
  became: ["is live at", "is the live page of"],
  updates: ["updates", "being updated by"],
  answers: ["written to answer", "answered by the piece"],
  about: ["is about", "has the Knowledge page"],
  mentions: ["mentions", "mentioned in"],
  runs: ["runs", "run by"],
  sends: ["sends", "sent for"],
  uses: ["is connected to", "connected by"],
};
export const says = (kind: string, forward: boolean) => SAYS[kind]?.[forward ? 0 : 1] ?? kind;
const COUNTED = new Set(["named", "cited", "recommended"]);

const linkRow = (l: Link, t: Thing) => ({
  ...brief(t),
  ...(COUNTED.has(l.kind) ? { answers: l.times, by_ai: l.data.by_ai, last_seen: l.seen_last } : l.kind === "lands_on" ? { times_shown_on_google: l.data.shown } : {}),
  ...(l.how === "name" && l.kind === "mentions" ? { how_we_know: "the name is in the text" } : l.how === "ai" ? { how_we_know: "Zippie's guess" } : {}),
});

/** One thing and everything it links to, grouped by how, the strongest links first. */
export function look(g: Graph, t: Thing, per = 10) {
  const linked: Record<string, { total: number; top: ReturnType<typeof linkRow>[] }> = {};
  for (const [list, forward] of [[outOf(g, t.key), true], [intoOf(g, t.key), false]] as const) {
    for (const l of list) {
      const other = g.things.get(forward ? l.to_key : l.from_key);
      if (!other) continue;
      const group = (linked[says(l.kind, forward)] ??= { total: 0, top: [] });
      group.total++;
      if (group.top.length < per) group.top.push(linkRow(l, other));
    }
  }
  return { ...brief(t), ...(typeof t.data.answers === "number" ? { answers_read: t.data.answers } : {}), linked };
}

/**
 * The shortest ways from one thing to another. Paths don't pass through the brand or a topic: everything hangs off
 * those, so a path through them says nothing.
 */
export function trace(g: Graph, from: Thing, to: Thing, maxSteps = 4, maxPaths = 5): { steps: number; paths: { from: string; says: string; to: string; answers?: number }[][] } {
  const dist = new Map<string, number>([[from.key, 0]]);
  const back = new Map<string, { prev: string; l: Link; forward: boolean }[]>();
  let edge = [from.key];
  for (let d = 1; d <= maxSteps && edge.length && !dist.has(to.key); d++) {
    const next = new Set<string>();
    for (const k of edge) {
      const t = g.things.get(k)!;
      if (k !== from.key && (t.kind === "brand" || t.kind === "topic")) continue;
      for (const [list, forward] of [[outOf(g, k), true], [intoOf(g, k), false]] as const) {
        for (const l of list) {
          const other = forward ? l.to_key : l.from_key;
          if (!g.things.has(other) || (dist.has(other) && dist.get(other) !== d)) continue;
          dist.set(other, d);
          next.add(other);
          if (!back.has(other)) back.set(other, []);
          back.get(other)!.push({ prev: k, l, forward });
        }
      }
    }
    edge = [...next];
  }
  if (!dist.has(to.key) || from.key === to.key) return { steps: 0, paths: [] };
  type Step = { from: string; says: string; to: string; answers?: number };
  const paths: Step[][] = [];
  const walk = (key: string, tail: Step[]) => {
    if (paths.length >= maxPaths) return;
    if (key === from.key) return void paths.push(tail);
    for (const b of [...(back.get(key) ?? [])].sort((x, y) => y.l.times - x.l.times)) {
      const step = { from: g.things.get(b.prev)!.name, says: says(b.l.kind, b.forward), to: g.things.get(key)!.name, ...(COUNTED.has(b.l.kind) ? { answers: b.l.times } : {}) };
      walk(b.prev, [step, ...tail]);
    }
  };
  walk(to.key, []);
  return { steps: dist.get(to.key)!, paths };
}

const names = (g: Graph, ls: Link[], end: "from_key" | "to_key", n = 3) => ls.slice(0, n).map((l) => g.things.get(l[end])?.name ?? "").filter(Boolean);

/** What should be linked and isn't, the biggest gaps first. */
export function missing(g: Graph, limit = 15) {
  const you = brandThing(g);
  const rows = <T,>(list: T[]) => ({ total: list.length, top: list.slice(0, limit) });
  const answered = ofKind(g, "prompt").filter((t) => Number(t.data.answers) > 0);
  const byAnswers = (a: Thing, b: Thing) => Number(b.data.answers) - Number(a.data.answers);
  const rivalsOf = (t: Thing) => outOf(g, t.key, "named").filter((l) => l.to_key !== you?.key);
  const pieceAbout = (key: string) => intoOf(g, key).filter((l) => ["mentions", "answers"].includes(l.kind) && g.things.get(l.from_key)?.kind === "piece");
  const cards = ofKind(g, "prompt").some((t) => outOf(g, t.key, "recommended").length);
  return {
    prompts_that_never_name_you: rows(
      answered
        .filter((t) => !outOf(g, t.key, "named").some((l) => l.to_key === you?.key))
        .sort(byAnswers)
        .map((t) => ({ id: t.key, prompt: t.name, answers: t.data.answers, named_instead: names(g, rivalsOf(t), "to_key"), cited: names(g, outOf(g, t.key, "cited"), "to_key"), piece_planned: names(g, pieceAbout(t.key), "from_key", 1)[0] ?? null })),
    ),
    prompts_that_never_cite_your_site: rows(
      answered
        .filter((t) => outOf(g, t.key, "cited").length && !outOf(g, t.key, "cited").some((l) => g.things.get(l.to_key)?.kind === "page"))
        .sort(byAnswers)
        .map((t) => ({ id: t.key, prompt: t.name, answers: t.data.answers, cited: names(g, outOf(g, t.key, "cited"), "to_key") })),
    ),
    competitors_with_no_piece: rows(
      ofKind(g, "competitor")
        .filter((t) => !t.data.unsure && !pieceAbout(t.key).length)
        .map((t) => ({ id: t.key, competitor: t.name, named_in_answers: intoOf(g, t.key, "named").reduce((n, l) => n + l.times, 0) }))
        .filter((t) => t.named_in_answers > 0)
        .sort((a, b) => b.named_in_answers - a.named_in_answers),
    ),
    products_with_no_piece: rows(ofKind(g, "product").filter((t) => t.ref && !pieceAbout(t.key).length).map((t) => ({ id: t.key, product: t.name }))),
    ...(cards ? { products_ai_never_recommends: rows(ofKind(g, "product").filter((t) => t.ref && !intoOf(g, t.key, "recommended").length).map((t) => ({ id: t.key, product: t.name }))) } : {}),
  };
}

/** What AI answers started or stopped naming and citing since a day. */
export function changed(g: Graph, since: string, limit = 15) {
  const you = brandThing(g);
  const all = [...g.out.values()].flat().filter((l) => (l.kind === "named" || l.kind === "cited") && l.seen_first && l.seen_last);
  const start = all.reduce((d, l) => (l.seen_first! < d ? l.seen_first! : d), "9999-12-31");
  // Seen only from the first day on record: it can't be called new.
  if (!all.length || start >= since) return { note: `There are no AI answers from before ${since} to compare with.` };
  // By thing: the first and last time any prompt's answers had it.
  const seen = new Map<string, { first: string; last: string; times: number }>();
  for (const l of all) {
    const was = seen.get(l.to_key);
    if (!was) seen.set(l.to_key, { first: l.seen_first!, last: l.seen_last!, times: l.times });
    else {
      if (l.seen_first! < was.first) was.first = l.seen_first!;
      if (l.seen_last! > was.last) was.last = l.seen_last!;
      was.times += l.times;
    }
  }
  const pick = (kinds: Kind[], ok: (s: { first: string; last: string; times: number }) => boolean) => {
    const list = [...seen].filter(([k, s]) => kinds.includes(g.things.get(k)?.kind as Kind) && ok(s)).sort((a, b) => b[1].times - a[1].times);
    return { total: list.length, top: list.slice(0, limit).map(([k, s]) => ({ ...brief(g.things.get(k)!), answers: s.times, first_seen: s.first, last_seen: s.last })) };
  };
  const isNew = (s: { first: string }) => s.first >= since;
  // Once is noise: only something named or cited a few times can be said to be gone.
  const isGone = (s: { last: string; times: number }) => s.last < since && s.times >= 3;
  const mine = all.filter((l) => l.kind === "named" && l.to_key === you?.key);
  const prompts = (ls: Link[]) => ({ total: ls.length, top: ls.slice(0, limit).map((l) => ({ id: l.from_key, prompt: g.things.get(l.from_key)?.name ?? "", answers: l.times, first_seen: l.seen_first, last_seen: l.seen_last })) });
  return {
    since,
    prompts_that_started_naming_you: prompts(mine.filter((l) => l.seen_first! >= since)),
    prompts_that_stopped_naming_you: prompts(mine.filter((l) => l.seen_last! < since)),
    competitors_new_in_answers: pick(["competitor"], isNew),
    competitors_gone_from_answers: pick(["competitor"], isGone),
    your_pages_newly_cited: pick(["page"], isNew),
    your_pages_no_longer_cited: pick(["page"], isGone),
    sources_newly_cited: pick(["source"], isNew),
    sources_no_longer_cited: pick(["source"], isGone),
  };
}

/** The few lines about the open brand that Zippie reads before every answer. */
export function brandBrief(g: Graph, day: string): string {
  const you = brandThing(g);
  if (!you) return "";
  const some = (list: string[], n: number) => (list.length > n ? `${list.slice(0, n).join("; ")} and ${list.length - n} more` : list.join("; "));
  const linked = (kind: string) => outOf(g, you.key, kind).map((l) => g.things.get(l.to_key)!).filter(Boolean);
  const prompts = ofKind(g, "prompt");
  const answers = prompts.reduce((n, t) => n + (Number(t.data.answers) || 0), 0);
  const count = (key: string, kind: string) => intoOf(g, key, kind).reduce((n, l) => n + l.times, 0);
  const rivals = ofKind(g, "competitor").map((t) => ({ t, n: count(t.key, "named") })).sort((a, b) => b.n - a.n);
  const sites = new Map<string, number>();
  for (const s of ofKind(g, "source")) sites.set(String(s.data.domain), (sites.get(String(s.data.domain)) ?? 0) + count(s.key, "cited"));
  const line = (label: string, text: string) => (text ? `- ${label}: ${text}.` : "");
  return [
    `${you.name} (${you.data.domain}), from its knowledge graph on ${day}. AI answers count the last 90 days.`,
    line("Sells", some(linked("sells").map((t) => t.name), 8)),
    line("Buyers", some(linked("serves").map((t) => t.name), 4)),
    line("Tracks", some(linked("tracks").filter((t) => t.kind === "topic").map((t) => `${t.name} (${outOf(g, t.key, "holds").length} prompts)`), 8)),
    answers ? line("AI answers read", `${answers}, and ${count(you.key, "named")} named ${you.name}`) : "",
    line("Named most beside it", rivals.filter((r) => r.n).slice(0, 8).map((r) => `${r.t.name} ${r.n}`).join(", ")),
    line("Sites cited most", [...sites].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([d, n]) => `${d} ${n}`).join(", ")),
    line("On record", (["product", "page", "search", "piece", "knowledge", "automation", "report", "connection"] as Kind[]).map((k) => [ofKind(g, k).length, k] as const).filter(([n]) => n).map(([n, k]) => `${n} ${k === "search" ? (n === 1 ? "search" : "searches") : k === "knowledge" ? (n === 1 ? "Knowledge page" : "Knowledge pages") : n === 1 ? k : `${k}s`}`).join(", ")),
  ].filter(Boolean).join("\n");
}
