"use client";

// The one place the app asks something (CLAUDE.md, No pop-ups): a page of its own in the page panel, beside the sidebar.
// Back, what's being set up and how far along on top; then one thing to answer in large type, with the next step bottom
// left. Beside it, always, a picture of what's being made with the person's own brand in it, which fills in as the
// answers come (WizardPictures.tsx). Set-up with several questions asks one a step. Back, Escape and a click in the
// sidebar leave it, and the page underneath stays as it was.

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavIcon } from "./NavIcon";
import { IconButton, Tag } from "./ui";
import { enter, isTop, NAVIGATE_EVENT, pagePanel, panelBox, type PanelBox } from "./wizardStack";

type Size = "md" | "lg" | "wide";

/** How far through set-up: a bar a step, filled up to this one. */
function Steps({ step, of }: { step: number; of: number }) {
  return (
    <div role="progressbar" aria-label="Set-up progress" aria-valuemin={0} aria-valuemax={of} aria-valuenow={step} aria-valuetext={`Step ${step} of ${of}`} className="aw-wiz__steps">
      {Array.from({ length: of }, (_, i) => (
        <i key={i} className={i < step ? "is-done" : ""} />
      ))}
    </div>
  );
}

export type WizardFrameProps = {
  /** What's being set up, top left, with its icon (NavIcon.tsx). */
  name?: React.ReactNode;
  icon?: string;
  /** Beside the name: the site, report or member this is about. */
  about?: React.ReactNode;
  /** The step this is, from 1, of how many: draws a bar a step, top right. */
  step?: number;
  of?: number;
  /** What's being asked, in large type. */
  title: string;
  /** One or two lines under it. */
  sub?: React.ReactNode;
  /** The buttons, the next step first. */
  footer?: React.ReactNode;
  children?: React.ReactNode;
  /** The picture beside the question (WizardPictures.tsx). Every setup page has one. */
  stage: React.ReactNode;
  /** The stage is part of the work, such as a preview to scroll: it can be reached and clicked. */
  live?: boolean;
  /** How much room the question takes from the stage. */
  size?: Size;
};

/** The setup page's layout: the bar on top, the question, and the stage beside it (above it in a narrow window). */
export function WizardFrame({ name, icon, about, step, of, title, sub, footer, children, stage, live = false, size = "md", onBack, bodyRef }: WizardFrameProps & { onBack?: () => void; bodyRef?: React.Ref<HTMLDivElement> }) {
  return (
    <>
      <div className="aw-wiz__bar">
        {onBack ? (
          <IconButton label="Back" onClick={onBack}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
          </IconButton>
        ) : null}
        {icon ? (
          <span className="aw-ico">
            <NavIcon name={icon} />
          </span>
        ) : null}
        <span className="aw-wiz__name">{name}</span>
        {about ? <span className="aw-wiz__about">{about}</span> : null}
        {step && of && of > 1 ? <Steps step={step} of={of} /> : null}
      </div>
      <div className={`aw-wiz__main aw-wiz__main--${size}`}>
        <div className="aw-wiz__side">
          <div ref={bodyRef} key={`${step ?? ""}${title}`} className="aw-wiz__ask">
            <h2 className="aw-wiz__title">{title}</h2>
            {sub ? <div className="aw-wiz__sub">{sub}</div> : null}
            {children ? <div className="aw-wiz__body">{children}</div> : null}
            {footer ? <div className="aw-wiz__foot">{footer}</div> : null}
          </div>
        </div>
        <div className={`aw-stage ${live ? "aw-stage--live" : ""}`} {...(live ? {} : { "aria-hidden": true, inert: true })}>
          {stage}
        </div>
      </div>
    </>
  );
}

export type WizardProps = WizardFrameProps & {
  /** Its name for screen readers, when the title alone doesn't say what this is. */
  label?: string;
  /** Leaves the setup page. */
  onClose: () => void;
  /** To the step before; without it Back leaves. */
  onBack?: () => void;
  /** Over any other setup page: a question asked from inside one. */
  over?: boolean;
};

export function Wizard({ label, onClose, onBack, over = false, ...page }: WizardProps) {
  const ref = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<PanelBox | null>(null);
  const me = useId();
  const close = useRef(onClose);
  const back = useRef(onBack);
  useEffect(() => {
    close.current = onClose;
    back.current = onBack;
  });

  // The page underneath can't be tabbed into; what had the cursor gets it back after.
  useLayoutEffect(() => enter(me), [me]);
  useLayoutEffect(() => {
    const fit = () => setBox(panelBox());
    fit();
    const watch = new ResizeObserver(fit);
    const panel = pagePanel();
    if (panel) watch.observe(panel);
    window.addEventListener("resize", fit);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  // Each step starts at its top, with the cursor in its first field.
  const ready = box !== null;
  useEffect(() => {
    const el = body.current;
    if (!ready || !el) return;
    el.closest(".aw-wiz__main")?.scrollTo({ top: 0 });
    el.parentElement?.scrollTo({ top: 0 });
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>("input:not([type=hidden], [type=file], [type=checkbox], [type=radio]):not(:disabled), textarea:not(:disabled)") ?? ref.current)?.focus({ preventScroll: true });
  }, [ready, page.title, page.step]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      // A menu or date picker opened from this page closes first (Pickers.tsx).
      if (e.key !== "Escape" || !isTop(me) || document.querySelector(".aw-pop")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      (back.current ?? close.current)();
    };
    // Before anything else hears it, so a side panel or an editor below doesn't close too.
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [me]);
  useEffect(() => {
    const left = () => close.current();
    window.addEventListener(NAVIGATE_EVENT, left);
    window.addEventListener("popstate", left);
    return () => {
      window.removeEventListener(NAVIGATE_EVENT, left);
      window.removeEventListener("popstate", left);
    };
  }, []);

  if (!box) return null;
  // A click or key inside is the setup page's own, never the page's that React has around it.
  const own = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <section
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={label ?? page.title}
      tabIndex={-1}
      style={{ left: box.left, top: box.top, right: box.right, bottom: box.bottom }}
      onClick={own}
      onMouseDown={own}
      onKeyDown={own}
      onSubmit={own}
      className={`aw-wiz ${box.full ? "aw-wiz--full" : ""} ${over ? "aw-wiz--over" : ""} print:hidden`}
    >
      <WizardFrame {...page} onBack={onBack ?? onClose} bodyRef={body} />
    </section>,
    document.querySelector(".aw") ?? document.body,
  );
}

/**
 * A choice card: its icon, name and one line. With `on` it's one answer of a set, the picked one in the blue ring (wrap
 * the set in role="radiogroup"). Without it, picking goes straight to the next step.
 */
export function Choice({ on, disabled = false, onPick, icon, title, tag, sub }: { on?: boolean; disabled?: boolean; onPick: () => void; icon: React.ReactNode; title: string; tag?: string; sub?: React.ReactNode }) {
  return (
    <button type="button" {...(on === undefined ? {} : { role: "radio", "aria-checked": on })} disabled={disabled} onClick={onPick} className="aw-choice">
      <span className="aw-choice__icon">{icon}</span>
      <span className="aw-choice__text">
        <b>
          {title}
          {tag ? <Tag tone="muted">{tag}</Tag> : null}
        </b>
        {sub ? <span>{sub}</span> : null}
      </span>
    </button>
  );
}

/** What an app may and may never do, as ticked lines. */
export function Permissions({ title = "Permissions", lines }: { title?: string; lines: string[] }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="aw-label">{title}</h3>
      <ul className="flex list-none flex-col gap-2.5">
        {lines.map((l) => (
          <li key={l} className="flex items-start gap-2.5 text-[14px] leading-5 text-body">
            <span className="mt-0.5 shrink-0 text-pos [&_svg]:size-4">
              <NavIcon name="tick" />
            </span>
            {l}
          </li>
        ))}
      </ul>
    </div>
  );
}
