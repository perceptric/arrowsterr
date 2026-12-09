// Where a draft came from (docs/drafts-api.md), for the server and the browser alike. A draft made in Drafts has none.

export type DraftSource = "mcp" | "api" | "upload" | "gdoc" | "drive" | "url";

/** In a sentence: "Before an update from Google Docs". */
export const SOURCE_LABEL: Record<DraftSource, string> = { mcp: "your AI (MCP)", api: "the API", upload: "an uploaded file", gdoc: "Google Docs", drive: "Google Drive", url: "a live page" };

/** On a tag beside the draft, in the grid and the editor. */
export const SOURCE_TAG: Record<DraftSource, string> = { mcp: "From your AI", api: "From the API", upload: "Uploaded file", gdoc: "Google Doc", drive: "Drive sync", url: "Imported page" };

/** The tag for a stored source, or null for a draft made in Drafts (or a source this code doesn't know). */
export const sourceTag = (s: string | null | undefined): string | null => (s && Object.hasOwn(SOURCE_TAG, s) ? SOURCE_TAG[s as DraftSource] : null);
