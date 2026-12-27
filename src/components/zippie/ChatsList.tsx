"use client";

// Zippie's chats in the main sidebar, under the pages: Pinned, Content writing, Automation runs and Recents, with
// archived chats in their own list at the end. New chat and the search over them sit in one row at the sidebar's top.
// Each chat has a menu with Pin, Rename, Copy link, Archive and Delete.

import { useEffect, useRef, useState } from "react";
import { askConfirm, askText } from "@/components/Dialogs";
import { chatLine, isAutopilot, PROJECT_NAME, shortTitle, splitChats, STATE_DOT } from "@/lib/writingChats";
import { NavIcon } from "../NavIcon";
import { Pop, useAnchoredPop } from "../Pickers";
import { IconButton, Input, Seg, toast } from "../ui";
import { I, Icon } from "./Cards";
import { AutopilotTag } from "./WritingChats";
import { CHAT_PARAM, useZippie, type Thread } from "./ZippieContext";

const MENU_W = 200;
/** Automation runs shown in the list; the rest are on the Automations page. */
const RUNS_SHOWN = 5;

/** New chat, with the search over the chats at its end. The search box takes the row's place while it's in use. `on`: Zippie's page is on screen. */
export function NewChat({ on, q, onQ, onOpen }: { on: boolean; q: string; onQ: (q: string) => void; onOpen: () => void }) {
  const z = useZippie();
  const [searching, setSearching] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searching) box.current?.focus();
  }, [searching]);
  const close = () => {
    onQ("");
    setSearching(false);
  };
  if (searching)
    return (
      <div className="zp-new">
        <Input
          ref={box}
          className="h-8"
          type="search"
          placeholder="Search chats"
          aria-label="Search chats"
          value={q}
          onChange={(e) => onQ(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && close()}
          onBlur={() => !q.trim() && close()}
        />
        <IconButton size="sm" label="Close search" onClick={close}>
          <Icon d={I.x} size={14} />
        </IconButton>
      </div>
    );
  const fresh = on && !z.threadId;
  return (
    <div className="zp-new">
      <button type="button" className={`aw-nav-link ${fresh ? "is-on" : ""}`} aria-current={fresh ? "page" : undefined} onClick={() => (z.newChat(), onOpen())}>
        <NavIcon name="plus" />
        New chat
      </button>
      <IconButton size="sm" label="Search chats" onClick={() => setSearching(true)}>
        <Icon d={I.search} size={15} />
      </IconButton>
    </div>
  );
}

/** With several brands: the chats of the one on screen, or everyone's. */
export function BrandSwitch() {
  const z = useZippie();
  if (z.brands.length < 2 || !z.brandId) return null;
  return (
    <Seg
      label="Whose chats"
      value={z.everyBrand ? "all" : "open"}
      onChange={(v) => z.setEveryBrand(v === "all")}
      options={[
        { id: "open", label: "This brand" },
        { id: "all", label: "All brands" },
      ]}
    />
  );
}

/** The brand a chat is about, on its row while every brand's chats are listed. */
export function ChatBrand({ t }: { t: Thread }) {
  const z = useZippie();
  const name = z.everyBrand && z.brands.length > 1 ? z.brands.find((b) => b.id === t.brand_id)?.name : null;
  return name ? <span className="ml-auto max-w-20 shrink-0 truncate text-tiny font-normal text-faint">{name}</span> : null;
}

/** The chats, in groups. `on`: Zippie's page is on screen, so the open chat is lit. */
export function ChatsList({ on, q, onOpen }: { on: boolean; q: string; onOpen: () => void }) {
  const z = useZippie();
  const [showArchived, setShowArchived] = useState(false);
  const words = q.trim().toLowerCase();
  const found = words ? z.threads.filter((t) => t.title.toLowerCase().includes(words)) : z.threads;
  const live = found.filter((t) => !t.archived_at);
  const archived = found.filter((t) => t.archived_at);
  const pinned = live.filter((t) => t.pinned_at).sort((a, b) => (b.pinned_at ?? "").localeCompare(a.pinned_at ?? ""));
  // Automations' runs get their own group, so a daily one never buries the chats people start.
  const runs = live.filter((t) => !t.pinned_at && t.task_id);
  const chats = splitChats(
    live.filter((t) => !t.pinned_at && !t.task_id),
    z.writing.projectId,
    z.writing.pieces,
  );
  const none = !live.length;

  const row = (t: Thread, writing = false) => <Row key={t.id} t={t} writing={writing} on={z.threadId === t.id && (on || z.panel)} onOpen={onOpen} />;
  return (
    <section className="zp-chats__list" aria-label="Chats">
      <BrandSwitch />
      {pinned.length ? (
        <Group icon="tack" label="Pinned">{pinned.map((t) => row(t))}</Group>
      ) : null}
      {chats.writing.length ? (
        <Group icon="pen" label={PROJECT_NAME}>{chats.writing.map((t) => row(t, true))}</Group>
      ) : null}
      {runs.length ? (
        <Group icon="zap" label="Automation runs">{runs.slice(0, words ? undefined : RUNS_SHOWN).map((t) => row(t))}</Group>
      ) : null}
      {chats.other.length ? (
        <Group icon="clock" label="Recents">{chats.other.map((t) => row(t))}</Group>
      ) : null}
      {none ? <p className="zp-chats__none">{words ? "No chats match" : "No chats yet. Ask Zippie something to start one."}</p> : null}
      {archived.length ? (
        <div className="zp-chats__group">
          <button type="button" className="zp-chats__label zp-chats__toggle" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
            <NavIcon name="archive" />
            Archived <span className="aw-num">{archived.length}</span>
          </button>
          {showArchived ? archived.map((t) => row(t)) : null}
        </div>
      ) : null}
    </section>
  );
}

function Group({ icon, label, children }: { icon: string; label: string; children: React.ReactNode }) {
  return (
    <div className="zp-chats__group">
      <div className="zp-chats__label">
        <NavIcon name={icon} />
        {label}
      </div>
      {children}
    </div>
  );
}

function Row({ t, writing, on, onOpen }: { t: Thread; writing: boolean; on: boolean; onOpen: () => void }) {
  const z = useZippie();
  const menu = useAnchoredPop();
  const line = writing ? chatLine(z.writing.pieces[t.id]) : null;
  const act = (f: () => void) => () => {
    menu.close();
    f();
  };
  const copy = async () => {
    const url = `${window.location.origin}/home?${CHAT_PARAM}=${t.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    } catch {
      toast("Could not copy the link", "error");
    }
  };
  return (
    <div className={`zp-chat ${on ? "is-on" : ""} ${menu.anchor ? "is-menu" : ""}`}>
      <button type="button" className="zp-chat__open" aria-current={on ? "true" : undefined} title={line ? `${t.title} · ${line.text}` : t.title} onClick={() => (z.openThread(t.id), onOpen())}>
        {line ? <span className={`zp-chat__dot ${STATE_DOT[line.state]}`} aria-hidden="true" /> : null}
        <span className="min-w-0 truncate">{writing ? shortTitle(t.title) : t.title}</span>
        {writing && isAutopilot(t) ? <AutopilotTag /> : null}
        <ChatBrand t={t} />
      </button>
      <button
        type="button"
        className="zp-chat__act"
        aria-label={`More for ${t.title}`}
        aria-expanded={Boolean(menu.anchor)}
        onClick={(e) => menu.toggle(e.currentTarget)}
      >
        <Icon d={I.dots} size={15} />
      </button>
      {menu.anchor ? (
        <Pop anchor={menu.anchor} onClose={menu.close} width={MENU_W} label="Chat actions">
          {t.archived_at ? null : (
            <button type="button" className="aw-pop__item" onClick={act(() => z.pinThread(t.id, !t.pinned_at))}>
              {t.pinned_at ? "Unpin" : "Pin"}
            </button>
          )}
          <button
            type="button"
            className="aw-pop__item"
            onClick={act(async () => {
              const name = await askText({ title: "Rename chat", value: t.title, action: "Rename", about: { icon: "voice", kind: "Chat" } });
              if (name) z.renameThread(t.id, name);
            })}
          >
            Rename
          </button>
          <button type="button" className="aw-pop__item" onClick={act(copy)}>
            Copy link
          </button>
          {z.brands.length > 1 && z.brandId && t.brand_id !== z.brandId ? (
            <button type="button" className="aw-pop__item" onClick={act(() => z.moveThread(t.id, z.brandId!))}>
              Move to {z.brands.find((b) => b.id === z.brandId)?.name}
            </button>
          ) : null}
          <button type="button" className="aw-pop__item" onClick={act(() => z.archiveThread(t.id, !t.archived_at))}>
            {t.archived_at ? "Unarchive" : "Archive"}
          </button>
          <button
            type="button"
            className="aw-pop__item is-danger"
            onClick={act(async () => {
              if (await askConfirm({ title: "Delete this chat?", action: "Delete", danger: true, about: { icon: "voice", kind: "Chat", name: t.title } })) z.removeThread(t.id);
            })}
          >
            Delete
          </button>
        </Pop>
      ) : null}
    </div>
  );
}
