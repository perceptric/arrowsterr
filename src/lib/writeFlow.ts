// Agentic Writing's one button (docs/agentic-writing.md, section 1, and docs/drafts-plan.md): what a piece's Write
// cell shows, from its Editorial Calendar status, its outline (writer_briefs, written in the background, and the draft
// starts from it on its own) and its draft (writer_drafts). The Calendar, the Day panel, the Drafts list and the
// Keyword Deep Dive all read it here, so they always show the same button. Pure.

import { friendly } from "./errors.ts";

/** Why the writer stopped, in words for a screen. The row keeps the raw error (writerServer.ts), so it can hold code. */
const whyStopped = (error: string | null, what: string) => (error ? friendly(error, what).message : what);

type Brief = { id: string; status: "generating" | "ready" | "approved" | "failed"; step: string; error: string | null };
/** visuals: how the doc's visual agent run stands (visuals/server.ts visualsOf), when the screen read it. */
type Draft = { id: string; brief_id: string; doc_id: string | null; status: "generating" | "ready" | "failed"; step: string; error: string | null; visuals?: string };

export type WriteState =
  | { kind: "outline" }
  | { kind: "busy"; label: string }
  | { kind: "draft"; briefId: string }
  | { kind: "review"; briefId: string }
  | { kind: "publish"; docId: string; draftId: string | null; briefId: string | null }
  | { kind: "view"; url: string; docId: string | null }
  | { kind: "retry"; target: "outline" | "draft"; error: string; briefId: string | null };

const BRIEF_STEP: Record<string, string> = { research: "Researching", writing: "Outlining", done: "Outlining" };
// visuals is not a step of the draft's job: the draft is ready, and the visual agent works on its saved doc.
const DRAFT_STEP: Record<string, string> = { sections: "Writing", style: "Editing", check: "Checking facts", images: "Adding images", modules: "Adding blocks", save: "Saving", done: "Saving", visuals: "Adding visuals" };

/** The busy tag for a brief or draft step. */
export const stepLabel = (kind: "brief" | "draft", step: string) => (kind === "brief" ? BRIEF_STEP[step] : DRAFT_STEP[step]) ?? (kind === "brief" ? "Outlining" : "Writing");

/**
 * The Write cell for one piece. A live post wins. Then the draft: being written, ready to publish, or failed.
 * Then the outline: being written, failed, or done with no draft. That last one is an older outline, or one whose
 * draft didn't start (the month was full): it offers Write draft, with the reason when there is one.
 */
export function writeState({ item, brief, draft, docId }: { item: { status: string; url: string | null }; brief: Brief | null; draft: Draft | null; docId?: string | null }): WriteState {
  if (item.status === "published" && item.url) return { kind: "view", url: item.url, docId: draft?.doc_id ?? null };
  // An article the writer didn't make: written by hand, an upload, a Google Doc or your AI's. It's ready to publish, even
  // after the writer's own outline or draft stopped.
  const own: WriteState = { kind: "publish", docId: docId ?? "", draftId: null, briefId: null };
  if (draft) {
    if (draft.status === "generating") return { kind: "busy", label: stepLabel("draft", draft.step) };
    // Write again: the finished article waits for its new outline (requestRewrite), and shows as it was if that fails.
    if (draft.status === "ready" && brief?.status === "generating") return { kind: "busy", label: stepLabel("brief", brief.step) };
    if (draft.status === "ready" && !draft.doc_id) return { kind: "busy", label: "Saving" };
    // The draft shows Adding visuals until the visual agent is done with it (docs/draft-visuals-design.md, section 3).
    if (draft.status === "ready" && draft.visuals === "running") return { kind: "busy", label: stepLabel("draft", "visuals") };
    if (draft.status === "ready" && draft.doc_id) return { kind: "publish", docId: draft.doc_id, draftId: draft.id, briefId: draft.brief_id };
    if (docId && docId !== draft.doc_id) return own;
    return { kind: "retry", target: "draft", error: whyStopped(draft.error, "Zippie couldn't finish this draft."), briefId: draft.brief_id };
  }
  if (brief) {
    if (brief.status === "generating") return { kind: "busy", label: stepLabel("brief", brief.step) };
    if (docId) return own;
    if (brief.status === "failed") return { kind: "retry", target: "outline", error: whyStopped(brief.error, "Zippie couldn't finish the outline."), briefId: brief.id };
    if (brief.error) return { kind: "retry", target: "draft", error: whyStopped(brief.error, "Zippie couldn't start this draft."), briefId: brief.id };
    // A written outline with no draft: one Zippie was asked to stop at, or an older one, waits on its screen; one
    // that was approved without a draft (the month was full) offers Write draft again.
    return brief.status === "ready" ? { kind: "review", briefId: brief.id } : { kind: "draft", briefId: brief.id };
  }
  if (docId) return own;
  return { kind: "outline" };
}

/** True while the writer works on the piece, so the screen keeps asking. */
export const isBusy = (s: WriteState) => s.kind === "busy";

/** Which Library filter a piece falls under. */
export function libraryGroup(s: WriteState): "outlines" | "drafts" | "published" | "none" {
  if (s.kind === "view") return "published";
  if (s.kind === "publish" || (s.kind === "retry" && s.target === "draft")) return "drafts";
  if (s.kind === "draft" || s.kind === "review" || (s.kind === "retry" && s.target === "outline")) return "outlines";
  if (s.kind === "busy") return /^(Researching|Outlining)$/.test(s.label) ? "outlines" : "drafts";
  return "none";
}
