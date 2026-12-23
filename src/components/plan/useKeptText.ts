"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { textKeeper, type Kept, type SaveText, type TextKeeper } from "@/lib/keptText";
import { peek, putStash } from "@/lib/stash";

// One for each text, for as long as the app is open: a save can end after its page has closed, or while it's open again.
const keepers = new Map<string, TextKeeper>();

function keeperFor(key: string, saved: string | null): TextKeeper {
  const known = keepers.get(key);
  if (known) return known;
  const made = textKeeper({ get: () => peek<Kept | null>(key) ?? null, set: (kept) => putStash(key, kept) }, saved);
  keepers.set(key, made);
  return made;
}

/**
 * A text box that saves when the person leaves it or its page (src/lib/keptText.ts). `key` names the text in the stash.
 * `saved` is what the database has: never a text whose save is still on its way.
 */
export function useKeptText(key: string, saved: string | null, save: SaveText) {
  const keeper = keeperFor(key, saved);
  const view = useSyncExternalStore(keeper.subscribe, keeper.view, keeper.view);
  // Before the first paint, so a page that opens again never shows what an earlier visit read.
  useLayoutEffect(() => keeper.read(saved), [keeper, saved]);

  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  const leave = useCallback(() => void keeper.leave(latest.current), [keeper]);
  // The browser's Back takes the page away without leaving the box first.
  useEffect(() => leave, [leave]);
  return { ...view, type: keeper.type, drop: keeper.drop, pickMine: () => void keeper.pickMine(save), leave };
}
