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
import { statusLabel, STATUS_PICK } from "../research/shared";
import { CONTENT_SLUGS, pieceHref } from "@/lib/contentRoutes";
import { statusChoice } from "@/lib/library";
import { useBrandSite } from "../writer/parts";
import { goTo, I, Icon } from "./Cards";
import { ZippieHome, type Suggestion } from "./Chat";
import { RecentWriting } from "./WritingChats";
import { useZippie } from "./ZippieContext";
import { errorText } from "@/lib/errors";
import { Button, ErrorNote, Field } from "../ui";
import { Choice, Wizard } from "../Wizard";
import { FlowPicture, iconMark } from "../WizardPictures";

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
                    <p className="flex items-center gap-2 text-ui text-muted">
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

/** The next few Calendar pieces that are not live yet, soonest first. A piece with a draft opens on the Content plan; any other starts a writing chat. */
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
        <h2 className="text-read font-semibold text-ink">Next up</h2>
        <button type="button" className="aw-text-link text-ui" onClick={() => goTo(`${CONTENT_SLUGS.plan}${window.location.search}`)}>
          Open Content plan
        </button>
      </div>
      <ul className="flex flex-col overflow-hidden rounded-aw-lg border border-rule bg-paper">
        {next.map((i) => {
          const inDrafts = i.status === "writing" || i.status === "review";
          const pick = STATUS_PICK.find((s) => s.id === statusChoice(i));
          return (
            <li key={i.id} className="not-first:border-t not-first:border-rule-faint">
              <button
                type="button"
                className="flex w-full items-center gap-3.5 px-4 py-3 text-left hover:bg-surface-2"
                title={inDrafts ? "Open piece" : "Write with Zippie"}
                onClick={() => (inDrafts ? goTo(pieceHref(i.id)) : z.send(`Write "${i.keyword}"`, "system:write-article"))}
              >
                <span className="min-w-0 flex-1 truncate text-lead font-medium text-ink">{i.keyword}</span>
                <span className="aw-num flex-none text-ui text-muted">{i.due_date ? dueLabel(i.due_date) : "No date"}</span>
                <span className={`aw-tag flex-none ${pick?.tone ?? ""}`}>{statusLabel(i)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Autopilot's settings for one brand: when it writes, how far it goes and where finished drafts land. Saving makes the person who saves it the one the runs start as. */
function AutopilotDialog({ sb, site, brand, tz, userId, canEdit, onClose }: { sb: SupabaseClient; site: Site; brand: Brand; tz: string | null; userId: string; canEdit: boolean; onClose: () => void }) {
  const saved = cleanAutopilot(site.profile.autopilot);
  const [a, setA] = useState<Autopilot>(site.profile.autopilot ? saved : AUTOPILOT_OFF);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState(1);
  const clock = localClock(new Date(), tz);
  const laterToday = clock.hour < a.hour && saved.lastRun !== clock.day && (a.cadence === "daily" || (clock.weekday >= 1 && clock.weekday <= 5));
  const next = `Next run: ${laterToday ? "today" : "the next run day"} at ${hourLabel(a.hour)}${tz ? ` (${tz})` : " (UTC)"}. It stops when the month's drafts run out.`;

  async function save(on: boolean) {
    setBusy(true);
    setError("");
    try {
      const next: Site = { ...site, profile: { ...site.profile, autopilot: { ...a, on, by: userId, lastRun: saved.lastRun ?? null } } };
      await saveSite(sb, next);
      putStash(`site:${brand.id}`, next);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const pieces = a.count === 1 ? "1 article" : `${a.count} articles`;
  const steps = a.stop === "draft" ? 3 : 2;
  const last = step === steps;
  const page = {
    icon: "pen",
    name: "Autopilot",
    about: saved.on ? undefined : "Off",
    step,
    of: steps,
    onClose,
    onBack: step > 1 ? () => setStep(step - 1) : undefined,
    stage: (
      <FlowPicture
        now={step - 1}
        steps={[
          { icon: iconMark("calendar"), name: "Calendar", line: `${cadenceLabel(a)} at ${hourLabel(a.hour)}` },
          { icon: iconMark(a.stop === "draft" ? "pen" : "lines"), name: a.stop === "draft" ? "Full draft" : "Outline", line: pieces },
          ...(a.stop === "draft"
            ? [{ icon: iconMark(a.after === "live" ? "globe" : a.after === "draft" ? "send" : "doc"), name: a.after === "live" ? "Published" : a.after === "draft" ? "Sent to your site" : "Drafts", line: a.after === "live" ? "On its Calendar date" : a.after === "draft" ? "Unpublished" : "You publish it" }]
            : []),
        ]}
      />
    ),
    footer: (
      <>
        {last ? (
          canEdit ? (
            <Button variant="primary" disabled={busy} onClick={() => void save(true)}>
              {busy ? "Saving..." : saved.on ? "Save" : "Turn on Autopilot"}
            </Button>
          ) : (
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          )
        ) : (
          <Button variant="primary" onClick={() => setStep(step + 1)}>
            Continue
          </Button>
        )}
        {canEdit && saved.on ? (
          <>
            {last ? null : (
              <Button variant="ghost" disabled={busy} onClick={() => void save(true)}>
                Save
              </Button>
            )}
            <Button variant="ghost" disabled={busy} onClick={() => void save(false)}>
              Turn off
            </Button>
          </>
        ) : null}
      </>
    ),
  };
  const problem = error ? <ErrorNote error={error} /> : null;

  if (step === 1) {
    return (
      <Wizard {...page} title="When should Zippie write?" sub={`Zippie picks the best pieces from ${brand.name}'s Calendar and writes them on this schedule.`}>
        <Field label="Frequency">
          <Dropdown label="Frequency" value={a.cadence} disabled={!canEdit} onChange={(v) => setA({ ...a, cadence: v })} className="aw-dropdown--field w-full" options={[{ id: "daily" as const, label: "Every day" }, { id: "weekdays" as const, label: "Weekdays" }]} />
        </Field>
        <Field label="Time">
          <Dropdown label="Time" value={a.hour} disabled={!canEdit} onChange={(v) => setA({ ...a, hour: v })} className="aw-dropdown--field w-full" options={Array.from({ length: 24 }, (_, h) => ({ id: h, label: hourLabel(h) }))} />
        </Field>
        <Field label="Articles per run">
          <Dropdown label="Articles per run" value={a.count} disabled={!canEdit} onChange={(v) => setA({ ...a, count: v })} className="aw-dropdown--field w-full" options={[1, 2, 3].map((n) => ({ id: n, label: String(n) }))} />
        </Field>
        <p className="text-ui text-muted">{next}</p>
        {problem}
      </Wizard>
    );
  }
  if (step === 2) {
    return (
      <Wizard {...page} title="How far should it go?" sub={a.stop === "outline" ? "Finished pieces wait on the Content plan for you to publish." : undefined}>
        <div role="radiogroup" aria-label="Last step" className="flex flex-col gap-2.5">
          <Choice on={a.stop === "outline"} disabled={!canEdit} onPick={() => setA({ ...a, stop: "outline" })} icon={<NavIcon name="lines" />} title="The outline" sub="You review it, then write the draft" />
          <Choice on={a.stop === "draft"} disabled={!canEdit} onPick={() => setA({ ...a, stop: "draft" })} icon={<NavIcon name="pen" />} title="The full draft" sub="Outline, then draft, no stop" />
        </div>
        {problem}
      </Wizard>
    );
  }
  return (
    <Wizard {...page} title="Where do finished drafts go?">
      <div role="radiogroup" aria-label="Finished drafts" className="flex flex-col gap-2.5">
        <Choice on={a.after === "keep"} disabled={!canEdit} onPick={() => setA({ ...a, after: "keep" })} icon={<NavIcon name="doc" />} title="Keep on the Content plan" sub="They wait there for you to publish." />
        <Choice on={a.after === "draft"} disabled={!canEdit} onPick={() => setA({ ...a, after: "draft" })} icon={<NavIcon name="send" />} title="Send as a draft" sub={`To ${brand.name}'s first connected site, unpublished.`} />
        <Choice on={a.after === "live"} disabled={!canEdit} onPick={() => setA({ ...a, after: "live" })} icon={<NavIcon name="globe" />} title="Publish live" sub={`On ${brand.name}'s first connected site, on the Calendar date (9:00 UTC), or right away when the date has passed.`} />
      </div>
      {problem}
    </Wizard>
  );
}
