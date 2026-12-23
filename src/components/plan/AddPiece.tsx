"use client";

// The box for new pieces, on top of the Board's Planned column or on a day of the Calendar: one keyword a line.

import { useState } from "react";
import { Button, TextArea } from "../ui";

/** The box grows with its lines up to this many, then scrolls. */
const MAX_ROWS = 8;

export function AddPiece({ onAdd, onClose, className = "" }: { onAdd: (text: string) => Promise<boolean>; onClose: () => void; className?: string }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    const added = await onAdd(text);
    setSaving(false);
    if (added) onClose();
  };
  return (
    <form
      className={`aw-plan-add ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextArea
        autoFocus
        className="resize-none"
        aria-label="Keywords, one a line"
        placeholder="Type a keyword"
        rows={Math.min(MAX_ROWS, text.split("\n").length)}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          // Enter adds, as in any one-line box. Shift and Enter starts another keyword.
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void submit();
        }}
      />
      <span className="flex gap-1.5">
        <Button type="submit" size="sm" disabled={saving || !text.trim()}>
          {saving ? "Adding" : "Add"}
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
      </span>
    </form>
  );
}
