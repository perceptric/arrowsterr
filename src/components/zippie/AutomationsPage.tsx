"use client";

import { useEffect, useMemo, useState } from "react";
import { errorText } from "@/lib/errors";
import { chatSkill } from "@/lib/skills/format";
import { MAX_MONTHDAY, WEEKDAYS } from "@/lib/schedules";
import { MAX_NAME, MAX_PROMPT, REPEATS, taskWhenLine, type Repeat, type TaskInput, type ZippieTask } from "@/lib/zippieTasks";
import { EmptyScreen } from "../Drawing";
import { Dropdown } from "../Pickers";
import { Confirm, Modal } from "../reports/Dialog";
import { Button, ErrorNote, Tag, Thinking, toast } from "../ui";
import { I, Icon } from "./Cards";
import { useZippie } from "./ZippieContext";

// Automations: jobs Zippie does for you (src/lib/zippieTasks.ts). Each one is an instruction, an optional skill and,
// if you want, a schedule. Run starts one straight away and shows it streaming in a new chat; a scheduled one runs on
// its own and its chat waits in Zippie Chats under Automation runs.

type Run = { id: string; title: string; updated_at: string };
type List = { tasks: ZippieTask[]; runs: Record<string, Run[]>; me?: string; editor?: boolean; setup?: string };

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Starting points for the empty page, each a full automation ready to save. Most run on demand. */
const STARTERS: (Pick<TaskInput, "name" | "prompt" | "repeat" | "hour"> & Partial<TaskInput>)[] = [
  {
    name: "Competitor teardown",
    prompt: "Pick the competitor AI names most often for our top prompts. Tell me what their pages do that ours don't, and the first page we should fix.",
    repeat: "manual",
    hour: 9,
  },
  {
    name: "Refresh a slipping page",
    prompt: "Find the page that lost the most Google clicks in the last 28 days, say why it slipped, and prepare a refresh I can review.",
    repeat: "manual",
    hour: 9,
  },
  {
    name: "Weekly AI check",
    prompt: "Check how often AI answers named us this week, which competitors gained on us, and the one thing worth fixing first.",
    repeat: "weekly",
    weekday: 1,
    hour: 9,
  },
];

const when = (iso: string, tz: string) => {
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
};

export function AutomationsPage({ onChat }: { onChat: () => void }) {
  const z = useZippie();
  const [list, setList] = useState<List | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<ZippieTask | Partial<TaskInput> | null>(null);
  const [deleting, setDeleting] = useState<ZippieTask | null>(null);
  const [busy, setBusy] = useState("");

  const { api } = z;
  useEffect(() => {
    let live = true;
    api<List>("/api/zippie-tasks", { action: "list" }).then(
      (r) => live && setList(r),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [api]);

  const put = (t: ZippieTask) => setList((l) => (l ? { ...l, tasks: l.tasks.some((x) => x.id === t.id) ? l.tasks.map((x) => (x.id === t.id ? t : x)) : [t, ...l.tasks] } : l));
  const mayChange = (t: ZippieTask) => Boolean(list?.editor || t.created_by === list?.me);

  const runNow = (t: ZippieTask) => {
    z.send(t.prompt, t.skill, { taskId: t.id, here: false });
    onChat();
  };
  const pause = async (t: ZippieTask) => {
    setBusy(t.id);
    try {
      const r = await z.api<{ task: ZippieTask }>("/api/zippie-tasks", { action: "pause", id: t.id, active: !t.active });
      put(r.task);
      toast(r.task.active ? "Schedule is back on" : "Schedule paused");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };
  const remove = async (t: ZippieTask) => {
    setBusy(t.id);
    try {
      await z.api("/api/zippie-tasks", { action: "delete", id: t.id });
      setList((l) => (l ? { ...l, tasks: l.tasks.filter((x) => x.id !== t.id) } : l));
      setDeleting(null);
      toast("Automation deleted");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };

  const add = (
    <Button variant="primary" size="sm" onClick={() => setEditing({})} disabled={Boolean(list?.setup)}>
      <Icon d={I.plus} size={13} /> New automation
    </Button>
  );

  return (
    <div className="zp-split">
      <section className="zp-pane">
        <div className="zp-pane__wide">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="aw-h2">Automations</h2>
              <p className="mt-1 text-[14px] text-muted">Jobs Zippie does for you. Run one whenever you need it, or put it on a schedule. Each run opens a new chat.</p>
            </div>
            {list?.tasks.length ? add : null}
          </div>
          {error ? <ErrorNote error={error} onClose={() => setError("")} className="mt-4" /> : null}
          {list?.setup ? <ErrorNote error={list.setup} className="mt-4" /> : null}
          {!list ? (
            <div className="mt-10 flex justify-center">
              <Thinking text="Loading your automations" />
            </div>
          ) : !list.tasks.length ? (
            <EmptyScreen
              drawing="gears"
              title="Your automations live here"
              fill={false}
              action={add}
              examples={STARTERS.map((s) => s.name)}
              onExample={list.setup ? undefined : (name) => setEditing(STARTERS.find((s) => s.name === name) ?? {})}
            >
              Save a job once, then run it with one click. Try one of these to start.
            </EmptyScreen>
          ) : (
            <ul className="zp-tasks">
              {list.tasks.map((t) => (
                <li key={t.id} className="zp-task">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="zp-task__name">{t.name}</h3>
                        {t.repeat === "manual" ? <Tag>On demand</Tag> : t.active ? <Tag tone="pos">Scheduled</Tag> : <Tag tone="muted">Schedule paused</Tag>}
                        {t.skill ? <Tag>{z.lib.skills.find((s) => s.key === t.skill)?.title ?? "Skill"}</Tag> : null}
                      </div>
                      <p className="zp-task__when">
                        <Icon d={I.clock} size={13} />
                        {taskWhenLine(t)}
                        {t.active && t.next_run_at ? <span className="text-faint"> · Next {when(t.next_run_at, t.timezone)}</span> : null}
                      </p>
                      <p className="zp-task__prompt">{t.prompt}</p>
                    </div>
                    <span className="flex flex-wrap items-center gap-1">
                      <Button variant="secondary" size="sm" onClick={() => runNow(t)} disabled={z.busy} aria-label={`Run ${t.name} now`}>
                        <Icon d={I.play} size={12} /> Run
                      </Button>
                      {mayChange(t) ? (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => setEditing(t)}>
                            Edit
                          </Button>
                          {t.repeat !== "manual" ? (
                            <Button variant="ghost" size="sm" disabled={busy === t.id} onClick={() => void pause(t)}>
                              {t.active ? "Pause" : "Resume"}
                            </Button>
                          ) : null}
                          <Button variant="ghost" size="sm" disabled={busy === t.id} onClick={() => setDeleting(t)}>
                            Delete
                          </Button>
                        </>
                      ) : null}
                    </span>
                  </div>
                  {t.last_status === "failed" && t.last_error ? <p className="zp-task__error">{t.last_error}</p> : null}
                  {list.runs[t.id]?.length ? (
                    <div className="zp-task__runs" aria-label={`Recent runs of ${t.name}`}>
                      {list.runs[t.id]!.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className="aw-chip aw-chip--btn"
                          onClick={() => {
                            z.openThread(r.id);
                            onChat();
                          }}
                        >
                          <Icon d={I.chat} size={13} />
                          {r.title.split(" · ").pop()}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      {editing ? (
        <Editor
          start={editing}
          onClose={() => setEditing(null)}
          onSaved={(t) => {
            put(t);
            setEditing(null);
            toast(t.repeat === "manual" ? "Automation saved. Press Run whenever you need it." : `Automation saved. Zippie also runs it ${taskWhenLine(t).toLowerCase()}.`);
          }}
        />
      ) : null}
      {deleting ? (
        <Confirm title="Delete this automation?" text="It won't run again. The chats from earlier runs stay." action="Delete" busy={busy === deleting.id} onConfirm={() => void remove(deleting)} onClose={() => setDeleting(null)} />
      ) : null}
    </div>
  );
}

/** Add an automation, or change one. */
function Editor({ start, onClose, onSaved }: { start: ZippieTask | Partial<TaskInput>; onClose: () => void; onSaved: (t: ZippieTask) => void }) {
  const z = useZippie();
  const id = "id" in start ? start.id : undefined;
  const [name, setName] = useState(start.name ?? "");
  const [prompt, setPrompt] = useState(start.prompt ?? "");
  const [skill, setSkill] = useState(start.skill ?? "");
  const [repeat, setRepeat] = useState<Repeat>(start.repeat ?? "manual");
  const [weekday, setWeekday] = useState(start.weekday ?? 1);
  const [monthday, setMonthday] = useState(start.monthday ?? 1);
  const [hour, setHour] = useState(start.hour ?? 9);
  const [timezone, setTimezone] = useState(start.timezone ?? browserZone());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const skills = useMemo(() => [{ id: "", label: "None" }, ...z.lib.skills.filter(chatSkill).map((s) => ({ id: s.key, label: s.title }))], [z.lib.skills]);
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
    return [...new Set([timezone, ...all])].map((x) => ({ id: x, label: x.replace(/_/g, " ") }));
  }, [timezone]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const { task } = await z.api<{ task: ZippieTask }>("/api/zippie-tasks", { action: "save", id, task: { name, prompt, skill, repeat, weekday, monthday, hour, timezone } });
      onSaved(task);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const label = (text: string, field: React.ReactNode, hint?: string) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12px] font-medium text-muted">{text}</span>
      {field}
      {hint ? <span className="text-[12px] text-faint">{hint}</span> : null}
    </label>
  );

  return (
    <Modal title={id ? "Edit automation" : "New automation"} onClose={onClose} width="max-w-2xl">
      {label("Name", <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Competitor teardown" maxLength={MAX_NAME} className="aw-input w-full" />)}
      {label(
        "What should Zippie do?",
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} maxLength={MAX_PROMPT} placeholder="Check how often AI answers named us this week, and tell me the one thing worth fixing first." className="aw-textarea w-full" />,
        "Write it the way you'd ask in the chat. It helps to say what a good answer looks like, so every run comes back in the same shape.",
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {label("Skill", <Dropdown label="Skill" value={skill} onChange={setSkill} className="aw-dropdown--field w-full" options={skills} />)}
        {label("When it runs", <Dropdown label="When it runs" value={repeat} onChange={setRepeat} className="aw-dropdown--field w-full" options={REPEATS} />)}
      </div>
      {repeat !== "manual" ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {repeat === "weekly"
            ? label("Day", <Dropdown label="Day of the week" value={weekday} onChange={setWeekday} className="aw-dropdown--field w-full" options={WEEKDAYS.map((d, i) => ({ id: i, label: d }))} />)
            : repeat === "monthly"
              ? label("Day", <Dropdown label="Day of the month" value={monthday} onChange={setMonthday} className="aw-dropdown--field w-full" options={Array.from({ length: MAX_MONTHDAY }, (_, i) => ({ id: i + 1, label: String(i + 1) }))} />)
              : null}
          {label("Time", <Dropdown label="Time" value={hour} onChange={setHour} className="aw-dropdown--field w-full" options={Array.from({ length: 24 }, (_, h) => ({ id: h, label: `${String(h).padStart(2, "0")}:00` }))} />)}
          {label("Time zone", <Dropdown label="Time zone" value={timezone} onChange={setTimezone} className="aw-dropdown--field w-full" options={zones} />)}
        </div>
      ) : null}
      <p className="text-[12px] text-muted">Each run uses tasks, the same as a message to Zippie. Zippie works with your role in the workspace, so it can only change what you can.</p>
      {error ? <ErrorNote error={error} /> : null}
      <div className="tw-modal__actions">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" disabled={busy || !prompt.trim()} onClick={() => void save()}>
          {busy ? "Saving…" : "Save automation"}
        </Button>
      </div>
    </Modal>
  );
}
