// Zippie's measures, from the flat drawing in src/components/Zippie.tsx, for the shader that draws him in 3D
// (shader.ts). The flat drawing's box is 120 wide with y pointing down; here the middle of him is 0, 0 and y points up.

type Point = readonly [number, number];
/** The flat drawing's point that sits in the middle here. */
const MID: Point = [60, 70];
const at = (x: number, y: number): Point => [x - MID[0], MID[1] - y];

/** How round his edges are. */
export const ROUND = 9;
/** The arrowhead with its notch for legs, drawn in by what rounding adds back. */
export const BODY: readonly Point[] = [at(60, 34.6), at(96.5, 104), at(81, 104), at(60, 92.4), at(39, 104), at(23.5, 104)];
/** Half his thickness at the edge, how much his belly adds, and the belly's width, middle and height. */
export const THIN = 3.5, BELLY = 9, WIDE = [23, -10, 34] as const;
export const EYE = at(71, 66), EYE_SIZE: Point = [8.5, 9.5], PUPIL = 4.6;
export const CHEEK = at(80.5, 79), MOUTH = at(60, 78), TIE = at(60, 89), SPARK = at(60, 11.2), GROUND = at(60, 118);

/** How far forward his front is at a point, so his eyes and bow tie sit on it. The shader has the same sum. */
export const frontAt = ([x, y]: Point) => ROUND + THIN + BELLY * Math.exp(-((x / WIDE[0]) ** 2) - ((y - WIDE[1]) / WIDE[2]) ** 2);
