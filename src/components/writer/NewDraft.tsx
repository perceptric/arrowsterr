"use client";

import { useState } from "react";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { Modal } from "../reports/Dialog";
import { post } from "../research/shared";
import { ErrorNote } from "../ui";

// New draft: a keyword in, the research and outline started (api/agentic-writer, action start). The keyword goes on
// the Content Plan like any other piece, and the piece opens on its own page while the outline is written.

/** The longest note the writer keeps (startBrief). */
const MAX_NOTE = 300;

export function NewDraft({ auth, siteId, canEdit, onStarted }: { auth: RunAuth; siteId: string; canEdit: boolean; onStarted: (briefId: string) => void }) {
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
      <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" onClick={() => setOpen(true)}>
        New draft
      </button>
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
              <span className="text-[12px] text-muted">The writer reads Google&apos;s top pages and the AI answers for it, then drafts the outline.</span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink">Note for the writer</span>
              <textarea className="aw-input min-h-20 py-2" value={note} maxLength={MAX_NOTE} placeholder="Optional. What to cover, or who it's for." onChange={(e) => setNote(e.target.value)} />
            </label>
            {error ? <ErrorNote error={error} /> : null}
            <div className="flex justify-end gap-2">
              <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button type="submit" className="aw-btn aw-btn--primary aw-btn--sm" disabled={!keyword.trim() || busy}>
                {busy ? "Starting..." : "Write outline"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
