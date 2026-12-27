// Where the person asks Zippie from, as one line of its system prompt (ask.ts). Kept apart so tests can load it.

/** Where the person asks from: the brand (by name, and by id once the server checked it), the page and the record on screen (a written draft, an outline with no draft yet, or a piece with neither). No page: nobody is on one, like in an automation. */
export type AskWhere = { brand: string | null; brandId?: string | null; page: string; id?: string | null; kind?: "draft" | "outline" | "piece" | null; item?: string | null; title?: string | null };

/** The line that tells Zippie where the person is and what's open, so "it" and "this" mean the thing on screen. */
export function whereText(w: AskWhere): string {
  if (!w.page) return w.brand ? `This chat is about the brand ${w.brand}. Work on that brand, and on another one only when it's named.` : "";
  const at = `The person is on the ${w.page} page${w.brand ? ` with the brand ${w.brand} picked` : ""}.`;
  const name = w.title ? `"${w.title}"` : "a piece";
  const item = w.item ? ` Its Content Plan item_id is ${w.item}.` : "";
  let open = "";
  if (w.id && w.kind === "outline")
    open = ` On screen is the outline for ${name}, with no draft written yet.${item} For it, read it with writing_status and change its sections with edit_outline, both with that item_id, or write the draft with write_article. The title changes by hand with Edit on the page, so say so when an ask changes it (like a count in "6 Best X"). read_draft and list_drafts only see written drafts, so they won't find it.`;
  else if (w.id && w.kind === "piece") open = ` On screen is ${name} on the Content plan, with nothing written yet.${item} Give the tools that item_id.`;
  else if (w.id) open = ` On screen is the draft ${name} (id ${w.id}; read_draft reads it with no id).${item}`;
  const read = w.id
    ? ` "It", "this" and "the draft" mean what's on screen. Read short or misspelled asks against it: on a list article like "6 Best X", "make it 12 apsp" means grow it to 12 apps. Say your reading in one line and go ahead; ask only when two readings are both likely.`
    : "";
  return `${at}${open}${read} Start from that brand and page unless they say otherwise.`;
}
