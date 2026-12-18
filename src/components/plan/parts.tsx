"use client";

// Small pieces the Content plan's views and side panel share: avatars, the status tag and the pickers.

import { STATUSES, PRIORITIES, ZIPPIE, assigneeKey, initials, statusInfo, type PlanItem, type Priority, type TaskStatus } from "@/lib/contentPlan";
import { Dropdown } from "../Pickers";
import { Tag } from "../ui";
import { Zippie } from "../Zippie";

export type Person = { id: string; name: string };
export type People = { list: Person[]; name: (id: string | null) => string };

/** Avatar sizes in pixels, as in .aw-plan-av--xs and --sm. */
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
  table: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14",
  timeline: "M4 7h9M8 12h10M6 17h7",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  drafts: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  plus: "M12 5v14M5 12h14",
  back: "M15 6l-6 6 6 6",
  comment: "M5 5h14v10H9l-4 4z",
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
