"use client";

import { useState } from "react";
import { leftToAdd } from "@/lib/planView";
import { peek, putStash, useStash } from "@/lib/stash";

type Drafts = Record<string, string>;

/** Changes one day's words. A day without any isn't kept. */
function withWords(drafts: Drafts, day: string, text: string): Drafts {
  const next = { ...drafts, [day]: text };
  if (!text) delete next[day];
  return next;
}

/**
 * The keywords typed in each day's add box on the Calendar. They stay until they're added or cancelled, whatever closes the
 * box. The page holds them and not the Calendar, because an add can end while another screen is open.
 */
export function useDayDrafts(brandId: string) {
  const key = `plan:${brandId}:calendar-add`;
  const [drafts, setDrafts] = useStash<Drafts>(key, {});
  const [sending, setSending] = useState<string[]>([]);

  /** Add a day's words with `save`, and drop them once they're on the plan. True when that emptied the day. */
  async function add(day: string, save: (text: string) => Promise<boolean>): Promise<boolean> {
    const sent = drafts[day] ?? "";
    if (!sent.trim() || sending.includes(day)) return false;
    setSending((days) => [...days, day]);
    const added = await save(sent);
    setSending((days) => days.filter((d) => d !== day));
    if (!added) return false;
    // From the stash and back, as the page may have closed since.
    const now = peek<Drafts>(key) ?? {};
    const left = leftToAdd(now[day] ?? "", sent);
    putStash(key, withWords(now, day, left));
    return Boolean(now[day]) && !left;
  }

  return {
    text: (day: string) => drafts[day] ?? "",
    type: (day: string, text: string) => setDrafts((d) => withWords(d, day, text)),
    sending: (day: string) => sending.includes(day),
    add,
  };
}

export type DayDrafts = ReturnType<typeof useDayDrafts>;
