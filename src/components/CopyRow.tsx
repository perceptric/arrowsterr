"use client";

import { useState } from "react";
import { Button, toast } from "./ui";

/** Whether something was copied a moment ago, and the way to copy it. */
export function useCopy(): [boolean, (value: string) => void] {
  const [done, setDone] = useState(false);
  const copy = (value: string) =>
    navigator.clipboard.writeText(value).then(
      () => {
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      },
      () => toast("That couldn't be copied. Select it and copy it by hand.", "error"),
    );
  return [done, (value) => void copy(value)];
}

/** Copy a value, with a short "Copied" on the button. A value of several lines sits in a box above it. */
export function CopyRow({ value, label }: { value: string; label: string }) {
  const [done, copy] = useCopy();
  const button = (
    <Button size="sm" className="shrink-0" aria-label={`Copy ${label}`} onClick={() => copy(value)}>
      {done ? "Copied" : "Copy"}
    </Button>
  );
  if (value.includes("\n"))
    return (
      <span className="flex flex-col items-start gap-2">
        <pre aria-label={label} className="max-w-full overflow-x-auto rounded-aw-sm border border-rule bg-surface-2 p-2 text-note text-ink">
          {value}
        </pre>
        {button}
      </span>
    );
  return (
    <span className="flex items-center gap-2">
      <code aria-label={label} className="min-w-0 flex-1 truncate rounded-aw-sm border border-rule bg-surface-2 text-ink">
        {value}
      </code>
      {button}
    </span>
  );
}
