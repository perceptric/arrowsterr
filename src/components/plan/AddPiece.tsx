"use client";

// The box for new pieces, on top of the Board's Planned column or on a day of the Calendar: one keyword a line.

import { useEffect, useRef, type ReactNode } from "react";
import { Button, TextArea } from "../ui";

/** The box grows with its lines up to this many, then scrolls. */
const MAX_ROWS = 8;

/** The box. Its caller keeps the words: Escape closes it, and Cancel gives them up too. `more` is other ways to add. */
export function AddBox({
  text,
  onText,
  saving,
  onSubmit,
  onClose,
  onCancel,
  className = "",
  more,
}: {
  text: string;
  onText: (text: string) => void;
  saving: boolean;
  onSubmit: () => void;
  onClose: () => void;
  onCancel: () => void;
  className?: string;
  more?: ReactNode;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // Words kept from before open with the cursor after them.
  useEffect(() => box.current?.setSelectionRange(box.current.value.length, box.current.value.length), []);
  return (
    <form
      className={`aw-plan-add ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <TextArea
        ref={box}
        autoFocus
        className="resize-none"
        aria-label="Keywords, one a line"
        placeholder="Type a keyword"
        rows={Math.min(MAX_ROWS, text.split("\n").length)}
        value={text}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          // Enter adds, as in any one-line box. Shift and Enter starts another keyword.
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onSubmit();
        }}
      />
      <span className="flex gap-1.5">
        <Button type="submit" size="sm" disabled={saving || !text.trim()}>
          {saving ? "Adding" : "Add"}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </span>
      {more}
    </form>
  );
}
