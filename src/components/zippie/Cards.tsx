"use client";

import { askConfirm } from "@/components/Dialogs";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RunAuth } from "@/lib/runner";
import { CMS, type CmsKind } from "@/lib/cmsTypes";
import { MAIN, parseSkill } from "@/lib/skills/format";
import type { Proposal } from "@/lib/zippieTools";
import type { WriterCard } from "@/lib/contentPicks";
import type { PermissionCard, QuestionCard } from "@/lib/storeCards";
import { linesOf } from "@/lib/storeEdit";
import { ConnectWizard } from "../ConnectWizard";
import { Markdown } from "../Markdown";
import { Zippie } from "../Zippie";
import { figureOf } from "@/lib/skillFigures";
import { Figure } from "../Figure";
import { AskPermissionCard, AskPersonCard } from "./AskCards";
import { DraftsCard } from "./DraftsCard";
import { useOpenInApp } from "./ZippieContext";
import { OutlineEditCard, PicksCard, PieceCard, ReviseCard } from "./WriterCards";
import { errorText, httpError } from "@/lib/errors";
import { Button, ErrorNote } from "../ui";

// Zippie's replies and the cards inside them: a change set to review, a Connect card, and a skill or Knowledge page to
// save. Shared by the chat bar's panel and the Zippie page.

export type Card = { kind: "changeset" | "setup"; id: string } | { kind: "proposal"; id: string; proposal: Proposal } | { kind: "writer"; id: string; card: WriterCard } | { kind: "question"; id: string; card: QuestionCard } | { kind: "permission"; id: string; card: PermissionCard };
/** sent and files: what a message sent, kept so Try again can send it the same way (text shows the files' names too). */
export type Msg = { id: number | string; role: "user" | "assistant"; text: string; tools: string[]; cards: Card[]; working?: string; skill?: string; /** The skill at work, so its picture can play beside the step. */ run?: { title: string; slug: string }; context?: string; /** What to ask next, shown while this is the latest answer. */ followups?: string[]; sent?: string; files?: { name: string; content?: string; pdf?: string }[] };
export type SendFn = (text: string, skillKey?: string | null) => void;

const TOOL_LABEL: Record<string, string> = {
  read_attached_file: "Read the file",
  graph_find: "Looked through the brand",
  graph_look: "Followed the links",
  graph_trace: "Traced how they connect",
  graph_missing: "Looked for gaps",
  graph_changed: "Checked what changed",
  list_cms_connections: "Checked your CMS",
  get_site_content: "Read your posts and pages",
  propose_changes: "Prepared changes",
  get_change_set: "Checked a change set",
  load_skill: "Loaded a skill",
  read_knowledge: "Read your knowledge",
  list_brands: "Looked up your brands",
  get_ai_visibility: "Read AI visibility",
  get_visibility_trend: "Read the trend",
  get_prompts: "Read your prompts",
  get_prompt_answers: "Read AI answers",
  get_competitors: "Compared competitors",
  get_cited_sources: "Read cited sources",
  get_ai_crawlers: "Checked AI crawlers",
  get_brand_presence: "Checked where AI gets its facts",
  get_content_plan: "Read the Content plan",
  get_topic_bank: "Read the topic bank",
  show_setup: "Opened a setup guide",
  add_to_content_plan: "Added to the Content plan",
  update_content_plan: "Updated the Content plan",
  remove_from_content_plan: "Removed from the Content plan",
  pick_content: "Picked from the Calendar",
  write_outline: "Started the outline",
  write_article: "Started the article",
  writing_status: "Checked the writer",
  publish_article: "Got it ready to publish",
  revise_draft: "Prepared changes to the draft",
  edit_outline: "Prepared changes to the outline",
  read_draft: "Read the draft",
  show_drafts: "Opened Drafts",
  ask_person: "Asked you",
  ask_permission: "Asked for permission",
  get_store_fixes: "Looked for product fixes",
  read_product: "Read the product",
  propose_product_changes: "Prepared the product fix",
  get_store_results: "Read the results",
  COMPOSIO_SEARCH_TOOLS: "Looked in your apps",
  COMPOSIO_GET_TOOL_SCHEMAS: "Looked in your apps",
  COMPOSIO_MULTI_EXECUTE_TOOL: "Worked in your apps",
};
const toolLabel = (n: string) => TOOL_LABEL[n] ?? n.replace(/_/g, " ");

export function useApi(auth: RunAuth) {
  // Read when a request goes out, so switching brands never makes a new function and reloads what's on screen.
  const brand = useRef(auth.brandId);
  useEffect(() => {
    brand.current = auth.brandId;
  }, [auth.brandId]);
  return useCallback(
    async <T,>(path: string, body: Record<string, unknown>): Promise<T> => {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
        body: JSON.stringify({ openBrand: brand.current, ...body, workspaceId: auth.workspaceId }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw httpError(res.status, out);
      return out as T;
    },
    [auth],
  );
}

// ─────────────── Icons ───────────────

export function Spark({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path d="M12 1.5c.6 4.9 2.9 8.6 10.5 10.5-7.6 1.9-9.9 5.6-10.5 10.5-.6-4.9-2.9-8.6-10.5-10.5C9.1 10.1 11.4 6.4 12 1.5z" fill="currentColor" />
    </svg>
  );
}
/** Open an app page in place, the way the sidebar does. */
export function goTo(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
export const Icon = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: d }} />
);
export const I = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowUp: '<path d="m6 15 6-6 6 6"/>',
  arrowDown: '<path d="m6 9 6 6 6-6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  play: '<path d="M7 4.5v15l12.5-7.5Z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3 14.5 21l-4.5-7-7-4.5Z"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  picture: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L6 20"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  note: '<path d="M4 4h16v12l-4 4H4Z"/><path d="M16 20v-4h4"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
  status: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  clip: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
  plug: '<path d="M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
};

/** past: the chat has moved on since this reply, so a card that asks something no longer takes an answer. */
export function Reply({ m, past, api, auth, canEdit, onSend }: { m: Msg; past: boolean; api: ReturnType<typeof useApi>; auth: RunAuth; canEdit: boolean; onSend: SendFn }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const openInApp = useOpenInApp();
  return (
    <div className="zp-reply">
      <Zippie size={30} mood={m.working ? "thinking" : "idle"} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        {m.skill && !m.working ? (
          <span className="zp-used">
            <Icon d={I.box} size={13} /> Used {m.skill}
          </span>
        ) : null}
        {m.tools.length ? (
          <div>
            <button type="button" className="zp-steps" onClick={() => setOpen(!open)} aria-expanded={open}>
              <Spark size={12} /> Did {m.tools.length} step{m.tools.length === 1 ? "" : "s"}
              <span className={`transition-transform ${open ? "rotate-90" : ""}`}>
                <Icon d={I.chev} size={13} />
              </span>
            </button>
            {open ? (
              <ul className="zp-steps__list">
                {m.tools.map((t, i) => (
                  <li key={i}>
                    <Icon d={I.check} size={13} /> {toolLabel(t)}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {m.text ? <Markdown text={m.text} onOpen={openInApp} /> : null}
        {m.cards.map((c) =>
          c.kind === "changeset" ? (
            <ChangeSetCard key={c.id} id={c.id} api={api} canEdit={canEdit} />
          ) : c.kind === "proposal" ? (
            <ProposalCard key={c.id} proposal={c.proposal} api={api} canEdit={canEdit} />
          ) : c.kind === "question" ? (
            <AskPersonCard key={c.id} card={c.card} past={past} onSend={onSend} />
          ) : c.kind === "permission" ? (
            <AskPermissionCard key={c.id} card={c.card} past={past} api={api} auth={auth} onSend={onSend} />
          ) : c.kind === "writer" ? (
            c.card.view === "drafts" ? (
              <DraftsCard key={c.id} brand={c.card.brand} siteId={c.card.site_id} group={c.card.group} />
            ) : c.card.view === "picks" ? (
              <PicksCard key={c.id} picks={c.card.picks} canEdit={canEdit} onSend={onSend} />
            ) : c.card.view === "revise" ? (
              <ReviseCard key={c.id} docId={c.card.doc_id} title={c.card.title} edits={c.card.edits} canEdit={canEdit} refresh={c.card.refresh} auth={auth} />
            ) : c.card.view === "outline_edit" ? (
              <OutlineEditCard key={c.id} briefId={c.card.brief_id} before={c.card.before} sections={c.card.sections} why={c.card.why} auth={auth} canEdit={canEdit} />
            ) : (
              <PieceCard key={c.id} itemId={c.card.item_id} keyword={c.card.keyword} api={api} auth={auth} canEdit={canEdit} onSend={onSend} publish={c.card.view === "publish"} />
            )
          ) : (
            <SetupCard key={c.id} id={c.id} auth={auth} canEdit={canEdit} onSend={onSend} />
          ),
        )}
        {m.working && m.run ? (
          <div className="zp-running" role="status" aria-live="polite">
            <div className="aw-fig-panel">
              <Figure name={figureOf(m.run)} play />
            </div>
            <span className="zp-running__words">
              <span className="zp-running__name">{m.run.title}</span>
              <span className="aw-agent-working text-ui">{m.working}...</span>
            </span>
          </div>
        ) : m.working ? (
          <span className="aw-agent-working text-ui" role="status" aria-live="polite">
            {m.working}...
          </span>
        ) : m.text ? (
          <div className="flex gap-1">
            <button
              type="button"
              className="aw-iconbtn aw-iconbtn--sm"
              title={copied ? "Copied" : "Copy"}
              aria-label="Copy"
              onClick={() => {
                navigator.clipboard.writeText(m.text).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              <Icon d={copied ? I.check : I.copy} size={14} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ─────────────── Cards in the chat ───────────────

type SetRow = { id: string; title: string; play?: string; status: string; step: string; error: string | null; cms_connections: { name: string; kind: string } | null };
type Change = { id: number; url: string | null; label: string; field: string; before: Record<string, unknown> | null; after: Record<string, unknown>; note: string; status: string; error: string | null };
const STATUS: Record<string, string> = {
  ready: "aw-tag--warn",
  proposed: "aw-tag--warn",
  approved: "aw-tag--muted",
  applied: "aw-tag--pos",
  undone: "aw-tag--muted",
  rejected: "aw-tag--muted",
  failed: "aw-tag--neg",
  partly: "aw-tag--warn",
  preparing: "aw-tag--muted",
  applying: "aw-tag--muted",
  running: "aw-tag--muted",
  done: "aw-tag--pos",
};

/** A change set Zippie prepared: review each change, approve, apply to the site, or undo. */
/** A card Zippie puts in the chat when something needs connecting. One click opens the guide. */
function SetupCard({ id, auth, canEdit, onSend }: { id: string; auth: RunAuth; canEdit: boolean; onSend: SendFn }) {
  const [kind, platform] = id.split(":") as ["cms" | "traffic", CmsKind | undefined];
  const [open, setOpen] = useState(false);
  const [connected, setConnected] = useState("");
  const label = CMS.find((c) => c.id === platform)?.label;
  if (kind === "traffic") {
    return (
      <div className="zp-setup-card">
        <Zippie size={34} mood="happy" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-lead font-medium text-ink">Google data</span>
          <span className="text-ui text-muted">Connect Google Analytics and Search Console.</span>
        </span>
        <Button
          variant="primary" size="sm"
          onClick={() => goTo("/analytics")}
        >
          Open Analytics
        </Button>
      </div>
    );
  }
  return (
    <div className="zp-setup-card">
      <Zippie size={34} mood="happy" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-lead font-medium text-ink">{connected ? `${connected} is connected` : `Connect ${label ?? "your CMS"}`}</span>
        <span className="text-ui text-muted">{connected ? "Zippie can read and fix your pages now." : "Zippie walks you through it, one click at a time."}</span>
      </span>
      {connected ? (
        <span className="aw-tag aw-tag--pos">Connected</span>
      ) : (
        <Button variant="primary" size="sm" onClick={() => setOpen(true)} disabled={!canEdit} title={canEdit ? undefined : "Ask an admin to connect it"}>
          Connect
        </Button>
      )}
      {open ? (
        <ConnectWizard
          auth={auth}
          platform={platform ?? null}
          onConnected={(c) => setConnected(c.name)}
          onClose={() => {
            setOpen(false);
            if (connected) onSend(`I connected ${connected}. Pick up where we left off.`, null);
          }}
        />
      ) : null}
    </div>
  );
}

export function ChangeSetCard({ id, api, canEdit }: { id: string; api: ReturnType<typeof useApi>; canEdit: boolean }) {
  const [set, setSet] = useState<SetRow | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [all, setAll] = useState(false);
  // Which action is running: "approve-all", "apply", "undo", or a change's id. Empty when none.
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await api<{ set: SetRow; changes: Change[] }>("/api/ask/changes", { action: "get", setId: id });
      setSet(r.set);
      setChanges(r.changes);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api, id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (set?.status !== "preparing" && set?.status !== "applying") return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [set?.status, load]);
  const act = async (key: string, body: Record<string, unknown>, ask?: string) => {
    if (ask && !(await askConfirm({ title: ask, action: "Continue", danger: false, about: { icon: "globe", kind: "Your website", name: set?.title } }))) return;
    setBusy(key);
    setError("");
    try {
      await api("/api/ask/changes", { ...body, setId: id });
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };
  if (!set) return <div className="zp-card text-ui text-muted">{error || "Getting the changes..."}</div>;
  const working = set.status === "preparing" || set.status === "applying";
  const open = changes.filter((c) => ["proposed", "rejected", "failed"].includes(c.status));
  const approved = changes.filter((c) => c.status === "approved");
  const live = changes.filter((c) => c.status === "applied");
  const shown = all ? changes : changes.slice(0, 3);
  return (
    <div className="zp-pcard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="zp-card__icon">
            <Spark size={13} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-lead font-medium text-ink">{set.title}</p>
            <p className="text-note text-muted">
              {set.cms_connections?.name ?? "CMS"} · <span className={`aw-tag ${STATUS[set.status] ?? ""}`}>{set.status}</span> {set.error || set.step}
            </p>
          </div>
        </div>
        {canEdit && !working ? (
          <div className="flex flex-wrap gap-2">
            {open.length ? (
              <Button variant="secondary" size="sm" disabled={Boolean(busy)} aria-busy={busy === "approve-all" || undefined} onClick={() => act("approve-all", { action: "review", approve: open.map((c) => c.id) })}>
                {busy === "approve-all" ? <span className="aw-spin" aria-hidden="true" /> : null}
                Approve all ({open.length})
              </Button>
            ) : null}
            {approved.length ? (
              <Button variant="primary" size="sm" disabled={Boolean(busy)} aria-busy={busy === "apply" || undefined} onClick={() => act("apply", { action: "apply" }, `Make ${approved.length} change${approved.length === 1 ? "" : "s"} live on ${set.cms_connections?.name ?? "your site"}? You can undo them.`)}>
                {busy === "apply" ? <span className="aw-spin" aria-hidden="true" /> : null}
                Apply {approved.length} to the {set.play === "store" ? "store" : "site"}
              </Button>
            ) : null}
            {live.length ? (
              <Button variant="secondary" size="sm" disabled={Boolean(busy)} aria-busy={busy === "undo" || undefined} onClick={() => act("undo", { action: "undo" }, `Undo ${live.length} change${live.length === 1 ? "" : "s"}? Everything goes back the way it was.`)}>
                {busy === "undo" ? <span className="aw-spin" aria-hidden="true" /> : null}
                Undo
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {working ? <span className="aw-agent-working text-ui">{set.step || "Working"}...</span> : null}
      {error ? <ErrorNote error={error} /> : null}
      {shown.length ? (
        <div className="flex flex-col divide-y divide-rule-faint">
          {shown.map((c) => (
            <div key={c.id} className="flex flex-col gap-2 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`aw-tag ${STATUS[c.status] ?? ""}`}>{c.status}</span>
                  {c.url ? (
                    <a href={c.url} target="_blank" rel="noreferrer" className="truncate text-ui font-medium text-ink hover:underline">
                      {c.label || c.url}
                    </a>
                  ) : (
                    <span className="truncate text-ui font-medium text-ink">{c.label}</span>
                  )}
                </span>
                {canEdit && !working && !["applied", "undone"].includes(c.status) ? (
                  <span className="flex shrink-0 gap-2">
                    {c.status !== "approved" ? (
                      <button type="button" className="aw-text-link text-ui" disabled={Boolean(busy)} aria-busy={busy === String(c.id) || undefined} onClick={() => act(String(c.id), { action: "review", approve: [c.id] })}>
                        {busy === String(c.id) ? "Saving..." : "Approve"}
                      </button>
                    ) : null}
                    {c.status !== "rejected" ? (
                      <button type="button" className="aw-text-link text-ui text-muted" disabled={Boolean(busy)} onClick={() => act(String(c.id), { action: "review", reject: [c.id] })}>
                        Skip
                      </button>
                    ) : null}
                  </span>
                ) : null}
              </div>
              <Diff c={c} />
              {c.error ? <p className="text-note text-neg">{errorText(c.error)}</p> : null}
            </div>
          ))}
        </div>
      ) : null}
      {changes.length > 3 ? (
        <button type="button" className="aw-text-link self-start text-ui" onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all ${changes.length} changes`}
        </button>
      ) : null}
    </div>
  );
}

/** What a change does, shown the way it reads on the page. */
function Diff({ c }: { c: Change }) {
  const a = c.after;
  if (c.field === "meta") {
    const b = c.before ?? {};
    return (
      <div className="grid gap-2 text-ui sm:grid-cols-2">
        <div className="rounded-aw bg-surface-2 p-3">
          <p className="mb-1 text-tiny font-medium text-muted">Now</p>
          <p className="font-medium text-ink">{String(b.title || "No SEO title")}</p>
          <p className="text-muted">{String(b.description || "No meta description")}</p>
        </div>
        <div className="rounded-aw bg-brand-pale p-3">
          <p className="mb-1 text-tiny font-medium text-brand">Zippie&apos;s version</p>
          <p className="font-medium text-ink">{String(a.title ?? "")}</p>
          <p className="text-muted">{String(a.description ?? "")}</p>
        </div>
      </div>
    );
  }
  if (c.field === "description" || c.field === "type") {
    const words = (v: Record<string, unknown> | null) => (c.field === "type" ? [String(v?.type ?? "")].filter(Boolean) : linesOf(String(v?.html ?? "")));
    return (
      <div className="grid gap-2 text-ui sm:grid-cols-2">
        {[{ name: "Now", lines: words(c.before), mine: false }, { name: "Zippie's version", lines: words(a), mine: true }].map((side) => (
          <div key={side.name} className={`max-h-80 overflow-auto rounded-aw p-3 ${side.mine ? "bg-brand-pale" : "bg-surface-2"}`}>
            <p className={`mb-1 text-tiny font-medium ${side.mine ? "text-brand" : "text-muted"}`}>{side.name}</p>
            {side.lines.length ? side.lines.map((l, i) => <p key={i} className="mb-1 wrap-break-word text-body">{l}</p>) : <p className="text-muted">Nothing yet</p>}
          </div>
        ))}
      </div>
    );
  }
  if (c.field === "barcode") {
    return (
      <ul className="flex flex-col gap-1 text-ui">
        {((a.variants as { id: string; title: string; barcode: string }[]) ?? []).map((v) => (
          <li key={v.id} className="text-muted">
            {v.title}: <span className="aw-num text-ink">{v.barcode}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (c.field === "alt") {
    return (
      <div className="flex flex-col gap-2 text-ui">
        {((a.images as { src: string; alt: string }[]) ?? []).map((img) => (
          <div key={img.src} className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.src} alt="" className="h-12 w-16 shrink-0 rounded-aw object-cover" loading="lazy" />
            <span className="text-muted">“{img.alt}”</span>
          </div>
        ))}
      </div>
    );
  }
  if (c.field === "faq") {
    return (
      <div className="flex flex-col gap-2 text-ui">
        {((a.items as { q: string; a: string }[]) ?? []).map((f) => (
          <div key={f.q}>
            <p className="font-medium text-ink">{f.q}</p>
            <p className="text-muted">{f.a}</p>
          </div>
        ))}
      </div>
    );
  }
  if (c.field === "links") {
    return (
      <ul className="flex flex-col gap-1 text-ui">
        {((a.links as { anchor: string; url: string }[]) ?? []).map((l) => (
          <li key={l.url + l.anchor} className="text-muted">
            “{l.anchor}” → <span className="text-ink">{l.url}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (c.field === "schema") {
    let pretty = String(a.json ?? "");
    try {
      pretty = JSON.stringify(JSON.parse(pretty), null, 2);
    } catch {}
    return (
      <details className="text-ui">
        <summary className="cursor-pointer text-muted">{c.note || "Structured data"}</summary>
        <pre className="aw-md-code mt-2 max-h-72">{pretty}</pre>
      </details>
    );
  }
  return <p className="text-ui text-muted">{c.note}</p>;
}

// ─────────────── Right panel: chats and projects ───────────────


/** A skill or Knowledge page Zippie wrote in the chat. Nothing saves until the person presses Save. */
function ProposalCard({ proposal, api, canEdit }: { proposal: Proposal; api: ReturnType<typeof useApi>; canEdit: boolean }) {
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const isSkill = proposal.kind === "skill";
  const head = isSkill ? parseSkill(proposal.files[MAIN] ?? "") : null;
  const title = isSkill ? head!.title || "New skill" : proposal.title;
  const save = async () => {
    setState("saving");
    setError("");
    try {
      if (proposal.kind === "skill") await api("/api/ask/library", { action: "skill_save", files: proposal.files, scope: proposal.scope });
      else await api("/api/ask/library", { action: "knowledge_save", name: proposal.title, content: proposal.body, scope: proposal.scope, brandId: proposal.brand?.id ?? null, replaces: proposal.replaces });
      setState("saved");
      window.dispatchEvent(new Event("zippie:library"));
    } catch (e) {
      setError(errorText(e));
      setState("");
    }
  };
  return (
    <div className="zp-pcard">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 text-faint">
          <Icon d={isSkill ? I.box : I.doc} size={15} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-ui font-medium text-ink wrap-break-word">{title}</span>
          <span className="text-note text-muted">
            {isSkill ? "Skill" : proposal.replaces ? `Knowledge, replaces ${proposal.replaces}` : "Knowledge page"} · {proposal.scope === "personal" ? "Personal" : isSkill ? "Workspace" : (proposal.brand?.name ?? "All brands")}
          </span>
        </span>
      </div>
      {isSkill && head?.head.description ? <p className="text-note text-muted wrap-break-word">{head.head.description}</p> : null}
      {open ? <pre className="zp-pcard__pre">{isSkill ? proposal.files[MAIN] : proposal.body}</pre> : null}
      {error ? <ErrorNote error={error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        {state === "saved" ? (
          <span className="aw-tag aw-tag--pos">Saved</span>
        ) : (
          <Button variant="primary" size="sm" onClick={save} disabled={!canEdit || state === "saving"} title={canEdit ? "" : "Editors and admins can save"}>
            {state === "saving" ? "Saving..." : isSkill ? "Save skill" : "Save to Knowledge"}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
          {open ? "Hide" : "Read it"}
        </Button>
      </div>
    </div>
  );
}
