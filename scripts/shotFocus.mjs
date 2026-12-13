// Where to cut a full-page screenshot so the words a person asked for are in it. Pure, so tests can load it.
export const FOCUS_TOP_PAD = 80;
export const FOCUS_MAX_H = 1400;
export const SHOT_H = 900;
const PAD_SIDES = 2;

/** The clip for a box on the page: full width, a little room above, and never past the page's edges. */
export function focusClip(box, page) {
  const height = Math.min(FOCUS_MAX_H, Math.max(SHOT_H, box.height + FOCUS_TOP_PAD * PAD_SIDES), page.height);
  const y = Math.max(0, Math.min(box.y - FOCUS_TOP_PAD, page.height - height));
  return { x: 0, y, width: page.width, height };
}
