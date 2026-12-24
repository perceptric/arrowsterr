"use client";

// Every picture in the app: a line drawing that moves when you point at it, from Hairline and our own set
// (src/lib/hairline), or Zippie in 3D (Zippie3d.tsx). It shows a skill, an empty screen, or work going on.

import { useEffect, useRef, useState } from "react";
import { Zippie3d } from "./Zippie3d";
import type { DrawingName, FigureName } from "@/lib/skillFigures";
import type { Figure as Draw, Mounted } from "@/lib/hairline/mount";

/** The drawings load once, the first time one is about to be seen. */
let loading: Promise<Record<string, Draw>> | null = null;
const load = () =>
  (loading ??= Promise.all([import("@lucasmarkes/hairline"), import("@/lib/hairline/figures/sheet"), import("@/lib/hairline/figures/solids"), import("@/lib/hairline/figures/things"), import("@/lib/hairline/figures/visits")]).then(
    ([stock, ...own]) => Object.assign({}, stock, ...own) as unknown as Record<string, Draw>,
  ));

/**
 * One moving picture. It fills the width it's given, five wide by four tall. It answers the pointer, and `play` walks
 * it through its answer on its own: for work going on, or while its card is pointed at. It stays still for people who
 * ask for less motion. Give it a `label` when the picture says something the words beside it don't. Zippie is the one
 * picture that isn't a line drawing: he's himself, in 3D.
 */
export function Figure({ name, ...rest }: FigureProps & { name: FigureName }) {
  return name === "zippie" ? <Zippie3d {...rest} /> : <Drawing name={name} {...rest} />;
}

type FigureProps = { play?: boolean; label?: string; className?: string };

function Drawing({ name, play = false, label, className = "" }: FigureProps & { name: DrawingName }) {
  const box = useRef<HTMLDivElement>(null);
  const drawn = useRef<Mounted | null>(null);
  const playing = useRef(play);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "240px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let live = true;
    load()
      .then((all) => {
        if (!live || !box.current) return;
        drawn.current = all[name](box.current, { play: playing.current, label });
        // Some drawings take the keyboard. One that only decorates is hidden from screen readers, so Tab skips it too.
        if (!label) box.current.querySelectorAll("[tabindex]").forEach((e) => e.removeAttribute("tabindex"));
        if (!label) box.current.removeAttribute("tabindex");
      })
      // No picture is better than a broken page.
      .catch(() => {});
    return () => {
      live = false;
      drawn.current?.destroy();
      drawn.current = null;
    };
  }, [near, name, label]);
  useEffect(() => {
    playing.current = play;
    drawn.current?.update({ play });
  }, [play]);
  return (
    <div className={`aw-fig ${className}`.trim()} aria-hidden={label ? undefined : true}>
      <div ref={box} />
    </div>
  );
}

/** A small empty state inside a panel or list: a picture, one line and an optional button. */
export function EmptyNote({ figure, children, action }: { figure: FigureName; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="aw-empty aw-empty--note">
      <Figure name={figure} />
      <p className="aw-empty__text">{children}</p>
      {action ? <div className="aw-empty__act">{action}</div> : null}
    </div>
  );
}

/**
 * An empty screen (docs/empty-screens-plan.md): the picture, a title of six words or fewer, one line, and the button
 * that makes the first one. Search tools pass examples, shown as Try chips. fill stretches it to the screen's height;
 * under a search bar it sits at its own height.
 */
export function EmptyScreen({
  figure,
  title,
  children,
  action,
  examples,
  onExample,
  fill = true,
}: {
  figure: FigureName;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  examples?: string[];
  onExample?: (x: string) => void;
  fill?: boolean;
}) {
  return (
    <section className={`aw-empty ${fill ? "aw-empty--fill" : ""}`}>
      <Figure name={figure} play />
      <h2 className="text-title text-ink">{title}</h2>
      {children ? <p className="aw-empty__text">{children}</p> : null}
      {action ? <div className="aw-empty__act">{action}</div> : null}
      {examples?.length ? (
        <div className="aw-intro__try">
          <span>Try</span>
          {examples.map((x) => (
            <button key={x} type="button" className="aw-try" onClick={() => onExample?.(x)} disabled={!onExample}>
              {x}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
