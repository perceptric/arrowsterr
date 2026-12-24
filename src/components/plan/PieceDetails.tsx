"use client";

// A piece's other properties (docs/content-plan-rebuild.md, section 3), closed under the ones its page always shows:
// the rest of the fields, what the page adds and the history. A field reads as plain words until someone points at it.

import { useCallback, useEffect, useId, useReducer, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { activityText, ago, ZIPPIE, type Activity, type PlanItem } from "@/lib/contentPlan";
import { listActivity, type PieceChange } from "@/lib/contentPlanDb";
import type { SheetColumn, Site } from "@/lib/db";
import { storedText, type Kept } from "@/lib/keptText";
import { detailRows, fieldIds, termsOf, webAddress } from "@/lib/pieceDetails";
import { volumePeers, type PlanPiece } from "@/lib/planView";
import { peek, useStash } from "@/lib/stash";
import { currentSupabase } from "@/lib/supa";
import type { View } from "@/lib/view";
import { DateField, Dropdown } from "../Pickers";
import { slugify, slugOf, STAGE_LABEL } from "../research/shared";
import { Button, Chevron, ErrorNote, Input, Prop, TextArea } from "../ui";
import { Avatar, PersonPicker, PriorityPicker, type People } from "./parts";
import { useKeptText } from "./useKeptText";
import type { PlanData } from "./usePlanData";

type Stage = PlanItem["stage"];
const STAGES = [{ id: "" as const, label: "None" }, ...(["bofu", "mofu", "tofu"] as const).map((id) => ({ id, label: STAGE_LABEL[id] }))];
const LABEL_MAX = 24;
/** The longest blocked note the database takes. */
const NOTE_MAX = 500;
/** How much of the history shows before "Show all". */
const HISTORY_FIRST = 5;
const NO_COLUMNS: SheetColumn[] = [];

/** Where a typed field's words wait until they're saved. */
const textKey = (pieceId: string, row: string) => `plan:piece:${pieceId}:${row}`;
const hasWords = (pieceId: string, row: string) => Boolean(peek<Kept | null>(textKey(pieceId, row)));

// Typed fields whose save is on its way, and what each held before. It outlives the fold, which can close and open meanwhile.
const sends = new Map<string, { before: string | null }>();
const sendListeners = new Set<() => void>();
function setSend(key: string, send: { before: string | null } | null) {
  if (send) sends.set(key, send);
  else sends.delete(key);
  sendListeners.forEach((draw) => draw());
}
function onSends(draw: () => void) {
  sendListeners.add(draw);
  return () => void sendListeners.delete(draw);
}

type Props = {
  piece: PlanPiece;
  data: PlanData;
  view: View;
  canEdit: boolean;
  /** Start open, or open when it turns true, as "Add live link" does. */
  open?: boolean;
  /** What the page adds under the fields, such as the article's score. */
  extra?: ReactNode;
};

export function PieceDetails(props: Props) {
  return <Fold key={props.piece.id} {...props} />;
}

function Fold({ piece, data, view, canEdit, open = false, extra }: Props) {
  // The plan page has read the site by the time a piece shows. Its custom columns are the ones the old calendar made.
  const [site] = useStash<Site | null | undefined>(`site:${view.brand.id}`, undefined);
  const custom = site?.profile.columns ?? NO_COLUMNS;
  // Words that weren't saved keep their field, whatever happened to it since, and open the fold.
  const [unsaved] = useState(() => (canEdit ? fieldIds(custom).filter((id) => hasWords(piece.id, id)) : []));
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set([...detailRows(piece, custom), ...unsaved]));
  // A piece that stops being blocked loses its note in the database too.
  const rows = detailRows(piece, custom, kept).filter((id) => id !== "blocked" || piece.task_status === "blocked" || (canEdit && hasWords(piece.id, id)));
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  if (rows.some((id) => !kept.has(id))) setKept(new Set([...kept, ...rows]));

  const [isOpen, setIsOpen] = useState(open || unsaved.length > 0);
  const [asked, setAsked] = useState(open);
  if (asked !== open) {
    setAsked(open);
    if (open) setIsOpen(true);
  }

  // The piece with every change made here so far. Two saves can follow each other faster than the page draws, and the
  // second must not write over the first.
  const newest = useRef<PlanItem>(piece);
  useEffect(() => {
    newest.current = piece;
  }, [piece]);
  /** Save a change made from the piece as it is now. False when it was refused, which the hook has said. */
  const save = async (change: (p: PlanItem) => PieceChange): Promise<boolean> => {
    const now = newest.current;
    const changed = change(now);
    newest.current = { ...now, ...changed };
    const saved = await data.save(now, changed);
    if (saved) newest.current = { ...newest.current, rev: saved.rev };
    else setIsOpen(true);
    return saved !== null;
  };
  const body = useId();
  return (
    <section className="aw-piece-details">
      <button type="button" className="aw-piece-start" aria-expanded={isOpen} aria-controls={body} onClick={() => setIsOpen(!isOpen)}>
        <Chevron dir={isOpen ? "down" : "right"} />
        {isOpen ? "Fewer properties" : "More properties"}
      </button>
      <div id={body} hidden={!isOpen}>
        {isOpen ? (
          <div className="flex flex-col gap-5 pt-1">
            <div className="aw-piece-fields">
              {rows.map((id) => (
                <Row key={id} id={id} piece={piece} data={data} domain={view.brand.domain} column={custom.find((c) => c.id === id)} canEdit={canEdit} save={save} onDiscard={redraw} />
              ))}
            </div>
            <InCluster piece={piece} pieces={data.pieces ?? []} />
            {extra}
            <History piece={piece} people={data.people} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The searches of the other pieces in its cluster, to see how this one compares. */
function InCluster({ piece, pieces }: { piece: PlanPiece; pieces: PlanPiece[] }) {
  const others = volumePeers(piece, pieces).filter((p) => p.id !== piece.id);
  if (!others.length) return null;
  return (
    <div className="aw-piece-fields">
      <Prop name="Same cluster" icon="trend" top>
        <ul className="aw-piece-value flex flex-col gap-1">
          {others.map((p) => (
            <li key={p.id}>
              {p.keyword}
              <span className="text-muted">{` · ${p.volume!.toLocaleString("en-US")} searches a month`}</span>
            </li>
          ))}
        </ul>
      </Prop>
    </div>
  );
}

/** Each field's icon (NavIcon). A custom column of the old calendar takes the last one. */
const ICONS: Record<string, string> = {
  slug: "hash",
  url: "globe",
  stage: "target",
  secondary: "search",
  owner: "user",
  reviewer: "eye",
  start: "calendar",
  priority: "alert",
  labels: "tag",
  waits: "clock",
  blocked: "lock",
  theme: "layers",
  page: "doc",
};
const OTHER_ICON = "lines";

type Save = (change: (p: PlanItem) => PieceChange) => Promise<boolean>;

/** One field. */
function Row({ id, piece: p, data, domain, column, canEdit, save, onDiscard }: { id: string; piece: PlanPiece; data: PlanData; domain: string; column: SheetColumn | undefined; canEdit: boolean; save: Save; onDiscard: () => void }) {
  const disabled = !canEdit;
  /** A typed field. Someone who can't edit reads it as words. */
  const typed = (name: string, field: Omit<TypedField, "name" | "keyName" | "began" | "reread" | "onDiscard">, shown: ReactNode = field.saved) => (
    <Prop name={name} icon={ICONS[id] ?? OTHER_ICON} top>
      {canEdit ? <TypedInput name={name} keyName={textKey(p.id, id)} began={data.began.pieces.get(p.id) ?? 0} reread={() => void data.reload()} onDiscard={onDiscard} {...field} /> : <span className="aw-piece-value">{shown || "None"}</span>}
    </Prop>
  );

  switch (id) {
    case "stage":
      return (
        <Prop name="Stage" icon={ICONS.stage}>
          <Dropdown<Exclude<Stage, null> | ""> label="Stage" value={p.stage ?? ""} options={STAGES} disabled={disabled} onChange={(v) => void save(() => ({ stage: v || null }))} />
        </Prop>
      );
    case "slug":
      return typed(
        "Slug",
        {
          saved: storedText(String(p.extra.slug ?? "")),
          placeholder: slugOf({ ...p, extra: {} }),
          before: domain,
          after: p.extra.slug ? null : (
            <span className="aw-tag" title="Made from the keyword. Type to change it.">
              Auto
            </span>
          ),
          clean: (text) => (slugify(text) ? { text: `/${slugify(text)}` } : { problem: "Use letters or numbers in the slug." }),
          onSave: (text) => save((now) => ({ extra: { ...now.extra, slug: text } })),
        },
        domain + slugOf(p),
      );
    case "url": {
      const goesLive = p.action === "new" && p.status !== "published";
      const field = {
        saved: storedText(p.url ?? ""),
        placeholder: goesLive ? "Paste the link once it's live" : "https://",
        type: "url",
        hint: goesLive ? "This marks the piece Published." : undefined,
        // A published piece can't go back, so words left in the box never publish it by themselves.
        ask: goesLive ? "Mark as published" : undefined,
        stopped: goesLive && p.write.kind === "busy" ? "Zippie is still writing this piece. Add its live link when the draft is done." : undefined,
        clean: (text: string) => (webAddress(text) ? { text } : { problem: "Use the page's full address, starting with https://" }),
        // As the calendar does: a new piece with an address is live.
        onSave: (text: string | null) => save((now) => (text && now.action === "new" && now.status !== "published" ? { url: text, status: "published" } : { url: text })),
        after: <OpenLink address={p.url} />,
      };
      return typed("Live link", field, webAddress(p.url) ? <OpenLink address={p.url} full /> : p.url);
    }
    case "secondary":
      return typed("Other keywords", {
        saved: storedText(p.secondary.join(", ")),
        placeholder: "Add a few, with commas between",
        lines: true,
        terms: true,
        clean: (text) => ({ text: termsOf(text).join(", ") }),
        onSave: (text) => save(() => ({ secondary: termsOf(text ?? "") })),
      });
    case "owner":
      return (
        <Prop name="Owner before" icon={ICONS.owner}>
          <span className="aw-piece-value">{p.owner || "None"}</span>
        </Prop>
      );
    case "reviewer":
      return (
        <Prop name="Reviewer" icon={ICONS.reviewer}>
          <PersonPicker label="Reviewer" value={p.reviewer_id} people={withPerson(data.people, p.reviewer_id)} disabled={disabled} onChange={(v) => void save(() => ({ reviewer_id: v }))} />
        </Prop>
      );
    case "start":
      return (
        <Prop name="Start" icon={ICONS.start}>
          <DateField label="Start" value={p.start_date ?? ""} disabled={disabled} onChange={(v) => void save(() => ({ start_date: v }))} />
        </Prop>
      );
    case "priority":
      return (
        <Prop name="Priority" icon={ICONS.priority}>
          <PriorityPicker value={p.priority} disabled={disabled} onChange={(v) => void save(() => ({ priority: v }))} />
        </Prop>
      );
    case "labels":
      return typed("Labels", {
        saved: storedText(p.labels.join(", ")),
        placeholder: "Add a few, with commas between",
        lines: true,
        terms: true,
        clean: (text) => (termsOf(text).some((t) => t.length > LABEL_MAX) ? { problem: `Keep each label to ${LABEL_MAX} letters or fewer.` } : { text: termsOf(text).join(", ") }),
        onSave: (text) => save(() => ({ labels: termsOf(text ?? "") })),
      });
    case "waits": {
      const others = (data.pieces ?? []).filter((x) => x.id !== p.id).map((x) => ({ id: x.id, label: x.keyword }));
      const gone = p.waits_on && !others.some((x) => x.id === p.waits_on) ? [{ id: p.waits_on, label: "A deleted piece" }] : [];
      return (
        <Prop name="Waits on" icon={ICONS.waits}>
          <Dropdown label="Waits on" value={p.waits_on ?? ""} options={[{ id: "", label: "Nothing" }, ...gone, ...others]} disabled={disabled} onChange={(v) => void save(() => ({ waits_on: v || null }))} />
        </Prop>
      );
    }
    case "blocked":
      return typed("What it waits for", {
        saved: storedText(p.blocked_note ?? ""),
        placeholder: "Say what has to happen first",
        lines: true,
        stopped: p.task_status === "blocked" ? undefined : "This piece isn't blocked any more, so the note can't be saved.",
        clean: (text) => (text.length > NOTE_MAX ? { problem: `Keep it to ${NOTE_MAX} letters or fewer.` } : { text }),
        onSave: (text) => save(() => ({ blocked_note: text })),
      });
    case "theme":
      return (
        <Prop name="Theme" icon={ICONS.theme}>
          <span className="aw-piece-value">{p.theme || "None"}</span>
        </Prop>
      );
    case "page":
      return (
        <Prop name="Page to update" icon={ICONS.page}>
          <span className="aw-piece-value">{webAddress(p.current_url) ? <OpenLink address={p.current_url} full /> : p.current_url || "None"}</span>
        </Prop>
      );
    default:
      return column ? customRow(column) : null;
  }

  function customRow({ id: key, name, type }: SheetColumn) {
    const value = storedText(String(p.extra[key] ?? ""));
    if (type === "date")
      return (
        <Prop name={name} icon={OTHER_ICON}>
          <DateField label={name} value={value ?? ""} disabled={disabled} onChange={(v) => void save((now) => ({ extra: { ...now.extra, [key]: v } }))} />
        </Prop>
      );
    const number = type === "number";
    return typed(name, {
      saved: value,
      clean: (text) => (!number ? { text } : Number.isFinite(Number(text)) ? { text: String(Number(text)) } : { problem: "Use a number." }),
      onSave: (text) => save((now) => ({ extra: { ...now.extra, [key]: number && text !== null ? Number(text) : text } })),
    });
  }
}

/** The team, with a stand-in for someone who has left it, so their pick still shows. */
function withPerson(people: People, id: string | null): People {
  return !id || people.list.some((p) => p.id === id) ? people : { ...people, list: [...people.list, { id, name: "Former teammate" }] };
}

/** Opens a saved address in a new tab. Nothing when it isn't a web address. */
function OpenLink({ address, full = false }: { address: string | null; full?: boolean }) {
  const href = webAddress(address);
  if (!href) return null;
  return (
    <a className={`aw-text-link min-w-0 ${full ? "break-all" : "shrink-0"}`} href={href} target="_blank" rel="noopener noreferrer" aria-label={full ? undefined : "Open the live page"}>
      {full ? href : "Open"}
    </a>
  );
}

type TypedField = {
  name: string;
  keyName: string;
  /** What the piece has now, or null when it's empty. */
  saved: string | null;
  /** When the read began that gave it (readMark), and how to read it again. */
  began: number;
  reread: () => void;
  placeholder?: string;
  type?: string;
  /** Room for more than one line. */
  lines?: boolean;
  /** Said while the person is in the field. */
  hint?: string;
  /** Plain words in front of the text, such as the domain a slug goes on. */
  before?: string;
  after?: ReactNode;
  /** The text is a list, shown as tags until someone edits it. */
  terms?: boolean;
  /** The button for a save too big to happen by itself. With it, words save only on that button or Enter. */
  ask?: string;
  /** Why nothing can be saved here now. The words stay until the person discards them. */
  stopped?: string;
  onDiscard: () => void;
  /** The words as they'll be stored, or why they can't be. It isn't asked about an empty field. */
  clean: (text: string) => { text: string } | { problem: string };
  onSave: (text: string | null) => Promise<boolean>;
};

/** A text field that saves when the person leaves it or presses Enter. What they typed stays until it's saved: through a
 *  poll, a refused save, and closing the page. When someone else changed the field meanwhile, the person picks. */
function TypedInput({ name, keyName, saved, began, reread, placeholder, type = "text", lines = false, hint, before, after, terms = false, ask, stopped, onDiscard, clean, onSave }: TypedField) {
  const sending = useSyncExternalStore(onSends, () => sends.get(keyName), () => undefined);
  // The hook shows a change before the database has it, so the text counts as saved only once the save has ended.
  const [confirmed, setConfirmed] = useState(sending ? sending.before : saved);
  if (!sending && confirmed !== saved) setConfirmed(saved);
  // Words already waiting when the field opens were refused on an earlier visit.
  const [failed, setFailed] = useState(() => Boolean(peek<Kept | null>(keyName)));
  const [problem, setProblem] = useState("");
  /** The words the person asked to save, for a field that asks first. */
  const asked = useRef<string | null>(null);

  const field = useKeptText(keyName, { text: confirmed, began }, async (text) => {
    const agreed = !ask || text === null || asked.current === text;
    asked.current = null;
    const ready = text === null ? { text } : clean(text);
    if (stopped || !agreed || "problem" in ready) return false;
    setSend(keyName, { before: confirmed });
    const done = await onSave(ready.text).catch(() => false);
    setSend(keyName, null);
    setFailed(!done);
    return done;
  }, reread);

  /** Check the words and show them as they'll be stored, such as a slug made from a title. Null when they can't be saved. */
  const check = (): { text: string | null } | null => {
    if (stopped) return null;
    const text = storedText(field.text);
    const checked = text === null ? { text: "" } : clean(text);
    if ("problem" in checked) {
      setProblem(checked.problem);
      return null;
    }
    field.type(checked.text);
    return { text: storedText(checked.text) };
  };
  const commit = (agreed: boolean) => {
    if (field.state !== "unsaved") return field.leave();
    const ready = check();
    if (!ready || (ask && ready.text && !agreed)) return;
    asked.current = agreed ? ready.text : null;
    field.leave();
  };
  const keepMine = () => {
    const ready = check();
    if (!ready) return;
    asked.current = ready.text;
    field.pickMine();
  };
  const discard = () => {
    setProblem("");
    field.drop();
    onDiscard();
  };

  const [editing, setEditing] = useState(false);
  const asTags = terms && !editing && field.state === "saved" ? termsOf(field.text) : [];

  const note = useId();
  const waiting = field.state === "unsaved" && !sending;
  const why = field.state !== "saved" && stopped ? stopped : problem;
  const says = why || (waiting && (failed || ask) ? (failed && !ask ? "Not saved." : "Not saved yet.") : "");
  const shared = {
    "aria-label": name,
    "aria-invalid": Boolean(problem) || undefined,
    "aria-describedby": says || hint ? note : undefined,
    placeholder,
    value: field.text,
    onBlur: () => {
      setEditing(false);
      commit(false);
    },
    onChange: (e: { target: { value: string } }) => {
      setProblem("");
      setFailed(false);
      asked.current = null;
      field.type(e.target.value);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
      e.preventDefault();
      commit(true);
    },
  };
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
      {asTags.length ? (
        <button type="button" className="aw-piece-field flex-wrap" aria-label={`Edit ${name}: ${asTags.join(", ")}`} onClick={() => setEditing(true)}>
          {asTags.map((term) => (
            <span key={term} className="aw-tag">
              {term}
            </span>
          ))}
        </button>
      ) : (
        <span className={`aw-piece-field ${before ? "has-before" : ""}`}>
          {before ? <span className="aw-piece-field__before">{before}</span> : null}
          {lines ? <TextArea rows={1} {...shared} autoFocus={editing} className="aw-bare" /> : <Input type={type} {...shared} className="aw-bare" />}
          {after}
        </span>
      )}
      {ask && waiting && !stopped && storedText(field.text) ? (
        <span>
          <Button size="sm" onClick={() => commit(true)}>
            {ask}
          </Button>
        </span>
      ) : null}
      {says ? (
        <span id={note} role="status" className={`flex items-center gap-2 text-note ${why || failed ? "text-neg" : "text-muted"}`}>
          {says}
          {stopped ? (
            <button type="button" className="aw-text-link" onClick={discard}>
              Discard
            </button>
          ) : why || ask ? null : (
            <button type="button" className="aw-text-link" onClick={() => commit(true)}>
              Try again
            </button>
          )}
        </span>
      ) : hint ? (
        <span id={note} className="aw-micro aw-piece-hint">
          {hint}
        </span>
      ) : null}
      {field.state === "changed" && !stopped ? (
        <span role="status" className="flex flex-col items-start gap-2 text-note">
          <span className="break-words">{field.saved ? `Your words aren't saved. Someone changed this to "${field.saved}" since.` : "Your words aren't saved. Someone emptied this since."}</span>
          <span className="flex gap-2">
            <Button size="sm" onClick={keepMine}>
              {(storedText(field.text) && ask) || "Save mine"}
            </Button>
            <Button size="sm" onClick={discard}>
              {field.saved ? "Keep theirs" : "Keep it empty"}
            </Button>
          </span>
        </span>
      ) : null}
    </span>
  );
}

/** Who did what to the piece, newest first. */
function History({ piece, people }: { piece: PlanPiece; people: People }) {
  const [list, setList] = useState<Activity[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [now, setNow] = useState(0);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try {
      const read = await listActivity(currentSupabase(), piece.id);
      setNow(Date.now());
      setList(read);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [piece.id]);
  // Each saved change adds a line, so it's read again when the piece's rev moves.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the history; state is set after it loads
    void load();
  }, [load, piece.rev]);

  if (!list.length && !error) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="aw-label">History</h3>
      {error ? <ErrorNote error={error} onRetry={() => void load()} /> : null}
      <ol className="aw-plan-history">
        {(all ? list : list.slice(0, HISTORY_FIRST)).map((a) => (
          <li key={a.id}>
            <Avatar id={a.actor_id ?? ZIPPIE} people={people} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{activityText(a, people.name)}</span>
            <span className="flex-none text-faint">{ago(a.at, now)}</span>
          </li>
        ))}
      </ol>
      {list.length > HISTORY_FIRST && !all ? (
        <button type="button" className="aw-text-link self-start text-note" onClick={() => setAll(true)}>
          Show all {list.length}
        </button>
      ) : null}
    </section>
  );
}
