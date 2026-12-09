"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Brand, Site } from "@/lib/db";
import { siteForBrand } from "@/lib/db";
import type { RunAuth } from "@/lib/runner";
import { putStash } from "@/lib/stash";
import type { FullBrief, FullDraft } from "@/lib/writerLibrary";
import { statusLabel } from "@/lib/writerLibrary";
import { useStash } from "@/lib/stash";
import { Confirm, Modal } from "../reports/Dialog";
import { post } from "../research/shared";
import { errorText } from "@/lib/errors";
import { sourceTag } from "@/lib/draftSource";
import { ErrorNote } from "../ui";

// Pieces the Library shares.

const TAG: Record<string, string> = { generating: "aw-status--warn", ready: "aw-status--pending", approved: "aw-status--ranked", failed: "aw-status--missed" };

/** A brief's or draft's state as a square tag. */
/** Where an imported draft came from, linked to the original when there is one. Drafts made here show nothing. */
export function SourceTag({ source, url }: { source: string | null | undefined; url?: string | null }) {
  const label = sourceTag(source);
  if (!label) return null;
  return url ? (
    <a className="aw-tag hover:text-ink" href={url} target="_blank" rel="noopener noreferrer" title="Open the original">
      {label} ↗
    </a>
  ) : (
    <span className="aw-tag">{label}</span>
  );
}

export function StateTag({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-muted">–</span>;
  return <span className={`aw-status ${TAG[status] ?? "aw-status--pending"}`}>{statusLabel(status)}</span>;
}

/** The website behind a brand, as Content finds it. undefined while loading, null when there is none. */
export function useBrandSite(sb: SupabaseClient, brand: Brand, canEdit: boolean) {
  const [site, setSite] = useStash<Site | null | undefined>(`site:${brand.id}`, undefined);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    siteForBrand(sb, brand, canEdit)
      .then((s) => live && setSite(s))
      .catch((e) => {
        if (!live) return;
        setError(errorText(e));
        setSite(null);
      });
    return () => {
      live = false;
    };
  }, [sb, brand, canEdit, setSite]);
  return { site, error };
}

const WIDE = "(min-width: 1100px)";
/** True on screens wide enough to show a panel beside the page (the Drafts outline and article screens). */
export function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/** Run fn every ms while on is true. */
export function usePoll(on: boolean, ms: number, fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [on, ms]);
}

export const libraryKey = (brandId: string) => `library:${brandId}:open`;
/**
 * What Drafts has open: one piece by its outline's id (its outline, progress or article, as it moves on), or a doc on
 * its own (an article started in the grid).
 */
export type LibraryOpen = { kind: "piece" | "doc"; id: string } | null;

/** Go to Drafts with one piece or doc open. */
export function openInLibrary(brandId: string, open: LibraryOpen) {
  putStash(libraryKey(brandId), open);
  window.history.pushState(null, "", `/drafts${window.location.search}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Where an outline stands while it's written: the research, then the outline. */
export function BriefProgress({ step }: { step: string }) {
  const writing = step !== "research";
  return (
    <Steps
      steps={[
        { label: "Reading Google's top pages, AI answers and what people search", note: "", done: writing, on: !writing },
        { label: "Writing the outline", note: "", done: false, on: writing },
      ]}
    />
  );
}

/** Where a draft stands: sections written, the check, the modules, the doc. */
export function DraftProgress({ draft, brief }: { draft: Pick<FullDraft, "step" | "sections" | "modules">; brief: FullBrief | null }) {
  const b = brief?.brief;
  const total = b ? b.outline.length + 1 + (b.faqs.length ? 1 : 0) : 0;
  const written = (draft.sections ?? []).filter(Boolean).length;
  const mods = b?.modules.length ?? 0;
  const built = (draft.modules ?? []).filter((m) => m && m.status !== "retry").length;
  const order = ["sections", "check", "modules", "save", "done"];
  const at = order.indexOf(draft.step);
  const steps = [
    { label: "Writing sections", note: total ? `${written} of ${total}` : "", done: at > 0, on: at === 0 },
    { label: "Checking claims against the sources", note: "", done: at > 1, on: at === 1 },
    ...(mods ? [{ label: "Building interactive modules", note: `${built} of ${mods}`, done: at > 2, on: at === 2 }] : []),
    { label: "Saving the draft", note: "", done: at > 3, on: at === 3 },
  ];
  return <Steps steps={steps} />;
}

function Steps({ steps }: { steps: { label: string; note: string; done: boolean; on: boolean }[] }) {
  return (
    <ol className="flex flex-col gap-2.5 rounded-aw-lg border border-rule bg-white p-4" aria-live="polite">
      {steps.map((s) => (
        <li key={s.label} className={`flex items-center gap-3 text-[14px] ${s.on ? "text-ink" : s.done ? "text-body" : "text-muted"}`}>
          <i className={`inline-block h-2 w-2 shrink-0 rounded-full ${s.done ? "bg-pos" : s.on ? "animate-pulse bg-warn" : "bg-rule"}`} aria-hidden="true" />
          <span className="flex-1">{s.label}</span>
          {s.note ? <span className="aw-num text-[12px] text-muted">{s.note}</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** Regenerate with a one-line note. A draft edited by hand asks before its edits are replaced. */
export function RegenerateDialog({
  auth,
  briefId,
  onStarted,
  onClose,
}: {
  auth: RunAuth;
  briefId: string;
  onStarted: () => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edited, setEdited] = useState(false);
  async function go(confirm = false) {
    setBusy(true);
    setError("");
    try {
      await post(auth, "/api/agentic-writer", { action: "draft", briefId, note, confirm });
      onStarted();
    } catch (e) {
      const message = errorText(e);
      if (/edited by hand/i.test(message)) setEdited(true);
      else setError(message);
    } finally {
      setBusy(false);
    }
  }
  if (edited)
    return <Confirm title="Replace your edits?" text="This draft was edited by hand. Regenerating writes a new draft over those edits." action="Regenerate" busy={busy} error={error} onConfirm={() => go(true)} onClose={onClose} />;
  return (
    <Modal title="Regenerate draft" onClose={onClose} width="max-w-md">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <label className="flex flex-col gap-1.5 text-[13px] text-body">
          Note
          <input autoFocus value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className="aw-input" placeholder="Shorter intro" />
        </label>
        {error ? <ErrorNote error={error} /> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="aw-btn aw-btn--primary aw-btn--sm" disabled={busy}>
            {busy ? "Starting..." : "Regenerate"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
