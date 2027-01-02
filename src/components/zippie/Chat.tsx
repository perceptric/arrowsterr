"use client";

import { useEffect, useRef, useState } from "react";
import { figureOf } from "@/lib/skillFigures";
import { Figure } from "../Figure";
import { NavIcon } from "../NavIcon";
import { Zippie } from "../Zippie";
import { I, Icon, Reply } from "./Cards";
import { Composer } from "./Composer";
import { ChatsMenu } from "./ChatsMenu";
import { ConnectNudge } from "./Connections";
import { WorkingOn } from "./WritingChats";
import { ZippieGrid } from "./ZippieGrid";
import { hereLabel, read, useZippie, write } from "./ZippieContext";
import { Button, ErrorNote, IconButton, Tag } from "../ui";

// Zippie on every page, the way Lightfield and Omniscient do it: a chat box floating at the bottom of the page names
// what's on screen; sending opens Zippie as a panel on the right that stays open from page to page. The Zippie page
// shows the same chat full width.

/** A link can carry a question to type into Zippie's box: /home?ask=<words>. Emails use it ("Meet Zippie"). */
const ASK_PARAM = "ask";
const readAsk = () => (typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get(ASK_PARAM) ?? "").slice(0, 500));

/** What to suggest on each page, by the page's name in the sidebar. */
const SUGGEST: Record<string, Suggestion[]> = {
  "Content plan": ["What should we write next?", "Plan internal links for my top cluster", "Find pages fighting for one keyword"],
  Research: ["Find content gaps against my competitors", "Write a brief for this keyword"],
  Traffic: ["Why did my rankings drop?", "Run a site health check"],
  Prompts: ["How visible are we in AI this month?", "Suggest new prompts to track"],
  Competitors: ["Why does AI pick my top competitor?", "Run a competitor teardown"],
  Integrations: ["Fix missing meta descriptions on my site", "Add alt text to my images"],
  Skills: ["Create a skill from how we write", "Which skills fix technical SEO?"],
  Knowledge: ["Build our writer persona", "Add our pricing page to Knowledge"],
};
const START: Suggestion[] = [
  { text: "Run a site health check", skill: "system:site-health-check" },
  { text: "Audit my homepage", skill: "system:page-audit" },
  { text: "Can ChatGPT read my site?", skill: "system:ai-crawlers" },
  { text: "Write our monthly SEO report", skill: "system:monthly-report" },
];

const NEAR = 100; // px from the bottom that still counts as "at the bottom"

/**
 * Stick to the bottom, the way Claude's chat does: while the person is at the bottom, the chat stays there as anything
 * grows (the reply's words, its steps, cards that fill in as the writer works). Scrolling up stops following and shows
 * Jump to latest; sending a message always goes back down. `box` is the element that scrolls (the side panel's body),
 * or null for the page itself (the Zippie page).
 */
function useStickToBottom(box: React.RefObject<HTMLElement | null>, content: React.RefObject<HTMLElement | null>, count: number, lastIsMine: boolean, live: boolean, chat: string | null) {
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  // `live`: the thread is on screen (and, in the panel, the panel is open), so the refs point at real elements.
  useEffect(() => {
    if (!live) return;
    const target: HTMLElement | Window = box.current ?? window;
    const onScroll = () => {
      const el = scrollerOf(box.current);
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR;
      pinned.current = near;
      setAway(!near);
    };
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, [box, live]);
  // Anything that grows the thread keeps it at the bottom while pinned. Opening a chat starts at its bottom.
  useEffect(() => {
    const el = content.current;
    if (!live || !el) return;
    pinned.current = true;
    toBottom(box.current);
    const ro = new ResizeObserver(() => {
      if (pinned.current) toBottom(box.current);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, content, live, chat]);
  // A message just sent: back to the bottom, following again (the scroll that follows hides Jump to latest).
  useEffect(() => {
    if (!lastIsMine) return;
    pinned.current = true;
    toBottom(box.current);
  }, [box, count, lastIsMine]);
  return {
    away,
    jump: () => {
      pinned.current = true;
      setAway(false);
      toBottom(box.current, true);
    },
  };
}

/** What scrolls: the panel's body, or the page. */
const scrollerOf = (box: HTMLElement | null) => box ?? document.scrollingElement ?? document.documentElement;
const toBottom = (box: HTMLElement | null, smooth = false) => {
  const el = scrollerOf(box);
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
};

/** Jump to latest, floating just above the box while the person has scrolled up. */
function JumpToLatest({ show, onJump }: { show: boolean; onJump: () => void }) {
  if (!show) return null;
  return (
    <button type="button" className="zp-jump" onClick={onJump}>
      <Icon d={I.arrowDown} size={14} /> Jump to latest
    </button>
  );
}

/** The messages of the open chat. `content` measures the thread so the chat can stick to the bottom. */
function Thread({ compact = false, content }: { compact?: boolean; content: React.RefObject<HTMLDivElement | null> }) {
  const z = useZippie();
  const last = z.messages[z.messages.length - 1];
  const next = last?.role === "assistant" && !last.working && !z.busy ? last.followups : null;
  return (
    <div ref={content} className={`zp-thread ${compact ? "zp-thread--compact" : ""}`}>
      {z.messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="flex flex-col items-end gap-1">
            {m.skill || m.context ? (
              <span className="flex flex-wrap justify-end gap-1">
                {m.skill ? (
                  <span className="zp-chip zp-chip--skill">
                    <Icon d={I.box} size={12} /> {m.skill}
                  </span>
                ) : null}
                {m.context ? (
                  <span className="zp-chip">
                    <Icon d={I.doc} size={12} /> {m.context}
                  </span>
                ) : null}
              </span>
            ) : null}
            <div className="zp-user">{m.text}</div>
          </div>
        ) : (
          <Reply key={m.id} m={m} past={m !== last || z.busy} api={z.api} auth={z.auth} canEdit={z.canEdit} onSend={(t, k) => z.send(t, k ?? null)} />
        ),
      )}
      {next?.length ? <FollowUps items={next} /> : null}
      {z.error ? <ErrorNote error={z.error} onRetry={z.retry} /> : null}
    </div>
  );
}

/** What to ask next, under the latest answer. A press on the words sends them; the plus puts them in the chat box to change first. */
function FollowUps({ items }: { items: string[] }) {
  const z = useZippie();
  return (
    <section className="zp-next" aria-label="Follow-ups">
      <h3 className="zp-next__label">Follow-ups</h3>
      {items.map((text, i) => (
        <div key={text} className={`zp-next__row aw-rise ${i ? "" : "is-first"}`} style={{ "--i": i } as React.CSSProperties}>
          <button type="button" className="zp-next__send" onClick={() => z.send(text)}>
            <Icon d={I.up} size={15} />
            {/* The tag sits at the end of the row, or under the words where there's little room. */}
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="min-w-0 flex-1 basis-64">{text}</span>
              {i ? null : (
                <Tag tone="brand">
                  <Icon d={I.bolt} size={11} />
                  Recommended
                </Tag>
              )}
            </span>
          </button>
          <IconButton size="sm" label={`Change before sending: ${text}`} title="Put in the chat box" onClick={() => z.setTyped(text)}>
            <Icon d={I.plus} size={15} />
          </IconButton>
        </div>
      ))}
    </section>
  );
}

/** Set on this device once a person has closed Zippie's hint on the chat bar. */
const CALL_KEY = "arrowsterr.zippie.call";

/** The chat box floating at the bottom of every page. offset moves it right of a page's own list (Skills, Knowledge). */
export function ZippieDock() {
  const z = useZippie();
  const bar = useRef<HTMLDivElement>(null);
  const [quiet, setQuiet] = useState(() => read(CALL_KEY) === "off");
  if (z.panel) return null;
  const calling = z.fresh && !quiet;
  return (
    <div className="zp-dock-wrap print:hidden">
      <div ref={bar} className={`zp-dock-in ${calling ? "is-calling" : ""}`}>
        {calling ? (
          <div className="zp-call">
            <button type="button" className="zp-call__ask" onClick={() => bar.current?.querySelector("textarea")?.focus()}>
              <span className="zp-call__say">Ask me anything about your SEO</span>
              <span className="zp-call__me" aria-hidden="true">
                <Zippie size={52} />
              </span>
            </button>
            <IconButton
              size="sm"
              label="Hide Zippie's hint"
              className="zp-call__x"
              onClick={() => {
                write(CALL_KEY, "off");
                setQuiet(true);
              }}
            >
              <Icon d={I.x} size={12} />
            </IconButton>
          </div>
        ) : null}
        <Composer
          skills={z.lib.skills}
          busy={z.busy}
          here={hereLabel(z.where)}
          pending={z.pending}
          onPending={z.setPending}
          onStop={z.stop}
          onSend={(t, k, withHere, files) => z.send(t, k, { here: withHere, files })}
          dock
        />
      </div>
    </div>
  );
}

/** Ask Zippie, in each page's header: opens and closes the panel on the right. */
export function AskZippie() {
  const z = useZippie();
  return (
    <Button variant="secondary" size="sm" className="zp-ask max-sm:hidden" aria-pressed={z.panel} onClick={() => z.setPanel(!z.panel)}>
      <span aria-hidden="true" className="flex">
        <Zippie size={16} mood={z.busy ? "thinking" : "idle"} />
      </span>
      Ask Zippie
    </Button>
  );
}

/** Zippie on the right of the page. It stays open as people move around the app. */
export function ZippiePanel({ onOpenFull }: { onOpenFull: () => void }) {
  const z = useZippie();
  const body = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useStickToBottom(body, content, z.messages.length, z.messages[z.messages.length - 1]?.role === "user", z.panel && z.messages.length > 0, z.threadId);
  useEffect(() => {
    if (!z.panel) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !(e.target as HTMLElement | null)?.closest?.(".zp-cbox")) z.setPanel(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [z]);
  if (!z.panel) return null;
  const title = z.threads.find((t) => t.id === z.threadId)?.title ?? "Zippie";
  return (
    <aside className="zp-panel print:hidden" aria-label="Zippie">
      <header className="zp-panel__head">
        <Zippie size={22} mood={z.busy ? "thinking" : "idle"} />
        <h2 className="sr-only">{title}</h2>
        <ChatsMenu />
        <span className="flex-1" />
        <button type="button" className="aw-iconbtn" onClick={z.newChat} aria-label="New chat" title="New chat">
          <Icon d={I.plus} size={16} />
        </button>
        <button type="button" className="aw-iconbtn" onClick={onOpenFull} aria-label="Open full page" title="Open full page">
          <Icon d={I.expand} size={15} />
        </button>
        <button type="button" className="aw-iconbtn" onClick={() => z.setPanel(false)} aria-label="Close" title="Close (Esc)">
          <Icon d={I.x} size={16} />
        </button>
      </header>
      <WorkingOn compact />
      <div ref={body} className="zp-panel__body">
        {z.messages.length ? (
          <Thread compact content={content} />
        ) : (
          <div className="zp-panel__empty">
            <h3 className="text-read font-semibold text-ink">Suggestions</h3>
            <div className="zp-sugg">
              {(SUGGEST[z.where.page] ?? START).map((s) => {
                const { text, skill } = typeof s === "string" ? { text: s, skill: null } : s;
                return (
                  <button key={text} type="button" onClick={() => z.send(text, skill)}>
                    <NavIcon name="chat" />
                    {text}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <div className="zp-panel__foot">
        <JumpToLatest show={stick.away && z.messages.length > 0} onJump={stick.jump} />
        <Composer
          skills={z.lib.skills}
          busy={z.busy}
          here={hereLabel(z.where)}
          pending={z.pending}
          onPending={z.setPending}
          onStop={z.stop}
          onSend={(t, k, withHere, files) => z.send(t, k, { here: withHere, files })}
        />
      </div>
    </aside>
  );
}

/** The Zippie page: the chat full width. */
/** A suggestion under the box: plain text, or text sent with a skill. */
export type Suggestion = string | { text: string; skill: string };

/** First questions to pick from. One that runs a skill is a card with the skill's picture. */
function Starters({ list, onPick }: { list: Suggestion[]; onPick: (text: string, skill?: string) => void }) {
  const cards = list.filter((s): s is Exclude<Suggestion, string> => typeof s !== "string");
  const words = list.filter((s): s is string => typeof s === "string");
  return (
    <>
      {cards.length ? (
        <div className="zp-starts">
          {cards.map((s) => (
            <Starter key={s.text} s={s} onPick={() => onPick(s.text, s.skill)} />
          ))}
        </div>
      ) : null}
      {words.length ? (
        <div className="zp-sugg">
          {words.map((s) => (
            <button key={s} type="button" onClick={() => onPick(s)}>
              <NavIcon name="chat" />
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

function Starter({ s, onPick }: { s: Exclude<Suggestion, string>; onPick: () => void }) {
  const [on, setOn] = useState(false);
  return (
    <button type="button" className="zp-start" onClick={onPick} onPointerEnter={() => setOn(true)} onPointerLeave={() => setOn(false)} onFocus={() => setOn(true)} onBlur={() => setOn(false)}>
      <span className="aw-fig-panel">
        <Figure name={figureOf({ slug: s.skill.replace("system:", "") })} play={on} />
      </span>
      {s.text}
    </button>
  );
}

/** The Zippie page. */
export function ZippieHome({
  hello = "What should Zippie do?",
  intro = "Zippie reads your Arrowsterr data, checks your site and drafts, and prepares fixes for your CMS. You approve every change.",
  nudge = false,
}: { hello?: string; intro?: string; /** Home: ask for a missing integration on top of the chat box. */ nudge?: boolean } = {}) {
  const z = useZippie();
  // The question a link carried goes into the box once, and leaves the address so a reload doesn't bring it back.
  const [ask] = useState(readAsk);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(ASK_PARAM)) return;
    params.delete(ASK_PARAM);
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
  }, []);
  // The page itself scrolls here (no box): the thread sticks to the bottom of the window.
  const page = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useStickToBottom(page, content, z.messages.length, z.messages[z.messages.length - 1]?.role === "user", z.messages.length > 0, z.threadId);
  if (z.lib.setup) return <div className="aw-callout m-6 max-w-xl">{z.lib.setup}</div>;
  if (!z.messages.length)
    return (
      <div className="zp-home">
        <ZippieGrid>
          <Figure name="zippie" play className="w-72" label="Zippie" />
        </ZippieGrid>
        <h1 className="zp-hello">{hello}</h1>
        <p className="max-w-md text-center text-lead text-muted">{intro}</p>
        <div className="w-full max-w-2xl">
          {nudge ? <ConnectNudge /> : null}
          <Composer skills={z.lib.skills} busy={z.busy} pending={z.pending} onPending={z.setPending} onStop={z.stop} onSend={(t, k, _here, files) => z.send(t, k, { files })} big autoFocus initial={ask} />
        </div>
        <Starters list={START} onPick={(text, skill) => z.send(text, skill)} />
        {z.error ? <ErrorNote error={z.error} onRetry={z.retry} className="w-full max-w-2xl" /> : null}
      </div>
    );
  return (
    <div className="zp-full">
      <WorkingOn />
      <div className="zp-full__scroll">
        <Thread content={content} />
      </div>
      <div className="zp-full__foot">
        <JumpToLatest show={stick.away} onJump={stick.jump} />
        <Composer skills={z.lib.skills} busy={z.busy} pending={z.pending} onPending={z.setPending} onStop={z.stop} onSend={(t, k, _here, files) => z.send(t, k, { files })} />
      </div>
    </div>
  );
}
