// The app's languages (docs/i18n.md). English is the source; the other files in src/messages are made by
// `npm run i18n:translate-diff` and checked by tests/i18n.test.ts.
// The language is set per person: from the browser on first visit, then from Settings › Profile › Language,
// saved on the person's profile so it follows them to every device.

import { useSyncExternalStore } from "react";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import de from "@/messages/de.json";
import es from "@/messages/es.json";
import it from "@/messages/it.json";
import nl from "@/messages/nl.json";
import ptPT from "@/messages/pt-PT.json";
import ptBR from "@/messages/pt-BR.json";
import { browserLocale, fill, isLocale, type Locale } from "./locales";

export { LOCALES, isLocale, type Locale } from "./locales";
export type MessageKey = keyof typeof en;
type Messages = Record<string, string>;

const MESSAGES: Record<Locale, Messages> = { en, fr, de, es, it, nl, "pt-PT": ptPT, "pt-BR": ptBR };
const STORE_KEY = "aw-locale";

function stored(): Locale | null {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}

let current: Locale = typeof window === "undefined" ? "en" : (stored() ?? browserLocale());
const listeners = new Set<() => void>();
if (typeof document !== "undefined") document.documentElement.lang = current;

export const getLocale = () => current;

/** Switch the language everywhere on screen at once. */
export function setLocale(l: Locale) {
  if (l === current) return;
  current = l;
  try {
    localStorage.setItem(STORE_KEY, l);
  } catch {}
  if (typeof document !== "undefined") document.documentElement.lang = l;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** A message in a given language, falling back to English when a key is not translated yet. */
export function translate(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  return fill(MESSAGES[locale][key] ?? en[key] ?? key, vars);
}

export type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** `t` for the language on screen. The component redraws when the language changes. */
export function useT(): T {
  const locale = useSyncExternalStore(subscribe, getLocale, () => "en" as Locale);
  return (key, vars) => translate(locale, key, vars);
}

/** The language on screen, for Intl number and date formats. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, () => "en" as Locale);
}
