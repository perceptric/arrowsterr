"use client";

import { useEffect, useRef, useState } from "react";
import { spring, stepS } from "@/lib/hairline/core/motion";
import { watchPointer, Zippie } from "./Zippie";

/** How he stands at rest: turned a little to the left, seen from just above. In radians. */
const REST = [-0.36, 0.1] as const;
/** How far he turns to the pointer, and how far his pupils go, sideways and up. */
const TURN = [0.62, 0.2] as const, LOOK = [2.7, 3] as const;
/** How far away the pointer is, in pixels, when he has turned all the way. */
const FAR = 420;
/** Without `play`, he only looks up when the pointer is this close to his picture, in pixels. */
const CLOSE = 24;
/** The wait between two pictures while he only floats, in milliseconds. */
const CALM_MS = 32;
const BLINK_MS = 190, BLINK_EVERY = 3400;
/** Sharp on every screen: he's drawn at twice his size at least. */
const SHARP = 2;
const FULL = Math.PI * 2;
const clamp = (n: number) => Math.max(-1, Math.min(1, n));

/**
 * Zippie in 3D (src/lib/zippie3d), for the places he's drawn large. He turns to the pointer, his eyes get there first,
 * and a press makes him hop. With `play` he also floats and blinks on his own; without it he waits for the pointer.
 * He stays still for people who ask for less motion and on computers without a graphics chip, and he's the flat Zippie
 * where a browser can't draw in 3D.
 */
export function Zippie3d({ play = false, label, className = "" }: { play?: boolean; label?: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [flat, setFlat] = useState(false);
  useEffect(() => {
    const el = canvas.current, around = box.current;
    if (!el || !around) return;
    let live = true;
    let stop = () => {};
    import("@/lib/zippie3d/render")
      .then(({ drawZippie, keepsStill }) => {
        if (!live) return;
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const turnX = spring(REST[0], { k: 42, c: 11, eps: 0.002 }), turnY = spring(REST[1], { k: 42, c: 11, eps: 0.002 });
        const lookX = spring(0, { k: 170, c: 20 }), lookY = spring(0, { k: 170, c: 20 });
        const hop = spring(0, { k: 190, c: 9, eps: 0.02 }), round = spring(0.35, { k: 20, c: 8, eps: 0.004 }), smile = spring(0, { k: 160, c: 20 });
        const springs = [turnX, turnY, lookX, lookY, hop, round, smile];
        let seen = false, frame = 0, last = 0, clock = 0, blinkAt = BLINK_EVERY / 2;

        const draw = () => {
          const t = clock / 1000;
          const shut = clock - blinkAt;
          if (shut > BLINK_MS) blinkAt = clock + BLINK_EVERY * (0.6 + Math.random());
          const float = play && !calm ? 1 : 0;
          return drawZippie(el, {
            turn: [turnX.x + float * Math.sin(t * 0.8) * 0.13, turnY.x + float * Math.sin(t * 1.1) * 0.03],
            look: [lookX.x, lookY.x],
            blink: shut > 0 && shut < BLINK_MS ? Math.abs(Math.cos((shut / BLINK_MS) * Math.PI)) : 1,
            up: Math.max(0, hop.x) + float * (1.6 - 1.6 * Math.cos(t * 1.9)),
            squash: Math.min(0.16, Math.max(0, -hop.x) * 0.02),
            whirl: round.x + float * t * 0.7,
            smile: clamp(smile.x),
          });
        };
        const tick = (now: number) => {
          frame = 0;
          const dt = Math.min(0.05, (now - last) / 1000);
          const busy = springs.some((s) => s.x !== s.t || s.v !== 0);
          if (!busy && now - last < CALM_MS) return wake();
          last = now;
          clock += dt * 1000;
          springs.forEach((s) => stepS(s, dt));
          draw();
          if (busy || play) wake();
        };
        const wake = () => {
          if (!frame && seen && !calm && !keepsStill()) frame = requestAnimationFrame(tick);
        };
        const start = () => {
          last = performance.now();
          wake();
        };

        const fit = () => {
          // The box round him, never the canvas: a canvas can grow with its own picture.
          const { width, height } = around.getBoundingClientRect();
          const scale = Math.max(SHARP, window.devicePixelRatio || 1);
          const w = Math.round(width * scale), h = Math.round(height * scale);
          if (!w || !h || (el.width === w && el.height === h)) return;
          Object.assign(el, { width: w, height: h });
          if (!draw()) setFlat(true);
        };
        // He's drawn when his picture comes near the screen, and moves only while it's on it.
        const io = new IntersectionObserver(([e]) => {
          seen = e.isIntersecting;
          if (!seen) return;
          fit();
          start();
        });
        io.observe(around);
        const ro = new ResizeObserver(() => seen && fit());
        ro.observe(around);

        const unwatch = calm
          ? () => {}
          : watchPointer((at) => {
              const b = el.getBoundingClientRect();
              const near = at && (play || (at.x > b.left - CLOSE && at.x < b.right + CLOSE && at.y > b.top - CLOSE && at.y < b.bottom + CLOSE));
              const dx = near ? clamp((at.x - (b.left + b.width / 2)) / FAR) : 0, dy = near ? clamp((at.y - (b.top + b.height / 2)) / FAR) : 0;
              turnX.t = near ? dx * TURN[0] : REST[0];
              turnY.t = near ? REST[1] + dy * TURN[1] : REST[1];
              lookX.t = dx * LOOK[0];
              lookY.t = -dy * LOOK[1];
              if (!frame) start();
            });
        const over = () => {
          smile.t = 1;
          if (!frame) start();
        };
        const out = () => {
          smile.t = 0;
          if (!frame) start();
        };
        const press = () => {
          hop.v = 130;
          round.t += FULL;
          if (!frame) start();
        };
        el.addEventListener("pointerenter", over);
        el.addEventListener("pointerleave", out);
        el.addEventListener("pointerdown", press);
        stop = () => {
          cancelAnimationFrame(frame);
          io.disconnect();
          ro.disconnect();
          unwatch();
          el.removeEventListener("pointerenter", over);
          el.removeEventListener("pointerleave", out);
          el.removeEventListener("pointerdown", press);
        };
      })
      .catch(() => live && setFlat(true));
    return () => {
      live = false;
      stop();
    };
  }, [play]);
  return (
    <div ref={box} className={`aw-fig ${className}`.trim()} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {flat ? <Zippie className="aw-fig__flat" /> : <canvas ref={canvas} />}
    </div>
  );
}
