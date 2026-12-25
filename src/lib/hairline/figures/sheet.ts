// A page of text that shows what a writing skill does to it. The page never changes; each skill brings its own lines
// and where they go: one trims them to the pointer, one sorts them, one lifts every repeat of the same phrase.

import { Cam, circ, clamp, facing, fit, lerp, open, poly, proj, ringAt, rrect, unproj, type Projector, type Sample, type Vec2, type Vec3 } from "../core/iso.ts";
import { spring, stepS, tdone, tset, tval, tween, type Tween } from "../core/motion.ts";
import { disposer, mk, pointer, put, register, solid, type FigureMount, type Tour } from "../core/stage.ts";
import { lid, slab } from "../core/slab.ts";
import { figure } from "../mount.ts";

/** The page, in world units: text runs along u, lines stack along v. */
const W = 96, H = 128, TOP = 4;
const cam = Cam(45, 0.5, 2.12);
fit(cam, [[0, 0, 0], [W, 0, 0], [0, H, 0], [W, H, 0], [0, 0, 14]] as Vec3[], 200, 164);
const P: Projector = proj(cam), front = facing(cam);

/** Where a line lies: from u0 to u1 across the page at v, `w` half its thickness, `z` how far it's lifted. */
type Pose = { u0: number; u1: number; v: number; w?: number; z?: number };
/** Something on the page: where it answers from, and how to draw it at t (0 rest, 1 answered). */
type Item = { u: number; v: number; kin?: number; make(g: Element): { paint(t: number): void; hot: Element } };

const bar = (a: Pose, b: Partial<Pose> = {}, kin?: number): Item => {
  const to = { ...a, ...b };
  return {
    u: (a.u0 + a.u1) / 2, v: a.v, kin,
    make(g) {
      const s = solid(g);
      return {
        hot: s.sil,
        paint(t) {
          const m = (k: "u0" | "u1" | "v" | "w" | "z", d = 0) => lerp(a[k] ?? d, to[k] ?? a[k] ?? d, t);
          const u0 = m("u0"), u1 = m("u1"), v = m("v"), w = m("w", 1.7), z = TOP + m("z");
          put(s, u1 - u0 < 1 ? { sil: "", crease: "" } : slab(P, front, rrect(u0, v - w, u1, v + w, w, 3), null, z, z + 1.6));
        },
      };
    },
  };
};

/** A line drawn as one stroke; `at(t)` gives its points. */
const stroke = (u: number, v: number, at: (t: number) => Vec3[], cls = "sil", kin?: number): Item => ({
  u, v, kin,
  make(g) {
    const p = mk("path", { class: `nf ${cls}` }, g);
    return { hot: p, paint: (t) => p.setAttribute("d", open(at(t).map(([x, y, z]) => P(x, y, z)))) };
  },
});

/** A block that rises off the page: a chart's column, a picture's frame. */
const block = (u0: number, v0: number, u1: number, v1: number, h: number, r = 2): Item => ({
  u: (u0 + u1) / 2, v: (v0 + v1) / 2,
  make(g) {
    const s = solid(g), [ring, inner] = lid(u0, v0, u1, v1, r, 1.6);
    return { hot: s.sil, paint: (t) => put(s, slab(P, front, ring, inner, TOP, TOP + lerp(1, h, t))) };
  },
});

/** Which lines answer: the ones by the pointer, all of them, those down to the pointer, those past it, or its twins. */
type Ask = "near" | "all" | "upto" | "past" | "kin";
type Page = { ask: Ask; reach?: number; /** A ruler across the page rides with the pointer. */ ruler?: boolean; tour?: Array<[number, number]>; items: Item[] };

function engine(page: Page): FigureMount {
  return ({ stage, svg }) => {
    const bag = disposer();
    const [ring, inner] = lid(0, 0, W, H, 8, 3.4);
    put(solid(svg), slab(P, front, ring, inner, 0, TOP));
    const parts = page.items.map((it) => ({ it, ...it.make(mk("g", {}, svg)), t: tween(0) as Tween }));
    const rule = page.ruler ? solid(svg) : null, rv = spring(6);
    rule?.sil.classList.add("hi");
    let at: Vec2 | null = null, hot: Element | null = null;

    const aim = () => {
      const now = performance.now();
      const near = at ? parts.reduce((a, b) => (Math.abs(b.it.v - at![1]) + Math.abs(b.it.u - at![0]) * 0.25 < Math.abs(a.it.v - at![1]) + Math.abs(a.it.u - at![0]) * 0.25 ? b : a)) : null;
      for (const p of parts) {
        const d = at ? Math.abs(p.it.v - at[1]) : 0;
        const on =
          at !== null &&
          (page.ask === "all" || (page.ask === "near" && d < (page.reach ?? 12)) || (page.ask === "upto" && p.it.v < at[1] + 3) || (page.ask === "past" && p.it.v > at[1]) || (page.ask === "kin" && p.it.kin !== undefined && p.it.kin === near?.it.kin));
        tset(p.t, on ? 1 : 0, now, page.ask === "all" || page.ask === "kin" ? d * 5 : 0);
      }
      if (rule) rv.t = at ? clamp(at[1], 6, H - 6) : 6;
      const next = rule ? null : (near?.hot ?? null);
      if (next !== hot) {
        hot?.classList.remove("hi");
        next?.classList.add("hi");
        hot = next;
      }
      loop.wake();
    };
    const tick = (dt: number, now: number) => {
      let live = false;
      for (const p of parts) {
        p.paint(tval(p.t, now));
        live ||= !tdone(p.t, now);
      }
      if (rule) {
        live = stepS(rv, dt) || live;
        put(rule, slab(P, front, rrect(-7, rv.x - 2.4, W + 7, rv.x + 2.4, 2.4, 4), null, TOP + 9, TOP + 11.4));
      }
      return live;
    };
    const loop = register(stage, tick);
    bag.add(loop.unregister);
    bag.add(
      pointer(stage, {
        move: ([x, y]) => {
          const [u, v] = unproj(cam, x, y, TOP);
          at = [clamp(u, 0, W), clamp(v, 0, H)];
          aim();
        },
        leave: () => {
          at = null;
          aim();
        },
      }),
    );
    bag.add(() => svg.replaceChildren());
    return { set() {}, destroy: bag.dispose };
  };
}

const TOUR: Array<[number, number]> = [[48, 34], [48, 62], [48, 92], [48, 112]];
const sheet = (id: string, page: Page) => figure({ id: `sheet-${id}`, engine: engine(page), tour: [...(page.tour ?? TOUR).map(([u, v]) => P(u, v, TOP)), null] as Tour });

const L = 11, R = 85;
const row = (i: number) => 29 + i * 10.6;
const rows = (n = 9) => Array.from({ length: n }, (_, i) => i);
const title = (u1 = 56, b: Partial<Pose> = {}) => bar({ u0: L, u1, v: 15, w: 3 }, b);
const ENDS = [84, 78, 85, 70, 82, 85, 74, 80, 52];
const wobble = (u0: number, u1: number, v: number, amp: number, z = TOP): Vec3[] => Array.from({ length: 61 }, (_, k) => [lerp(u0, u1, k / 60), v + Math.sin(k * 0.62) * amp, z] as Vec3);
const flat = (ring: readonly Sample[], u: number, v: number, z: number): Vec3[] => ring.map((q) => [u + q.u, v + q.v, z]);

/** Writes down to where you point. */
export const write = sheet("write", { ask: "upto", items: [title(), ...rows().flatMap((i) => [stroke(L, 999, () => [[L, row(i), TOP], [ENDS[i], row(i), TOP]], "lo"), bar({ u0: L, u1: i < 2 ? ENDS[i] : L, v: row(i) }, { u1: ENDS[i], z: 1 })])] });
/** The answer climbs from the bottom of the page to the top. */
export const lead = sheet("lead", { ask: "all", tour: [[48, 98]], items: [title(), ...rows().map((i) => (i === 7 ? bar({ u0: L, u1: 80, v: row(7), w: 2.6 }, { v: row(0), z: 5 }) : bar({ u0: L, u1: ENDS[i], v: row(i) }, { v: row(i < 7 ? i + 1 : i) })))] });
/** Lines all the same length find their own rhythm. */
export const vary = sheet("vary", { ask: "near", reach: 34, items: [title(), ...rows().map((i) => bar({ u0: L, u1: 78, v: row(i) }, { u1: [85, 40, 72, 28, 85, 62, 34, 80, 48][i], z: 2 }))] });
/** A bar reads the page and lifts what it's over. */
export const scan = sheet("scan", { ask: "near", reach: 7, ruler: true, items: [title(), ...rows().map((i) => bar({ u0: L, u1: ENDS[i], v: row(i) }, { z: 5 }))] });
/** Point at a phrase and every repeat of it lifts. */
export const repeat = sheet("repeat", {
  ask: "kin", tour: [[24, 40], [50, 61], [74, 93]],
  items: [title(), ...rows().flatMap((i) => { const cut = [[L, 32, 1], [36, 58, 2], [62, 85, 3]].slice(i % 3).concat([[L, 32, 1], [36, 58, 2], [62, 85, 3]].slice(0, i % 3)); return [[L, 32], [36, 58], [62, i === 8 ? 62 : 85]].map(([a, b], k) => bar({ u0: a, u1: b, v: row(i) }, { z: 8 }, cut[k][2])); })],
});
/** Sections out of place fall into order. */
export const reorder = sheet("reorder", {
  ask: "all", tour: [[48, 62]],
  items: [0, 1, 2].flatMap((s) => { const from = [2, 0, 1][s], off = [14, -3, 8][s]; return [0, 1, 2, 3].map((k) => { const head = k === 0; const v = (n: number) => 15 + n * 38 + k * 9; return bar({ u0: L + off, u1: (head ? 46 : [0, 78, 84, 60][k] - 6) + off, v: v(from), w: head ? 2.6 : 1.7, z: s === 0 ? 6 : 0 }, { u0: L, u1: head ? 46 : [0, 84, 78, 62][k], v: v(s), z: 0 }); }); }),
});
/** Each claim gets its tick as you reach it. */
export const check = sheet("check", {
  ask: "upto",
  items: rows(6).flatMap((i) => { const v = 19 + i * 17.5; return [bar({ u0: 30, u1: [85, 72, 80, 64, 85, 70][i], v: v - 2.4 }), bar({ u0: 30, u1: [60, 78, 52, 74, 58, 48][i], v: v + 4 }), stroke(12, 999, () => flat(rrect(-5, -5, 5, 5, 2, 4), 16, v + 0.8, TOP).concat(flat(rrect(-5, -5, 5, 5, 2, 4), 16, v + 0.8, TOP).slice(0, 1)), "mid"), stroke(16, v, (t) => { const a: Vec3 = [12.6, v + 0.6, TOP + 1], b: Vec3 = [15.4, v + 3.6, TOP + 1], c: Vec3 = [20.6, v - 3, TOP + 1]; return t < 0.02 ? [] : t < 0.4 ? [a, [lerp(a[0], b[0], t / 0.4), lerp(a[1], b[1], t / 0.4), a[2]]] : [a, b, [lerp(b[0], c[0], (t - 0.4) / 0.6), lerp(b[1], c[1], (t - 0.4) / 0.6), a[2]]]; }, "hi")]; }),
});
/** Winding lines pull straight and short. */
export const plain = sheet("plain", { ask: "near", reach: 30, items: [title(), ...rows(6).map((i) => stroke(48, 32 + i * 15.6, (t) => wobble(L, lerp(R, [72, 60, 68, 50, 74, 44][i], t), 32 + i * 15.6, 5 * (1 - t), TOP + 0.5)))] });
/** A line opens and the missing word drops in. */
export const edit = sheet("edit", { ask: "near", reach: 6, items: [title(), ...rows().flatMap((i) => { const m = [44, 34, 52, 40, 48, 36, 50, 42, 34][i]; return [bar({ u0: L, u1: m, v: row(i) }, { u1: m - 5 }), bar({ u0: m, u1: ENDS[i], v: row(i) }, { u0: m + 13, u1: Math.min(90, ENDS[i] + 6) }), stroke(m, 999, () => [], "lo"), bar({ u0: m + 4, u1: m + 4, v: row(i), z: 24 }, { u0: m - 2, u1: m + 10, z: 4 })]; })] });
/** A proofreader's ring goes round the word to fix. */
export const ring = sheet("ring", { ask: "near", reach: 6, items: [title(), ...rows().flatMap((i) => { const m = [60, 30, 48, 22, 66, 38, 56, 28, 40][i]; const loop = circ(1, 40); return [bar({ u0: L, u1: m - 8, v: row(i) }), bar({ u0: m - 5, u1: m + 7, v: row(i) }), bar({ u0: m + 10, u1: Math.max(m + 14, ENDS[i]), v: row(i) }), stroke(m, row(i), (t) => loop.slice(0, Math.round(t * 40)).concat(t > 0.98 ? loop.slice(0, 1) : []).map((q) => [m + 1 + q.u * 11, row(i) + q.v * 5.4, TOP + 3] as Vec3), "hi")]; })] });
/** Everything past the cut goes. */
export const trim = sheet("trim", { ask: "past", ruler: true, tour: [[48, 104], [48, 72], [48, 88]], items: [title(), ...rows().map((i) => bar({ u0: L, u1: ENDS[i], v: row(i) }, { u1: L }))] });
/** A word list: each entry lifts with its meaning. */
export const index = sheet("index", { ask: "near", reach: 6, items: rows(10).flatMap((i) => { const v = 14 + i * 11.2; return [bar({ u0: L, u1: [30, 26, 34, 24, 31, 28, 33, 25, 30, 27][i], v, w: 2.4 }, { z: 6 }, i), bar({ u0: 42, u1: [85, 74, 80, 85, 66, 78, 84, 70, 82, 60][i], v }, { z: 6 }, i)]; }) });
/** The point moves up front; the rest shrinks to a few short lines. */
export const brief = sheet("brief", { ask: "all", tour: [[48, 70]], items: [bar({ u0: L, u1: 78, v: row(3) }, { v: 19, w: 4, u1: R, z: 5 }), ...rows().filter((i) => i !== 3).map((i, k) => bar({ u0: L, u1: ENDS[i], v: row(i) - 8 }, k < 4 ? { u0: 24, u1: [74, 62, 80, 56][k], v: 44 + k * 18, w: 2.4 } : { u0: L, u1: L, v: 44 + (k - 4) * 18 })), ...[0, 1, 2, 3].map((k) => bar({ u0: 15, u1: 15, v: 44 + k * 18, w: 2.4 }, { u0: L, u1: L + 6 }))] });
/** One long text sets itself in two columns under its headline. */
export const columns = sheet("columns", { ask: "all", tour: [[48, 76]], items: [bar({ u0: L, u1: 58, v: 17, w: 3.6 }, { u1: R, w: 5, z: 3 }), ...rows(10).map((i) => { const v = 33 + i * 9.4, k = i % 5; return bar({ u0: L, u1: i === 9 ? 56 : R - (i % 3) * 4, v }, i < 5 ? { u1: 45 - (k === 4 ? 10 : 0), v: 40 + k * 16 } : { u0: 52, u1: R - (k === 4 ? 14 : 0), v: 40 + k * 16 }); })] });
/** The text parts to make room for a picture. */
export const picture = sheet("picture", {
  ask: "all", tour: [[60, 66]],
  items: [title(), ...rows().map((i) => bar({ u0: L, u1: ENDS[i], v: row(i) }, i > 1 && i < 7 ? { u1: 38 - (i % 2) * 5 } : {})),
    { u: 65, v: 72, make(g) { const s = solid(g), p = mk("path", { class: "nf" }, g), ring = rrect(-21, -26, 21, 26, 4, 5), inner = rrect(-18, -23, 18, 23, 2, 5); return { hot: s.sil, paint(t) { if (t < 0.03) { put(s, { sil: "", crease: "" }); p.setAttribute("d", ""); return; } const z = TOP + lerp(30, 5, t), k = lerp(0.3, 1, t), mv = (r: readonly Sample[]) => r.map((q) => ({ ...q, u: 65 + q.u * k, v: 72 + q.v * k })); put(s, slab(P, front, mv(ring), mv(inner), z, z + 2.4)); const pt = (x: number, y: number) => P(65 + x * k, 72 + y * k, z + 2.4); p.setAttribute("d", open([pt(-14, 14), pt(-4, -2), pt(3, 7), pt(8, 0), pt(15, 14)]) + poly(ringAt(P, circ(3.4, 20).map((q) => ({ ...q, u: 65 + (8 + q.u) * k, v: 72 + (-13 + q.v) * k })), z + 2.4))); } }; } }],
});
/** A page of results: the columns rise as you pass. */
export const chart = sheet("chart", { ask: "near", reach: 60, tour: [[20, 100], [50, 100], [78, 100]], items: [title(), ...rows(3).map((i) => bar({ u0: L, u1: ENDS[i], v: row(i) })), ...[0, 1, 2, 3, 4].map((k) => block(L + k * 15.4, 76, L + 11 + k * 15.4, 112, [12, 20, 17, 29, 38][k]))] });
/** Each line turns round, so its second half leads. */
export const swap = sheet("swap", { ask: "near", reach: 7, items: [title(), ...rows().flatMap((i) => { const m = [38, 32, 44, 30, 40, 35, 46, 33, 28][i], e = ENDS[i]; return [bar({ u0: L, u1: m, v: row(i) }, { u0: e - (m - L), u1: e, z: 7 }), bar({ u0: m + 4, u1: e, v: row(i), w: 2.4 }, { u0: L, u1: L + e - m - 4, z: 2 })]; })] });
/** Two people talking: lines take their sides. */
export const talk = sheet("talk", { ask: "upto", items: rows(6).flatMap((i) => { const v = 16 + i * 19, own = i % 2 === 0, a = own ? L : R - 44, w = [44, 38, 44, 30, 40, 44][i]; const u0 = own ? L : R - w; return [bar({ u0: L, u1: R - 8, v: v - 2.6 }, { u0, u1: u0 + w, z: 5 }), bar({ u0: L, u1: 60, v: v + 3.8 }, { u0: own ? L : a, u1: own ? L + w - 14 : a + 24, z: 5 })]; }) });
/** Thin lines grow sure of themselves. */
export const bold = sheet("bold", { ask: "near", reach: 24, items: [title(60, { w: 5 }), ...rows(6).map((i) => bar({ u0: L, u1: [84, 76, 85, 70, 80, 54][i], v: 33 + i * 16, w: 0.9 }, { w: 4, u1: [70, 62, 74, 58, 66, 44][i], z: 3 }))] });
/** The shape on the left is copied on the right. */
export const twin = sheet("twin", { ask: "upto", items: rows(10).flatMap((i) => { const v = 14 + i * 11.2, w = [30, 22, 34, 16, 28, 34, 20, 31, 25, 14][i]; return [bar({ u0: L, u1: L + w, v, w: 2 }), bar({ u0: 52, u1: 85, v, w: 1.2 }, { u1: 52 + w, w: 2, z: 5 })]; }) });
/** A story rises, turns and settles as you follow it. */
export const arc = sheet("arc", {
  ask: "all", tour: [[48, 60]],
  items: [title(), ...rows(4).map((i) => bar({ u0: L, u1: ENDS[i], v: 78 + i * 11 })), stroke(48, 50, (t) => Array.from({ length: 49 }, (_, k) => { const x = k / 48; return [lerp(L, R, x), 62, TOP + t * 46 * Math.sin(Math.PI * Math.pow(x, 1.5))] as Vec3; }), "hi"), ...[0.18, 0.44, 0.63, 0.86].map((x) => { const u = lerp(L, R, x); return stroke(u, 62, (t) => [[u, 62, TOP], [u, 62, TOP + t * 46 * Math.sin(Math.PI * Math.pow(x, 1.5))]], "lo"); })],
});
/** Links drop in where one paragraph meets the next. */
export const bridge = sheet("bridge", { ask: "near", reach: 22, tour: [[48, 44], [48, 82]], items: [0, 1, 2].flatMap((s) => { const v = 16 + s * 39; return [...[0, 1, 2].map((k) => bar({ u0: L, u1: [85, 78, 60][k], v: v + k * 8 })), ...(s < 2 ? [stroke(30, v + 27, (t) => (t < 0.03 ? [] : Array.from({ length: 21 }, (_, k) => { const x = (k / 20) * t; return [lerp(58, 14, x), v + 18 + x * 19, TOP + 2 + Math.sin(Math.PI * x) * 13] as Vec3; })), "hi")] : [])]; }) });
/** Headings slide in over their sections. */
export const heads = sheet("heads", { ask: "near", reach: 20, tour: [[48, 22], [48, 60], [48, 100]], items: [0, 1, 2].flatMap((s) => { const v = 14 + s * 40; return [bar({ u0: L, u1: L, v, w: 3.2 }, { u1: [58, 48, 64][s], z: 6 }), ...[0, 1, 2].map((k) => bar({ u0: L, u1: [85, 80, 56][k], v: v + 10 + k * 8 }, { v: v + 11 + k * 8 }))]; }) });
/** A wall of text breaks into a list. */
export const list = sheet("list", { ask: "all", tour: [[48, 66]], items: rows(12).flatMap((i) => { const v = 13 + i * 9, to = 16 + i * 8.8, g = Math.floor(i / 3) * 1.4, head = i % 3 === 0; return [bar({ u0: L, u1: i === 11 ? 60 : R, v }, head ? { u1: 52, v: to + g, w: 2.6, z: 3 } : { u0: 24, u1: [0, 78, 66][i % 3], v: to + g }), ...(head ? [] : [bar({ u0: 15, u1: 15, v: to + g, w: 1.8 }, { u1: 18.6, z: 3 })])]; }) });
/** Notes in the margin, each pointing at its line. */
export const notes = sheet("notes", { ask: "near", reach: 8, items: [bar({ u0: L, u1: 44, v: 15, w: 3 }), ...rows().map((i) => bar({ u0: L, u1: [60, 54, 61, 48, 58, 61, 52, 57, 40][i], v: row(i) })), ...[0, 2, 4, 6, 8].flatMap((i) => [stroke(66, row(i), (t) => (t < 0.05 ? [] : [[70, row(i), TOP + 3], [lerp(70, 63, t), row(i), TOP + 3]]), "hi"), bar({ u0: 72, u1: 74, v: row(i), w: 3 }, { u1: 90, z: 6 })])] });
/** The button at the end of the page rises to be pressed. */
export const button = sheet("button", { ask: "all", tour: [[48, 100]], items: [title(), ...rows(5).map((i) => bar({ u0: L, u1: ENDS[i], v: row(i) })), block(22, 90, 74, 110, 16, 9), bar({ u0: 36, u1: 60, v: 100, z: 1.6 }, { z: 16.6 })] });
/** One text deals itself out into several cards. */
export const deal = sheet("deal", { ask: "all", tour: [[48, 64]], items: [0, 1, 2, 3].flatMap((k) => { const u = 8 + (k % 2) * 42, v = 8 + Math.floor(k / 2) * 58; return [block(u, v, u + 38, v + 52, 6 + k * 7, 4), ...[0, 1, 2].map((n) => bar({ u0: u + 6, u1: u + [30, 32, 22][n], v: v + 14 + n * 12, z: 1.6 }, { z: 6.6 + k * 7 }))]; }) });
/** Emails leave one after the other, each a step higher. */
export const steps = sheet("steps", { ask: "upto", tour: [[48, 24], [48, 64], [48, 108]], items: [0, 1, 2].flatMap((k) => { const v = 7 + k * 40, h = 10 + k * 13; return [block(14, v, 82, v + 34, h, 4), stroke(48, v + 17, (t) => { const z = TOP + lerp(1, h, t) + 0.2; return [[18, v + 5, z], [48, v + 21, z], [78, v + 5, z]]; }, "mid")]; }) });
/** What's on screen beside what's said, scene by scene. */
export const scenes = sheet("scenes", { ask: "near", reach: 16, tour: [[30, 24], [30, 64], [30, 104]], items: [0, 1, 2].flatMap((k) => { const v = 8 + k * 40; return [block(L, v, 44, v + 30, 12, 3), stroke(28, v + 15, (t) => { const z = TOP + lerp(1, 12, t) + 0.2; return [[23, v + 9, z], [35, v + 15, z], [23, v + 21, z], [23, v + 9, z]]; }, "hi"), ...[0, 1, 2].map((n) => bar({ u0: 52, u1: [84, 78, 66][n], v: v + 6 + n * 9 }))]; }) });
