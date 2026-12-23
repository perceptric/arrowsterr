"use client";

import { LockedNote } from "./Locked";
import { Dropdown } from "./Pickers";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ALERT_POINTS, EVENTS } from "@/lib/integrationTypes";
import type { RunAuth } from "@/lib/runner";
import { type Channel, CHANNELS, ConnectChannel } from "./ConnectChannel";
import { type About, Confirm } from "./Dialogs";
import { post } from "./research/shared";
import { useZippieMaybe } from "./zippie/ZippieContext";
import { errorText } from "@/lib/errors";
import { Button, ErrorNote, SkeletonRows } from "./ui";
import { Permissions, Wizard } from "./Wizard";
import { appMark, LinkPicture } from "./WizardPictures";

type Key = { id: string; name: string; prefix: string; created_at: string; last_used_at: string | null; partner?: boolean };
type Hook = { id: string; url: string; event: string; source: string; created_at: string };
/** A yes or no to ask before something stops working. */
type Asking = { title: string; text: string; action: string; about: About; run: () => void };
type State = { allowed: boolean; mcp?: boolean; setup?: string; slack?: boolean; teams?: boolean; discord?: boolean; points?: number; keys?: Key[]; hooks?: Hook[]; partner?: boolean };

/** Alerts in Microsoft Teams or Discord through a channel webhook. Same alerts as Slack, workspace-wide. */
function ChatHookCard({ kind, on, canEdit, act, ask, onConnect }: { kind: "teams" | "discord"; on: boolean; canEdit: boolean; act: (name: string, body: Record<string, unknown>, done?: string) => Promise<void>; ask: (a: Asking) => void; onConnect: () => void }) {
  const { name, logo } = CHANNELS[kind];
  return (
    <div className="aw-frame flex max-w-2xl flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-read font-medium text-ink">
          <img src={logo} alt="" width={18} height={18} />
          {name}
        </span>
        {on ? <span className="aw-tag aw-tag--pos">Connected</span> : null}
      </div>
      <p className="text-ui text-muted">The same visibility and AI Shopping alerts as Slack, sent to one {kind === "teams" ? "Teams" : "Discord"} channel for the whole workspace.</p>
      {canEdit ? (
        on ? (
          <button
            type="button"
            className="aw-text-link self-start text-ui text-neg"
            onClick={() => ask({ title: `Disconnect ${name}`, text: `Stop sending alerts to ${name}?`, action: "Disconnect", about: { icon: "bell", kind: "Alerts", name, logo }, run: () => act(`${kind}Off`, { action: `${kind}Off` }) })}
          >
            Disconnect
          </button>
        ) : (
          <Button variant="secondary" size="sm" className="self-start" onClick={onConnect}>
            Connect
          </Button>
        )
      ) : null}
    </div>
  );
}

const date = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Never");
const api = () => `${window.location.origin}/api/v1`;

const MCP_TOOLS = [
  ["get_ai_visibility", "Visibility, sentiment and position, by model and topic"],
  ["get_competitors", "Every brand AI names, with its quadrant, overall or per topic"],
  ["get_prompts", "Each prompt's results and the brands named most"],
  ["get_prompt_answers", "The full answer from each AI model for one prompt"],
  ["get_cited_sources", "The sites and pages AI links to"],
  ["get_visibility_trend", "Visibility by day against competitors"],
  ["get_content_plan / get_topic_bank", "Planned pieces and saved keyword ideas"],
  ["keyword_research", "Google volume and difficulty (uses tasks)"],
  ["domain_overview", "Any site's Google traffic and best keywords (uses tasks)"],
  ["add_prompts / add_to_content_plan", "Track new prompts and plan new pieces"],
  ["get_brand_voice / get_brief", "How the brand writes, and a piece's brief, to write from"],
  ["create_draft / update_draft", "Push a draft you wrote into Drafts, and fix it"],
  ["list_drafts / get_draft / score_draft", "Read drafts and score them against the house style and the brief"],
  ["publish_draft", "Send a draft to the brand's website"],
];

/** Copy a value, with a short "Copied" on the button. */
function CopyRow({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="flex items-center gap-2">
      <code aria-label={label} className="min-w-0 flex-1 truncate rounded-aw-sm border border-rule bg-surface-2 text-ink">
        {value}
      </code>
      <Button
        variant="secondary" size="sm" className="shrink-0"
        onClick={() => {
          navigator.clipboard.writeText(value).catch(() => {});
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? "Copied" : "Copy"}
      </Button>
    </span>
  );
}

/** Connect Claude, ChatGPT, Cursor or any MCP app. They sign in with OAuth, or use an API key. */
function McpCard({ off }: { off: boolean }) {
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "https://app.arrowsterr.com",
  );
  const url = `${origin}/api/mcp`;
  const cursor = JSON.stringify({ mcpServers: { arrowsterr: { url } } }, null, 2);
  return (
    <div className="aw-frame flex max-w-2xl flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-read font-medium text-ink">
          <img src="https://www.google.com/s2/favicons?domain=claude.ai&sz=64" alt="" width={18} height={18} />
          AI apps
        </span>
        <span className="aw-chip">MCP</span>
      </div>
      <p className="text-ui text-muted">
        Ask your AI app about your AI visibility, competitors and Content Plan, in plain words. &quot;How did our visibility change this week, and who passed us?&quot; Add this server address to any app that supports MCP.
      </p>
      {off ? <p className="text-ui text-muted">Connecting AI apps is on Starter and up.</p> : null}
      <CopyRow value={url} label="MCP server address" />
      <div className="flex flex-col divide-y divide-rule-faint border-y border-rule-faint text-ui">
        <details className="py-2.5" open>
          <summary className="cursor-pointer font-medium text-ink">Claude (web and desktop)</summary>
          <ol className="mt-2 ml-4 flex list-decimal flex-col gap-1 text-muted">
            <li>Open Settings → Connectors → Add custom connector.</li>
            <li>Name it Arrowsterr and paste the address above.</li>
            <li>Click Connect, sign in to Arrowsterr and pick a workspace. Workspace admins can connect.</li>
          </ol>
        </details>
        <details className="py-2.5">
          <summary className="cursor-pointer font-medium text-ink">ChatGPT</summary>
          <p className="mt-2 text-muted">In Settings → Apps and Connectors, turn on developer mode, create a connector with the address above and choose OAuth. ChatGPT sends you here to approve it.</p>
        </details>
        <details className="py-2.5">
          <summary className="cursor-pointer font-medium text-ink">Claude Code</summary>
          <div className="mt-2 flex flex-col gap-2 text-muted">
            <CopyRow value={`claude mcp add --transport http arrowsterr ${url}`} label="Claude Code command" />
            <span>Then type /mcp in Claude Code to sign in.</span>
          </div>
        </details>
        <details className="py-2.5">
          <summary className="cursor-pointer font-medium text-ink">Cursor and other apps</summary>
          <div className="mt-2 flex flex-col gap-2 text-muted">
            <span>Add this to your MCP settings (in Cursor: ~/.cursor/mcp.json). The app opens a sign-in page the first time.</span>
            <pre className="overflow-x-auto rounded-aw-sm border border-rule bg-surface-2 p-2 text-note text-ink">{cursor}</pre>
            <span>Apps without sign-in can send an API key from below as a header: Authorization: Bearer aw_live_…</span>
          </div>
        </details>
        <details className="py-2.5">
          <summary className="cursor-pointer font-medium text-ink">Tools</summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {MCP_TOOLS.map(([k, v]) => (
              <li key={k}>
                <code className="text-ink">{k}</code> <span className="text-muted">{v}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-muted">Up to 60 tool calls a minute. Keyword research uses your plan&apos;s tasks. Connected apps show up under API keys, where you can revoke them.</p>
        </details>
      </div>
    </div>
  );
}

type App = { slug: string; name: string; group: string; why: string; ask: string; logo: string; connection: { id: string; status: string } | null; stale: string[] };
type AppsState = { ready: boolean; allowed: boolean; groups?: string[]; apps: App[] };

function AppLogo({ src, size = 36 }: { src: string; size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-aw border border-rule-faint bg-surface-2" style={{ width: size, height: size }}>
      <img src={src} alt="" width={Math.round(size * 0.56)} height={Math.round(size * 0.56)} />
    </span>
  );
}

/** Apps for Zippie: Search Console, HubSpot, Notion and more, connected through Composio. Zippie reads them in chat. */
function AppsCard({ auth, isAdmin }: { auth: RunAuth; isAdmin: boolean }) {
  const zippie = useZippieMaybe();
  const [s, setS] = useState<AppsState | null>(null);
  const [group, setGroup] = useState("All");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState<App | null>(null);
  const [adding, setAdding] = useState<App | null>(null);
  const load = () =>
    post<AppsState>(auth, "/api/ask/apps", { action: "list" })
      .then(setS)
      .catch((e) => setError(errorText(e)));
  useEffect(() => {
    load();
    // Loading once on open is the point of this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth]);

  async function connect(slug: string) {
    setBusy(slug);
    setError("");
    try {
      const r = await post<{ url: string }>(auth, "/api/ask/apps", { action: "connect", slug });
      window.location.assign(r.url);
    } catch (e) {
      setError(errorText(e));
      setBusy("");
    }
  }
  async function disconnect(a: App) {
    if (!a.connection) return;
    setBusy(a.slug);
    setError("");
    try {
      await post(auth, "/api/ask/apps", { action: "disconnect", id: a.connection.id });
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  if (!s?.ready) return null;
  const back = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("app");
  const returned = back ? s.apps.find((a) => a.slug === back) : null;
  const connected = s.apps.filter((a) => a.connection);
  const rest = s.apps.filter((a) => !a.connection && (group === "All" || a.group === group));
  const groups = ["All", ...(s.groups ?? [...new Set(s.apps.map((a) => a.group))])].filter((g) => g === "All" || s.apps.some((a) => !a.connection && a.group === g));
  const canConnect = isAdmin && s.allowed;
  return (
    <div className="aw-frame flex max-w-2xl flex-col gap-5 p-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-read font-medium text-ink">Apps for Zippie</span>
          {connected.length ? <span className="aw-tag aw-tag--pos">{connected.length} connected</span> : null}
        </div>
        <p className="text-ui text-muted">Connect your tools, then ask Zippie about them in chat. Zippie reads them for everyone in the workspace. It only adds or changes things when an editor says yes, and it never deletes.</p>
      </div>
      {!s.allowed ? <div className="aw-callout text-ui">Apps for Zippie are on Starter and up.</div> : null}
      {returned ? <div className="aw-callout text-ui">{returned.connection ? `${returned.name} is connected. Ask Zippie about it below.` : `${returned.name} didn't finish connecting. Try again.`}</div> : null}
      {error ? <ErrorNote error={error} /> : null}

      {connected.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="aw-int-head">Connected apps</h3>
          <ul className="flex flex-col divide-y divide-rule-faint rounded-aw-lg border border-rule-faint">
            {connected.map((a) => (
              <li key={a.slug} className="flex flex-wrap items-center gap-3 px-3 py-3">
                <AppLogo src={a.logo} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-lead font-medium text-ink">{a.name}</span>
                  <span className="text-note text-muted">{a.why}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  {zippie ? (
                    <Button variant="secondary" size="sm" onClick={() => zippie.send(a.ask)}>
                      Ask Zippie
                    </Button>
                  ) : null}
                  {isAdmin ? (
                    <Button variant="ghost" size="sm" className="text-muted" disabled={Boolean(busy)} onClick={() => setAsking(a)}>
                      {busy === a.slug ? "Removing..." : "Disconnect"}
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {groups.length > 1 ? (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <h3 className="aw-int-head">{connected.length ? "More apps" : "Apps"}</h3>
            <div className="flex flex-wrap gap-1.5">
              {groups.map((g) => (
                <button key={g} type="button" className={`aw-chip aw-chip--btn${g === group ? " is-on" : ""}`} onClick={() => setGroup(g)}>
                  {g}
                </button>
              ))}
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
            {rest.map((a) => (
              <li key={a.slug} className="flex">
                <button
                  type="button"
                  className="group flex w-full flex-col items-start gap-2.5 rounded-aw-lg border border-rule-faint p-3 text-left transition-colors hover:border-rule hover:bg-surface-2 disabled:cursor-default disabled:hover:border-rule-faint disabled:hover:bg-transparent"
                  disabled={!canConnect || Boolean(busy)}
                  title={canConnect ? `Connect ${a.name}` : s.allowed ? "Workspace admins connect apps" : undefined}
                  onClick={() => (setError(""), setAdding(a))}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <AppLogo src={a.logo} size={32} />
                    {canConnect ? <span className="text-note font-medium text-brand opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Connect →</span> : null}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-ui font-medium text-ink">{a.name}</span>
                    <span className="text-note leading-snug text-muted">{a.why}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-note text-faint">Sign-ins go through Composio. Each workspace connects its own accounts.</p>
      {adding ? (
        <Wizard
          icon="plug"
          name="Apps for Zippie"
          title={`Connect ${adding.name}`}
          sub={`${adding.why.replace(/\.$/, "")}. Sign in on the next page, and you'll come back here when it's done.`}
          stage={<LinkPicture to={{ icon: appMark(adding.logo, adding.name), name: adding.name, line: adding.group }} />}
          onClose={() => setAdding(null)}
          footer={
            <Button variant="primary" disabled={Boolean(busy)} onClick={() => connect(adding.slug)}>
              {busy === adding.slug ? "Opening..." : `Connect ${adding.name}`}
            </Button>
          }
        >
          <Permissions lines={["Zippie reads it for everyone in the workspace", "It only adds or changes things when an editor says yes", "It never deletes anything"]} />
          <p className="text-ui text-muted">The sign-in goes through Composio. You can disconnect it here any time.</p>
          {error ? <ErrorNote error={error} /> : null}
        </Wizard>
      ) : null}
      {asking ? (
        <Confirm
          title={`Disconnect ${asking.name}`}
          text={`Zippie stops reading ${asking.name} for everyone in this workspace.`}
          action="Disconnect"
          about={{ icon: "plug", kind: "App for Zippie", name: asking.name, logo: asking.logo }}
          onConfirm={() => {
            disconnect(asking);
            setAsking(null);
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}

/** AI apps (Starter and up), and Slack alerts, API keys and webhooks (Pro and up). */
export function IntegrationsSettings({ auth, isAdmin }: { auth: RunAuth; isAdmin: boolean }) {
  const [s, setS] = useState<State | null>(null);
  const [adding, setAdding] = useState<Channel | null>(null);
  const [points, setPoints] = useState(5);
  const [keyName, setKeyName] = useState("");
  const [fresh, setFresh] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [asking, setAsking] = useState<Asking | null>(null);

  const load = () =>
    post<State>(auth, "/api/integrations", { action: "get" })
      .then((r) => {
        setS(r);
        if (r.points) setPoints(r.points);
      })
      .catch((e) => setError(errorText(e)));
  useEffect(() => {
    load();
    // Loading once on open is the point of this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth]);

  async function act(name: string, body: Record<string, unknown>, done?: string) {
    setBusy(name);
    setError("");
    setNotice("");
    try {
      const r = await post<{ key?: string }>(auth, "/api/integrations", body);
      if (r.key) setFresh(r.key);
      if (done) setNotice(done);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  if (!s) return error ? <ErrorNote error={error} onRetry={() => (setError(""), load())} /> : <SkeletonRows rows={4} cols={2} />;
  const off = !s.allowed;
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="aw-h4">Integrations</h2>
        <p className="max-w-2xl text-lead text-muted">Use Arrowsterr from Claude, ChatGPT and Cursor, connect your apps to Zippie, get alerts in Slack, Teams or Discord, and connect Zapier or your own tools with the API.</p>
      </div>
      {off && !s.mcp ? <div className="aw-callout max-w-2xl">AI apps are on Starter and up.</div> : null}
      {s.setup ? <div className="aw-callout max-w-2xl">{s.setup}</div> : null}
      {error ? <ErrorNote error={error} className="max-w-2xl" /> : null}
      {notice ? <div className="aw-callout max-w-2xl">{notice}</div> : null}

      <McpCard off={!s.mcp && off} />
      <AppsCard auth={auth} isAdmin={isAdmin} />

      {off ? (
        <LockedNote id="alerts" />
      ) : (
        <>
          {/* Slack */}
          <div className="aw-frame flex max-w-2xl flex-col gap-3 p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-read font-medium text-ink">
                <img src={CHANNELS.slack.logo} alt="" width={18} height={18} />
                Slack
              </span>
              {s.slack ? <span className="aw-tag aw-tag--pos">Connected</span> : null}
            </div>
            <p className="text-ui text-muted">The workspace&apos;s channel and default alert size. A brand can have its own in Settings → Brand → Slack and alerts.</p>
            {isAdmin ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-ui text-muted">
                    Default alert size
                    <Dropdown label="Points" value={points} onChange={setPoints} className="aw-dropdown--sm" options={ALERT_POINTS.map((p) => ({ id: p, label: `${p} points` }))} />
                  </label>
                  {s.slack ? (
                    <>
                      <Button variant="secondary" size="sm" disabled={Boolean(busy)} onClick={() => act("points", { action: "points", points }, "Saved.")}>
                        Save
                      </Button>
                      <button type="button" className="aw-text-link text-ui text-neg" onClick={() => setAsking({ title: "Disconnect Slack", text: "Stop Slack alerts for brands without their own channel?", action: "Disconnect", about: { icon: "bell", kind: "Alerts", name: "Slack", logo: CHANNELS.slack.logo }, run: () => act("off", { action: "slackOff" }) })}>
                        Disconnect
                      </button>
                    </>
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => setAdding("slack")}>
                      Connect
                    </Button>
                  )}
                </div>
              </>
            ) : null}
          </div>

          <ChatHookCard kind="teams" on={Boolean(s.teams)} canEdit={isAdmin} act={act} ask={setAsking} onConnect={() => setAdding("teams")} />
          <ChatHookCard kind="discord" on={Boolean(s.discord)} canEdit={isAdmin} act={act} ask={setAsking} onConnect={() => setAdding("discord")} />
        </>
      )}

      {off ? <LockedNote id="api" /> : null}
      {/* API keys. Old keys stay listed on a lower plan, so they can still be revoked. */}
      {!off || s.keys?.length ? (
        <div className="aw-frame flex max-w-2xl flex-col gap-3 p-5">
          <span className="flex items-center gap-2 text-read font-medium text-ink">
            <img src="https://www.google.com/s2/favicons?domain=zapier.com&sz=64" alt="" width={18} height={18} />
            API keys and Zapier
          </span>
          <p className="text-ui text-muted">
            Use a key in Zapier, or call the API from your own tools. Send it in the <code>X-API-Key</code> header to <code>{typeof window === "undefined" ? "/api/v1" : api()}</code>.
          </p>
          {fresh ? (
            <div className="flex flex-col gap-2 rounded-aw bg-brand-pale p-3">
              <span className="text-ui font-medium text-ink">Copy your key now. It won&apos;t be shown again.</span>
              <span className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-aw-sm bg-paper">{fresh}</code>
                <Button variant="secondary" size="sm" onClick={() => navigator.clipboard.writeText(fresh)}>
                  Copy
                </Button>
              </span>
            </div>
          ) : null}
          {s.keys?.length ? (
            <ul className="flex flex-col divide-y divide-rule-faint border-y border-rule-faint">
              {s.keys.map((k) => (
                <li key={k.id} className="flex items-center justify-between gap-3 py-2.5 text-ui">
                  <span className="flex min-w-0 flex-col">
                    <span className="text-ink">
                      {k.name}
                      {k.partner ? <span className="aw-tag aw-tag--muted ml-2">Partner</span> : null}
                    </span>
                    <span className="text-muted">
                      <code>{k.prefix}…</code> · last used {date(k.last_used_at)}
                    </span>
                  </span>
                  {isAdmin ? (
                    <button type="button" className="aw-text-link text-ui text-neg" onClick={() => setAsking({ title: "Revoke key", text: `Revoke "${k.name}"? Anything using it stops working.`, action: "Revoke", about: { icon: "key", kind: "API key", name: k.name }, run: () => act("revoke", { action: "revoke", id: k.id }) })}>
                      Revoke
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {isAdmin && !off ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                act("key", { action: "key", name: keyName || "Zapier" });
                setKeyName("");
              }}
            >
              <input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Key name, like Zapier" aria-label="Key name" className="aw-input py-2 text-lead" />
              <Button type="submit" variant="primary" size="sm" className="shrink-0" disabled={Boolean(busy)}>
                Create key
              </Button>
            </form>
          ) : null}
          {isAdmin && !off && s.partner ? (
            <div className="flex flex-col gap-2">
              <span className="text-ui text-muted">A partner key makes a brand for each of your customers, and keys that see only that brand. Only the owner can make one.</span>
              <Button variant="secondary" size="sm" className="self-start" disabled={Boolean(busy)} onClick={() => act("partnerKey", { action: "partnerKey", name: keyName || "Partner key" })}>
                Create partner key
              </Button>
            </div>
          ) : null}
          <details className="text-ui">
            <summary className="cursor-pointer font-medium text-ink">Endpoints and events</summary>
            <ul className="mt-2 flex flex-col gap-1 font-mono text-note text-muted">
              <li>GET /me</li>
              <li>GET /brands</li>
              <li>GET /visibility?brand_id=…&amp;days=30</li>
              <li>GET /prompts?brand_id=…</li>
              <li>GET /topic-bank?brand_id=…</li>
              <li>GET /calendar?brand_id=…</li>
              <li>POST /webhooks {"{ url, event }"} · DELETE /webhooks/{"{id}"}</li>
            </ul>
            <ul className="mt-3 flex flex-col gap-1.5">
              {Object.entries(EVENTS).map(([k, v]) => (
                <li key={k}>
                  <code className="text-ink">{k}</code> <span className="text-muted">{v}</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      ) : null}

      {/* Webhooks made by Zapier or the API */}
      {!off && s.hooks?.length ? (
        <div className="aw-frame flex max-w-2xl flex-col gap-2 p-5">
          <span className="text-read font-medium text-ink">Webhooks</span>
          <ul className="flex flex-col divide-y divide-rule-faint">
            {s.hooks.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2 text-ui">
                <span className="flex min-w-0 flex-col">
                  <span className="text-ink">
                    <code>{h.event}</code> → {h.url}
                  </span>
                  <span className="text-muted">{h.source === "zapier" ? "Zapier" : "API"} · {date(h.created_at)}</span>
                </span>
                {isAdmin ? (
                  <button type="button" className="aw-text-link text-ui text-neg" disabled={Boolean(busy)} aria-busy={busy === "unhook" || undefined} onClick={() => act("unhook", { action: "unhook", id: h.id }, "Webhook removed.")}>
                    {busy === "unhook" ? "Removing..." : "Remove"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {asking ? (
        <Confirm
          title={asking.title}
          text={asking.text}
          action={asking.action}
          about={asking.about}
          onConfirm={() => {
            asking.run();
            setAsking(null);
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {adding ? (
        <ConnectChannel
          channel={adding}
          scope={adding === "slack" ? "Alerts go to one channel for the whole workspace. A brand can have its own channel too." : "Alerts go to one channel for the whole workspace."}
          connect={async (url) => {
            await post(auth, "/api/integrations", adding === "slack" ? { action: "slack", url, points } : { action: adding, url });
            await load();
          }}
          onClose={() => setAdding(null)}
        />
      ) : null}
    </section>
  );
}
