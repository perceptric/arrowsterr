"use client";

import { useEffect, useRef } from "react";
import { spring, stepS } from "@/lib/hairline/core/motion";
import { watchPointer } from "../Zippie";

// The grid behind Zippie on Home: a floor that runs to the horizon and comes slowly toward you. The view leans with
// the pointer.

type V3 = readonly [number, number, number];

/** How far the camera is from Zippie, in pixels. Smaller bends the floor more. */
const EYE = 760;
/** How far the camera leans with the pointer, sideways and up, in radians, and how far away the pointer is when it has. */
const LEAN = [0.2, 0.08] as const;
const FAR = 700;
/** The floor: how far under Zippie, the size of a tile, how many tiles sideways and away, and its speed in pixels a second. */
const FLOOR = 190, TILE = 120, WIDE = 11, DEEP = 20, PACE = 40;
/** Where the floor starts: just in front of the camera. */
const START = -EYE * 0.68;
/** How strong its nearest lines are. */
const INK = 0.36;
/** Where the greeting is: how far under the middle of Zippie, and how wide and high the clearing round it is. */
const WORDS = { down: 205, wide: 360, high: 105 };

const turn = (a: number, b: number, by: number) => [a * Math.cos(by) - b * Math.sin(by), a * Math.sin(by) + b * Math.cos(by)] as const;
const clamp = (n: number) => Math.max(-1, Math.min(1, n));
/** A line fades with distance and toward the sides. */
const fade = (x: number, z: number) => Math.max(0, 1 - (z - START) / (DEEP * TILE)) ** 1.5 * Math.max(0, 1 - Math.abs(x) / (WIDE * TILE)) ** 0.8;

/** Draws the floor under mid, the middle of Zippie, `come` pixels into its way toward the camera. */
function paint(ctx: CanvasRenderingContext2D, mid: readonly [number, number], lean: readonly [number, number], come: number) {
  const see = ([x, y, z]: V3) => {
    const [x1, z1] = turn(x, z, lean[0]);
    const [y1, z2] = turn(y, z1, lean[1]);
    const k = EYE / (EYE + Math.max(-EYE * 0.72, z2));
    return [mid[0] + x1 * k, mid[1] + y1 * k] as const;
  };
  const line = (a: V3, b: V3) => {
    ctx.globalAlpha = INK * fade((a[0] + b[0]) / 2, a[2]);
    ctx.beginPath();
    ctx.moveTo(...see(a));
    ctx.lineTo(...see(b));
    ctx.stroke();
  };
  for (let i = -WIDE; i <= WIDE; i++)
    for (let j = 0; j < DEEP; j++) {
      const x = i * TILE, z = START + j * TILE, across = z + TILE - (come % TILE);
      line([x, FLOOR, z], [x, FLOOR, z + TILE]);
      if (i < WIDE) line([x, FLOOR, across], [x + TILE, FLOOR, across]);
    }

  // It thins out behind the words under Zippie, so they stay easy to read.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "destination-out";
  ctx.translate(mid[0], mid[1] + WORDS.down);
  ctx.scale(1, WORDS.high / WORDS.wide);
  const clear = ctx.createRadialGradient(0, 0, WORDS.wide * 0.35, 0, 0, WORDS.wide);
  clear.addColorStop(0, "rgb(0 0 0 / 0.9)");
  clear.addColorStop(1, "transparent");
  ctx.fillStyle = clear;
  ctx.fillRect(-WORDS.wide, -WORDS.wide, WORDS.wide * 2, WORDS.wide * 2);
  ctx.globalCompositeOperation = "source-over";
}

/**
 * Puts Zippie over his grid: `children` is his picture, and the grid fills the closest positioned box round it. It
 * stands still for people who ask for less motion and on computers without a graphics chip.
 */
export function ZippieGrid({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current, hero = box.current, ctx = el?.getContext("2d");
    if (!el || !hero || !ctx) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ink = getComputedStyle(el).getPropertyValue("--signal-mid").trim();
    const leanX = spring(0, { k: 26, c: 10, eps: 0.0005 }), leanY = spring(0, { k: 26, c: 10, eps: 0.0005 });
    let frame = 0, last = 0, come = 0, seen = false, still = calm, live = true;
    // On a computer that can't move Zippie, the grid stands still too.
    let slow = () => false;
    import("@/lib/zippie3d/render").then((r) => (slow = r.keepsStill)).catch(() => {});

    const draw = () => {
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const a = el.getBoundingClientRect(), b = hero.getBoundingClientRect();
      const w = Math.round(a.width * scale), h = Math.round(a.height * scale);
      if (!w || !h) return;
      if (el.width !== w || el.height !== h) Object.assign(el, { width: w, height: h });
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, a.width, a.height);
      ctx.strokeStyle = ink;
      paint(ctx, [b.left + b.width / 2 - a.left, b.top + b.height / 2 - a.top], [leanX.x, leanY.x], come);
    };
    const tick = (now: number) => {
      frame = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      come += dt * PACE;
      stepS(leanX, dt);
      stepS(leanY, dt);
      still ||= slow();
      draw();
      wake();
    };
    const wake = () => {
      if (live && seen && !still && !frame) frame = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      last = performance.now();
      if (still) draw();
      wake();
    });
    io.observe(el);
    const ro = new ResizeObserver(() => still && draw());
    ro.observe(el);
    const unwatch = calm
      ? () => {}
      : watchPointer((at) => {
          const b = hero.getBoundingClientRect();
          leanX.t = at ? clamp((at.x - b.left - b.width / 2) / FAR) * LEAN[0] : 0;
          leanY.t = at ? clamp((at.y - b.top - b.height / 2) / FAR) * LEAN[1] : 0;
        });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      io.disconnect();
      ro.disconnect();
      unwatch();
    };
  }, []);
  return (
    <>
      <canvas ref={canvas} className="zp-grid-bg" aria-hidden="true" />
      <div ref={box}>{children}</div>
    </>
  );
}
