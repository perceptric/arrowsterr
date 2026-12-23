"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { pieceHref } from "@/lib/contentRoutes";
import type { Brand, Site } from "@/lib/db";
import { siteForBrand } from "@/lib/db";
import type { RunAuth } from "@/lib/runner";
import type { FullBrief, FullDraft } from "@/lib/writerLibrary";
import { statusLabel } from "@/lib/writerLibrary";
import { useStash } from "@/lib/stash";
import { post } from "../research/shared";
import { errorText } from "@/lib/errors";
import { termRanges, type DraftBar, type TermRange } from "@/lib/draftTerms";
import { sourceTag } from "@/lib/draftSource";

// Pieces the Library shares.

const TAG: Record<string, string> = { generating: "aw-tag--warn", ready: "aw-tag--muted", approved: "aw-tag--pos", failed: "aw-tag--neg" };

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

/** A brief's or draft's state as a tag. */
export function StateTag({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-muted">–</span>;
  return <span className={`aw-tag ${TAG[status] ?? "aw-tag--muted"}`}>{statusLabel(status)}</span>;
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

/** The link to a piece that names its brand, so it opens in a new tab too. */
export const pieceLink = (brandId: string | null, itemId: string) => pieceHref(itemId) + (brandId ? `&brand=${encodeURIComponent(brandId)}` : "");

/** Go to a piece on the Content plan. */
export function openPiece(brandId: string | null, itemId: string) {
  window.history.pushState(null, "", pieceLink(brandId, itemId));
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Where an outline stands while it's written: the research, then the outline. */
export function BriefProgress({ step }: { step: string }) {
  const writing = step !== "research";
  return (
    <Steps
      steps={[
        { label: "Research", note: "", done: writing, on: !writing },
        { label: "Outline", note: "", done: false, on: writing },
      ]}
    />
  );
}

/** Where a draft stands: sections written, the facts checked, the blocks, the doc. */
export function DraftProgress({ draft, brief }: { draft: Pick<FullDraft, "step" | "sections" | "modules">; brief: FullBrief | null }) {
  const b = brief?.brief;
  const total = b ? b.outline.length + 1 + (b.faqs.length ? 1 : 0) : 0;
  const written = (draft.sections ?? []).filter(Boolean).length;
  const mods = b?.modules.length ?? 0;
  const built = (draft.modules ?? []).filter((m) => m && m.status !== "retry").length;
  const order = ["sections", "check", "modules", "save", "done"];
  const at = order.indexOf(draft.step);
  const steps = [
    { label: "Sections", note: total ? `${written} of ${total}` : "", done: at > 0, on: at === 0 },
    { label: "Facts", note: "", done: at > 1, on: at === 1 },
    ...(mods ? [{ label: "Blocks", note: `${built} of ${mods}`, done: at > 2, on: at === 2 }] : []),
    { label: "Save", note: "", done: at > 3, on: at === 3 },
  ];
  return <Steps steps={steps} />;
}

function Steps({ steps }: { steps: { label: string; note: string; done: boolean; on: boolean }[] }) {
  return (
    <ol className="flex flex-col gap-2.5 rounded-aw-lg border border-rule bg-paper p-4" aria-live="polite">
      {steps.map((s) => (
        <li key={s.label} className={`flex items-center gap-3 text-lead ${s.on ? "text-ink" : s.done ? "text-muted" : "text-muted"}`}>
          <i className={`inline-block h-2 w-2 shrink-0 rounded-full ${s.done ? "bg-pos" : s.on ? "animate-pulse bg-warn" : "bg-rule"}`} aria-hidden="true" />
          <span className="flex-1">{s.label}</span>
          {s.note ? <span className="aw-num text-note text-muted">{s.note}</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** What the article's Score reads: the brief's terms and the bar the top pages set (draftTerms.ts). */
export type ScoreInput = { briefId: string; bar: DraftBar | null; entities: string[] };

/**
 * The bar for the draft's brief: the one saved with it, or, for a brief written before bars were saved, read once from
 * its research (api/agentic-writer, action bar). undefined while it's read.
 */
export function useBar(auth: RunAuth, input: ScoreInput | undefined): DraftBar | null | undefined {
  const [fetched, setFetched] = useState<DraftBar | null | undefined>(undefined);
  const briefId = input?.briefId;
  const saved = input?.bar ?? null;
  useEffect(() => {
    if (!briefId || saved) return;
    let live = true;
    post<{ bar: DraftBar | null }>(auth, "/api/agentic-writer", { action: "bar", briefId })
      .then((out) => live && setFetched(out.bar))
      .catch(() => live && setFetched(null));
    return () => {
      live = false;
    };
  }, [auth, briefId, saved]);
  if (!input) return null;
  return saved ?? fetched;
}

/** The terms to score against: the bar's, or the brief's terms once each when there is no bar. */
export const rangesOf = (bar: DraftBar | null, entities: string[]): TermRange[] => (bar?.terms.length ? bar.terms : termRanges(entities, []));
