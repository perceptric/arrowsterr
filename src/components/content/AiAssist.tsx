"use client";

import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { post } from "../research/shared";
import { ErrorNote, toast } from "../ui";

// The AI actions on an article's paragraphs: Rewrite, Expand and Shorten the selected paragraphs, or work one of the
// brief's terms into the paragraph at the cursor (the Score panel's Terms). The AI's suggestion shows under the text,
// and nothing in the article changes until Replace. Try again asks once more; Discard drops it.

export type AssistKind = "rewrite" | "expand" | "shorten" | "term";
type Ask = { kind: AssistKind; term?: string; from: number; to: number; passage: string; heading: string };
export type AssistState = { ask: Ask; status: "loading" } | { ask: Ask; status: "ready"; html: string; note: string } | { ask: Ask; status: "error"; error: string };
export type Assist = {
  state: AssistState | null;
  /** Ask for a suggestion. False, with a toast saying why, when there's no paragraph to work on. */
  run: (kind: AssistKind, term?: string) => boolean;
  replace: () => void;
  discard: () => void;
  again: () => void;
};

const INSTRUCTION: Record<AssistKind, (term: string) => string> = {
  rewrite: () => "Rewrite it to read better: short sentences and plain words. Keep the meaning and the facts.",
  expand: () => "Expand it with one or two more sentences of useful detail from the brief and what we know. Never add a fact you can't support. Use [brackets] for facts only the brand knows.",
  shorten: () => "Cut it to about half the words. Keep the main point and the facts.",
  term: (term) => `Work the term "${term}" into it once or twice, where it reads naturally. Change as little as you can.`,
};
const LABEL: Record<AssistKind, (term: string) => string> = {
  rewrite: () => "Rewrite",
  expand: () => "Expand",
  shorten: () => "Shorten",
  term: (term) => `Work in “${term}”`,
};
/** The blocks the AI may rewrite: text only, so a heading, table or interactive block is never lost. */
const TEXT_BLOCKS = new Set(["paragraph", "bulletList", "orderedList", "blockquote"]);
/** The most of the article the AI reads for context, as the route takes it. */
const DOC_TEXT = 14_000;
/** Room between the text and the suggestion under it. */
const GAP = 12;
const NO_TEXT = "Click into a paragraph, or select the paragraphs to change.";

const passageOf = (editor: Editor, from: number, to: number): string => editor.state.doc.textBetween(from, to, "\n\n", " ").trim();

/** The top-level blocks the selection touches, when all of them are text, with the heading they sit under. */
function blocksAt(editor: Editor): Omit<Ask, "kind" | "term"> | null {
  const { $from, $to } = editor.state.selection;
  if ($from.depth < 1) return null;
  const from = $from.before(1);
  const to = $to.depth < 1 ? $from.after(1) : $to.after(1);
  const doc = editor.state.doc;
  const kinds: string[] = [];
  let heading = "";
  doc.forEach((node, offset) => {
    if (offset >= from && offset < to) kinds.push(node.type.name);
    if (offset < from && node.type.name === "heading") heading = node.textContent.trim();
  });
  const passage = passageOf(editor, from, to);
  return passage && kinds.every((k) => TEXT_BLOCKS.has(k)) ? { from, to, passage, heading } : null;
}

/** The AI actions for one article. Hand the result to PlainEditor (its buttons and card) and to the Score panel. */
export function useAiAssist(editor: Editor | null, auth: RunAuth, siteId: string, docId: string): Assist {
  const [state, setState] = useState<AssistState | null>(null);
  const latest = useRef(0);

  const ask = useCallback(
    async (a: Ask) => {
      if (!editor) return;
      const mine = ++latest.current;
      setState({ ask: a, status: "loading" });
      try {
        const out = await post<{ html: string; note: string }>(auth, "/api/writer/agent", {
          siteId,
          docId,
          task: "rewrite",
          passage: a.passage,
          heading: a.heading,
          instruction: INSTRUCTION[a.kind](a.term ?? ""),
          docText: editor.getText().slice(0, DOC_TEXT),
        });
        if (mine === latest.current) setState({ ask: a, status: "ready", html: out.html, note: out.note });
      } catch (e) {
        if (mine === latest.current) setState({ ask: a, status: "error", error: errorText(e) });
      }
    },
    [editor, auth, siteId, docId],
  );

  const run = useCallback(
    (kind: AssistKind, term?: string) => {
      const at = editor ? blocksAt(editor) : null;
      if (!at) {
        toast(NO_TEXT, "error");
        return false;
      }
      void ask({ ...at, kind, term });
      return true;
    },
    [editor, ask],
  );

  const replace = useCallback(() => {
    if (!editor || state?.status !== "ready") return;
    const { from, to, passage } = state.ask;
    const fits = to <= editor.state.doc.content.size && passageOf(editor, from, to) === passage;
    if (!fits) {
      setState({ ask: state.ask, status: "error", error: "The text changed since you asked. Try again." });
      return;
    }
    editor.chain().focus().insertContentAt({ from, to }, state.html).run();
    setState(null);
  }, [editor, state]);

  const discard = useCallback(() => {
    latest.current++;
    setState(null);
  }, []);

  const again = useCallback(() => {
    if (state) void ask(state.ask);
  }, [state, ask]);

  return { state, run, replace, discard, again };
}

/** The suggestion's text, read without running it: one entry per paragraph, list items on their own lines. */
function previewOf(html: string): string[] {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const lines = [...body.children].map((el) => (el.tagName === "UL" || el.tagName === "OL" ? [...el.children].map((li) => `• ${li.textContent?.trim() ?? ""}`).join("\n") : (el.textContent?.trim() ?? "")));
  const shown = lines.filter(Boolean);
  return shown.length ? shown : [body.textContent?.trim() ?? ""];
}

/** Rewrite, Expand and Shorten in the editor's toolbar, ready when text is selected. */
export function AssistButtons({ editor, assist }: { editor: Editor; assist: Assist }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    editor.on("selectionUpdate", on);
    return () => {
      editor.off("selectionUpdate", on);
    };
  }, [editor]);
  const picked = !editor.state.selection.empty;
  const busy = assist.state?.status === "loading";
  const kinds: AssistKind[] = ["rewrite", "expand", "shorten"];
  return (
    <span className="flex items-center gap-1" role="group" aria-label="AI">
      <span className="mx-1 h-5 w-px bg-rule" aria-hidden="true" />
      {kinds.map((k) => (
        <button key={k} type="button" className="aw-tool" title={`${LABEL[k]("")} the selected paragraphs with AI`} disabled={!picked || busy} onMouseDown={(e) => e.preventDefault()} onClick={() => assist.run(k)}>
          {LABEL[k]("")}
        </button>
      ))}
    </span>
  );
}

/** The suggestion under the text it would replace, inside the editor's canvas. */
export function AssistCard({ editor, canvas, assist }: { editor: Editor; canvas: React.RefObject<HTMLDivElement | null>; assist: Assist }) {
  const { state } = assist;
  const card = useRef<HTMLDivElement | null>(null);
  const [top, setTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!state) return;
    const place = () => {
      const box = canvas.current?.getBoundingClientRect();
      const at = Math.min(state.ask.to, editor.state.doc.content.size);
      if (box) setTop(editor.view.coordsAtPos(at, -1).bottom - box.top + GAP);
    };
    place();
    editor.on("update", place);
    window.addEventListener("resize", place);
    return () => {
      editor.off("update", place);
      window.removeEventListener("resize", place);
    };
  }, [editor, canvas, state]);
  useEffect(() => {
    if (state?.status === "ready") card.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [state?.status]);
  if (!state || top === null) return null;
  const label = LABEL[state.ask.kind](state.ask.term ?? "");
  return (
    <div ref={card} role="dialog" aria-label={`AI suggestion: ${label}`} className="absolute right-6 left-6 z-30 mx-auto flex max-w-[760px] flex-col gap-3 rounded-aw-lg border border-rule bg-white p-4 shadow-aw-lg sm:right-14 sm:left-14" style={{ top }}>
      <span className="text-[12px] font-medium text-muted">{label}</span>
      {state.status === "loading" ? (
        <span className="flex items-center gap-2 text-[13px] text-muted" role="status">
          <span className="aw-spin" aria-hidden="true" />
          Writing a suggestion
        </span>
      ) : null}
      {state.status === "error" ? <ErrorNote error={state.error} className="text-[13px]" /> : null}
      {state.status === "ready" ? (
        <>
          <div className="flex flex-col gap-2 text-[15px] leading-relaxed whitespace-pre-line text-ink">
            {previewOf(state.html).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {state.note ? <span className="text-[12px] text-muted">{state.note}</span> : null}
        </>
      ) : null}
      <span className="flex flex-wrap items-center gap-2">
        {state.status === "ready" ? (
          <button type="button" className="aw-btn aw-btn--secondary aw-btn--sm" onClick={assist.replace}>
            Replace
          </button>
        ) : null}
        {state.status === "loading" ? null : (
          <button type="button" className="aw-btn aw-btn--ghost aw-btn--sm" onClick={assist.again}>
            Try again
          </button>
        )}
        <button type="button" className="aw-btn aw-btn--ghost aw-btn--sm" onClick={assist.discard}>
          {state.status === "loading" ? "Cancel" : "Discard"}
        </button>
      </span>
    </div>
  );
}
