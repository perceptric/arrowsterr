import Image from "@tiptap/extension-image";
import type { DOMOutputSpec } from "@tiptap/pm/model";
import { figureSpec, type ImageAttrs } from "@/lib/visuals/imageNode";

// The editors' image (docs/draft-visuals-design.md, section 9): TipTap's image with a caption, the visual agent's id
// for the visual and its size. A captioned image shows as a figure with the caption under it (imageNode.ts), and a
// figure read back in (a paste, the article's own HTML) is one image again, caption and all.

/** The <img> of a matched element: the element itself, or the one inside a <figure>. */
const imgOf = (el: HTMLElement) => (el.tagName === "FIGURE" ? el.querySelector("img") : el);
const attr = (name: string) => (el: HTMLElement) => imgOf(el)?.getAttribute(name) ?? null;
const size = (name: string) => (el: HTMLElement) => {
  const n = Number(imgOf(el)?.getAttribute(name));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const captionOf = (el: HTMLElement) => (el.tagName === "FIGURE" ? el.querySelector("figcaption")?.textContent?.trim() || null : null);

export const VisualImage = Image.extend({
  addAttributes() {
    return {
      src: { default: null, parseHTML: attr("src") },
      alt: { default: null, parseHTML: attr("alt") },
      title: { default: null, parseHTML: attr("title") },
      caption: { default: null, parseHTML: captionOf },
      visualId: { default: null, parseHTML: attr("data-visual-id") },
      width: { default: null, parseHTML: size("width") },
      height: { default: null, parseHTML: size("height") },
    };
  },

  parseHTML() {
    const usable = (el: HTMLElement) => {
      const src = imgOf(el)?.getAttribute("src") ?? "";
      return src !== "" && (this.options.allowBase64 || !src.startsWith("data:"));
    };
    return [
      // A figure with one image: that image, with the figure's caption. A figure of several (a gallery) is read inside.
      { tag: "figure", getAttrs: (el) => (el.querySelectorAll("img").length === 1 && usable(el) ? null : false) },
      ...(this.parent?.() ?? []),
    ];
  },

  renderHTML({ node }) {
    const spec: DOMOutputSpec = figureSpec(node.attrs as ImageAttrs);
    return spec;
  },
});
