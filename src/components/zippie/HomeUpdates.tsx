"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import type { Run } from "@/lib/chats";
import { siteForBrand, type Brand } from "@/lib/db";
import { visibilityWeek } from "@/lib/metrics";
import { writeState } from "@/lib/writeFlow";
import { docsForItems, listTopics } from "@/lib/writerLibrary";
import { NavIcon } from "../NavIcon";
import { Button, Card } from "../ui";

// Home, under Zippie's chat box: what changed this week, each with one button. Drafts come from the Drafts list's own
// data (ready to publish, still writing); visibility compares this week's AI answers with last week's. Nothing to say,
// nothing shown.

export type HomePage = "library" | "prompts";
type Update = { key: string; icon: string; tone: string; title: string; text: string; action: string; page: HomePage };

/** Titles named in full before the rest become "and N more". */
const NAMED = 2;
const pct = (n: number) => `${Math.round(n)}%`;
const names = (list: string[]) => (list.length <= NAMED ? list.join(" and ") : `${list.slice(0, NAMED).join(", ")} and ${list.length - NAMED} more`);

export function HomeUpdates({ sb, brand, runs, onPage }: { sb: SupabaseClient; brand: Brand; runs: Run[]; onPage: (p: HomePage) => void }) {
  const [drafts, setDrafts] = useState<{ ready: string[]; writing: number } | null>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const site = await siteForBrand(sb, brand, false);
        if (!site) return;
        const topics = await listTopics(sb, site.id);
        const docs = await docsForItems(sb, topics.map((t) => t.id));
        const states = topics.map((t) => {
          const doc = docs.get(t.id) ?? null;
          return { name: doc?.title || t.brief?.title || t.keyword, kind: writeState({ item: { status: t.status, url: t.url }, brief: t.brief, draft: t.draft, docId: doc?.id ?? null }).kind };
        });
        if (live) setDrafts({ ready: states.filter((x) => x.kind === "publish").map((x) => x.name), writing: states.filter((x) => x.kind === "busy").length });
      } catch {
        // Home still works without the drafts: the chat box is the page.
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [sb, brand]);

  const updates: Update[] = [];
  if (drafts?.ready.length) {
    const n = drafts.ready.length;
    updates.push({ key: "ready", icon: "book", tone: "bg-brand-pale text-brand", title: n === 1 ? "1 draft is ready" : `${n} drafts are ready`, text: `${names(drafts.ready)}. Zippie wrote and checked ${n === 1 ? "it" : "them"}.`, action: "Open Drafts", page: "library" });
  }
  if (drafts?.writing) {
    const n = drafts.writing;
    updates.push({ key: "writing", icon: "spark", tone: "bg-surface-2 text-muted", title: `Zippie is writing ${n === 1 ? "1 article" : `${n} articles`}`, text: n === 1 ? "It lands in Drafts when it's ready to publish." : "Each one lands in Drafts when it's ready to publish.", action: "See progress", page: "library" });
  }
  const vis = visibilityWeek(runs, brand);
  if (vis && Math.abs(vis.to - vis.from) >= 1) {
    const up = vis.to > vis.from;
    updates.push({
      key: "visibility",
      icon: "trend",
      tone: up ? "bg-pos-bg text-pos" : "bg-warn-bg text-warn",
      title: `AI answers named ${brand.name} ${up ? "more" : "less"} often`,
      text: `Visibility went from ${pct(vis.from)} to ${pct(vis.to)} this week.`,
      action: "See prompts",
      page: "prompts",
    });
  }
  if (!updates.length) return null;

  return (
    <section aria-label="This week" className="mt-6 flex w-full max-w-2xl flex-col gap-2.5">
      <h2 className="aw-h4">This week</h2>
      <Card>
        <ul className="flex flex-col">
          {updates.map((u) => (
            <li key={u.key} className="flex items-center gap-3.5 border-t border-rule px-4 py-3.5 first:border-t-0">
              <span className={`grid size-8 shrink-0 place-items-center rounded-aw ${u.tone}`}>
                <NavIcon name={u.icon} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[13.5px] font-medium text-ink">{u.title}</span>
                <span className="text-[12.5px] text-muted wrap-break-word">{u.text}</span>
              </span>
              <Button size="sm" onClick={() => onPage(u.page)}>
                {u.action}
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
