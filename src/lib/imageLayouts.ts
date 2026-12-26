// The layouts a steps image can take besides its cards (docs/agentic-writing.md, section 5): a road, a ring, a funnel, a
// pyramid, peaks and a two by two. The shapes come from AntV Infographic (imageArtMore.ts), in the brand's colors. The
// text is ours, over them, so it is always in the brand's font, large enough to read, and never cut.
import { contrast, readableOn } from "./brandKit.ts";
import { SHAPES, type Shape } from "./imageArtMore.ts";
import { mix } from "./imageStyles.ts";
import type { ImageSpec, Look, SpecItem } from "./imageTemplates.ts";

/** Each layout, how many parts it holds and when to use it: what the image prompts tell Claude. */
export const LAYOUTS = {
  cards: { min: 2, max: 8, when: "numbered cards, for any process" },
  roadmap: { min: 3, max: 6, when: "a winding road, for a plan or a journey over time" },
  cycle: { min: 3, max: 6, when: "a ring, for a process that starts again after its last step" },
  funnel: { min: 3, max: 5, when: "a funnel, widest first, for stages that fewer people or things get through" },
  pyramid: { min: 3, max: 5, when: "a pyramid, the tip first and the base last, for levels that rest on each other" },
  climb: { min: 3, max: 4, when: "peaks that get higher, for stages of growth" },
  matrix: { min: 4, max: 4, when: "a two by two, for exactly 4 groups side by side, like strengths and weaknesses" },
} as const;
export type Layout = keyof typeof LAYOUTS;
export const layoutHelp = Object.entries(LAYOUTS).map(([id, x]) => `${id} (${x.min === x.max ? x.min : `${x.min} to ${x.max}`} parts: ${x.when})`).join("; ");

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

export function drawLayout(layout: Exclude<Layout, "cards">, l: Look, s: ImageSpec, esc: (v: unknown) => string): { body: string; css: string } {
  const n = s.items.length;
  const shapes: Shape[] = SHAPES[`${layout}${n}`] ?? [];
  // One color, from full strength to lighter, so the parts read as one thing. A pale one keeps its strength,
  // or the last parts would fade into the card, and one that can't be seen on the card gives way to the ink.
  const seen = contrast(l.primary, l.surface);
  const base = seen >= 1.25 ? l.primary : l.ink;
  const tone = (i: number) => (seen >= 1.25 && seen < 2 ? base : mix(base, l.surface, (i / Math.max(1, n - 1)) * 0.5));
  const on = (c: string) => readableOn(c, ["#ffffff", l.dark], 3);
  const text = (i: SpecItem, style = "") => `<div class="it" style="${style}"><b>${esc(i.label)}</b>${i.text ? `<span class="t">${esc(i.text)}</span>` : ""}</div>`;
  const path = (h: Shape, fill: string, more = "") => `<path d="${h.d}" fill="${fill}" ${more}/>`;
  /** The numbers on a drawing, as text over it. */
  const dots = ([x, y, w, h]: number[], fill: (i: number) => string) =>
    shapes.filter((d) => d.dot).map((d) => `<span class="dot" style="left:${pct((d.dot![0] - x) / w)};top:${pct((d.dot![1] - y) / h)};background:${fill(d.i)};color:${on(fill(d.i))}">${d.i + 1}</span>`).join("");
  const drawing = (box: number[], inner: string, stretch = false) => `<svg viewBox="${box.join(" ")}" ${stretch ? 'preserveAspectRatio="none"' : ""}>${inner}</svg>`;
  const css = (more: string) => `.panel{margin-top:48px;padding:52px}
.it b{display:block;font-family:${l.heading};font-size:34px;line-height:1.22;font-weight:700;letter-spacing:-.01em;color:${l.ink}}
.it .t{display:block;margin-top:8px;font-size:30px;line-height:1.38;color:${l.text}}
.dot{position:absolute;transform:translate(-50%,-50%);display:grid;place-items:center;width:72px;height:72px;border-radius:50%;border:5px solid ${l.surface};font-family:${l.heading};font-size:34px;font-weight:800}
${more}`;

  switch (layout) {
    case "funnel":
    case "pyramid": {
      const step = layout === "funnel" ? 85 : 82;
      const xs = shapes.flatMap((h) => [...h.d!.matchAll(/(-?[\d.]+) -?[\d.]+/g)].map((m) => Number(m[1])));
      const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
      return {
        body: `<div class="lay" style="grid-template-rows:repeat(${n},minmax(128px,1fr))">${drawing([x0, -5, x1 - x0, step * n], shapes.map((h) => path(h, tone(h.i))).join(""), true)}${s.items.map((i, k) => `<span class="n" style="color:${on(tone(k))};grid-row:${k + 1}${layout === "pyramid" && !k ? ";padding-top:34px" : ""}">${k + 1}</span>${text(i, `grid-row:${k + 1}`)}`).join("")}</div>`,
        css: css(`.lay{position:relative;display:grid;grid-template-columns:560px 1fr;column-gap:56px}
.lay svg{position:absolute;left:0;top:0;width:560px;height:100%}
.n{position:relative;grid-column:1;place-self:center;font-family:${l.heading};font-size:42px;font-weight:800}
.lay .it{grid-column:2;align-self:stretch;display:flex;flex-direction:column;justify-content:center;padding:20px 0;border-top:2px solid ${l.line}}
.lay .n+.it[style="grid-row:1"]{border-top:0}`),
      };
    }
    case "cycle": {
      // The ring moves with the number of parts. Its first piece starts at the top: the inner edge, then the outer one.
      const [cx, , , y] = [...shapes[0].d!.matchAll(/-?[\d.]+/g)].map(Number);
      const box = [cx - 184, y - 4, 368, 368];
      const right = Math.ceil(n / 2);
      const side = (list: SpecItem[], from: number, back = false) => `<div class="side${back ? " left" : ""}">${(back ? [...list].reverse() : list).map((i, k) => `<div class="part"><span class="tag" style="color:${contrast(base, l.surface) >= 3 ? base : l.ink}">${from + (back ? list.length - 1 - k : k) + 1}</span>${text(i)}</div>`).join("")}</div>`;
      return {
        body: `<div class="lay">${side(s.items.slice(right), right, true)}<div class="ring">${drawing(box, shapes.filter((h) => h.d).map((h) => path(h, h.tone === "soft" ? mix(tone(h.i), l.surface, 0.72) : tone(h.i))).join(""))}${dots(box, () => l.ink)}</div>${side(s.items.slice(0, right), 0)}</div>`,
        css: css(`.lay{display:grid;grid-template-columns:1fr 500px 1fr;gap:44px;align-items:center}
.ring{position:relative}.ring svg{display:block;width:500px;height:500px}
.side{display:flex;flex-direction:column;justify-content:space-around;gap:44px;align-self:stretch}.left{text-align:right}
.tag{display:block;margin-bottom:4px;font-family:${l.heading};font-size:34px;font-weight:800}`),
      };
    }
    case "climb": {
      const ys = shapes.flatMap((h) => [...h.d!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
      const [w, top, end] = [Math.max(...ys.map((p) => p[0])), Math.min(...ys.map((p) => p[1])), Math.max(...ys.map((p) => p[1]))];
      const rise = (i: number) => tone(n - 1 - i);
      const fill = (h: Shape) => ({ rock: rise(h.i), rockdark: mix(rise(h.i), "#000000", 0.2), snow: mix(rise(h.i), "#ffffff", 0.82), snowdark: mix(rise(h.i), "#ffffff", 0.62) })[h.tone as "rock"];
      return {
        body: `${drawing([0, top - 6, w, end - top + 6], shapes.map((h) => path(h, fill(h))).join(""))}<div class="lay" style="grid-template-columns:repeat(${n},minmax(0,1fr))">${s.items.map((i, k) => `<div style="border-top-color:${rise(k)}"><span class="no">${k + 1}</span>${text(i)}</div>`).join("")}</div>`,
        css: css(`.panel>svg{display:block;width:100%;height:auto;max-height:440px}
.lay{display:grid;gap:32px}.lay>div{border-top:12px solid;padding-top:24px}
.no{display:block;font-family:${l.heading};font-size:42px;line-height:1.1;font-weight:800;color:${l.ink};margin-bottom:8px}`),
      };
    }
    case "roadmap": {
      const box = [222, -36, 416, 96 * (n + 1)];
      return {
        body: `<div class="lay" style="grid-template-rows:repeat(${n + 1},minmax(112px,1fr))"><div class="road">${drawing(box, shapes.filter((h) => h.d).map((h) => (h.tone === "road" ? path(h, mix(l.ink, l.surface, 0.28), `stroke="${mix(l.ink, l.surface, 0.28)}" stroke-width="4" stroke-linejoin="round"`) : path(h, "none", `stroke="${l.surface}" stroke-width="3" stroke-dasharray="8 8" stroke-linecap="round"`))).join(""), true)}${dots(box, () => base)}</div>${s.items.map((i, k) => text(i, `grid-row:${k + 1}/span 2;grid-column:${k % 2 ? 3 : 1};text-align:${k % 2 ? "left" : "right"}`)).join("")}</div>`,
        css: css(`.panel{padding-top:16px;padding-bottom:16px}
.lay{display:grid;grid-template-columns:1fr 480px 1fr;column-gap:40px}
.road{position:relative;grid-column:2;grid-row:1/-1}.road svg{position:absolute;inset:0;width:100%;height:100%}
.lay .it{align-self:center;padding:10px 0}`),
      };
    }
    case "matrix": {
      const fills = [l.primary, l.secondary, l.ink, mix(l.primary, l.surface, 0.76)];
      return {
        body: `<div class="lay">${s.items.map((i, k) => `<div class="q" style="background:${fills[k]};--on:${on(fills[k])};border-radius:${[0, 1, 2, 3].map((c) => (c === [2, 3, 1, 0][k] ? "0" : `${l.radius + 12}px`)).join(" ")}">${text(i)}</div>`).join("")}</div>`,
        css: css(`.lay{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.q{min-height:280px;padding:44px;display:flex;align-items:center}
.q .it b,.q .it .t{color:var(--on)}.q .it b{font-size:40px}`),
      };
    }
  }
}
