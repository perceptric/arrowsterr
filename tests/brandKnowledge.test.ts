import { test } from "node:test";
import assert from "node:assert/strict";
import { brandOfPage, brandPages } from "../src/lib/brandKnowledge.ts";
import { capFirst } from "../src/lib/names.ts";
import { cleanProfile, cleanTopics } from "../src/lib/onboarding.ts";

const found = {
  businessType: "ecommerce",
  products: "standing desks, chairs",
  customers: "people who work from home",
  features: "quiet motor",
  about: "Oakline sells standing desks for small rooms.",
  offer: ["Oak Mini: a desk for small rooms", " "],
  buyers: ["Renters: a desk that fits a corner"],
  proof: ["Rated 4.8 by 2,000 buyers"],
  competitors: [{ name: "Deskly", domain: "https://www.deskly.example/x", difference: "Cheaper, louder motor" }, { name: "Uprise", domain: "", difference: "" }],
};

test("what onboarding learns becomes Knowledge pages", () => {
  const pages = brandPages({ name: "Oakline", url: "https://oakline.example" }, cleanProfile(found));
  assert.deepEqual(pages.map((p) => p.name), ["About Oakline", "Who buys Oakline", "Oakline competitors"]);
  assert.match(pages[0].content, /## What we sell\n- Oak Mini: a desk for small rooms\n\n/);
  assert.match(pages[0].content, /## Proof we can use\n- Rated 4\.8/);
  assert.equal(pages[2].content, "- **Deskly** (www.deskly.example): Cheaper, louder motor\n- **Uprise**");
});

test("a page with nothing to say is left out, and an older profile still works", () => {
  assert.deepEqual(brandPages({ name: "Oakline", url: "https://oakline.example" }, {}), []);
  const old = brandPages({ name: "Oakline", url: "https://oakline.example" }, { products: "desks" });
  assert.deepEqual(old.map((p) => p.name), ["About Oakline"]);
});

test("the facts survive being saved and read back", () => {
  const once = cleanProfile(found);
  assert.deepEqual(cleanProfile(once).facts, once.facts);
  assert.equal(cleanProfile({}).facts, undefined);
});

test("a page read from a brand's site belongs to that brand", () => {
  const brands = [{ id: "a", domain: "oakline.example" }, { id: "b", domain: "momos.example" }];
  assert.equal(brandOfPage({ kind: "url", source: "https://www.momos.example/about" }, brands), "b");
  assert.equal(brandOfPage({ kind: "url", source: "https://news.example" }, brands), null);
  assert.equal(brandOfPage({ kind: "note", source: "" }, brands), null);
});

test("topics start with a capital, and a name with its own capitals keeps them", () => {
  assert.equal(capFirst("enterprise customer experience platform"), "Enterprise customer experience platform");
  assert.equal(capFirst("iPhone cases"), "iPhone cases");
  assert.deepEqual(cleanTopics([{ topic: "review software", kind: "primary" }, { topic: "Review Software", kind: "variant" }], "Momos").map((t) => t.topic), ["Review software"]);
});
