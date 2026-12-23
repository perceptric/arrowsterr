"use client";

import { useState } from "react";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { post } from "../research/shared";
import { Button, ErrorNote, Field, Input, TextArea } from "../ui";
import { Wizard } from "../Wizard";
import { DocPicture } from "../WizardPictures";

// New draft: a keyword in, the whole article started (api/agentic-writer, action start). The keyword goes on the
// Content Plan like any other piece; the research, outline and draft run on their own, and the piece opens on its
// page while Zippie writes it.

/** The longest note the writer keeps (startBrief). */
const MAX_NOTE = 300;

export function NewDraft({ auth, siteId, canEdit, primary = false, onStarted }: { auth: RunAuth; siteId: string; canEdit: boolean; primary?: boolean; onStarted: (briefId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!canEdit) return null;
  const close = () => {
    if (busy) return;
    setOpen(false);
    setError("");
  };
  const start = async () => {
    if (!keyword.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const out = await post<{ briefId: string }>(auth, "/api/agentic-writer", { action: "start", siteId, keyword: keyword.trim(), note: note.trim() });
      setOpen(false);
      setKeyword("");
      setNote("");
      onStarted(out.briefId);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant={primary ? "primary" : "secondary"} size={primary ? "md" : "sm"} onClick={() => setOpen(true)}>
        New draft
      </Button>
      {open ? (
        <Wizard
          icon="pen"
          name="New draft"
          title="What should it rank for?"
          sub="Zippie reads Google's top pages and the AI answers for the keyword, then writes the whole article."
          stage={<DocPicture kicker={keyword.trim() ? "Keyword" : undefined} title={keyword.trim()} meta={note.trim() || undefined} />}
          onClose={close}
          footer={
            <Button type="submit" form="aw-new-draft" variant="primary" disabled={!keyword.trim() || busy}>
              {busy ? "Starting" : "Write"}
            </Button>
          }
        >
          <form
            id="aw-new-draft"
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            <Field label="Keyword" htmlFor="aw-draft-keyword">
              <Input id="aw-draft-keyword" autoFocus value={keyword} placeholder="best crm for startups" onChange={(e) => setKeyword(e.target.value)} />
            </Field>
            <Field label="Note (optional)" htmlFor="aw-draft-note">
              <TextArea id="aw-draft-note" rows={4} value={note} maxLength={MAX_NOTE} placeholder="What to cover, or who it's for" onChange={(e) => setNote(e.target.value)} />
            </Field>
          </form>
          {error ? <ErrorNote error={error} /> : null}
        </Wizard>
      ) : null}
    </>
  );
}
