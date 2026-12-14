import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_RENDERS, MAX_TAKES_PER_URL } from "../src/lib/agent/limits.ts";
import type { Block, ToolOut, ToolResult, WorkerRow } from "../src/lib/agent/types.ts";
import { IMAGE_SPEC_SCHEMA, type ImageSpec } from "../src/lib/imageTemplates.ts";
import { altProblem, visualTools, type VisualCtx, type VisualState } from "../src/lib/visuals/tools.ts";
import { refOf } from "../src/lib/visuals/parts.ts";
import type { Part, Visual } from "../src/lib/visuals/types.ts";

const SHOT_W = 1440;
const SHOT_H = 1400;
const DRAW_W = 1600;
const DRAW_H = 900;
const HEADINGS = 2;
const H2 = 2;
const H3 = 3;
const ALT_OVER = 161;
const MAX_LINKS = 40;
const LINKS_ON_PAGE = 50;
const LINKS_CHECKED = 200;
const LINKS_HUGE = 500;
const DEC_2026 = Date.UTC(2026, 11, 14);
const PRICING = "https://intercom.com/pricing";
const SHOT_SRC = "https://img/shots/abc.webp";
const OLD_SRC = "https://img/old.webp";
const ARTICLE = "Intercom Fin costs $39 a month. Zendesk costs $55 a month. Fin answers in 3 steps.";
const TOOL_NAMES = ["read_part", "find_pages", "screenshot", "draw", "place", "remove", "note", "finish"];

const part = (over: Partial<Part> & Pick<Part, "id" | "level" | "text" | "index">): Part => ({
  parents: [], start: 0, end: 0, words: 0, links: [], visuals: [], seen: [], body: "", ...over,
});
const PARTS: Part[] = [
  part({ id: "p0", level: 0, text: "intro", index: -1, body: "Support tools compared." }),
  part({ id: "p1", level: H2, text: "Pricing", index: 0, body: "Intercom Fin costs $39 a month." }),
  part({ id: "p2", level: H3, text: "Intercom Fin", index: 1, parents: ["Pricing"], body: "Fin answers questions.", visuals: [OLD_SRC] }),
];

type Calls = { vet: string[]; links: string[]; shots: { url: string; focus: string }[]; draws: ImageSpec[] };
type ShotAnswer = Awaited<ReturnType<VisualCtx["queueShot"]>>;

const newState = (): VisualState => ({ placements: [], notes: [], renders: 0, takes: {}, visuals: {}, headingCount: HEADINGS });

/** A ctx with recording fakes. vet passes every URL unless `blocked` names it; queueShot answers with `shot`. */
function harness(over: { blocked?: (url: string) => string | null; shot?: (n: number) => ShotAnswer; links?: { text: string; url: string }[] } = {}) {
  const calls: Calls = { vet: [], links: [], shots: [], draws: [] };
  const ctx: VisualCtx = {
    parts: structuredClone(PARTS),
    articleText: ARTICLE,
    state: newState(),
    vet: async (url) => {
      calls.vet.push(url);
      const why = over.blocked?.(url) ?? null;
      return why ? { ok: false, why } : { ok: true, url };
    },
    links: async (url) => {
      calls.links.push(url);
      return over.links ?? [];
    },
    queueShot: async (url, focus) => {
      calls.shots.push({ url, focus });
      return over.shot?.(calls.shots.length) ?? { rowId: `r${calls.shots.length}` };
    },
    now: () => DEC_2026,
    queueDraw: async (spec) => {
      calls.draws.push(spec);
      return { rowId: `d${calls.draws.length}` };
    },
  };
  const tools = visualTools();
  const tool = (name: string) => {
    const t = tools.find((x) => x.name === name);
    assert.ok(t, `no tool ${name}`);
    return t;
  };
  const run = (name: string, input: Record<string, unknown>) => tool(name).run(input, ctx);
  const resume = (name: string, input: Record<string, unknown>, rows: WorkerRow[]) => {
    const r = tool(name).resume;
    assert.ok(r, `${name} has no resume`);
    return r(input, rows, ctx);
  };
  return { ctx, calls, run, resume, tool };
}

const asResult = (out: ToolOut): ToolResult => {
  assert.ok(!("waitFor" in out), "expected a result, got a pause");
  return out;
};
const blocksOf = (out: ToolOut): Block[] => {
  const r = asResult(out);
  return typeof r.content === "string" ? [{ type: "text", text: r.content }] : r.content;
};
const textOf = (out: ToolOut) => blocksOf(out).filter((b) => b.type === "text").map((b) => String(b.text)).join("\n");
const imageUrl = (out: ToolOut) => {
  const img = blocksOf(out).find((b) => b.type === "image");
  const source = img?.source as { type?: string; url?: string } | undefined;
  assert.equal(source?.type, "url");
  return source?.url;
};
const isError = (out: ToolOut) => asResult(out).isError === true;
const doneRow = (id: string, url: string, meta: Record<string, unknown>): WorkerRow => ({ id, status: "done", public_url: url, error: null, meta });
const failedRow = (id: string, error: string): WorkerRow => ({ id, status: "failed", public_url: null, error, meta: {} });
const cachedShot = (over: Partial<Visual> = {}): ShotAnswer => ({
  cached: { id: "cache-id", kind: "screenshot", src: SHOT_SRC, width: SHOT_W, height: SHOT_H, url: PRICING, title: "Pricing | Intercom", focusFound: true, ...over },
});
const chart = (values: [string, string][]) => ({
  title: "Monthly price",
  subtitle: "Per seat",
  source: "Pricing pages",
  items: values.map(([label, value]) => ({ label, text: "", value })),
  columns: [],
  highlight: "",
});

/** Adds a visual to the state as a finished draw would, and returns its id. */
async function drawOne(h: ReturnType<typeof harness>, src = "https://img/chart.webp"): Promise<string> {
  const input = { kind: "chart", spec: chart([["Intercom", "$39"], ["Zendesk", "$55"]]) };
  const out = await h.run("draw", input);
  assert.ok("waitFor" in out);
  const back = await h.resume("draw", input, [doneRow(out.waitFor[0], src, { width: DRAW_W, height: DRAW_H })]);
  const id = Object.keys(h.ctx.state.visuals).at(-1) ?? "";
  assert.ok(textOf(back).includes(`Visual ${id}:`));
  return id;
}

// ─────────────── the tool list ───────────────
test("visualTools gives the eight tools, each with a description and an object schema", () => {
  const tools = visualTools();
  assert.deepEqual(tools.map((t) => t.name), TOOL_NAMES);
  assert.ok(tools.every((t) => t.description.length > 0 && t.input_schema.type === "object"));
  assert.deepEqual(tools.filter((t) => t.resume).map((t) => t.name), ["screenshot", "draw"]);
});
test("draw's spec schema is IMAGE_SPEC_SCHEMA without kind", () => {
  const { tool } = harness();
  const schema = tool("draw").input_schema as { required: string[]; properties: { kind: { enum: string[] }; spec: { required: string[]; properties: Record<string, unknown> } } };
  const fields = Object.fromEntries(Object.entries(IMAGE_SPEC_SCHEMA.properties).filter(([k]) => k !== "kind"));
  assert.ok(!("kind" in fields) && "items" in fields);
  assert.deepEqual(schema.required, ["kind", "spec"]);
  assert.deepEqual(schema.properties.kind.enum, ["chart", "steps", "comparison", "checklist", "anatomy"]);
  assert.deepEqual(schema.properties.spec.properties, fields);
  assert.deepEqual(schema.properties.spec.required, IMAGE_SPEC_SCHEMA.required.filter((k) => k !== "kind"));
});

// ─────────────── read_part, find_pages ───────────────
test("read_part returns a part's full text and refuses an unknown part", async () => {
  const h = harness();
  assert.ok(textOf(await h.run("read_part", { part: "p2" })).includes("Fin answers questions."));
  const out = await h.run("read_part", { part: "p9" });
  assert.ok(isError(out));
  assert.ok(textOf(out).includes("p9"));
});
test("find_pages vets the page, keeps links vet passes, puts matches first and stops at 40", async () => {
  const links = [
    { text: "Private", url: "https://intercom.com/admin" },
    ...Array.from({ length: LINKS_ON_PAGE }, (_, i) => ({ text: `Post ${i}`, url: `https://intercom.com/blog/${i}` })),
    { text: "Pricing", url: PRICING },
    { text: "Pricing again", url: PRICING },
  ];
  const h = harness({ links, blocked: (url) => (url.endsWith("/admin") ? "robots.txt asks bots not to read this page." : null) });
  const out = await h.run("find_pages", { url: "https://intercom.com", looking_for: "pricing" });
  const lines = textOf(out).split("\n").filter((l) => l.startsWith("- "));
  assert.equal(lines.length, MAX_LINKS);
  assert.ok(lines[0].includes(PRICING));
  assert.equal(lines.filter((l) => l.includes(PRICING)).length, 1);
  assert.ok(!textOf(out).includes("/admin"));
  assert.deepEqual(h.calls.links, ["https://intercom.com"]);
  assert.equal(h.calls.vet[0], "https://intercom.com");
});
test("find_pages vets at most LINKS_CHECKED links, and a match deep in the page still comes first", async () => {
  const links = [
    ...Array.from({ length: LINKS_HUGE }, (_, i) => ({ text: `Post ${i}`, url: `https://intercom.com/blog/${i}` })),
    { text: "Pricing", url: PRICING },
  ];
  const h = harness({ links, blocked: (url) => (url.includes("/blog/") ? "robots.txt asks bots not to read this page." : null) });
  const out = await h.run("find_pages", { url: "https://intercom.com", looking_for: "Pricing" });
  assert.deepEqual(textOf(out).split("\n").filter((l) => l.startsWith("- ")), [`- Pricing  ${PRICING}`]);
  assert.equal(h.calls.vet.length, LINKS_CHECKED + 1); // the page, then the links
});
test("find_pages refuses a page vet rejects", async () => {
  const h = harness({ blocked: () => "That address points to a private network." });
  const out = await h.run("find_pages", { url: "http://10.0.0.1" });
  assert.ok(isError(out));
  assert.ok(textOf(out).includes("private network"));
  assert.deepEqual(h.calls.links, []);
});

// ─────────────── screenshot ───────────────
test("screenshot refuses a URL vet rejects", async () => {
  const h = harness({ blocked: () => "robots.txt asks bots not to read this page." });
  const out = await h.run("screenshot", { url: PRICING, focus: "Fin", why: "pricing" });
  assert.ok(isError(out));
  assert.ok(textOf(out).includes("robots.txt"));
  assert.deepEqual(h.calls.shots, []);
  assert.deepEqual(h.ctx.state.takes, {});
});
test("screenshot stops after MAX_TAKES_PER_URL takes of one URL", async () => {
  const h = harness();
  const takes = await Array.from({ length: MAX_TAKES_PER_URL }).reduce<Promise<ToolOut[]>>(
    async (done, _, i) => [...(await done), await h.run("screenshot", { url: PRICING, focus: `Fin ${i}`, why: "pricing" })],
    Promise.resolve([]),
  );
  assert.ok(takes.every((o) => "waitFor" in o));
  const out = await h.run("screenshot", { url: PRICING, focus: "Plans", why: "pricing" });
  assert.ok(isError(out));
  assert.ok(textOf(out).includes(String(MAX_TAKES_PER_URL)));
  assert.equal(h.calls.shots.length, MAX_TAKES_PER_URL);
  assert.equal(h.ctx.state.takes[PRICING], MAX_TAKES_PER_URL);
  const other = await h.run("screenshot", { url: "https://zendesk.com/pricing", why: "pricing" });
  assert.ok("waitFor" in other);
});
test("screenshot and draw stop at MAX_RENDERS", async () => {
  const h = harness();
  Object.assign(h.ctx.state, { renders: MAX_RENDERS });
  const shot = await h.run("screenshot", { url: PRICING, why: "pricing" });
  const drawn = await h.run("draw", { kind: "chart", spec: chart([["Intercom", "$39"], ["Zendesk", "$55"]]) });
  assert.ok(isError(shot) && isError(drawn));
  assert.ok(textOf(shot).includes(String(MAX_RENDERS)));
  assert.deepEqual([h.calls.shots.length, h.calls.draws.length], [0, 0]);
});
test("screenshot from the cache returns at once with an image block", async () => {
  const h = harness({ shot: () => cachedShot() });
  const out = await h.run("screenshot", { url: PRICING, focus: "Fin", why: "the Fin price" });
  assert.equal(imageUrl(out), SHOT_SRC);
  const text = textOf(out);
  assert.ok(text.includes("Visual v1"));
  assert.ok(text.includes("Page title: Pricing | Intercom"));
  assert.ok(text.includes("Focus found: yes"));
  assert.ok(text.includes("From the cache"));
  assert.deepEqual(h.ctx.state.visuals, { v1: { id: "v1", kind: "screenshot", src: SHOT_SRC, width: SHOT_W, height: SHOT_H, url: PRICING } });
  assert.deepEqual(h.calls.shots, [{ url: PRICING, focus: "Fin" }]);
  assert.equal(h.ctx.state.takes[PRICING], 1);
  assert.equal(h.ctx.state.renders, 1);
});
test("screenshot not in the cache pauses on its row", async () => {
  const h = harness();
  const input = { url: PRICING, focus: "Fin", why: "the Fin price" };
  const out = await h.run("screenshot", input);
  assert.deepEqual(out, { waitFor: ["r1"] });
  assert.deepEqual(h.ctx.state.visuals, {});

  const back = await h.resume("screenshot", input, [doneRow("r1", SHOT_SRC, { width: SHOT_W, height: SHOT_H, title: "Pricing", focusFound: false, finalUrl: "https://www.intercom.com/pricing" })]);
  assert.equal(imageUrl(back), SHOT_SRC);
  assert.ok(textOf(back).includes("Visual v1"));
  assert.ok(textOf(back).includes("Page title: Pricing"));
  assert.ok(textOf(back).includes("Focus found: no"));
  assert.ok(!textOf(back).includes("cache"));
  assert.deepEqual(h.ctx.state.visuals.v1, { id: "v1", kind: "screenshot", src: SHOT_SRC, width: SHOT_W, height: SHOT_H, url: "https://www.intercom.com/pricing" });
});
test("a screenshot without focus words says nothing about focus", async () => {
  const h = harness({ shot: () => cachedShot({}) });
  const out = await h.run("screenshot", { url: PRICING, why: "the plans" });
  assert.ok(!textOf(out).includes("Focus found"));
  assert.deepEqual(h.calls.shots, [{ url: PRICING, focus: "" }]);
});
test("a failed screenshot says why and adds no visual", async () => {
  const h = harness();
  const input = { url: PRICING, why: "pricing" };
  await h.run("screenshot", input);
  const back = await h.resume("screenshot", input, [failedRow("r1", "took too long")]);
  assert.ok(isError(back));
  assert.equal(textOf(back), "Failed: took too long");
  assert.deepEqual(h.ctx.state.visuals, {});
});
test("visual ids count every visual of the run, cached or rendered", async () => {
  const h = harness({ shot: (n) => (n === 1 ? cachedShot() : { rowId: "r2" }) });
  assert.equal(await drawOne(h), "v1");
  const cached = await h.run("screenshot", { url: PRICING, focus: "Fin", why: "pricing" });
  assert.ok(textOf(cached).includes("Visual v2"));
  const input = { url: "https://zendesk.com", why: "home" };
  await h.run("screenshot", input);
  const back = await h.resume("screenshot", input, [doneRow("r2", "https://img/z.webp", { width: SHOT_W, height: SHOT_H, title: "Zendesk" })]);
  assert.ok(textOf(back).includes("Visual v3"));
  assert.deepEqual(Object.keys(h.ctx.state.visuals), ["v1", "v2", "v3"]);
});

// ─────────────── draw ───────────────
test("draw refuses numbers the article doesn't have and says which", async () => {
  const h = harness();
  const out = await h.run("draw", { kind: "chart", spec: chart([["Intercom", "$49"], ["Zendesk", "$55"]]) });
  assert.ok(isError(out));
  assert.ok(textOf(out).includes("$49"));
  assert.ok(!textOf(out).includes("$55"));
  assert.deepEqual(h.calls.draws, []);
  assert.equal(h.ctx.state.renders, 0);
});
test("draw names the wrong number, not a right one that contains its digits", async () => {
  const h = harness();
  Object.assign(h.ctx, { articleText: "Pro costs $149 a month. Team costs $19." });
  const pro = await h.run("draw", { kind: "chart", spec: chart([["Pro", "$149"], ["Team", "$49"]]) });
  assert.ok(isError(pro));
  assert.ok(textOf(pro).includes("\"$49\""));
  assert.ok(!textOf(pro).includes("\"$149\""));
  const team = await h.run("draw", { kind: "chart", spec: chart([["Team", "$19"], ["Solo", "$9"]]) });
  assert.ok(isError(team));
  assert.ok(textOf(team).includes("\"$9\""));
  assert.ok(!textOf(team).includes("\"$19\""));
  assert.deepEqual(h.calls.draws, []);
});
test("draw refuses a spec cleanSpec rejects, with its reason", async () => {
  const h = harness();
  const out = await h.run("draw", { kind: "chart", spec: chart([["Intercom", "$39"]]) });
  assert.ok(isError(out));
  assert.ok(textOf(out).includes("A chart needs at least 2 parts."));
  const featured = await h.run("draw", { kind: "featured", spec: chart([["Intercom", "$39"], ["Zendesk", "$55"]]) });
  assert.ok(isError(featured));
  assert.deepEqual(h.calls.draws, []);
});
test("a good draw pauses on its row and resume gives the image and its id", async () => {
  const h = harness();
  const input = { kind: "steps", spec: { title: "How Fin answers", subtitle: "", source: "", items: [{ label: "Read", text: "Fin reads the question.", value: "" }, { label: "Answer", text: "Fin answers it.", value: "" }], columns: [], highlight: "" } };
  const out = await h.run("draw", input);
  assert.deepEqual(out, { waitFor: ["d1"] });
  assert.equal(h.calls.draws[0].kind, "steps");
  assert.equal(h.ctx.state.renders, 1);
  const back = await h.resume("draw", input, [doneRow("d1", "https://img/steps.webp", { width: DRAW_W, height: DRAW_H })]);
  assert.equal(imageUrl(back), "https://img/steps.webp");
  assert.ok(textOf(back).includes("Visual v1"));
  assert.deepEqual(h.ctx.state.visuals.v1, { id: "v1", kind: "steps", src: "https://img/steps.webp", width: DRAW_W, height: DRAW_H });
  const failed = await h.resume("draw", input, [failedRow("d1", "The page didn't load.")]);
  assert.ok(isError(failed));
  assert.ok(textOf(failed).includes("The page didn't load."));
});

// ─────────────── place, remove, note, finish ───────────────
test("altProblem: empty, over 160, 'Image of'", () => {
  assert.equal(altProblem("Intercom pricing page"), null);
  assert.ok(altProblem("")?.includes("empty"));
  assert.ok(altProblem("   ")?.includes("empty"));
  assert.ok(altProblem("x".repeat(ALT_OVER))?.includes("160"));
  assert.ok(altProblem("Image of a page")?.includes("Image of"));
  assert.ok(altProblem("picture of a page")?.includes("Picture of"));
});
test("place refuses an unknown part, bad alt text and a repeat in the same part", async () => {
  const h = harness();
  const v1 = await drawOne(h, "https://img/a.webp");
  const good = { visual: v1, part: "p1", where: "top", alt: "Intercom and Zendesk monthly prices", caption: "Source: pricing pages" };

  assert.ok(isError(await h.run("place", { ...good, part: "p9" })));
  assert.ok(isError(await h.run("place", { ...good, visual: "v9" })));
  assert.ok(isError(await h.run("place", { ...good, where: "middle" })));
  assert.ok(isError(await h.run("place", { ...good, where: "after:" })));
  const badAlt = await h.run("place", { ...good, alt: "Image of a chart" });
  assert.ok(isError(badAlt) && textOf(badAlt).includes("Image of"));
  assert.equal(h.ctx.state.placements.length, 0);

  assert.ok(!isError(await h.run("place", good)));
  const v2 = await drawOne(h, "https://img/a.webp"); // same picture, new id
  const repeat = await h.run("place", { ...good, visual: v2 });
  assert.ok(isError(repeat));
  assert.ok(!isError(await h.run("place", { ...good, visual: v2, part: "p0" })));
  assert.deepEqual(h.ctx.state.placements.map((p) => p.part.id), ["p1", "p0"]);
});
test("place refuses a picture the part already shows in the article", async () => {
  const h = harness();
  const v1 = await drawOne(h, OLD_SRC);
  const out = await h.run("place", { visual: v1, part: "p2", where: "end", alt: "Fin inbox", caption: "Fin" });
  assert.ok(isError(out));
  assert.deepEqual(h.ctx.state.placements, []);
});
test("place refuses to place one visual twice", async () => {
  const h = harness();
  const v1 = await drawOne(h);
  const input = { visual: v1, part: "p1", where: "end", alt: "Prices", caption: "Source: pricing pages" };
  await h.run("place", input);
  const again = await h.run("place", { ...input, part: "p0" });
  assert.ok(isError(again));
  assert.ok(textOf(again).includes("remove"));
  assert.equal(h.ctx.state.placements.length, 1);
});
test("place stores the visual, the part's ref and where", async () => {
  const h = harness();
  const v1 = await drawOne(h);
  const out = await h.run("place", { visual: v1, part: "p2", where: " after: Fin answers ", alt: " Fin prices ", caption: " Source: pricing pages " });
  assert.ok(!isError(out));
  assert.deepEqual(h.ctx.state.placements, [{
    visual: h.ctx.state.visuals[v1],
    part: { id: "p2", level: H3, text: "Intercom Fin", index: 1, parents: ["Pricing"] },
    where: { at: "after", words: "Fin answers" },
    alt: "Fin prices",
    caption: "Source: pricing pages",
  }]);
  await h.run("place", { visual: await drawOne(h, "https://img/b.webp"), part: "p1", where: "TOP", alt: "Prices", caption: "" });
  assert.deepEqual(h.ctx.state.placements[1].where, { at: "top" });
});
test("remove only removes this run's placements", async () => {
  const h = harness();
  const v1 = await drawOne(h, "https://img/a.webp");
  const v2 = await drawOne(h, "https://img/b.webp");
  await h.run("place", { visual: v1, part: "p1", where: "top", alt: "A", caption: "" });
  await h.run("place", { visual: v2, part: "p2", where: "end", alt: "B", caption: "" });
  const partsBefore = structuredClone(h.ctx.parts);

  assert.ok(!isError(await h.run("remove", { visual: v1 })));
  assert.deepEqual(h.ctx.state.placements.map((p) => p.visual.id), [v2]);
  assert.ok(h.ctx.state.visuals[v1], "the visual itself stays, so it can be placed again");
  const notPlaced = await h.run("remove", { visual: v1 });
  assert.ok(isError(notPlaced));
  assert.deepEqual(h.ctx.state.placements.map((p) => p.visual.id), [v2]);
  assert.deepEqual(h.ctx.parts, partsBefore);
  assert.ok(!isError(await h.run("place", { visual: v1, part: "p0", where: "end", alt: "A", caption: "" })));
});
test("note stores the part's ref and the text, and refuses an unknown part or no text", async () => {
  const h = harness();
  assert.ok(!isError(await h.run("note", { part: "p2", text: " Add a screenshot of the Fin inbox. " })));
  assert.deepEqual(h.ctx.state.notes, [{ part: { id: "p2", level: H3, text: "Intercom Fin", index: 1, parents: ["Pricing"] }, text: "Add a screenshot of the Fin inbox." }]);
  assert.ok(isError(await h.run("note", { part: "p9", text: "x" })));
  assert.ok(isError(await h.run("note", { part: "p1", text: "  " })));
  assert.equal(h.ctx.state.notes.length, 1);
});
test("finish stores the summary", async () => {
  const h = harness();
  const out = await h.run("finish", { summary: "Added 2 screenshots and a chart." });
  assert.ok(!isError(out));
  assert.equal(h.ctx.state.summary, "Added 2 screenshots and a chart.");
});

// ─────────────── finish checks the tool list once ───────────────
const LIST_PARTS: Part[] = [
  part({ id: "p5", level: H2, text: "Tools", index: 0 }),
  part({ id: "p6", level: H3, text: "Momos", index: 1, parents: ["Tools"] }),
  part({ id: "p7", level: H3, text: "Fin", index: 2, parents: ["Tools"] }),
  part({ id: "p8", level: H3, text: "Zendesk", index: 3, parents: ["Tools"] }),
  part({ id: "p9", level: H3, text: "Gorgias", index: 4, parents: ["Tools"] }),
  part({ id: "p10", level: H3, text: "Other list", index: 5, parents: ["Other"] }),
];
const SHOT_VISUAL: Visual = { id: "v1", kind: "screenshot", src: SHOT_SRC, width: SHOT_W, height: SHOT_H };
const CHART_VISUAL: Visual = { id: "v2", kind: "chart", src: "https://img/chart.webp", width: DRAW_W, height: DRAW_H };
const FIRST_SUMMARY = "Added one screenshot.";

/** A harness whose parts are a list of tools, with a placement of `visual` in p8. */
function listHarness(visual: Visual = SHOT_VISUAL) {
  const h = harness();
  h.ctx.parts = structuredClone(LIST_PARTS);
  h.ctx.state.placements.push({ visual, part: refOf(LIST_PARTS[3]), where: { at: "end" }, alt: "Zendesk", caption: "Zendesk" });
  return h;
}
const finishOnce = (h: ReturnType<typeof harness>, extra: Record<string, unknown> = {}) => h.run("finish", { summary: FIRST_SUMMARY, ...extra });

test("finish lists the parts of a list with no visual next to a screenshot, and doesn't save the summary", async () => {
  const h = listHarness();
  const out = await finishOnce(h);
  assert.ok(isError(out));
  const lines = textOf(out).split("\n");
  assert.ok(lines.includes('p6 "Momos"') && lines.includes('p7 "Fin"') && lines.includes('p9 "Gorgias"'));
  assert.ok(!lines.some((l) => l.startsWith("p8 ") || l.startsWith("p10 ")));
  assert.equal(h.ctx.state.summary, undefined);
  assert.equal(h.ctx.state.finishChecked, true);
});
test("the second finish call ends the run and saves the summary", async () => {
  const h = listHarness();
  assert.ok(isError(await finishOnce(h)));
  const out = await finishOnce(h);
  assert.ok(!isError(out));
  assert.equal(textOf(out), "Finished.");
  assert.equal(h.ctx.state.summary, FIRST_SUMMARY);
});
test("finish passes at once when the siblings have a placement, a note, an article visual or a skip", async () => {
  const h = listHarness();
  h.ctx.parts[1].visuals = [OLD_SRC];
  h.ctx.state.placements.push({ ...h.ctx.state.placements[0], visual: CHART_VISUAL, part: { ...h.ctx.state.placements[0].part, id: "p7", text: "Fin" } });
  assert.ok(!isError(await h.run("note", { part: "p9", text: "Add Gorgias." })));
  assert.ok(!isError(await finishOnce(h)));
  assert.equal(h.ctx.state.summary, FIRST_SUMMARY);

  const skipped = listHarness();
  const out = await finishOnce(skipped, { skip: [{ part: "p6", why: "not a tool" }, { part: "p7", why: "login" }, { part: "p9", why: "login" }] });
  assert.ok(!isError(out));
  assert.deepEqual(skipped.ctx.state.skipped?.map((s) => s.part), ["p6", "p7", "p9"]);
});
test("a skip saved on the refused call counts on the later one, and finish with only a chart passes", async () => {
  const h = listHarness();
  assert.ok(isError(await finishOnce(h, { skip: [{ part: "p6", why: "not a tool" }] })));
  assert.deepEqual(h.ctx.state.skipped, [{ part: "p6", why: "not a tool" }]);
  assert.ok(!isError(await finishOnce(h)));
  const chartOnly = listHarness(CHART_VISUAL);
  assert.ok(!isError(await finishOnce(chartOnly)));
  assert.equal(chartOnly.ctx.state.summary, FIRST_SUMMARY);
});
test("a refused finish keeps a skip saved earlier out of the list", async () => {
  const h = listHarness();
  h.ctx.state.skipped = [{ part: "p6", why: "not a tool" }];
  const out = await finishOnce(h);
  assert.ok(isError(out));
  assert.ok(!textOf(out).includes("p6 "));
});
test("finish's schema takes skip as part and why, and nothing else", () => {
  const schema = harness().tool("finish").input_schema as { required: string[]; additionalProperties: boolean; properties: { skip: { items: { additionalProperties: boolean; required: string[] } } } };
  assert.deepEqual(schema.required, ["summary"]);
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.properties.skip.items.additionalProperties, false);
  assert.deepEqual(schema.properties.skip.items.required, ["part", "why"]);
});

// ─────────────── live-run fixes ───────────────
test("draw reads a spec sent as a JSON string", async () => {
  const h = harness();
  const out = await h.run("draw", { kind: "chart", spec: JSON.stringify(chart([["Intercom", "$39"], ["Zendesk", "$55"]])) });
  assert.ok("waitFor" in out);
  assert.equal(h.calls.draws.length, 1);
});
test("draw says a broken JSON string isn't JSON, with the parse error", async () => {
  const h = harness();
  const broken = JSON.stringify(chart([["Intercom", "$39"], ["Zendesk", "$55"]])).replace(/}$/, ",}");
  const out = await h.run("draw", { kind: "chart", spec: broken });
  assert.ok(isError(out));
  const text = textOf(out);
  assert.ok(text.includes("isn't valid JSON") && text.includes("Send spec as an object"), text);
  assert.ok(!text.includes("no title"));
  assert.deepEqual(h.calls.draws, []);
});
test("screenshot suggests a caption with the month and year of the run's clock", async () => {
  const h = harness({ shot: () => cachedShot() });
  const text = textOf(await h.run("screenshot", { url: PRICING, why: "pricing" }));
  assert.ok(text.includes("Caption to use: Pricing | Intercom, December 2026"), text);
});
test("a resumed screenshot suggests the caption too", async () => {
  const h = harness();
  const input = { url: PRICING, why: "pricing" };
  await h.run("screenshot", input);
  const back = await h.resume("screenshot", input, [doneRow("r1", SHOT_SRC, { title: "Pricing" })]);
  assert.ok(textOf(back).includes("Caption to use: Pricing, December 2026"));
});
test("place refuses a screenshot caption with no month, and takes one with a month", async () => {
  const h = harness({ shot: () => cachedShot() });
  await h.run("screenshot", { url: PRICING, why: "pricing" });
  const put = (caption: string) => h.run("place", { visual: "v1", part: "p1", where: "top", alt: "Intercom pricing page", caption });
  const out = await put("Intercom pricing page, 2026");
  assert.ok(isError(out));
  assert.ok(textOf(out).includes("December 2026"));
  assert.deepEqual(h.ctx.state.placements, []);
  assert.ok(!isError(await put("Intercom pricing page, December 2026")));
});
test("place leaves chart captions alone", async () => {
  const h = harness();
  const v1 = await drawOne(h);
  assert.ok(!isError(await h.run("place", { visual: v1, part: "p1", where: "top", alt: "Prices", caption: "Source: pricing pages" })));
});

// ─────────────── place: no repeat numbers ───────────────
const NEW_ALT = "Bar chart of per-resolution prices: Intercom $0.99, Parahelp $1.00, Kayako $1.00, Zendesk $1.50, Aissist $0.60 cap.";
const OLD_ALT = "Bar chart of published prices for one AI-resolved issue: Aissist cap $0.60, Intercom $0.99, Parahelp $1, Kayako $1, Zendesk $1.50 to $2.00.";
const OTHER_ALT = "Bar chart of seat counts: Acme 12, Beta 40, Gamma 75, Delta 120.";

/** Puts a visual of `kind` straight into the run's state and returns its id. */
const addVisualTo = (h: ReturnType<typeof harness>, kind: Visual["kind"], src: string): string => {
  const id = `v${Object.keys(h.ctx.state.visuals).length + 1}`;
  Object.assign(h.ctx.state.visuals, { [id]: { id, kind, src, width: DRAW_W, height: DRAW_H } });
  return id;
};
const withSeen = (h: ReturnType<typeof harness>, alt: string) => {
  h.ctx.parts[1].seen = [{ src: "https://img/old-chart.webp", alt, caption: "" }];
};
const placeIn = (h: ReturnType<typeof harness>, visual: string, alt: string, part = "p0") =>
  h.run("place", { visual, part, where: "end", alt, caption: "Pricing page, December 2026" });

test("place refuses a chart whose numbers an article image already has", async () => {
  const h = harness();
  withSeen(h, OLD_ALT);
  const out = await placeIn(h, addVisualTo(h, "chart", "https://img/n.webp"), NEW_ALT);
  assert.ok(isError(out));
  assert.equal(
    textOf(out),
    `p1 already has a picture with these numbers: "${OLD_ALT}". Don't add the same numbers twice. Place something else, or skip it.`,
  );
  assert.deepEqual(h.ctx.state.placements, []);
});
test("place refuses a chart that repeats another placement of this run", async () => {
  const h = harness();
  assert.ok(!isError(await placeIn(h, addVisualTo(h, "chart", "https://img/a.webp"), OLD_ALT, "p1")));
  const out = await placeIn(h, addVisualTo(h, "chart", "https://img/b.webp"), NEW_ALT, "p0");
  assert.ok(isError(out) && textOf(out).startsWith("p1 already has a picture with these numbers"));
});
test("place allows a chart with other numbers, a screenshot and a chart with under 3 numbers", async () => {
  const h = harness();
  withSeen(h, OLD_ALT);
  assert.ok(!isError(await placeIn(h, addVisualTo(h, "chart", "https://img/o.webp"), OTHER_ALT)));
  assert.ok(!isError(await placeIn(h, addVisualTo(h, "screenshot", "https://img/s.webp"), NEW_ALT.replace("Bar chart", "Pricing page"))));
  assert.ok(!isError(await placeIn(h, addVisualTo(h, "chart", "https://img/f.webp"), "Prices of $0.99 and $1.00")));
});
