"use client";

// A cluster's brief or a piece's notes: a box that saves when the person leaves it or the page. If someone else changed
// the text since these words were started, nothing saves by itself and the person picks which to keep.

import { useId, useRef } from "react";
import { storedText, type Kept } from "@/lib/keptText";
import { useStash } from "@/lib/stash";
import { Button, TextArea } from "../ui";
import type { useKeptText } from "./useKeptText";

const TEXT_MAX = 20_000;

/** How each text is spoken of: "the brief" is one thing and "the notes" are several. */
const SAID = {
  brief: { changed: "The brief changed to this since:", emptied: "The brief was emptied since.", keep: "Keep this one", keepEmpty: "Keep it empty" },
  notes: { changed: "The notes changed to this since:", emptied: "The notes were emptied since.", keep: "Keep these", keepEmpty: "Keep them empty" },
};

type Props = { label: string; kept: ReturnType<typeof useKeptText>; noun: keyof typeof SAID; canEdit: boolean; placeholder: string; /** The text of the page itself: no label over it and no fill. */ page?: boolean };

export function KeptBox({ label, kept, noun, canEdit, placeholder, page = false }: Props) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const said = SAID[noun];
  const pick = (choose: () => void) => () => {
    choose();
    box.current?.focus();
  };
  return (
    <section className="flex flex-col gap-2">
      <label htmlFor={id} className={page ? "sr-only" : "aw-label"}>
        {label}
      </label>
      <TextArea ref={box} id={id} className={page ? "aw-bare aw-piece-notes" : undefined} rows={4} maxLength={TEXT_MAX} disabled={!canEdit} placeholder={placeholder} value={kept.text} onChange={(e) => kept.type(e.target.value)} onBlur={() => void kept.leave()} />
      {kept.state === "changed" ? (
        <div className="flex flex-col items-start gap-2">
          <p role="status">Your words aren&apos;t saved. {kept.saved ? said.changed : said.emptied}</p>
          {kept.saved ? <p className="aw-plan-theirs">{kept.saved}</p> : null}
          {canEdit ? (
            <div className="flex gap-2">
              <Button size="sm" onClick={pick(kept.pickMine)}>
                Save mine
              </Button>
              <Button size="sm" onClick={pick(kept.drop)}>
                {kept.saved ? said.keep : said.keepEmpty}
              </Button>
            </div>
          ) : null}
        </div>
      ) : kept.refused ? (
        <div className="flex items-center gap-2">
          <p role="status">Your words aren&apos;t saved yet.</p>
          {canEdit ? (
            <Button size="sm" onClick={() => void kept.leave()}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Words typed for a cluster or piece that has gone, so they can still be copied. */
export function UnsavedText({ textKey, label }: { textKey: string; label: string }) {
  const [kept] = useStash<Kept | null>(textKey, null);
  if (!kept || !storedText(kept.text)) return null;
  return (
    <label className="flex flex-col gap-2">
      <span className="aw-label">{label}</span>
      <TextArea rows={4} readOnly value={kept.text} />
    </label>
  );
}
