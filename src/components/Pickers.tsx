"use client";

// Arrowsterr's own pickers, used in place of the browser's: pop-ups, option lists, dropdowns and dates.
// They look the same on every computer and fit the app.

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BrandLogo } from "./BrandLogo";
import { Chevron } from "./ui";

export type Option = {
  id: string;
  label: string;
  /** Other words that mean this option when pasted. */ aliases?: string[];
  /** A status class for the chip. */ tone?: string;
  /** A mark before the label: a small logo by its address, like a site's favicon, or an icon. */ icon?: React.ReactNode;
  /** A second, smaller line under the label, like a GA4 property's account. */ sub?: string;
};

/** The small logo before an option's label, like a site's favicon. */
/** An option's mark: a logo by its address, or an icon. */
const OptIcon = ({ icon, label }: { icon: React.ReactNode; label: string }) => (typeof icon === "string" ? <BrandLogo src={icon} name={label} size={16} /> : <span className="aw-pop__mark">{icon}</span>);

export const portalRoot = () => (typeof document === "undefined" ? null : ((document.querySelector(".aw") as HTMLElement | null) ?? document.body));
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Open pop-ups, newest last. Escape closes only the newest, so a list opened from a menu closes first.
const open: object[] = [];
// Every mounted Pop's close function. Opening a menu closes the rest, so two never stack.
const closers = new Set<() => void>();
export function closeAllPops() {
  for (const close of [...closers]) close();
}

/**
 * Anchor a Pop to the button that opened it. A menu that uses this is portalled and fixed, so a
 * scrolling or clipped parent can never hide it and no later part of the page can paint over it.
 */
export function useAnchoredPop() {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const toggle = useCallback(
    (el: HTMLElement) => {
      if (anchor) setAnchor(null);
      else {
        closeAllPops();
        setAnchor(el.getBoundingClientRect());
      }
    },
    [anchor],
  );
  return { anchor, toggle, close };
}

/** A pop-up under a cell, a field or a column name, kept on screen. Closes on a click outside or Escape. */
/** `align="end"` lines the pop-up's right edge up with its button's, for a button at the right of the screen. `align="side"` opens it to the right of its button. */
/** `quiet` leaves the keyboard where it is, for a menu that opened because the pointer passed over its button. */
export function Pop({ anchor, onClose, children, width = 260, label, align = "start", quiet = false, onPointerEnter, onPointerLeave }: { anchor: DOMRect; onClose: () => void; children: React.ReactNode; width?: number; label: string; align?: "start" | "end" | "side"; quiet?: boolean; onPointerEnter?: () => void; onPointerLeave?: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + 4 });
  // The keyboard goes into the pop-up as it opens and back to its button as it closes, unless it has moved on by then.
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || quiet) return;
    if (!el.contains(document.activeElement)) (held.current ?? el).focus({ preventScroll: true });
    return () => {
      const at = document.activeElement;
      if (!(at instanceof HTMLElement) || !el.contains(at)) return;
      // Development mounts everything twice: the second time picks up where the first was.
      held.current = at;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener, quiet]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    const want = align === "end" ? anchor.right - width : align === "side" ? anchor.right + 4 : anchor.left;
    const left = Math.max(8, Math.min(want, window.innerWidth - width - 8));
    const below = align === "side" ? anchor.top : anchor.bottom + 4;
    const top = align !== "side" && below + h > window.innerHeight - 8 && anchor.top - h - 4 > 8 ? anchor.top - h - 4 : Math.max(8, Math.min(below, window.innerHeight - h - 8));
    setPos({ left, top });
  }, [anchor, width, align]);
  useEffect(() => {
    const me = {};
    open.push(me);
    closers.add(onClose);
    // A click in another pop-up (one opened from this one) keeps this one open.
    const down = (e: MouseEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.(".aw-pop")) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || open[open.length - 1] !== me) return;
      e.stopPropagation();
      onClose();
    };
    const t = setTimeout(() => document.addEventListener("mousedown", down), 0);
    document.addEventListener("keydown", key, true);
    return () => {
      clearTimeout(t);
      open.splice(open.indexOf(me), 1);
      closers.delete(onClose);
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key, true);
    };
  }, [onClose]);
  const root = portalRoot();
  if (!root) return null;
  return createPortal(
    <div ref={ref} role="dialog" aria-label={label} tabIndex={-1} className="aw-pop outline-none" style={{ left: pos.left, top: pos.top, width }} onMouseDown={(e) => e.stopPropagation()} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      {children}
    </div>,
    root,
  );
}

/** Pick one option, in Arrowsterr's style. Type to narrow, arrows to move, Enter to pick. */
export function SelectPop({ anchor, options, value, onPick, onClose, label }: { anchor: DOMRect; options: Option[]; value: string; onPick: (id: string) => void; onClose: () => void; label: string }) {
  const [q, setQ] = useState("");
  const list = options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase()));
  const [i, setI] = useState(
    Math.max(
      0,
      list.findIndex((o) => o.id === value),
    ),
  );
  const id = useId();
  const optId = (k: number) => `${id}-${k}`;
  const show = (k: number) => document.getElementById(optId(k))?.scrollIntoView({ block: "nearest" });
  // A long list opens at the picked option.
  const [first] = useState(i);
  useEffect(() => {
    document.getElementById(`${id}-${first}`)?.scrollIntoView({ block: "nearest" });
  }, [id, first]);
  const to = (k: number) => {
    setI(k);
    show(k);
  };
  const move = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      to(Math.min(list.length - 1, i + 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      to(Math.max(0, i - 1));
    }
    // On to the next field, from the button this opened from.
    if (e.key === "Tab") onClose();
    if (e.key === "Enter" && list[i]) {
      e.preventDefault();
      onPick(list[i].id);
    }
  };
  return (
    <Pop anchor={anchor} onClose={onClose} label={label} width={Math.min(440, Math.max(anchor.width, options.some((o) => o.sub || o.icon) ? 300 : 200))}>
      {options.length > 7 ? (
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          onKeyDown={move}
          placeholder="Search"
          aria-label="Search options"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={list[i] ? optId(i) : undefined}
          className="aw-pop__search aw-bare"
        />
      ) : null}
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        aria-activedescendant={list[i] ? optId(i) : undefined}
        tabIndex={options.length > 7 ? -1 : 0}
        ref={(el) => {
          if (el && options.length <= 7 && document.activeElement !== el) el.focus();
        }}
        onKeyDown={move}
        className="aw-pop__list outline-none"
      >
        {list.map((o, k) => (
          <li key={o.id || "none"} id={optId(k)} role="option" aria-selected={o.id === value}>
            <button type="button" tabIndex={-1} className={`aw-pop__opt ${k === i ? "is-hot" : ""}`} onMouseEnter={() => setI(k)} onClick={() => onPick(o.id)}>
              {o.tone ? (
                <span className={`aw-tag ${o.tone}`}>{o.label}</span>
              ) : (
                <span className="flex min-w-0 items-center gap-2 py-1.5">
                  {o.icon ? <OptIcon icon={o.icon} label={o.label} /> : null}
                  <span className="flex min-w-0 flex-col">
                    <span className="break-words">{o.label}</span>
                    {o.sub ? <span className="break-words text-note leading-4 text-muted">{o.sub}</span> : null}
                  </span>
                </span>
              )}
              {o.id === value ? <span className="aw-pop__check shrink-0">✓</span> : null}
            </button>
          </li>
        ))}
        {!list.length ? <li className="px-3 py-2 text-note text-muted">No match</li> : null}
      </ul>
    </Pop>
  );
}

/** How many days each arrow key moves by. */
const ARROW_DAYS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** A month to pick a date from, in Arrowsterr's style. */
export function DatePop({ anchor, value, onPick, onClose, label, clear = "Clear date" }: { anchor: DOMRect; value: string; onPick: (v: string | null) => void; onClose: () => void; label: string; clear?: string | null }) {
  const start = value ? new Date(`${value}T00:00:00`) : new Date();
  const [month, setMonth] = useState(new Date(start.getFullYear(), start.getMonth(), 1));
  const first = new Date(month);
  first.setDate(1 - ((month.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + i);
    return d;
  });
  const today = iso(new Date());
  // The keyboard starts on the picked day, or on today. The arrows go on from there by a day or a week.
  const grid = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState({ day: value || today });
  useEffect(() => {
    grid.current?.querySelector<HTMLElement>(`[data-day="${at.day}"]`)?.focus({ preventScroll: true });
  }, [at]);
  const move = (e: React.KeyboardEvent) => {
    const step = ARROW_DAYS[e.key];
    const from = (e.target as HTMLElement).dataset.day;
    if (!step || !from) return;
    e.preventDefault();
    const next = new Date(`${from}T00:00:00`);
    next.setDate(next.getDate() + step);
    setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
    setAt({ day: iso(next) });
  };
  // Tab stops at one day only, so Today and Clear date come right after it and not after the rest of the month.
  const shownDays = days.map(iso);
  const stop = shownDays.includes(at.day) ? at.day : iso(month);
  return (
    <Pop anchor={anchor} onClose={onClose} label={label} width={264}>
      <div className="flex items-center justify-between px-2 pt-1 pb-2">
        <button type="button" className="aw-pop__nav" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          ‹
        </button>
        <span className="text-ui font-medium text-ink">
          {month.toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
          })}
        </span>
        <button type="button" className="aw-pop__nav" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
          ›
        </button>
      </div>
      <div ref={grid} className="grid grid-cols-7 gap-0.5 px-2 text-center" onKeyDown={move}>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} className="py-1 text-tiny text-muted">
            {d}
          </span>
        ))}
        {days.map((d) => {
          const k = iso(d);
          return (
            <button
              key={k}
              type="button"
              data-day={k}
              tabIndex={k === stop ? 0 : -1}
              aria-label={d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
              onClick={() => onPick(k)}
              className={`aw-pop__day ${d.getMonth() === month.getMonth() ? "" : "is-out"} ${k === value ? "is-on" : ""} ${k === today ? "is-today" : ""}`}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between border-t border-rule-faint px-2 pt-2">
        <button type="button" className="aw-text-link text-note" onClick={() => onPick(today)}>
          Today
        </button>
        {clear ? (
          <button type="button" className="aw-text-link text-note text-neg" onClick={() => onPick(null)}>
            {clear}
          </button>
        ) : null}
      </div>
    </Pop>
  );
}

/** A field-like button that opens a pop-up below it, and closes it again on a second click. */
function PickerButton({
  label,
  className,
  disabled,
  title,
  popup,
  children,
  pop,
}: {
  label: string;
  className: string;
  disabled?: boolean;
  title?: string;
  popup: "listbox" | "dialog";
  children: React.ReactNode;
  pop: (anchor: DOMRect, close: () => void) => React.ReactNode;
}) {
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [closedAt, setClosedAt] = useState(0);
  const close = () => {
    setClosedAt(Date.now());
    setRect(null);
    btn?.focus();
  };
  // The click that closed it from outside should not open it again.
  const toggle = () => {
    if (rect || Date.now() - closedAt < 250) close();
    else if (btn) setRect(btn.getBoundingClientRect());
  };
  return (
    <>
      <button
        ref={setBtn}
        type="button"
        disabled={disabled}
        aria-haspopup={popup}
        aria-expanded={Boolean(rect)}
        aria-label={label}
        title={title}
        className={`aw-dropdown ${className}`}
        onClick={toggle}
        onKeyDown={(e) => {
          if (!rect && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            toggle();
          }
        }}
      >
        {children}
      </button>
      {rect ? pop(rect, close) : null}
    </>
  );
}

/**
 * A dropdown in Arrowsterr's style, in place of the browser's own. className styles the button like the
 * field it replaces. Options with an empty id work, like "None".
 */
export function Dropdown<V extends string | number>({
  value,
  options,
  onChange,
  label,
  className = "aw-dropdown--field",
  disabled,
  placeholder = "Choose",
  before,
}: {
  value: V;
  options: { id: V; label: string; tone?: string; icon?: React.ReactNode; sub?: string }[];
  onChange: (v: V) => void;
  label: string;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  /** A mark in front of the picked one, such as a person's picture. */
  before?: React.ReactNode;
}) {
  const current = options.find((o) => o.id === value);
  return (
    <PickerButton
      label={current ? `${label}: ${current.label}` : label}
      className={className}
      disabled={disabled}
      title={current ? [current.label, current.sub].filter(Boolean).join(" · ") : undefined}
      popup="listbox"
      pop={(anchor, close) => (
        <SelectPop
          anchor={anchor}
          label={label}
          options={options.map((o) => ({ id: String(o.id), label: o.label, tone: o.tone, icon: o.icon, sub: o.sub }))}
          value={String(value)}
          onPick={(id) => {
            const o = options.find((x) => String(x.id) === id);
            close();
            if (o && o.id !== value) onChange(o.id);
          }}
          onClose={close}
        />
      )}
    >
      {before}
      {current?.icon ? <OptIcon icon={current.icon} label={current.label} /> : null}
      <span className={`truncate ${current ? "" : "text-muted"} ${current?.icon ? "flex-1" : ""}`}>{current?.label ?? placeholder}</span>
      <Chevron className="aw-dropdown__chev" />
    </PickerButton>
  );
}

/** A date field in Arrowsterr's style, with its own month picker. value is YYYY-MM-DD or empty. */
export function DateField({
  value,
  onChange,
  label,
  className = "aw-dropdown--field",
  disabled,
  placeholder = "Pick a date",
  clearable = true,
}: {
  value: string;
  onChange: (v: string | null) => void;
  label: string;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  clearable?: boolean;
}) {
  const shown = value ? new Date(`${value}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  return (
    <PickerButton
      label={shown ? `${label}: ${shown}` : label}
      className={className}
      disabled={disabled}
      popup="dialog"
      pop={(anchor, close) => (
        <DatePop
          anchor={anchor}
          label={label}
          value={value}
          clear={clearable ? "Clear date" : null}
          onPick={(v) => {
            close();
            onChange(v);
          }}
          onClose={close}
        />
      )}
    >
      {shown || placeholder ? <span className={`truncate ${shown ? "" : "text-muted"}`}>{shown || placeholder}</span> : null}
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="aw-dropdown__chev">
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    </PickerButton>
  );
}
