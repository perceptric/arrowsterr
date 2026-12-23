"use client";

// A country as its flag, with the name on hover. The pictures are in public/flags (country-flag-icons, MIT), so they
// look the same on every computer and nothing about a visitor goes to another site.

import { useState } from "react";
import { createPortal } from "react-dom";
import { portalRoot } from "./Pickers";
import { NavIcon } from "./NavIcon";

const names = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();
/** "US" is United States. A code that isn't a country stays as it is. */
export function countryName(code: string): string {
  if (!/^[a-z]{2}$/i.test(code)) return code;
  return names?.of(code.toUpperCase()) ?? code;
}

/** A small dark label over whatever is pointed at or focused. It floats above tables, so nothing cuts it off. */
export function Hint({ text, className = "inline-flex", children }: { text: string; className?: string; children: React.ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const show = (e: React.SyntheticEvent<HTMLElement>) => {
    // On a whole row with a flag in it, the name sits over the flag.
    const r = (e.currentTarget.querySelector(".aw-flag") ?? e.currentTarget).getBoundingClientRect();
    const below = r.top < 48;
    setAt({ x: Math.max(70, Math.min(r.left + r.width / 2, window.innerWidth - 70)), y: below ? r.bottom + 6 : r.top - 6, below });
  };
  const hide = () => setAt(null);
  const root = at ? portalRoot() : null;
  return (
    <span className={className} onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {at && root
        ? createPortal(
            <span role="tooltip" className="aw-tip aw-hint" style={{ left: at.x, top: at.y, transform: `translate(-50%, ${at.below ? "0" : "-100%"})` }}>
              {text}
            </span>,
            root,
          )
        : null}
    </span>
  );
}

/** The picture on its own, for spots that bring their own label. */
export function FlagImage({ code, width = 20 }: { code: string; width?: number }) {
  const [bad, setBad] = useState(false);
  const box = { width, height: Math.round((width * 2) / 3) };
  if (bad || !/^[a-z]{2}$/i.test(code))
    return (
      <span className="aw-flag aw-flag--none" style={box} aria-hidden="true">
        <NavIcon name="globe" />
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="aw-flag" src={`/flags/${code.toUpperCase()}.svg`} alt="" style={box} loading="lazy" onError={() => setBad(true)} />;
}

export function Flag({ code, width = 20 }: { code: string; width?: number }) {
  if (!code) return null;
  return (
    <Hint text={countryName(code)} className="inline-flex shrink-0 align-middle">
      <span role="img" aria-label={countryName(code)} className="inline-flex">
        <FlagImage code={code} width={width} />
      </span>
    </Hint>
  );
}
