"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { askConfirm } from "@/components/Dialogs";
import { errorText } from "@/lib/errors";
import { EVENTS, type EventName } from "@/lib/integrationTypes";
import { MAX_MONTHDAY, WEEKDAYS } from "@/lib/schedules";
import { chatSkill } from "@/lib/skills/format";
import {
  EMAIL_TO,
  EVENT_LABELS,
  MAX_NAME,
  MAX_PROMPT,
  MAX_STEPS,
  MAX_WAIT_DAYS,
  newStep,
  REPEATS,
  runProblem,
  STEP_TYPES,
  stepLine,
  TRIGGERS,
  triggerLine,
  type Automation,
  type AutomationRun,
  type Step,
  type StepType,
  type ZippieTask,
} from "@/lib/zippieTasks";
import { EmptyScreen } from "../Figure";
import { Dropdown, Pop, useAnchoredPop } from "../Pickers";
import { Choice, Wizard } from "../Wizard";
import { FlowPicture } from "../WizardPictures";
import { Button, ErrorNote, Field, IconButton, Input, Tabs, Tag, TextArea, Seg, Thinking, toast } from "../ui";
import { UndoBar } from "../plan/parts";
import { useAutoSave } from "../useAutoSave";
import { NAVIGATE_EVENT } from "../wizardStack";
import { I, Icon } from "./Cards";
import { useZippie } from "./ZippieContext";

// Automations: a workflow builder for Zippie (src/lib/zippieTasks.ts). The list shows every automation; opening one
// shows the builder, a trigger and its steps down a canvas, with Build and Runs tabs. Click a card to change it, press
// + to add a step between two others. The builder saves as you go. Run starts one now; Turn on lets a schedule or an
// event start it. Each run's answers wait in a chat under Automation runs.

type Brand = { id: string; name: string; domain: string; logo: string };
type Who = { me?: string; editor?: boolean };
type Starter = { name: string; blurb: string; automation: Partial<Automation> };

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const ask = (prompt: string): Step => ({ ...newStep("ask"), prompt }) as Step;

/** Ready-made automations for the empty page. */
const STARTERS: Starter[] = [
  {
    name: "Competitor teardown",
    blurb: "Run it when you need it, get the answer by email",
    automation: { trigger: "manual", steps: [ask("Pick the competitor AI names most often for our top prompts. Tell me what their pages do that ours don't, and the first page we should fix."), newStep("email")] },
  },
  {
    name: "Weekly AI check",
    blurb: "Every Monday, posted to your team chat",
    automation: { trigger: "schedule", repeat: "weekly", weekday: 1, hour: 9, steps: [ask("Check how often AI answers named us this week, which competitors gained on us, and the one thing worth fixing first."), newStep("chat")] },
  },
  {
    name: "When visibility drops",
    blurb: "Zippie finds out why, then emails the admins",
    automation: { trigger: "event", event: "visibility.alert", steps: [ask("Our AI visibility just moved. Find out which questions and AIs changed, why that likely happened, and what to fix first."), { ...newStep("email"), to: "admins" } as Step] },
  },
  {
    name: "Check new pages",
    blurb: "When a page goes live, check it now and again a week later",
    automation: {
      trigger: "event",
      event: "post.published",
      steps: [
        ask("A page just went live. Check it's ready for AI answers: a clear answer up top, FAQs, schema and internal links. List what to fix."),
        { ...newStep("wait"), amount: 7, unit: "days" } as Step,
        ask("It's been a week since this page went live. Has any AI started naming or citing it? What would help it get picked up?"),
        newStep("email"),
      ],
    },
  },
];

const when = (iso: string, tz?: string) => {
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(tz ? { timeZone: tz } : {}) }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
};
const readOpen = () => (typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("automation") ?? ""));
function writeOpen(id: string) {
  const p = new URLSearchParams(window.location.search);
  if (id) p.set("automation", id);
  else p.delete("automation");
  window.history.replaceState(null, "", window.location.pathname + (p.size ? `?${p}` : ""));
}

/** On, Off or Draft: what the person sees on the list and in the builder. */
function StateTag({ a }: { a: ZippieTask }) {
  if (a.trigger === "manual") return <Tag>On demand</Tag>;
  if (a.active) return <Tag tone="pos">On</Tag>;
  return <Tag tone="muted">{a.last_run_at ? "Off" : "Draft"}</Tag>;
}

const TRIGGER_ICON = { manual: I.play, schedule: I.calendar, event: I.bolt } as const;
const STEP_ICON: Record<StepType, string> = { ask: I.chat, wait: I.clock, email: I.mail, chat: I.send };

export function AutomationsPage({ onChat, brands }: { onChat: () => void; brands: Brand[] }) {
  const [openId, setOpenId] = useState(readOpen);
  const open = (id: string) => {
    setOpenId(id);
    writeOpen(id);
  };
  // The Automations tab leads back to the list, and a link to another one opens it. The address changes just after
  // the event, and keeps the open one's id unless the link names another.
  useEffect(() => {
    const moved = () =>
      setTimeout(() => {
        const next = readOpen() === openId ? "" : readOpen();
        setOpenId(next);
        writeOpen(next);
      }, 0);
    window.addEventListener(NAVIGATE_EVENT, moved);
    return () => window.removeEventListener(NAVIGATE_EVENT, moved);
  }, [openId]);
  return openId ? <Builder key={openId} id={openId} brands={brands} onBack={() => open("")} onOpen={open} onChat={onChat} /> : <List brands={brands} onOpen={open} />;
}

// ─────────────── the list ───────────────

function List({ brands, onOpen }: { brands: Brand[]; onOpen: (id: string) => void }) {
  const z = useZippie();
  const { api } = z;
  const [list, setList] = useState<{ automations: ZippieTask[]; setup?: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [tries, setTries] = useState(0);
  // With several brands: the ones that work on the brand on screen, or everyone's.
  const [every, setEvery] = useState(false);
  const here = brands.length > 1 ? brands.find((b) => b.id === z.brandId) : undefined;
  const shown = (list?.automations ?? []).filter((a) => !here || every || !a.brand_id || a.brand_id === here.id);
  const retry = () => {
    setError("");
    setTries((n) => n + 1);
  };

  useEffect(() => {
    let live = true;
    api<{ automations: ZippieTask[]; setup?: string }>("/api/zippie-tasks", { action: "list" }).then(
      (r) => live && setList(r),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [api, tries]);

  const create = async (automation: Partial<Automation> & { name?: string } = {}) => {
    setBusy("new");
    try {
      const r = await api<{ automation: ZippieTask }>("/api/zippie-tasks", { action: "create", automation: { timezone: browserZone(), brand_id: z.brandId, ...automation } });
      onOpen(r.automation.id);
    } catch (e) {
      setError(errorText(e));
      setBusy("");
    }
  };
  const run = async (a: ZippieTask) => {
    setBusy(a.id);
    try {
      await api("/api/zippie-tasks", { action: "run", id: a.id });
      toast(`${a.name} is running. Its answer will be in your chats.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };

  const add = (
    <Button variant="primary" size="sm" onClick={() => void create()} disabled={Boolean(list?.setup) || busy === "new"}>
      <Icon d={I.plus} size={13} /> New automation
    </Button>
  );

  const automations = (
    <>
      {error ? <ErrorNote error={error} onRetry={list ? undefined : retry} onClose={list ? () => setError("") : undefined} className="mt-4" /> : null}
      {list?.setup ? <ErrorNote error={list.setup} className="mt-4" /> : null}
      {!list && error ? null : !list ? (
        <div className="mt-10 flex justify-center">
          <Thinking text="Loading your automations" />
        </div>
      ) : !list.automations.length ? (
        <>
          <EmptyScreen figure="elevator" title="Your automations live here" fill={false} action={add}>
            Start from one of these, or build your own from a blank one.
          </EmptyScreen>
          <div className="zp-starters">
            {STARTERS.map((s) => (
              <button key={s.name} type="button" className="zp-starter" disabled={Boolean(list.setup) || busy === "new"} onClick={() => void create({ name: s.name, ...s.automation })}>
                <span className="zp-node__icon">
                  <Icon d={TRIGGER_ICON[s.automation.trigger ?? "manual"]} size={15} />
                </span>
                <span className="min-w-0">
                  <span className="block text-ui font-medium text-ink">{s.name}</span>
                  <span className="block text-note text-muted">{s.blurb}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
        {here ? (
          <div className="mt-4">
            <Seg
              label="Whose automations"
              value={every ? "all" : "open"}
              onChange={(v) => setEvery(v === "all")}
              options={[
                { id: "open", label: here.name },
                { id: "all", label: "All brands" },
              ]}
            />
          </div>
        ) : null}
        {!shown.length ? <p className="mt-6 text-ui text-muted">No automations for {here?.name} yet. Make a new one, or open another brand&apos;s and copy it here.</p> : null}
        <ul className="zp-tasks">
          {shown.map((a) => (
            <li key={a.id} className="zp-task">
              <button type="button" className="zp-task__open" onClick={() => onOpen(a.id)} aria-label={`Open ${a.name}`} />
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="zp-task__name">{a.name}</h3>
                <StateTag a={a} />
                {here ? <Tag>{brands.find((b) => b.id === a.brand_id)?.name ?? "All brands"}</Tag> : null}
                {a.last_status === "failed" ? <Tag tone="neg">Last run failed</Tag> : null}
                <span className="flex-1" />
                <Button variant="secondary" size="sm" className="relative" onClick={() => void run(a)} disabled={busy === a.id || Boolean(runProblem(a))} aria-label={`Run ${a.name} now`}>
                  <Icon d={I.play} size={12} /> Run
                </Button>
              </div>
              <div className="zp-task__flow">
                <span className="zp-task__chip">
                  <Icon d={TRIGGER_ICON[a.trigger]} size={12} />
                  {triggerLine(a)}
                </span>
                {a.steps.map((s) => (
                  <span key={s.id} className="contents">
                    <span className="text-faint" aria-hidden="true">
                      →
                    </span>
                    <span className="zp-task__chip">
                      <Icon d={STEP_ICON[s.type]} size={12} />
                      {s.type === "ask" ? "Ask Zippie" : stepLine(s)}
                    </span>
                  </span>
                ))}
              </div>
              {a.last_run_at ? (
                <p className="text-note text-muted">
                  Last run {when(a.last_run_at)}
                  {a.active && a.next_run_at ? ` · Next ${when(a.next_run_at, a.timezone)}` : ""}
                </p>
              ) : a.active && a.next_run_at ? (
                <p className="text-note text-muted">First run {when(a.next_run_at, a.timezone)}</p>
              ) : null}
            </li>
          ))}
        </ul>
        </>
      )}
    </>
  );

  // With none yet, the empty screen is the whole page, set in the middle of the room above the chat box.
  const some = Boolean(list?.automations.length);
  return (
    <div className="zp-split">
      <section className="zp-pane">
        <div className={`zp-pane__wide ${some ? "" : "is-mid"}`}>
          {some ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="aw-h2">Automations</h1>
                <p className="mt-1 text-lead text-muted">Pick what starts it, then the steps Zippie takes. Run one whenever you like, or let a schedule or an event run it.</p>
              </div>
              {add}
            </div>
          ) : (
            <h1 className="sr-only">Automations</h1>
          )}
          {automations}
        </div>
      </section>
    </div>
  );
}

// ─────────────── the builder ───────────────

/** How long a deleted step can be put back. */
const UNDO_MS = 8000;

type Panel = { kind: "trigger" } | { kind: "step"; id: string } | null;

function Builder({ id, brands, onBack, onOpen, onChat }: { id: string; brands: Brand[]; onBack: () => void; onOpen: (id: string) => void; onChat: () => void }) {
  const z = useZippie();
  const { api } = z;
  const [a, setA] = useState<ZippieTask | null>(null);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [who, setWho] = useState<Who>({});
  const [tab, setTab] = useState<"build" | "runs">("build");
  const [panel, setPanel] = useState<Panel>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<"" | "saving" | "saved" | "unsaved">("");
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<{ step: Step; at: number } | null>(null);
  // Run, Turn on and the way back save first (saver.flush), so they act on what's on screen.
  const saver = useAutoSave(700);

  useEffect(() => {
    let live = true;
    api<{ automation: ZippieTask; runs: AutomationRun[] } & Who>("/api/zippie-tasks", { action: "get", id }).then(
      (r) => {
        if (!live) return;
        setA(r.automation);
        setRuns(r.runs);
        setWho({ me: r.me, editor: r.editor });
      },
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [api, id]);

  const loadRuns = useCallback(async () => {
    const r = await api<{ runs: AutomationRun[] }>("/api/zippie-tasks", { action: "runs", id }).catch(() => null);
    if (r) setRuns(r.runs);
  }, [api, id]);
  // While a run is moving, check on it every few seconds. A Wait step can take days, so waiting runs aren't polled.
  const moving = runs.some((r) => r.status === "queued" || r.status === "running");
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => void loadRuns(), 4000);
    return () => clearInterval(t);
  }, [moving, loadRuns]);

  const canEdit = Boolean(a && (who.editor || a.created_by === who.me));

  /** Change the automation on screen, and save it a moment after the last change. */
  const change = (patch: Partial<Automation>) => {
    if (!a || !canEdit) return;
    const next = { ...a, ...patch };
    setA(next);
    setSaving("saving");
    saver.queue(async () => {
      try {
        const r = await api<{ automation: ZippieTask }>("/api/zippie-tasks", { action: "save", id, automation: next });
        // Keep what's on screen (they may have typed more); take the server's state, such as being turned off.
        setA((x) => (x ? { ...x, active: r.automation.active, next_run_at: r.automation.next_run_at } : x));
        setSaving("saved");
        setError("");
      } catch (e) {
        setError(errorText(e));
        setSaving("unsaved");
        throw e;
      }
    });
  };
  const saveAgain = saving === "unsaved" ? () => void saver.flush().catch(() => {}) : undefined;
  // A deleted step can be put back for a while.
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => setGone(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [gone]);

  if (error && !a)
    return (
      <div className="m-6 flex flex-col items-start gap-3">
        <ErrorNote error={error} />
        <Button variant="secondary" size="sm" onClick={onBack}>
          <Icon d={I.back} size={13} /> All automations
        </Button>
      </div>
    );
  if (!a)
    return (
      <div className="mt-16 flex justify-center">
        <Thinking text="Opening the automation" />
      </div>
    );

  const problem = runProblem(a);
  const setSteps = (steps: Step[]) => change({ steps });
  const insert = (at: number, type: StepType) => {
    const s = newStep(type);
    setSteps([...a.steps.slice(0, at), s, ...a.steps.slice(at)]);
    setPanel({ kind: "step", id: s.id });
  };

  const run = async () => {
    setBusy(true);
    try {
      await saver.flush();
      const r = await api<{ run: AutomationRun }>("/api/zippie-tasks", { action: "run", id });
      setRuns((x) => [r.run, ...x]);
      setTab("runs");
      toast("Started. You can follow it here.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const turn = async (on: boolean) => {
    setBusy(true);
    try {
      await saver.flush();
      const r = await api<{ automation: ZippieTask }>("/api/zippie-tasks", { action: "turn", id, on });
      setA((x) => (x ? { ...x, active: r.automation.active, next_run_at: r.automation.next_run_at, created_by: r.automation.created_by } : x));
      toast(on ? `On. ${a.trigger === "schedule" ? `Zippie runs it ${triggerLine(a).toLowerCase()}.` : "Zippie runs it each time that happens."}` : "Turned off");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await askConfirm({ title: "Delete this automation?", text: "It won't run again. Chats from earlier runs stay in Zippie Chats.", action: "Delete", danger: true, about: { icon: "zap", kind: "Automation", name: a?.name } }))) return;
    try {
      await api("/api/zippie-tasks", { action: "delete", id });
      saver.drop();
      toast("Automation deleted");
      onBack();
    } catch (e) {
      setError(errorText(e));
    }
  };

  /** The same automation for another brand, turned off so it can be checked first. */
  const copyTo = async (b: Brand) => {
    try {
      await saver.flush();
      const { name, trigger, repeat, weekday, monthday, hour, timezone, event, steps } = a;
      const r = await api<{ automation: ZippieTask }>("/api/zippie-tasks", { action: "create", automation: { name, trigger, repeat, weekday, monthday, hour, timezone, event, steps, brand_id: b.id } });
      toast(`Copied to ${b.name}. Turn it on when you're happy with it.`);
      onOpen(r.automation.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const step = panel?.kind === "step" ? a.steps.find((s) => s.id === panel.id) : null;
  const index = step ? a.steps.indexOf(step) : -1;
  // The setup page of the trigger or a step: the whole automation as the picture, under the brand it's for.
  const of = brands.find((b) => b.id === a.brand_id);
  const site = of ? { name: of.name, domain: of.domain, logo: of.logo } : undefined;
  const flow = [
    { icon: <Icon d={TRIGGER_ICON[a.trigger]} size={20} />, name: "Trigger", line: triggerLine(a) },
    ...a.steps.map((s) => ({ icon: <Icon d={STEP_ICON[s.type]} size={20} />, name: STEP_TYPES.find((t) => t.id === s.type)?.label ?? "Step", line: s.type === "ask" ? s.prompt.trim().slice(0, 90) : stepLine(s) })),
  ];
  const page = { icon: "zap", name: "Automation", about: a.name, of: a.steps.length + 1, onClose: () => setPanel(null) };
  const note = error ? <ErrorNote error={error} onRetry={saveAgain} onClose={() => setError("")} /> : null;
  const next = (s: Step | undefined) => (
    <>
      <Button variant="primary" onClick={() => setPanel(null)}>
        Done
      </Button>
      {s ? (
        <Button variant="secondary" onClick={() => setPanel({ kind: "step", id: s.id })}>
          Next step
        </Button>
      ) : null}
    </>
  );

  return (
    <div className="zp-split">
      <section className="zp-pane">
        <div className="zp-build">
          <div className="zp-build__bar">
            <button type="button" className="aw-text-link inline-flex items-center gap-1 text-muted" onClick={() => void saver.flush().then(onBack, () => {})}>
              <Icon d={I.back} size={14} />
              Automations
            </button>
            <span className="text-faint" aria-hidden="true">
              /
            </span>
            <input className="zp-build__name aw-bare" value={a.name} maxLength={MAX_NAME} disabled={!canEdit} aria-label="Automation name" onChange={(e) => change({ name: e.target.value })} />
            <span className="flex-1" />
            <span className="text-note text-faint" aria-live="polite">
              {saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "unsaved" ? "Not saved" : ""}
            </span>
            <CopyTo brands={brands.filter((b) => b.id !== a.brand_id)} onPick={(b) => void copyTo(b)} />
            {canEdit ? (
              <IconButton label="Delete automation" onClick={() => void remove()}>
                <Icon d={I.trash} size={15} />
              </IconButton>
            ) : null}
            <Button variant={a.trigger === "manual" || a.active ? "primary" : "secondary"} size="sm" disabled={busy || Boolean(problem)} title={problem ?? undefined} onClick={() => void run()}>
              <Icon d={I.play} size={12} /> Run
            </Button>
            {a.trigger !== "manual" && canEdit ? (
              <Button variant={a.active ? "secondary" : "primary"} size="sm" disabled={busy || (!a.active && Boolean(problem))} title={!a.active && problem ? problem : undefined} onClick={() => void turn(!a.active)}>
                {a.active ? "Turn off" : "Turn on"}
              </Button>
            ) : null}
          </div>
          <Tabs
            label="Automation"
            value={tab}
            onChange={setTab}
            options={[
              { id: "build", label: "Build" },
              { id: "runs", label: runs.length ? `Runs ${runs.length}` : "Runs" },
            ]}
          />
          {note}
          {tab === "build" ? (
            <div className="zp-flow">
              <div className="zp-flow__state">
                <StateTag a={a} />
                {problem ? <span className="text-note text-muted">{problem}</span> : null}
              </div>
              <Node
                icon={TRIGGER_ICON[a.trigger]}
                kicker="Trigger"
                title={triggerLine(a)}
                meta={a.trigger === "event" && a.brand_id ? `Only for ${brands.find((b) => b.id === a.brand_id)?.name ?? "one brand"}` : a.trigger === "schedule" ? a.timezone.replace(/_/g, " ") : undefined}
                on={panel?.kind === "trigger"}
                warn={a.trigger === "event" && !a.event}
                onClick={() => setPanel({ kind: "trigger" })}
              />
              {a.steps.map((s, i) => (
                <span key={s.id} className="contents">
                  <Link onAdd={canEdit && a.steps.length < MAX_STEPS ? (type) => insert(i, type) : undefined} />
                  <StepNode s={s} on={panel?.kind === "step" && panel.id === s.id} onClick={() => setPanel({ kind: "step", id: s.id })} />
                </span>
              ))}
              <Link end onAdd={canEdit && a.steps.length < MAX_STEPS ? (type) => insert(a.steps.length, type) : undefined} />
            </div>
          ) : (
            <Runs runs={runs} steps={a.steps} timezone={a.timezone} onChat={(threadId) => (z.openThread(threadId), onChat())} />
          )}
        </div>
      </section>
      {panel?.kind === "trigger" ? (
        <Wizard
          {...page}
          step={1}
          title="What starts it?"
          stage={<FlowPicture steps={flow} now={0} brand={site} />}
          footer={next(a.steps[0])}
        >
          {note}
          <TriggerForm a={a} brands={brands} disabled={!canEdit} onChange={change} />
        </Wizard>
      ) : step ? (
        <Wizard
          {...page}
          step={index + 2}
          title={STEP_ASKS[step.type]}
          label={STEP_TYPES.find((t) => t.id === step.type)?.label ?? "Step"}
          stage={<FlowPicture steps={flow} now={index + 1} brand={site} />}
          footer={
            <>
              {next(a.steps[index + 1])}
              {canEdit ? (
                <>
                  <IconButton label="Move up" className="ml-auto" disabled={index === 0} onClick={() => setSteps(move(a.steps, index, -1))}>
                    <Icon d={I.arrowUp} size={16} />
                  </IconButton>
                  <IconButton label="Move down" disabled={index === a.steps.length - 1} onClick={() => setSteps(move(a.steps, index, 1))}>
                    <Icon d={I.arrowDown} size={16} />
                  </IconButton>
                  <IconButton
                    label="Delete step"
                    onClick={() => {
                      setSteps(a.steps.filter((s) => s.id !== step.id));
                      setGone({ step, at: index });
                      setPanel(null);
                    }}
                  >
                    <Icon d={I.trash} size={15} />
                  </IconButton>
                </>
              ) : null}
            </>
          }
        >
          {note}
          <StepForm s={step} disabled={!canEdit} onChange={(s) => setSteps(a.steps.map((x) => (x.id === s.id ? s : x)))} />
        </Wizard>
      ) : null}
      {gone ? (
        <UndoBar
          text="Step deleted"
          onUndo={() => {
            setSteps([...a.steps.slice(0, gone.at), gone.step, ...a.steps.slice(gone.at)]);
            setGone(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** What each step's setup page asks. */
const STEP_ASKS: Record<StepType, string> = { ask: "What should Zippie do?", email: "Who gets the answer?", chat: "Post the answer to chat", wait: "How long should it wait?" };

const move = (steps: Step[], i: number, by: -1 | 1) => {
  const next = [...steps];
  const [s] = next.splice(i, 1);
  next.splice(i + by, 0, s!);
  return next;
};

/** One card on the canvas. */
function Node({ icon, kicker, title, meta, on, warn, onClick, tone }: { icon: string; kicker: string; title: string; meta?: React.ReactNode; on: boolean; warn?: boolean; onClick: () => void; tone?: "signal" }) {
  return (
    <button type="button" className={`zp-node ${on ? "is-on" : ""} ${warn ? "is-warn" : ""}`} onClick={onClick}>
      <span className={`zp-node__icon ${tone === "signal" ? "zp-node__icon--signal" : ""}`}>
        <Icon d={icon} size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="zp-node__kicker">{kicker}</span>
        <span className="zp-node__title">{title}</span>
        {meta ? <span className="zp-node__meta">{meta}</span> : null}
      </span>
    </button>
  );
}

function StepNode({ s, on, onClick }: { s: Step; on: boolean; onClick: () => void }) {
  const z = useZippie();
  const kicker = STEP_TYPES.find((t) => t.id === s.type)?.label ?? "Step";
  if (s.type === "ask")
    return (
      <Node
        icon={STEP_ICON.ask}
        tone="signal"
        kicker={kicker}
        title={s.prompt.trim() || "Tell Zippie what to do"}
        meta={s.skill ? `Using ${z.lib.skills.find((x) => x.key === s.skill)?.title ?? "a skill"}` : undefined}
        warn={!s.prompt.trim()}
        on={on}
        onClick={onClick}
      />
    );
  if (s.type === "email") return <Node icon={STEP_ICON.email} kicker={kicker} title={`${stepLine(s)}: Zippie's latest answer`} meta={s.subject ? `Subject: ${s.subject}` : undefined} on={on} onClick={onClick} />;
  if (s.type === "chat") return <Node icon={STEP_ICON.chat} kicker={kicker} title="Post Zippie's latest answer" meta="To the Slack, Teams or Discord set up in Settings" on={on} onClick={onClick} />;
  return <Node icon={STEP_ICON.wait} kicker={kicker} title={stepLine(s)} on={on} onClick={onClick} />;
}

/** The line between two cards, with + to add a step there. */
function Link({ onAdd, end }: { onAdd?: (type: StepType) => void; end?: boolean }) {
  const menu = useAnchoredPop();
  return (
    <span className={`zp-edge ${end ? "zp-edge--end" : ""}`}>
      <span className="zp-edge__line" />
      {onAdd ? (
        <button type="button" className="zp-edge__add" aria-label="Add a step" aria-expanded={Boolean(menu.anchor)} title="Add a step" onClick={(e) => menu.toggle(e.currentTarget)}>
          <Icon d={I.plus} size={14} />
          {end ? <span>Add a step</span> : null}
        </button>
      ) : null}
      {end ? null : <span className="zp-edge__line" />}
      {menu.anchor && onAdd ? (
        <Pop anchor={menu.anchor} onClose={menu.close} width={270} label="Add a step">
          {STEP_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              className="aw-pop__item"
              onClick={() => {
                menu.close();
                onAdd(t.id);
              }}
            >
              <span className="flex items-start gap-2.5">
                <Icon d={STEP_ICON[t.id]} size={15} />
                <span>
                  <span className="block text-ink">{t.label}</span>
                  <span className="block text-note text-muted">{t.hint}</span>
                </span>
              </span>
            </button>
          ))}
        </Pop>
      ) : null}
    </span>
  );
}

/** Copy an automation to another brand. Nothing to show with one brand. */
function CopyTo({ brands, onPick }: { brands: Brand[]; onPick: (b: Brand) => void }) {
  const menu = useAnchoredPop();
  const many = useZippie().brands.length > 1;
  if (!many || !brands.length) return null;
  return (
    <>
      <IconButton label="Copy to a brand" aria-expanded={Boolean(menu.anchor)} onClick={(e) => menu.toggle(e.currentTarget)}>
        <Icon d={I.copy} size={15} />
      </IconButton>
      {menu.anchor ? (
        <Pop anchor={menu.anchor} onClose={menu.close} width={220} label="Copy to a brand" align="end">
          <div className="aw-pop__group">Copy to</div>
          <div className="aw-pop__list">
            {brands.map((b) => (
              <button key={b.id} type="button" className="aw-pop__item" onClick={() => (menu.close(), onPick(b))}>
                {b.name}
              </button>
            ))}
          </div>
        </Pop>
      ) : null}
    </>
  );
}

const field = (text: string, el: React.ReactNode, hint?: string) => (
  <Field label={text} hint={hint}>
    {el}
  </Field>
);

function TriggerForm({ a, brands, disabled, onChange }: { a: ZippieTask; brands: Brand[]; disabled: boolean; onChange: (p: Partial<Automation>) => void }) {
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
    return [...new Set([a.timezone, ...all])].map((x) => ({ id: x, label: x.replace(/_/g, " ") }));
  }, [a.timezone]);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="What starts it">
        {TRIGGERS.map((t) => (
          <Choice
            key={t.id}
            on={a.trigger === t.id}
            disabled={disabled}
            onPick={() => onChange({ trigger: t.id, ...(t.id === "schedule" && a.repeat === "manual" ? { repeat: "weekly", weekday: 1 } : {}) })}
            icon={<Icon d={TRIGGER_ICON[t.id]} size={18} />}
            title={t.label}
            sub={t.hint}
          />
        ))}
      </div>
      {brands.length > 1
        ? field("Brand", <Dropdown label="Brand" value={a.brand_id ?? ""} onChange={(b) => onChange({ brand_id: b || null })} className="aw-dropdown--field w-full" options={[{ id: "", label: "All brands" }, ...brands.map((b) => ({ id: b.id, label: b.name }))]} />, a.brand_id ? (a.trigger === "event" ? "Only this brand's events start it, and Zippie works on this brand." : "Zippie works on this brand in every step.") : "Zippie does the steps for all of your brands.")
        : null}
      {a.trigger === "schedule" ? (
        <>
          {field("Repeats", <Dropdown label="Repeats" value={a.repeat === "manual" ? "weekly" : a.repeat} onChange={(repeat) => onChange({ repeat })} className="aw-dropdown--field w-full" options={REPEATS} />)}
          {a.repeat === "weekly"
            ? field("Day", <Dropdown label="Day of the week" value={a.weekday ?? 1} onChange={(weekday) => onChange({ weekday })} className="aw-dropdown--field w-full" options={WEEKDAYS.map((d, i) => ({ id: i, label: d }))} />)
            : a.repeat === "monthly"
              ? field("Day", <Dropdown label="Day of the month" value={a.monthday ?? 1} onChange={(monthday) => onChange({ monthday })} className="aw-dropdown--field w-full" options={Array.from({ length: MAX_MONTHDAY }, (_, i) => ({ id: i + 1, label: String(i + 1) }))} />)
              : null}
          {field("Time", <Dropdown label="Time" value={a.hour} onChange={(hour) => onChange({ hour })} className="aw-dropdown--field w-full" options={Array.from({ length: 24 }, (_, h) => ({ id: h, label: `${String(h).padStart(2, "0")}:00` }))} />)}
          {field("Time zone", <Dropdown label="Time zone" value={a.timezone} onChange={(timezone) => onChange({ timezone })} className="aw-dropdown--field w-full" options={zones} />)}
        </>
      ) : null}
      {a.trigger === "event" ? (
        <>
          {field(
            "When this happens",
            <Dropdown label="Event" value={a.event ?? ""} onChange={(event) => onChange({ event: (event || null) as EventName | null })} className="aw-dropdown--field w-full" options={[{ id: "", label: "Pick an event" }, ...(Object.keys(EVENTS) as EventName[]).map((e) => ({ id: e, label: EVENT_LABELS[e] }))]} />,
            a.event ? `${EVENTS[a.event]} Zippie gets the details with the first Ask Zippie step.` : undefined,
          )}
        </>
      ) : null}
      {a.trigger !== "manual" ? <p className="text-note leading-5 text-muted">Turn it on at the top when you&apos;re happy with the steps. You can press Run any time to try it first.</p> : null}
    </div>
  );
}

function StepForm({ s, disabled, onChange }: { s: Step; disabled: boolean; onChange: (s: Step) => void }) {
  const z = useZippie();
  const skills = useMemo(() => [{ id: "", label: "None" }, ...z.lib.skills.filter(chatSkill).map((x) => ({ id: x.key, label: x.title }))], [z.lib.skills]);
  if (s.type === "ask")
    return (
      <div className="flex flex-col gap-4">
        {field(
          "Instructions",
          <TextArea className="w-full" rows={8} maxLength={MAX_PROMPT} disabled={disabled} value={s.prompt} placeholder="Check how often AI answers named us this week, and tell me the one thing worth fixing first." onChange={(e) => onChange({ ...s, prompt: e.target.value })} />,
          "Write it the way you'd ask in the chat. It helps to say what a good answer looks like, so every run comes back in the same shape. Each Ask Zippie step uses tasks, like a message.",
        )}
        {field("Skill", <Dropdown label="Skill" value={s.skill ?? ""} onChange={(skill) => onChange({ ...s, skill: skill || null })} className="aw-dropdown--field w-full" options={skills} />, "A skill is a playbook Zippie follows step by step.")}
      </div>
    );
  if (s.type === "wait")
    return (
      <div className="grid grid-cols-2 gap-3">
        {field("Wait", <Input type="number" className="w-full" min={1} max={s.unit === "hours" ? MAX_WAIT_DAYS * 24 : MAX_WAIT_DAYS} disabled={disabled} value={s.amount} onChange={(e) => onChange({ ...s, amount: Math.max(1, Number(e.target.value) || 1) })} />)}
        {field("Unit", <Dropdown label="Unit" value={s.unit} onChange={(unit) => onChange({ ...s, unit })} className="aw-dropdown--field w-full" options={[{ id: "hours" as const, label: "Hours" }, { id: "days" as const, label: "Days" }]} />)}
        <p className="col-span-2 text-note leading-5 text-muted">The run waits here, then carries on with the next step. Up to {MAX_WAIT_DAYS} days.</p>
      </div>
    );
  if (s.type === "email")
    return (
      <div className="flex flex-col gap-4">
        {field("Send to", <Dropdown label="Send to" value={s.to} onChange={(to) => onChange({ ...s, to })} className="aw-dropdown--field w-full" options={EMAIL_TO} />)}
        {field("Subject", <Input className="w-full" maxLength={150} disabled={disabled} value={s.subject} placeholder="Leave blank for the automation's name" onChange={(e) => onChange({ ...s, subject: e.target.value })} />)}
        <p className="text-note leading-5 text-muted">The email holds Zippie&apos;s latest answer in this run, with a link to the whole chat.</p>
      </div>
    );
  return <p className="text-ui leading-5 text-muted">Zippie&apos;s latest answer in this run goes to the brand&apos;s Slack, Teams or Discord channel, or the workspace&apos;s when the brand has none of its own. Connect one in Settings, under Team chat and alerts. If none is connected, this step is skipped and the run carries on.</p>;
}

// ─────────────── runs ───────────────

const BY = { manual: "Run by hand", schedule: "On schedule", event: "From an event" } as const;

function Runs({ runs, steps, timezone, onChat }: { runs: AutomationRun[]; steps: Step[]; timezone: string; onChat: (threadId: string) => void }) {
  const [open, setOpen] = useState("");
  if (!runs.length)
    return (
      <EmptyScreen figure="slow" title="No runs yet" fill={false}>
        Press Run at the top to try it. Each run shows up here, step by step.
      </EmptyScreen>
    );
  return (
    <ul className="zp-runs">
      {runs.map((r) => {
        const total = Math.max(steps.length, r.step);
        const status =
          r.status === "done" ? (
            <Tag tone="pos">Done</Tag>
          ) : r.status === "failed" ? (
            <Tag tone="neg">Failed</Tag>
          ) : r.status === "waiting" ? (
            <Tag tone="warn">{r.resume_at ? `Waiting until ${when(r.resume_at, timezone)}` : "Waiting"}</Tag>
          ) : (
            <Tag tone="brand">{r.status === "queued" ? "Starting" : `Step ${Math.min(r.step + 1, total)} of ${total}`}</Tag>
          );
        return (
          <li key={r.id} className="zp-run">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ui font-medium text-ink">{when(r.created_at)}</span>
              <span className="text-note text-muted">
                {BY[r.started_by]}
                {r.event && r.event in EVENT_LABELS ? `: ${EVENT_LABELS[r.event as EventName].toLowerCase()}` : ""}
              </span>
              {status}
              <span className="flex-1" />
              {r.log.length ? (
                <button type="button" className="aw-text-link text-note" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? "" : r.id)}>
                  {open === r.id ? "Hide steps" : "Show steps"}
                </button>
              ) : null}
              {r.thread_id ? (
                <Button variant="secondary" size="sm" onClick={() => onChat(r.thread_id!)}>
                  <Icon d={I.chat} size={13} /> Open chat
                </Button>
              ) : null}
            </div>
            {r.error ? <p className="zp-task__error">{r.error}</p> : null}
            {open === r.id ? (
              <ol className="zp-run__log">
                {r.log.map((l, i) => (
                  <li key={i} className={l.ok ? "" : "is-bad"}>
                    <span className="aw-num text-faint">{l.step + 1}</span>
                    <span className="min-w-0 flex-1">{l.note}</span>
                    <span className="text-faint">{when(l.at)}</span>
                  </li>
                ))}
              </ol>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
