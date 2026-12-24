// The loading picture: nine Hairline blocks on a grid, lifting one after another. The drawing never changes, so its
// paths are worked out once here and the stylesheet moves them (.aw-throb in globals.css). It has no script of its own
// to wait for, so it's on screen at once.

import { Cam, facing, fit, proj, type Vec3 } from "./core/iso.ts";
import { lid, slab } from "./core/slab.ts";

const SIDE = 3;
/** A block's width, the step from one block to the next, its corner, and the lip round its top, in world units. */
const BLOCK = 20, STEP = 25, CORNER = 4.5, LIP = 2.6;
const TALL = 11;
/** How far a block lifts, as the stylesheet does it. The box leaves room for it. */
const LIFT = 14;
/** The box the picture is drawn in. */
export const THROB_BOX = 100;

export type ThrobBlock = { /** Its outline and the line round its lid. */ sil: string; lip: string; /** How far it is from the back corner: blocks as far lift together. */ wave: number };

const C = Cam(45, 0.5, 1);
const EDGE = SIDE * STEP - (STEP - BLOCK);
// Scaled so the grid, with a block lifted at the back, fills the box's width.
C.S = (THROB_BOX - 4) / (EDGE * Math.SQRT2);
fit(C, [[0, 0, TALL + LIFT], [EDGE, 0, 0], [0, EDGE, 0], [EDGE, EDGE, 0]] as Vec3[], THROB_BOX / 2, THROB_BOX / 2);

/** The blocks, back to front, so a nearer one covers the one behind. */
export const THROB: ThrobBlock[] = Array.from({ length: SIDE * SIDE }, (_, i) => ({ x: i % SIDE, y: Math.floor(i / SIDE) }))
  .sort((a, b) => a.x + a.y - b.x - b.y)
  .map(({ x, y }) => {
    const [ring, lip] = lid(x * STEP, y * STEP, x * STEP + BLOCK, y * STEP + BLOCK, CORNER, LIP);
    const s = slab(proj(C), facing(C), ring, lip, 0, TALL);
    return { sil: s.sil, lip: s.crease, wave: x + y };
  });
