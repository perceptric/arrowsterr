// Setting up Visitors, one picture a step (VisitorsSetup.tsx): a site, the pieces it's built from, the tag going into
// its head, the tag on its way to a developer, and visitors arriving.

import { Cam, circ, clamp, facing, fit, lerp, open, poly, proj, ringAt, rrect, unproj, type Projector, type Ring, type Sample, type Vec2, type Vec3 } from "../core/iso.ts";
import { spring, stepS, tdone, tset, tval, tween } from "../core/motion.ts";
import { disposer, mk, pointer, put, register, solid, type FigureMount } from "../core/stage.ts";
import { lid, slab } from "../core/slab.ts";
import { figure } from "../mount.ts";

type Box = [u0: number, v0: number, u1: number, v1: number];
/** The site as a page lying flat, and how thick it is. */
const W = 124, H = 104, TOP = 4;
const move = (ring: Ring, u: number, v: number): Ring => ring.map((q) => ({ ...q, u: q.u + u, v: q.v + v }));
/** A straight line on a level `z`. */
const line = (P: Projector, u0: number, v0: number, u1: number, v1: number, z: number) => open([P(u0, v0, z), P(u1, v1, z)]);

/** A camera that fits the page with `air` above it. */
function scene(S: number, air: number) {
  const C = Cam(45, 0.5, S);
  fit(C, [[0, 0, 0], [W, 0, 0], [0, H, 0], [W, H, 0], [0, 0, air]] as Vec3[], 200, 164);
  return { C, P: proj(C), front: facing(C) };
}
function page(svg: Element, P: Projector, front: (q: Sample) => boolean) {
  const s = solid(svg), [ring, inner] = lid(0, 0, W, H, 8, 3.2);
  put(s, slab(P, front, ring, inner, 0, TOP));
  return ring;
}
/** A rounded block that can be drawn anywhere. */
function block(parent: Element, [u0, v0, u1, v1]: Box, r = 3, lip = 1.8) {
  const s = solid(parent), [ring, inner] = lid(u0, v0, u1, v1, r, lip);
  return { s, draw: (P: Projector, front: (q: Sample) => boolean, z0: number, z1: number, u = 0, v = 0) => put(s, slab(P, front, move(ring, u, v), move(inner, u, v), z0, z1)) };
}

/** A site. Its blocks rise under the pointer, the nearest one highest. */
const siteEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), { C, P, front } = scene(1.95, 18);
  page(svg, P, front);
  const boxes: Box[] = [[10, 9, 26, 17], [74, 9, 114, 17], [10, 25, 70, 63], [78, 25, 114, 40], [78, 48, 114, 63], [10, 72, 40, 95], [47, 72, 77, 95], [84, 72, 114, 95]];
  const parts = boxes.map((b) => ({ u: (b[0] + b[2]) / 2, v: (b[1] + b[3]) / 2, b: block(svg, b), up: spring(0, { k: 80, c: 13 }) }));
  let hot = -1;
  const loop = register(stage, (dt) => {
    let live = false;
    for (const p of parts) {
      live = stepS(p.up, dt) || live;
      p.b.draw(P, front, TOP, TOP + 1.6 + Math.max(0, p.up.x) * 17);
    }
    return live;
  });
  bag.add(loop.unregister);
  const light = (to: number) => {
    if (to === hot) return;
    parts[hot]?.b.s.sil.classList.remove("hi");
    parts[to]?.b.s.sil.classList.add("hi");
    hot = to;
  };
  bag.add(
    pointer(stage, {
      move: ([x, y]) => {
        const [u, v] = unproj(C, x, y, 10), far = parts.map((p) => Math.hypot(p.u - u, p.v - v));
        parts.forEach((p, i) => (p.up.t = clamp(1 - far[i] / 74, 0, 1) ** 1.4));
        light(far.indexOf(Math.min(...far)));
        loop.wake();
      },
      leave: () => {
        for (const p of parts) p.up.t = 0;
        light(-1);
        loop.wake();
      },
    }),
  );
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

/** The pieces of a site, apart. Point at them and they settle into one page. */
const buildEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), { P, front } = scene(1.72, 46);
  page(svg, P, front);
  const pieces: { box: Box; away: Vec3; hi?: boolean }[] = [
    { box: [8, 8, 116, 22], away: [-6, -22, 40] },
    { box: [8, 27, 68, 66], away: [-22, 2, 26], hi: true },
    { box: [73, 27, 116, 66], away: [22, -6, 34] },
    { box: [8, 71, 56, 96], away: [-10, 24, 14] },
    { box: [61, 71, 116, 96], away: [18, 20, 20] },
  ];
  const parts = pieces.map((p, i) => {
    const g = mk("g", {}, svg), drop = mk("path", { class: "nf lo dash" }, g), b = block(g, p.box, 4, 2.4);
    if (p.hi) b.s.sil.classList.add("hi");
    return { ...p, i, drop, b, t: tween(0, 900) };
  });
  const loop = register(stage, (_, now) => {
    for (const p of parts) {
      const k = 1 - tval(p.t, now), [u, v, z] = [p.away[0] * k, p.away[1] * k, TOP + p.away[2] * k];
      const mid: Vec2 = [(p.box[0] + p.box[2]) / 2, (p.box[1] + p.box[3]) / 2];
      p.b.draw(P, front, z, z + 5, u, v);
      p.drop.setAttribute("d", k > 0.02 ? open([P(mid[0], mid[1], TOP), P(mid[0] + u, mid[1] + v, z)]) : "");
    }
    return parts.some((p) => !tdone(p.t, now));
  });
  bag.add(loop.unregister);
  const join = (to: number) => {
    const now = performance.now();
    for (const p of parts) tset(p.t, to, now, p.i * 90);
    loop.wake();
  };
  bag.add(pointer(stage, { move: () => join(1), leave: () => join(0) }));
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

/** "</>" lying on level z, from u and v. */
const code = (P: Projector, u: number, v: number, z: number) =>
  open([P(u + 5, v, z), P(u, v + 4, z), P(u + 5, v + 8, z)]) + line(P, u + 12.5, v - 1, u + 8.5, v + 9, z) + open([P(u + 16, v, z), P(u + 21, v + 4, z), P(u + 16, v + 8, z)]);

/** The tag over a page's head. Point at it and it drops into place, and the page answers with a ring. */
const tagEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), { P, front } = scene(1.78, 58);
  const wave = mk("path", { class: "nf hi" }, svg), ring = page(svg, P, front);
  const slot: Box = [10, 9, 114, 27];
  mk("path", { class: "nf dash", d: poly(ringAt(P, rrect(...slot, 4, 8), TOP)) }, svg);
  for (const [i, u] of [104, 88, 112, 72, 96].entries()) mk("path", { class: "nf", d: line(P, 14, 42 + i * 12, u, 42 + i * 12, TOP) }, svg);
  const guides = mk("path", { class: "nf lo dash" }, svg), tag = block(svg, slot, 4, 2.4), sign = mk("path", { class: "nf hi" }, svg);
  tag.s.sil.classList.add("hi");
  const down = tween(0, 760), out = tween(0, 1100);
  const loop = register(stage, (_, now) => {
    const t = tval(down, now), z = TOP + lerp(42, 0, t), w = tval(out, now), grow = w * 20;
    tag.draw(P, front, z, z + 5);
    sign.setAttribute("d", code(P, 20, 14, z + 5) + line(P, 50, 18, 100, 18, z + 5));
    guides.setAttribute("d", t < 0.98 ? open([P(12, 25, TOP), P(12, 25, z)]) + open([P(112, 25, TOP), P(112, 25, z)]) + open([P(112, 11, TOP), P(112, 11, z)]) : "");
    wave.setAttribute("d", w > 0 && w < 1 ? poly(ringAt(P, ring.map((q) => ({ ...q, u: q.u + q.nu * grow, v: q.v + q.nv * grow })), 0)) : "");
    wave.setAttribute("opacity", String(1 - w));
    return !tdone(down, now) || !tdone(out, now);
  });
  bag.add(loop.unregister);
  bag.add(
    pointer(stage, {
      move: () => {
        const now = performance.now();
        tset(down, 1, now, 0);
        tset(out, 1, now, 380);
        loop.wake();
      },
      leave: () => {
        tset(down, 0, performance.now(), 0);
        Object.assign(out, { from: 0, to: 0, t0: -1e9 });
        loop.wake();
      },
    }),
  );
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

/** An envelope. Point at it: the flap turns back and the tag slides out on its letter. */
const mailEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), EW = 118, EH = 78, TIP = 44, C = Cam(45, 0.5, 1.95);
  fit(C, [[0, -52, 0], [EW, -52, 0], [0, EH, 0], [EW, EH, 0]] as Vec3[], 200, 164);
  const P = proj(C), front = facing(C), [ring] = lid(0, 0, EW, EH, 5, 2);
  put(solid(svg), slab(P, front, ring, null, 0, 5));
  const back = mk("path", { class: "sil" }, svg), letter = block(svg, [9, 6, EW - 9, 70], 3, 2.4), words = mk("path", { class: "nf" }, svg), sign = mk("path", { class: "nf hi" }, svg);
  // The pocket's front, cut in a V, hides the part of the letter still inside. Its own front edge stays on the envelope.
  const V: Vec2 = [EW / 2, 46];
  mk("path", { class: "fo", d: poly([P(0, 1, 5), P(V[0], V[1], 5), P(EW, 1, 5), ...ringAt(P, ring.filter((q) => q.v > EH / 2), 5)]) }, svg);
  mk("path", { class: "nf sil", d: open([P(1, 1, 5), P(V[0], V[1], 5), P(EW - 1, 1, 5)]) }, svg);
  mk("path", { class: "nf sil", d: open(ringAt(P, ring.filter((q) => q.v > EH / 2), 5)) + line(P, 0, 1, 0, EH - 6, 5) + line(P, EW, 1, EW, EH - 6, 5) }, svg);
  mk("path", { class: "nf lo", d: line(P, 4, EH - 4, V[0] - 7, V[1] + 4, 5) + line(P, EW - 4, EH - 4, V[0] + 7, V[1] + 4, 5) }, svg);
  const over = mk("path", { class: "sil" }, svg), flap = tween(0, 620), slide = tween(0, 900);
  const loop = register(stage, (_, now) => {
    const a = tval(flap, now) * Math.PI, s = tval(slide, now), v = -56 * s;
    const d = poly([P(1, 1, 5), P(EW / 2, 1 + Math.cos(a) * TIP, 5 + Math.sin(a) * TIP), P(EW - 1, 1, 5)]);
    // Shut, the flap lies over the letter. Turned back, it's behind it.
    over.setAttribute("d", a < Math.PI / 2 ? d : "");
    back.setAttribute("d", a < Math.PI / 2 ? "" : d);
    letter.draw(P, front, 5, 6, 0, v);
    sign.setAttribute("d", code(P, 18, 16 + v, 6) + line(P, 48, 20 + v, 96, 20 + v, 6));
    words.setAttribute("d", line(P, 18, 36 + v, 92, 36 + v, 6) + line(P, 18, 46 + v, 76, 46 + v, 6));
    return !tdone(flap, now) || !tdone(slide, now);
  });
  bag.add(loop.unregister);
  const go = (to: number) => {
    const now = performance.now();
    tset(flap, to, now, to ? 0 : 420);
    tset(slide, to, now, to ? 380 : 0);
    loop.wake();
  };
  bag.add(pointer(stage, { move: () => go(1), leave: () => go(0) }));
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

/** Visitors on their way to a site. Point at it and they hop over one by one, and each one that lands lifts its chart. */
const visitsEngine: FigureMount = ({ stage, svg }) => {
  const bag = disposer(), C = Cam(45, 0.5, 1.72), R = 36, FAR = 96, N = 7;
  fit(C, [[-FAR, 0, 0], [FAR, 0, 0], [0, -FAR, 0], [0, FAR, 0], [0, 0, 20]] as Vec3[], 200, 168);
  const P = proj(C), front = facing(C);
  for (const r of [62, FAR]) mk("path", { class: "nf lo dash", d: poly(ringAt(P, circ(r), 0)) }, svg);
  const wave = mk("path", { class: "nf hi" }, svg), behind = mk("g", {}, svg), site = mk("g", {}, svg), before = mk("g", {}, svg);
  const base = block(site, [-R, -R, R, R], 9, 3);
  base.draw(P, front, 0, 6);
  const bars = [12, 20, 15, 30, 23].map((h, i) => ({ b: block(site, [i * 12 - 28, -4, i * 12 - 20, 4], 1.6, 1.2), h: spring(h, { k: 120, c: 9 }) }));
  bars[3].b.s.sil.classList.add("hi");
  const guests = Array.from({ length: N }, (_, i) => {
    const g = mk("g", {}, behind);
    return { i, g, tile: solid(g), at: i / N, way: i * 2.4 + 0.4 };
  });
  const speed = spring(0, { k: 30, c: 11, eps: 0.004 });
  let pulse = 1;
  const loop = register(stage, (dt) => {
    let live = stepS(speed, dt);
    for (const v of guests) {
      const was = v.at;
      v.at = (v.at + dt * 0.27 * Math.max(0, speed.x)) % 1;
      if (v.at < was) {
        // Landed: the chart jumps, and the next one comes from another side.
        const b = bars[v.i % bars.length];
        b.h.v += 90;
        v.way += 2.4;
        pulse = 0;
      }
      // They walk in along the ground, then hop the last stretch onto the page.
      const r = lerp(FAR, 10, v.at), hop = clamp((v.at - 0.52) / 0.48, 0, 1), z = Math.sin(hop * Math.PI) * 30 + hop * 14;
      const size = 7.5 * clamp(Math.min(v.at * 9, (1 - v.at) * 9), 0.01, 1), u = Math.cos(v.way) * r, w = Math.sin(v.way) * r;
      put(v.tile, size < 1.2 ? { sil: "", crease: "" } : slab(P, front, move(rrect(-size, -size, size, size, size * 0.45, 6), u, w), move(circ(size * 0.42, 24), u, w), z, z + 4));
      const to = u + w > 0 || hop > 0.25 ? before : behind;
      if (v.g.parentNode !== to) to.appendChild(v.g);
      v.tile.sil.classList.toggle("hi", hop > 0 && speed.t > 0);
    }
    for (const b of bars) {
      live = stepS(b.h, dt) || live;
      b.b.draw(P, front, 6, 6 + Math.max(1, b.h.x));
    }
    pulse = Math.min(1, pulse + dt * 0.9);
    const out = R + pulse * 56;
    wave.setAttribute("d", pulse < 1 ? poly(ringAt(P, rrect(-out, -out, out, out, 9 + pulse * 40, 10), 0)) : "");
    wave.setAttribute("opacity", String((1 - pulse) * 0.7));
    return live || speed.x > 0.004 || pulse < 1;
  });
  bag.add(loop.unregister);
  const run = (on: number) => {
    speed.t = on;
    loop.wake();
  };
  bag.add(pointer(stage, { move: () => run(1), leave: () => run(0) }));
  bag.add(() => svg.replaceChildren());
  return { set() {}, destroy: bag.dispose };
};

export const site = figure({ id: "site", engine: siteEngine, tour: [[180, 120], [240, 160], [200, 205], [150, 165], null] });
export const build = figure({ id: "build", engine: buildEngine, tour: [[200, 150], [220, 165], null] });
export const tag = figure({ id: "tag", engine: tagEngine, tour: [[200, 120], [215, 140], null] });
export const mail = figure({ id: "mail", engine: mailEngine, tour: [[200, 150], [220, 170], null] });
export const visits = figure({ id: "visits", engine: visitsEngine, tour: [[160, 150], [230, 140], [240, 190], [170, 200], null] });
