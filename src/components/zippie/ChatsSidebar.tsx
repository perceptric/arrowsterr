"use client";

// Zippie Chats' own sidebar, beside the chat and on Zippie's other pages, laid out like Claude's: New chat, Search,
// Knowledge, Skills and Automations on top, then Pinned, Content writing, Automation runs and Recents.
// Each chat has a menu with Pin, Rename, Copy link, Archive and Delete. Archived chats sit in their own list at the end.

import { useEffect, useRef, useState } from "react";
import { askConfirm, askText } from "@/components/Dialogs";
import { chatSkill } from "@/lib/skills/format";
import { chatLine, isAutopilot, PROJECT_NAME, shortTitle, splitChats, STATE_DOT } from "@/lib/writingChats";
import { Pop, useAnchoredPop } from "../Pickers";
import { Input, toast } from "../ui";
import { I, Icon } from "./Cards";
import { AutopilotTag } from "./WritingChats";
import { useZippie, type Thread } from "./ZippieContext";

/** The address part that opens one chat: /home?chat=<id>. */
const CHAT_PARAM = "chat";
const MENU_W = 200;
/** Automation runs shown in the list; the rest are on the Automations page. */
const RUNS_SHOWN = 5;

/** Zippie's pages, each a row at the top of the sidebar. */
export type ZippieSpot = "zippie" | "skills" | "knowledge" | "automations";

export function ChatsSidebar({ page, onPage }: { page: ZippieSpot; onPage: (p: ZippieSpot) => void }) {
  const z = useZippie();
  const [q, setQ] = useState("");
  const [listed, setListed] = useState(false);
  const [searching, setSearching] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searching) searchBox.current?.focus();
  }, [searching]);
  const closeSearch = () => {
    setQ("");
    setSearching(false);
  };

  // A copied link names one chat. Open it, then tidy the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get(CHAT_PARAM);
    if (!id) return;
    z.openThread(id);
    params.delete(CHAT_PARAM);
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  return (
    <aside className={`aw-side aw-side--stay zp-chatsbar print:hidden ${listed ? "is-open" : ""}`} aria-label="Chats">
      <div className="zp-chatsbar__top">
        <button
          type="button"
          className="zp-chatsbar__new"
          onClick={() => {
            z.newChat();
            onPage("zippie");
          }}
        >
          <Icon d={I.plus} size={15} />
          New chat
        </button>
        {/* A phone shows the list only when asked. */}
        <button type="button" className="zp-chatsbar__new md:hidden" aria-expanded={listed} onClick={() => setListed(!listed)}>
          <Icon d={I.chat} size={15} />
          Chats
        </button>
        {searching ? (
          <Input
            ref={searchBox}
            className="h-8"
            type="search"
            placeholder="Search chats"
            aria-label="Search chats"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && closeSearch()}
            onBlur={() => !q.trim() && setSearching(false)}
          />
        ) : (
          <button type="button" className="zp-chatsbar__new" onClick={() => (setSearching(true), setListed(true))}>
            <Icon d={I.search} size={15} />
            Search
          </button>
        )}
        <Spot icon={I.book} label="Knowledge" count={z.lib.knowledge.length} on={page === "knowledge"} onClick={() => onPage("knowledge")} />
        <Spot icon={I.box} label="Skills" count={z.lib.skills.filter(chatSkill).length} on={page === "skills"} onClick={() => onPage("skills")} />
        <Spot icon={I.bolt} label="Automations" on={page === "automations"} onClick={() => onPage("automations")} />
      </div>
      <nav className="zp-chatsbar__list">
        {pinned.length ? (
          <Group label="Pinned">
            {pinned.map((t) => (
              <Row key={t.id} t={t} onOpen={() => onPage("zippie")} />
            ))}
          </Group>
        ) : null}
        {chats.writing.length ? (
          <Group label={PROJECT_NAME}>
            {chats.writing.map((t) => (
              <Row key={t.id} t={t} writing onOpen={() => onPage("zippie")} />
            ))}
          </Group>
        ) : null}
        {runs.length ? (
          <Group label="Automation runs">
            {runs.slice(0, words ? undefined : RUNS_SHOWN).map((t) => (
              <Row key={t.id} t={t} onOpen={() => onPage("zippie")} />
            ))}
          </Group>
        ) : null}
        {chats.other.length ? (
          <Group label="Recents">
            {chats.other.map((t) => (
              <Row key={t.id} t={t} onOpen={() => onPage("zippie")} />
            ))}
          </Group>
        ) : null}
        {none ? <p className="zp-chatsbar__none">{words ? "No chats match" : "No chats yet. Ask Zippie something to start one."}</p> : null}
        {archived.length ? (
          <div className="zp-chatsbar__group">
            <button type="button" className="zp-chatsbar__label zp-chatsbar__toggle" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
              Archived <span className="aw-num">{archived.length}</span>
            </button>
            {showArchived ? archived.map((t) => <Row key={t.id} t={t} onOpen={() => onPage("zippie")} />) : null}
          </div>
        ) : null}
      </nav>
    </aside>
  );
}

/** One of Zippie's pages, as a row like New chat. */
function Spot({ icon, label, count, on, onClick }: { icon: string; label: string; count?: number; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`zp-chatsbar__new ${on ? "is-on" : ""}`} aria-current={on ? "page" : undefined} onClick={onClick}>
      <Icon d={icon} size={15} />
      <span className="flex-1 text-left">{label}</span>
      {count ? <span className="aw-num text-note font-normal text-faint">{count}</span> : null}
    </button>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="zp-chatsbar__group">
      <div className="zp-chatsbar__label">{label}</div>
      {children}
    </div>
  );
}

function Row({ t, writing = false, onOpen }: { t: Thread; writing?: boolean; onOpen: () => void }) {
  const z = useZippie();
  const menu = useAnchoredPop();
  const on = z.threadId === t.id;
  const line = writing ? chatLine(z.writing.pieces[t.id]) : null;
  const act = (f: () => void) => () => {
    menu.close();
    f();
  };
  const copy = async () => {
    const url = `${window.location.origin}${window.location.pathname}?${CHAT_PARAM}=${t.id}`;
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
