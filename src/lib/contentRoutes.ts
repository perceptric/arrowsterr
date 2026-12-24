// The content pages' addresses (docs/content-plan-rebuild.md, section 6), and the links that name one piece. Pure, so
// tests can cover them. Older addresses stay in people's emails and bookmarks, so each still opens the closest screen.
// Brand moved into Settings; its old addresses are forwarded in App.tsx.

export type ContentPage = "plan";
export type PlanScreen = "calendar" | "list" | "drafts";

export const CONTENT_SLUGS: Record<ContentPage, string> = {
  plan: "/content-plan",
};
/** The sites a brand publishes to, a page of the Content plan. */
export const SITES_SLUG = `${CONTENT_SLUGS.plan}/sites`;

/** Older addresses of the Content plan, with the screen closest to the page each one was. Null keeps the one used last. */
const OLD_PLAN: Record<string, PlanScreen | null> = {
  "/plan": null,
  "/projects": null,
  "/drafts": "drafts",
  "/library": "drafts",
  "/content": "drafts",
  "/agentic-writer": "drafts",
  "/opportunities": "list",
  "/topic-bank": "list",
  "/agentic-research": "list",
  "/calendar": "calendar",
  "/planner": "calendar",
  "/inkwell": "calendar",
  "/editorial-calendar": "calendar",
  "/content-calendar": "calendar",
  "/content-intelligence": "calendar",
  "/performance": "calendar",
  "/reports/content": "calendar",
};

export const CONTENT_ALIASES: Record<string, ContentPage> = Object.fromEntries(Object.keys(OLD_PLAN).map((p) => [p, "plan"]));

// The slashes at the end of an address: matches "/" in "/drafts/"; rejects "/drafts". https://regex101.com/?regex=%5C%2F%2B%24&testString=%2Fdrafts%2F
const END_SLASHES = /\/+$/;
const tidy = (path: string) => path.replace(END_SLASHES, "") || "/";

/** The Content page an address opens, or null when it isn't one. */
export function contentPageFromPath(path: string): ContentPage | null {
  const p = tidy(path);
  return (Object.entries(CONTENT_SLUGS).find(([, slug]) => slug === p)?.[0] as ContentPage | undefined) ?? CONTENT_ALIASES[p] ?? null;
}

/** The screen an older address opens the plan on. Null is the one the person used last. */
export const planScreenFromPath = (path: string): PlanScreen | null => OLD_PLAN[tidy(path)] ?? null;

export type PieceLink = { by: "item" | "brief" | "doc"; id: string };
/** The address parts that name a piece: by itself, by its outline or by its article. */
const LINK_PARTS: Record<string, PieceLink["by"]> = { item: "item", task: "item", piece: "brief", outline: "brief", doc: "doc" };

/** The piece a link to the plan names, on its address now or an older one. */
export function pieceFromSearch(path: string, search: string): PieceLink | null {
  if (contentPageFromPath(path) !== "plan") return null;
  const params = new URLSearchParams(search);
  for (const [part, by] of Object.entries(LINK_PARTS)) {
    const id = params.get(part);
    if (id) return { by, id };
  }
  return null;
}

/** The address of one piece. */
export const pieceHref = (id: string) => `${CONTENT_SLUGS.plan}?item=${encodeURIComponent(id)}`;

/** The query without the piece it names. */
export function withoutPiece(search: string): string {
  const params = new URLSearchParams(search);
  for (const part of Object.keys(LINK_PARTS)) params.delete(part);
  return params.size ? `?${params}` : "";
}

/** The address of a piece that a link led to, with the rest of what the link said, such as its brand. */
export function pieceAddress(id: string, search: string): string {
  const rest = withoutPiece(search).slice(1);
  return pieceHref(id) + (rest ? `&${rest}` : "");
}

/** The address part that says which screen an older address opens. The plan reads it once and takes it off. */
export const SCREEN_PARAM = "screen";

/** Where an older plan address leads now, or null when it isn't one. A piece it names opens over the screen used last. */
export function forwardOldPlan(path: string, search: string): string | null {
  if (!(tidy(path) in OLD_PLAN)) return null;
  const params = new URLSearchParams(search);
  const screen = pieceFromSearch(path, search) ? null : planScreenFromPath(path);
  if (screen) params.set(SCREEN_PARAM, screen);
  return CONTENT_SLUGS.plan + (params.size ? `?${params}` : "");
}

/** Where the plan's last screen is kept, for each brand. */
export const planViewKey = (brandId: string) => `plan:${brandId}:view`;
/** Sent on window with a piece's id to open it when the Content plan is already on screen. */
export const OPEN_TASK_EVENT = "arrowsterr:open-task";
