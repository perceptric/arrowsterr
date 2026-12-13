// How an image shows in the editor and in its HTML (VisualImage.ts): a figure with its caption when it has one, else a
// plain <img>. Pure, so tests load it.

/** An image node's attributes as the editor keeps them. Any of the optional ones may be null. */
export type ImageAttrs = {
  src: string;
  alt: string;
  caption?: string | null;
  visualId?: string | null;
  width?: number | null;
  height?: number | null;
  /** An imported image's title. A captioned image says it in the caption, so the title is left out there. */
  title?: string | null;
};

/** The DOM spec for an image: ["figure", { class: "aw-fig" }, ["img", …], ["figcaption", {}, caption]] or ["img", …]. */
export function figureSpec(attrs: ImageAttrs): [string, ...unknown[]] {
  const caption = attrs.caption?.trim() ?? "";
  const img: Record<string, string | number> = { src: attrs.src, alt: attrs.alt ?? "" };
  if (attrs.width) img.width = attrs.width;
  if (attrs.height) img.height = attrs.height;
  if (attrs.visualId) img["data-visual-id"] = attrs.visualId;
  if (attrs.title && !caption) img.title = attrs.title;
  return caption ? ["figure", { class: "aw-fig" }, ["img", img], ["figcaption", {}, caption]] : ["img", img];
}
