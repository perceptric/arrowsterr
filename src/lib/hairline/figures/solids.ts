// An upright figure: the Arrowsterr mark. Its flat outlines are pushed out into plates that stand on a disc and turn to
// face the pointer.

import { Cam, circ, clamp, facing, fit, open, poly, proj, type Camera, type Projector, type Vec2, type Vec3 } from "../core/iso.ts";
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

const LOOK: Tour = [[70, 120], [320, 90], [300, 230], null];
export const mark = figure({ id: "mark", engine: markEngine, tour: LOOK });
