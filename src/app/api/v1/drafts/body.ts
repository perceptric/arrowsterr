import type { DraftInput } from "@/lib/drafts";

/** The text, title and meta a POST or PATCH to /api/v1/drafts may carry. */
export function draftBody(body: Record<string, unknown>): Pick<DraftInput, "markdown" | "html" | "title" | "meta"> {
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  return { markdown: s(body.markdown), html: s(body.html), title: s(body.title), meta: { metaTitle: s(body.meta_title), description: s(body.meta_description), slug: s(body.slug) } };
}
