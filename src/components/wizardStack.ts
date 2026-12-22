// The open setup pages, the newest last (Wizard.tsx): only the top one answers Escape, and while any is open the page
// underneath can't be tabbed into or scrolled. When the last one goes, the cursor goes back to where it was.

/** Sent on every move to another page in the app, so an open setup page leaves with the page it was on. */
export const NAVIGATE_EVENT = "arrowsterr:navigate";

const open: { id: string; was: Element | null }[] = [];

/** The white page panel beside the sidebar. None during sign-up. */
export const pagePanel = () => document.querySelector<HTMLElement>("main.aw-page-body")?.parentElement ?? null;
const fullScreen = () => document.querySelector<HTMLElement>("[data-full]");
const under = () => [pagePanel(), ...document.querySelectorAll<HTMLElement>("[data-full], .tw-side-overlay")].filter((el) => el !== null);

/** Hold the page behind still, keeping the room its scroll bar took so nothing shifts. */
function hold(on: boolean) {
  const root = document.documentElement;
  const bar = window.innerWidth - root.clientWidth;
  root.style.overflow = on ? "hidden" : "";
  root.style.paddingRight = on && bar > 0 ? `${bar}px` : "";
}

export const isTop = (id: string) => open.at(-1)?.id === id;

export function enter(id: string): () => void {
  open.push({ id, was: document.activeElement });
  if (open.length === 1) hold(true);
  for (const el of under()) el.inert = true;
  return () => {
    const at = open.findIndex((w) => w.id === id);
    const [gone] = at < 0 ? [] : open.splice(at, 1);
    if (!open.length) {
      hold(false);
      for (const el of under()) el.inert = false;
    }
    if (gone?.was instanceof HTMLElement && gone.was.isConnected && gone.was !== document.body) gone.was.focus({ preventScroll: true });
  };
}

export type PanelBox = { left: number; top: number; right: number; bottom: number; full: boolean };
const EDGE = 8;
const WIDE_FROM = 768;

/** The page panel's place in the window; the whole window on a phone, over a full-screen editor, or with no panel. */
export function panelBox(): PanelBox {
  const panel = pagePanel();
  if (!panel || fullScreen() || window.innerWidth < WIDE_FROM) return { left: 0, top: 0, right: 0, bottom: 0, full: true };
  const r = panel.getBoundingClientRect();
  return { left: r.left, top: EDGE, right: document.documentElement.clientWidth - r.right, bottom: EDGE, full: false };
}
