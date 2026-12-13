// The screenshot cache's key, file name and age check. Pure: the database and storage are in writerImagesServer.ts.
import { createHash } from "node:crypto";

export const SHOT_CACHE_DAYS = 60;
const KEY_CHARS = 32;
const DAY_MS = 86_400_000;
const SHOT_EXTS = ["png", "jpg", "webp"] as const;
export type ShotExt = (typeof SHOT_EXTS)[number];

// A leading "www.": matches "www.intercom.com"; not "intercom.com" or "wwwx.com".
// https://regex101.com/?flavor=javascript&regex=%5Ewww%5C.&testString=www.intercom.com%0Aintercom.com%0Awwwx.com
const WWW = /^www\./;
// The slashes that end a path: matches the "//" of "/pricing//"; not the "/" inside "/pricing/plans".
// https://regex101.com/?flavor=javascript&regex=%5C%2F%2B%24&testString=%2Fpricing%2F%2F%0A%2Fpricing%2Fplans
const TRAILING_SLASHES = /\/+$/;
// One slash at the very end: matches "https://a.com/"; not "https://a.com/x".
// https://regex101.com/?flavor=javascript&regex=%5C%2F%24&testString=https%3A%2F%2Fa.com%2F%0Ahttps%3A%2F%2Fa.com%2Fx
const LAST_SLASH = /\/$/;

const parseUrl = (raw: string): URL | null => {
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
};

/** The page's address without what does not change the page: www, hash, trailing slash and utm_* tracking. */
function normalizeUrl(raw: string): string {
  const u = parseUrl(raw);
  if (!u) return raw.trim().toLowerCase();
  u.hash = "";
  u.hostname = u.hostname.replace(WWW, "");
  [...u.searchParams.keys()].filter((k) => k.toLowerCase().startsWith("utm_")).forEach((k) => u.searchParams.delete(k));
  u.pathname = u.pathname.replace(TRAILING_SLASHES, "");
  return u.toString().replace(LAST_SLASH, "");
}

/**
 * The same page and focus in the same frame give the same key. `look` is the frame the worker puts the page in,
 * without its address (imageTemplates.ts renderFrame with no address): it carries the brand's colours and corners,
 * so one brand's framed picture is never handed to another.
 */
export function shotKey(url: string, focus: string, look: string): string {
  return createHash("sha256").update(`${normalizeUrl(url)}\n${focus.trim().toLowerCase()}\n${look}`).digest("hex").slice(0, KEY_CHARS);
}

export const shotPath = (key: string, ext: ShotExt) => `shots/${key}.${ext}`;

/** A cached file's extension, or null when its name has none of ours. */
export const shotExt = (path: string): ShotExt | null => SHOT_EXTS.find((ext) => path.endsWith(`.${ext}`)) ?? null;

/** True when the picture was taken less than SHOT_CACHE_DAYS ago. */
export function fresh(takenAt: string, now: number): boolean {
  const at = Date.parse(takenAt);
  return Number.isFinite(at) && now - at < SHOT_CACHE_DAYS * DAY_MS;
}
