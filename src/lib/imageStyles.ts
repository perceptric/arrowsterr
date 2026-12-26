// The 22 looks an article's drawn images can have (docs/agentic-writing.md, section 5). A brand keeps one look for all its images:
// the one picked in its Brand Kit, or the one pickStyle finds from the kit. Each style draws the featured image from the
// article's own subject (pickArt) and restyles the other templates (skin) to match. Colors and fonts are always the brand's.
// Pure, like imageTemplates.ts, so tests run it offline.
import roughjs from "roughjs";
import { contrast, luminance, readableOn, type BrandKit } from "./brandKit.ts";
import { FIGURES, ICONS } from "./imageArt.ts";
import { EMOJI, EMOJI_OF, PAINT } from "./imageArtMore.ts";
import type { ImageStyleId } from "./imageStyleList.ts";
import type { ImageSpec, Look } from "./imageTemplates.ts";

const W = 1600;
const H = 840;

// ─────────────── the subject ───────────────
/** Words an article title uses, and the objects that show them best. The icons' own tags cover the rest. */
const TOPICS: [RegExp, string[]][] = [
  [/water heater|boiler/i, ["thermometer-hot", "drop", "wrench"]],
  [/drain|plumb|leak|pipe|faucet|sink/i, ["pipe-wrench", "drop", "wrench"]],
  [/budget|saving|emergency fund/i, ["piggy-bank", "wallet", "coins"]],
  [/\bira\b|401k|retire|invest/i, ["piggy-bank", "chart-line-up", "coins"]],
  [/credit|loan|debt/i, ["credit-card", "gauge", "bank"]],
  [/couple|wedding|dating|relationship/i, ["heart", "users"]],
  [/kanban|scrum|sprint|agile/i, ["kanban", "users-three", "timer"]],
  [/running shoe|sneaker|shoe/i, ["sneaker-move", "footprints", "timer"]],
  [/keyword|\bseo\b|search|\bserp\b/i, ["magnifying-glass", "chart-line-up", "globe"]],
  [/\bai\b|agent|chatbot|automation/i, ["robot", "sparkle", "lightning"]],
  [/generative|\bgeo\b|\baeo\b|\bllm/i, ["sparkle", "chat-text", "magnifying-glass"]],
  [/customer (support|service)|help desk/i, ["headset", "chats", "lifebuoy"]],
  [/\bcrm\b|sales|lead/i, ["handshake", "address-book", "funnel"]],
  [/content|blog|writing|copy/i, ["pen-nib", "article", "book-open-text"]],
  [/email|newsletter/i, ["envelope", "paper-plane-tilt", "megaphone"]],
  [/project|resource plan|brief/i, ["clipboard-text", "kanban", "users"]],
  [/restaurant|food|menu|recipe/i, ["fork-knife", "chef-hat", "bowl-food"]],
  [/(?<!code )review|rating|reputation/i, ["star", "chat-text", "thumbs-up"]],
  [/travel|trip|flight|hotel/i, ["airplane-tilt", "suitcase-rolling", "map-trifold"]],
  [/home|house|real estate|mortgage/i, ["house-line", "key", "wrench"]],
  [/health|doctor|medical|clinic/i, ["stethoscope", "heartbeat", "first-aid-kit"]],
  [/law|legal|attorney|compliance/i, ["scales", "gavel", "scroll"]],
  [/school|course|learn|training/i, ["graduation-cap", "book-open-text", "chalkboard-teacher"]],
  [/shop|ecommerce|retail|store/i, ["shopping-bag", "storefront", "package"]],
  [/hiring|recruit|\bhr\b|payroll|employee/i, ["identification-badge", "users-three", "briefcase"]],
  [/security|privacy|password/i, ["shield-checkered", "lock-key", "fingerprint"]],
  [/code|developer|software|\bapi\b/i, ["terminal-window", "code", "app-window"]],
];
/** What the kind of article adds, after its subject. */
const FORMATS: [RegExp, string][] = [
  [/cost|price|pricing|cheap|fee/i, "tag"],
  [/\bbest\b|\btop\b/i, "trophy"],
  [/\bvs\b|versus|compar|which|alternative/i, "scales"],
  [/how to|step|guide|checklist/i, "list-checks"],
  [/when|schedule|calendar/i, "calendar"],
  [/mistake|sign|warning|problem/i, "warning"],
  [/what is|what are|why/i, "lightbulb"],
];
const DEFAULTS = ["lightbulb", "book-open-text", "magnifying-glass"];
const STOP = new Set("the and for with your you that this from into are was how what why when which who best top vs guide new use using need their our its more most one two all can does not 2024 2025 2026 2027".split(" "));
const words = (s: string) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
const BAG = new Map(Object.entries(ICONS).map(([n, i]) => [n, { name: new Set(words(n.replace(/-/g, " "))), tags: new Set(words(i.t.replace(/,/g, " "))) }]));

/** The object that answers best to a few words, or null when none does. A word in its name counts most. emoji: only objects with a 3D emoji. */
export function findIcon(phrase: string, emoji = false): string | null {
  const exact = phrase.trim().toLowerCase().replace(/\s+/g, "-");
  if (Object.hasOwn(emoji ? EMOJI_OF : ICONS, exact)) return exact;
  const want = words(phrase);
  let best: string | null = null;
  let score = 0;
  for (const [name, bag] of BAG) {
    if (emoji && !Object.hasOwn(EMOJI_OF, name)) continue;
    let s = 0;
    for (const w of want) s += bag.name.has(w) ? 5 - Math.min(2, bag.name.size - 1) : bag.tags.has(w) ? 1.5 : 0;
    if (s > score) [best, score] = [name, s];
  }
  return best;
}

export type Art = { icons: [string, string, string]; figure: string };
/** What the featured image shows: Claude's own picks first (art), then the title's subject, then its kind of article. */
export function pickArt(title: string, art: string[] = [], emoji = false): Art {
  const out: string[] = [];
  const add = (n: string | null) => {
    if (!n || out.includes(n)) return;
    // Two objects can share an emoji (a wrench and a pipe wrench), and the picture shows each once.
    if (emoji ? Object.hasOwn(EMOJI_OF, n) && !out.some((o) => EMOJI_OF[o] === EMOJI_OF[n]) : Object.hasOwn(ICONS, n)) out.push(n);
  };
  art.slice(0, 3).forEach((a) => add(findIcon(a, emoji)));
  const topic = TOPICS.filter(([re]) => re.test(title));
  const format = FORMATS.filter(([re]) => re.test(title)).map(([, n]) => n);
  add(topic[0]?.[1][0] ?? null);
  add(topic[1]?.[1][0] ?? null);
  if (out.length < 2) add(topic[0]?.[1][1] ?? null);
  if (out.length < 2) words(title).forEach((w) => out.length < 2 && add(findIcon(w, emoji)));
  add(format[0] ?? null);
  topic.flatMap(([, n]) => n).forEach(add);
  [...format, ...DEFAULTS].forEach(add);
  const want = new Set([...words(title), ...art.flatMap(words), ...out.slice(0, 2).flatMap((n) => words(`${n} ${ICONS[n].t}`.replace(/[-,]/g, " ")))]);
  let figure = "riffle";
  let score = 0;
  const own = new Set(words(title));
  for (const [name, f] of Object.entries(FIGURES)) {
    const s = words(f.t.replace(/,/g, " ")).reduce((n, w) => n + (own.has(w) ? 3 : want.has(w) ? 1 : 0), 0);
    if (s > score) [figure, score] = [name, s];
  }
  return { icons: [out[0], out[1], out[2]], figure };
}

// ─────────────── the brand's style ───────────────
const SERIF = new Set(["Fraunces", "DM Serif Display", "Playfair Display", "Instrument Serif"]);
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/** What a kit says about how the brand looks. */
function traits(kit: BrandKit | null) {
  const c = kit?.colors;
  const ch = [1, 3, 5].map((i) => parseInt((c?.primary ?? "#0943b0").slice(i, i + 2), 16));
  const max = Math.max(...ch);
  const shadow = kit?.shadow ?? "none";
  const tone = (kit?.voice?.tone ?? []).join(" ").toLowerCase();
  return {
    serif: SERIF.has(kit?.fonts.heading ?? ""),
    mono: /Mono/.test(kit?.fonts.heading ?? ""),
    dark: luminance(c?.paper ?? "#ffffff") < 0.2,
    vivid: max > 0 && (max - Math.min(...ch)) / max > 0.7 && max > 130,
    quiet: max === 0 || (max - Math.min(...ch)) / max < 0.35,
    round: (kit?.radius ?? 8) >= 14,
    sharp: (kit?.radius ?? 8) <= 3,
    flat: shadow === "none",
    hard: /^(?!.*rgba?\([^)]*0?\.\d).*\b\d+px \d+px 0(px)?\b/.test(shadow),
    playful: /play|fun|friend|warm|cheer|quirk|young|bright/.test(tone),
    calm: /calm|elegan|premium|refin|luxur|quiet|thought|gentle|classic/.test(tone),
    tech: /tech|precise|expert|data|engineer|smart|modern|sharp/.test(tone),
    bold: /bold|confident|direct|loud|energetic|strong/.test(tone),
  };
}
type Trait = keyof ReturnType<typeof traits>;
const FITS: Record<ImageStyleId, Partial<Record<Trait, number>>> = {
  hairline: { flat: 2, tech: 3, calm: 1, quiet: 2, mono: 1 },
  offset: { hard: 6, bold: 1, playful: 1 },
  sketch: { playful: 3, serif: 1, flat: 1 },
  blueprint: { tech: 3, mono: 3, sharp: 2 },
  flat: { vivid: 2, playful: 2, flat: 1, round: 1 },
  swiss: { sharp: 3, bold: 3, vivid: 1, flat: 1 },
  editorial: { serif: 4, calm: 3, flat: 1 },
  bento: { round: 3, tech: 1, flat: 1 },
  duotone: { vivid: 2, bold: 2, flat: 1 },
  riso: { vivid: 2, playful: 2, sharp: 1, bold: 1 },
  halftone: { quiet: 2, bold: 2, sharp: 1 },
  papercut: { serif: 2, playful: 1, round: 2, calm: 1 },
  soft3d: { round: 3, playful: 2, vivid: 1 },
  glass: { round: 2, tech: 2, vivid: 1, dark: 1 },
  aurora: { tech: 1, calm: 2, round: 1, vivid: 1 },
  glow: { dark: 6, tech: 1, mono: 1 },
  bauhaus: { sharp: 2, bold: 2, vivid: 2 },
  pattern: { vivid: 1, playful: 2, bold: 1 },
  emoji: { playful: 3, round: 2, vivid: 2 },
  watercolor: { serif: 2, calm: 3, playful: 1, quiet: 1 },
  sticker: { playful: 3, round: 2, vivid: 1 },
  pixel: { mono: 3, playful: 2, dark: 1 },
};
/** The style for a brand that has picked none: the best fit for its kit, the same one every time. */
export function pickStyle(kit: BrandKit | null): ImageStyleId {
  if (!kit) return "offset";
  const t = traits(kit);
  const scored = (Object.entries(FITS) as [ImageStyleId, Partial<Record<Trait, number>>][]).map(([id, fit]) => ({ id, s: Object.entries(fit).reduce((n, [k, v]) => n + (t[k as Trait] ? v : 0), 0) }));
  const top = Math.max(...scored.map((x) => x.s));
  // Brands that fit several styles equally well are spread over them by name, so they don't all look alike.
  const ties = scored.filter((x) => x.s === top);
  return ties[hash(kit.name) % ties.length].id;
}

// ─────────────── drawing ───────────────
export const mix = (a: string, b: string, k: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("")}`;
/** One layer of an object: f solid, l outline, b the soft layer behind the outline. */
const ic = (name: string, layer: "f" | "l" | "b", x: number, y: number, size: number, fill: string, more = "") => `<path d="${ICONS[name][layer]}" transform="translate(${x} ${y}) scale(${(size / 256).toFixed(4)})" fill="${fill}" ${more}/>`;
/** An object in two colors: a filled body and its outline. */
const duo = (name: string, x: number, y: number, size: number, body: string, line: string) => ic(name, "b", x, y, size, body) + ic(name, "l", x, y, size, line, `stroke="${line}" stroke-width="3"`);
const rect = (x: number, y: number, w: number, h: number, r: number, fill: string, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
const circle = (x: number, y: number, r: number, fill: string, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export type StyleTools = { l: Look; s: ImageSpec; art: Art; esc: (s: unknown) => string };
type Tones = ReturnType<typeof tonesOf>;
export function tonesOf(l: Look) {
  const p = l.primary;
  // A pale brand color can't carry white text or fine lines. Darkening it makes a color the brand doesn't have (yellow
  // turns olive), so its heading color does that work and the pale one stays as the fill behind.
  const strong = contrast(p, "#ffffff") >= 3 ? p : contrast(l.ink, "#ffffff") >= 4.5 ? l.ink : "#14171f";
  const deep = mix(p, "#0a0c12", luminance(p) > 0.3 ? 0.82 : 0.7);
  return { p, q: l.secondary, strong, deep, wash: mix(p, "#ffffff", 0.9), tint: mix(p, "#ffffff", 0.76), mid: mix(p, "#ffffff", 0.45), wash2: mix(l.secondary, "#ffffff", 0.8), onP: readableOn(p, ["#ffffff", l.ink], 3), onQ: readableOn(l.secondary, ["#ffffff", l.ink], 3), cream: "#f7f1e6" };
}

/** The brand's logo, with a plate behind it only when it wouldn't show on this ground. */
export function mark(l: Look, dark: boolean, esc: StyleTools["esc"], color?: string): string {
  if (l.logo) return `<span class="mk${l.logoOnDark === dark ? "" : dark ? " mk--light" : " mk--dark"}"><img src="${esc(l.logo)}" alt="" onerror="this.parentElement.remove()"></span>`;
  return l.name ? `<span class="mk mk--name" style="color:${color ?? (dark ? "#ffffff" : l.ink)}">${esc(l.name)}</span>` : "";
}
export const markCss = (l: Look) => `.mk{display:inline-flex;align-items:center;max-width:420px}
.mk img{height:52px;max-width:300px;object-fit:contain}
.mk--light,.mk--dark{padding:16px 24px;border-radius:${l.radius}px;background:#fff}.mk--dark{background:${l.dark}}
.mk--name{font-family:${l.heading};font-size:34px;font-weight:700;letter-spacing:-.01em}`;

type TitleOpts = { color?: string; x?: number; y?: number; w?: number; h?: number; big?: number; align?: "left" | "center"; at?: "center" | "flex-start" | "flex-end"; sub?: string };
/** The article's title, sized to its length, in the brand's heading font. */
function title(t: StyleTools, o: TitleOpts = {}): string {
  const n = t.s.title.length;
  const w = o.w ?? 660;
  const size = Math.round((o.big ?? 1) * (n > 84 ? 50 : n > 60 ? 58 : n > 40 ? 68 : 82));
  return `<div class="tt" style="left:${o.x ?? 80}px;top:${o.y ?? 170}px;width:${w}px;height:${o.h ?? 560}px;justify-content:${o.at ?? "center"};text-align:${o.align ?? "left"}"><h1 style="font-size:${size}px;color:${o.color ?? t.l.ink}">${t.esc(t.s.title)}</h1>${t.s.subtitle ? `<p style="color:${o.sub ?? o.color ?? t.l.text}">${t.esc(t.s.subtitle)}</p>` : ""}</div>`;
}
const at = (x: number, y: number, html: string) => `<div style="position:absolute;left:${x}px;top:${y}px">${html}</div>`;
const svg = (inner: string, defs = "") => `<svg class="art" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${defs ? `<defs>${defs}</defs>` : ""}${inner}</svg>`;
const GRAIN = `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .55 -.1"/></filter>`;
const grain = (o: number) => `<rect width="${W}" height="${H}" filter="url(#grain)" opacity="${o}"/>`;

type Drawn = { bg: string; body: string; css?: string };
type Style = { featured: (t: StyleTools, c: Tones) => Drawn; skin: Skin };
type Skin = "line" | "offset" | "soft" | "flat" | "dark" | "paper";

const sketchGen = roughjs.generator();
/** An object or a shape as a pencil would draw it (Rough.js). The seed is fixed, so a retry draws the same lines. */
function rough(d: string, x: number, y: number, size: number, o: { fill?: string; stroke: string; seed: number; gap?: number }): string {
  const k = size / 256;
  const made = sketchGen.toPaths(sketchGen.path(d, { seed: o.seed, roughness: 1.6, bowing: 1.2, stroke: o.stroke, strokeWidth: 3 / k, fill: o.fill, fillStyle: "hachure", hachureGap: (o.gap ?? 11) / k, fillWeight: 3.4 / k, hachureAngle: -41 }));
  return `<g transform="translate(${x} ${y}) scale(${k.toFixed(4)})">${made.map((p) => `<path d="${p.d}" stroke="${p.stroke}" stroke-width="${p.strokeWidth}" fill="${p.fill && p.fill !== "none" ? p.fill : "none"}" stroke-linecap="round"/>`).join("")}</g>`;
}

const STYLES: Record<ImageStyleId, Style> = {
  // Fine isometric line drawings (Hairline), one line lit in the brand's color.
  hairline: {
    skin: "line",
    featured: (t, c) => ({
      bg: "#ffffff",
      body: `<svg class="hl" viewBox="${FIGURES[t.art.figure].box}" style="left:800px;top:90px" width="720" height="660">${FIGURES[t.art.figure].svg}</svg>${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
      css: `.hl{position:absolute}.hl path,.hl polygon,.hl ellipse,.hl line,.hl circle{fill:#fff;stroke:${mix(c.strong, "#ffffff", 0.55)};stroke-width:2.2px;vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}
.hl .nf{fill:none}.hl .fo{stroke:none}.hl .sil{stroke:${mix(c.strong, t.l.ink, 0.45)}}.hl .lo{stroke:${c.tint}}.hl .hi{stroke:${c.strong};stroke-width:5px;fill:${c.tint}}.hl .nf.hi{fill:none}.hl .dash{stroke-dasharray:2 7}.hl .dot{stroke:none;fill:${c.strong}}.hl .dot.off{fill:${c.tint}}.hl .ghost path{fill:none}`,
    }),
  },
  // Cards with ink outlines and hard color shadows: the look every article had before styles.
  offset: {
    skin: "offset",
    featured: (t, c) => {
      const card = (x: number, y: number, w: number, h: number, sh: string) => rect(x + 14, y + 14, w, h, t.l.radius, sh) + rect(x, y, w, h, t.l.radius, t.l.surface, `stroke="${t.l.ink}" stroke-width="4"`);
      return {
        bg: t.l.paper,
        body: `${svg(`<rect width="${W}" height="${H}" fill="url(#dots)"/>${card(900, 130, 460, 500, c.p)}${duo(t.art.icons[0], 970, 210, 320, c.tint, t.l.ink)}${card(1240, 90, 230, 210, t.l.ink)}${duo(t.art.icons[1], 1285, 125, 140, c.wash2, t.l.ink)}${card(810, 500, 260, 230, c.q)}${duo(t.art.icons[2], 860, 535, 160, c.wash2, t.l.ink)}`, `<pattern id="dots" width="30" height="30" patternUnits="userSpaceOnUse">${circle(15, 15, 1.8, t.l.dot)}</pattern>`)}${title(t)}${at(80, 72, mark(t.l, darkGround(t.l), t.esc))}`,
      };
    },
  },
  // Pencil and hatching (Rough.js) on warm paper.
  sketch: {
    skin: "paper",
    featured: (t, c) => ({
      bg: c.cream,
      body: `${svg(`${rough(ICONS[t.art.icons[0]].f, 830, 170, 520, { fill: c.p, stroke: t.l.ink, seed: 3 })}${rough(ICONS[t.art.icons[1]].f, 1290, 70, 220, { fill: c.q, stroke: t.l.ink, seed: 5, gap: 8 })}${rough(ICONS[t.art.icons[2]].f, 1310, 560, 210, { fill: c.q, stroke: t.l.ink, seed: 8, gap: 8 })}`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
    }),
  },
  // White lines on a deep sheet with a grid, dimensions and marks.
  blueprint: {
    skin: "dark",
    featured: (t, c) => {
      const line = 'stroke="#ffffff" stroke-width="2" fill="none"';
      const dim = (x1: number, y1: number, x2: number, y2: number) => `<path d="M${x1} ${y1}L${x2} ${y2}" ${line} opacity=".7"/>${[[x1, y1], [x2, y2]].map(([x, y]) => `<path d="M${x - 9} ${y + 9}L${x + 9} ${y - 9}" stroke="#fff" stroke-width="3"/>`).join("")}`;
      return {
        bg: c.deep,
        body: `${svg(`<rect width="${W}" height="${H}" fill="url(#g1)"/><rect width="${W}" height="${H}" fill="url(#g2)"/>${circle(1160, 410, 300, "none", `${line} stroke-dasharray="4 12" opacity=".6"`)}<path d="M820 410H1500M1160 70V750" ${line} stroke-dasharray="26 8 4 8" opacity=".45"/>${ic(t.art.icons[0], "b", 940, 190, 440, "#ffffff", 'opacity=".1"')}${ic(t.art.icons[0], "l", 940, 190, 440, "#ffffff")}${dim(960, 700, 1360, 700)}${dim(1430, 220, 1430, 600)}${ic(t.art.icons[1], "l", 1395, 60, 130, "#ffffff", 'opacity=".8"')}${ic(t.art.icons[2], "l", 830, 640, 110, "#ffffff", 'opacity=".8"')}<rect x="32" y="32" width="1536" height="776" ${line} opacity=".5"/>`, `<pattern id="g1" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="#fff" stroke-width="1" opacity=".09"/></pattern><pattern id="g2" width="140" height="140" patternUnits="userSpaceOnUse"><path d="M140 0H0V140" fill="none" stroke="#fff" stroke-width="1.5" opacity=".16"/></pattern>`)}${title(t, { color: "#ffffff" })}${at(80, 76, mark(t.l, true, t.esc))}`,
      };
    },
  },
  // Flat color shapes, no outlines on the ground.
  flat: {
    skin: "flat",
    featured: (t, c) => ({
      bg: c.wash,
      body: `${svg(`${circle(1160, 440, 360, c.tint)}<path d="M0 750C420 690 1040 760 1600 650V840H0Z" fill="${c.mid}" opacity=".55"/>${ic(t.art.icons[0], "f", 920, 190, 500, c.strong)}${circle(1420, 210, 105, c.q)}${ic(t.art.icons[1], "f", 1355, 145, 130, c.onQ)}${circle(900, 620, 95, "#ffffff")}${ic(t.art.icons[2], "f", 842, 562, 116, c.strong)}`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc, c.strong))}`,
    }),
  },
  // One color, one huge object cut by the edge, a strict grid.
  swiss: {
    skin: "flat",
    featured: (t, c) => ({
      bg: c.p,
      body: `${svg(`${ic(t.art.icons[0], "f", 830, -30, 960, c.onP)}`)}${title(t, { color: c.onP, y: 80, h: 560, w: 740, at: "flex-start", big: 1.22 })}<div style="position:absolute;left:80px;right:900px;bottom:150px;height:5px;background:${c.onP}"></div>${at(80, 724, mark(t.l, c.onP === "#ffffff", t.esc, c.onP))}`,
    }),
  },
  // A quiet page: centered title, thin rules, small line drawings.
  editorial: {
    skin: "line",
    featured: (t, c) => ({
      bg: t.l.surface,
      body: `${svg(`<rect x="40" y="40" width="1520" height="760" fill="none" stroke="${t.l.ink}" stroke-width="2"/><path d="M620 640H700M900 640H980" stroke="${t.l.ink}" stroke-width="2"/>${ic(t.art.icons[0], "l", 735, 575, 130, c.strong)}`)}<div style="position:absolute;left:0;right:0;top:96px;display:flex;justify-content:center">${mark(t.l, false, t.esc)}</div>${title(t, { x: 210, w: 1180, y: 175, h: 390, align: "center", big: 1.4 })}`,
    }),
  },
  // Tiles of different sizes, each with one idea.
  bento: {
    skin: "soft",
    featured: (t, c) => {
      const r = Math.max(22, t.l.radius + 10);
      return {
        bg: t.l.paper,
        body: `${svg(`${rect(800, 60, 440, 440, r, c.p)}${ic(t.art.icons[0], "f", 885, 135, 270, c.onP)}${rect(1260, 60, 280, 280, r, c.tint)}${duo(t.art.icons[1], 1310, 110, 180, "#ffffff", t.l.ink)}${rect(800, 520, 280, 260, r, t.l.surface, `stroke="${t.l.line}" stroke-width="2"`)}${range(4).map((i) => rect(840, 570 + i * 44, [200, 160, 180, 90][i], 18, 9, i ? t.l.line : c.strong)).join("")}${rect(1100, 520, 440, 260, r, c.q)}<g clip-path="url(#tile)">${ic(t.art.icons[2], "f", 1230, 545, 330, c.onQ)}</g>${rect(1260, 360, 280, 140, r, t.l.ink)}${circle(1330, 430, 26, c.q)}${rect(1376, 408, 120, 14, 7, "#ffffff", 'opacity=".9"')}${rect(1376, 438, 80, 14, 7, "#ffffff", 'opacity=".45"')}`, `<clipPath id="tile">${rect(1100, 520, 440, 260, r, "#000")}</clipPath>`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
      };
    },
  },
  // Two big silhouettes, overlapping where the colors mix.
  duotone: {
    skin: "flat",
    featured: (t, c) => ({
      bg: t.l.surface,
      body: `${svg(`${rect(800, 0, 800, H, 0, c.tint)}<g style="isolation:isolate">${ic(t.art.icons[0], "f", 800, 90, 620, c.p, 'style="mix-blend-mode:multiply"')}${ic(t.art.icons[1], "f", 1150, 330, 440, c.q, 'style="mix-blend-mode:multiply"')}</g>`)}${title(t, { w: 640 })}${at(80, 72, mark(t.l, false, t.esc))}`,
    }),
  },
  // Two inks printed slightly out of line, with paper grain.
  riso: {
    skin: "paper",
    featured: (t, c) => ({
      bg: c.cream,
      body: `${svg(`<g style="isolation:isolate">${circle(1170, 420, 330, luminance(c.q) < 0.45 ? mix(c.q, "#ffffff", 0.5) : c.q, 'style="mix-blend-mode:multiply" opacity=".85"')}${ic(t.art.icons[0], "f", 900, 150, 540, c.p, 'style="mix-blend-mode:multiply" opacity=".92"')}${ic(t.art.icons[0], "l", 918, 164, 540, t.l.ink, 'style="mix-blend-mode:multiply" opacity=".8"')}${ic(t.art.icons[1], "f", 1370, 590, 170, c.p, 'style="mix-blend-mode:multiply" opacity=".9"')}${ic(t.art.icons[2], "f", 800, 90, 160, c.p, 'style="mix-blend-mode:multiply" opacity=".9"')}</g><rect x="760" width="840" height="${H}" filter="url(#grain)" fill="#fff" opacity=".35" style="mix-blend-mode:screen"/>${grain(0.14)}`, GRAIN)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
    }),
  },
  // The object made of printed dots that grow down the page.
  halftone: {
    skin: "flat",
    featured: (t, c) => ({
      bg: t.l.surface,
      body: `${svg(`${range(46).flatMap((r) => range(44).map((k) => [812 + k * 18 + (r % 2) * 9, 12 + r * 18, 1.2 + (r / 46) * 5] as const)).map(([x, y, r]) => circle(x, y, +r.toFixed(1), c.tint)).join("")}<g clip-path="url(#obj)">${rect(800, 0, 800, H, 0, t.l.surface)}${range(48).flatMap((r) => range(48).map((k) => [860 + k * 14 + (r % 2) * 7, 90 + r * 14, 4.2 + (r / 48) * 5.4] as const)).map(([x, y, r]) => circle(x, y, +r.toFixed(1), c.strong)).join("")}</g>`, `<clipPath id="obj"><path d="${ICONS[t.art.icons[0]].f}" transform="translate(860 90) scale(2.578)"/></clipPath>`)}${title(t, { w: 640 })}${at(80, 72, mark(t.l, false, t.esc))}`,
    }),
  },
  // Sheets of paper cut into a deep frame.
  papercut: {
    skin: "soft",
    featured: (t, c) => {
      const layer = (r: number, fill: string, k: number) => {
        const pts = range(9).map((i) => {
          const a = (i / 9) * Math.PI * 2 + k * 0.5;
          const d = r * (1 + 0.09 * Math.sin(i * 2.4 + k * 1.7));
          return [1165 + Math.cos(a) * d * 1.04, 420 + Math.sin(a) * d];
        });
        const mid = (i: number) => [(pts[i % 9][0] + pts[(i + 1) % 9][0]) / 2, (pts[i % 9][1] + pts[(i + 1) % 9][1]) / 2].map((n) => n.toFixed(0)).join(" ");
        const hole = `M${mid(8)}${range(9).map((i) => `Q${pts[i].map((n) => n.toFixed(0)).join(" ")} ${mid(i)}`).join("")}Z`;
        return `<path fill-rule="evenodd" d="M-60 -60H1660V900H-60Z${hole}" fill="${fill}" filter="url(#sh)"/>`;
      };
      const steps = [mix(c.p, "#000000", 0.25), c.p, mix(c.p, "#ffffff", 0.3), mix(c.p, "#ffffff", 0.55), mix(c.p, "#ffffff", 0.76), c.wash];
      return {
        bg: steps[0],
        body: `${svg(`${rect(0, 0, W, H, 0, steps[0])}${layer(215, steps[1], 1)}${layer(252, steps[2], 2)}<g filter="url(#sh)">${ic(t.art.icons[0], "f", 990, 245, 350, readableOn(steps[0], ["#ffffff", t.l.ink], 3))}</g>${layer(289, steps[3], 3)}${layer(326, steps[4], 4)}${layer(362, steps[5], 5)}`, `<filter id="sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="9" stdDeviation="9" flood-color="#000" flood-opacity=".28"/></filter>`)}${title(t, { w: 610 })}${at(80, 72, mark(t.l, false, t.esc))}`,
      };
    },
  },
  // Chunky objects with depth, light from the top left.
  soft3d: {
    skin: "soft",
    featured: (t, c) => {
      const solid = (name: string, x: number, y: number, size: number, col: string, depth: number) => {
        const side = mix(col, "#000000", 0.34);
        return `<g filter="url(#soft)">${range(depth).map((i) => ic(name, "f", x + (depth - i) * 0.9, y + (depth - i), size, side, `stroke="${side}" stroke-width="7" stroke-linejoin="round"`)).join("")}</g>${ic(name, "f", x, y, size, col, `stroke="${col}" stroke-width="7" stroke-linejoin="round"`)}${ic(name, "f", x, y, size, "url(#lit)")}`;
      };
      return {
        bg: `radial-gradient(circle at 72% 45%, #ffffff 0%, ${c.tint} 95%)`,
        body: `${svg(`${solid(t.art.icons[0], 920, 160, 470, c.p, 34)}${solid(t.art.icons[1], 1340, 90, 180, c.q, 18)}${solid(t.art.icons[2], 830, 560, 180, c.q, 18)}`, `<linearGradient id="lit" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".55" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient><filter id="soft" x="-20%" y="-20%" width="150%" height="160%"><feDropShadow dx="16" dy="34" stdDeviation="22" flood-color="${c.deep}" flood-opacity=".3"/></filter>`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
      };
    },
  },
  // Frosted panels over the brand's colors.
  glass: {
    skin: "dark",
    featured: (t, c) => {
      const pane = (x: number, y: number, w: number, h: number, name: string, size: number, rot: number) => `<div class="pane" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform:rotate(${rot}deg)"><svg width="${size}" height="${size}" viewBox="0 0 256 256"><path d="${ICONS[name].b}" fill="#fff" opacity=".35"/><path d="${ICONS[name].l}" fill="#fff" stroke="#fff" stroke-width="3"/></svg></div>`;
      const deep = mix(c.strong, "#0a0c12", 0.35);
      return {
        bg: `radial-gradient(circle at 88% 18%, ${mix(c.q, deep, 0.2)} 0, transparent 34%), radial-gradient(circle at 58% 92%, ${mix(c.p, deep, luminance(c.p) > 0.5 ? 0.45 : 0.1)} 0, transparent 40%), linear-gradient(120deg, ${c.deep}, ${deep})`,
        body: `${svg(`${circle(1350, 230, 170, c.q)}${circle(930, 650, 130, mix(c.p, "#ffffff", 0.4))}`)}${pane(930, 150, 430, 470, t.art.icons[0], 290, -4)}${pane(1290, 450, 230, 230, t.art.icons[1], 136, 6)}${pane(800, 520, 200, 200, t.art.icons[2], 118, -8)}${title(t, { color: "#ffffff" })}${at(80, 72, mark(t.l, true, t.esc))}`,
        css: `.pane{position:absolute;display:grid;place-items:center;border-radius:36px;background:linear-gradient(140deg,rgba(255,255,255,.3),rgba(255,255,255,.08));border:2px solid rgba(255,255,255,.45);backdrop-filter:blur(26px);box-shadow:0 30px 60px rgba(0,0,0,.25)}`,
      };
    },
  },
  // Soft light in the brand's colors behind a large title.
  aurora: {
    skin: "soft",
    featured: (t, c) => ({
      bg: "#ffffff",
      body: `${svg(`<g filter="url(#blur)">${circle(220, 760, 330, c.mid)}${circle(1420, 120, 360, c.p, 'opacity=".75"')}${circle(1250, 800, 330, c.q, 'opacity=".7"')}${circle(560, 60, 260, c.wash2)}</g>${grain(0.12)}`, `${GRAIN}<filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="110"/></filter>`)}<div class="pill">${t.art.icons.map((n) => `<svg width="64" height="64" viewBox="0 0 256 256"><path d="${ICONS[n].b}" fill="${c.tint}"/><path d="${ICONS[n].l}" fill="${t.l.ink}" stroke="${t.l.ink}" stroke-width="4"/></svg>`).join("")}</div>${title(t, { x: 200, w: 1200, y: 290, h: 330, align: "center", big: 1.3, color: "#11131a" })}<div style="position:absolute;left:0;right:0;bottom:64px;display:flex;justify-content:center">${mark(t.l, false, t.esc, "#11131a")}</div>`,
      css: `.pill{position:absolute;left:50%;top:110px;transform:translateX(-50%);display:flex;gap:34px;padding:26px 40px;border-radius:999px;background:rgba(255,255,255,.75);border:2px solid #fff;box-shadow:0 20px 50px rgba(20,24,40,.14)}`,
    }),
  },
  // Lines of light on a dark ground.
  glow: {
    skin: "dark",
    featured: (t, c) => {
      const lamp = (col: string) => (luminance(col) < 0.25 ? mix(col, "#ffffff", 0.45) : col);
      const neon = (n: string, x: number, y: number, s: number, col: string) => `<g filter="url(#glow)">${ic(n, "l", x, y, s, lamp(col), `stroke="${lamp(col)}" stroke-width="2"`)}</g>${ic(n, "l", x, y, s, mix(lamp(col), "#ffffff", 0.7))}`;
      return {
        bg: `radial-gradient(circle at 73% 50%, ${mix(c.deep, c.p, 0.3)} 0, #0b0c12 62%)`,
        body: `${svg(`<g stroke="${lamp(c.p)}" stroke-width="2" opacity=".3">${range(17).map((k) => k - 6).map((i) => `<path d="M${1160 + (i - 4) * 150} 640L${1160 + (i - 4) * 420} 840"/>`).join("")}${[640, 668, 708, 766].map((y) => `<path d="M0 ${y}H1600"/>`).join("")}</g>${neon(t.art.icons[0], 940, 150, 450, c.p)}${neon(t.art.icons[1], 1390, 90, 150, c.q)}${neon(t.art.icons[2], 810, 450, 140, c.q)}`, `<filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="16" result="a"/><feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b"/><feMerge><feMergeNode in="a"/><feMergeNode in="a"/><feMergeNode in="b"/></feMerge></filter>`)}${title(t, { color: "#ffffff" })}${at(80, 72, mark(t.l, true, t.esc))}`,
      };
    },
  },
  // A grid of circles, arcs and squares, with the objects among them.
  bauhaus: {
    skin: "flat",
    featured: (t, c) => {
      const S = 210;
      const seed = hash(t.s.title);
      const cols = [c.p, c.q, t.l.ink, c.tint];
      const cell = (i: number) => {
        const [x, y] = [760 + (i % 4) * S, Math.floor(i / 4) * S];
        const g = cols[(i * 3 + seed) % 4];
        const f = cols[(i * 3 + seed + 1 + (i % 2)) % 4];
        const slot = [5, 3, 12].indexOf(i);
        const bg = rect(x, y, S + 1, S + 1, 0, g);
        if (slot >= 0) return bg + ic(t.art.icons[slot], "f", x + 28, y + 28, S - 56, readableOn(g, ["#ffffff", t.l.ink], 3));
        const kind = (i * 7 + seed) % 5;
        if (kind === 0) return bg + circle(x + S / 2, y + S / 2, S / 2, f);
        if (kind === 1) return `${bg}<path d="M${x} ${y}A${S} ${S} 0 0 1 ${x + S} ${y + S}H${x}Z" fill="${f}"/>`;
        if (kind === 2) return `${bg}<path d="M${x} ${y + S}A${S / 2} ${S / 2} 0 0 1 ${x + S} ${y + S}ZM${x} ${y + S / 2}A${S / 2} ${S / 2} 0 0 1 ${x + S} ${y + S / 2}Z" fill="${f}"/>`;
        if (kind === 3) return `${bg}<path d="M${x} ${y}L${x + S} ${y + S}H${x}Z" fill="${f}"/>`;
        return bg + range(3).map((k) => rect(x, y + k * 70 + 18, S + 1, 35, 0, f)).join("");
      };
      return { bg: t.l.surface, body: `${svg(range(16).map(cell).join(""))}${title(t, { w: 620 })}${at(80, 72, mark(t.l, false, t.esc))}` };
    },
  },
  // The objects repeated like wrapping paper, the title on a card.
  pattern: {
    skin: "flat",
    featured: (t, c) => ({
      bg: c.p,
      body: `${svg(range(7).flatMap((r) => range(12).map((k) => ic(t.art.icons[(r + k) % 3], "f", -40 + k * 146 + (r % 2) * 73, -30 + r * 132, 92, (r + k) % 3 === 1 ? c.q : c.onP, `opacity="${(r + k) % 3 === 1 ? 0.95 : 0.26}"`))).join(""))}<div class="plate"></div>${title(t, { x: 200, w: 760, y: 250, h: 340 })}${at(200, 170, mark(t.l, false, t.esc))}`,
      css: `.plate{position:absolute;left:120px;top:110px;width:920px;height:620px;border-radius:${t.l.radius + 8}px;background:${t.l.surface};box-shadow:0 30px 70px rgba(0,0,0,.22)}`,
    }),
  },
  // Shiny 3D objects (Fluent Emoji) in their own colors, on the brand's.
  emoji: {
    skin: "soft",
    featured: (t, c) => {
      const obj = (n: string, x: number, y: number, s: number, rot: number) => `<image href="data:image/webp;base64,${EMOJI[EMOJI_OF[n]]}" x="${x}" y="${y}" width="${s}" height="${s}" transform="rotate(${rot} ${x + s / 2} ${y + s / 2})" filter="url(#drop)"/>`;
      return {
        bg: c.wash,
        body: `${svg(`${circle(1165, 420, 338, c.tint)}${circle(1165, 420, 264, c.p)}${obj(t.art.icons[1], 1370, 84, 178, 10)}${obj(t.art.icons[2], 796, 574, 178, -10)}${obj(t.art.icons[0], 935, 190, 460, 0)}`, `<filter id="drop" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="20" stdDeviation="18" flood-color="${c.deep}" flood-opacity=".32"/></filter>`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
      };
    },
  },
  // Watercolor washes (painted with p5.brush) under fine ink lines.
  watercolor: {
    skin: "paper",
    featured: (t, c) => {
      const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
      // A wash is dark on white. How dark it is says how much paint sits there: thin paint is light, pooled paint is deep.
      const paint = (id: string, col: string) => {
        const scale = [mix(col, "#ffffff", 0.55), mix(col, "#ffffff", 0.3), col, mix(col, "#0a0c12", 0.22), mix(col, "#0a0c12", 0.4)].map(rgb);
        return `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%"><feColorMatrix values="-1 0 0 0 1 -1 0 0 0 1 -1 0 0 0 1 -1 0 0 0 1"/><feComponentTransfer>${["R", "G", "B"].map((f, i) => `<feFunc${f} type="table" tableValues="${scale.map((v) => v[i].toFixed(3)).join(" ")}"/>`).join("")}<feFuncA type="table" tableValues="0 .5 .8 .95 1 1 1 1 1 1"/></feComponentTransfer></filter>`;
      };
      const wash = (n: string, x: number, y: number, s: number, f: string, more = "") => `<image href="data:image/webp;base64,${PAINT[n]}" x="${x - (s * 22) / 256}" y="${y - (s * 22) / 256}" width="${(s * 300) / 256}" height="${(s * 300) / 256}" filter="url(#${f})" ${more}/>`;
      // At the big size the line is thinned, so the paint leads.
      const obj = (n: string, x: number, y: number, s: number, f: string) => `${wash(n, x + s * 0.02, y + s * 0.02, s, f, 'style="mix-blend-mode:multiply"')}${ic(n, "l", x, y, s, t.l.ink, `filter="url(#${s > 300 ? "pen" : "hand"})"`)}`;
      const hand = (id: string, from: string, first: string) => `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%">${first}<feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="${from}" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter>`;
      return {
        bg: "#fdfbf6",
        body: `${svg(`<g style="isolation:isolate">${wash("cloud", 700, -40, 900, "w3", 'opacity=".5"')}${obj(t.art.icons[1], 1370, 80, 180, "w2")}${obj(t.art.icons[2], 800, 590, 180, "w2")}${obj(t.art.icons[0], 920, 170, 480, "w1")}</g>${grain(0.1)}`, `${GRAIN}${paint("w1", c.p)}${paint("w2", c.q)}${paint("w3", c.tint)}${hand("hand", "SourceGraphic", "")}${hand("pen", "thin", '<feMorphology in="SourceGraphic" operator="erode" radius="3.4" result="thin"/>')}`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
      };
    },
  },
  // Die-cut stickers with a white edge, a little crooked.
  sticker: {
    skin: "soft",
    featured: (t, c) => {
      const stick = (n: string, x: number, y: number, s: number, col: string, rot: number) => `<g transform="rotate(${rot} ${x + s / 2} ${y + s / 2})"><g filter="url(#lift)">${ic(n, "f", x, y, s, "#ffffff", `stroke="#ffffff" stroke-width="${((34 * 256) / s).toFixed(0)}" stroke-linejoin="round"`)}</g>${ic(n, "f", x, y, s, col)}${ic(n, "l", x, y, s, t.l.ink)}</g>`;
      return {
        bg: c.tint,
        body: `${svg(`${stick(t.art.icons[1], 1250, 90, 270, c.q, 12)}${stick(t.art.icons[2], 830, 500, 250, c.q, -14)}${stick(t.art.icons[0], 900, 160, 440, c.p, -6)}`, `<filter id="lift" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#1a1c28" flood-opacity=".28"/></filter>`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
      };
    },
  },
  // The objects in big square pixels.
  pixel: {
    skin: "offset",
    featured: (t, c) => {
      const px = (id: string, n: number) => `<filter id="${id}" x="0" y="0" width="${W}" height="${H}" filterUnits="userSpaceOnUse"><feFlood x="${n / 2 - 1}" y="${n / 2 - 1}" width="2" height="2" flood-color="#000"/><feComposite width="${n}" height="${n}"/><feTile result="t"/><feComposite in="SourceGraphic" in2="t" operator="in"/><feMorphology operator="dilate" radius="${n / 2}"/></filter>`;
      return {
        bg: c.wash,
        body: `${svg(`<rect width="${W}" height="${H}" fill="url(#cells)"/><g filter="url(#px16)">${ic(t.art.icons[0], "f", 942, 178, 480, mix(c.p, "#000000", 0.45))}${ic(t.art.icons[0], "f", 910, 146, 480, c.p)}</g><g filter="url(#px10)">${ic(t.art.icons[1], "f", 1370, 90, 180, c.q)}${ic(t.art.icons[2], "f", 810, 570, 180, c.q)}</g>`, `${px("px16", 16)}${px("px10", 10)}<pattern id="cells" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="${c.tint}" stroke-width="1.5"/></pattern>`)}${title(t)}${at(80, 72, mark(t.l, false, t.esc))}`,
      };
    },
  },
};

/** The featured image in a style: the page's ground, what sits on it and the css it needs. */
export function drawFeatured(id: ImageStyleId, t: StyleTools): { body: string; css: string } {
  const d = STYLES[id].featured(t, tonesOf(t.l));
  return {
    body: d.body,
    css: `#canvas{padding:0;background:${d.bg}}
.art{position:absolute;inset:0;font-family:${t.l.body}}
.tt{position:absolute;display:flex;flex-direction:column;gap:24px}
.tt h1{line-height:1.1;font-weight:${SERIF_WEIGHT(t.l.heading)};letter-spacing:-.025em;max-width:none;text-wrap:balance;overflow-wrap:break-word}
.tt p{font-size:32px;line-height:1.4}
${markCss(t.l)}
${d.css ?? ""}`,
  };
}
// The serif display fonts come in one weight; a faked bold smears them.
const SERIF_WEIGHT = (stack: string) => (/DM Serif|Instrument Serif/.test(stack) ? 400 : 700);

/** The css that puts the charts, steps, comparisons, checklists and frames in the same look as the featured image. */
export function skin(id: ImageStyleId, l: Look): string {
  const c = tonesOf(l);
  const card = ".card,.frame";
  const plain = `${card}{border-width:0;box-shadow:none}.num,.box,.tick,.blk{border-width:0}`;
  // On a tint the muted gray is too faint for the source line.
  const src = `#canvas .src{color:${l.text}}`;
  switch (STYLES[id].skin) {
    case "offset":
      return id === "pixel" ? `#canvas{background:${c.wash}}${card},.num,.box,.blk{border-radius:0}` : "";
    case "line":
      return `#canvas{background:#fff}${card}{border-width:2px;border-color:${mix(l.ink, "#ffffff", 0.6)};box-shadow:none}#canvas .num,.box{background:#fff;color:${c.strong};border-width:2px;border-color:${c.strong}}.blk{border-width:2px;background:#fff !important}.win .bar,.frame .bar{border-bottom-width:2px;border-color:${mix(l.ink, "#ffffff", 0.6)}}.col h3{border-bottom-width:2px}.tick{border-width:2px}`;
    case "soft":
      return `${src}#canvas{background:${c.wash}}${plain}${card}{border-radius:${l.radius + 10}px;box-shadow:${l.shadow && l.shadow !== "none" && !/[;{}<]/.test(l.shadow) ? l.shadow : "0 18px 44px rgba(24,28,45,.12)"}}.win .bar,.frame .bar,.col h3{border-bottom:2px solid ${l.line}}`;
    case "flat":
      return `${src}#canvas{background:${id === "swiss" || id === "bauhaus" || id === "duotone" || id === "halftone" ? c.tint : c.wash}}${plain}.win .bar,.frame .bar,.col h3{border-bottom:3px solid ${c.strong}}`;
    case "paper":
      return `#canvas{background:${c.cream}}${card}{background:#fffdf8;box-shadow:none;border-radius:${id === "sketch" ? "255px 18px 225px 18px/18px 225px 18px 255px" : "4px"}}.frame{border-radius:6px}`;
    case "dark":
      return `#canvas{background:${id === "glow" ? "#0b0c12" : c.deep}}#canvas>h1,#canvas>.sub,#canvas>.foot .src,#canvas>.foot .mk--name,#canvas>.split li b,#canvas>.split li .t{color:#fff}${plain}#canvas .split li .num{background:#fff;color:${c.deep}}`;
  }
}
/** True when the other templates sit on a dark ground, so the logo under them is picked for it. */
export const darkGround = (l: Look) => STYLES[l.style].skin === "dark" || (l.style === "offset" && luminance(l.paper) < 0.2);
