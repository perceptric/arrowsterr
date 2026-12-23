"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { docToMarkdown } from "@/lib/articles";
import { docToText, docWords } from "@/lib/articleGrid";
import { wordFile } from "@/lib/briefDoc";
import { getDoc, getDocMeta, getGuideline, type Doc, type DocMeta, type Site } from "@/lib/db";
import { contentScore } from "@/lib/draftTerms";
import type { RunAuth } from "@/lib/runner";
import { useStash } from "@/lib/stash";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { briefIdForItem, getBrief, getDraftForBrief, type FullBrief, type FullDraft } from "@/lib/writerLibrary";
import type { BrandGuideline } from "@/lib/writerTypes";
import { countWords, PlainEditor, type SaveState } from "../content/PlainEditor";
import { Pop } from "../Pickers";
import { PublishPanel } from "../research/PublishPanel";
import { useZippieRecord } from "../zippie/ZippieContext";
import { I, Icon } from "../zippie/Cards";
import { ArticleResults } from "../analytics/ArticleResults";
import { post } from "../research/shared";
import { brandTables } from "../research/Writer";
import { exportClean } from "../research/writerNodes";
import { EmptyScreen } from "../Figure";
import { Button, Chevron, ErrorNote, SidePanel, Tag, Thinking } from "../ui";
import { BLOCK_INFO, BLOCK_KINDS } from "@/lib/blockTemplates";
import { NEW_BLOCK_EVENT } from "../content/PlainEditor";
import { CommandMenu, modKey, type Command } from "./CommandMenu";
import { AUTO_EVERY_MS, listVersions, saveVersion, whoAmI, type Me } from "@/lib/docCollab";
import { DocHistory } from "./DocHistory";
import { DraftsList } from "./DraftsList";
import { OutlineView } from "./OutlineView";
import { BriefProgress, DraftProgress, libraryKey, rangesOf, SourceTag, useBar, useBrandSite, usePoll, type LibraryOpen, type ScoreInput } from "./parts";
import { errorText } from "@/lib/errors";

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

/** The bar above a piece: back to Drafts, its title (cut short before the bar wraps), a tag after it, and actions. */
function Back({ onBack, title, tag, children }: { onBack: () => void; title: string; tag?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex min-w-0 flex-1 basis-60 items-center gap-2">
        <Button variant="ghost" size="sm" className="shrink-0" onClick={onBack}>
          <Chevron dir="left" size={12} /> Drafts
        </Button>
        {title ? (
          <>
            <span className="text-faint" aria-hidden="true">
              /
            </span>
            <span className="truncate text-ui font-medium text-ink" title={title}>
              {title}
            </span>
          </>
        ) : null}
        {tag ? <span className="shrink-0">{tag}</span> : null}
      </span>
      {children ? <span className="flex flex-wrap items-center gap-1.5">{children}</span> : null}
    </div>
  );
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

type Piece = { status: string; url: string | null; due_date: string | null } | null;
const STATUS_TAG: Record<string, { label: string; tone: "brand" | "pos" }> = { published: { label: "Published", tone: "pos" } };
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** One line of the article's properties, as in Notion: an icon and a name on the left, then its value. */
function Prop({ name, icon, children }: { name: string; icon: keyof typeof I; children: React.ReactNode }) {
  return (
    <div className="aw-prop">
      <dt className="aw-prop__name">
        <Icon d={I[icon]} size={15} />
        {name}
      </dt>
      <dd className="aw-prop__value">{children}</dd>
    </div>
  );
}

/**
 * The finished article as a page: its properties (status, keyword, score, words, page, publish date), then the text
 * to read or edit. The top bar has Versions, Export and Publish. The score follows the text as it's edited.
 */
export function ArticleView({
  sb,
  auth,
  site,
  brandId,
  doc,
  canEdit,
  onBack,
  banner,
  keyword,
  score,
}: {
  sb: SupabaseClient;
  auth: RunAuth;
  site: Site;
  brandId: string;
  doc: Doc;
  canEdit: boolean;
  onBack: () => void;
  /** Shown over the article: its results since it went live (Analytics). */
  banner?: React.ReactNode;
  keyword?: string;
  /** The brief's terms and the top pages' bar, for the Score. A doc with no brief has none. */
  score?: ScoreInput;
}) {
  const [guideline, setGuideline] = useState<BrandGuideline | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [state, setState] = useState<{ s: SaveState; note?: string }>({ s: "saved" });
  const [title, setTitle] = useState(doc.title);
  const [words, setWords] = useState(() => docWords(doc.content));
  const [points, setPoints] = useState<number | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [exportAt, setExportAt] = useState<DOMRect | null>(null);
  const [versions, setVersions] = useState(false);
  const [error, setError] = useState("");
  const bar = useBar(auth, score);
  const [me, setMe] = useState<Me | null>(null);
  const [versionStamp, setVersionStamp] = useState(0);
  // When the newest version was saved: null until known, -1 when versions can't be saved yet.
  const lastVersion = useRef<number | null>(null);
  const visitSaved = useRef(false);
  useEffect(() => {
    let live = true;
    whoAmI(sb)
      .then((m) => live && setMe(m))
      .catch(() => {});
    listVersions(sb, doc.id, 1)
      .then((v) => {
        lastVersion.current = v[0] ? new Date(v[0].created_at).getTime() : 0;
      })
      .catch(() => {
        lastVersion.current = -1;
      });
    return () => {
      live = false;
    };
  }, [sb, doc.id]);
  // Versions save on their own: the text as it opened, before the first edit of a visit, then every ten minutes of edits.
  useEffect(() => {
    const last = lastVersion.current;
    if (!canEdit || !editor || last === null || last < 0) return;
    const now = Date.now();
    const bump = () => setVersionStamp((n) => n + 1);
    if (state.s === "saving" && !visitSaved.current) {
      visitSaved.current = true;
      const opened = doc.content as Record<string, unknown> | null;
      if (now - last > AUTO_EVERY_MS && opened && Object.keys(opened).length) {
        lastVersion.current = now;
        saveVersion(sb, { workspaceId: auth.workspaceId, docId: doc.id, title: doc.title, content: opened, words: doc.words, label: "Before this visit's edits", me })
          .then(bump)
          .catch(() => {});
      }
    } else if (state.s === "saved" && visitSaved.current && now - last > AUTO_EVERY_MS) {
      lastVersion.current = now;
      saveVersion(sb, { workspaceId: auth.workspaceId, docId: doc.id, title, content: editor.getJSON() as Record<string, unknown>, words, label: "", me })
        .then(bump)
        .catch(() => {});
    }
    // Only when the save state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.s]);

  useEffect(() => {
    let live = true;
    getGuideline(sb, site.id)
      .then((g) => live && setGuideline(g))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sb, site.id]);

  // The piece on the Calendar (its status, live link and date) and the page's slug, for the properties.
  const [piece, setPiece] = useState<Piece>(null);
  const [slug, setSlug] = useState("");
  // Where an imported draft came from (draftSource.ts). Nothing before 107_drafts_api.sql runs.
  const [origin, setOrigin] = useState<{ source: string | null; source_url: string | null } | null>(null);
  const [loads, setLoads] = useState(0);
  useEffect(() => {
    let live = true;
    void getDocMeta(sb, doc.id).then((m) => live && setSlug(m.slug ?? ""));
    sb.from("docs")
      .select("source, source_url")
      .eq("id", doc.id)
      .maybeSingle()
      .then(({ data }) => live && setOrigin((data as typeof origin) ?? null));
    if (doc.calendar_item_id)
      sb.from("calendar_items")
        .select("status, url, due_date")
        .eq("id", doc.calendar_item_id)
        .maybeSingle()
        .then(({ data }) => live && setPiece((data as Piece) ?? null));
    return () => {
      live = false;
    };
  }, [sb, doc.id, doc.calendar_item_id, loads, publishing]);

  const saved = useCallback((m: DocMeta) => {
    setTitle(m.title);
    setWords(m.words);
  }, []);
  const onState = useCallback((s: SaveState, note?: string) => setState({ s, note }), []);
  // The editor loaded the article again (visuals went in): Publish reads its meta again and Versions shows the copies.
  const reloaded = useCallback(() => {
    setLoads((n) => n + 1);
    setVersionStamp((n) => n + 1);
  }, []);
  // Words and the score follow the text as it's typed.
  useEffect(() => {
    if (!editor) return;
    const ranges = score && bar !== undefined ? rangesOf(bar, score.entities) : null;
    const count = () => {
      setWords(countWords(editor));
      setPoints(ranges?.length ? contentScore(docToText(editor.getJSON()), ranges) : null);
    };
    count();
    editor.on("update", count);
    return () => {
      editor.off("update", count);
    };
  }, [editor, score, bar]);

  const html = () => brandTables(exportClean(editor?.getHTML() ?? ""), guideline);
  const name = (title || "article").replace(/\W+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "article";
  function download(file: string, body: string, type: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type }));
    a.download = file;
    a.click();
    URL.revokeObjectURL(a.href);
    setExportAt(null);
  }
  async function copy(text: string) {
    setExportAt(null);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setError("Copy failed. Download the file instead.");
    }
  }
  const exports = [
    { id: "html", label: "HTML", run: () => download(`${name}.html`, `<!doctype html><meta charset="utf-8"><title>${title}</title>\n${html()}`, "text/html") },
    { id: "md", label: "Markdown", run: () => editor && download(`${name}.md`, docToMarkdown(editor.getJSON()), "text/markdown") },
    { id: "doc", label: "Google Doc (.doc)", run: () => download(`${name}.doc`, wordFile(title, html()), "application/msword") },
    { id: "copy-html", label: "Copy HTML", run: () => void copy(html()) },
    { id: "copy-md", label: "Copy Markdown", run: () => editor && void copy(docToMarkdown(editor.getJSON())) },
  ];

  const commands = (): Command[] => {
    const heads = editor ? [...editor.view.dom.querySelectorAll("h2, h3")] : [];
    return [
      ...heads.map((h) => ({ group: "Sections", label: `${h.tagName === "H3" ? "  " : ""}${h.textContent?.trim() || "Untitled heading"}`, run: () => h.scrollIntoView({ behavior: "smooth", block: "center" }) })),
      ...(canEdit ? [{ group: "Actions", label: "Publish", run: () => setPublishing(true) }] : []),
      { group: "Actions", label: "Versions", run: () => setVersions(true) },
      ...exports.map((x) => ({ group: "Export", label: x.id.startsWith("copy") ? x.label : `Download ${x.label}`, run: x.run })),
      ...(canEdit
        ? BLOCK_KINDS.map((k) => ({
            group: "Insert block",
            label: BLOCK_INFO[k].label,
            run: () => window.dispatchEvent(new CustomEvent(NEW_BLOCK_EVENT, { detail: { kind: k } })),
          }))
        : []),
      { group: "Go to", label: "Drafts", run: onBack },
    ];
  };

  const live = piece?.status === "published";
  const tag = STATUS_TAG[piece?.status ?? ""] ?? { label: "Ready", tone: "brand" as const };
  const page = slug ? `${site.domain}/${slug.replace(/^\/+/, "")}` : site.domain;

  return (
    <div className="flex flex-col gap-4">
      <CommandMenu
        commands={commands}
        shortcuts={[
          {
            title: "Article",
            keys: [
              ["Insert a heading, list or block", ["/"]],
              ["Bold", [modKey(), "B"]],
              ["Italic", [modKey(), "I"]],
              ["Undo", [modKey(), "Z"]],
            ],
          },
        ]}
      />
      <Back onBack={onBack} title={title || "Untitled"}>
        <span className="flex items-center gap-1.5 px-1 text-note whitespace-nowrap text-muted">
          <i className={`inline-block h-1.5 w-1.5 rounded-full ${state.s === "error" ? "bg-neg" : state.s === "saving" ? "bg-warn" : "bg-pos"}`} aria-hidden="true" />
          {state.note || (state.s === "error" ? "Not saved" : state.s === "saving" ? "Saving" : "Saved")}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setVersions(true)}>
          Versions
        </Button>
        <Button variant="ghost" size="sm" aria-haspopup="menu" disabled={!editor} onClick={(e) => setExportAt(e.currentTarget.getBoundingClientRect())}>
          Export
        </Button>
        {canEdit ? (
          <Button variant="primary" size="sm" disabled={!editor} onClick={() => setPublishing(true)}>
            {live ? "Update" : "Publish"}
          </Button>
        ) : null}
      </Back>
      {error ? <ErrorNote error={error} onClose={() => setError("")} /> : null}
      {banner}

      <article className="mx-auto w-full max-w-[760px]">
        <PlainEditor
          sb={sb}
          auth={auth}
          doc={doc}
          canEdit={canEdit}
          page
          onSaved={saved}
          onEditor={setEditor}
          onState={onState}
          onReloaded={reloaded}
          header={
            <dl className="aw-props-list">
              <Prop name="Status" icon="status">
                <Tag tone={tag.tone}>{tag.label}</Tag>
                {live && piece?.url ? (
                  <a className="aw-text-link truncate" href={piece.url} target="_blank" rel="noopener noreferrer">
                    View post ↗
                  </a>
                ) : null}
              </Prop>
              {keyword ? <Prop name="Keyword" icon="search">{keyword}</Prop> : null}
              {points !== null ? (
                <Prop name="Score" icon="bolt">
                  <span className="aw-num font-semibold">{points}</span>
                  {bar?.average != null ? <span className="aw-micro">Top pages average {Math.round(bar.average)}</span> : null}
                </Prop>
              ) : null}
              <Prop name="Words" icon="doc">
                <span className="aw-num">{words.toLocaleString("en-US")}</span>
                <span className="aw-micro">{Math.max(1, Math.round(words / 230))} min read</span>
              </Prop>
              <Prop name="Page" icon="link">
                <span className="truncate">{page}</span>
              </Prop>
              {piece?.due_date ? <Prop name={live ? "Published" : "Publish date"} icon="calendar">{day(piece.due_date)}</Prop> : null}
              {origin?.source ? (
                <Prop name="Source" icon="note">
                  <SourceTag source={origin.source} url={origin.source_url} />
                </Prop>
              ) : null}
            </dl>
          }
        />
      </article>

      {versions ? (
        <SidePanel title="Versions" onClose={() => setVersions(false)}>
          <DocHistory sb={sb} workspaceId={auth.workspaceId} docId={doc.id} editor={editor} title={title} words={words} me={me} canEdit={canEdit} stamp={versionStamp} />
        </SidePanel>
      ) : null}
      {exportAt ? (
        <Pop anchor={exportAt} onClose={() => setExportAt(null)} width={200} label="Export">
          <div className="aw-pop__list" role="menu">
            {exports.map((x) => (
              <button key={x.id} type="button" role="menuitem" className="aw-pop__opt" onClick={x.run}>
                {x.label}
              </button>
            ))}
          </div>
        </Pop>
      ) : null}
      {publishing ? <PublishPanel key={loads} sb={sb} auth={auth} docId={doc.id} brandId={brandId} title={title} html={html} onClose={() => setPublishing(false)} /> : null}
    </div>
  );
}
