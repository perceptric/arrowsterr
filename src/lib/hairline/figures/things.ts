// Three small machines for jobs Hairline has no figure for: a chain that closes, flags that turn, and a stamp.

import { Cam, circ, clamp, facing, fit, lerp, open, poly, proj, ringAt, unproj, type Ring, type Vec2, type Vec3 } from "../core/iso.ts";
import { spring, stepS, tdone, tset, tval, tween } from "../core/motion.ts";
import { disposer, mk, pointer, put, register, solid, type FigureMount } from "../core/stage.ts";
import { lid, slab } from "../core/slab.ts";
import { figure } from "../mount.ts";

/** A tube along a projected line: its filled band and its two edges. */
function tube(pts: readonly Vec2[], r: number): { fill: string; edge: string } {
  const side = (k: number) =>
    pts.map((p, i): Vec2 => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [p[0] - ((b[1] - a[1]) / l) * r * k, p[1] + ((b[0] - a[0]) / l) * r * k];
    });
  const A = side(1), B = side(-1);
  return { fill: poly(A.concat(B.slice().reverse())), edge: open(A) + open(B) };
}

/** Half the length and width of one link, and its thickness. */
const LONG = 27, WIDE = 13, THICK = 4.6, STEP = 37;
/** Half of a link's centre line, from one end to the other, on one side (`s` 1 or -1). */
const half = (s: number, from = 0, to = 1): Array<[number, number]> =>
  Array.from({ length: 41 }, (_, i) => {
    const q = lerp(from, to, i / 40), arc = WIDE * Math.PI * 0.5, run = 2 * (LONG - WIDE), d = q * (2 * arc + run);
    if (d < arc) { const a = d / WIDE; return [-(LONG - WIDE) - Math.cos(a) * WIDE, s * Math.sin(a) * WIDE]; }
    if (d < arc + run) return [-(LONG - WIDE) + d - arc, s * WIDE];
    const a = (d - arc - run) / WIDE;
    return [LONG - WIDE + Math.sin(a) * WIDE, s * Math.cos(a) * WIDE];
  });

/** A chain with one link open. Point at it and the two ends come together and close. */
const chainEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), C = Cam(45, 0.5, 1.85);
  fit(C, [[-100, 0, 0], [100, 0, 0]] as Vec3[], 200, 164);
  const P = proj(C);
  // Links lie flat and stand up in turn. Each is two halves, painted so every link passes through the next.
  const links = [-2, -1, 0, 1, 2].map((k) => ({ k, up: Boolean(k % 2) }));
  const layer = (up: boolean, s: number) =>
    links.filter((l) => l.up === up).map((l) => { const g = mk("g", {}, svg); return { l, s, fill: mk("path", { class: "fo" }, g), edge: mk("path", { class: `nf sil ${l.k === 0 ? "hi" : ""}` }, g) }; });
  const parts = [...layer(false, -1), ...layer(true, -1), ...layer(false, 1), ...layer(true, 1)];
  const near = spring(0, { k: 90, c: 14, eps: 0.004 });
  const loop = register(stage, (dt) => {
    const live = stepS(near, dt), t = near.x;
    for (const { l, s, fill, edge } of parts) {
      const away = (l.k <= 0 ? -1 : 1) * 17 * (1 - t), sag = (1 - t) * (l.k <= 0 ? -1 : 1);
      const u = l.k * STEP + away;
      // The broken link's gap is at its far end, on the near side, and closes with the chain.
      const gap = l.k === 0 && s === 1 ? 0.3 * (1 - clamp(t, 0, 1)) : 0;
      const pts = half(s, 0, 1 - gap).map(([a, b]) => {
        const x = u + a, z = -Math.abs(sag) * Math.max(0, 26 - Math.abs(x)) * 0.25;
        return l.up ? P(x, 0, b + z) : P(x, b, z);
      });
      const d = tube(pts, THICK);
      fill.setAttribute("d", d.fill);
      edge.setAttribute("d", d.edge);
    }
    return live;
  });
  bag.add(loop.unregister);
  bag.add(pointer(stage, { move: () => { near.t = 1; loop.wake(); }, leave: () => { near.t = 0; loop.wake(); } }));
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

/** Flags for a site in more than one language: each turns to the pointer, and the nearest one goes up. */
const flagsEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), C = Cam(45, 0.5, 1.95), XS = [-54, -18, 18, 54];
  fit(C, [[-72, 0, 0], [72, 0, 0], [0, 0, 92], [0, 18, -6]] as Vec3[], 200, 164);
  const P = proj(C), front = facing(C), [ring, inner] = lid(-74, -18, 74, 18, 10, 3.5);
  put(solid(svg), slab(P, front, ring, inner, -7, 0));
  const flags = XS.map((x, i) => {
    const g = mk("g", {}, svg);
    put(solid(g), slab(P, front, circ(5, 24).map((q) => ({ ...q, u: q.u + x })), null, 0, 3));
    const pole = { fill: mk("path", { class: "fo" }, g), edge: mk("path", { class: "nf sil" }, g) };
    const t = tube([P(x, 0, 3), P(x, 0, 84)], 1.8);
    pole.fill.setAttribute("d", t.fill);
    pole.edge.setAttribute("d", t.edge);
    return { x, i, cloth: mk("path", { class: "sil" }, g), sign: mk("path", { class: "nf" }, g), up: spring(0), turn: spring(0, { k: 60, c: 12, eps: 0.004 }) };
  });
  let hot = -1, phase = 0;
  const loop = register(stage, (dt) => {
    let live = false;
    for (const f of flags) live = [stepS(f.up, dt), stepS(f.turn, dt)].some(Boolean) || live;
    if (hot >= 0) phase += dt * 5;
    for (const f of flags) {
      const top = 62 + f.up.x * 20, a = f.turn.x, w = 27, h = 19;
      const on = (s: number, z: number) => { const y = Math.sin(s * 5 - phase - f.i) * 1.9 * s; return P(f.x + Math.cos(a) * w * s - Math.sin(a) * y, Math.sin(a) * w * s + Math.cos(a) * y, top - h * z); };
      const line = (s0: number, s1: number, z0: number, z1: number) => open(Array.from({ length: 13 }, (_, k) => on(lerp(s0, s1, k / 12), lerp(z0, z1, k / 12))));
      const edge = (z: number) => Array.from({ length: 13 }, (_, k) => on(k / 12, z));
      f.cloth.setAttribute("d", poly(edge(0).concat(edge(1).reverse())));
      f.sign.setAttribute("d", [line(0.34, 0.34, 0, 1) + line(0.67, 0.67, 0, 1), line(0, 1, 0.34, 0.34) + line(0, 1, 0.67, 0.67), poly(circ(1, 24).map((q) => on(0.5 + q.u * 0.2, 0.5 + q.v * 0.29))), line(0.36, 0.36, 0, 1) + line(0, 1, 0.5, 0.5)][f.i]);
    }
    return live || hot >= 0;
  });
  bag.add(loop.unregister);
  const aim = (to: number) => {
    if (to !== hot) {
      flags[hot]?.cloth.classList.remove("hi");
      flags[to]?.cloth.classList.add("hi");
      hot = to;
    }
    for (const f of flags) f.up.t = f.i === to ? 1 : 0;
    loop.wake();
  };
  bag.add(
    pointer(stage, {
      move: ([x, y]) => {
        const at = unproj(C, x, y, 50);
        for (const f of flags) f.turn.t = clamp((at[0] - f.x) / 70, -1, 1) * -0.55;
        aim(flags.reduce((a, b) => (Math.abs(b.x - at[0]) < Math.abs(a.x - at[0]) ? b : a)).i);
      },
      leave: () => {
        for (const f of flags) f.turn.t = 0;
        aim(-1);
      },
    }),
  );
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

/** A stamp over a page: it follows the pointer, and comes down where the pointer stops. */
const stampEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), C = Cam(45, 0.5, 2.1), W = 112, H = 92;
  fit(C, [[0, 0, 0], [W, 0, 0], [0, H, 0], [W, H, 0], [40, 30, 66]] as Vec3[], 200, 166);
  const P = proj(C), front = facing(C), [ring, inner] = lid(0, 0, W, H, 8, 3.4);
  put(solid(svg), slab(P, front, ring, inner, 0, 4));
  for (const [i, u] of [70, 98, 90, 60].entries()) mk("path", { class: "nf lo", d: open([P(14, 18 + i * 9, 4), P(u, 18 + i * 9, 4)]) }, svg);
  const prints = mk("g", {}, svg), g = mk("g", {}, svg);
  const parts = [solid(g), solid(g), solid(g)];
  parts[2].sil.classList.add("hi");
  const HOME: Vec2 = [62, 62], x = spring(HOME[0]), y = spring(HOME[1]), down = tween(0, 420);
  let still = 0, on = false, done = false;
  const moved = (r: Ring) => r.map((q) => ({ ...q, u: q.u + x.x, v: q.v + y.x }));
  const loop = register(stage, (dt, now) => {
    const live = [stepS(x, dt), stepS(y, dt)].some(Boolean);
    if (on && !done && Math.hypot(x.t - x.x, y.t - y.x) < 3) {
      still += dt;
      if (still > 0.12) {
        done = true;
        tset(down, 1, now, 0);
      }
    } else still = 0;
    const t = tval(down, now);
    if (done && down.to === 1 && tdone(down, now)) {
      const p = mk("path", { class: "nf", d: poly(ringAt(P, moved(circ(12.5, 48)), 4)) + open([P(x.x - 5.5, y.x + 0.5, 4), P(x.x - 1.5, y.x + 5, 4), P(x.x + 6, y.x - 4.5, 4)]) }, prints);
      p.setAttribute("class", "nf sil");
      while (prints.childElementCount > 3) prints.firstElementChild?.remove();
      tset(down, 0, now, 130);
    }
    const z = 4 + lerp(24, 0, t);
    put(parts[0], slab(P, front, moved(circ(15, 48)), moved(circ(12, 48)), z, z + 6));
    put(parts[1], slab(P, front, moved(circ(4.4, 24)), null, z + 6, z + 24));
    put(parts[2], slab(P, front, moved(circ(8.6, 36)), moved(circ(6, 36)), z + 24, z + 32));
    return live || on || !tdone(down, now);
  });
  bag.add(loop.unregister);
  bag.add(
    pointer(stage, {
      move: ([sx, sy]) => {
        const [u, v] = unproj(C, sx, sy, 20);
        const to: Vec2 = [clamp(u, 18, W - 18), clamp(v, 18, H - 18)];
        if (Math.hypot(to[0] - x.t, to[1] - y.t) > 4 || !on) done = false;
        on = true;
        [x.t, y.t] = to;
        loop.wake();
      },
      leave: () => {
        on = false;
        done = false;
        [x.t, y.t] = HOME;
        tset(down, 0, performance.now(), 0);
        prints.replaceChildren();
        loop.wake();
      },
    }),
  );
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

export const chain = figure({ id: "chain", engine: chainEngine, tour: [[200, 165], [215, 165], null] });
export const flags = figure({ id: "flags", engine: flagsEngine, tour: [[110, 90], [170, 120], [230, 150], [290, 180], null] });
export const stamp = figure({ id: "stamp", engine: stampEngine, tour: [[150, 130], [250, 150], [200, 185], null] });
