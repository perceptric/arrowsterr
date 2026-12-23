import { test } from "node:test";
import assert from "node:assert/strict";
import { DocSaver, isOwn, reopen, sameJson, saveSectionInto, SpareShelf, type DocCopy, type Spare } from "../src/lib/docSaver.ts";
import { partNodes, type Part } from "../src/lib/articleGrid.ts";
import type { PmNode } from "../src/lib/docHtml.ts";

// The server's article, as a fake: updated_at moves on every write, and a write with an old updated_at is refused.
type Row = DocCopy & { updated_at: string };
function server(start: Row) {
  let n = 0;
  const s = {
    row: { ...start },
    kept: [] as DocCopy[],
    writes: 0,
    stamp: () => `2026-12-13T10:00:0${++n}.000Z`,
    io: {
      saveIf: async (d: DocCopy, since: string) => {
        s.writes++;
        if (s.row.updated_at !== since) return null;
        s.row = { ...d, updated_at: s.stamp() };
        return s.row.updated_at;
      },
      save: async (d: DocCopy) => {
        s.writes++;
        s.row = { ...d, updated_at: s.stamp() };
        return s.row.updated_at;
      },
      load: async () => ({ ...s.row }),
      keep: async (d: DocCopy) => void s.kept.push(d),
    },
    /** Someone else saves the article: the visual agent's finish, another tab. */
    foreign(text: string) {
      s.row = { ...copy(text), updated_at: s.stamp() };
    },
  };
  return s;
}
const copy = (text: string): DocCopy => ({ title: "Best CRM", content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }, words: 1 });
const START = "2026-12-13T09:00:00.000Z";

test("every save checks the article wasn't saved by someone else, not only the first", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  const saver = new DocSaver(s.io, START);
  saver.edit();
  assert.equal((await saver.write(() => copy("mine 1"))).kind, "saved");
  saver.edit();
  assert.equal((await saver.write(() => copy("mine 2"))).kind, "saved");
  s.foreign("visuals went in");
  saver.edit();
  const out = await saver.write(() => copy("mine 3"));
  assert.equal(out.kind, "missed");
  assert.deepEqual(s.row.content, copy("visuals went in").content, "the newer copy is not written over");
  assert.equal(saver.dirty, true, "the edits are still waiting");
});

test("a miss loads the newer copy, keeps the unsaved edits in History, and saves on top of it after", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  const saver = new DocSaver(s.io, START);
  s.foreign("visuals went in");
  saver.edit();
  assert.equal((await saver.write(() => copy("mine"))).kind, "missed");
  let shown: Row | null = null;
  const out = await saver.reload(
    () => copy("mine, and more typed"),
    (fresh) => (shown = fresh),
  );
  assert.deepEqual(out, { kept: true });
  assert.deepEqual(s.kept, [copy("mine, and more typed")]);
  assert.deepEqual(shown!.content, copy("visuals went in").content);
  assert.equal(saver.dirty, false);
  saver.edit();
  assert.equal((await saver.write(() => copy("visuals went in, then mine"))).kind, "saved");
  assert.deepEqual(s.row.content, copy("visuals went in, then mine").content);
});

test("a reload with nothing unsaved keeps nothing", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  const saver = new DocSaver(s.io, START);
  s.foreign("visuals went in");
  assert.deepEqual(
    await saver.reload(
      () => copy("v0"),
      () => {},
    ),
    { kept: false },
  );
  assert.deepEqual(s.kept, []);
});

test("nothing is written while a reload is going, and nothing when there is nothing new", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  const saver = new DocSaver(s.io, START);
  assert.equal((await saver.write(() => copy("v0"))).kind, "clean");
  saver.edit();
  const reload = saver.reload(
    () => copy("mine"),
    () => {},
  );
  assert.equal((await saver.write(() => copy("mine"))).kind, "clean");
  await reload;
  assert.equal(s.writes, 0);
});

test("saves go one after another, each on the updated_at the one before wrote", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  // The first write is held on the way to the server while more is typed.
  let open = () => {};
  const gate = new Promise<void>((r) => (open = r));
  const saver = new DocSaver({ ...s.io, saveIf: async (d: DocCopy, since: string) => (await gate, s.io.saveIf(d, since)) }, START);
  let text = "one";
  saver.edit();
  const a = saver.write(() => copy(text));
  await new Promise((r) => setImmediate(r));
  text = "two";
  saver.edit();
  const b = saver.write(() => copy(text));
  open();
  assert.deepEqual([(await a).kind, (await b).kind], ["saved", "saved"]);
  assert.deepEqual(s.row.content, copy("two").content);
  assert.equal(s.writes, 2);
});

test("closing writes what's pending, or keeps it in History when the article changed", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  const saver = new DocSaver(s.io, START);
  saver.edit();
  await saver.close(copy("last words"));
  assert.deepEqual(s.row.content, copy("last words").content);

  const t = server({ ...copy("v0"), updated_at: START });
  const late = new DocSaver(t.io, START);
  t.foreign("visuals went in");
  late.edit();
  await late.close(copy("last words"));
  assert.deepEqual(t.row.content, copy("visuals went in").content);
  assert.deepEqual(t.kept, [copy("last words")]);
  assert.equal((await late.write(() => copy("after"))).kind, "clean", "nothing writes once closed");
});

test("an article with no updated_at yet saves without the check, then checks from there", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  const saver = new DocSaver(s.io, null);
  saver.edit();
  assert.equal((await saver.write(() => copy("one"))).kind, "saved");
  s.foreign("visuals went in");
  saver.edit();
  assert.equal((await saver.write(() => copy("two"))).kind, "missed");
});

// The Drafts grid's side panel saves one section at a time.
const t = (text: string): PmNode => ({ type: "text", text });
const p = (text: string): PmNode => ({ type: "paragraph", content: [t(text)] });
const H2 = 2;
const h2 = (text: string): PmNode => ({ type: "heading", attrs: { level: H2 }, content: [t(text)] });
const img: PmNode = { type: "image", attrs: { src: "https://x.com/a.png", alt: "Chart", visualId: "r1-v1" } };
type GDoc = { content: PmNode; updated_at: string; words: number };
const article = (...content: PmNode[]): PmNode => ({ type: "doc", content });

function gridServer(start: GDoc) {
  let n = 0;
  const s = {
    row: start,
    io: {
      load: async () => s.row,
      saveIf: async (content: PmNode, since: string) => {
        if (s.row.updated_at !== since) return null;
        s.row = { content, words: 0, updated_at: `2026-12-13T11:00:0${++n}.000Z` };
        return { words: 0, updated_at: s.row.updated_at };
      },
    },
  };
  return s;
}

test("a section saves into the newest copy when someone else changed another section", async () => {
  const seen = { content: article(p("Intro"), h2("HubSpot"), p("Old"), h2("Pipedrive"), p("Pipe")), updated_at: START, words: 0 };
  const s = gridServer({ ...seen, content: article(p("Intro"), h2("HubSpot"), p("Old"), h2("Pipedrive"), p("Pipe"), img), updated_at: "2026-12-13T10:30:00.000Z" });
  const out = await saveSectionInto(s.io, seen, 0, [h2("HubSpot"), p("New")], [h2("HubSpot"), p("Old")]);
  assert.equal(out.saved, true);
  assert.deepEqual(s.row.content, article(p("Intro"), h2("HubSpot"), p("New"), h2("Pipedrive"), p("Pipe"), img), "the visual in the other section stays");
  assert.equal(out.doc.updated_at, s.row.updated_at);
});

test("a section someone else changed is not written over: the panel gets theirs to load", async () => {
  const seen = { content: article(p("Intro"), h2("HubSpot"), p("Old")), updated_at: START, words: 0 };
  const theirs = article(p("Intro"), h2("HubSpot"), p("Old"), img);
  const s = gridServer({ content: theirs, updated_at: "2026-12-13T10:30:00.000Z", words: 0 });
  const out = await saveSectionInto(s.io, seen, 0, [h2("HubSpot"), p("New")], [h2("HubSpot"), p("Old")]);
  assert.equal(out.saved, false);
  assert.deepEqual(s.row.content, theirs);
  assert.deepEqual(!out.saved && out.nodes, [h2("HubSpot"), p("Old"), img]);
});

test("a grid copy that is stale but has the same stamp is checked against the server before it counts as a change", async () => {
  // The grid's poll read the rows a moment before the panel's last save landed: the row's section is behind.
  const s = gridServer({ content: article(p("Intro"), h2("HubSpot"), p("Saved by the panel")), updated_at: "2026-12-13T10:30:00.000Z", words: 0 });
  const seen = { content: article(p("Intro"), h2("HubSpot"), p("Old")), updated_at: "2026-12-13T10:30:00.000Z", words: 0 };
  const out = await saveSectionInto(s.io, seen, 0, [h2("HubSpot"), p("Newer")], [h2("HubSpot"), p("Saved by the panel")]);
  assert.equal(out.saved, true);
  assert.deepEqual(s.row.content, article(p("Intro"), h2("HubSpot"), p("Newer")));
});

test("without a starting point (Generate) the section is replaced in the newest copy", async () => {
  const seen = { content: article(p("Intro"), h2("HubSpot"), p("Old")), updated_at: START, words: 0 };
  const s = gridServer({ content: article(p("Intro"), h2("HubSpot"), p("Old"), img), updated_at: "2026-12-13T10:30:00.000Z", words: 0 });
  const out = await saveSectionInto(s.io, seen, "intro", [p("Generated intro")]);
  assert.equal(out.saved, true);
  assert.deepEqual(s.row.content, article(p("Generated intro"), h2("HubSpot"), p("Old"), img));
});

test("JSON from the database counts as the same whatever order its keys come back in", () => {
  assert.equal(sameJson({ type: "text", text: "a", marks: [{ type: "bold" }] }, { marks: [{ type: "bold" }], text: "a", type: "text" }), true);
  assert.equal(sameJson([p("a")], [p("b")]), false);
  assert.equal(sameJson({ a: 1 }, { a: 1, b: null }), false);
  assert.equal(sameJson(["a", "b"], ["b", "a"]), false);
});

// The panel as SectionPanel runs it: base starts as the section it opened with, then is what each save says the
// article now holds. The article may not keep a section exactly as typed (replacePart puts the H2 back on top and
// splits off an H2 typed inside), so base must be the section as written, not as sent.
const H3 = 3;
const h3 = (text: string): PmNode => ({ type: "heading", attrs: { level: H3 }, content: [t(text)] });
async function panelSaves(s: ReturnType<typeof gridServer>, part: Part, edits: PmNode[][]) {
  let doc: GDoc = s.row;
  let base = partNodes(doc.content, part);
  const results: string[] = [];
  for (const mine of edits) {
    const out = await saveSectionInto(s.io, doc, part, mine, base);
    assert.ok(Array.isArray(out.nodes), "every save says what the article now holds");
    doc = out.doc;
    base = out.nodes;
    results.push(out.saved ? "saved" : "conflict");
  }
  return results;
}
const opened = (): GDoc => ({ content: article(p("Intro"), h2("HubSpot"), p("Old"), h2("Pipedrive"), p("Pipe")), updated_at: START, words: 0 });

test("a section whose H2 became an H3 saves again and again, with no one else writing", async () => {
  const s = gridServer(opened());
  assert.deepEqual(await panelSaves(s, 0, [[h3("HubSpot"), p("Old a")], [h3("HubSpot"), p("Old ab")]]), ["saved", "saved"]);
  assert.deepEqual(partNodes(s.row.content, 0), [h2("HubSpot"), h3("HubSpot"), p("Old ab")]);
});

test("a section whose heading was deleted saves again and again, with no one else writing", async () => {
  const s = gridServer(opened());
  assert.deepEqual(await panelSaves(s, 0, [[p("Old a")], [p("Old ab")]]), ["saved", "saved"]);
  assert.deepEqual(partNodes(s.row.content, 0), [h2("HubSpot"), p("Old ab")]);
});

test("an intro with an H2 typed into it saves again and again, with no one else writing", async () => {
  const s = gridServer(opened());
  assert.deepEqual(await panelSaves(s, "intro", [[p("Intro"), h2("New")], [p("Intro a"), h2("New")]]), ["saved", "saved"]);
  assert.deepEqual(partNodes(s.row.content, "intro"), [p("Intro a")]);
});

test("a saved section comes back as the article now holds it", async () => {
  const s = gridServer(opened());
  const out = await saveSectionInto(s.io, s.row, 0, [p("No heading")], [h2("HubSpot"), p("Old")]);
  assert.deepEqual(out, { saved: true, doc: s.row, nodes: [h2("HubSpot"), p("No heading")] });
});

test("a last save that fails is held on this device, and saved when the article opens again", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  let held: Spare | null = null;
  const offline = async () => {
    throw new Error("offline");
  };
  const saver = new DocSaver({ ...s.io, saveIf: offline, hold: (spare) => void (held = spare) }, START);
  saver.edit();
  assert.equal(saver.unsaved, true);
  await saver.close(copy("typed on a train"));
  assert.deepEqual(held, { copy: copy("typed on a train"), since: START });
  const { doc, kept } = await reopen<Row>(s.io, held);
  assert.equal(kept, false);
  assert.deepEqual(doc, s.row);
  assert.deepEqual(s.row.content, copy("typed on a train").content);
  // Held for an article that has it already: nothing is written.
  await reopen<Row>(s.io, held);
  assert.equal(s.writes, 1);
  assert.deepEqual(s.kept, []);
});

test("held words never go over a newer article: they go to History, and a failure there keeps them held", async () => {
  const s = server({ ...copy("v0"), updated_at: START });
  s.foreign("someone else's");
  const spare = { copy: copy("mine"), since: START };
  const { doc, kept } = await reopen<Row>(s.io, spare);
  assert.equal(kept, true);
  assert.deepEqual(doc.content, copy("someone else's").content);
  assert.deepEqual(s.kept, [copy("mine")]);
  await assert.rejects(reopen<Row>({ ...s.io, keep: () => Promise.reject(new Error("offline")) }, spare));
});

test("held words outlive the page, and only the page that held them or an opened article lets them go", () => {
  const disk = new Map<string, string>();
  const store = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) };
  const spare: Spare = { copy: copy("typed"), since: START };
  const closed = new SpareShelf(() => store);
  closed.hold("a", spare);
  const next = new SpareShelf(() => store);
  assert.deepEqual(next.find("a"), spare);
  next.forget("a"); // it saved its own words, not these
  assert.deepEqual(next.find("a"), spare);
  closed.forget("a");
  assert.equal(next.find("a"), null);
  closed.hold("a", spare);
  next.drop("a");
  assert.equal(disk.size, 0);
  closed.hold("b", spare);
  disk.set("theme", "x");
  closed.clear([...disk.keys()]);
  assert.deepEqual([...disk.keys()], ["theme"]);
  // A browser that refuses storage still holds them for the page's own life.
  const blocked = new SpareShelf(() => {
    throw new Error("denied");
  });
  blocked.hold("a", spare);
  assert.deepEqual(blocked.find("a"), spare);
});

test("words held for one person never go to the next one on the same browser", () => {
  const spare: Spare = { copy: { title: "A", content: {}, words: 1 }, since: null, by: "ana" };
  assert.equal(isOwn(spare, "ana"), true);
  assert.equal(isOwn(spare, "ben"), false);
  assert.equal(isOwn(spare, undefined), false);
  assert.equal(isOwn({ ...spare, by: undefined }, "ben"), true); // held before anyone's name was known
});
