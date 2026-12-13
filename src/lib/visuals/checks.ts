// The Visuals lines of the article review: the featured image, the images, visual notes left over and alt text. Pure.
import type { PmNode } from "../docHtml.ts";

export type Check = { label: string; value: string; state: "ok" | "warn" | "info" };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const fileOf = (src: string) => {
  const name = src.split(/[?#]/)[0].split("/").pop() ?? "";
  try {
    return decodeURIComponent(name).toLowerCase();
  } catch {
    return name.toLowerCase(); // a stray % is not an escape: keep the name as written
  }
};

function walk(n: PmNode, fn: (n: PmNode) => void) {
  fn(n);
  for (const c of n.content ?? []) walk(c, fn);
}

/** Alt text that says nothing: empty, or the image's own file name. */
const weakAlt = (alt: string, src: string) => {
  const a = alt.trim().toLowerCase();
  return !a || a === fileOf(src);
};

export function visualChecks(doc: PmNode, meta: { image?: string }): Check[] {
  let images = 0;
  let weak = 0;
  let notes = 0;
  walk(doc, (n) => {
    if (n.type === "image") {
      images++;
      if (weakAlt(String(n.attrs?.alt ?? ""), String(n.attrs?.src ?? ""))) weak++;
    } else if (n.type === "note" && n.attrs?.kind === "visual") notes++;
  });
  const featured = Boolean(meta.image?.trim());
  return [
    { label: "Featured image", value: featured ? "Set" : "Missing. Add one in Publish.", state: featured ? "ok" : "warn" },
    { label: "Visuals", value: images ? plural(images, "image") : "No images", state: "info" },
    { label: "Visual notes", value: notes ? `${plural(notes, "visual note")} left to place or delete` : "None left", state: notes ? "warn" : "ok" },
    {
      label: "Alt text",
      value: !images ? "No images" : weak ? `${weak} of ${images} images need alt text` : `All ${images} images have alt text`,
      state: !images ? "info" : weak ? "warn" : "ok",
    },
  ];
}
