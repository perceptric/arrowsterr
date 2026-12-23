import { test } from "node:test";
import assert from "node:assert/strict";
import { keptState, textKeeper, type Kept } from "../src/lib/keptText.ts";

/** A keeper over a store, with saves that end when the test says so. `sent` lists each save as "words < what they started from". */
function desk(saved: string | null, kept: Kept | null = null) {
  const store = { kept };
  const keeper = textKeeper({ get: () => store.kept, set: (k) => void (store.kept = k) }, saved);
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
  assert.deepEqual(d.keeper.view(), { text: "New", saved: "New", state: "saved" });
});

test("a refused save with another leave behind it keeps the words, and isn't sent twice", async () => {
  const d = desk("Old");
  d.keeper.type("New");
  d.leave();
  d.leave();
  await d.end(false);
  assert.deepEqual(d.sent, ["New < Old"]);
  assert.deepEqual(d.store.kept, { text: "New", from: "Old" });
  assert.deepEqual(d.keeper.view(), { text: "New", saved: "Old", state: "unsaved" });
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
  d.keeper.read("Theirs");
  d.leave();
  await d.settle();
  assert.deepEqual(d.sent, ["Mine < Old"]);
  assert.deepEqual(d.keeper.view(), { text: "Mine", saved: "Theirs", state: "changed" });
  d.pickMine();
  assert.deepEqual(d.sent, ["Mine < Old", "Mine < Theirs"]);
  await d.end(true);
  assert.deepEqual(d.keeper.view(), { text: "Mine", saved: "Mine", state: "saved" });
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

test("a read during a save never makes the words count as saved", async () => {
  const refused = desk("Old");
  refused.keeper.type("New");
  refused.leave();
  refused.keeper.read("Old");
  refused.leave();
  await refused.end(false);
  assert.deepEqual(refused.store.kept, { text: "New", from: "Old" });

  const changed = desk("Old");
  changed.keeper.type("New");
  changed.leave();
  changed.keeper.read("Theirs");
  changed.leave();
  await changed.end(false);
  assert.deepEqual(changed.store.kept, { text: "New", from: "Old" });
  assert.equal(changed.keeper.view().state, "changed");
});

test("words kept from an earlier visit are there, and a newer saved text asks", () => {
  assert.deepEqual(desk("Old", { text: "Mine", from: "Old" }).keeper.view(), { text: "Mine", saved: "Old", state: "unsaved" });
  assert.deepEqual(desk("Theirs", { text: "Mine", from: "Old" }).keeper.view(), { text: "Mine", saved: "Theirs", state: "changed" });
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
