import { mergeAttributes, Node } from "@tiptap/react";
import { BLOCK_INFO, readBlock } from "@/lib/blockTemplates";

/**
 * A note to the writer. An old-style one is kept so older drafts still open, and never shows in the draft. One the
 * visual agent leaves (kind "visual", visuals/place.ts) shows in yellow where it belongs, until someone deletes it.
 * A note is read, not typed in: it's one unit, like an image, and its inline text is shown as it is.
 */
export const Note = Node.create({
  name: "note",
  group: "block",
  content: "inline*",
  defining: true,
  atom: true,
  isolating: true,
  selectable: true,
  addAttributes: () => ({
    kind: { default: "", parseHTML: (el) => el.getAttribute("data-kind") ?? "", renderHTML: (a) => (a.kind ? { "data-kind": a.kind } : {}) },
  }),
  parseHTML: () => [{ tag: "aside[data-note]" }],
  // data-note comes first: exportClean finds notes by it.
  renderHTML: ({ HTMLAttributes }) => ["aside", mergeAttributes({ "data-note": "", class: "aw-note" }, HTMLAttributes), 0],
  addNodeView:
    () =>
    ({ node }) => {
      const dom = document.createElement("aside");
      dom.className = "aw-note";
      dom.setAttribute("data-note", "");
      if (node.attrs.kind) dom.setAttribute("data-kind", String(node.attrs.kind));
      dom.contentEditable = "false";
      dom.textContent = node.textContent;
      return { dom };
    },
});

const EMBED_MAX_H = 1400; // the tallest an interactive element's frame grows in the editor, in px
const EMBED_PAD = 4; // room under its content, so no scrollbar shows in the frame

/** An interactive element an agent coded: HTML, CSS and JavaScript, run in a sandbox in the editor and exported as is. */
export const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ({ html: { default: "" } }),
  parseHTML: () => [{ tag: "div[data-embed]", getAttrs: (el) => ({ html: decodeURIComponent((el as HTMLElement).getAttribute("data-embed") ?? "") }) }],
  renderHTML: ({ node }) => ["div", { "data-embed": encodeURIComponent(String(node.attrs.html ?? "")) }],
  addNodeView:
    () =>
    ({ node, getPos, editor }) => {
      const dom = document.createElement("div");
      dom.className = "aw-embed";
      dom.contentEditable = "false";
      const tag = document.createElement("span");
      tag.className = "aw-embed__tag";
      const block = readBlock(String(node.attrs.html ?? ""));
      tag.textContent = block ? BLOCK_INFO[block.kind].label : "Interactive element";
      // A block made from the slash menu can be opened again: the editor around it listens for aw-block-edit.
      if (block && editor.isEditable) {
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "aw-embed__edit";
        edit.textContent = "Edit";
        edit.setAttribute("aria-label", `Edit ${BLOCK_INFO[block.kind].label.toLowerCase()}`);
        edit.addEventListener("mousedown", (e) => e.preventDefault());
        edit.addEventListener("click", () => {
          const pos = typeof getPos === "function" ? getPos() : undefined;
          if (typeof pos === "number") dom.dispatchEvent(new CustomEvent("aw-block-edit", { bubbles: true, detail: { pos, html: String(node.attrs.html ?? "") } }));
        });
        tag.append(" ", edit);
      }
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("title", "Interactive element");
      frame.srcdoc = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;font-family:system-ui,sans-serif">${node.attrs.html}<script>new ResizeObserver(()=>parent.postMessage({awh:document.documentElement.scrollHeight},"*")).observe(document.body)</script></body>`;
      const fit = (e: MessageEvent) => {
        if (e.source === frame.contentWindow && typeof e.data?.awh === "number") frame.style.height = `${Math.min(EMBED_MAX_H, e.data.awh + EMBED_PAD)}px`;
      };
      window.addEventListener("message", fit);
      dom.append(tag, frame);
      return { dom, destroy: () => window.removeEventListener("message", fit) };
    },
});

// A note to the writer, with what's inside it: matches '<aside data-note="" class="aw-note">Add a chart</aside>', not
// '<aside class="tip">Keep</aside>'. https://regex101.com/?flavor=javascript&regex=%3Caside%20data-note%5B%5E%3E%5D%2A%3E%5B%5Cs%5CS%5D%2A%3F%3C%5C%2Faside%3E&testString=%3Caside%20data-note%3D%22%22%20class%3D%22aw-note%22%3EAdd%20a%20chart%3C%2Faside%3E%0A%3Caside%20class%3D%22tip%22%3EKeep%3C%2Faside%3E
const NOTE_HTML = /<aside data-note[^>]*>[\s\S]*?<\/aside>/g;
// An interactive element's placeholder, with its code URL-encoded in data-embed: matches
// '<div data-embed="%3Cp%3Ehi%3C%2Fp%3E"></div>', not '<div class="x"></div>'. https://regex101.com/?flavor=javascript&regex=%3Cdiv%20data-embed%3D%22%28%5B%5E%22%5D%2A%29%22%3E%3C%5C%2Fdiv%3E&testString=%3Cdiv%20data-embed%3D%22%253Cp%253Ehi%253C%252Fp%253E%22%3E%3C%2Fdiv%3E%0A%3Cdiv%20class%3D%22x%22%3E%3C%2Fdiv%3E
const EMBED_HTML = /<div data-embed="([^"]*)"><\/div>/g;

/** The draft as clean HTML: no notes, and interactive elements as their own code. */
export const exportClean = (html: string) =>
  html.replace(NOTE_HTML, "").replace(EMBED_HTML, (_, x: string) => decodeURIComponent(x));
