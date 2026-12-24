"use client";

// A piece's article in its editor. It opens the newest copy each time, after any save an earlier editor still had going.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import type { Doc, Site } from "@/lib/db";
import { openDoc } from "@/lib/openDoc";
import type { RunAuth } from "@/lib/runner";
import type { FullBrief } from "@/lib/writerLibrary";
import { ErrorNote, Thinking, toast } from "../ui";
import { ArticleView } from "../writer/Article";

export type ArticlePlaces = {
  /** The page's heading, which holds the title's box. */
  titleAt: HTMLElement | null;
  /** The list under More properties with the score, words and source. */
  factsAt: HTMLElement | null;
  /** The place in the page's bar for what's saved, Versions and Export. */
  toolsAt: HTMLElement | null;
  /** The line over the text, which counts its words. */
  countAt: HTMLElement | null;
  publishing: boolean;
  onPublishing: (open: boolean) => void;
};

type Props = { sb: SupabaseClient; auth: RunAuth; site: Site; brandId: string; docId: string; keyword: string; brief: FullBrief | null; canEdit: boolean; onBack: () => void; onOpen: (open: boolean) => void } & ArticlePlaces;

/** `onOpen` tells the page when the article is on screen, and when it goes. */
export function PieceArticle({ docId, brief, onOpen, sb, auth, ...rest }: Props) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const { workspaceId } = auth;

  useEffect(() => {
    let live = true;
    openDoc(sb, workspaceId, docId)
      .then((opened) => {
        if (!live) return;
        setDoc(opened.doc);
        setError(null);
        onOpen(true);
        if (opened.kept) toast("The article changed since you typed here. Your words are in Versions.");
      })
      .catch((e) => live && setError(e));
    return () => {
      live = false;
      onOpen(false);
    };
  }, [sb, workspaceId, docId, tries, onOpen]);

  const again = useCallback(() => {
    setError(null);
    setTries((n) => n + 1);
  }, []);
  if (error) return <ErrorNote error={error} onRetry={again} />;
  if (!doc) return <Thinking text="Opening the article" />;
  const outline = brief?.brief;
  return <ArticleView frame="piece" sb={sb} auth={auth} doc={doc} score={outline ? { briefId: brief.id, bar: outline.bar ?? null, entities: outline.entities } : undefined} {...rest} />;
}
