// Draws Zippie in 3D (shader.ts). One WebGL picture is shared by every Zippie on the page, since browsers only allow a
// few at a time; each one is copied to its own canvas.

import { FRAGMENT, VERTEX } from "./shader.ts";

export type Pose = { /** Left and right, up and down, in radians. */ turn: readonly [number, number]; look: readonly [number, number]; blink: number; up: number; squash: number; whirl: number; smile: number };
type Brush = { gl: WebGLRenderingContext; canvas: HTMLCanvasElement; at: Record<string, WebGLUniformLocation | null> };

/** A picture slower than this means no graphics chip is helping, so he keeps still. */
const SLOW_MS = 24;

let brush: Brush | null = null;
let failed = false;
let slow: boolean | null = null;

function compile(gl: WebGLRenderingContext, kind: number, code: string) {
  const shader = gl.createShader(kind)!;
  gl.shaderSource(shader, code);
  gl.compileShader(shader);
  return shader;
}

function make(): Brush | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  // One triangle that covers the picture.
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, "at");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  // The browser can take the picture away, for example after sleep. The next draw makes a new one.
  canvas.addEventListener("webglcontextlost", () => (brush = null), { once: true });
  return { gl, canvas, at: Object.fromEntries(["size", "turn", "look", "blink", "up", "squash", "whirl", "smile"].map((n) => [n, gl.getUniformLocation(program, n)])) };
}

/** Draws him on a canvas at the canvas's own size. False when this browser can't. */
export function drawZippie(to: HTMLCanvasElement, pose: Pose): boolean {
  if (failed) return false;
  brush ??= make();
  const out = to.getContext("2d");
  if (!brush || !out) {
    failed = true;
    return false;
  }
  const { gl, canvas, at } = brush, { width, height } = to;
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  gl.viewport(0, 0, width, height);
  gl.uniform2f(at.size, width, height);
  gl.uniform2f(at.turn, ...pose.turn);
  gl.uniform2f(at.look, ...pose.look);
  for (const n of ["blink", "up", "squash", "whirl", "smile"] as const) gl.uniform1f(at[n], pose[n]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (slow === null) {
    // Reading a pixel back waits for the picture. The first one also builds the program, so the second is timed.
    const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    wait();
    const start = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    wait();
    slow = performance.now() - start > SLOW_MS;
  }
  out.clearRect(0, 0, width, height);
  out.drawImage(canvas, 0, 0);
  return true;
}

/** Whether this computer is too slow to move him. Known after the first picture. */
export const keepsStill = () => slow === true;
