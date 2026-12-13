// The screenshot cache's key, file name and age check. Pure: the database and storage are in writerImagesServer.ts.
import { createHash } from "node:crypto";

export const SHOT_CACHE_DAYS = 60;
const KEY_CHARS = 32;
const DAY_MS = 86_400_000;

/** The page's address without what does not change the page: www, hash, trailing slash and utm_* tracking. */
function normalizeUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return raw.trim().toLowerCase();
  }
  u.hash = "";
  u.hostname = u.hostname.replace(/^www\./, "");
  for (const k of [...u.searchParams.keys()]) if (k.toLowerCase().startsWith("utm_")) u.searchParams.delete(k);
  u.pathname = u.pathname.replace(/\/+$/, "");
  return u.toString().replace(/\/$/, "");
}

/** The same page and focus give the same key. */
export function shotKey(url: string, focus: string): string {
  return createHash("sha256").update(`${normalizeUrl(url)}\n${focus.trim().toLowerCase()}`).digest("hex").slice(0, KEY_CHARS);
}

export const shotPath = (key: string, ext: "png" | "jpg" | "webp") => `shots/${key}.${ext}`;

/** True when the picture was taken less than SHOT_CACHE_DAYS ago. */
export function fresh(takenAt: string, now: number): boolean {
  const at = Date.parse(takenAt);
  return Number.isFinite(at) && now - at < SHOT_CACHE_DAYS * DAY_MS;
}
