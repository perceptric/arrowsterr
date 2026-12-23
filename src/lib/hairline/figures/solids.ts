// Two upright figures: Zippie himself, and the Arrowsterr mark. Both are flat outlines pushed out into plates that
// stand on a disc and turn to face the pointer.

import { Cam, circ, clamp, facing, fillet, fit, open, poly, proj, type Camera, type Projector, type Vec2, type Vec3 } from "../core/iso.ts";
import { spring, stepS } from "../core/motion.ts";
import { disposer, mk, pointer, put, register, solid, type FigureMount, type Tour } from "../core/stage.ts";
import { slab } from "../core/slab.ts";
import { figure } from "../mount.ts";
import { MARK } from "./markOutlines.ts";

type Outline = ReadonlyArray<readonly [number, number]>;
/** Where a plate stands: turned by `turn` about the vertical, `lift` off its place, `spin` about its own middle. */
type Stand = { turn: number; lift?: number; spin?: number };

/** A flat outline as a plate `depth` thick. `on` puts a point of its near face on the screen, for drawing on it. */
function plate(parent: Element, pts: Outline, depth: number, hi = false) {
  const g = mk("g", {}, parent);
  const back = mk("path", { class: "sil" }, g);
  const sides = mk("g", {}, g);
  const face = mk("path", { class: hi ? "sil hi" : "sil" }, g);
  const n = pts.length;
  // Which way round the outline runs, so each edge's normal points out.
  const out = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * p[1], 0) > 0 ? 1 : -1;
  const mid = pts.reduce((s, p) => s + p[0], 0) / n;
  let on = (x: number, z: number): Vec2 => [x, z];
  return {
    face,
    on: (x: number, z: number) => on(x, z),
    draw(P: Projector, C: Camera, { turn, lift = 0, spin = 0 }: Stand) {
      const c = Math.cos(turn), s = Math.sin(turn), h = depth / 2;
      const cs = Math.cos(turn + spin), ss = Math.sin(turn + spin);
      const vx = Math.sin(C.az), vy = Math.cos(C.az), rise = Math.sqrt(1 - C.k * C.k);
      const near = -ss * vx + cs * vy >= 0 ? 1 : -1;
      const at = (x: number, z: number, d: number) => P(mid * c + (x - mid) * cs - d * ss, mid * s + (x - mid) * ss + d * cs, z + lift);
      on = (x, z) => at(x, z, h * near);
      const a = pts.map(([x, z]) => at(x, z, h * near)), b = pts.map(([x, z]) => at(x, z, -h * near));
      const seen = pts.map((p, i) => {
        const q = pts[(i + 1) % n];
        return (q[1] - p[1]) * out * (cs * vx + ss * vy) * rise - (q[0] - p[0]) * out * C.k > 0;
      });
      back.setAttribute("d", poly(b));
      const runs: Element[] = [];
      for (let i = 0; i < n; i++) {
        if (!seen[i] || seen[(i + n - 1) % n]) continue;
        const idx = [i];
        for (let j = i; seen[j % n] && idx.length <= n; j++) idx.push((j + 1) % n);
        const A = idx.map((k) => a[k]), B = idx.map((k) => b[k]);
        runs.push(mk("path", { class: "fo", d: poly(A.concat(B.slice().reverse())) }), mk("path", { class: "nf sil", d: open([A[0], ...B, A[A.length - 1]]) }));
      }
      sides.replaceChildren(...runs);
      face.setAttribute("d", poly(a));
    },
  };
}

/** The disc a figure stands on. */
function disc(svg: Element, P: Projector, C: Camera, r: number) {
  put(solid(svg), slab(P, facing(C), circ(r, 72), circ(r - 4, 72), -7, 0));
}

/** How far a figure turns either way, and where it rests, in radians. */
const REST = -0.52, SWING = 0.34;

/** The Arrowsterr mark: its two arrowheads and star come apart as the pointer nears. */
const markEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), C = Cam(45, 0.5, 3.1);
  fit(C, [[-34, 0, 0], [34, 0, 0], [0, 0, 66], [0, 34, -7]] as Vec3[], 200, 164);
  const P = proj(C);
  disc(svg, P, C, 36);
  const g = mk("g", {}, svg);
  const parts = [plate(g, MARK[0], 9), plate(g, MARK[1], 9), plate(g, MARK[2], 6, true)];
  const turn = spring(REST, { k: 60, c: 13, eps: 0.002 }), apart = spring(0, { k: 80, c: 13 }), star = spring(0, { k: 26, c: 9, eps: 0.004 });
  const loop = register(stage, (dt) => {
    const live = [stepS(turn, dt), stepS(apart, dt), stepS(star, dt)].some(Boolean);
    parts[0].draw(P, C, { turn: turn.x, lift: 1 + apart.x * 5 });
    parts[1].draw(P, C, { turn: turn.x, lift: 1 });
    parts[2].draw(P, C, { turn: turn.x, lift: 1 + apart.x * 9, spin: star.x });
    return live;
  });
  bag.add(loop.unregister);
  let inside = false;
  bag.add(
    pointer(stage, {
      move: ([x]) => {
        if (!inside) star.t += Math.PI * 2;
        inside = true;
        turn.t = REST - clamp((x - 200) / 160, -1, 1) * SWING;
        apart.t = 1;
        loop.wake();
      },
      leave: () => {
        inside = false;
        turn.t = REST;
        apart.t = 0;
        loop.wake();
      },
    }),
  );
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

// Zippie's outline, from src/components/Zippie.tsx: the arrowhead with a notch for legs, and the spark above him.
const BODY = fillet([[0, 97], [51, 1], [17, 1], [0, 10], [-17, 1], [-51, 1]], [9, 9, 5, 4, 5, 9], 6);
const SPARK = fillet(Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4, r = i % 2 ? 3.4 : 11; return [Math.sin(a) * r, 113 + Math.cos(a) * r] as Vec2; }), [0.8, 1.4, 0.8, 1.4, 0.8, 1.4, 0.8, 1.4], 3);
const TIE = fillet([[-1.5, 24], [-11, 29], [-11, 19], [-1.5, 24], [1.5, 24], [11, 19], [11, 29], [1.5, 24]], [0, 1.6, 1.6, 0, 0, 1.6, 1.6, 0], 3);
const oval = (cx: number, cz: number, rx: number, rz: number): Vec2[] => circ(1, 28).map((q) => [cx + q.u * rx, cz + q.v * rz]);

/** Zippie: he turns to the pointer, his eyes get there first, and his spark goes round. A press makes him hop. */
const zippieEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), C = Cam(45, 0.5, 1.95);
  fit(C, [[-54, 0, 0], [54, 0, 0], [0, 0, 126], [0, 40, -7]] as Vec3[], 200, 162);
  const P = proj(C);
  disc(svg, P, C, 50);
  const g = mk("g", {}, svg);
  const body = plate(g, BODY, 15), spark = plate(g, SPARK, 6, true);
  const eyes = [-11, 11].map((x) => ({ x, white: mk("path", { class: "sil" }, g), pupil: mk("path", { class: "dot" }, g), shine: mk("path", { class: "fo" }, g) }));
  const smile = mk("path", { class: "nf sil" }, g), tie = mk("path", { class: "sil" }, g);
  const turn = spring(REST, { k: 60, c: 13, eps: 0.002 }), lookX = spring(0, { k: 170, c: 20 }), lookZ = spring(0, { k: 170, c: 20 });
  const round = spring(0, { k: 22, c: 8, eps: 0.004 }), hop = spring(0, { k: 210, c: 13 });
  // A blink now and then, only while he's moving anyway.
  let blink = 1, next = 1600;
  const loop = register(stage, (dt, now) => {
    const live = [turn, lookX, lookZ, round, hop].map((s) => stepS(s, dt)).some(Boolean);
    if (now > next) {
      blink = Math.abs(Math.cos(Math.min(1, (now - next) / 190) * Math.PI));
      if (now - next > 190) next = now + 2600;
    } else blink = 1;
    const up = Math.max(0, hop.x), stand = { turn: turn.x, lift: 1 + up };
    body.draw(P, C, stand);
    spark.draw(P, C, { ...stand, lift: 1 + up * 1.4, spin: round.x });
    const on = (pts: Vec2[]) => poly(pts.map(([x, z]) => body.on(x, z)));
    for (const e of eyes) {
      const x = e.x + lookX.x, z = 46 + lookZ.x;
      e.white.setAttribute("d", on(oval(e.x, 47, 8.5, Math.max(0.8, 9.5 * blink))));
      e.pupil.setAttribute("d", blink > 0.5 ? on(oval(x, z, 4.6, 4.6 * blink)) : "");
      e.shine.setAttribute("d", blink > 0.5 ? on(oval(x + 1.6, z + 1.8, 1.5, 1.5)) : "");
    }
    smile.setAttribute("d", open(Array.from({ length: 13 }, (_, i) => body.on(-5.5 + (i * 11) / 12, 35 - Math.sin((i / 12) * Math.PI) * 3.4))));
    tie.setAttribute("d", on(TIE));
    return live || now < next + 200 && now > next;
  });
  bag.add(loop.unregister);
  let inside = false;
  bag.add(
    pointer(stage, {
      move: ([x, y]) => {
        if (!inside) round.t += Math.PI * 2;
        inside = true;
        const dx = clamp((x - 200) / 150, -1, 1), dy = clamp((y - 150) / 120, -1, 1);
        turn.t = REST - dx * SWING;
        lookX.t = dx * 3.2;
        lookZ.t = -dy * 3.6;
        loop.wake();
      },
      down: () => {
        hop.v = 150;
        round.t += Math.PI * 2;
        loop.wake();
      },
      leave: () => {
        inside = false;
        turn.t = REST;
        lookX.t = lookZ.t = 0;
        loop.wake();
      },
    }),
  );
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

const LOOK: Tour = [[70, 120], [320, 90], [300, 230], null];
export const mark = figure({ id: "mark", engine: markEngine, tour: LOOK });
export const zippie = figure({ id: "zippie", engine: zippieEngine, tour: LOOK });
