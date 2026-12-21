"use client";

// Plan & Create › Writer: the brand's AI writer and its settings, laid out like an agent's training pages. Write is
// Zippie as the content writer: it picks from the Calendar (pick_content), writes outlines and articles
// (write-outline, write-article) and shows each piece as a card that updates as it's written. Train holds what the
// writer works from: the voice and persona, the guidelines, the rules, the writing skills and Knowledge
// (writerSettings.ts). Autopilot writes on a schedule from the same Calendar; its settings live on the brand's site
// (contentPicks.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { settingsCounts } from "@/lib/writerSettings";
import { BrandGuidelines } from "../BrandGuidelines";
import { BrandVoiceSettings } from "../BrandVoice";
import { NavIcon } from "../NavIcon";
import { WriterPersonaSettings } from "../WriterPersona";
import { useWriterSettings, WriterKnowledge, WriterRules, WriterSkills } from "../writer/WriterSettings";
import { AUTOPILOT_OFF, cleanAutopilot, hourLabel, localClock, type Autopilot } from "@/lib/contentPicks";
import { getWorkspaceSettings, listCalendar, saveSite, type Brand, type CalendarItem, type Site } from "@/lib/db";
import { putStash } from "@/lib/stash";
import { Dropdown } from "../Pickers";
import { Modal } from "../reports/Dialog";
import { statusLabel, STATUS_PICK } from "../research/shared";
import { statusChoice } from "@/lib/library";
import { useBrandSite } from "../writer/parts";
import { goTo, I, Icon } from "./Cards";
import { ZippieHome, type Suggestion } from "./Chat";
import { RecentWriting } from "./WritingChats";
import { useZippie } from "./ZippieContext";
import { errorText } from "@/lib/errors";
import { Button, ErrorNote } from "../ui";

const START: Suggestion[] = [
  { text: "Write today's top pick", skill: "system:write-article" },
  { text: "Outline the next 3 posts", skill: "system:write-outline" },
  "What's next on my Calendar?",
];

type View = "write" | "voice" | "guidelines" | "rules" | "skills" | "knowledge";
const TRAIN: { id: Exclude<View, "write">; label: string; icon: string }[] = [
  { id: "voice", label: "Voice", icon: "voice" },
  { id: "guidelines", label: "Guidelines", icon: "book" },
  { id: "rules", label: "Rules", icon: "list" },
  { id: "skills", label: "Skills", icon: "layers" },
  { id: "knowledge", label: "Knowledge", icon: "doc" },
];
const isView = (v: string | null): v is View => v === "write" || TRAIN.some((t) => t.id === v);
const readView = (): View => {
  const v = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("view");
  return isView(v) ? v : "write";
};
function writeView(v: View) {
  const p = new URLSearchParams(window.location.search);
  if (v === "write") p.delete("view");
  else p.set("view", v);
  window.history.replaceState(null, "", window.location.pathname + (p.size ? `?${p}` : ""));
}

const cadenceLabel = (a: Autopilot) => (a.cadence === "weekdays" ? "Weekdays" : "Every day");

export function WriterPage({ sb, brand, canEdit, userId, workspaceId }: { sb: SupabaseClient; brand: Brand; canEdit: boolean; userId: string; workspaceId: string }) {
  const z = useZippie();
  const { site } = useBrandSite(sb, brand, canEdit);
  const [tz, setTz] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    getWorkspaceSettings(sb, workspaceId)
      .then((s) => setTz(s?.timezone ?? null))
      .catch(() => {});
  }, [sb, workspaceId]);
  const [items, setItems] = useState<CalendarItem[]>([]);
  useEffect(() => {
    if (!site) return;
    let live = true;
    listCalendar(sb, site.id)
      .then((rows) => live && setItems(rows))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sb, site]);
  const auto = cleanAutopilot(site?.profile.autopilot);
  const status = auto.on ? `${cadenceLabel(auto)}, ${hourLabel(auto.hour)}` : "Off";

  const [view, setView] = useState<View>(readView);
  const pick = (v: View) => {
    setView(v);
    writeView(v);
  };
  const cfg = useWriterSettings(sb, brand, workspaceId);
  const counts = cfg.settings ? settingsCounts(cfg.settings, z.lib.knowledge.filter((d) => d.scope === "workspace").length) : null;
  const count = (id: View) => (counts && (id === "rules" || id === "skills" || id === "knowledge") ? counts[id] : null);

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="aw-h2 mb-0">Writer</h1>
        <span className="flex items-center gap-2">
          <Button variant="secondary" size="sm" disabled={!site} onClick={() => setEditing(true)}>
            <span className={`inline-block h-2 w-2 rounded-full ${auto.on ? "bg-pos" : "bg-faint"}`} aria-hidden="true" />
            Autopilot · {status}
          </Button>
          {view === "write" && z.messages.length ? (
            <button type="button" className="aw-iconbtn" onClick={z.newChat} aria-label="New chat" title="New chat">
              <Icon d={I.plus} />
            </button>
          ) : null}
        </span>
      </header>
      <div className="wr-shell">
        <nav className="wr-nav" aria-label="Writer">
          <button type="button" aria-current={view === "write" ? "page" : undefined} onClick={() => pick("write")} className={`aw-mod__item ${view === "write" ? "is-on" : ""}`}>
            <NavIcon name="pen" />
            Write
          </button>
          <span className="wr-nav__label">Train</span>
          {TRAIN.map((t) => (
            <button key={t.id} type="button" aria-current={view === t.id ? "page" : undefined} onClick={() => pick(t.id)} className={`aw-mod__item ${view === t.id ? "is-on" : ""}`}>
              <NavIcon name={t.icon} />
              <span className="flex-1">{t.label}</span>
              {count(t.id) !== null ? <span className="wr-nav__count">{count(t.id)}</span> : null}
            </button>
          ))}
        </nav>
        <div className="wr-main">
          {view === "write" ? (
            <ZippieHome
              titled
              hello="What should Zippie write?"
              intro="Zippie picks from your Calendar, researches the topic, outlines it from what people search and writes the draft."
              start={START}
              footer={
                <>
                  {auto.on ? (
                    <p className="flex items-center gap-2 text-[13px] text-muted">
                      <span className="inline-block h-2 w-2 rounded-full bg-pos" aria-hidden="true" />
                      Autopilot writes {auto.count === 1 ? "1 article" : `${auto.count} articles`} {auto.cadence === "weekdays" ? "every weekday" : "every day"} at {hourLabel(auto.hour)}.
                    </p>
                  ) : null}
                  <NextUp items={items} />
                  <RecentWriting />
                </>
              }
            />
          ) : view === "voice" ? (
            <div className="wr-page">
              <p className="wr-page__lead">Who&apos;s writing and how they sound. The persona comes from your own site and posts; the voice is the tone, words and reader every article is written for.</p>
              <WriterPersonaSettings key={`p${brand.id}`} auth={z.auth} brand={brand} canEdit={canEdit} />
              <BrandVoiceSettings key={brand.id} auth={z.auth} brand={brand} canEdit={canEdit} />
            </div>
          ) : view === "guidelines" ? (
            <div className="wr-page">
              <p className="wr-page__lead">Your brand&apos;s written rules, links and reference files. The writer reads the rules and links with every brief and draft.</p>
              <BrandGuidelines key={brand.id} sb={sb} workspaceId={workspaceId} brand={brand} canEdit={canEdit} />
            </div>
          ) : view === "rules" ? (
            <WriterRules api={cfg} canEdit={canEdit} />
          ) : view === "skills" ? (
            <WriterSkills api={cfg} canEdit={canEdit} />
          ) : (
            <WriterKnowledge api={cfg} canEdit={canEdit} />
          )}
        </div>
      </div>
      {editing && site ? <AutopilotDialog site={site} brand={brand} tz={tz} userId={userId} canEdit={canEdit} sb={sb} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

const dueLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The next few Calendar pieces that are not live yet, soonest first. A piece in Drafts opens there; any other starts a writing chat. */
function NextUp({ items }: { items: CalendarItem[] }) {
  const z = useZippie();
  const next = items
    .filter((i) => i.status !== "published")
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.created_at.localeCompare(b.created_at))
    .slice(0, 5);
  if (!next.length) return null;
  return (
    <section aria-label="Next up" className="mt-6 flex w-full max-w-2xl flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-ink">Next up</h2>
        <button type="button" className="aw-text-link text-[13px]" onClick={() => goTo(`/calendar${window.location.search}`)}>
          Open Calendar
        </button>
      </div>
      <ul className="flex flex-col overflow-hidden rounded-aw-lg border border-rule bg-white">
        {next.map((i) => {
          const inDrafts = i.status === "writing" || i.status === "review";
          const pick = STATUS_PICK.find((s) => s.id === statusChoice(i));
          return (
            <li key={i.id} className="not-first:border-t not-first:border-rule-faint">
              <button
                type="button"
                className="flex w-full items-center gap-3.5 px-4 py-3 text-left hover:bg-surface-2"
                title={inDrafts ? "Open in Drafts" : "Write with Zippie"}
                onClick={() => (inDrafts ? goTo(`/drafts?item=${i.id}`) : z.send(`Write "${i.keyword}"`, "system:write-article"))}
              >
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{i.keyword}</span>
                <span className="aw-num flex-none text-[13px] text-muted">{i.due_date ? dueLabel(i.due_date) : "No date"}</span>
                <span className={`aw-tag flex-none ${pick?.tone ?? ""}`}>{statusLabel(i)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Autopilot's settings for one brand. Saving makes the person who saves it the one the runs start as. */
function AutopilotDialog({ sb, site, brand, tz, userId, canEdit, onClose }: { sb: SupabaseClient; site: Site; brand: Brand; tz: string | null; userId: string; canEdit: boolean; onClose: () => void }) {
  const saved = cleanAutopilot(site.profile.autopilot);
  const [a, setA] = useState<Autopilot>(site.profile.autopilot ? saved : { ...AUTOPILOT_OFF, on: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clock = localClock(new Date(), tz);
  const laterToday = clock.hour < a.hour && saved.lastRun !== clock.day && (a.cadence === "daily" || (clock.weekday >= 1 && clock.weekday <= 5));
  const next = !a.on ? "Autopilot is off." : `Next run: ${laterToday ? "today" : "the next run day"} at ${hourLabel(a.hour)}${tz ? ` (${tz})` : " (UTC)"}. It stops when the month's drafts run out.`;

  async function save() {
    setBusy(true);
    setError("");
    try {
      const next: Site = { ...site, profile: { ...site.profile, autopilot: { ...a, by: userId, lastRun: saved.lastRun ?? null } } };
      await saveSite(sb, next);
      putStash(`site:${brand.id}`, next);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const row = (label: string, control: React.ReactNode) => (
    <div className="flex min-h-12 items-center justify-between gap-4 border-t border-rule-faint">
      <span className="text-[14px] text-muted">{label}</span>
      {control}
    </div>
  );
  const tile = (on: boolean, title: string, note: string, pick: () => void) => (
    <button
      type="button"
      aria-pressed={on}
      disabled={!canEdit || !a.on}
      onClick={pick}
      className={`flex flex-col items-start gap-0.5 rounded-aw-lg border px-3.5 py-3 text-left ${on ? "border-brand bg-brand-pale" : "border-rule bg-white hover:border-brand"}`}
    >
      <span className={`text-[14px] font-medium ${on ? "text-brand" : "text-ink"}`}>{title}</span>
      <span className="text-[12px] text-muted">{note}</span>
    </button>
  );

  return (
    <Modal title="Autopilot" onClose={onClose} width="max-w-xl">
      <div className="flex flex-col gap-4">
        <label className="flex items-start justify-between gap-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-[14px] font-medium text-ink">Schedule</span>
            <span className="text-[13px] text-muted">Zippie picks the best pieces from {brand.name}&apos;s Calendar and writes them.</span>
          </span>
          <input type="checkbox" checked={a.on} disabled={!canEdit} onChange={(e) => setA({ ...a, on: e.target.checked })} aria-label="Write on a schedule" />
        </label>
        <div className="flex flex-col">
          {row(
            "Frequency",
            <Dropdown label="Frequency" value={a.cadence} disabled={!canEdit || !a.on} onChange={(v) => setA({ ...a, cadence: v })} options={[{ id: "daily" as const, label: "Every day" }, { id: "weekdays" as const, label: "Weekdays" }]} />,
          )}
          {row("Time", <Dropdown label="Time" value={a.hour} disabled={!canEdit || !a.on} onChange={(v) => setA({ ...a, hour: v })} options={Array.from({ length: 24 }, (_, h) => ({ id: h, label: hourLabel(h) }))} />)}
          {row("Articles per run", <Dropdown label="Articles per run" value={a.count} disabled={!canEdit || !a.on} onChange={(v) => setA({ ...a, count: v })} options={[1, 2, 3].map((n) => ({ id: n, label: String(n) }))} />)}
          <div className="flex flex-col gap-2.5 border-t border-rule-faint py-3.5">
            <span className="text-[14px] text-muted">Last step</span>
            <div className="grid grid-cols-2 gap-2">
              {tile(a.stop === "outline", "The outline", "You review it, then write the draft", () => setA({ ...a, stop: "outline" }))}
              {tile(a.stop === "draft", "The full draft", "Outline, then draft, no stop", () => setA({ ...a, stop: "draft" }))}
            </div>
          </div>
          {a.stop === "draft" ? (
            <div className="flex flex-col gap-2.5 border-t border-rule-faint py-3.5">
              <span className="text-[14px] text-muted">Finished drafts</span>
              <div className="grid grid-cols-3 gap-2">
                {tile(a.after === "keep", "Keep in Drafts", "You publish it", () => setA({ ...a, after: "keep" }))}
                {tile(a.after === "draft", "Send as a draft", "To your site, unpublished", () => setA({ ...a, after: "draft" }))}
                {tile(a.after === "live", "Publish live", "On its Calendar date", () => setA({ ...a, after: "live" }))}
              </div>
            </div>
          ) : null}
        </div>
        <p className="text-[13px] text-muted">
          {next}{" "}
          {a.stop === "outline" || a.after === "keep" ? "Finished pieces wait in Drafts for you to publish." : a.after === "draft" ? "Finished drafts go to the brand's first connected site as unpublished drafts." : "Finished drafts go live on the brand's first connected site on their Calendar date (9:00 UTC), or right away when the date has passed."}
        </p>
        {error ? <ErrorNote error={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          {canEdit ? (
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void save()}>
              {busy ? "Saving..." : "Save"}
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
