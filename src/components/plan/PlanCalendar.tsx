"use client";

// The Content plan's Calendar (docs/content-plan-rebuild.md, section 2): a month or a week with each piece on its day, and
// the pieces with no date beside it. Drag a piece to a day to date it, or let Auto-schedule date them all.

import { useCallback, useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { addDays, shortDate } from "@/lib/contentPlan";
import { autoDates, dayCells, dayLabel, gridDays, turnPage, type CalendarMode, type PlanPiece } from "@/lib/planView";
import { useStash } from "@/lib/stash";
import { DateField, Dropdown, Pop, useAnchoredPop } from "../Pickers";
import { Button, IconButton, Seg } from "../ui";
import { AddBox } from "./AddPiece";
import { NextStep, OwnerMark, PlanIcon, StatusMark, StatusPill, Volume, wordOf } from "./parts";
import type { DayDrafts } from "./useDayDrafts";
import type { PlanData } from "./usePlanData";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MODES: [{ id: CalendarMode; label: string }, { id: CalendarMode; label: string }] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
];
const PACES = [1, 2, 3].map((n) => ({ id: n, label: `${n} a week` }));
/** How many pieces a day of the month shows before "2 more". */
const DAY_PIECES = 3;
const ADD_WIDTH = 240;
/** How much of the day before today stays in sight on a phone, in pixels. */
const TODAY_ROOM = 24;
/** How many pieces with no date show before "Show more". */
const NO_DATE_PAGE = 30;

/** What the calendar has open. An empty day is today, whichever day that gets to be. */
type Place = { mode: CalendarMode; day: string; pace: number };
const START: Place = { mode: "month", day: "", pace: 2 };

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
  const [dragId, setDragId] = useState<string | null>(null);
  /** The day a piece is held over, "" for No date. */
  const [over, setOver] = useState<string | null>(null);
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

  const dragged = canEdit && dragId ? pieces.find((p) => p.id === dragId && p.shown !== "published") : undefined;
  const endDrag = () => {
    setDragId(null);
    setOver(null);
  };
  /** Makes a day take a piece, or No date, which is "". */
  const target = (day: string) => {
    const take = (e: DragEvent) => {
      if (!dragged) return;
      e.preventDefault();
      setOver(day);
    };
    return {
      onDragEnter: take,
      onDragOver: take,
      onDragLeave: (e: DragEvent) => {
        // The next day is entered before this one is left, and may be lit already.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((now) => (now === day ? null : now));
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        if (dragged) void data.setDates([{ id: dragged.id, due_date: day || null }]);
        endDrag();
      },
    };
  };
  const source = (p: PlanPiece): Source => ({
    draggable: canEdit && p.shown !== "published",
    dragging: dragId === p.id,
    onDragStart: () => setDragId(p.id),
    onDragEnd: endDrag,
  });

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
    <div className="flex flex-wrap items-start gap-4">
      <section aria-label="Calendar" className="aw-frame min-w-0 flex-[999_1_560px] overflow-hidden">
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
                  className={`aw-cal-day ${mode === "week" ? "aw-cal-day--week" : ""} ${c.out ? "is-out" : ""} ${c.pieces.length || c.today ? "" : "is-empty"} ${canEdit ? "can-add" : ""} ${over === c.day ? "is-over" : ""}`}
                  {...target(c.day)}
                >
                  {canEdit ? (
                    <button type="button" className={numberClass} aria-label={`Add a piece on ${monthDay(c.day)}`} aria-haspopup="dialog" onClick={(e) => openAdd(e, c.day)}>
                      {number}
                    </button>
                  ) : (
                    <span className={numberClass}>{number}</span>
                  )}
                  {shown.map((p) => (
                    <Dated key={p.id} piece={p} title={data.titleOf(p)} source={source(p)} onOpen={() => onOpen(p.id)} />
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
      <NoDate data={data} pieces={pieces} canEdit={canEdit} filtered={filtered} pace={place.pace} onPace={(pace) => go({ pace })} over={over === ""} target={target("")} source={source} onOpen={onOpen} />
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
    </div>
  );
}

type Source = { draggable: boolean; dragging: boolean; onDragStart: () => void; onDragEnd: () => void };

/** A card that can be dragged to a day. Its title is a button that covers the whole card. */
function DragCard({ piece: p, source, className, children }: { piece: PlanPiece; source: Source; className: string; children: ReactNode }) {
  return (
    <article
      className={`aw-plan-card ${className} ${source.dragging ? "is-dragging" : ""}`}
      draggable={source.draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", p.id);
        e.dataTransfer.effectAllowed = "move";
        source.onDragStart();
      }}
      onDragEnd={source.onDragEnd}
    >
      {children}
    </article>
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

/** A piece on its day. */
function Dated({ piece: p, title, source, onOpen }: { piece: PlanPiece; title: string; source: Source; onOpen: () => void }) {
  const word = p.needs === null ? p.shown : "needs_attention";
  return (
    <DragCard piece={p} source={source} className="">
      <div className="flex gap-1 px-1.5 pt-[5px] pb-1.5">
        <StatusMark word={word} />
        <Title title={title} onOpen={onOpen} hint={`${title}\n${p.needs ?? wordOf(word)}`} className="line-clamp-4 text-note leading-4" />
      </div>
    </DragCard>
  );
}

/** The pieces with no date, and the way to date them all. Dropping a piece here takes its date away. */
function NoDate({
  data,
  pieces,
  canEdit,
  filtered,
  pace,
  onPace,
  over,
  target,
  source,
  onOpen,
}: {
  data: PlanData;
  pieces: PlanPiece[];
  canEdit: boolean;
  filtered: boolean;
  pace: number;
  onPace: (pace: number) => void;
  over: boolean;
  target: object;
  source: (p: PlanPiece) => Source;
  onOpen: (id: string) => void;
}) {
  const [limit, setLimit] = useState(NO_DATE_PAGE);
  const scheduling = useRef(false);
  const undated = pieces.filter((p) => !p.due_date && p.shown !== "published");
  const schedule = async () => {
    if (scheduling.current) return;
    scheduling.current = true;
    try {
      // Every dated piece holds its day, also one that a search hides.
      const taken = (data.pieces ?? []).flatMap((p) => p.due_date ?? []);
      await data.setDates(autoDates(undated, taken, addDays(data.today, 1), pace));
    } finally {
      scheduling.current = false;
    }
  };
  return (
    <aside aria-label="No date" className={`aw-plan-col flex-[1_1_270px] ${over ? "is-over" : ""}`} {...target}>
      <header className="flex min-h-[34px] items-center gap-2 pl-0.5">
        <h2 className="text-lead font-semibold text-ink">No date</h2>
        <span className="aw-num mr-auto text-muted">{undated.length}</span>
        {canEdit && undated.length ? <Dropdown label="Pieces a week" className="aw-dropdown--bare aw-dropdown--sm" value={pace} options={PACES} onChange={onPace} /> : null}
      </header>
      {undated.slice(0, limit).map((p) => {
        // A status takes the bottom line, so its next step gets a line of its own.
        const pill = p.shown !== "planned" || p.needs !== null;
        return (
          <DragCard key={p.id} piece={p} source={source(p)} className="aw-plan-card--row">
            <div className="aw-plan-card__body">
              <Title title={data.titleOf(p)} onOpen={() => onOpen(p.id)} />
              <span className="aw-plan-card__foot">
                <Volume value={p.volume} />
                {pill ? <StatusPill piece={p} /> : null}
                <span className="aw-plan-card__end">
                  <OwnerMark piece={p} people={data.people} />
                </span>
              </span>
              {canEdit ? (
                <span className={`flex items-center gap-1.5 ${pill ? "" : "aw-plan-card__hover"}`}>
                  <DateField label={`Set a date for ${p.keyword}`} className="aw-dropdown--bar aw-plan-card__act" value="" placeholder="" clearable={false} onChange={(day) => day && void data.setDates([{ id: p.id, due_date: day }])} />
                  <NextStep piece={p} className="aw-plan-card__act" onAct={() => void data.act(p)} />
                </span>
              ) : null}
            </div>
          </DragCard>
        );
      })}
      {undated.length ? null : <p className="py-4 text-center text-note text-muted">{filtered ? "No matches" : "Every piece has a date"}</p>}
      {undated.length > limit ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setLimit(limit + NO_DATE_PAGE)}>
          Show more
        </Button>
      ) : null}
      {canEdit && undated.length ? (
        <Button onClick={() => void schedule()}>
          <PlanIcon name="spark" />
          {filtered ? `Auto-schedule ${undated.length}` : "Auto-schedule"}
        </Button>
      ) : null}
    </aside>
  );
}
