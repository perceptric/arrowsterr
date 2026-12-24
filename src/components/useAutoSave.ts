"use client";

// Saves a moment after the last change, for every page that saves as you type (Writing, Tone of voice, Knowledge, Skills,
// Automations). A change waits here until its save works: leaving the page sends it at once, closing the browser asks first.

import { useCallback, useEffect, useState } from "react";
import { autoSaver } from "@/lib/autoSave";
import { toast } from "./ui";

export function useAutoSave(after: number) {
  const [saver] = useState(() => autoSaver(after));
  const leave = useCallback(() => void saver.flush().catch(() => toast("Your last change wasn't saved. Open the page and make it again.", "error")), [saver]);
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (saver.unsaved()) e.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
      leave();
    };
  }, [saver, leave]);
  return saver;
}
