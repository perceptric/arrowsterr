// The app's languages and the plain helpers behind src/lib/i18n.ts, kept free of React and imports so tests can load them.

export const LOCALES = [
  { id: "en", name: "English" },
  { id: "fr", name: "Français" },
  { id: "de", name: "Deutsch" },
  { id: "es", name: "Español" },
  { id: "it", name: "Italiano" },
  { id: "nl", name: "Nederlands" },
  { id: "pt-PT", name: "Português (Portugal)" },
  { id: "pt-BR", name: "Português (Brasil)" },
] as const;

export type Locale = (typeof LOCALES)[number]["id"];

export const isLocale = (v: unknown): v is Locale => LOCALES.some((l) => l.id === v);

/** The closest supported language to a browser tag such as "fr-CA" or "pt-BR". Portuguese without a region is Portugal's. */
export function matchLocale(tag: string | null | undefined): Locale | null {
  const t = (tag ?? "").trim().replace("_", "-").toLowerCase();
  if (!t) return null;
  if (t.startsWith("pt")) return t === "pt-br" || t.startsWith("pt-br-") ? "pt-BR" : "pt-PT";
  const base = t.split("-")[0];
  return isLocale(base) ? base : null;
}

/** The first of the browser's languages we have, else English. */
export function browserLocale(tags: readonly string[] = typeof navigator === "undefined" ? [] : (navigator.languages ?? [navigator.language])): Locale {
  for (const tag of tags) {
    const l = matchLocale(tag);
    if (l) return l;
  }
  return "en";
}

/** Fill `{name}` slots in a message. A slot with no value stays as written. */
export const fill = (s: string, vars?: Record<string, string | number>) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s);

/** The `{name}` slots a message uses, sorted, so a translation can be checked against its English. */
export const slots = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
