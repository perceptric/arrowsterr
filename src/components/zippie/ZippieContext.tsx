"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { RunAuth } from "@/lib/runner";
import type { Skill } from "@/lib/skills/format";
import type { WritingPiece } from "@/lib/writingChats";
import type { CmsConnection } from "@/lib/cmsTypes";
import { useApi, type Msg } from "./Cards";
import { errorText, httpError } from "@/lib/errors";
import { NAVIGATE_EVENT } from "../wizardStack";
import type { PickedFile } from "./pickedFile";

// Zippie's chat, shared by everything that shows it (docs/zippie-skills-plan.md): the chat bar on every page, the panel
// that opens on the right and stays open from page to page, the Zippie page, and the Chats menu. One
// chat at a time; a reply keeps streaming while you move around the app.

export type Thread = { id: string; title: string; updated_at: string; project_id: string | null; created_by?: string | null; kind?: string | null; pinned_at?: string | null; archived_at?: string | null; task_id?: string | null; /** The brand it's about. Null: no single one. */ brand_id?: string | null };
/** The Content writing folder and the Calendar pieces each writing chat worked on (writingChats.ts). */
export type Writing = { projectId: string | null; pieces: Record<string, WritingPiece[]> };
export type KnowledgeRow = { id: string; kind: "file" | "url" | "note"; name: string; source: string; chars: number; scope: "workspace" | "personal"; owner_id: string | null; created_at: string; updated_at: string; /** The brand it's about. Null: every brand. */ brand_id?: string | null };
export type Library = { skills: Skill[]; knowledge: KnowledgeRow[]; me: string; setup?: string };
/** What Zippie can reach for the brand on screen: Google's Search Console and Analytics, and the sites it publishes to. */
export type Links = { gsc: boolean; ga4: boolean; sites: CmsConnection[] };
/** The record on screen: a written draft (a doc) or an outline with no draft yet, with its Calendar piece and title. */
export type ZippieRecord = { id: string; kind: "draft" | "outline" | "piece"; item?: string | null; title?: string | null };
/** Where the person is: the brand picked, the page, and the record on screen when there is one. */
export type ZippieWhere = { brand: string | null; page: string; id?: string | null; kind?: ZippieRecord["kind"] | null; item?: string | null; title?: string | null };

type Named = { id: string; name: string };

type Ctx = {
  auth: RunAuth;
  canEdit: boolean;
  api: ReturnType<typeof useApi>;
  /** Every brand in the workspace, for naming the one a chat or page is about. */
  brands: Named[];
  /** The chats to list: the brand's on screen and those about no single one, or every brand's. */
  threads: Thread[];
  /** No chat about this brand yet, once the chats are read: Zippie calls from the chat bar. */
  fresh: boolean;
  everyBrand: boolean;
  setEveryBrand: (on: boolean) => void;
  writing: Writing;
  threadId: string | null;
  messages: Msg[];
  busy: boolean;
  error: string;
  lib: Library;
  where: ZippieWhere;
  /** The panel on the right, open or closed. Remembered on this device. */
  panel: boolean;
  setPanel: (open: boolean) => void;
  send: (text: string, skillKey?: string | null, opts?: { here?: boolean; files?: PickedFile[]; retry?: boolean }) => void;
  /** Send the last message again, after it failed: the failed turn comes off the screen first. */
  retry: () => void;
  openThread: (id: string) => void;
  newChat: () => void;
  stop: () => void;
  reloadLib: () => void;
  removeThread: (id: string) => void;
  /** Give a chat a new name. */
  renameThread: (id: string, title: string) => void;
  /** Pin a chat to the top of Zippie Chats, or unpin it. */
  pinThread: (id: string, on: boolean) => void;
  /** Say which brand a chat is about. */
  moveThread: (id: string, brandId: string) => void;
  /** Move a chat out of the list without deleting it, or bring it back. */
  archiveThread: (id: string, on: boolean) => void;
  /** A skill picked from the Skills page, waiting in the composer. */
  pending: Pick<Skill, "key" | "title"> | null;
  setPending: (s: Pick<Skill, "key" | "title"> | null) => void;
  /** Words on their way into the chat box: a follow-up the person wants to change before sending. */
  typed: string | null;
  setTyped: (text: string | null) => void;
  /** The record on screen, set by the page that shows it (the open draft or outline). */
  setRecord: (r: ZippieRecord | null) => void;
  /** The brand on screen, and what Zippie can reach for it. Null until loaded. */
  brandId: string | null;
  links: Links | null;
  /** Read them again, after a site was connected or taken off. */
  reloadLinks: () => void;
  /** The Knowledge panel, opened from the chat box. */
  knowledgeOpen: boolean;
  setKnowledgeOpen: (open: boolean) => void;
};

const ZippieCtx = createContext<Ctx | null>(null);
/** The address part that opens one chat: /home?chat=<id>. */
export const CHAT_PARAM = "chat";
const PANEL_KEY = "arrowsterr.zippieOpen";
export const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
export const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* storage blocked */
  }
};

export function ZippieProvider({ auth, canEdit, where, brandId, brands, onBrand, onZippiePage, children }: { auth: RunAuth; canEdit: boolean; where: Pick<ZippieWhere, "brand" | "page">; brandId: string | null; brands: Named[]; /** Put another brand on screen: a chat about it was opened. */ onBrand: (id: string) => void; onZippiePage: boolean; children: React.ReactNode }) {
  const api = useApi(auth);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [threadsRead, setThreadsRead] = useState(false);
  const [writing, setWriting] = useState<Writing>({ projectId: null, pieces: {} });
  const [everyBrand, setEveryBrand] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  // The brand the open chat is about.
  const [threadBrand, setThreadBrand] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lib, setLib] = useState<Library>({ skills: [], knowledge: [], me: "" });
  const [panel, setPanelState] = useState(() => read(PANEL_KEY) === "1");
  const [pending, setPending] = useState<Pick<Skill, "key" | "title"> | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [links, setLinks] = useState<{ brand: string; links: Links } | null>(null);
  const [linkReads, setLinkReads] = useState(0);
  const reloadLinks = useCallback(() => setLinkReads((n) => n + 1), []);
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    const load = async () => {
      // Either list can fail on its own (no Google set up on the server, no CMS table yet): it then counts as not connected.
      const [google, cms] = await Promise.all([
        api<{ connected?: boolean; gsc?: boolean; gscProperty?: string | null; ga4Property?: string | null }>("/api/seo-analytics", { action: "status", brandId }).catch(() => null),
        api<{ connections?: CmsConnection[] }>("/api/cms", { action: "list", brandId }).catch(() => null),
      ]);
      if (!live) return;
      const on = Boolean(google?.connected);
      setLinks({ brand: brandId, links: { gsc: on && Boolean(google?.gsc && google?.gscProperty), ga4: on && Boolean(google?.ga4Property), sites: cms?.connections ?? [] } });
    };
    void load();
    return () => {
      live = false;
    };
  }, [api, brandId, linkReads]);
  const [record, setRecord] = useState<ZippieRecord | null>(null);
  const stopRef = useRef<AbortController | null>(null);
  const chatBrand = threadBrand && threadBrand !== brandId ? (brands.find((b) => b.id === threadBrand)?.name ?? null) : null;
  const here: ZippieWhere = useMemo(
    () =>
      // A chat about another brand keeps going while you look around: what's on screen isn't part of it.
      chatBrand
        ? { brand: chatBrand, page: "" }
        : { brand: where.brand, page: where.page, id: record?.id ?? null, kind: record?.kind ?? null, item: record?.item ?? null, title: record?.title ?? null },
    [where.brand, where.page, record, chatBrand],
  );

  const setPanel = useCallback((open: boolean) => {
    setPanelState(open);
    write(PANEL_KEY, open ? "1" : null);
  }, []);
  const loadThreads = useCallback(() => {
    api<{ threads: Thread[]; writing?: Writing; setup?: string }>("/api/ask", { action: "threads" })
      .then((r) => {
        setThreads(r.threads);
        setThreadsRead(true);
        setWriting(r.writing ?? { projectId: null, pieces: {} });
      })
      .catch(() => {});
  }, [api]);
  const reloadLib = useCallback(() => {
    api<Library>("/api/ask/library", { action: "list" })
      .then(setLib)
      .catch((e) => setError(errorText(e)));
  }, [api]);
  useEffect(() => {
    loadThreads();
    reloadLib();
    const again = () => reloadLib();
    window.addEventListener("zippie:library", again);
    return () => window.removeEventListener("zippie:library", again);
    // Once per workspace. auth changes identity on every app render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.workspaceId]);

  const newChat = useCallback(() => {
    stopRef.current?.abort();
    setThreadId(null);
    setThreadBrand(null);
    setMessages([]);
    setError("");
  }, []);
  // Another brand picked: the next question starts a chat about it. A reply on its way is left to finish.
  const [seenBrand, setSeenBrand] = useState(brandId);
  if (seenBrand !== brandId) {
    setSeenBrand(brandId);
    if (threadBrand && threadBrand !== brandId && !busy) {
      setThreadId(null);
      setThreadBrand(null);
      setMessages([]);
      setError("");
    }
  }

  const openThread = useCallback(
    async (id: string) => {
      stopRef.current?.abort();
      setThreadId(id);
      setThreadBrand(null);
      setError("");
      setMessages([]);
      // The chat's pieces may have moved on since the list loaded.
      loadThreads();
      try {
        const r = await api<{ messages: Msg[]; thread?: { brand_id?: string | null } }>("/api/ask", { action: "thread", threadId: id });
        setMessages(r.messages);
        const brand = r.thread?.brand_id ?? null;
        setThreadBrand(brand);
        if (brand) onBrand(brand);
      } catch (e) {
        setError(errorText(e));
      }
    },
    [api, loadThreads, onBrand],
  );

  // A copied link names one chat. Open it, then tidy the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get(CHAT_PARAM);
    if (!id) return;
    params.delete(CHAT_PARAM);
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
    // Opening the chat the link names is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    openThread(id);
    if (!onZippiePage) setPanel(true);
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const removeThread = useCallback(
    async (id: string) => {
      try {
        await api("/api/ask", { action: "delete", threadId: id });
        setThreads((t) => t.filter((x) => x.id !== id));
        if (id === threadId) newChat();
      } catch (e) {
        setError(errorText(e));
      }
    },
    [api, threadId, newChat],
  );

  const renameThread = useCallback(
    async (id: string, title: string) => {
      const name = title.trim();
      if (!name) return;
      try {
        await api("/api/ask", { action: "rename", threadId: id, title: name });
        setThreads((t) => t.map((x) => (x.id === id ? { ...x, title: name } : x)));
      } catch (e) {
        setError(errorText(e));
      }
    },
    [api],
  );

  const flagThread = useCallback(
    async (id: string, action: "pin" | "archive", on: boolean) => {
      const at = on ? new Date().toISOString() : null;
      const field = action === "pin" ? "pinned_at" : "archived_at";
      const before = threads;
      setThreads((t) => t.map((x) => (x.id === id ? { ...x, [field]: at, ...(action === "archive" && on ? { pinned_at: null } : {}) } : x)));
      try {
        await api("/api/ask", { action, threadId: id, on });
      } catch (e) {
        setThreads(before);
        setError(errorText(e));
      }
    },
    [api, threads],
  );
  const pinThread = useCallback((id: string, on: boolean) => flagThread(id, "pin", on), [flagThread]);
  const moveThread = useCallback(
    async (id: string, to: string) => {
      try {
        await api("/api/ask", { action: "brand", threadId: id, brandId: to });
        setThreads((t) => t.map((x) => (x.id === id ? { ...x, brand_id: to } : x)));
        if (id === threadId) setThreadBrand(to);
      } catch (e) {
        setError(errorText(e));
      }
    },
    [api, threadId],
  );
  const archiveThread = useCallback(
    (id: string, on: boolean) => {
      flagThread(id, "archive", on);
      if (on && id === threadId) newChat();
    },
    [flagThread, threadId, newChat],
  );

  const send = useCallback(
    async (text: string, skillKey: string | null = null, opts: { here?: boolean; files?: PickedFile[]; retry?: boolean } = {}) => {
      const message = text.trim();
      if (!message || busy) return;
      if (!onZippiePage) setPanel(true);
      setError("");
      setBusy(true);
      const skill = skillKey ? lib.skills.find((s) => s.key === skillKey) : null;
      const at = opts.here === false ? null : here;
      const reply: Msg = { id: `a${Date.now()}`, role: "assistant", text: "", tools: [], cards: [], working: skill ? "Reading the skill" : "Thinking", run: skill ? { title: skill.title, slug: skill.slug } : undefined };
      const files = opts.files ?? [];
      const shown = files.length ? `${message}\n\nAttached: ${files.map((f) => f.name).join(", ")}` : message;
      setMessages((m) => [...m, { id: `u${Date.now()}`, role: "user", text: shown, sent: message, files: files.length ? files : undefined, tools: [], cards: [], skill: skill?.title, context: at && !onZippiePage ? at.page : undefined }, reply]);
      const patch = (f: (m: Msg) => Msg) => setMessages((all) => all.map((m) => (m.id === reply.id ? f(m) : m)));
      const ctrl = new AbortController();
      stopRef.current = ctrl;
      // The answer is over: the box is free again, though its follow-ups are still on the way.
      const settle = () => {
        patch((m) => ({ ...m, working: undefined, text: m.text || (ctrl.signal.aborted ? "_Stopped._" : m.text) }));
        if (stopRef.current !== ctrl) return;
        setBusy(false);
        stopRef.current = null;
      };
      try {
        const res = await fetch("/api/ask", {
          method: "POST",
          signal: ctrl.signal,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
          body: JSON.stringify({ action: "send", workspaceId: auth.workspaceId, threadId, message, files, skill: skillKey, retry: opts.retry === true, brandId, where: at && !onZippiePage ? at : at ? { brand: at.brand, page: "Zippie" } : null }),
        });
        if (!res.ok || !res.body) {
          throw httpError(res.status, await res.json().catch(() => ({})));
        }
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const e = JSON.parse(line);
            if (e.type === "thread") {
              setThreadId(e.id);
              setThreadBrand(e.brandId ?? null);
              setThreads((t) => (t.some((x) => x.id === e.id) ? t : [{ id: e.id, title: e.title, updated_at: new Date().toISOString(), project_id: e.projectId ?? null, brand_id: e.brandId ?? null }, ...t]));
            } else if (e.type === "title") setThreads((t) => t.map((x) => (x.id === e.id ? { ...x, title: e.title } : x)));
            else if (e.type === "text") patch((m) => ({ ...m, text: m.text + e.text, working: undefined }));
            else if (e.type === "tool") patch((m) => ({ ...m, working: e.label, text: m.text && !m.text.endsWith("\n\n") ? m.text + "\n\n" : m.text }));
            else if (e.type === "tool_done") patch((m) => ({ ...m, tools: e.name === "use_skill" ? m.tools : [...m.tools, e.name], working: "Thinking" }));
            else if (e.type === "skill") {
              const used = lib.skills.find((s) => s.title === e.title);
              patch((m) => ({ ...m, skill: e.title, run: { title: e.title, slug: used?.slug ?? "" } }));
            }
            else if (e.type === "changeset") patch((m) => ({ ...m, cards: [...m.cards, { kind: "changeset", id: e.id }] }));
            else if (e.type === "setup") patch((m) => ({ ...m, cards: [...m.cards, { kind: "setup", id: e.id }] }));
            else if (e.type === "proposal") patch((m) => ({ ...m, cards: [...m.cards, { kind: "proposal", id: `p${Date.now()}${m.cards.length}`, proposal: e.proposal }] }));
            else if (e.type === "writer") {
              patch((m) => ({ ...m, cards: [...m.cards, { kind: "writer", id: `w${Date.now()}${m.cards.length}`, card: e.card }] }));
              // A writer tool just linked a piece to this chat: show it in Working on.
              loadThreads();
            }
            else if (e.type === "question" || e.type === "permission") patch((m) => ({ ...m, cards: [...m.cards, { kind: e.type, id: `q${Date.now()}${m.cards.length}`, card: e.card }] }));
            else if (e.type === "done") settle();
            else if (e.type === "followups") patch((m) => ({ ...m, followups: e.items }));
            else if (e.type === "error") setError(errorText(e));
          }
        }
      } catch (e) {
        if (!ctrl.signal.aborted) setError(errorText(e));
      } finally {
        settle();
        loadThreads();
      }
    },
    [auth, brandId, busy, here, lib.skills, loadThreads, onZippiePage, setPanel, threadId],
  );
  const retry = useCallback(() => {
    const at = messages.map((m) => m.role).lastIndexOf("user");
    if (at < 0 || busy) return;
    const last = messages[at];
    setMessages((all) => all.slice(0, at));
    send(last.sent ?? last.text, lib.skills.find((s) => s.title === last.skill)?.key ?? null, { files: last.files, retry: true });
  }, [busy, lib.skills, messages, send]);

  const value: Ctx = {
    auth,
    canEdit,
    api,
    brands,
    fresh: threadsRead && !threads.some((t) => !t.brand_id || t.brand_id === brandId),
    threads: everyBrand || brands.length < 2 ? threads : threads.filter((t) => !t.brand_id || t.brand_id === brandId),
    everyBrand,
    setEveryBrand,
    writing,
    threadId,
    messages,
    busy,
    error,
    lib,
    where: here,
    panel: panel && !onZippiePage,
    setPanel,
    send,
    retry,
    openThread,
    newChat,
    stop: () => stopRef.current?.abort(),
    reloadLib,
    removeThread,
    renameThread,
    pinThread,
    moveThread,
    archiveThread,
    pending,
    setPending,
    typed,
    setTyped,
    setRecord,
    brandId,
    links: links && links.brand === brandId ? links.links : null,
    reloadLinks,
    knowledgeOpen,
    setKnowledgeOpen,
  };
  return <ZippieCtx.Provider value={value}>{children}</ZippieCtx.Provider>;
}

/** Zippie when the page sits inside the app, or null on pages without it. */
export function useZippieMaybe(): Ctx | null {
  return useContext(ZippieCtx);
}

export function useZippie(): Ctx {
  const c = useContext(ZippieCtx);
  if (!c) throw new Error("useZippie needs ZippieProvider.");
  return c;
}

/** Tell Zippie which record is on screen (the open draft or outline), for asks like "review this" or "make it 12". */
export function useZippieRecord(r: ZippieRecord | null) {
  const c = useContext(ZippieCtx);
  const set = c?.setRecord;
  const id = r?.id ?? null;
  const kind = r?.kind ?? null;
  const item = r?.item ?? null;
  const title = r?.title ?? null;
  useEffect(() => {
    if (!set) return;
    set(id && kind ? { id, kind, item, title } : null);
    return () => set(null);
  }, [set, id, kind, item, title]);
}

/** The words on the chip above the composer: the open record's title when there is one, else the page. */
export function hereLabel(w: ZippieWhere): { label: string; name: string } | null {
  if (!w.page) return null;
  const brand = w.brand ? ` · ${w.brand}` : "";
  if (w.id && w.title) return { label: `${w.kind === "outline" ? "Outline" : w.kind === "piece" ? "Piece" : "Draft"}: ${w.title}${brand}`, name: w.title };
  return { label: `${w.page}${w.brand ? `: ${w.brand}` : ""}`, name: w.page };
}

/** From this width the panel sits beside the page. Under it, it covers the page. */
const BESIDE_PX = 1100;

/** Open a page of the app from the chat. The chat stays open beside it where there's room. */
export function useOpenInApp(): (path: string) => void {
  const setPanel = useZippieMaybe()?.setPanel;
  return (path) => {
    window.dispatchEvent(new Event(NAVIGATE_EVENT));
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
    setPanel?.(window.innerWidth >= BESIDE_PX);
  };
}
