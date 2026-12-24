"use client";

// The article to read or edit, with Versions, Export and Publish: as a page with its properties, or inside its piece's
// page on the Content plan, which has them already.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { docToText, docWords } from "@/lib/articleGrid";
import { docToMarkdown } from "@/lib/articles";
import { BLOCK_INFO, BLOCK_KINDS } from "@/lib/blockTemplates";
import { wordFile } from "@/lib/briefDoc";
import { getDocMeta, getGuideline, type Doc, type DocMeta, type Site } from "@/lib/db";
import { AUTO_EVERY_MS, listVersions, saveVersion, whoAmI, type Me } from "@/lib/docCollab";
import { contentScore } from "@/lib/draftTerms";
import type { RunAuth } from "@/lib/runner";
import type { BrandGuideline } from "@/lib/writerTypes";
import { countWords, NEW_BLOCK_EVENT, PlainEditor, type SaveState } from "../content/PlainEditor";
import { Pop } from "../Pickers";
import { PublishPanel } from "../research/PublishPanel";
import { brandTables } from "../research/Writer";
import { exportClean } from "../research/writerNodes";
import { Button, Chevron, ErrorNote, SidePanel, Tag } from "../ui";
import { I, Icon } from "../zippie/Cards";
import { CommandMenu, modKey, type Command } from "./CommandMenu";
import { DocHistory } from "./DocHistory";
import { rangesOf, SourceTag, useBar, type ScoreInput } from "./parts";

/** The bar above a piece: back to the plan, its title (cut short before the bar wraps), a tag after it, and actions. */
export function Back({ onBack, title, tag, children }: { onBack: () => void; title: string; tag?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex min-w-0 flex-1 basis-60 items-center gap-2">
        <Button variant="ghost" size="sm" className="shrink-0" onClick={onBack}>
          <Chevron dir="left" size={12} /> Content plan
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
 * With frame "piece" it draws only the editor and its tools: the piece's page has the way back, the title's place
 * (titleAt), the properties, and a place for the article's own facts (factsAt).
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
  frame = "page",
  titleAt,
  factsAt,
  toolsAt,
  countAt,
  publishing: publishAsked,
  onPublishing,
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
  frame?: "page" | "piece";
  /** In a piece: the page's heading, which holds the title's box. */
  titleAt?: HTMLElement | null;
  /** In a piece: the list that shows the score, words, page and source. */
  factsAt?: HTMLElement | null;
  /** In a piece: the page's bar, which holds the tools. */
  toolsAt?: HTMLElement | null;
  /** In a piece: the line over the text, which counts its words. */
  countAt?: HTMLElement | null;
  /** In a piece: whether Publish is open. The page's own button opens it. */
  publishing?: boolean;
  onPublishing?: (open: boolean) => void;
}) {
  const [guideline, setGuideline] = useState<BrandGuideline | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [state, setState] = useState<{ s: SaveState; note?: string }>({ s: "saved" });
  const [title, setTitle] = useState(doc.title);
  const [words, setWords] = useState(() => docWords(doc.content));
  const [points, setPoints] = useState<number | null>(null);
  const [publishHere, setPublishHere] = useState(false);
  const publishing = publishAsked ?? publishHere;
  const setPublishing = onPublishing ?? setPublishHere;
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

  const inPiece = frame === "piece";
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
      { group: "Go to", label: "Content plan", run: onBack },
    ];
  };

  const live = piece?.status === "published";
  const tag = STATUS_TAG[piece?.status ?? ""] ?? { label: "Ready", tone: "brand" as const };
  const page = slug ? `${site.domain}/${slug.replace(/^\/+/, "")}` : site.domain;

  const tools = (
    <>
      <span role="status" className="flex items-center gap-1.5 px-1 text-note whitespace-nowrap text-muted">
        <i className={`inline-block h-1.5 w-1.5 rounded-full ${state.s === "error" ? "bg-neg" : state.s === "saving" ? "bg-warn" : "bg-pos"}`} aria-hidden="true" />
        {state.note || (state.s === "error" ? "Not saved" : state.s === "saving" ? "Saving" : "Saved")}
      </span>
      <Button variant="ghost" size="sm" onClick={() => setVersions(true)}>
        Versions
      </Button>
      <Button variant="ghost" size="sm" aria-haspopup="menu" disabled={!editor} onClick={(e) => setExportAt(e.currentTarget.getBoundingClientRect())}>
        Export
      </Button>
    </>
  );
  const minutes = Math.max(1, Math.round(words / 230));
  const facts = (
    <>
      {keyword ? <Prop name="Keyword" icon="search">{keyword}</Prop> : null}
      {points !== null ? (
        <Prop name="Score" icon="bolt">
          <span className="aw-num font-semibold">{points}</span>
          {bar?.average != null ? <span className="aw-micro">Top pages average {Math.round(bar.average)}</span> : null}
        </Prop>
      ) : null}
      {inPiece ? null : (
        <Prop name="Words" icon="doc">
          <span className="aw-num">{words.toLocaleString("en-US")}</span>
          <span className="aw-micro">{minutes} min read</span>
        </Prop>
      )}
      <Prop name="Page" icon="link">
        <span className="truncate">{page}</span>
      </Prop>
    </>
  );
  const source = origin?.source ? (
  <Prop name="Source" icon="note">
    <SourceTag source={origin.source} url={origin.source_url} />
  </Prop>
) : null;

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
      {inPiece ? (
        toolsAt ? (
          createPortal(
            <>
              {tools}
              {canEdit && live ? (
                <Button variant="ghost" size="sm" disabled={!editor} onClick={() => setPublishing(true)}>
                  Update
                </Button>
              ) : null}
            </>,
            toolsAt,
          )
        ) : null
      ) : (
        <Back onBack={onBack} title={title || "Untitled"}>
          {tools}
          {canEdit ? (
            <Button variant="primary" size="sm" disabled={!editor} onClick={() => setPublishing(true)}>
              {live ? "Update" : "Publish"}
            </Button>
          ) : null}
        </Back>
      )}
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
          titleAt={inPiece ? titleAt : undefined}
          header={
            inPiece ? undefined : (
              <dl className="aw-props-list">
                <Prop name="Status" icon="status">
                  <Tag tone={tag.tone}>{tag.label}</Tag>
                  {live && piece?.url ? (
                    <a className="aw-text-link truncate" href={piece.url} target="_blank" rel="noopener noreferrer">
                      View post ↗
                    </a>
                  ) : null}
                </Prop>
                {facts}
                {piece?.due_date ? <Prop name={live ? "Published" : "Publish date"} icon="calendar">{day(piece.due_date)}</Prop> : null}
                {source}
              </dl>
            )
          }
        />
      </article>

      {inPiece && factsAt
        ? createPortal(
            <>
              {facts}
              {source}
            </>,
            factsAt,
          )
        : null}
      {inPiece && countAt ? createPortal(`${words.toLocaleString("en-US")} ${words === 1 ? "word" : "words"} · ${minutes} min read`, countAt) : null}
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
