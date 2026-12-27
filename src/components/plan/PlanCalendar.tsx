"use client";

// The Content plan's Calendar (docs/content-plan-rebuild.md, section 2): a month or a week with each piece on its day.
// Every piece has one (usePlanData). A piece's own page moves it, and the pace moves all that nobody has started.

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { shortDate } from "@/lib/contentPlan";
import { dayCells, dayLabel, gridDays, turnPage, type CalendarMode, type PlanPiece } from "@/lib/planView";
import { DAILY } from "@/lib/research";
import { useStash } from "@/lib/stash";
import { Dropdown, Pop, useAnchoredPop } from "../Pickers";
import { Button, IconButton, Seg } from "../ui";
import { AddBox } from "./AddPiece";
import { PlanIcon, StatusMark, Volume, wordOf } from "./parts";
import type { DayDrafts } from "./useDayDrafts";
import type { PlanData } from "./usePlanData";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MODES: [{ id: CalendarMode; label: string }, { id: CalendarMode; label: string }] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
];
const PACES = [1, 2, 3, 4, 5, DAILY].map((n) => ({ id: n, label: n === DAILY ? "Every day" : `${n} a week` }));
/** How many pieces a day of the month shows before "2 more". */
const DAY_PIECES = 3;
const ADD_WIDTH = 240;
/** How much of the day before today stays in sight on a phone, in pixels. */
const TODAY_ROOM = 24;

/** What the calendar has open. An empty day is today, whichever day that gets to be. */
type Place = { mode: CalendarMode; day: string };
const START: Place = { mode: "month", day: "" };

// Days are plain dates, so they're always written as UTC. Any other time zone could name the day before.
const written = (day: string, how: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { ...how, timeZone: "UTC" });
const monthDay = (day: string) => written(day, { month: "long", day: "numeric" });

export function PlanCalendar({
  data,
  pieces,
  brandId,
  canEdit,
  filtered,
  drafts,
  onAdd,
  onOpen,
}: {
  data: PlanData;
  /** The pieces that match the search and the picked cluster. */
  pieces: PlanPiece[];
  brandId: string;
  canEdit: boolean;
  /** A search or a cluster hides some pieces. */
  filtered: boolean;
  drafts: DayDrafts;
  onAdd: (text: string, day: string) => Promise<boolean>;
  onOpen: (id: string) => void;
}) {
  const { today } = data;
  const [place, setPlace] = useStash<Place>(`plan:${brandId}:calendar`, START);
  const [addDay, setAddDay] = useState("");
  const { anchor, toggle, close } = useAnchoredPop();
  /** The day's button that opened the add box. */
  const addAt = useRef<HTMLButtonElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  const { mode } = place;
  const cursor = place.day || today;
  const days = gridDays(cursor, mode);
  const cells = dayCells(days, pieces, cursor, today);
  const go = (next: Partial<Place>) => setPlace((p) => ({ ...p, ...next }));
  const turn = (by: 1 | -1) => {
    const day = turnPage(cursor, mode, by, today);
    go({ day: day === today ? "" : day });
  };

  const openWeek = (day: string) => {
    go({ mode: "week", day });
    // The button that was pressed goes with the month, so the keyboard carries on from the title.
    title.current?.focus({ preventScroll: true });
    addAt.current = null;
  };
  const openAdd = (e: MouseEvent<HTMLButtonElement>, day: string) => {
    // The second click of a double click on something else can land on a day. It adds nothing.
    if (e.detail > 1 && addAt.current !== e.currentTarget) return;
    addAt.current = e.currentTarget;
    setAddDay(day);
    toggle(e.currentTarget);
  };
  const closeAdd = useCallback(() => {
    close();
    addAt.current?.focus({ preventScroll: true });
  }, [close]);
  /** The day whose add box is open now, for an add that ends after another one opened. */
  const openDay = useRef("");
  useEffect(() => {
    openDay.current = anchor ? addDay : "";
  });
  // Opens at today, which on a phone can be off to the right.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const day = box?.querySelector("[aria-current=date]");
    if (box) box.scrollLeft = day ? box.scrollLeft + day.getBoundingClientRect().left - box.getBoundingClientRect().left - TODAY_ROOM : 0;
  }, [mode, cursor]);
  const addPieces = async (day: string) => {
    const done = await drafts.add(day, (text) => onAdd(text, day));
    if (done && openDay.current === day) closeAdd();
  };

  return (
    <>
      <section aria-label="Calendar" className="aw-frame min-w-0 overflow-hidden">
        <header className="flex flex-wrap items-center gap-1.5 border-b border-rule px-3 py-2">
          <h2 ref={title} tabIndex={-1} aria-live="polite" className="mr-auto text-lead font-semibold text-ink outline-none">
            {mode === "month" ? written(cursor, { month: "long", year: "numeric" }) : `${dayLabel(days[0], today)} to ${dayLabel(days.at(-1)!, today)}`}
          </h2>
          <IconButton label={mode === "month" ? "Previous month" : "Previous week"} onClick={() => turn(-1)}>
            <PlanIcon name="back" />
          </IconButton>
          <IconButton label={mode === "month" ? "Next month" : "Next week"} onClick={() => turn(1)}>
            <PlanIcon name="next" />
          </IconButton>
          {canEdit ? <Dropdown label="Pace" className="aw-dropdown--bare aw-dropdown--sm" value={data.pace} options={PACES} onChange={(n) => void data.setPace(n)} /> : null}
          <Seg label="Range" value={mode} options={MODES} onChange={(next) => go({ mode: next })} />
        </header>
        {/* On a phone the days are a list: in a month, only today and the days with a piece. A tablet scrolls them in this box. */}
        <div ref={scroller} className="overflow-x-auto">
          <div className={`aw-cal ${mode === "week" ? "aw-cal--week" : ""}`}>
            {WEEKDAYS.map((d) => (
              <span key={d} aria-hidden="true" className="border-b border-rule p-[7px] text-note text-muted max-md:hidden">
                {d}
              </span>
            ))}
            {cells.map((c) => {
              const shown = mode === "week" ? c.pieces : c.pieces.slice(0, DAY_PIECES);
              const more = c.pieces.length - shown.length;
              const number = (
                <>
                  <span className="max-md:hidden">{c.day.endsWith("-01") ? shortDate(c.day, c.day) : String(Number(c.day.slice(-2)))}</span>
                  <span className="md:hidden">{written(c.day, { weekday: "short", month: "short", day: "numeric" })}</span>
                </>
              );
              const numberClass = `aw-cal-day__n ${c.today ? "is-today" : ""}`;
              return (
                <div
                  key={c.day}
                  role="group"
                  aria-label={written(c.day, { weekday: "long", month: "long", day: "numeric" })}
                  aria-current={c.today ? "date" : undefined}
                  className={`aw-cal-day ${mode === "week" ? "aw-cal-day--week" : ""} ${c.out ? "is-out" : ""} ${c.pieces.length || c.today ? "" : "is-empty"} ${canEdit ? "can-add" : ""}`}
                >
                  {canEdit ? (
                    <button type="button" className={numberClass} aria-label={`Add a piece on ${monthDay(c.day)}`} aria-haspopup="dialog" onClick={(e) => openAdd(e, c.day)}>
                      {number}
                    </button>
                  ) : (
                    <span className={numberClass}>{number}</span>
                  )}
                  {shown.map((p) => (
                    <Dated key={p.id} piece={p} title={data.titleOf(p)} onOpen={() => onOpen(p.id)} />
                  ))}
                  {more ? (
                    <Button variant="ghost" size="sm" className="relative self-start px-1.5" aria-label={`${more} more on ${monthDay(c.day)}`} onClick={() => openWeek(c.day)}>
                      {more} more
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
          {mode === "month" && !cells.some((c) => c.pieces.length || c.today) ? <p className="px-3 py-6 text-center text-ui text-muted md:hidden">{filtered ? "No matches this month." : "Nothing planned this month."}</p> : null}
        </div>
      </section>
      {anchor ? (
        <Pop key={addDay} anchor={anchor} onClose={closeAdd} width={ADD_WIDTH} label={`Add a piece on ${monthDay(addDay)}`}>
          <AddBox
            className="border-0"
            text={drafts.text(addDay)}
            onText={(text) => drafts.type(addDay, text)}
            saving={drafts.sending(addDay)}
            onSubmit={() => void addPieces(addDay)}
            onClose={closeAdd}
            onCancel={() => {
              drafts.type(addDay, "");
              closeAdd();
            }}
          />
        </Pop>
      ) : null}
    </>
  );
}

function Title({ title, onOpen, hint = title, className = "" }: { title: string; onOpen: () => void; hint?: string; className?: string }) {
  return (
    // The second click of a double click can land here once cards have moved. It opens nothing.
    <button type="button" className={`aw-plan-card__title ${className}`} title={hint} onClick={(e) => e.detail <= 1 && onOpen()}>
      {title}
    </button>
  );
}

/** A piece on its day, with how many people search for it. */
function Dated({ piece: p, title, onOpen }: { piece: PlanPiece; title: string; onOpen: () => void }) {
  const word = p.needs === null ? p.shown : "needs_attention";
  return (
    <article className="aw-plan-card flex gap-1 px-1.5 pt-[5px] pb-1.5">
      <StatusMark word={word} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <Title title={title} onOpen={onOpen} hint={`${title}\n${p.needs ?? wordOf(word)}`} className="line-clamp-4 hyphens-auto text-note leading-4" />
        <Volume value={p.volume} />
      </div>
    </article>
  );
}
