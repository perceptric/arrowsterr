// Which brand a name, an address or a website means. Shared by Zippie (zippieBrand.ts), the MCP server (mcp/tools.ts)
// and website fixes (plays.ts). Pure, so tests can cover it. None of them guess: no match is null, and the caller asks.

type Row = { id: string; name: string; domain: string };

const bare = (s: string) => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

/** The brand someone typed: its id, its exact name or domain, or part of one when only one brand has it. */
export function matchBrand<T extends Row>(all: T[], typed: string): T | null {
  const want = bare(typed);
  if (!want) return null;
  const exact = all.find((b) => b.id === want) ?? only(all.filter((b) => b.name.toLowerCase() === typed.trim().toLowerCase())) ?? only(all.filter((b) => bare(b.domain) === want));
  return exact ?? only(all.filter((b) => b.name.toLowerCase().includes(want) || b.domain.toLowerCase().includes(want)));
}
const only = <T>(list: T[]): T | null => (list.length === 1 ? list[0] : null);

/** The brand a publishing site belongs to: its own, else the one with that website, else the only one there is. */
export function brandOfSite<T extends Row>(all: T[], brandId: string | null | undefined, host: string): T | null {
  return all.find((b) => b.id === brandId) ?? only(all.filter((b) => bare(b.domain) === bare(host))) ?? only(all);
}

/** "Acme (acme.com), Bolt (bolt.io)", for asking which one. */
export const brandNames = (all: Row[]) => all.map((b) => `${b.name} (${b.domain})`).join(", ");
