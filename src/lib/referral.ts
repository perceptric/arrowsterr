// The creator someone came from (docs/creators.md). The website puts ?via=<code> on its links to the app and, when the
// visitor accepts cookies, keeps it for 30 days in aw_via. The app keeps the link's code for a week, through the
// confirm email and a Google sign-in, until the first workspace is made.
const CODE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const KEPT = "aw_via_signup";

/** The creator code in an address's query, or null. */
export function readVia(search: string): string | null {
  const code = new URLSearchParams(search).get("via")?.toLowerCase() ?? "";
  return CODE.test(code) ? code : null;
}

/** The code in a cookie string: the link they just came from, or the one the website kept. */
export function viaOfCookies(cookies: string): string | null {
  const all = new Map(cookies.split(";").map((c) => c.trim().split("=") as [string, string]));
  return [all.get(KEPT), all.get("aw_via")].find((c) => c && CODE.test(c)) ?? null;
}

/** The address's query without the code. Starts with "?" when anything is left. */
export function withoutVia(search: string): string {
  const q = new URLSearchParams(search);
  q.delete("via");
  return q.size ? `?${q}` : "";
}

export const keepVia = (code: string) => void (document.cookie = `${KEPT}=${code}; max-age=604800; path=/; samesite=lax; secure`);
export const savedVia = () => viaOfCookies(document.cookie);
