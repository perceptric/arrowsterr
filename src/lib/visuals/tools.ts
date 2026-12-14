// The tools the visual agent calls (docs/draft-visuals-design.md, section 4): read the article, find and picture
// pages, draw charts and diagrams, and record where each visual goes and what is left as a note.
// Tools change ctx.state in place and nothing else: the runtime saves that same object with each batch of results.
// Only queueShot and queueDraw reach outside it. Pure: the network, the cache and the worker queue come in through
// ctx, so tests run offline.
import { MAX_RENDERS, MAX_TAKES_PER_URL } from "../agent/limits.ts";
import type { Tool, ToolResult, WorkerRow } from "../agent/types.ts";
import { cleanSpec, DRAWN_KINDS, IMAGE_SPEC_SCHEMA, LIMITS, SHOT, WIDTH, type DrawnKind, type ImageSpec } from "../imageTemplates.ts";
import { numbers, unsupportedNumbers } from "../writerImages.ts";
import { refOf } from "./parts.ts";
import type { Part, PartRef, Placement, Visual, VisualNote, Where } from "./types.ts";

const ALT_MAX = 160;
const ALT_OPENERS = ["Image of", "Picture of"];
const MAX_LINKS = 40; // links find_pages returns
const LINKS_CHECKED = 200; // links find_pages vets at most, so a page with thousands stays quick
const AFTER = "after:";
const NO_IMAGE = "the image wasn't made";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type VisualState = {
  placements: Placement[];
  notes: VisualNote[];
  renders: number; // screenshots and drawings asked for, cached ones too
  takes: Record<string, number>; // screenshots per vetted URL
  visuals: Record<string, Visual>; // every visual made in this run, by id (v1, v2, ...)
  headingCount: number;
  parts: PartRef[]; // the parts as the map named them at the start: part ids mean these for the whole run
  summary?: string; // finish's one line
  finishChecked?: boolean; // finish has looked for tool parts without a screenshot once: it never pushes back twice
  skipped?: SkippedPart[]; // parts finish was told to leave out on purpose, with why
};
export type SkippedPart = { part: string; why: string };
export type VisualCtx = {
  parts: Part[]; // state.parts, each with its text and visuals from the latest copy of the article
  articleText: string;
  state: VisualState;
  vet: (url: string) => Promise<{ ok: true; url: string } | { ok: false; why: string }>;
  links: (url: string) => Promise<{ text: string; url: string }[]>;
  /** A cached shot comes back at once; its id is replaced by the run's next one. */
  queueShot: (url: string, focus: string) => Promise<{ cached: Visual & { title: string; focusFound: boolean } } | { rowId: string }>;
  queueDraw: (spec: ImageSpec) => Promise<{ rowId: string }>;
  /** The run's clock, for the month in a screenshot's caption. Defaults to the system clock. */
  now?: () => number;
};
/** What resume reads from a done worker row's meta: the image size, and what the worker saw on a screenshot's page. */
export type RowMeta = { width?: number; height?: number; title?: string; finalUrl?: string; focusFound?: boolean };

type DrawKind = Exclude<DrawnKind, "featured">;
type Link = { text: string; url: string };

const DRAW_KINDS = DRAWN_KINDS.filter((k): k is DrawKind => k !== "featured");
const isDrawKind = (k: unknown): k is DrawKind => DRAW_KINDS.some((d) => d === k);

const refuse = (text: string): ToolResult => ({ content: text, isError: true });
const ok = (text: string): ToolResult => ({ content: text });
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const positive = (v: unknown, fallback: number) => (typeof v === "number" && v > 0 ? v : fallback);
const imageResult = (src: string, text: string): ToolResult => ({
  content: [{ type: "image", source: { type: "url", url: src } }, { type: "text", text }],
});

/** "December 2026": the month the run is in, as a screenshot caption names it. */
const monthOf = (now: number) => {
  const date = new Date(now);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};
const hasMonth = (caption: string) => MONTHS.some((m) => new RegExp(`\\b${m}\\b`, "i").test(caption));
const monthNow = (ctx: VisualCtx) => monthOf((ctx.now ?? Date.now)());

/** Why alt text won't do, or null when it is fine: it must say something, fit in 160 characters and not open with "Image of". */
export function altProblem(alt: string): string | null {
  const text = alt.trim();
  if (!text) return "The alt text is empty. Say in one plain sentence what the image shows.";
  if (text.length > ALT_MAX) return `The alt text is over ${ALT_MAX} characters. Say what the image shows in one short sentence.`;
  const opener = ALT_OPENERS.find((o) => text.toLowerCase().startsWith(o.toLowerCase()));
  return opener ? `Alt text can't start with "${opener}". Start with what it shows, like "Intercom pricing page with three plans".` : null;
}

// ─────────────── parts and visuals ───────────────
const partOf = (ctx: VisualCtx, id: string) => ctx.parts.find((p) => p.id === id);
const noPart = (ctx: VisualCtx, id: string) => refuse(`There is no part "${id}". The parts are ${ctx.parts.map((p) => p.id).join(", ")}.`);
const visualOf = (state: VisualState, id: string) => (Object.hasOwn(state.visuals, id) ? state.visuals[id] : undefined);

/** Keeps a visual under the run's next id. Ids are never reused: remove takes back a placement, not the visual. */
function addVisual(state: VisualState, v: Omit<Visual, "id">): Visual {
  const visual: Visual = { id: `v${Object.keys(state.visuals).length + 1}`, ...v };
  Object.assign(state.visuals, { [visual.id]: visual });
  return visual;
}

/** "top", "end" or "after: <words>", in any case. Null for anything else. */
function whereOf(raw: string): Where | null {
  const low = raw.toLowerCase();
  if (low === "top" || low === "end") return { at: low };
  if (!low.startsWith(AFTER)) return null;
  const words = raw.slice(AFTER.length).trim();
  return words ? { at: "after", words } : null;
}

// ─────────────── worker rows ───────────────
/** The image of a settled row, or why there is none. */
function rowImage(rows: WorkerRow[]): { src: string; meta: Record<string, unknown> } | { error: string } {
  const row = rows.at(0);
  if (row?.status === "done" && row.public_url) return { src: row.public_url, meta: row.meta };
  return { error: row?.error || NO_IMAGE };
}

/** A row that doesn't give its size reads as the worker's usual frame, as writerImages does. */
const sizeOf = (meta: RowMeta) => ({ width: positive(meta.width, WIDTH), height: positive(meta.height, SHOT.height) });

function countRender(state: VisualState) {
  Object.assign(state, { renders: state.renders + 1 });
}

const RENDERS_FULL = `This run has made ${MAX_RENDERS} images, the most it can. Place what you have, leave notes for the rest, then finish.`;

// ─────────────── read_part, find_pages ───────────────
const readPart: Tool<VisualCtx> = {
  name: "read_part",
  description: "Read the full text of one part of the article. Use it when the map cuts a part short ([cut: read_part p2]) or you need all its words. Returns the part's text.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["part"],
    properties: { part: { type: "string", description: "The part's id from the map, like p2." } },
  },
  run: async (input, ctx) => {
    const part = partOf(ctx, str(input.part));
    if (!part) return noPart(ctx, str(input.part));
    return ok(part.body || `${part.id} has no text.`);
  },
};

const unique = (links: Link[]) => links.filter((l, i) => links.findIndex((x) => x.url === l.url) === i);

/** The first MAX_LINKS links vet passes, in order, vetting only as many as it takes. */
async function vettedLinks(links: Link[], vet: VisualCtx["vet"], kept: Link[] = []): Promise<Link[]> {
  const need = MAX_LINKS - kept.length;
  if (need <= 0 || !links.length) return kept;
  const batch = await Promise.all(
    links.slice(0, need).map(async (l): Promise<Link | null> => {
      const v = await vet(l.url);
      return v.ok ? { text: l.text, url: v.url } : null;
    }),
  );
  return vettedLinks(links.slice(need), vet, [...kept, ...batch.filter((l): l is Link => l !== null)]);
}

const findPages: Tool<VisualCtx> = {
  name: "find_pages",
  description: `List the links on a web page with their text, to find the page that fits a part: the pricing page, a feature page. Use it when you know a site but not the page to picture. Returns up to ${MAX_LINKS} links that may be pictured, the ones with your looking_for words first.`,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["url"],
    properties: {
      url: { type: "string", description: "The page to read, usually the site's homepage." },
      looking_for: { type: "string", description: "Words for the page you want, like \"pricing\". Links with them come first." },
    },
  },
  run: async (input, ctx) => {
    const page = await ctx.vet(str(input.url));
    if (!page.ok) return refuse(`Can't read ${str(input.url) || "that page"}: ${page.why}`);
    const words = str(input.looking_for).toLowerCase().split(" ").filter(Boolean);
    const hits = (l: Link) => words.some((w) => `${l.text} ${l.url}`.toLowerCase().includes(w));
    const all = unique(await ctx.links(page.url));
    const found = await vettedLinks([...all.filter(hits), ...all.filter((l) => !hits(l))].slice(0, LINKS_CHECKED), ctx.vet);
    if (!found.length) return ok(`No links on ${page.url} can be pictured.`);
    return ok([`Links on ${page.url}:`, ...found.map((l) => `- ${l.text.trim() || "(no text)"}  ${l.url}`)].join("\n"));
  },
};

// ─────────────── screenshot ───────────────
function shotText(id: string, facts: { title: string; url: string; focus: string; focusFound: boolean; cached: boolean; month: string }): string {
  const focus = facts.focusFound ? "Focus found: yes." : "Focus found: no, so this is the top of the page.";
  const page = facts.title || new URL(facts.url).hostname;
  return [`Visual ${id}.`, `Page title: ${facts.title || "none"}.`, facts.focus ? focus : "", facts.cached ? "From the cache." : "", `Caption to use: ${page}, ${facts.month}`].filter(Boolean).join(" ");
}

const screenshot: Tool<VisualCtx> = {
  name: "screenshot",
  description: `Take a picture of a public web page. With focus words, the picture is cut around the first spot on the page that shows them. Returns the picture, which you see, with its visual id for place, the page title and whether the focus words were found. Or why it failed. Look at every picture: if a pop-up covers the page, it asks for a login, shows an error or is the wrong page, take it again with other focus words or another page. At most ${MAX_TAKES_PER_URL} pictures of one page.`,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["url", "why"],
    properties: {
      url: { type: "string", description: "The page's full address." },
      focus: { type: "string", description: "Words shown on the page where the picture should be, like a plan name. Leave out for the top of the page." },
      why: { type: "string", description: "One line: what the picture shows the reader of this part." },
    },
  },
  run: async (input, ctx) => {
    const asked = str(input.url);
    if (!asked) return refuse("Give the page's address in url.");
    const vetted = await ctx.vet(asked);
    if (!vetted.ok) return refuse(`Can't take a picture of ${asked}: ${vetted.why}`);
    const { url } = vetted;
    const { state } = ctx;
    const takes = state.takes[url] ?? 0;
    if (takes >= MAX_TAKES_PER_URL) return refuse(`You've taken ${MAX_TAKES_PER_URL} pictures of ${url}, the most for one page. Try another page, or leave a note.`);
    if (state.renders >= MAX_RENDERS) return refuse(RENDERS_FULL);
    const focus = str(input.focus);
    const got = await ctx.queueShot(url, focus);
    Object.assign(state.takes, { [url]: takes + 1 });
    countRender(state);
    if ("rowId" in got) return { waitFor: [got.rowId] };
    const shot = got.cached;
    const visual = addVisual(state, { kind: "screenshot", src: shot.src, width: shot.width, height: shot.height, url: shot.url ?? url });
    return imageResult(shot.src, shotText(visual.id, { title: shot.title, url: visual.url ?? url, focus, focusFound: shot.focusFound, cached: true, month: monthNow(ctx) }));
  },
  resume: async (input, rows, ctx) => {
    const got = rowImage(rows);
    if ("error" in got) return refuse(`Failed: ${got.error}`);
    const meta: RowMeta = got.meta;
    const url = typeof meta.finalUrl === "string" && meta.finalUrl ? meta.finalUrl : str(input.url);
    const visual = addVisual(ctx.state, { kind: "screenshot", src: got.src, ...sizeOf(meta), url });
    const title = typeof meta.title === "string" ? meta.title : "";
    return imageResult(got.src, shotText(visual.id, { title, url, focus: str(input.focus), focusFound: meta.focusFound === true, cached: false, month: monthNow(ctx) }));
  },
};

// ─────────────── draw ───────────────
const SPEC_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: IMAGE_SPEC_SCHEMA.required.filter((k) => k !== "kind"),
  properties: Object.fromEntries(Object.entries(IMAGE_SPEC_SCHEMA.properties).filter(([k]) => k !== "kind")),
};
const parts = (k: DrawKind) => `${LIMITS[k].min} to ${LIMITS[k].max}`;
const NO_KIND = `kind must be one of ${DRAW_KINDS.join(", ")}.`;

/** Every text of a spec, so a number can be shown the way the spec wrote it. */
const specTexts = (s: ImageSpec) => [...s.items.flatMap((i) => [i.value, i.label, i.text]), s.title, s.subtitle, ...s.columns.flatMap((c) => [c.title, ...c.points])];
/** The bare number, then the spec text holding that whole number: 49 (in "$49"), never the "$149" that has its digits. */
const shownAs = (n: string, s: ImageSpec) => {
  const text = specTexts(s).find((t) => numbers(t).includes(n));
  return text ? `${n} (in "${text}")` : n;
};

/** The spec as an object. A model may send it as a JSON string; one that doesn't parse is told so, not "no title". */
function specOf(raw: unknown): { spec: unknown } | { error: string } {
  if (typeof raw !== "string") return { spec: raw };
  try {
    return { spec: JSON.parse(raw) };
  } catch (e) {
    return { error: `The spec isn't valid JSON (${e instanceof Error ? e.message : "parse error"}). Send spec as an object, not a string.` };
  }
}

const draw: Tool<VisualCtx> = {
  name: "draw",
  description: [
    "Draw a chart or diagram in the brand's look. You give only the words and numbers in a spec; the image is drawn from it. Every number must be one the article gives.",
    "Returns the image, which you see, with its visual id for place. Or what's wrong with the spec, so you can fix it and draw again.",
    "How each kind uses the spec:",
    `- chart: items are the bars (${parts("chart")}). label is the thing, value the number as the reader should see it ("$39/mo", "38%"), text an optional short note. highlight is the label of the one bar the part is about. source names where the numbers come from.`,
    `- steps: items in order (${parts("steps")}), each a label of 2 to 5 words and a text of one plain sentence.`,
    `- comparison: columns (${parts("comparison")}), each a title and 1 to 6 short points.`,
    `- checklist: items (${parts("checklist")}), each a short check as label and an optional text.`,
    `- anatomy: items (${parts("anatomy")}), the parts from top to bottom, each a label and a text saying what that part does.`,
    "Leave what a kind doesn't use empty (\"\" or []). source is empty unless the image shows numbers. Titles under 70 characters, labels under 40, texts under 140. Plain words.",
  ].join("\n"),
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["kind", "spec"],
    properties: { kind: { type: "string", enum: DRAW_KINDS }, spec: SPEC_SCHEMA },
  },
  run: async (input, ctx) => {
    const { kind } = input;
    if (!isDrawKind(kind)) return refuse(NO_KIND);
    if (ctx.state.renders >= MAX_RENDERS) return refuse(RENDERS_FULL);
    const given = specOf(input.spec);
    if ("error" in given) return refuse(given.error);
    const clean = cleanSpec(given.spec, kind);
    if (!clean.ok) return refuse(`The ${kind} can't be drawn: ${clean.error} Fix the spec and call draw again.`);
    const bad = unsupportedNumbers(clean.spec, ctx.articleText);
    if (bad.length) return refuse(`These numbers aren't in the article: ${bad.map((n) => shownAs(n, clean.spec)).join(", ")}. Use only numbers the article gives.`);
    const { rowId } = await ctx.queueDraw(clean.spec);
    countRender(ctx.state);
    return { waitFor: [rowId] };
  },
  resume: async (input, rows, ctx) => {
    const { kind } = input;
    if (!isDrawKind(kind)) return refuse(NO_KIND);
    const got = rowImage(rows);
    if ("error" in got) return refuse(`Failed: ${got.error}`);
    const visual = addVisual(ctx.state, { kind, src: got.src, ...sizeOf(got.meta) });
    return imageResult(got.src, `Visual ${visual.id}: the ${kind}.`);
  },
};

// ─────────────── place, remove, note, finish ───────────────
const MIN_NUMBERS = 3;
const SAME_SHARE = 0.6;
// A number in alt text: matches "$0.99" as 0.99, "1,499" as 1,499 and "$1" as 1; skips the words around them.
// Tester: https://regex101.com/?regex=%5Cd%5B%5Cd%2C%5D*(%3F%3A%5C.%5Cd%2B)%3F&testString=Intercom%20%240.99%2C%20Zendesk%20%241%2C499
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

/** The distinct values of the numbers in a text: "$1" and "$1.00" are the same, so are "1,499" and "1499". */
const numbersIn = (text: string): Set<number> => new Set([...text.matchAll(NUMBER)].map((m) => Number(m[0].replaceAll(",", ""))));

/** A picture of this article or this run whose alt holds most of a new chart's numbers: its part and alt. Null when none, or the chart has too few numbers. */
function repeatOf(ctx: VisualCtx, alt: string): { part: string; alt: string } | null {
  const mine = [...numbersIn(alt)];
  if (mine.length < MIN_NUMBERS) return null;
  const others = [
    ...ctx.parts.flatMap((p) => p.seen.map((i) => ({ part: p.id, alt: i.alt }))),
    ...ctx.state.placements.map((pl) => ({ part: pl.part.id, alt: pl.alt })),
  ];
  return others.find((o) => {
    const theirs = numbersIn(o.alt);
    return mine.filter((n) => theirs.has(n)).length >= mine.length * SAME_SHARE;
  }) ?? null;
}

const place: Tool<VisualCtx> = {
  name: "place",
  description: `Put a visual you made with screenshot or draw into a part of the article. It goes in when you finish. Returns ok, or why not: the part or visual doesn't exist, the part already has that picture, the visual is placed already, or the alt text is empty, over ${ALT_MAX} characters or starts with "Image of".`,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["visual", "part", "where", "alt", "caption"],
    properties: {
      visual: { type: "string", description: "The visual's id, like v1." },
      part: { type: "string", description: "The part's id from the map, like p2." },
      where: { type: "string", description: "\"top\" (right under the heading), \"end\" (after the part's last block) or \"after: <a few words from the paragraph it should follow>\", like \"after: Fin costs $0.99\"." },
      alt: { type: "string", description: "One plain sentence saying what the image shows, with its numbers." },
      caption: { type: "string", description: "A screenshot names the page and the month (\"Intercom pricing page, December 2026\"). A chart names its source." },
    },
  },
  run: async (input, ctx) => {
    const { state } = ctx;
    const part = partOf(ctx, str(input.part));
    if (!part) return noPart(ctx, str(input.part));
    const visual = visualOf(state, str(input.visual));
    if (!visual) return refuse(`There is no visual "${str(input.visual)}". Use the id screenshot or draw gave you.`);
    const where = whereOf(str(input.where));
    if (!where) return refuse("where must be \"top\", \"end\" or \"after: <a few words from the paragraph>\".");
    const alt = str(input.alt);
    const problem = altProblem(alt);
    if (problem) return refuse(problem);
    const caption = str(input.caption);
    if (visual.kind === "screenshot" && !hasMonth(caption)) return refuse(`A screenshot's caption names the page and the month, like "Intercom pricing page, ${monthNow(ctx)}". Add the month and place it again.`);
    const repeat = visual.kind === "screenshot" ? null : repeatOf(ctx, alt);
    if (repeat) return refuse(`${repeat.part} already has a picture with these numbers: "${repeat.alt}". Don't add the same numbers twice. Place something else, or skip it.`);
    const placed = state.placements.find((pl) => pl.visual.id === visual.id);
    if (placed) return refuse(`${visual.id} is placed in ${placed.part.id} already. To move it, remove it first.`);
    const inPart = part.visuals.includes(visual.src) || state.placements.some((pl) => pl.part.id === part.id && pl.visual.src === visual.src);
    if (inPart) return refuse(`${part.id} already has this picture.`);
    state.placements.push({ visual, part: refOf(part), where, alt, caption });
    return ok(`Placed ${visual.id} in ${part.id}.`);
  },
};

const remove: Tool<VisualCtx> = {
  name: "remove",
  description: "Take back a visual you placed in this run. Images that were in the article before the run stay. Returns ok; you can place the visual again after.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["visual"],
    properties: { visual: { type: "string", description: "The visual's id, like v1." } },
  },
  run: async (input, ctx) => {
    const { state } = ctx;
    const id = str(input.visual);
    const kept = state.placements.filter((pl) => pl.visual.id !== id);
    if (kept.length === state.placements.length) return refuse(`"${id}" isn't placed. remove only takes back visuals you placed in this run.`);
    Object.assign(state, { placements: kept });
    return ok(`Removed ${id}.`);
  },
};

const note: Tool<VisualCtx> = {
  name: "note",
  description: "Leave a note for a person in a part of the article, for a visual you couldn't make: say what to add and why. It shows as a yellow note in the editor. Returns ok.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["part", "text"],
    properties: {
      part: { type: "string", description: "The part's id from the map, like p2." },
      text: { type: "string", description: "What to add and why, like \"Add a screenshot of the Fin inbox: the login page blocked it.\"" },
    },
  },
  run: async (input, ctx) => {
    const part = partOf(ctx, str(input.part));
    if (!part) return noPart(ctx, str(input.part));
    const text = str(input.text);
    if (!text) return refuse("The note is empty. Say what a person should add and why.");
    ctx.state.notes.push({ part: refOf(part), text });
    return ok(`Note left in ${part.id}.`);
  },
};

const FINISHED = "Finished.";
const SCREENSHOT_KIND = "screenshot";
const MISSED_INTRO =
  "These parts sit in the same list as a tool you took a screenshot of and have no visual yet:";
const MISSED_ADVICE = [
  "In a list of tools, each tool's part gets a screenshot of its own page (the page that fits the article).",
  "When a part has no link to the tool's site, use find_pages on the tool's homepage domain.",
  "If a part isn't a tool, or its page is behind a login, name it in skip with the reason, or leave a note.",
  "Then call finish again.",
].join(" ");

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isSkipped = (v: unknown): v is SkippedPart => isRecord(v) && typeof v.part === "string" && typeof v.why === "string";
const skipsIn = (v: unknown): SkippedPart[] =>
  (Array.isArray(v) ? v : []).filter(isSkipped).map((e) => ({ part: e.part.trim(), why: e.why.trim() })).filter((e) => e.part);
const sameParents = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);

/** Parts in the same list as a part that got a screenshot this run, with nothing yet: no placement, article visual, note or skip. */
function missedParts(ctx: VisualCtx): Part[] {
  const { placements, notes, skipped = [] } = ctx.state;
  const anchors = ctx.parts.filter((p) => placements.some((pl) => pl.part.id === p.id && pl.visual.kind === SCREENSHOT_KIND));
  const sibling = (p: Part) => anchors.some((a) => a.id !== p.id && a.level === p.level && sameParents(a.parents, p.parents));
  const handled = (p: Part) =>
    p.visuals.length > 0 || placements.some((pl) => pl.part.id === p.id) || notes.some((n) => n.part.id === p.id) || skipped.some((s) => s.part === p.id);
  return ctx.parts.filter((p) => sibling(p) && !handled(p));
}

const finish: Tool<VisualCtx> = {
  name: "finish",
  description:
    "End the run once every visual is placed or noted. The visuals you placed go into the article then. The first time you call it, it may answer with tool parts that sit in a list with a screenshot but have none yet: take them, or name them in skip (parts left out on purpose, with why), then call finish again. Returns ok.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary"],
    properties: {
      summary: { type: "string", description: "One line on what you added and what you left as notes." },
      skip: {
        type: "array",
        description: "Parts you leave without a visual on purpose, like a part that isn't a tool or whose page is behind a login.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["part", "why"],
          properties: {
            part: { type: "string", description: "The part's id from the map, like p6." },
            why: { type: "string", description: "A short reason." },
          },
        },
      },
    },
  },
  run: async (input, ctx) => {
    const { state } = ctx;
    const skip = skipsIn(input.skip);
    if (skip.length) Object.assign(state, { skipped: [...(state.skipped ?? []), ...skip] });
    const checking = !state.finishChecked;
    Object.assign(state, { finishChecked: true });
    const missed = checking ? missedParts(ctx) : [];
    if (missed.length) return refuse([MISSED_INTRO, ...missed.map((p) => `${p.id} "${p.text}"`), MISSED_ADVICE].join("\n"));
    Object.assign(state, { summary: str(input.summary) });
    return ok(FINISHED);
  },
};

/** The visual agent's tools, in the order the skill names them. */
export function visualTools(): Tool<VisualCtx>[] {
  return [readPart, findPages, screenshot, draw, place, remove, note, finish];
}
