"use client";

// Small pieces the Content plan's views and side panel share: avatars, the status tag, a card's numbers and the pickers.

import { STATUSES, PRIORITIES, ZIPPIE, assigneeKey, initials, statusInfo, type PlanItem, type Priority, type TaskStatus } from "@/lib/contentPlan";
import { NEEDS_ATTENTION, PIECE_STATUSES, type PlanWord } from "@/lib/piece";
import { dayLabel, volumeLevel, type PlanPiece } from "@/lib/planView";
import { Dropdown } from "../Pickers";
import { Button, Tag, type TagTone } from "../ui";
import { Zippie } from "../Zippie";

export type Person = { id: string; name: string };
export type People = { list: Person[]; name: (id: string | null) => string };

/** Avatar sizes in pixels. */
const AV_XS = 20;
const AV_SM = 26;

/** A round avatar: two letters for a teammate, Zippie himself for Zippie, a dashed ring for nobody. */
export function Avatar({ id, people, size = "xs" }: { id: string; people: People; size?: "xs" | "sm" }) {
  if (id === ZIPPIE)
    return (
      <span className={`aw-plan-av aw-plan-av--${size} aw-plan-av--zippie`} title="Zippie" aria-label="Zippie">
        <Zippie size={size === "sm" ? AV_SM : AV_XS} />
      </span>
    );
  if (!id) return <span className={`aw-plan-av aw-plan-av--${size} aw-plan-av--none`} title="Nobody" aria-label="Nobody" />;
  const name = people.name(id);
  return (
    <span className={`aw-plan-av aw-plan-av--${size}`} title={name} aria-label={name}>
      {initials(name)}
    </span>
  );
}

export function StatusTag({ status }: { status: TaskStatus }) {
  const s = statusInfo(status);
  return (
    <Tag tone={s.tone} className="aw-plan-status">
      <span className={`aw-plan-dot aw-plan-dot--${status}`} aria-hidden="true" />
      {s.label}
    </Tag>
  );
}

/** Each status's color, and what its round mark holds: a dashed ring fills up as the piece moves on. */
const WORDS: Record<PlanWord, { tone: TagTone; fill?: string; line?: string }> = {
  planned: { tone: "muted" },
  writing: { tone: "warn", fill: "M8 4.5a3.5 3.5 0 0 1 0 7z" },
  ready: { tone: "brand", fill: "M8 4.5a3.5 3.5 0 1 1-3.5 3.5H8z" },
  published: { tone: "pos", line: "M5.2 8.2l2 2 3.7-4" },
  needs_attention: { tone: "neg", line: "M8 4.7v3.8M8 11.2v.01" },
};

/** The word a person reads for a status. */
export const wordOf = (word: PlanWord) => PIECE_STATUSES.find((s) => s.id === word)?.label ?? NEEDS_ATTENTION;

function Mark({ word, className = "" }: { word: PlanWord; className?: string }) {
  const { fill, line } = WORDS[word];
  return (
    <svg className={`aw-plan-mark ${className}`} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" fill={line ? "currentColor" : "none"} strokeDasharray={word === "planned" ? "3 2.6" : undefined} />
      {fill ? <path d={fill} fill="currentColor" stroke="none" /> : null}
      {line ? <path className="aw-plan-mark__line" d={line} /> : null}
    </svg>
  );
}

/** A status as its mark and its word. */
export const StatusWord = ({ word }: { word: PlanWord }) => (
  <Tag tone={WORDS[word].tone}>
    <Mark word={word} />
    {wordOf(word)}
  </Tag>
);

const MARK_COLORS: Record<PlanWord, string> = { planned: "text-muted", writing: "text-warn", ready: "text-brand", published: "text-pos", needs_attention: "text-neg" };

/** A status as its mark alone, where there's no room to see the word. It's still read aloud. */
export const StatusMark = ({ word }: { word: PlanWord }) => (
  <span className={`flex h-4 flex-none items-center ${MARK_COLORS[word]}`}>
    <Mark word={word} className="size-3.5" />
    <span className="sr-only">{wordOf(word)}</span>
  </span>
);

export const StatusPill = ({ piece }: { piece: Pick<PlanPiece, "shown" | "needs"> }) => <StatusWord word={piece.needs === null ? piece.shown : "needs_attention"} />;

/** What Cover needs of a piece. */
export const coverItem = (p: Pick<PlanPiece, "id" | "cover" | "cluster_id">) => ({ id: p.id, cover: p.cover, cluster_id: p.cluster_id ?? null });

/** Who has the piece. Nothing when nobody does. */
export function OwnerMark({ piece, people }: { piece: Pick<PlanPiece, "assignee_id" | "assigned_zippie">; people: People }) {
  const id = assigneeKey(piece);
  return id ? <Avatar id={id} people={people} /> : null;
}

const VOLUME_BARS = [4, 7, 9, 12];

/** Monthly searches, as a small meter and the number. Nothing when there's no number. */
export function Volume({ value }: { value: number | null }) {
  if (value === null) return null;
  const n = value.toLocaleString("en-US");
  const level = volumeLevel(value);
  return (
    <span className="aw-plan-meta" title={`${n} searches a month`}>
      <span className="aw-plan-signal" aria-hidden="true">
        {VOLUME_BARS.map((height, i) => (
          <i key={height} className={i < level ? "is-on" : ""} style={{ height }} />
        ))}
      </span>
      {n}
      <span className="sr-only"> searches a month</span>
    </span>
  );
}

/** A day, in red once it's late. Nothing when there's no date. */
export function Due({ date, today, late }: { date: string | null; today: string; late: boolean }) {
  if (!date) return null;
  return (
    <span className={`aw-plan-meta ${late ? "is-late" : ""}`} title={late ? "Late" : undefined}>
      <PlanIcon name="calendar" />
      {late ? <span className="sr-only">Late, </span> : null}
      {dayLabel(date, today)}
    </span>
  );
}

/** The button for a piece's next step, in red when the piece needs attention. */
export function NextStep({ piece: p, onAct, className = "" }: { piece: PlanPiece; onAct: () => void; className?: string }) {
  if (!p.next) return null;
  return (
    <Button size="sm" className={`${className} ${p.needs === null ? "" : "text-neg"}`} title={p.needs ?? undefined} aria-label={`${p.next.label}: ${p.keyword}`} onClick={onAct}>
      {p.next.label}
    </Button>
  );
}

const RING_LENGTH = 100;

/** How much of a cluster is live, as a ring in its color. */
export function Ring({ share, tone }: { share: number; tone: number }) {
  return (
    <svg className={`aw-plan-ring aw-tone--${tone}`} viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" />
      {share ? <circle className="aw-plan-ring__live" cx="10" cy="10" r="7.5" pathLength={RING_LENGTH} strokeDasharray={`${share * RING_LENGTH} ${RING_LENGTH}`} transform="rotate(-90 10 10)" /> : null}
    </svg>
  );
}

/** A draft's progress: one bar for each section, the one being written lighter, or red where the draft stopped. */
export function Sections({ total, done, stopped, className = "" }: { total: number; done: number; stopped: boolean; className?: string }) {
  const now = stopped ? "is-stopped" : "is-now";
  const at = Math.min(done + 1, total);
  return (
    <span className={`aw-plan-sections ${className}`} role="img" aria-label={stopped ? `Stopped at part ${at} of ${total}` : `Writing part ${at} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < done ? "is-done" : i === done ? now : ""} />
      ))}
    </span>
  );
}

/** The note after a change that can be taken back. */
export function UndoBar({ text, onUndo }: { text: string; onUndo: () => void }) {
  return (
    <div className="aw-undo" role="status">
      {text}
      <button type="button" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

const STATUS_OPTIONS = STATUSES.map((s) => ({ id: s.id, label: s.label }));
export function StatusPicker({ value, onChange, disabled, bare }: { value: TaskStatus; onChange: (v: TaskStatus) => void; disabled?: boolean; bare?: boolean }) {
  return <Dropdown label="Status" value={value} options={STATUS_OPTIONS} onChange={onChange} disabled={disabled} className={bare ? "aw-dropdown--bare aw-dropdown--sm" : "aw-dropdown--field"} />;
}

/** Who has the piece: nobody, Zippie, or a teammate. */
export function AssigneePicker({ item, people, onChange, disabled, bare }: { item: PlanItem; people: People; onChange: (id: string) => void; disabled?: boolean; bare?: boolean }) {
  const options = [{ id: "", label: "Nobody" }, { id: ZIPPIE, label: "Zippie" }, ...people.list.map((p) => ({ id: p.id, label: p.name }))];
  return <Dropdown label="Assignee" value={assigneeKey(item)} options={options} onChange={onChange} disabled={disabled} className={bare ? "aw-dropdown--bare aw-dropdown--sm" : "aw-dropdown--field"} />;
}

export function PersonPicker({ label, value, people, onChange, disabled }: { label: string; value: string | null; people: People; onChange: (id: string | null) => void; disabled?: boolean }) {
  const options = [{ id: "", label: "Nobody" }, ...people.list.map((p) => ({ id: p.id, label: p.name }))];
  return <Dropdown label={label} value={value ?? ""} options={options} onChange={(v) => onChange(v || null)} disabled={disabled} />;
}

const PRIORITY_OPTIONS: { id: Priority | ""; label: string }[] = [{ id: "", label: "None" }, ...PRIORITIES];
export function PriorityPicker({ value, onChange, disabled }: { value: Priority | null; onChange: (v: Priority | null) => void; disabled?: boolean }) {
  return <Dropdown label="Priority" value={value ?? ""} options={PRIORITY_OPTIONS} onChange={(v) => onChange(v || null)} disabled={disabled} />;
}

const PRIORITY_TONE: Record<Priority, "neg" | "warn" | "muted"> = { high: "neg", medium: "warn", low: "muted" };
export const PriorityTag = ({ value }: { value: Priority | null }) => (value ? <Tag tone={PRIORITY_TONE[value]}>{PRIORITIES.find((p) => p.id === value)?.label}</Tag> : null);

/** A small line icon for the Content plan's tabs and buttons, drawn on a 24 × 24 grid. */
const PATHS = {
  board: "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  table: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14",
  timeline: "M4 7h9M8 12h10M6 17h7",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  drafts: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  back: "M15 6l-6 6 6 6",
  next: "M9 6l6 6-6 6",
  spark: "M12 3c.6 4.6 1.9 5.9 6.5 6.5-4.6.6-5.9 1.9-6.5 6.5-.6-4.6-1.9-5.9-6.5-6.5C10.1 8.9 11.4 7.6 12 3Z",
  close: "M6 6l12 12M18 6L6 18",
  more: "M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  comment: "M5 5h14v10H9l-4 4z",
  layers: "M12 4l8 4.5-8 4.5-8-4.5zM4 12.5l8 4.5 8-4.5M4 16.5l8 4.5 8-4.5",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4",
} as const;
export type PlanIconName = keyof typeof PATHS;
export function PlanIcon({ name }: { name: PlanIconName }) {
  return (
    <svg className="aw-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
