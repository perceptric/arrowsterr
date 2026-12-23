"use client";

// The box for new pieces, on top of the Board's Planned column or on a day of the Calendar: one keyword a line.

import { useEffect, useRef, useState } from "react";
import { Button, TextArea } from "../ui";

/** The box grows with its lines up to this many, then scrolls. */
const MAX_ROWS = 8;

/** A box that holds its own words until it closes. */
export function AddPiece({ onAdd, onClose }: { onAdd: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    const added = await onAdd(text);
    setSaving(false);
    if (added) onClose();
  };
  return <AddBox text={text} onText={setText} saving={saving} onSubmit={() => void submit()} onClose={onClose} onCancel={onClose} />;
}

/** The box itself, for a caller that keeps the words. Escape closes it, and Cancel gives the words up too. */
export function AddBox({
  text,
  onText,
  saving,
  onSubmit,
  onClose,
  onCancel,
  className = "",
}: {
  text: string;
  onText: (text: string) => void;
  saving: boolean;
  onSubmit: () => void;
  onClose: () => void;
  onCancel: () => void;
  className?: string;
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
    </form>
  );
}
