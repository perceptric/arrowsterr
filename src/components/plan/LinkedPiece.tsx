"use client";

// Where a link to the Content plan leads: the piece it names, whichever brand it's in, or an article with no piece. The
// plan stays on screen unless the link is the first thing to open.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CONTENT_SLUGS, OPEN_TASK_EVENT, pieceAddress, pieceFromSearch, planViewKey, SCREEN_PARAM, withoutPiece, type PieceLink } from "@/lib/contentRoutes";
import type { Doc, Site } from "@/lib/db";
import { openDoc } from "@/lib/openDoc";
import { pieceIdFor } from "@/lib/pieceLink";
import type { RunAuth } from "@/lib/runner";
import { putStash } from "@/lib/stash";
import { EmptyNote } from "../Figure";
import { Button, ErrorNote, Thinking, toast } from "../ui";
import { ArticleView } from "../writer/Article";
import { useZippieRecord } from "../zippie/ZippieContext";

type State = { kind: "plan" } | { kind: "finding" } | { kind: "failed"; link: PieceLink } | { kind: "gone" } | { kind: "doc"; id: string };
const PLAN: State = { kind: "plan" };

const linkNow = () => pieceFromSearch(window.location.pathname, window.location.search);
/** Changes the address in place and tells the page. */
function replaceAddress(to: string) {
  window.history.replaceState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** An older address says which screen it was. It becomes the brand's last one, and leaves the address. */
function takeScreen(brandId: string) {
  const params = new URLSearchParams(window.location.search);
  const screen = params.get(SCREEN_PARAM);
  if (!screen || window.location.pathname !== CONTENT_SLUGS.plan) return;
  putStash(planViewKey(brandId), screen);
  params.delete(SCREEN_PARAM);
  window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
}

type Props = {
  sb: SupabaseClient;
  auth: RunAuth;
  site: Site;
  brandId: string;
  canEdit: boolean;
  /** Show another brand of the workspace. False when there's no such brand. */
  onBrand: (id: string) => boolean;
  children: ReactNode;
};

export function LinkedPiece({ sb, auth, site, brandId, canEdit, onBrand, children }: Props) {
  const { workspaceId } = auth;
  const [state, setState] = useState<State>(() => (linkNow() ? { kind: "finding" } : PLAN));
  const turn = useRef(0);
  const toBrand = useRef(onBrand);
  useEffect(() => {
    toBrand.current = onBrand;
  });

  /** Go where a link leads. A piece on the open plan has its own page to say what's wrong, so `quiet` only looks for its brand. */
  const follow = useCallback(
    async (link: PieceLink, quiet = false) => {
      const mine = ++turn.current;
      const found = await pieceIdFor(sb, workspaceId, link).catch(() => null);
      if (mine !== turn.current) return;
      if (found && found.kind !== "gone" && found.brandId && found.brandId !== brandId) {
        // The brand's own plan opens next, and follows the link again.
        if (toBrand.current(found.brandId)) return;
        return setState({ kind: "gone" });
      }
      if (quiet) return;
      if (!found) return setState({ kind: "failed", link });
      if (found.kind === "gone") return setState({ kind: "gone" });
      if (found.kind === "doc") return setState({ kind: "doc", id: found.id });
      setState(PLAN);
      replaceAddress(pieceAddress(found.id, window.location.search));
    },
    [sb, workspaceId, brandId],
  );

  useLayoutEffect(() => {
    takeScreen(brandId);
    const dropLast = () => {
      turn.current++;
    };
    const go = () => {
      takeScreen(brandId);
      const link = linkNow();
      if (link && link.by !== "item") return void follow(link);
      dropLast();
      setState(PLAN);
      if (link) void follow(link, true);
    };
    const first = linkNow();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set once the link has been read
    if (first) void follow(first);
    window.addEventListener("popstate", go);
    window.addEventListener(OPEN_TASK_EVENT, go);
    return () => {
      // Someone who left before the answer came stays where they went.
      dropLast();
      window.removeEventListener("popstate", go);
      window.removeEventListener(OPEN_TASK_EVENT, go);
    };
  }, [brandId, follow]);

  const close = () => replaceAddress(CONTENT_SLUGS.plan + withoutPiece(window.location.search));
  const openPlan = (
    <Button size="sm" onClick={close}>
      Open Content plan
    </Button>
  );

  if (state.kind === "finding") return <Thinking text="Opening the piece" />;
  if (state.kind === "failed")
    return (
      <ErrorNote
        error="This page couldn't load."
        onRetry={() => {
          setState({ kind: "finding" });
          void follow(state.link);
        }}
      />
    );
  if (state.kind === "gone")
    return (
      <EmptyNote figure="lockers" action={openPlan}>
        This piece isn&apos;t here. It may have been deleted, or it may be in another workspace.
      </EmptyNote>
    );
  if (state.kind === "doc") return <LoneDoc key={state.id} sb={sb} auth={auth} site={site} brandId={brandId} id={state.id} canEdit={canEdit} onBack={close} />;
  return children;
}

/** An article with no piece on the plan, on its own. */
function LoneDoc({ sb, auth, site, brandId, id, canEdit, onBack }: Omit<Props, "onBrand" | "children"> & { id: string; onBack: () => void }) {
  const [doc, setDoc] = useState<Doc | null | "failed">(null);
  const read = useCallback(
    () =>
      openDoc(sb, auth.workspaceId, id).then(
        (opened) => {
          setDoc(opened.doc);
          if (opened.kept) toast("The article changed since you typed here. Your words are in Versions.");
        },
        () => setDoc("failed"),
      ),
    [sb, auth.workspaceId, id],
  );
  useEffect(() => {
    void read();
  }, [read]);
  // Zippie reads this article when someone asks about it from the chat bar.
  useZippieRecord({ id, kind: "draft", item: null, title: doc && doc !== "failed" ? doc.title : null });
  if (doc === "failed")
    return (
      <ErrorNote
        error="This page couldn't load."
        onRetry={() => {
          setDoc(null);
          void read();
        }}
      />
    );
  if (!doc) return <Thinking text="Opening the article" />;
  return <ArticleView sb={sb} auth={auth} site={site} brandId={brandId} doc={doc} canEdit={canEdit} onBack={onBack} />;
}
