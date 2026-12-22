"use client";

// The brand the person is on, for the picture beside every setup page (WizardPictures.tsx). App.tsx says which one it is;
// a page asked from anywhere, even the root layout's DialogHost, reads it here.

import { useEffect, useSyncExternalStore } from "react";

export type ShownBrand = { name: string; domain: string; logo: string };

const NONE: ShownBrand = { name: "", domain: "", logo: "" };
/** What the app says, and over it what a page with its own brand picker says, such as Settings. */
const said: { app: ShownBrand; page: ShownBrand | null } = { app: NONE, page: null };
let now = NONE;
const readers = new Set<() => void>();

function say(who: "app" | "page", brand: ShownBrand | null) {
  if (who === "app") said.app = brand ?? NONE;
  else said.page = brand;
  const next = said.page ?? said.app;
  if (next.name === now.name && next.domain === now.domain && next.logo === now.logo) return;
  now = next;
  for (const read of readers) read();
}
const subscribe = (read: () => void) => {
  readers.add(read);
  return () => {
    readers.delete(read);
  };
};

/** Say which brand is on screen, or the workspace while it has no brand yet. A page with its own picker says "page". */
export function useShowBrand(name: string, domain: string, logo: string, who: "app" | "page" = "app") {
  useEffect(() => {
    say(who, name || domain ? { name, domain, logo } : null);
    return () => say(who, null);
  }, [who, name, domain, logo]);
}

/** The brand on screen. Every part is empty until one is known. */
export const useShownBrand = () =>
  useSyncExternalStore(
    subscribe,
    () => now,
    () => NONE,
  );
