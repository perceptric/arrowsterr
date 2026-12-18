"use client";

// One piece of the Content plan, open beside the list: its properties, Zippie's part, the comments and the history.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { activityText, ago, mentionsIn, type Activity, type PlanItem } from "@/lib/contentPlan";
import { addComment, deleteComment, listActivity, listComments, type Comment, type PieceChange } from "@/lib/contentPlanDb";
import { errorText } from "@/lib/errors";
import type { WriteState } from "@/lib/writeFlow";
import { DateField, Dropdown } from "../Pickers";
import { Button, ErrorNote, IconButton, SidePanel, TextArea, toast } from "../ui";
import { Zippie } from "../Zippie";
import { AssigneePicker, Avatar, PersonPicker, PriorityPicker, StatusPicker, type People } from "./parts";

const LABEL_MAX = 24;
const NOTE_MAX = 500;
const COMMENT_MAX = 4000;
/** Zippie's size, in pixels, at the top of his part of the panel. */
const ZIPPIE_SIZE = 28;

export function PiecePanel({
  sb,
  item,
  items,
  people,
  clusters,
  write,
  workspaceId,
  userId,
  canEdit,
  onClose,
  onSave,
  onAssign,
  onApprove,
  onSendBack,
  onOpenDraft,
  onCluster,
}: {
  sb: SupabaseClient;
  item: PlanItem;
  items: PlanItem[];
  people: People;
  clusters: Map<string, string>;
  write: WriteState;
  workspaceId: string;
  userId: string;
  canEdit: boolean;
  onClose: () => void;
  onSave: (item: PlanItem, change: PieceChange) => void;
  onAssign: (item: PlanItem, key: string) => void;
  onApprove: (item: PlanItem) => void;
  onSendBack: (item: PlanItem, briefId: string, note: string) => Promise<void>;
  onOpenDraft: (item: PlanItem) => void;
  onCluster: (id: string) => void;
}) {
  const save = (change: PieceChange) => onSave(item, change);
  const [label, setLabel] = useState("");
  const [blocked, setBlocked] = useState(item.blocked_note ?? "");

  const addLabel = () => {
    const l = label.trim().slice(0, LABEL_MAX);
    setLabel("");
    if (l && !item.labels.includes(l)) save({ labels: [...item.labels, l] });
  };
  const waitsOptions = [{ id: "", label: "Nothing" }, ...items.filter((i) => i.id !== item.id).map((i) => ({ id: i.id, label: i.keyword }))];
  const clusterOptions = [{ id: "", label: "None" }, ...[...clusters.entries()].map(([id, name]) => ({ id, label: name }))];

  return (
    <SidePanel
      title={item.keyword}
      kicker={item.cluster_id ? (clusters.get(item.cluster_id) ?? "Cluster") : "Content plan"}
      onClose={onClose}
    >
      <div className="flex flex-col gap-6">
        <div className="aw-props-list mb-0!">
          <Prop name="Status">
            <StatusPicker value={item.task_status} disabled={!canEdit} onChange={(v) => save({ task_status: v })} />
          </Prop>
          <Prop name="Assignee">
            <AssigneePicker item={item} people={people} disabled={!canEdit} onChange={(k) => onAssign(item, k)} />
          </Prop>
          <Prop name="Reviewer">
            <PersonPicker label="Reviewer" value={item.reviewer_id} people={people} disabled={!canEdit} onChange={(v) => save({ reviewer_id: v })} />
          </Prop>
          <Prop name="Start">
            <DateField label="Start" value={item.start_date ?? ""} disabled={!canEdit} onChange={(v) => save({ start_date: v })} />
          </Prop>
          <Prop name="Due">
            <DateField label="Due" value={item.due_date ?? ""} disabled={!canEdit} onChange={(v) => save({ due_date: v })} />
          </Prop>
          <Prop name="Priority">
            <PriorityPicker value={item.priority} disabled={!canEdit} onChange={(v) => save({ priority: v })} />
          </Prop>
          <Prop name="Cluster">
            <Dropdown label="Cluster" value={item.cluster_id ?? ""} options={clusterOptions} disabled={!canEdit} onChange={(v) => save({ cluster_id: v || null })} />
            {item.cluster_id ? (
              <button type="button" className="aw-text-link shrink-0 text-[12px]" onClick={() => onCluster(item.cluster_id!)}>
                Open
              </button>
            ) : null}
          </Prop>
          <Prop name="Waits on">
            <Dropdown label="Waits on" value={item.waits_on ?? ""} options={waitsOptions} disabled={!canEdit} onChange={(v) => save({ waits_on: v || null })} />
          </Prop>
          <Prop name="Labels">
            <span className="flex flex-wrap items-center gap-1">
              {item.labels.map((l) => (
                <span key={l} className="aw-chip">
                  {l}
                  {canEdit ? (
                    <button type="button" className="aw-chip__x" aria-label={`Remove ${l}`} onClick={() => save({ labels: item.labels.filter((x) => x !== l) })}>
                      ×
                    </button>
                  ) : null}
                </span>
              ))}
              {canEdit ? (
                <input
                  className="aw-plan-label-in tw-bare"
                  placeholder="Add label"
                  aria-label="Add label"
                  value={label}
                  maxLength={LABEL_MAX}
                  onChange={(e) => setLabel(e.target.value)}
                  onBlur={addLabel}
                  onKeyDown={(e) => e.key === "Enter" && addLabel()}
                />
              ) : null}
            </span>
          </Prop>
        </div>

        {item.task_status === "blocked" ? (
          <section className="flex flex-col gap-2">
            <h3 className="aw-label">What it waits for</h3>
            <TextArea
              rows={2}
              maxLength={NOTE_MAX}
              value={blocked}
              disabled={!canEdit}
              placeholder="Say what has to happen first"
              onChange={(e) => setBlocked(e.target.value)}
              onBlur={() => blocked !== (item.blocked_note ?? "") && save({ blocked_note: blocked.trim() || null })}
            />
          </section>
        ) : null}

        <ZippiePart item={item} write={write} canEdit={canEdit} onAssign={() => onAssign(item, "zippie")} onApprove={() => onApprove(item)} onSendBack={onSendBack} onOpenDraft={() => onOpenDraft(item)} />

        <Comments sb={sb} item={item} people={people} workspaceId={workspaceId} userId={userId} canEdit={canEdit} />
      </div>
    </SidePanel>
  );
}

function Prop({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="aw-prop">
      <span className="aw-prop__name">{name}</span>
      <span className="aw-prop__value flex-1">{children}</span>
    </div>
  );
}

/** What Zippie is doing with the piece, and the one next step: start it, approve it, or send it back with a note. */
function ZippiePart({
  item,
  write,
  canEdit,
  onAssign,
  onApprove,
  onSendBack,
  onOpenDraft,
}: {
  item: PlanItem;
  write: WriteState;
  canEdit: boolean;
  onAssign: () => void;
  onApprove: () => void;
  onSendBack: (item: PlanItem, briefId: string, note: string) => Promise<void>;
  onOpenDraft: () => void;
}) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const briefId = write.kind === "publish" ? write.briefId : null;
  const hasDraft = write.kind === "publish" || write.kind === "view";

  const send = async () => {
    if (!briefId || !note.trim()) return;
    setSending(true);
    try {
      await onSendBack(item, briefId, note.trim());
      setNote("");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="aw-plan-zippie">
      <div className="flex items-center gap-2">
        <Zippie size={ZIPPIE_SIZE} mood={write.kind === "busy" ? "thinking" : "idle"} />
        <h3 className="aw-h4 m-0">Zippie</h3>
        <span className="aw-small ml-auto">{zippieLine(item, write)}</span>
      </div>
      {write.kind === "busy" ? (
        <p className="aw-small flex items-center gap-2">
          <span className="aw-spin" aria-hidden="true" />
          {write.label}
        </p>
      ) : null}
      {write.kind === "retry" ? <ErrorNote error={write.error} /> : null}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          {!item.assigned_zippie && write.kind === "outline" ? (
            <Button variant="primary" size="sm" onClick={onAssign}>
              Assign to Zippie
            </Button>
          ) : null}
          {item.task_status === "review" && hasDraft ? (
            <Button variant="primary" size="sm" onClick={onApprove}>
              Approve
            </Button>
          ) : null}
          {hasDraft ? (
            <Button size="sm" onClick={onOpenDraft}>
              Open draft
            </Button>
          ) : null}
        </div>
      ) : null}
      {canEdit && briefId ? (
        <div className="flex flex-col gap-2">
          <TextArea rows={2} maxLength={NOTE_MAX} placeholder="Tell Zippie what to change" value={note} onChange={(e) => setNote(e.target.value)} />
          <div>
            <Button size="sm" disabled={!note.trim() || sending} onClick={send}>
              {sending ? "Sending" : "Send back to Zippie"}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

const WRITE_LINE: Record<WriteState["kind"], string> = {
  outline: "Not started",
  busy: "Working on it",
  draft: "Outline ready",
  review: "Outline ready",
  publish: "Draft ready",
  view: "Published",
  retry: "Stopped",
};
function zippieLine(item: PlanItem, write: WriteState) {
  if (write.kind === "outline") return item.assigned_zippie ? "Starting" : WRITE_LINE.outline;
  return WRITE_LINE[write.kind];
}

// ─────────────── comments and history ───────────────

function Comments({ sb, item, people, workspaceId, userId, canEdit }: { sb: SupabaseClient; item: PlanItem; people: People; workspaceId: string; userId: string; canEdit: boolean }) {
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [history, setHistory] = useState<Activity[]>([]);
  const [body, setBody] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([listComments(sb, item.id), listActivity(sb, item.id)]);
      setComments(c);
      setHistory(a);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [sb, item.id]);
  // The history grows with each saved change, so read it again when the piece's rev moves.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the comments and history; state is set after they load
    load();
  }, [load, item.rev]);

  const post = async () => {
    const text = body.trim();
    if (!text) return;
    const m = mentionsIn(text, people.list);
    try {
      const c = await addComment(sb, { workspaceId, itemId: item.id, userId, body: text, mentions: m.ids, zippie: m.zippie });
      setComments((cs) => [...(cs ?? []), c]);
      setBody("");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const remove = async (id: string) => {
    try {
      await deleteComment(sb, id);
      setComments((cs) => (cs ?? []).filter((c) => c.id !== id));
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  return (
    <>
      <section className="flex flex-col gap-3">
        <h3 className="aw-label">Comments</h3>
        {error ? <ErrorNote error={error} onRetry={load} /> : null}
        {(comments ?? []).map((c) => (
          <div key={c.id} className="aw-plan-cmt">
            <Avatar id={c.by_zippie ? "zippie" : (c.author_id ?? "")} people={people} size="sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center gap-2 text-[12px]">
                <span className="font-medium text-ink">{c.by_zippie ? "Zippie" : people.name(c.author_id)}</span>
                <span className="text-faint">{ago(c.created_at, now)}</span>
                {c.author_id === userId ? (
                  <IconButton size="xs" label="Delete comment" className="ml-auto" onClick={() => remove(c.id)}>
                    ×
                  </IconButton>
                ) : null}
              </span>
              <p className="aw-plan-cmt__body">{c.body}</p>
            </div>
          </div>
        ))}
        {comments && !comments.length ? <p className="aw-small">No comments yet. Type @ and a name to ask a teammate, or @zippie.</p> : null}
        {canEdit ? (
          <div className="aw-composer">
            <textarea
              className="aw-composer__input tw-bare"
              rows={1}
              maxLength={COMMENT_MAX}
              placeholder="Add a comment"
              aria-label="Add a comment"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  post();
                }
              }}
            />
            <IconButton label="Send comment" size="sm" className="aw-composer__send" disabled={!body.trim()} onClick={post}>
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </IconButton>
          </div>
        ) : null}
      </section>
      {history.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="aw-label">History</h3>
          <ol className="aw-plan-history">
            {history.map((a) => (
              <li key={a.id}>
                <span>{activityText(a, people.name)}</span>
                <span className="text-faint">{ago(a.at, now)}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
