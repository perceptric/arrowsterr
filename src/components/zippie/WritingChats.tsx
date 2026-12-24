"use client";

// Writing chats on screen (writingChats.ts): the Working on bar at the top of an open
// writing chat, and the link from an article back to the chats about it. Every chat, writing first, is in
// ChatsMenu.tsx.

import { useEffect, useState } from "react";
import { pieceHref } from "@/lib/contentRoutes";
import { ago } from "@/lib/docCollab";
import { chatIcon } from "@/lib/chatIcon";
import { STATE_DOT, STATE_LABEL, type PieceState, type WritingPiece } from "@/lib/writingChats";
import { NavIcon } from "../NavIcon";
import { Pop } from "../Pickers";
import { goTo, I, Icon } from "./Cards";
import { useZippie, useZippieMaybe, type Thread } from "./ZippieContext";
import { Button } from "@/components/ui";

const openPiece = (itemId: string) => goTo(pieceHref(itemId));

/** One piece: its keyword and where it stands. */
export function PieceChip({ piece, onOpen }: { piece: WritingPiece; onOpen?: () => void }) {
  const body = (
    <>
      <span className="min-w-0 truncate">{piece.keyword}</span>
      <StateDot piece={piece} />
    </>
  );
  return onOpen ? (
    <button type="button" className="inline-flex max-w-full items-center gap-2 rounded-aw border border-rule bg-paper px-3 py-1.5 text-ui text-ink hover:border-brand" onClick={onOpen} title="Open piece">
      <Icon d={I.file} size={14} />
      {body}
    </button>
  ) : (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-aw-sm border border-rule-faint bg-surface-2 px-2 py-0.5 text-note text-muted">{body}</span>
  );
}

/** The colored dot and the word for where a piece stands. */
export function StateDot({ piece, label }: { piece: Pick<WritingPiece, "state">; label?: string }) {
  return (
    <span className="inline-flex flex-none items-center gap-1.5 text-note font-normal text-muted">
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${STATE_DOT[piece.state]}`} aria-hidden="true" />
      {label ?? STATE_LABEL[piece.state]}
    </span>
  );
}

/** A chat's icon in a list. A writing chat's shows where its piece stands, as a dot on its corner. */
export function ChatIcon({ t, writing = false, state }: { t: Thread; writing?: boolean; state?: PieceState }) {
  return (
    <span className="zp-chat__icon" aria-hidden="true">
      <NavIcon name={chatIcon(t, writing)} />
      {state ? <span className={`zp-chat__dot ${STATE_DOT[state]}`} /> : null}
    </span>
  );
}

/** Autopilot's tag on its chats. */
export function AutopilotTag() {
  return <span className="flex-none rounded-aw-xs bg-surface-2 px-1.5 text-tiny font-semibold text-muted">Autopilot</span>;
}

/** At the top of an open writing chat: the pieces it worked on, each opening on the Content plan. */
export function WorkingOn({ compact = false }: { compact?: boolean }) {
  const z = useZippie();
  const pieces = z.threadId ? z.writing.pieces[z.threadId] : undefined;
  if (!pieces?.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2 border-b border-rule-faint bg-surface-2 ${compact ? "px-3.5 py-2.5" : "px-6 py-3"}`} aria-label="Working on">
      <span className="text-ui text-muted">Working on</span>
      {pieces.map((p) => (
        <PieceChip key={p.item_id} piece={p} onOpen={() => openPiece(p.item_id)} />
      ))}
    </div>
  );
}

type Chat = { id: string; title: string; updated_at: string };

/** On an article: the chats that worked on it. One opens in Zippie; several open a short list. */
export function ChatsAboutPiece({ itemId }: { itemId: string }) {
  const z = useZippieMaybe();
  const api = z?.api;
  const [chats, setChats] = useState<Chat[]>([]);
  const [at, setAt] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!api) return;
    api<{ chats: Chat[] }>("/api/ask", { action: "item_chats", itemId })
      .then((r) => setChats(r.chats ?? []))
      .catch(() => {});
  }, [api, itemId]);
  if (!z || !chats.length) return null;
  const open = (id: string) => {
    setAt(null);
    z.openThread(id);
    goTo(`/zippie${window.location.search}`);
  };
  const n = chats.length;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={(e) => (n === 1 ? open(chats[0].id) : setAt(e.currentTarget.getBoundingClientRect()))} title={n === 1 ? `Open "${chats[0].title}" in Zippie` : "Chats about this article"}>
        <Icon d={I.chat} size={14} />
        {n === 1 ? "1 chat about this article" : `${n} chats about this article`}
      </Button>
      {at ? (
        <Pop anchor={at} onClose={() => setAt(null)} width={280} label="Chats about this article">
          <div className="aw-pop__list" role="menu">
            {chats.map((c) => (
              <button key={c.id} type="button" role="menuitem" className="aw-pop__opt" onClick={() => open(c.id)}>
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="flex-none text-note text-faint">{ago(c.updated_at)}</span>
              </button>
            ))}
          </div>
        </Pop>
      ) : null}
    </>
  );
}
