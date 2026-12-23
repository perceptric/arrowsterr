// Puts one of our figures in an element, the way the Hairline package does for its own: the svg, the name for screen
// readers, and the tour that plays it. A shorter copy of the package's mount.ts (MIT, core/LICENSE).

import { inject } from "./core/styles.ts";
import { tour, type FigureMount, type Tour, type TourHandle } from "./core/stage.ts";

export type FigureOptions = { /** The accessible name. */ label?: string; /** Walk through the answer on its own until a pointer arrives. */ play?: boolean };
export type Mounted = { update(o: FigureOptions): void; destroy(): void };
export type Spec = { id: string; engine: FigureMount; /** Where play stops, in the 400 × 320 box; null leaves the stage. */ tour: Tour };
/** A figure ready to mount, with the same call as the package's. */
export type Figure = (el: HTMLElement, options?: FigureOptions) => Mounted;

const NS = "http://www.w3.org/2000/svg";

export const figure =
  (spec: Spec): Figure =>
  (el, options = {}) => {
    inject(el.ownerDocument);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 400 320");
    svg.setAttribute("aria-hidden", "true");
    el.setAttribute("data-hairline", spec.id);
    el.setAttribute("role", "img");
    if (options.label) el.setAttribute("aria-label", options.label);
    el.appendChild(svg);
    let playing: TourHandle | null = options.play ? tour(el, spec.tour) : null;
    const engine = spec.engine({ stage: el, svg, read: { textContent: null } }, 0);
    let dead = false;
    return {
      update(o) {
        if (dead || o.play === undefined || o.play === Boolean(playing)) return;
        playing?.stop();
        playing = o.play ? tour(el, spec.tour) : null;
      },
      destroy() {
        if (dead) return;
        dead = true;
        playing?.stop();
        engine.destroy();
        svg.remove();
        for (const a of ["data-hairline", "role", "aria-label"]) el.removeAttribute(a);
      },
    };
  };
