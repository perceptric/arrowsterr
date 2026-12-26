"use client";

// Settings › Writing: how Zippie writes for a brand. Autopilot writes on a schedule from the Content plan, and its
// settings live on the brand's site (contentPicks.ts). Under it are the rules, the editing skills and the Knowledge
// every brief and draft works from (writerSettings.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { AUTOPILOT_OFF, cleanAutopilot, hourLabel, localClock, type Autopilot } from "@/lib/contentPicks";
import { getWorkspaceSettings, saveSite, type Brand, type Site } from "@/lib/db";
import { errorText } from "@/lib/errors";
import { putStash } from "@/lib/stash";
import { NavIcon } from "../NavIcon";
import { Dropdown } from "../Pickers";
import { Button, ErrorNote, Field, Tabs } from "../ui";
import { Choice, Wizard } from "../Wizard";
import { FlowPicture, iconMark } from "../WizardPictures";
import { useBrandSite } from "./parts";
import { useWriterSettings, WriterKnowledge, WriterRules, WriterSkills } from "./WriterSettings";

type Part = "rules" | "skills" | "knowledge";
const PARTS: { id: Part; label: string }[] = [
  { id: "rules", label: "Rules" },
  { id: "skills", label: "Skills" },
  { id: "knowledge", label: "Knowledge" },
];

const cadenceLabel = (a: Autopilot) => (a.cadence === "weekdays" ? "Weekdays" : "Every day");

export function WritingSettings({ sb, brand, canEdit, workspaceId }: { sb: SupabaseClient; brand: Brand; canEdit: boolean; workspaceId: string }) {
  const [part, setPart] = useState<Part>("rules");
  const cfg = useWriterSettings(sb, brand, workspaceId);
  // A brand that writes from sample articles has no editing skills to set.
  const parts = cfg.settings?.samples ? PARTS.filter((p) => p.id !== "skills") : PARTS;
  const View = part === "rules" ? WriterRules : part === "skills" ? WriterSkills : WriterKnowledge;
  return (
    <div className="flex flex-col gap-6">
      <AutopilotRow sb={sb} brand={brand} canEdit={canEdit} workspaceId={workspaceId} />
      <Tabs label="Writing" value={part} options={parts} onChange={setPart} />
      <View api={cfg} canEdit={canEdit} />
    </div>
  );
}

/** Whether Autopilot is on, and the way to its settings. */
function AutopilotRow({ sb, brand, canEdit, workspaceId }: { sb: SupabaseClient; brand: Brand; canEdit: boolean; workspaceId: string }) {
  const { site, error } = useBrandSite(sb, brand, canEdit);
  const [tz, setTz] = useState<string | null>(null);
  const [userId, setUserId] = useState("");
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    getWorkspaceSettings(sb, workspaceId)
      .then((s) => setTz(s?.timezone ?? null))
      .catch(() => {});
    // Its runs start as the person who saves it.
    sb.auth
      .getUser()
      .then(({ data }) => setUserId(data.user?.id ?? ""))
      .catch(() => {});
  }, [sb, workspaceId]);
  const auto = cleanAutopilot(site?.profile.autopilot);
  return (
    <>
      {error ? <ErrorNote error={error} /> : null}
      <div className="aw-frame flex items-center justify-between gap-3 px-5 py-3">
        <span className="flex flex-col">
          <span className="text-read text-ink">Autopilot</span>
          <span className="text-note text-muted">{auto.on ? `${cadenceLabel(auto)} at ${hourLabel(auto.hour)}` : "Off"}</span>
        </span>
        <Button size="sm" disabled={!site || !userId} onClick={() => setEditing(true)}>
          {auto.on || !canEdit ? "Open Autopilot" : "Set up Autopilot"}
        </Button>
      </div>
      {editing && site ? <AutopilotDialog site={site} brand={brand} tz={tz} userId={userId} canEdit={canEdit} sb={sb} onClose={() => setEditing(false)} /> : null}
    </>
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
