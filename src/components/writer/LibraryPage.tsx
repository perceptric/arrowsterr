"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { getDoc, type Doc, type Site } from "@/lib/db";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { briefIdForItem, getBrief, getDraftForBrief, type FullBrief, type FullDraft } from "@/lib/writerLibrary";
import { ArticleResults } from "../analytics/ArticleResults";
import { EmptyScreen } from "../Figure";
import { post } from "../research/shared";
import { Button, ErrorNote, Tag, Thinking } from "../ui";
import { useZippieRecord } from "../zippie/ZippieContext";
import { ArticleView, Back } from "./Article";
import { DraftsList } from "./DraftsList";
import { OutlineView } from "./OutlineView";
import { BriefProgress, DraftProgress, libraryKey, useBrandSite, usePoll, type LibraryOpen } from "./parts";

// Drafts (docs/drafts-plan.md): every article for the brand's site, in one list (DraftsList). Zippie writes each one
// from start to finish: the research, the outline and the draft run in the background, with no step to review. Each
// piece opens to one page that follows it while it's written (PieceView), then shows the finished article as a page:
// its properties, then the text to read or edit, with Versions, Export and Publish.

export function LibraryPage({ view, auth, canEdit, tabs }: { view: View; auth: RunAuth; canEdit: boolean; /** The Content plan's tabs, under the title. */ tabs?: React.ReactNode }) {
  const [sb] = useState(() => currentSupabase());
  const brand = view.brand;
  const { site, error: siteError } = useBrandSite(sb, brand, canEdit);
  const [open, setOpen] = useStash<LibraryOpen>(libraryKey(brand.id), null);

  // Links open one thing, then the address is tidied: /drafts?piece=<outline id> (?outline= in older links),
  // ?item=<Calendar item id> from Zippie's cards, or ?doc=<id> for an article added from outside.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const doc = params.get("doc");
    const piece = params.get("piece") ?? params.get("outline");
    const item = params.get("item");
    if (!doc && !piece && !item) return;
    if (doc) setOpen({ kind: "doc", id: doc });
    else if (piece) setOpen({ kind: "piece", id: piece });
    else
      briefIdForItem(sb, item!)
        .then((id) => id && setOpen({ kind: "piece", id }))
        .catch(() => {});
    for (const k of ["doc", "piece", "outline", "item", "brand"]) params.delete(k);
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
  }, [sb, setOpen]);

  if (site === undefined) return <Thinking text="Opening drafts" />;
  if (!site)
    return siteError ? (
      <ErrorNote error={siteError} />
    ) : (
      <EmptyScreen figure="dish" title="Add your site to start drafts">
        Zippie needs the brand&apos;s website to write in its voice.
      </EmptyScreen>
    );

  const back = () => setOpen(null);
  // "outline" is how a piece was kept open before outline and draft became one page.
  const kind = open?.kind as string | undefined;
  if (open && (kind === "piece" || kind === "outline")) return <PieceView key={open.id} sb={sb} auth={auth} site={site} brandId={brand.id} id={open.id} canEdit={canEdit} onBack={back} />;
  if (open?.kind === "doc") return <DocView key={open.id} sb={sb} auth={auth} site={site} brandId={brand.id} id={open.id} canEdit={canEdit} onBack={back} />;
  return <DraftsList sb={sb} auth={auth} site={site} brandId={brand.id} canEdit={canEdit} onOpen={setOpen} tabs={tabs} />;
}

/**
 * One piece on one page, from start to finish: the research and outline while they're written, the sections filling
 * in while the draft is written, then the article. It moves on by itself as Zippie works, so every link to a piece
 * (the list, the Calendar, Zippie) lands here. An outline only shows on its own when Zippie was asked for just the
 * outline, or for an older piece written before drafts started on their own.
 */
function PieceView({ sb, auth, site, brandId, id, canEdit, onBack }: { sb: SupabaseClient; auth: RunAuth; site: Site; brandId: string; id: string; canEdit: boolean; onBack: () => void }) {
  const [brief, setBrief] = useState<FullBrief | null | undefined>(undefined);
  const [draft, setDraft] = useState<FullDraft | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");
  const docRef = useRef<string | null>(null);
  const [docKey, setDocKey] = useState("");
  // Zippie reads what's on screen: the written draft once there is one, else the outline by its Calendar piece.
  const written = draft?.status === "ready" && doc ? doc : null;
  useZippieRecord(
    brief
      ? written
        ? { id: written.id, kind: "draft", item: brief.item_id, title: written.title || brief.brief?.h1 || brief.keyword }
        : { id: brief.id, kind: "outline", item: brief.item_id, title: brief.brief?.h1 || brief.keyword }
      : null,
  );

  const load = useCallback(async () => {
    try {
      const [b, d] = await Promise.all([getBrief(sb, id), getDraftForBrief(sb, id)]);
      setBrief(b);
      setDraft(d);
      // The doc loads once per version the job wrote, so the editor never jumps under someone typing.
      const stampOf = d ? `${d.doc_id}:${d.ready_at}` : "";
      if (d?.status === "ready" && d.doc_id && docRef.current !== stampOf) {
        const x = await getDoc(sb, d.doc_id);
        docRef.current = stampOf;
        setDocKey(stampOf);
        setDoc(x);
      }
    } catch (e) {
      setError(errorText(e));
      setBrief((b) => b ?? null);
    }
  }, [sb, id]);
  useEffect(() => {
    // Loading the piece is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  const working = brief?.status === "generating" || draft?.status === "generating";
  usePoll(working, 4000, load);
  // An outline waiting on its own can have its draft started elsewhere (Zippie, the Calendar): look now and then.
  usePoll(!working && !draft && (brief?.status === "ready" || brief?.status === "approved"), 15000, load);

  /** Start the outline or the draft again after Zippie's own tries ran out. */
  async function again(body: Record<string, unknown>) {
    setRetrying(true);
    setError("");
    try {
      await post(auth, "/api/agentic-writer", body);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setRetrying(false);
    }
  }

  if (brief === undefined) return <Thinking text="Opening the draft" />;
  if (!brief) return <Back onBack={onBack} title="This draft was deleted" />;
  const title = doc?.title || brief.brief?.h1 || brief.keyword;

  // The article, once the draft is written.
  if (draft?.status === "ready")
    return doc ? (
      <ArticleView
        key={docKey || doc.id}
        sb={sb}
        auth={auth}
        site={site}
        brandId={brandId}
        doc={doc}
        canEdit={canEdit}
        onBack={onBack}
        keyword={brief.keyword}
        score={brief.brief ? { briefId: brief.id, bar: brief.brief.bar ?? null, entities: brief.brief.entities } : undefined}
        banner={<ArticleResults itemId={brief.item_id} brandId={brandId} auth={auth} />}
      />
    ) : (
      <Thinking text="Opening the draft" />
    );

  // The draft being written: the outline's headings fill in as their sections are done.
  if (draft?.status === "generating") return <Writing title={title} brief={brief} draft={draft} onBack={onBack} />;

  const stopped = (target: "outline" | "draft", why: string | null) => (
    <Stage onBack={onBack} title={target === "draft" ? title : brief.keyword} status="failed" note="Zippie tried several times over a few hours and couldn't finish this one.">
      {why ? <ErrorNote error={why} /> : null}
      {error ? <ErrorNote error={error} /> : null}
      {canEdit ? (
        <Button variant="primary" className="self-start" disabled={retrying} onClick={() => void again(target === "draft" ? { action: "draft", briefId: brief.id } : { action: "brief", itemId: brief.item_id })}>
          {retrying ? "Starting" : "Try again"}
        </Button>
      ) : null}
    </Stage>
  );
  if (draft?.status === "failed") return stopped("draft", draft.error);

  // The research and the outline while they're written.
  if (brief.status === "generating")
    return (
      <Stage onBack={onBack} title={brief.keyword} status="generating" note="Zippie is reading the top pages and planning the article. The draft starts on its own after that.">
        <BriefProgress step={brief.step} />
      </Stage>
    );

  if (brief.status === "failed") return stopped("outline", brief.error);

  // An outline on its own (see above), with Write to go on to the draft.
  return <OutlineView key={brief.id} sb={sb} auth={auth} id={brief.id} canEdit={canEdit} domain={site.domain} onBack={onBack} onDraft={() => void load()} />;
}

/** A piece's page while the writer works on it, or after it stopped: the title, a line on where it is, then the rest. */
function Stage({ onBack, title, status, note, children }: { onBack: () => void; title: string; status: string; note: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <Back onBack={onBack} title="" tag={<Tag tone={status === "failed" ? "neg" : "neutral"}>{status === "failed" ? "Failed" : "Writing"}</Tag>} />
      <header className="flex flex-col gap-3">
        <h1 className="text-title text-ink [overflow-wrap:anywhere]">{title}</h1>
        <p className="text-read leading-relaxed text-muted">{note}</p>
      </header>
      {children}
    </div>
  );
}

const PERCENT = 100;
// Words in a run of text: matches "crm" and "it's", rejects "—" and "2".
// https://regex101.com/?regex=%5Cb%5Ba-z%5D%5Ba-z'%5D*%5Cb&testString=it's%20a%20crm%20%E2%80%94%202&flags=gi
const WORD = /\b[a-z][a-z']*\b/gi;
const countText = (t: string) => t.match(WORD)?.length ?? 0;

/** The draft being written: the intro and each heading, done, being written or waiting, then the steps after them. */
function Writing({ title, brief, draft, onBack }: { title: string; brief: FullBrief; draft: FullDraft; onBack: () => void }) {
  const heads = ["Intro", ...(brief.brief?.outline ?? []).map((o) => o.h2)];
  const sections = draft.sections ?? [];
  const next = draft.step === "sections" ? heads.findIndex((_, i) => !sections[i]) : -1;
  const doneCount = draft.step === "sections" ? heads.filter((_, i) => Boolean(sections[i])).length : heads.length;
  const sofar = sections.reduce((sum, x) => sum + (x ? x.blocks.reduce((w, bl) => w + countText([bl.text, ...bl.items, ...bl.rows.flat()].join(" ")), 0) : 0), 0);
  const share = heads.length ? Math.round((PERCENT * doneCount) / heads.length) : 0;
  return (
    <Stage onBack={onBack} title={title} status="generating" note="Zippie is writing the draft. Each section fills in here as it's done. Then Zippie checks the facts and adds the blocks.">
      <div className="flex flex-col gap-2">
        <span className="flex flex-wrap items-baseline justify-between gap-3 text-ui text-muted">
          <span>
            <span className="aw-num font-medium text-ink">
              {doneCount} of {heads.length}
            </span>{" "}
            sections written
          </span>
          <span className="aw-num">{sofar.toLocaleString("en-US")} words so far</span>
        </span>
        <div className="h-2 overflow-hidden rounded-full bg-rule" role="progressbar" aria-label="Sections written" aria-valuenow={share} aria-valuemin={0} aria-valuemax={PERCENT}>
          <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${share}%` }} />
        </div>
      </div>
      <ol className="flex flex-col overflow-hidden rounded-aw-lg border border-rule bg-paper" aria-live="polite">
        {heads.map((h, i) => {
          const done = Boolean(sections[i]) || (draft.step !== "sections" && i < heads.length);
          const now = i === next;
          return (
            <li key={`${i}:${h}`} className="flex items-center gap-4 px-6 py-4 not-first:border-t not-first:border-rule-faint">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-note ${done ? "bg-pos-bg text-pos" : now ? "bg-brand-pale text-brand" : "bg-surface-2 text-muted"}`} aria-hidden="true">
                {done ? "✓" : now ? "●" : ""}
              </span>
              <span className={`flex-1 text-read leading-snug [overflow-wrap:anywhere] ${i === 0 ? "text-muted" : done || now ? "font-medium text-ink" : "text-muted"}`}>{h}</span>
              <span className="sr-only">{done ? "written" : now ? "being written" : "waiting"}</span>
              {now ? <span className="text-ui text-brand">Writing</span> : null}
            </li>
          );
        })}
      </ol>
      <DraftProgress draft={draft} brief={brief} />
    </Stage>
  );
}

/** An article's doc by its id: the one a writer started in the grid (Full view). */
function DocView({ sb, auth, site, brandId, id, canEdit, onBack }: { sb: SupabaseClient; auth: RunAuth; site: Site; brandId: string; id: string; canEdit: boolean; onBack: () => void }) {
  const [doc, setDoc] = useState<Doc | null | undefined>(undefined);
  // Zippie reads this draft when someone asks about it from the chat bar.
  useZippieRecord({ id, kind: "draft", item: doc?.calendar_item_id ?? null, title: doc?.title ?? null });
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    getDoc(sb, id)
      .then((d) => live && setDoc(d))
      .catch((e) => {
        if (!live) return;
        setError(errorText(e));
        setDoc(null);
      });
    return () => {
      live = false;
    };
  }, [sb, id]);
  if (doc === undefined) return <Thinking text="Opening the draft" />;
  if (!doc) return <Back onBack={onBack} title={error || "This draft was deleted"} />;
  return <ArticleView sb={sb} auth={auth} site={site} brandId={brandId} doc={doc} canEdit={canEdit} onBack={onBack} />;
}
