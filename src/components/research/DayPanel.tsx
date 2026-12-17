"use client";

import { EmptyNote } from "../Drawing";
import { useState } from "react";
import type { CalendarItem } from "@/lib/db";
import type { Stage } from "@/lib/research";
import { STATUSES } from "./shared";
import { STAGE_COLORS } from "./shared";
import { Button } from "@/components/ui";

export type NewPiece = {
  keyword: string;
  stage?: Stage | null;
  notes?: string | null;
  volume?: number | null;
  kd?: number | null;
  intent?: string | null;
  action?: "new" | "update";
  url?: string | null;
};

/** One day of the editorial calendar: what is planned, each with its Write button, and a box to add a keyword to it. */
export function DayPanel({
  items,
  canEdit,
  onOpen,
  onAdd,
  writeCell,
}: {
  items: CalendarItem[];
  canEdit: boolean;
  onOpen: (id: string) => void;
  onAdd: (p: NewPiece) => void;
  /** The piece's Write button (docs/agentic-writing.md). */
  writeCell?: (item: CalendarItem) => React.ReactNode;
}) {
  const [draft, setDraft] = useState("");

  return (
    <div className="max-w-2xl">
      <section className="flex flex-col gap-3 p-1">
        <h3 className="aw-h4">Content</h3>
        <ul className="flex flex-col gap-2">
          {items.map((i) => (
            <li key={i.id} className="aw-frame flex items-center gap-2 border-l-4! pr-3" style={{ borderLeftColor: i.stage ? STAGE_COLORS[i.stage] : "var(--faint)" }}>
              <button type="button" onClick={() => onOpen(i.id)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left hover:bg-brand-pale/60">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[15px] font-medium text-ink">{i.keyword}</span>
                  <span className="text-[12px] text-muted">
                    {STATUSES.find((s) => s.id === i.status)?.label}
                    {i.volume ? ` · ${i.volume.toLocaleString()}/mo` : ""}
                  </span>
                </span>
                <span className="text-muted" aria-hidden="true">
                  ›
                </span>
              </button>
              {writeCell ? writeCell(i) : null}
            </li>
          ))}
          {!items.length ? (
            <li>
              <EmptyNote drawing="calendar">Nothing planned this day.</EmptyNote>
            </li>
          ) : null}
        </ul>
        {canEdit ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = draft.trim().replace(/\s+/g, " ");
              if (v) onAdd({ keyword: v });
              setDraft("");
            }}
          >
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a keyword" aria-label="Add content" className="aw-input h-11! flex-1 py-0!" />
            <Button type="submit" variant="primary" className="h-11! py-0!" disabled={!draft.trim()}>
              Add
            </Button>
          </form>
        ) : null}
      </section>

    </div>
  );
}
