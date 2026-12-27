"use client";

import { useBrandFilter } from "../BrandFilter";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AiPage } from "@/lib/pdf/pages";
import { PDF_PAGES } from "@/lib/pdf/pages";
import type { ReportLimits } from "@/lib/plans";
import type { RunAuth } from "@/lib/runner";
import { MAX_MONTHDAY, recipientList, WEEKDAYS, whenLine, type Cadence } from "@/lib/schedules";
import { Dropdown } from "../Pickers";
import { EmptyScreen } from "../Figure";
import { Button, Chip, ErrorNote, Field, Input, Seg, TextArea, Thinking } from "../ui";
import { Wizard } from "../Wizard";
import { MailPicture } from "../WizardPictures";
import { Confirm } from "../Dialogs";
import { openFile, post, type ReportBrand } from "./reportApi";
import { errorText } from "@/lib/errors";

// Zippie Training › Email reports (docs/reports.md, section 32.4): a brand's pages emailed weekly or monthly as PDFs, one email
// per send. Editors add, change, pause and delete; everyone sees the history. Research pages are download-only.

type Schedule = {
  id: string;
  brand_id: string;
  name: string;
  pages: AiPage[];
  design: "arrowsterr" | "brand";
  params: { days?: number };
  cadence: Cadence;
  weekday: number | null;
  monthday: number | null;
  hour: number;
  timezone: string;
  recipients: string[];
  subject: string | null;
  active: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  created_at: string;
};
type Send = { id: string; due_at: string; status: "working" | "sent" | "failed"; sent_at: string | null; error: string | null; file_ids: string[]; recipients?: string[] };
const COLS = "id, brand_id, name, pages, design, params, cadence, weekday, monthday, hour, timezone, recipients, subject, active, next_run_at, last_run_at, created_at";
const AI_PAGES = PDF_PAGES.filter((p): p is { id: AiPage; title: string } => p.id === "prompts" || p.id === "competitors");
const DAYS = [7, 30, 60, 90];
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const at = (t: string, tz: string) => new Date(t).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

/** Email reports as a tab of Zippie Training. `mid`: with nothing to list, what's here sits in the middle. */
const Page = ({ mid, children }: { mid: boolean; children: React.ReactNode }) => (
  <div className="zp-split">
    <section className="zp-pane">
      <div className={`zp-pane__wide flex flex-col gap-6 ${mid ? "is-mid" : ""}`}>{children}</div>
    </section>
  </div>
);

export function SchedulesTab({
  sb,
  auth,
  brands,
  activeId,
  canEdit,
  limits,
  historyDays,
  onUpgrade,
}: {
  sb: SupabaseClient;
  auth: RunAuth;
  brands: ReportBrand[];
  /** The brand on screen: a new schedule starts on it. */
  activeId: string | null;
  canEdit: boolean;
  limits: ReportLimits | null;
  historyDays: number;
  onUpgrade: () => void;
}) {
  const [list, setList] = useState<Schedule[] | null>(null);
  const { filter, keep } = useBrandFilter(brands);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Schedule | "new" | null>(null);
  const [history, setHistory] = useState<Schedule | null>(null);
  const [deleting, setDeleting] = useState<Schedule | null>(null);
  const [busy, setBusy] = useState("");
  const [limitHit, setLimitHit] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await sb.from("report_schedules").select(COLS).eq("workspace_id", auth.workspaceId).order("created_at");
    if (e) setError(errorText(e));
    else setList((data ?? []) as Schedule[]);
  }, [sb, auth.workspaceId]);
  useEffect(() => {
    // Loading the schedules when the tab opens is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const fail = (e: unknown) => {
    setError(errorText(e));
    setLimitHit(Boolean((e as { limit?: boolean }).limit));
  };

  async function pause(s: Schedule) {
    setBusy(s.id);
    setError("");
    try {
      const { schedule } = await post<{ schedule: Schedule }>(auth, "/api/schedules", { action: "pause", id: s.id, active: !s.active });
      setList((x) => x?.map((y) => (y.id === s.id ? schedule : y)) ?? null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  async function remove(s: Schedule) {
    setBusy(s.id);
    try {
      await post(auth, "/api/schedules", { action: "delete", id: s.id });
      setList((x) => x?.filter((y) => y.id !== s.id) ?? null);
      setDeleting(null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  if (!list) return <Page mid>{error ? <ErrorNote error={error} className="max-w-2xl" /> : <Thinking text="Loading your email reports" />}</Page>;
  const max = limits?.schedules ?? 0;
  const brandName = (id: string) => brands.find((b) => b.id === id)?.name ?? "–";
  const pageTitle = (p: string) => AI_PAGES.find((x) => x.id === p)?.title ?? p;
  const upgrade = (
    <Button variant="primary" size="sm" onClick={onUpgrade}>
      Upgrade
    </Button>
  );
  const addButton =
    canEdit && max > 0 ? (
      <Button variant="primary" size="sm" className="self-start" onClick={() => setEditing("new")}>
        New email report
      </Button>
    ) : null;

  return (
    <Page mid={!list.length}>
      {error ? (
        <div className="flex flex-wrap items-center gap-3">
          <ErrorNote error={error} />
          {limitHit ? upgrade : null}
        </div>
      ) : null}
      {!list.length ? (
        <EmptyScreen figure="slow" title="Email reports" fill={false} action={max > 0 ? addButton : canEdit ? upgrade : undefined}>
          {max > 0 ? "Your Prompts and Competitors pages as PDFs, emailed every week or month to anyone you pick." : "Email reports are on Starter and up."}
        </EmptyScreen>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="aw-h2">Email reports</h1>
              <p className="mt-1 text-lead text-muted">Your Prompts and Competitors pages as PDFs, emailed every week or month to anyone you pick.</p>
            </div>
            {addButton}
          </div>
          {filter}
          <section className="aw-frame overflow-x-auto">
            <table className="aw-table aw-table--compact">
              <thead>
                <tr>
                  <th>Schedule</th>
                  <th>Pages</th>
                  <th>When</th>
                  <th>To</th>
                  <th>Next send</th>
                  <th>State</th>
                  <th className="w-72" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {list.filter((s) => keep(s.brand_id)).map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="block font-medium text-ink">{s.name}</span>
                      <span className="text-note text-muted">{brandName(s.brand_id)}</span>
                    </td>
                    <td className="text-ui">{s.pages.map(pageTitle).join(", ")}</td>
                    <td className="text-ui">
                      {whenLine(s)}
                      <span className="block text-note text-muted">{s.timezone.replace(/_/g, " ")}</span>
                    </td>
                    <td className="text-ui" title={s.recipients.join(", ")}>
                      {s.recipients.length === 1 ? s.recipients[0] : `${s.recipients.length} people`}
                    </td>
                    <td className="text-ui text-muted">{s.active && s.next_run_at ? at(s.next_run_at, s.timezone) : "–"}</td>
                    <td>{s.active ? <span className="aw-tag aw-tag--pos">Active</span> : <span className="aw-tag aw-tag--muted">Paused</span>}</td>
                    <td className="text-right">
                      <span className="inline-flex items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setHistory(s)}>
                          History
                        </Button>
                        {canEdit ? (
                          <>
                            <Button variant="ghost" size="sm" disabled={busy === s.id} onClick={() => pause(s)}>
                              {s.active ? "Pause" : "Resume"}
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setEditing(s)}>
                              Edit
                            </Button>
                            <Button variant="ghost" size="sm" disabled={busy === s.id} onClick={() => setDeleting(s)}>
                              Delete
                            </Button>
                          </>
                        ) : null}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
      {editing ? (
        <Editor
          auth={auth}
          brands={brands}
          activeId={activeId}
          start={editing === "new" ? null : editing}
          whiteLabel={Boolean(limits?.whiteLabel)}
          historyDays={historyDays}
          onClose={() => setEditing(null)}
          onSaved={(s) => {
            setList((x) => (x?.some((y) => y.id === s.id) ? x.map((y) => (y.id === s.id ? s : y)) : [...(x ?? []), s]));
            setEditing(null);
          }}
          onUpgrade={onUpgrade}
        />
      ) : null}
      {history ? <History sb={sb} auth={auth} schedule={history} brand={brands.find((b) => b.id === history.brand_id)} onClose={() => setHistory(null)} /> : null}
      {deleting ? (
        <Confirm title="Delete this schedule?" text="No more emails go out from it. PDFs it already made stay in Settings, under Imports and exports." action="Delete" about={{ icon: "calendar", kind: "Schedule", name: deleting.name }} busy={busy === deleting.id} onConfirm={() => remove(deleting)} onClose={() => setDeleting(null)} />
      ) : null}
    </Page>
  );
}

/** Add a schedule, or change one: what it covers, when it goes out, who gets it. The picture is the email itself. */
function Editor({
  auth,
  brands,
  activeId,
  start,
  whiteLabel,
  historyDays,
  onClose,
  onSaved,
  onUpgrade,
}: {
  auth: RunAuth;
  brands: ReportBrand[];
  /** The brand on screen: a new schedule starts on it. */
  activeId: string | null;
  start: Schedule | null;
  whiteLabel: boolean;
  historyDays: number;
  onClose: () => void;
  onSaved: (s: Schedule) => void;
  onUpgrade: () => void;
}) {
  const [name, setName] = useState(start?.name ?? "");
  const [brandId, setBrandId] = useState(start?.brand_id ?? activeId ?? brands[0]?.id ?? "");
  const [pages, setPages] = useState<AiPage[]>(start?.pages ?? ["prompts"]);
  const [days, setDays] = useState(start?.params.days ?? 30);
  const [design, setDesign] = useState<"arrowsterr" | "brand">(start?.design ?? (whiteLabel ? "brand" : "arrowsterr"));
  const [cadence, setCadence] = useState<Cadence>(start?.cadence ?? "weekly");
  const [weekday, setWeekday] = useState(start?.weekday ?? 1);
  const [monthday, setMonthday] = useState(start?.monthday ?? 1);
  const [hour, setHour] = useState(start?.hour ?? 9);
  const [timezone, setTimezone] = useState(start?.timezone ?? browserZone());
  const [recipients, setRecipients] = useState((start?.recipients ?? []).join("\n"));
  const [subject, setSubject] = useState(start?.subject ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; limit: boolean } | null>(null);
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
    return [...new Set([timezone, ...all])].map((z) => ({ id: z, label: z.replace(/_/g, " ") }));
  }, [timezone]);
  const emails = recipientList(recipients);
  const [step, setStep] = useState(1);
  const brand = brands.find((b) => b.id === brandId);
  const title = name.trim() || (cadence === "weekly" ? "Weekly report" : "Monthly report");

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const schedule = { brandId, name, pages, design, params: { days }, cadence, weekday, monthday, hour, timezone, recipients: emails.emails.concat(emails.bad), subject };
      const { schedule: s } = await post<{ schedule: Schedule }>(auth, "/api/schedules", { id: start?.id, schedule });
      onSaved(s);
    } catch (e) {
      setError({ text: errorText(e), limit: Boolean((e as { limit?: boolean }).limit) });
    } finally {
      setBusy(false);
    }
  }

  const ready = Boolean(brandId && pages.length && emails.emails.length);
  const problem = error ? (
    <div className="flex flex-wrap items-center gap-3">
      <ErrorNote error={error.text} />
      {error.limit ? (
        <Button variant="secondary" size="sm" onClick={onUpgrade}>
          Upgrade
        </Button>
      ) : null}
    </div>
  ) : null;
  const saveButton = (last: boolean) => (
    <Button variant={last ? "primary" : "ghost"} disabled={busy || !ready} onClick={save}>
      {busy ? "Saving…" : start || !last ? "Save" : "Add email report"}
    </Button>
  );
  const page = {
    icon: "calendar",
    name: start ? "Edit email report" : "New email report",
    about: brand?.name,
    step,
    of: 3,
    onClose,
    onBack: step > 1 ? () => setStep(step - 1) : undefined,
    stage: <MailPicture brand={brand} subject={subject.trim() || `${brand?.name ?? ""}: ${title}`} to={emails.emails} when={whenLine({ cadence, weekday, monthday, hour, timezone })} files={AI_PAGES.filter((p) => pages.includes(p.id)).map((p) => p.title)} />,
  };
  const next = (ok: boolean) => (
    <>
      <Button variant="primary" disabled={!ok} onClick={() => setStep(step + 1)}>
        Continue
      </Button>
      {start ? saveButton(false) : null}
    </>
  );

  if (step === 1) {
    return (
      <Wizard {...page} title="What goes in the report?" sub="Each page is a PDF attached to one email." footer={next(Boolean(brandId && pages.length))}>
        {brands.length > 1 ? (
          <Field label="Brand">
            <Dropdown label="Brand" value={brandId} onChange={setBrandId} className="aw-dropdown--field w-full" options={brands.map((b) => ({ id: b.id, label: b.name, icon: b.logo || undefined }))} />
          </Field>
        ) : null}
        <Field label="Pages">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Pages">
            {AI_PAGES.map((p) => {
              const on = pages.includes(p.id);
              return (
                <Chip key={p.id} on={on} onClick={() => setPages((x) => (on ? x.filter((y) => y !== p.id) : AI_PAGES.map((q) => q.id).filter((id) => id === p.id || x.includes(id))))}>
                  {p.title}
                </Chip>
              );
            })}
          </div>
        </Field>
        <Field label="Dates">
          <Dropdown label="Dates" value={days} onChange={setDays} className="aw-dropdown--field w-full" options={DAYS.filter((d) => d <= historyDays).map((d) => ({ id: d, label: `Last ${d} days` }))} />
        </Field>
        {whiteLabel ? (
          <Field label="Design">
            <Dropdown
              label="Design"
              value={design}
              onChange={setDesign}
              className="aw-dropdown--field w-full"
              options={[
                { id: "arrowsterr" as const, label: "Arrowsterr" },
                { id: "brand" as const, label: "Brand Kit" },
              ]}
            />
          </Field>
        ) : null}
        <Field label="Name" htmlFor="aw-schedule-name">
          <Input id="aw-schedule-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={title} maxLength={120} />
        </Field>
        {problem}
      </Wizard>
    );
  }
  if (step === 2) {
    return (
      <Wizard {...page} title="When does it go out?" footer={next(true)}>
        <div className="flex">
          <Seg
            label="Repeats"
            value={cadence}
            onChange={setCadence}
            options={[
              { id: "weekly", label: "Weekly" },
              { id: "monthly", label: "Monthly" },
            ]}
          />
        </div>
        <Field label="Day">
          {cadence === "weekly" ? (
            <Dropdown label="Day of the week" value={weekday} onChange={setWeekday} className="aw-dropdown--field w-full" options={WEEKDAYS.map((d, i) => ({ id: i, label: d }))} />
          ) : (
            <Dropdown label="Day of the month" value={monthday} onChange={setMonthday} className="aw-dropdown--field w-full" options={Array.from({ length: MAX_MONTHDAY }, (_, i) => ({ id: i + 1, label: String(i + 1) }))} />
          )}
        </Field>
        <Field label="Time">
          <Dropdown label="Time" value={hour} onChange={setHour} className="aw-dropdown--field w-full" options={Array.from({ length: 24 }, (_, h) => ({ id: h, label: `${String(h).padStart(2, "0")}:00` }))} />
        </Field>
        <Field label="Time zone">
          <Dropdown label="Time zone" value={timezone} onChange={setTimezone} className="aw-dropdown--field w-full" options={zones} />
        </Field>
        {problem}
      </Wizard>
    );
  }
  return (
    <Wizard {...page} title="Who gets it?" sub={`${whenLine({ cadence, weekday, monthday, hour, timezone })}.`} footer={saveButton(true)}>
      <Field label="Email addresses" htmlFor="aw-schedule-to" hint="One per line.">
        <TextArea id="aw-schedule-to" autoFocus value={recipients} onChange={(e) => setRecipients(e.target.value)} rows={4} placeholder={brand?.domain ? `team@${brand.domain}` : "team@example.com"} />
      </Field>
      <Field label="Subject" htmlFor="aw-schedule-subject">
        <Input id="aw-schedule-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={`${brand?.name ?? "Brand"}: ${title}`} maxLength={200} />
      </Field>
      {problem}
    </Wizard>
  );
}

/** Every send of one schedule, newest first, with its PDFs. */
function History({ sb, auth, schedule, brand, onClose }: { sb: SupabaseClient; auth: RunAuth; schedule: Schedule; brand?: ReportBrand; onClose: () => void }) {
  const [sends, setSends] = useState<Send[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let live = true;
    // "*" so the list still loads before supabase/056_report_schedules.sql adds who each send went to.
    sb.from("report_sends")
      .select("*")
      .eq("schedule_id", schedule.id)
      .order("due_at", { ascending: false })
      .limit(30)
      .then(({ data, error: e }) => {
        if (!live) return;
        if (e) setError(errorText(e));
        else setSends((data ?? []) as Send[]);
      });
    return () => {
      live = false;
    };
  }, [sb, schedule.id]);

  async function download(fileId: string) {
    setBusy(fileId);
    setError("");
    try {
      const why = await openFile(auth, fileId);
      if (why) setError(why);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <Wizard
      icon="clock"
      name="Send history"
      about={brand?.name}
      title={schedule.name}
      sub={`${whenLine(schedule)}.`}
      size="lg"
      stage={<MailPicture brand={brand} subject={schedule.subject || `${brand?.name ?? ""}: ${schedule.name}`} to={schedule.recipients} when={whenLine(schedule)} files={AI_PAGES.filter((p) => schedule.pages.includes(p.id)).map((p) => p.title)} />}
      onClose={onClose}
    >
      {error ? <ErrorNote error={error} /> : null}
      {!sends ? (
        error ? null : <Thinking text="Loading the history..." />
      ) : !sends.length ? (
        <p className="text-ui text-muted">{schedule.active && schedule.next_run_at ? `First send ${at(schedule.next_run_at, schedule.timezone)}.` : "Nothing sent yet."}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="aw-table aw-table--compact">
            <thead>
              <tr>
                <th>Due</th>
                <th>State</th>
                <th>To</th>
                <th aria-label="PDFs" />
              </tr>
            </thead>
            <tbody>
              {sends.map((s) => (
                <tr key={s.id}>
                  <td className="whitespace-nowrap text-ui">{at(s.due_at, schedule.timezone)}</td>
                  <td>
                    {s.status === "sent" ? (
                      <span className="aw-tag aw-tag--pos">Sent</span>
                    ) : s.status === "failed" ? (
                      <span className="aw-tag aw-tag--neg" title={s.error ? errorText(s.error) : undefined}>
                        Failed
                      </span>
                    ) : (
                      <span className="aw-tag aw-tag--muted">Sending</span>
                    )}
                    {s.status === "failed" && s.error ? <span className="block text-note text-muted">{errorText(s.error)}</span> : null}
                  </td>
                  <td className="whitespace-nowrap text-ui" title={s.recipients?.join(", ")}>
                    {s.recipients?.length ? (s.recipients.length === 1 ? s.recipients[0] : `${s.recipients.length} people`) : "–"}
                  </td>
                  <td className="text-right">
                    <span className="inline-flex flex-wrap justify-end gap-2">
                      {s.file_ids.map((id, i) => (
                        <Button key={id} variant="secondary" size="sm" disabled={busy === id} onClick={() => download(id)}>
                          {s.file_ids.length === schedule.pages.length ? (AI_PAGES.find((p) => p.id === schedule.pages[i])?.title ?? "PDF") : `PDF ${i + 1}`}
                        </Button>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Wizard>
  );
}
