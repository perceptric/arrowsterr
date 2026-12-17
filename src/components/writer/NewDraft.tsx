"use client";

import { useState } from "react";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { Modal } from "../reports/Dialog";
import { post } from "../research/shared";
import { Button, ErrorNote } from "../ui";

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
        <Modal title="New draft" onClose={close} width="max-w-md">
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink">Keyword</span>
              <input autoFocus className="aw-input" value={keyword} placeholder="best crm for startups" onChange={(e) => setKeyword(e.target.value)} />
              <span className="text-[12px] text-muted">Zippie reads Google&apos;s top pages and the AI answers for it, then writes the whole article.</span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink">Note</span>
              <textarea className="aw-input min-h-20 py-2" value={note} maxLength={MAX_NOTE} placeholder="Optional. What to cover, or who it's for." onChange={(e) => setNote(e.target.value)} />
            </label>
            {error ? <ErrorNote error={error} /> : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={!keyword.trim() || busy}>
                {busy ? "Starting" : "Write"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
