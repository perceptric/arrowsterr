"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import Table from "@tiptap/extension-table";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import TableRow from "@tiptap/extension-table-row";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { visualAgentOn } from "@/lib/aiSettings";
import { getDoc, saveDoc, saveDocIf, type Doc, type DocMeta } from "@/lib/db";
import { saveVersion } from "@/lib/docCollab";
import { DocSaver, KEPT_LABEL, type DocCopy } from "@/lib/docSaver";
import { closeDoc, holdWords, spares } from "@/lib/openDoc";
import type { RunAuth } from "@/lib/runner";
import { BLOCK_INFO, BLOCK_KINDS, readBlock, type BlockKind, type BlockSpec } from "@/lib/blockTemplates";
import { BlockDialog, useBlockKit } from "./BlockDialog";
import { CommentHighlight } from "./commentHighlight";
import { SLASH, SlashMenu, slashKeysExtension } from "./SlashMenu";
import { docWords } from "@/lib/articleGrid";
import { Embed, Note } from "../research/writerNodes";
import { post } from "../research/shared";
import { usePoll } from "../writer/parts";
import { Button, toast } from "../ui";
import { VisualImage } from "./VisualImage";
import { AssistButtons, AssistCard, type Assist } from "./AiAssist";
import { NOT_READY, errorText, httpError } from "@/lib/errors";

// The plain editor in Content: a page editor. Text, headings, lists, links, images, tables and interactive blocks.
// It saves as you type. Its only AI is what the page hands it: Add visuals, and in Drafts the paragraph actions (AiAssist.tsx).

// The interactive blocks (blockTemplates.ts) come after the text choices: /calc, /faq, /chart and so on.
const PLAIN_SLASH = [
  ...SLASH.filter((s) => !s.ai),
  ...BLOCK_KINDS.map((k) => ({ id: `block:${k}`, label: BLOCK_INFO[k].label, hint: BLOCK_INFO[k].hint, keys: BLOCK_INFO[k].keys, icon: "◆" })),
];
/** Ask the open article's editor to add a block, from outside it (the command menu). */
export const NEW_BLOCK_EVENT = "aw-block-new";
/** The words in the open article, counted like everywhere else (docWords). */
export const countWords = (ed: Editor) => docWords(ed.getJSON());

/** The article's opening H1, when it has one: that heading is the title, so no second title box shows above it. */
const leadH1 = (content: unknown): string | null => {
  const first = (content as { content?: { type?: string; attrs?: { level?: number }; content?: { text?: string }[] }[] } | null)?.content?.[0];
  return first?.type === "heading" && first.attrs?.level === 1 ? (first.content ?? []).map((t) => t.text ?? "").join("").trim() : null;
};

/** Puts new text in the article's opening H1. On a page the H1 is hidden and edited from the title above the properties. */
const setLeadH1 = (ed: Editor, text: string) => {
  ed.chain()
    .command(({ tr }) => {
      const size = tr.doc.child(0).content.size;
      if (text) tr.insertText(text, 1, 1 + size);
      else tr.delete(1, 1 + size);
      return true;
    })
    .run();
};

export type SaveState = "saved" | "saving" | "error";

/** Room kept around the caret as it moves: clear of the sticky toolbar on top and Zippie's chat bar floating at the bottom. */
const CARET_ROOM = { top: 120, bottom: 160, left: 0, right: 0 };
/** The pause in typing before the article saves. */
const SAVE_DELAY_MS = 1200;
/** How often the editor asks how a visuals run is going. */
const VISUALS_POLL_MS = 5000;
const KEPT_NOTE = "What you typed meanwhile is in Versions.";

/** The article's latest visual agent run (api/visuals). */
type VisualsStatus = { status: "none" | "running" | "done" | "failed"; placed?: number; notes?: number };

async function visualsStatus(auth: RunAuth, docId: string): Promise<VisualsStatus> {
  const q = new URLSearchParams({ workspaceId: auth.workspaceId, docId });
  const res = await fetch(`/api/visuals?${q}`, { headers: { Authorization: `Bearer ${await auth.token()}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw httpError(res.status, data);
  return data as VisualsStatus;
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** What a finished run did, for the note that shows when the article loads again. */
function visualsNote(s: VisualsStatus): string {
  if (s.status === "failed") return "Visuals stopped before they finished. What was made is in the article.";
  const placed = s.placed ?? 0;
  const notes = s.notes ?? 0;
  if (!placed && !notes) return "Visuals are done. Nothing here needed one.";
  const made = placed ? `Added ${count(placed, "visual")}` : "No visuals added";
  return notes ? `${made}, and ${count(notes, "note")} on what else to add.` : `${made}.`;
}

/** The article's text editor. editor() hands the parent the live editor, for export and publishing. */
export function PlainEditor({
  sb,
  auth,
  doc,
  canEdit,
  onSaved,
  onEditor,
  onState,
  onComment,
  onReloaded,
  assist,
  page = false,
  header,
  titleAt,
}: {
  sb: SupabaseClient;
  auth: RunAuth;
  doc: Doc;
  canEdit: boolean;
  onSaved: (meta: DocMeta) => void;
  onEditor: (ed: Editor | null) => void;
  onState: (s: SaveState, note?: string) => void;
  /** Start a comment on the selected text. Leave out to hide the Comment button. */
  onComment?: (quote: string) => void;
  /** The article loaded again from the server (after visuals went in): anything else holding a copy reads it again. */
  onReloaded?: () => void;
  /** The AI paragraph actions (useAiAssist). Leave out for an editor with none. */
  assist?: Assist;
  /** The article as a page (Drafts): no frame and no toolbar. Formatting is by keys and the / menu. */
  page?: boolean;
  /** On a page: what sits under the title and above the text, such as the article's properties. */
  header?: React.ReactNode;
  /** On a page: the heading elsewhere on it that holds the title's box, in place of one above the text. */
  titleAt?: HTMLElement | null;
}) {
  const workspaceId = auth.workspaceId;
  const [title, setTitle] = useState(doc.title);
  const [hasH1, setHasH1] = useState(() => leadH1(doc.content) !== null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleRef = useRef(title);
  const canvas = useRef<HTMLDivElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const uploadRef = useRef<(files: File[], at?: number) => void>(() => {});
  // A plain box the slash menu fills with its key handler, read by the editor plugin.
  const [slashKeys] = useState<{ current: ((e: KeyboardEvent) => boolean) | null }>(() => ({ current: null }));
  const [slashExt] = useState(() => slashKeysExtension(slashKeys));
  // The block being added (at) or changed (pos), with its settings open.
  const [block, setBlock] = useState<{ kind: BlockKind; initial?: BlockSpec[BlockKind]; pos?: number; at?: number } | null>(null);
  const kit = useBlockKit(sb, workspaceId, doc.site_id);

  // Saving beside other writers (docSaver.ts): a visuals run's finish writes the article on the server
  // (visuals/server.ts), and so can another tab or the Drafts grid. Every save lands only on the copy this editor last
  // loaded or saved. When the article changed in between, the editor loads the newer copy instead of writing over it,
  // and keeps its own unsaved edits in History (reload). Saves run one after another, so two never race.
  const [saver] = useState(
    () =>
      new DocSaver<Doc>(
        {
          saveIf: (d, since) => saveDocIf(sb, doc.id, d, since),
          save: (d) => saveDoc(sb, doc.id, d),
          load: () => getDoc(sb, doc.id),
          keep: async (d) => void (await saveVersion(sb, { workspaceId, docId: doc.id, ...d, label: KEPT_LABEL, me: null })),
          hold: (spare) => holdWords(doc.id, spare),
        },
        doc.updated_at || null,
      ),
  );
  const following = useRef(false); // a visuals run is going on this article
  const kept = useRef(false); // edits went to History on a reload, and the person hasn't been told yet
  const reloadRef = useRef<() => Promise<void>>(async () => {});
  const copyOf = (ed: Editor): DocCopy => ({ title: titleRef.current || "Untitled", content: ed.getJSON() as Record<string, unknown>, words: countWords(ed) });

  /** Write the editor's copy now, after any save already going. */
  const write = useCallback(
    async (ed: Editor) => {
      try {
        const out = await saver.write(() => copyOf(ed));
        // A newer copy is on the server (the visual agent's, another tab's): load it rather than write over it.
        if (out.kind === "missed") return void reloadRef.current();
        if (out.kind !== "saved") return;
        spares.forget(doc.id);
        onState("saved");
        onSaved({ id: doc.id, site_id: doc.site_id, calendar_item_id: doc.calendar_item_id, title: out.copy.title, words: out.copy.words, updated_at: out.at });
      } catch {
        onState("error");
      }
    },
    [saver, doc.id, doc.site_id, doc.calendar_item_id, onSaved, onState],
  );

  // The same save path as the Agentic Writer: the whole draft, a moment after typing stops.
  const save = useCallback(
    (ed: Editor) => {
      if (!canEdit || saver.reloading) return;
      saver.edit();
      if (timer.current) clearTimeout(timer.current);
      onState("saving");
      timer.current = setTimeout(() => {
        timer.current = null;
        void write(ed);
      }, SAVE_DELAY_MS);
    },
    [canEdit, onState, write, saver],
  );

  const editor = useEditor({
    immediatelyRender: false,
    editable: canEdit,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] } }),
      Link.configure({ openOnClick: false }),
      VisualImage.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === "heading" ? "Heading" : "Type / for headings, lists, images and tables") }),
      Note,
      Embed,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      slashExt,
      CommentHighlight,
    ],
    content: doc.content && Object.keys(doc.content).length ? doc.content : undefined,
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": "Article text" },
      scrollThreshold: CARET_ROOM,
      scrollMargin: CARET_ROOM,
      // Paste or drop pictures straight into the article.
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        uploadRef.current(files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        event.preventDefault();
        uploadRef.current(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const h1 = leadH1(ed.getJSON());
      setHasH1(h1 !== null);
      if (h1) {
        titleRef.current = h1;
        setTitle(h1);
      }
      save(ed);
    },
  });

  useEffect(() => {
    onEditor(editor);
    return () => onEditor(null);
  }, [editor, onEditor]);
  // Save what's pending when the article closes, after any save already going. A copy that is no longer the latest
  // goes to History rather than over the newer one.
  useEffect(() => {
    if (!editor) return;
    saver.open();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      let d: DocCopy | null = null;
      try {
        d = copyOf(editor);
      } catch {
        // The editor is already gone. What was typed before the last pause is saved.
      }
      closeDoc(doc.id, saver.close(d));
    };
  }, [editor, saver, doc.id]);
  // Closing or reloading the tab: save now, let the browser ask first, and hold the words in case the save never lands.
  useEffect(() => {
    if (!editor || !canEdit) return;
    const ask = (e: BeforeUnloadEvent) => {
      if (!saver.unsaved) return;
      e.preventDefault();
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      void write(editor);
    };
    const hold = () => saver.unsaved && holdWords(doc.id, { copy: copyOf(editor), since: saver.stamp });
    window.addEventListener("beforeunload", ask);
    window.addEventListener("pagehide", hold);
    return () => {
      window.removeEventListener("beforeunload", ask);
      window.removeEventListener("pagehide", hold);
    };
  }, [editor, canEdit, saver, doc.id, write]);

  // Add visuals (api/visuals), when the workspace has the visual agent (ai_settings.visualAgent): the agent works on
  // the saved article in the background. The editor follows a run it started, one already going when it opened
  // (Write draft, Zippie or MCP started it), or one a save ran into, and loads the article again when the run is done.
  const authRef = useRef(auth);
  useEffect(() => {
    authRef.current = auth;
  });
  const [agentOn, setAgentOn] = useState(false);
  const [visuals, setVisuals] = useState<"idle" | "starting" | "running">("idle");
  const follow = useCallback(() => {
    following.current = true;
    setVisuals("running");
  }, []);
  /** True when a visuals run is going on this article now. */
  const runGoing = useCallback(async () => {
    try {
      return (await visualsStatus(authRef.current, doc.id)).status === "running";
    } catch {
      return false;
    }
  }, [doc.id]);
  /**
   * Load the article as the server has it now, in place of this copy: when a visuals run is done (done says how it
   * went), or when a save found a newer copy. Typing pauses while it loads, and edits not saved yet are kept in History
   * first, so nothing is written over and nothing is lost. Says what happened in a note.
   */
  async function reload(done?: VisualsStatus): Promise<void> {
    if (!editor || saver.reloading || saver.closed) return;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    editor.setEditable(false, false);
    try {
      const out = await saver.reload(
        () => copyOf(editor),
        (fresh) => {
          // Not an undo step: undo can't bring the old copy back over the new one. The cursor goes to the top, so no
          // image is left picked by chance.
          editor
            .chain()
            .setMeta("addToHistory", false)
            .setContent(fresh.content && Object.keys(fresh.content).length ? fresh.content : "", false)
            .command(({ tr }) => {
              tr.setSelection(Selection.findFrom(tr.doc.resolve(0), 1, true) ?? Selection.atStart(tr.doc));
              return true;
            })
            .run();
          titleRef.current = fresh.title;
          setTitle(fresh.title);
          setHasH1(leadH1(fresh.content) !== null);
          onSaved({ id: fresh.id, site_id: fresh.site_id, calendar_item_id: fresh.calendar_item_id, title: fresh.title, words: fresh.words, updated_at: fresh.updated_at });
        },
      );
      if (!out) return;
      if (out.kept) kept.current = true;
      onState("saved");
      onReloaded?.();
      // A save found a newer copy: when a visuals run is going (Zippie, MCP or another tab started it), follow it.
      if (!done && !following.current && agentOn && (await runGoing())) follow();
      // While a run is going, its own note comes when it's done, and says where the edits went.
      if (!done && following.current) return;
      const note = done ? visualsNote(done) : "A newer copy of the article was saved, so it loaded here.";
      toast(`${note}${kept.current ? ` ${KEPT_NOTE}` : ""}`, done?.status === "failed" ? "error" : "ok");
      kept.current = false;
    } catch (e) {
      // This copy stays, and its stamp is still the old one, so it can't write over the newer one. The next save tries
      // again.
      onState("error", "Couldn't load the new version");
      toast(errorText(e), "error");
    } finally {
      if (!saver.closed) editor.setEditable(canEdit, false);
    }
  }
  useEffect(() => {
    reloadRef.current = reload;
  });

  useEffect(() => {
    if (!canEdit) return;
    let on = true;
    void (async () => {
      const yes = await visualAgentOn(sb, workspaceId);
      if (!on) return;
      setAgentOn(yes);
      if (yes && (await runGoing()) && on) follow();
    })();
    return () => {
      on = false;
    };
  }, [canEdit, sb, workspaceId, runGoing, follow]);
  const checking = useRef(false);
  usePoll(visuals === "running", VISUALS_POLL_MS, async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const s = await visualsStatus(authRef.current, doc.id);
      // A reload already going (a save found the run's copy) finishes first; the next poll takes it from there.
      if (s.status === "running" || saver.reloading) return;
      following.current = false;
      setVisuals("idle");
      if (s.status !== "none") await reload(s);
    } catch {
      // Asked again on the next poll.
    } finally {
      checking.current = false;
    }
  });

  async function addVisuals() {
    if (!editor || visuals !== "idle") return;
    setVisuals("starting");
    // The run reads the article as saved, so what's typed goes first.
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    await write(editor);
    if (saver.dirty || saver.reloading) {
      setVisuals("idle");
      toast("The article isn't saved yet, so visuals didn't start. Try again in a moment.", "error");
      return;
    }
    try {
      await post<{ runId: string; started: boolean }>(authRef.current, "/api/visuals", { docId: doc.id });
      follow();
    } catch (e) {
      setVisuals("idle");
      toast(errorText(e), "error");
    }
  }

  /** Upload pictures to the article's folder and put them in. Alt text starts empty: pick the image to write it. */
  async function upload(files: File[], at?: number) {
    if (!editor || !canEdit) return;
    for (const f of files) {
      if (f.size > 10 * 1024 * 1024) {
        onState("error", `${f.name} is over 10 MB.`);
        continue;
      }
      onState("saving", `Uploading ${f.name}...`);
      const path = `${workspaceId}/${doc.id}/${Date.now()}-${f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")}`;
      const { error } = await sb.storage.from("doc-images").upload(path, f, { contentType: f.type, upsert: false });
      if (error) {
        onState("error", /bucket|not found/i.test(error.message) ? NOT_READY : error.message);
        continue;
      }
      const src = sb.storage.from("doc-images").getPublicUrl(path).data.publicUrl;
      editor
        .chain()
        .focus()
        .insertContentAt(at ?? editor.state.selection.to, { type: "image", attrs: { src, alt: "" } })
        .run();
    }
  }
  useEffect(() => {
    uploadRef.current = upload;
  });

  // Edit on a block opens its settings; the command menu can ask for a new block where the cursor is.
  useEffect(() => {
    const el = canvas.current;
    if (!editor || !canEdit || !el) return;
    const edit = (e: Event) => {
      const d = (e as CustomEvent<{ pos: number; html: string }>).detail;
      const b = readBlock(d.html);
      if (b) setBlock({ kind: b.kind, initial: b.spec, pos: d.pos });
    };
    const add = (e: Event) => {
      const kind = (e as CustomEvent<{ kind: BlockKind }>).detail?.kind;
      if (kind) setBlock({ kind, at: editor.state.selection.to });
    };
    el.addEventListener("aw-block-edit", edit);
    window.addEventListener(NEW_BLOCK_EVENT, add);
    return () => {
      el.removeEventListener("aw-block-edit", edit);
      window.removeEventListener(NEW_BLOCK_EVENT, add);
    };
  }, [editor, canEdit]);

  /** Put a finished block in: over the old one when it was changed, at the cursor when it's new. */
  function placeBlock(html: string) {
    if (!editor || !block) return;
    const pos = block.pos;
    if (typeof pos === "number" && editor.state.doc.nodeAt(pos)?.type.name === "embed") {
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          tr.setNodeMarkup(pos, undefined, { html });
          return true;
        })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt(block.at ?? editor.state.selection.to, { type: "embed", attrs: { html } })
        .run();
    }
    setBlock(null);
  }

  /** Do what a slash menu choice says, after the "/word" is taken out. */
  function slash(id: string, range: { from: number; to: number }) {
    if (!editor) return;
    const c = editor.chain().focus().deleteRange(range);
    if (id === "h1" || id === "h2" || id === "h3") c.setNode("heading", { level: Number(id[1]) }).run();
    else if (id === "p") c.setParagraph().run();
    else if (id === "bullet") c.toggleBulletList().run();
    else if (id === "numbered") c.toggleOrderedList().run();
    else if (id === "quote") c.toggleBlockquote().run();
    else if (id === "table") c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    else if (id === "divider") c.setHorizontalRule().run();
    else if (id.startsWith("block:")) {
      c.run();
      setBlock({ kind: id.slice(6) as BlockKind, at: range.from });
    } else {
      c.run();
      if (id === "image") fileInput.current?.click();
    }
  }

  const sel = editor?.state.selection;
  const picked = canEdit && sel instanceof NodeSelection && sel.node.type.name === "image" ? sel.node : null;

  const toolbar = !page || picked;
  const titleBox = (
    <textarea
      value={title}
      rows={1}
      disabled={!canEdit}
      onChange={(e) => {
        const next = e.target.value.replace(/\n/g, " ");
        setTitle(next);
        titleRef.current = next;
        if (editor && hasH1) setLeadH1(editor, next);
        else if (editor) save(editor);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !editor) return;
        e.preventDefault();
        editor.commands.focus(hasH1 ? editor.state.doc.child(0).nodeSize + 1 : "start");
      }}
      placeholder="Untitled"
      aria-label="Article title"
      className={`aw-bare ${titleAt ? "aw-piece-title" : "aw-doc-title"}`}
    />
  );
  return (
    <section className={page ? "flex min-w-0 flex-col" : "aw-frame flex min-w-0 flex-col"}>
      <div className={toolbar ? "sticky top-[57px] z-20 flex flex-wrap items-center gap-2 border-b border-rule bg-paper px-3 py-2" : "hidden"}>
        {editor && canEdit && !page ? <PlainToolbar editor={editor} onImage={() => fileInput.current?.click()} onComment={onComment} /> : <span className="flex-1" />}
        {editor && !canEdit && onComment ? <CommentButton editor={editor} onComment={onComment} /> : null}
        {editor && canEdit && assist ? <AssistButtons editor={editor} assist={assist} /> : null}
        {editor && canEdit && agentOn && !page ? (
          <Button
            variant="secondary" size="sm" className="ml-auto"
            title="Screenshots, charts and diagrams where they help the reader"
            disabled={visuals !== "idle"}
            aria-busy={visuals !== "idle" || undefined}
            onClick={() => void addVisuals()}
          >
            {visuals === "idle" ? null : <span className="aw-spin" aria-hidden="true" />}
            {visuals === "idle" ? "Add visuals" : "Adding visuals"}
          </Button>
        ) : null}
        {editor && picked ? <ImagePanel editor={editor} alt={String(picked.attrs.alt ?? "")} caption={String(picked.attrs.caption ?? "")} /> : null}
      </div>
      <input
        ref={fileInput}
        type="file"
        aria-label="Images"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) upload(files);
        }}
      />
      <div ref={canvas} className={`aw-editor aw-editor--draft relative [&_img]:h-auto [&_img]:max-w-full ${page ? "aw-editor--page" : "px-6 py-10 sm:px-14"} ${titleAt ? "aw-editor--piece" : "min-h-[75vh]"}`}>
        {page ? (
          titleAt ? (
            createPortal(titleBox, titleAt)
          ) : (
            titleBox
          )
        ) : hasH1 ? null : (
          <input
            value={title}
            disabled={!canEdit}
            onChange={(e) => {
              setTitle(e.target.value);
              titleRef.current = e.target.value;
              if (editor) save(editor);
            }}
            placeholder="Untitled"
            aria-label="Article title"
            className="mx-auto mb-6 block w-full max-w-[760px] border-0 bg-transparent px-0 text-note text-muted outline-none placeholder:text-faint"
          />
        )}
        {page ? header : null}
        <EditorContent editor={editor} />
        {editor && canEdit ? <SlashMenu editor={editor} canvas={canvas} keysRef={slashKeys} onPick={slash} items={PLAIN_SLASH} /> : null}
        {block ? <BlockDialog kind={block.kind} initial={block.initial} kit={kit} onDone={placeBlock} onClose={() => setBlock(null)} /> : null}
        {editor && canEdit && assist ? <AssistCard editor={editor} canvas={canvas} assist={assist} /> : null}
      </div>
    </section>
  );
}

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const ICON = {
  link: svg(<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />),
  image: svg(
    <>
      <rect x={3.5} y={4.5} width={17} height={15} rx={1} />
      <path d="m3.5 16 5-5 4 4 3-3 5 5" />
    </>,
  ),
  table: svg(
    <>
      <rect x={3.5} y={4.5} width={17} height={15} rx={1} />
      <path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10M15 9.5v10" />
    </>,
  ),
};

/** The picked image's alt text and caption, written into it as they're typed, and Remove. */
function ImagePanel({ editor, alt, caption }: { editor: Editor; alt: string; caption: string }) {
  const id = useId();
  const set = (attrs: { alt: string } | { caption: string }) => editor.chain().updateAttributes("image", attrs).run();
  const input = "aw-input h-8 min-w-0 flex-1 py-0 text-ui";
  return (
    <div className="aw-props w-full border-t border-rule-faint" role="group" aria-label="Image">
      <div className="aw-props__row">
        <label htmlFor={`${id}-alt`} className="aw-props__label">
          Alt text
        </label>
        <input id={`${id}-alt`} className={input} value={alt} placeholder="What the image shows, in one sentence" onChange={(e) => set({ alt: e.target.value })} />
      </div>
      <div className="aw-props__row">
        <label htmlFor={`${id}-caption`} className="aw-props__label">
          Caption
        </label>
        <input id={`${id}-caption`} className={input} value={caption} placeholder="Shown under the image" onChange={(e) => set({ caption: e.target.value })} />
        <Button variant="secondary" size="sm" aria-label="Remove image" onClick={() => editor.chain().focus().deleteSelection().run()}>
          Remove
        </Button>
      </div>
    </div>
  );
}

/** Formatting buttons. A link opens a small field in the bar instead of the browser's prompt. */
/** The selected text, trimmed and on one line, for a comment's quote. */
const selectedQuote = (editor: Editor) => {
  const { from, to } = editor.state.selection;
  return editor.state.doc.textBetween(from, to, " ", " ").replace(/\s+/g, " ").trim().slice(0, 1000);
};

/** Comment on the selected text: the only tool a viewer gets. */
function CommentButton({ editor, onComment }: { editor: Editor; onComment: (quote: string) => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    editor.on("selectionUpdate", on);
    return () => {
      editor.off("selectionUpdate", on);
    };
  }, [editor]);
  const quote = selectedQuote(editor);
  return (
    <button type="button" className="aw-tool" title="Comment on the selected text" aria-label="Comment" disabled={!quote} onMouseDown={(e) => e.preventDefault()} onClick={() => quote && onComment(quote)}>
      Comment
    </button>
  );
}

function PlainToolbar({ editor, onImage, onComment }: { editor: Editor; onImage: () => void; onComment?: (quote: string) => void }) {
  const [link, setLink] = useState<string | null>(null);
  const b = (label: React.ReactNode, on: boolean, run: () => void, title: string) => (
    <button key={title} type="button" title={title} aria-label={title} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run} className={`aw-tool ${on ? "is-on" : ""}`}>
      {label}
    </button>
  );
  const c = () => editor.chain().focus();
  const inTable = editor.isActive("table");
  function applyLink() {
    const href = (link ?? "").trim();
    if (href) c().extendMarkRange("link").setLink({ href: /^(https?:|mailto:|\/|#)/i.test(href) ? href : `https://${href}` }).run();
    setLink(null);
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {b("H1", editor.isActive("heading", { level: 1 }), () => c().toggleHeading({ level: 1 }).run(), "Heading 1")}
      {b("H2", editor.isActive("heading", { level: 2 }), () => c().toggleHeading({ level: 2 }).run(), "Heading 2")}
      {b("H3", editor.isActive("heading", { level: 3 }), () => c().toggleHeading({ level: 3 }).run(), "Heading 3")}
      {b("¶", editor.isActive("paragraph"), () => c().setParagraph().run(), "Paragraph")}
      <span className="mx-1 h-5 w-px bg-rule" />
      {b("B", editor.isActive("bold"), () => c().toggleBold().run(), "Bold")}
      {b("I", editor.isActive("italic"), () => c().toggleItalic().run(), "Italic")}
      {b("•", editor.isActive("bulletList"), () => c().toggleBulletList().run(), "Bullet list")}
      {b("1.", editor.isActive("orderedList"), () => c().toggleOrderedList().run(), "Numbered list")}
      {b("❝", editor.isActive("blockquote"), () => c().toggleBlockquote().run(), "Quote")}
      {b(ICON.link, editor.isActive("link"), () => (editor.isActive("link") ? c().unsetLink().run() : setLink(String(editor.getAttributes("link").href ?? ""))), "Link")}
      {b(ICON.image, false, onImage, "Image")}
      {b(ICON.table, inTable, () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), "Table")}
      {inTable ? (
        <>
          {b("+ Row", false, () => c().addRowAfter().run(), "Add row")}
          {b("+ Col", false, () => c().addColumnAfter().run(), "Add column")}
          {b("− Row", false, () => c().deleteRow().run(), "Delete row")}
          {b("− Col", false, () => c().deleteColumn().run(), "Delete column")}
        </>
      ) : null}
      <span className="mx-1 h-5 w-px bg-rule" />
      {b("↶", false, () => c().undo().run(), "Undo")}
      {b("↷", false, () => c().redo().run(), "Redo")}
      {onComment ? (
        <>
          <span className="mx-1 h-5 w-px bg-rule" />
          <CommentButton editor={editor} onComment={onComment} />
        </>
      ) : null}
      {link !== null ? (
        <form
          className="ml-1 flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <input
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setLink(null)}
            placeholder="https://"
            aria-label="Link to"
            className="aw-input h-8 w-56 py-0 text-ui"
          />
          <Button type="submit" variant="secondary" size="sm">
            Add link
          </Button>
        </form>
      ) : null}
    </div>
  );
}
