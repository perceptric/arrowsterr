// Knowledge pages written from what the research learned about a brand, so Zippie and the writer know the business from
// day one (api/knowledge-fill). Pure, so tests can cover it.

import type { Profile } from "./db.ts";

export type FilledPage = { name: string; content: string };

const bullets = (list: string[] | undefined) => (list ?? []).map((x) => `- ${x}`).join("\n");
const section = (title: string, text: string | undefined) => (text?.trim() ? `## ${title}\n${text.trim()}` : "");
const join = (parts: string[]) => parts.filter(Boolean).join("\n\n");

/** The pages for one brand: what it is, who buys it and who it competes with. A page with nothing to say is left out. */
export function brandPages(brand: { name: string; url: string }, p: Profile): FilledPage[] {
  const f = p.facts;
  const about = join([
    f?.about ?? "",
    section("What we sell", bullets(f?.offer) || p.products),
    section("Main features", p.features),
    section("Proof we can use", bullets(f?.proof)),
  ]);
  const buyers = join([section("Who buys it", p.customers), section("What they need", bullets(f?.buyers))]);
  const rivals = (p.competitors ?? []).map((c) => `- **${c.name}**${c.domain ? ` (${c.domain})` : ""}${c.difference ? `: ${c.difference}` : ""}`).join("\n");
  return [
    { name: `About ${brand.name}`, content: about && join([about, section("Website", brand.url), section("Main market", p.country)]) },
    { name: `Who buys ${brand.name}`, content: buyers },
    { name: `${brand.name} competitors`, content: rivals },
  ].filter((x) => x.content);
}

const hostOf = (link: string) => (URL.canParse(link) ? new URL(link).hostname.replace(/^www\./, "") : "");

/**
 * The brand a page was read from, when its link is on that brand's own site. A workspace can hold several brands, so
 * the writer skips a page that belongs to another one.
 */
export function brandOfPage(page: { kind: string; source: string }, brands: { id: string; domain: string }[]): string | null {
  const host = page.kind === "url" ? hostOf(page.source) : "";
  return (host && brands.find((b) => b.domain.replace(/^www\./, "") === host)?.id) || null;
}
