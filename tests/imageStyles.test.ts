import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanKit, DEFAULT_KIT, KIT_SCHEMA, type BrandKit } from "../src/lib/brandKit.ts";
import { FIGURES, ICONS } from "../src/lib/imageArt.ts";
import { EMOJI, EMOJI_OF, PAINT } from "../src/lib/imageArtMore.ts";
import { IMAGE_STYLES } from "../src/lib/imageStyleList.ts";
import { findIcon, pickArt, pickStyle } from "../src/lib/imageStyles.ts";
import { cleanSpec, DRAWN_KINDS, renderImage, type ImageSpec } from "../src/lib/imageTemplates.ts";

const item = (label: string, value = "") => ({ label, value, text: "One plain sentence." });
const base = { title: "9 Best Budgeting Apps for Couples", subtitle: "", source: "Example", items: [item("One", "$1"), item("Two", "$2"), item("Three", "$3")], columns: [{ title: "A", points: ["x"] }, { title: "B", points: ["y"] }], highlight: "", art: [] };
const kit = (o: Partial<BrandKit>): BrandKit => ({ ...DEFAULT_KIT, name: "Acme", ...o });
const paint = (o: Partial<BrandKit["colors"]>) => ({ ...DEFAULT_KIT.colors, ...o });

test("there are 22 image styles, each with its own name", () => {
  assert.equal(IMAGE_STYLES.length, 22);
  assert.equal(new Set(IMAGE_STYLES.map((s) => s.id)).size, 22);
  assert.equal(new Set(IMAGE_STYLES.map((s) => s.label)).size, 22);
});

test("every style draws every kind of image in the brand's color, and no two featured images are the same", () => {
  const seen = new Set<string>();
  for (const s of IMAGE_STYLES)
    for (const kind of DRAWN_KINDS) {
      const c = cleanSpec({ ...base, kind });
      assert.ok(c.ok, kind);
      const html = renderImage((c as { spec: ImageSpec }).spec, kit({ imageStyle: s.id, colors: paint({ primary: "#d9480f" }) }));
      assert.ok(html.toLowerCase().includes("#d9480f"), `${s.id} ${kind} has the brand's color`);
      assert.ok(!/undefined|NaN/.test(html), `${s.id} ${kind} has no missing value`);
      if (kind === "featured") seen.add(html);
    }
  assert.equal(seen.size, 22);
});

test("a title and a name can't add markup in any style", () => {
  for (const s of IMAGE_STYLES) {
    const html = renderImage({ ...base, kind: "featured", title: `<script>alert(1)</script>`, items: [] }, kit({ imageStyle: s.id, name: `<img src=x>`, shadow: "0 0 1px red}</style><script>" }));
    assert.ok(!/<script|<img src=x/.test(html), s.id);
  }
});

test("the picture shows the article's subject", () => {
  assert.deepEqual(pickArt("9 Best Budgeting Apps for Couples").icons, ["piggy-bank", "heart", "trophy"]);
  assert.deepEqual(pickArt("Water Heater Replacement Cost in 2026").icons, ["thermometer-hot", "drop", "tag"]);
  assert.equal(pickArt("Kanban vs Scrum").icons[0], "kanban");
  assert.deepEqual(pickArt("Anything", ["piggy bank", "wrench", "calendar"]).icons, ["piggy-bank", "wrench", "calendar"]);
  // A subject nothing is known about still gets three different objects.
  for (const t of ["", "Zzyzx", "Growth"]) {
    const a = pickArt(t);
    assert.equal(new Set(a.icons).size, 3);
    assert.ok(a.icons.every((n) => ICONS[n]) && FIGURES[a.figure]);
  }
  assert.equal(findIcon("constructor"), null);
});

test("the 3D emoji style shows three different emoji of the subject, and every object has a wash", () => {
  assert.deepEqual(pickArt("9 Best Budgeting Apps for Couples", [], true).icons.map((n) => EMOJI_OF[n]), ["Money bag", "Red heart", "Trophy"]);
  for (const t of ["", "Zzyzx", "How to Fix a Leaking Pipe", "Law Firm Marketing", "Kanban vs Scrum"]) {
    const shown = pickArt(t, ["wrench", "pipe wrench"], true).icons.map((n) => EMOJI_OF[n]);
    assert.equal(new Set(shown).size, 3, t);
    assert.ok(shown.every((n) => EMOJI[n]), t);
  }
  assert.ok(Object.keys(EMOJI_OF).every((n) => ICONS[n]));
  assert.deepEqual(Object.keys(PAINT), Object.keys(ICONS));
});

test("a brand gets the style that fits it, and the same one every time", () => {
  assert.equal(pickStyle(kit({ colors: paint({ paper: "#0b0e14", surface: "#141925", ink: "#f4f6fa" }) })), "glow");
  assert.equal(pickStyle(kit({ shadow: "6px 6px 0 #111111" })), "offset");
  assert.equal(pickStyle(kit({ fonts: { heading: "Fraunces", body: "Inter" }, voice: { ...DEFAULT_KIT.voice, tone: ["Calm", "Elegant"] } })), "editorial");
  assert.equal(pickStyle(null), "offset");
  const names = Array.from({ length: 60 }, (_, i) => kit({ name: `Brand ${i}`, radius: 8 }));
  assert.deepEqual(names.map(pickStyle), names.map(pickStyle));
});

test("a kit keeps the style someone picked, and can go back to the best fit", () => {
  const mine = kit({ imageStyle: "riso" });
  assert.equal(cleanKit({ imageStyle: "nope" }, mine).imageStyle, "riso");
  assert.equal(cleanKit({ imageStyle: "" }, mine).imageStyle, "");
  assert.equal(cleanKit({ imageStyle: "swiss" }, mine).imageStyle, "swiss");
  assert.ok((KIT_SCHEMA.required as readonly string[]).includes("imageStyle"));
});

test("a white logo gets a dark plate on a light ground, and none on a dark one", () => {
  const logo = { logo: "https://acme.com/white.png", logoOnDark: true };
  const draw = (o: Partial<BrandKit>) => renderImage({ ...base, kind: "featured" }, kit(o));
  assert.match(draw({ ...logo, imageStyle: "flat" }), /class="mk mk--dark"/);
  assert.match(draw({ ...logo, imageStyle: "glow" }), /class="mk"/);
  assert.match(draw({ ...logo, logoOnDark: false, imageStyle: "glow" }), /class="mk mk--light"/);
  assert.match(draw({ ...logo, logoOnDark: false, imageStyle: "flat" }), /class="mk"/);
});
