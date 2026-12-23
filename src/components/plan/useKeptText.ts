"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { keeperBook, type Kept, type SaveText } from "@/lib/keptText";
import { peek, putStash, whenCleared } from "@/lib/stash";

const book = keeperBook({ get: (key) => peek<Kept | null>(key) ?? null, set: putStash });
whenCleared(book.empty);

/** What a read of the database gave, and the mark (readMark) taken as that read began. */
export type SavedText = { text: string | null; began: number };

/**
 * A text box that saves when the person leaves it or its page (src/lib/keptText.ts). `key` names the kind of text and
 * its id. `saved` is what the database has: never a text whose save is still on its way. `reread` reads it again after
 * a refused save, when it isn't known which text the database has.
 */
export function useKeptText(key: string, { text: saved, began }: SavedText, save: SaveText, reread: () => void) {
  const keeper = book.keeper(key, saved, began);
  const view = useSyncExternalStore(keeper.subscribe, keeper.view, keeper.view);
  // Before the first paint, so a page that opens again never shows what an earlier visit read.
  useLayoutEffect(() => keeper.read(saved, began), [keeper, saved, began]);

  const latest = useRef({ save, reread });
  useEffect(() => {
    latest.current = { save, reread };
  });
  /** Give the words to the database. True when none are left to save. */
  const settle = useCallback(async (saving: Promise<boolean>) => {
    const done = await saving;
    if (!done) latest.current.reread();
    return done;
  }, []);
  const leave = useCallback(() => settle(keeper.leave(latest.current.save)), [keeper, settle]);
  // The browser's Back takes the page away without leaving the box first.
  useEffect(() => () => void leave(), [leave]);
  // Closing the tab would take the words with it, so the browser asks first.
  const unsaved = view.state !== "saved";
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);
  return { ...view, type: keeper.type, drop: keeper.drop, pickMine: () => void settle(keeper.pickMine(latest.current.save)), leave };
}
