import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { LOCALES, browserLocale, fill, matchLocale, slots } from "../src/lib/locales.ts";

// The app's languages (docs/i18n.md): every language file has every English key, with the same {slots}.
const dir = new URL("../src/messages/", import.meta.url);
const read = (id: string) => JSON.parse(readFileSync(new URL(`${id}.json`, dir), "utf8")) as Record<string, string>;
const en = read("en");

test("there is one message file per language, and no others", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();
  assert.deepEqual(files, LOCALES.map((l) => l.id).sort());
});

for (const { id } of LOCALES.filter((l) => l.id !== "en")) {
  test(`${id} has every English key and nothing more`, () => {
    const msgs = read(id);
    assert.deepEqual(Object.keys(msgs).sort(), Object.keys(en).sort());
  });
  test(`${id} keeps every {slot} and leaves nothing empty`, () => {
    const msgs = read(id);
    for (const [k, v] of Object.entries(en)) {
      assert.ok(msgs[k]?.trim(), `${id} ${k} is empty`);
      assert.deepEqual(slots(msgs[k]), slots(v), `${id} ${k}`);
    }
  });
}

test("browser languages map to ours", () => {
  assert.equal(matchLocale("fr-CA"), "fr");
  assert.equal(matchLocale("de"), "de");
  assert.equal(matchLocale("pt-BR"), "pt-BR");
  assert.equal(matchLocale("pt_br"), "pt-BR");
  assert.equal(matchLocale("pt"), "pt-PT");
  assert.equal(matchLocale("pt-AO"), "pt-PT");
  assert.equal(matchLocale("ja"), null);
  assert.equal(browserLocale(["ja-JP", "nl-BE", "en"]), "nl");
  assert.equal(browserLocale(["ja-JP"]), "en");
  assert.equal(browserLocale([]), "en");
});

test("slots fill in, and an unknown slot stays as written", () => {
  assert.equal(fill("Last {days} days", { days: 30 }), "Last 30 days");
  assert.equal(fill("Hi {name}", {}), "Hi {name}");
});
