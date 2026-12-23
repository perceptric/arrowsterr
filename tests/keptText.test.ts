import { test } from "node:test";
import assert from "node:assert/strict";
import { keeperBook, keptState, readMark, textKeeper, type Kept } from "../src/lib/keptText.ts";

/** A keeper over a store, with saves that end when the test says so. `sent` lists each save as "words < what they started from". */
function desk(saved: string | null, kept: Kept | null = null) {
  const store = { kept };
  const keeper = textKeeper({ get: () => store.kept, set: (k) => void (store.kept = k) }, saved, readMark());
  const sent: string[] = [];
  const ends: ((saved: boolean) => void)[] = [];
  const save = (text: string | null, from: string | null) => {
    sent.push(`${text} < ${from}`);
    return new Promise<boolean>((end) => ends.push(end));
  };
  const settle = () => new Promise((r) => setTimeout(r));
  return {
    keeper,
    store,
    /** A read that starts and ends now. */
    read: (text: string | null) => keeper.read(text, readMark()),
    sent,
    settle,
    leave: () => void keeper.leave(save),
    pickMine: () => void keeper.pickMine(save),
    /** End the oldest save that is still running. */
    end: async (ok: boolean) => {
      ends.shift()!(ok);
      await settle();
    },
  };
}

test("words that are saved are let go", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  assert.deepEqual(d.store.kept, { text: "New", from: "Old" });
  d.leave();
  assert.equal(d.keeper.view().saved, "Old"); // nothing counts as saved before the save returns
  await d.end(true);
  assert.deepEqual(d.sent, ["New < Old"]);
  assert.equal(d.store.kept, null);
  assert.deepEqual(d.keeper.view(), { text: "New", saved: "New", state: "saved", refused: false });
});

test("a refused save with another leave behind it keeps the words, and isn't sent twice", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  d.leave();
  d.leave();
  await d.end(false);
  assert.deepEqual(d.sent, ["New < Old"]);
  assert.deepEqual(d.store.kept, { text: "New", from: "Old" });
  assert.deepEqual(d.keeper.view(), { text: "New", saved: "Old", state: "unsaved", refused: true });
  // The next time the person leaves, it's tried again.
  d.leave();
  await d.end(true);
  assert.equal(d.store.kept, null);
});

test("a save that breaks counts as refused", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  await d.keeper.leave(() => Promise.reject(new Error("offline")));
  assert.deepEqual(d.store.kept, { text: "New", from: "Old" });
});

test("refused because someone else changed it, with another leave behind it: the person picks", async () => {
  const d = desk("Old");
  d.keeper.type("Mine");
  d.leave();
  d.leave();
  await d.end(false);
  d.read("Theirs");
  d.leave();
  await d.settle();
  assert.deepEqual(d.sent, ["Mine < Old"]);
  assert.deepEqual(d.keeper.view(), { text: "Mine", saved: "Theirs", state: "changed", refused: true });
  d.pickMine();
  assert.deepEqual(d.sent, ["Mine < Old", "Mine < Theirs"]);
  await d.end(true);
  assert.deepEqual(d.keeper.view(), { text: "Mine", saved: "Mine", state: "saved", refused: false });
});

test("dropping the typed words goes back to the saved ones", () => {
  const d = desk("Theirs", { text: "Mine", from: "Old" });
  assert.equal(d.keeper.view().state, "changed");
  d.keeper.drop();
  assert.equal(d.store.kept, null);
  assert.equal(d.keeper.view().text, "Theirs");
});

test("words typed during a slow save are kept, and saved over it on the next leave", async () => {
  const d = desk("Old");
  d.keeper.type("One");
  d.leave();
  d.keeper.type("One two");
  assert.equal(d.keeper.view().state, "unsaved");
  await d.end(true);
  assert.deepEqual(d.store.kept, { text: "One two", from: "One" });
  d.leave();
  await d.end(true);
  assert.deepEqual(d.sent, ["One < Old", "One two < One"]);
  assert.equal(d.store.kept, null);
});

test("words typed during a slow save go out by themselves when the person left meanwhile", async () => {
  const d = desk("Old");
  d.keeper.type("One");
  d.leave();
  d.keeper.type("One two");
  d.leave();
  assert.deepEqual(d.sent, ["One < Old"]); // one at a time
  await d.end(true);
  assert.deepEqual(d.sent, ["One < Old", "One two < One"]);
  await d.end(true);
  assert.equal(d.store.kept, null);
});

test("newer words typed during a refused save are tried once the person has left", async () => {
  const d = desk("Old");
  d.keeper.type("One");
  d.leave();
  d.keeper.type("One two");
  d.leave();
  await d.end(false);
  assert.deepEqual(d.sent, ["One < Old", "One two < Old"]);
  await d.end(false);
  assert.deepEqual(d.store.kept, { text: "One two", from: "Old" });
});

test("two leaves in a row send one save", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  d.leave();
  d.leave();
  await d.end(true);
  assert.deepEqual(d.sent, ["New < Old"]);
  assert.equal(d.store.kept, null);
});

test("a save that ends after the page closed lets the words go, and the next visit starts from it", async () => {
  const d = desk("Old");
  let drawn = 0;
  const close = d.keeper.subscribe(() => drawn++);
  d.keeper.type("New");
  d.leave();
  close();
  const before = drawn;
  await d.end(true);
  assert.equal(drawn, before);
  assert.equal(d.store.kept, null);
  d.keeper.type("Newer");
  assert.deepEqual(d.store.kept, { text: "Newer", from: "New" });
});

test("words typed back to the saved ones need no save", () => {
  const d = desk("Old");
  d.keeper.type("New");
  d.keeper.type("Old");
  d.leave();
  assert.deepEqual(d.sent, []);
  assert.equal(d.store.kept, null);
});

test("words typed back to the old ones during a save are saved again after it", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  d.leave();
  d.keeper.type("Old");
  d.leave();
  assert.deepEqual(d.store.kept, { text: "Old", from: "Old" });
  await d.end(true);
  assert.deepEqual(d.sent, ["New < Old", "Old < New"]);
});

test("a read that began before the save ended is left out, whenever it lands", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  const during = readMark();
  d.leave();
  d.keeper.read("Old", during);
  assert.equal(d.keeper.view().text, "New");
  await d.end(true);
  d.keeper.read("Old", during); // it was slow
  assert.deepEqual(d.keeper.view(), { text: "New", saved: "New", state: "saved", refused: false });
  d.read("Theirs");
  assert.equal(d.keeper.view().text, "Theirs");
});

test("after a refused save, the next read says whether someone else changed it", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  d.leave();
  d.leave();
  await d.end(false);
  assert.deepEqual(d.store.kept, { text: "New", from: "Old" });
  assert.equal(d.keeper.view().state, "unsaved");
  d.read("Theirs");
  assert.equal(d.keeper.view().state, "changed");
});

test("a save that breaks before it gives a promise counts as refused, and the next one still goes out", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  await d.keeper.leave(() => {
    throw new Error("broken");
  });
  assert.deepEqual(d.store.kept, { text: "New", from: "Old" });
  d.leave();
  await d.end(true);
  assert.deepEqual(d.sent, ["New < Old"]);
  assert.equal(d.store.kept, null);
});

test("after a failed save, typing back to the old text is still sent, since the save may have landed", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  d.leave();
  await d.end(false);
  d.keeper.type("Old");
  assert.equal(d.keeper.view().state, "unsaved");
  d.leave();
  assert.deepEqual(d.sent, ["New < Old", "Old < Old"]);
  assert.deepEqual(d.store.kept, { text: "Old", from: "Old" });
  await d.end(true);
  assert.equal(d.store.kept, null);
});

test("a failed save that landed after all isn't taken for someone else's", async () => {
  const same = desk("Old");
  same.keeper.type("New");
  same.leave();
  await same.end(false);
  same.read("New");
  assert.deepEqual(same.keeper.view(), { text: "New", saved: "New", state: "saved", refused: false });

  const more = desk("Old");
  more.keeper.type("New");
  more.leave();
  await more.end(false);
  more.keeper.type("New and more");
  more.read("New");
  assert.equal(more.keeper.view().state, "unsaved");
  more.leave();
  assert.deepEqual(more.sent, ["New < Old", "New and more < New"]);
  await more.end(true);

  // Typed back to the old text, which was refused because the first save had landed.
  const back = desk("Old");
  back.keeper.type("New");
  back.leave();
  await back.end(false);
  back.keeper.type("Old");
  back.leave();
  await back.end(false);
  back.read("New");
  assert.deepEqual(back.store.kept, { text: "Old", from: "New" });
  assert.equal(back.keeper.view().state, "unsaved");
});

test("a refused save says so until the words are saved or dropped", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  assert.equal(d.keeper.view().refused, false);
  d.leave();
  await d.end(false);
  assert.equal(d.keeper.view().refused, true);
  d.read("Old");
  assert.equal(d.keeper.view().refused, true);
  d.leave();
  await d.end(true);
  assert.equal(d.keeper.view().refused, false);
});

test("leaving tells whether the words are saved", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  assert.equal(await d.keeper.leave(() => Promise.resolve(false)), false);
  assert.equal(await d.keeper.leave(() => Promise.resolve(true)), true);
  assert.equal(await d.keeper.leave(() => Promise.resolve(false)), true); // nothing left to save
});

test("a keeper outlives its page: a page that opens again doesn't bring an older read back", async () => {
  const words = new Map<string, unknown>();
  const book = keeperBook({ get: (key) => (words.get(key) as Kept | undefined) ?? null, set: (key, kept) => void words.set(key, kept) });
  const early = readMark();
  const first = book.keeper("piece:1:notes", "Old", early);
  first.type("New");
  await first.leave(() => Promise.resolve(true));
  const again = book.keeper("piece:1:notes", "Old", early);
  again.read("Old", early);
  assert.equal(again.view().text, "New");
  // The key names the kind of text as well as its id.
  assert.notEqual(book.keeper("cluster:1:brief", "Brief", early), again);
});

test("signing out empties the keepers, and a save still on its way writes nothing back", async () => {
  const words = new Map<string, unknown>();
  const book = keeperBook({ get: (key) => (words.get(key) as Kept | undefined) ?? null, set: (key, kept) => void words.set(key, kept) });
  const keeper = book.keeper("a", "Old", readMark());
  keeper.type("Mine");
  let end: (ok: boolean) => void = () => {};
  const saving = keeper.leave(() => new Promise((r) => (end = r)));
  keeper.type("Mine and more");
  words.clear();
  book.empty();
  end(true);
  await saving;
  assert.equal(words.size, 0);
  assert.equal(book.keeper("a", "Next person's", readMark()).view().text, "Next person's");
});

test("words kept from an earlier visit are there, and a newer saved text asks", () => {
  assert.deepEqual(desk("Old", { text: "Mine", from: "Old" }).keeper.view(), { text: "Mine", saved: "Old", state: "unsaved", refused: false });
  assert.deepEqual(desk("Theirs", { text: "Mine", from: "Old" }).keeper.view(), { text: "Mine", saved: "Theirs", state: "changed", refused: false });
});

test("typed words save only while the text they started from is still the saved one", () => {
  assert.equal(keptState(null, "Ours"), "saved");
  assert.equal(keptState({ text: "Mine", from: "Ours" }, "Ours"), "unsaved");
  assert.equal(keptState({ text: "Mine", from: "Ours" }, "Theirs"), "changed");
  assert.equal(keptState({ text: "Mine", from: "Ours" }, null), "changed");
  assert.equal(keptState({ text: "Mine", from: null }, null), "unsaved");
  // The same words as the saved ones leave nothing to pick or save.
  assert.equal(keptState({ text: " Theirs\n", from: "Ours" }, "Theirs"), "saved");
  assert.equal(keptState({ text: "  ", from: "Ours" }, null), "saved");
});
