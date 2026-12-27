"use client";

// Zippie's chats, in a menu: Content writing first (writingChats.ts), then the rest by day, with search. It opens from
// the Zippie panel's header, the folded sidebar and the Writer's Recent writing list. Each row can be renamed or deleted.

import { useState } from "react";
import { askConfirm, askText } from "@/components/Dialogs";
import { chatDays, chatLine, isAutopilot, PROJECT_NAME, shortTitle, splitChats, STATE_DOT } from "@/lib/writingChats";
import { NavIcon } from "../NavIcon";
import { Pop, useAnchoredPop } from "../Pickers";
import { Button, Chevron } from "../ui";
import { I, Icon } from "./Cards";
import { BrandSwitch, ChatBrand } from "./ChatsList";
import { AutopilotTag } from "./WritingChats";
import { useZippie, type Thread } from "./ZippieContext";

const MENU_W = 320;

/** The Chats button and its menu. `link` shows it as a text link with its own words, as in Recent writing. `rail` shows it as an item of the folded sidebar. */
export function ChatsMenu({ link, rail = false, onOpen }: { link?: string; rail?: boolean; onOpen?: () => void }) {
  const z = useZippie();
  const pop = useAnchoredPop();
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase();
  const live = z.threads.filter((t) => !t.archived_at);
  const found = words ? live.filter((t) => t.title.toLowerCase().includes(words)) : live;
  const chats = splitChats(found, z.writing.projectId, z.writing.pieces);
  const days = chatDays(chats.other, new Date());
  const toggle = (el: HTMLElement) => {
    setQ("");
    pop.toggle(el);
  };
  const open = (id: string) => {
    pop.close();
    z.openThread(id);
    onOpen?.();
  };
  const row = (t: Thread, writing: boolean) => {
    const on = z.threadId === t.id;
    const line = writing ? chatLine(z.writing.pieces[t.id]) : null;
    return (
      <div key={t.id} className={`zp-chat ${on ? "is-on" : ""}`}>
        <button type="button" className="zp-chat__open" aria-current={on ? "true" : undefined} title={line ? `${t.title} · ${line.text}` : t.title} onClick={() => open(t.id)}>
          {line ? <span className={`zp-chat__dot ${STATE_DOT[line.state]}`} aria-hidden="true" /> : null}
          <span className="min-w-0 truncate">{writing ? shortTitle(t.title) : t.title}</span>
          {writing && isAutopilot(t) ? <AutopilotTag /> : null}
          {line ? <span className="sr-only">{line.text}</span> : null}
          <ChatBrand t={t} />
        </button>
        <button
          type="button"
          className="zp-chat__act"
          aria-label={`Rename ${t.title}`}
          title="Rename chat"
          onClick={async () => {
            const name = await askText({ title: "Rename chat", value: t.title, action: "Rename", about: { icon: "voice", kind: "Chat" } });
            if (name) z.renameThread(t.id, name);
          }}
        >
          <Icon d={I.edit} size={13} />
        </button>
        <button
          type="button"
          className="zp-chat__act"
          aria-label={`Delete ${t.title}`}
          title="Delete chat"
          onClick={async () => {
            if (await askConfirm({ title: "Delete this chat?", action: "Delete", danger: true, about: { icon: "voice", kind: "Chat", name: t.title } })) z.removeThread(t.id);
          }}
        >
          <Icon d={I.x} size={13} />
        </button>
      </div>
    );
  };
  const none = !chats.writing.length && !chats.other.length;
  return (
    <>
      {link ? (
        <button type="button" className="aw-text-link text-ui" aria-expanded={Boolean(pop.anchor)} onClick={(e) => toggle(e.currentTarget)}>
          {link}
        </button>
      ) : rail ? (
        <button type="button" className="aw-rail__item" aria-expanded={Boolean(pop.anchor)} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => toggle(e.currentTarget)}>
          <span className="aw-rail__tile">
            <NavIcon name="voice" />
          </span>
          Chats
        </button>
      ) : (
        <Button variant="ghost" size="sm" aria-expanded={Boolean(pop.anchor)} onClick={(e) => toggle(e.currentTarget)}>
          Chats
          <Chevron size={12} />
        </Button>
      )}
      {pop.anchor ? (
        <Pop anchor={pop.anchor} onClose={pop.close} width={MENU_W} label="Chats" align={rail ? "side" : link ? "start" : "end"}>
          <input className="aw-pop__search aw-bare" type="search" placeholder="Search chats" aria-label="Search chats" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <BrandSwitch />
          <div className="aw-pop__list zp-chats">
            {chats.writing.length ? (
              <>
                <div className="aw-pop__group">{PROJECT_NAME}</div>
                {chats.writing.map((t) => row(t, true))}
              </>
            ) : null}
            {days.map((d) => (
              <div key={d.label} className="flex flex-col gap-px">
                <div className="aw-pop__group">{d.label}</div>
                {d.chats.map((t) => row(t, false))}
              </div>
            ))}
            {none ? <p className="px-2 py-2 text-ui text-muted">{words ? "No chats match" : "No chats yet"}</p> : null}
          </div>
        </Pop>
      ) : null}
    </>
  );
}
