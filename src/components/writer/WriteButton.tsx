"use client";

import { track } from "@/lib/analytics";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { getDoc, getGuideline } from "@/lib/db";
import { docToHtml } from "@/lib/docHtml";
import type { RunAuth } from "@/lib/runner";
import type { WriteState } from "@/lib/writeFlow";
import { askConfirm, Confirm } from "../Dialogs";
import { PublishPanel } from "../research/PublishPanel";
import { post } from "../research/shared";
import { brandTables } from "../research/Writer";
import { exportClean } from "../research/writerNodes";
import { openPiece, pieceLink } from "./parts";
import { errorText } from "@/lib/errors";
import { Button } from "@/components/ui";

// The Write cell (docs/agentic-writing.md, section 1, and docs/drafts-plan.md): Write draft, Publish content and View
// post, with the open button beside it. Write draft researches and outlines in the background, then writes the draft;
// there is no brief to review. useWriteActions runs what the button does and draws Publish and the confirm outside
// any grid, so typing in them never reaches the grid's keys.

const OpenIcon = () => (
  <svg className="aw-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </svg>
);

/** One piece's Write cell. onAct runs the main button; onOpen the open button. */
export function WriteButton({ state, busy, canEdit, onAct, onOpen }: { state: WriteState; busy: boolean; canEdit: boolean; onAct: () => void; onOpen: () => void }) {
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  // Row buttons are outlined: a screen with many rows keeps its one primary button for the page's own action.
  const main = (label: string, title?: string) => (
    <Button variant="secondary" size="sm" className="whitespace-nowrap" disabled={busy} title={title} onClick={stop(onAct)}>
      {busy ? "Starting" : label}
    </Button>
  );
  const open = (title: string) => (
    <button type="button" className="aw-iconbtn shrink-0" title={title} aria-label={title} onClick={stop(onOpen)}>
      <OpenIcon />
    </button>
  );
  const s = state;
  // In a grid the buttons show when the pointer is on the row (aw-rowact), so a long list reads as a list.
  return (
    <span className="aw-rowact flex items-center gap-1">
      {s.kind === "busy" ? (
        // The cell names the next step; while the writer works there's none, so it shows progress and the step on hover.
        <span className="flex items-center gap-1.5 whitespace-nowrap text-note text-muted" title={s.label} role="status">
          <span className="aw-spin" aria-hidden="true" />
          Working
        </span>
      ) : s.kind === "view" ? (
        main("View post")
      ) : !canEdit ? (
        <span className="text-muted">–</span>
      ) : s.kind === "outline" || s.kind === "draft" ? (
        main("Write draft")
      ) : s.kind === "review" ? (
        main("Review outline")
      ) : s.kind === "publish" ? (
        main("Publish content")
      ) : (
        main("Try again", s.error)
      )}
      {s.kind === "publish" || (s.kind === "view" && s.docId) ? open("Open draft") : null}
    </span>
  );
}

type Piece = { id: string; keyword: string };

/**
 * What the Write buttons do, for one screen. act(piece, state) runs a piece's main button; open(piece, state) its
 * open button. overlays holds Publish and the confirm; render it outside the grid.
 * onChanged reloads the screen's rows. beforeOutline puts a piece in Drafts first.
 */
export function useWriteActions({
  sb,
  auth,
  brandId,
  siteId,
  canEdit,
  onChanged,
  beforeOutline,
  onUpgrade,
  onReview,
}: {
  sb: SupabaseClient;
  auth: RunAuth;
  brandId: string | null;
  siteId: string;
  canEdit: boolean;
  onChanged: () => void;
  beforeOutline?: (itemId: string) => Promise<void> | void;
  /** Set when this workspace's plan has no writer: the buttons open the plans page. */
  onUpgrade?: () => void;
  /** Open the outline screen for a written outline (Review outline). */
  onReview?: (briefId: string) => void;
}) {
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState<{ docId: string; title: string; html: string } | null>(null);
  const [replace, setReplace] = useState<{ itemId: string; briefId: string } | null>(null);
  const [replacing, setReplacing] = useState(false);

  const mark = (id: string, on: boolean) => setBusy((b) => (on ? new Set([...b, id]) : new Set([...b].filter((x) => x !== id))));
  const fail = (keyword: string, e: unknown) => setError(`${keyword}: ${errorText(e)}`);

  async function writeOutline(p: Piece) {
    await beforeOutline?.(p.id);
    await post(auth, "/api/agentic-writer", { action: "brief", itemId: p.id });
    track("outline_started", {});
  }

  /** Write draft. A draft edited by hand asks before it is written over. True when the draft started. */
  async function writeDraft(p: Piece, briefId: string, confirm = false): Promise<boolean> {
    try {
      await post(auth, "/api/agentic-writer", { action: "draft", briefId, confirm });
      track("draft_started", {});
      return true;
    } catch (e) {
      if (/edited by hand/i.test(errorText(e))) {
        setReplace({ itemId: p.id, briefId });
        return false;
      }
      throw e;
    }
  }

  /** Write a finished article again: a new outline first, unless a person changed this one since (`kept`). It asks first. */
  async function writeAgain(p: Piece, briefId: string, kept: boolean) {
    if (!canEdit) return;
    const plan = kept ? "Zippie writes a new article from the outline you changed." : "Zippie makes a new outline from the same research, then writes a new article from it.";
    const text = `${plan} It's free, and today's text, with any edits, stays in Versions.`;
    if (!(await askConfirm({ title: "Write this article again?", text, action: "Write again", danger: false, about: { icon: "pen", kind: "Draft", name: p.keyword } }))) return;
    setError("");
    mark(p.id, true);
    try {
      await post(auth, "/api/agentic-writer", { action: "draft", briefId, confirm: true });
      track("draft_started", {});
      onChanged();
    } catch (e) {
      fail(p.keyword, e);
    } finally {
      mark(p.id, false);
    }
  }

  async function openPublish(docId: string) {
    const [doc, guideline] = await Promise.all([getDoc(sb, docId), getGuideline(sb, siteId).catch(() => null)]);
    setPublishing({ docId, title: doc.title, html: brandTables(exportClean(docToHtml(doc.content)), guideline) });
  }

  async function act(p: Piece, s: WriteState) {
    if (s.kind === "busy") return;
    if (s.kind === "view") return void window.open(s.url, "_blank", "noopener,noreferrer");
    if (!canEdit) return;
    if (onUpgrade) return onUpgrade();
    if (s.kind === "review") {
      if (onReview) return onReview(s.briefId);
      return openPiece(brandId, p.id);
    }
    setError("");
    mark(p.id, true);
    try {
      if (s.kind === "outline" || (s.kind === "retry" && s.target === "outline")) await writeOutline(p);
      else if (s.kind === "draft" || (s.kind === "retry" && s.target === "draft" && s.briefId)) await writeDraft(p, s.briefId!);
      else if (s.kind === "publish") await openPublish(s.docId);
      onChanged();
    } catch (e) {
      fail(p.keyword, e);
    } finally {
      mark(p.id, false);
    }
  }

  /**
   * Write draft for several pieces from the bulk bar, one after the other. Pieces already written or being written are
   * left alone. `ready` runs just before each piece's turn and gives its state as it is then, or null to pass it over.
   */
  async function actMany(list: { piece: Piece; state: WriteState }[], ready?: (p: Piece) => Promise<WriteState | null>) {
    if (!canEdit) return;
    if (onUpgrade) return onUpgrade();
    setError("");
    // Bulk Write skips the outline review: the person asked for these drafts.
    const todo = list.filter(({ state: s }) => s.kind === "outline" || s.kind === "draft" || s.kind === "review" || s.kind === "retry");
    const failed = new Map<string, string[]>();
    for (const { piece } of todo) mark(piece.id, true);
    for (const { piece, state } of todo) {
      try {
        const s = ready ? await ready(piece) : state;
        if (!s) continue;
        if (s.kind === "outline" || (s.kind === "retry" && s.target === "outline")) await writeOutline(piece);
        else if ((s.kind === "draft" || s.kind === "review" || s.kind === "retry") && s.briefId) await post(auth, "/api/agentic-writer", { action: "draft", briefId: s.briefId });
      } catch (e) {
        failed.set(errorText(e), [...(failed.get(errorText(e)) ?? []), piece.keyword]);
      } finally {
        mark(piece.id, false);
      }
    }
    // A full month stops every piece after it for the same reason, so each reason is said once.
    if (failed.size) setError([...failed].map(([why, keywords]) => `${keywords.length === 1 ? keywords[0] : `${keywords.length} pieces`}: ${why}`).join(" "));
    onChanged();
  }

  /** The open button: the piece's page on the Content plan, in a new tab. */
  function open(p: Piece, s: WriteState) {
    if (s.kind === "publish" || (s.kind === "view" && s.docId)) window.open(pieceLink(brandId, p.id), "_blank", "noopener");
  }

  const overlays = (
    <>
      {publishing ? (
        <PublishPanel
          sb={sb}
          auth={auth}
          docId={publishing.docId}
          brandId={brandId ?? undefined}
          title={publishing.title}
          html={() => publishing.html}
          onClose={() => {
            setPublishing(null);
            onChanged();
          }}
        />
      ) : null}
      {replace ? (
        <Confirm
          title="Replace your edits?"
          text="This draft was edited by hand. Writing a new draft replaces those edits."
          action="Write draft"
          about={{ icon: "pen", kind: "Draft", name: "Your edits" }}
          busy={replacing}
          onClose={() => setReplace(null)}
          onConfirm={async () => {
            setReplacing(true);
            try {
              await post(auth, "/api/agentic-writer", { action: "draft", briefId: replace.briefId, confirm: true });
              setReplace(null);
              onChanged();
            } catch (e) {
              setError(errorText(e));
              setReplace(null);
            } finally {
              setReplacing(false);
            }
          }}
        />
      ) : null}
    </>
  );

  return { act, actMany, writeAgain, open, busy, error, setError, overlays };
}
