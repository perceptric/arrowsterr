"use client";

// One piece of the Content plan as a page (docs/content-plan-rebuild.md, section 3): its cover, title, properties and
// comments, then what its status needs. Its one primary button is the piece's next step.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { assigneeKey, ZIPPIE } from "@/lib/contentPlan";
import type { PieceChange } from "@/lib/contentPlanDb";
import { clusterTone, coverFor, COVERS } from "@/lib/covers";
import type { Site } from "@/lib/db";
import { webAddress } from "@/lib/pieceDetails";
import { dayLabel, type PlanPiece } from "@/lib/planView";
import type { RunAuth } from "@/lib/runner";
import type { View } from "@/lib/view";
import { EmptyNote } from "../Figure";
import { DateField, Dropdown } from "../Pickers";
import { Button, ErrorNote, IconButton, Thinking } from "../ui";
import { OutlineView } from "../writer/OutlineView";
import { useZippieRecord } from "../zippie/ZippieContext";
import { Cover } from "./Cover";
import { KeptBox, UnsavedText } from "./KeptBox";
import { Avatar, coverItem, OwnerMark, PlanIcon, StatusPill, Volume } from "./parts";
import { PieceArticle } from "./PieceArticle";
import { PieceBrief } from "./PieceBrief";
import { PieceDetails } from "./PieceDetails";
import { Comments } from "./PiecePanel";
import { PieceResults } from "./PieceResults";
import { PieceWriting } from "./PieceWriting";
import { useKeptText } from "./useKeptText";
import { usePieceArticle, writtenByHand } from "./usePieceArticle";
import type { PlanData } from "./usePlanData";

/** The name of the live link's field in PieceDetails. */
const LIVE_LINK = "Live link";
const notesKey = (id: string) => `plan:piece:${id}:notes`;

type Shared = { sb: SupabaseClient; auth: RunAuth; site: Site; data: PlanData; view: View; userId: string | null; canEdit: boolean; onBack: () => void; detailsOpen?: boolean };

/** `id` comes from the address, so the piece may be gone, or never have been on this brand's plan. */
export function PiecePage({ id, ...rest }: Shared & { id: string }) {
  const piece = rest.data.pieces?.find((p) => p.id === id);
  const [seen, setSeen] = useState(false);
  if (piece && !seen) setSeen(true);
  if (piece) return <Piece piece={piece} {...rest} />;
  return <NoPiece id={id} deleted={seen} data={rest.data} onBack={rest.onBack} />;
}

/** The plan has no such piece. One added a moment ago may not be in the last read, so it reads again before it says so. */
function NoPiece({ id, deleted, data, onBack }: { id: string; deleted: boolean; data: PlanData; onBack: () => void }) {
  const [checked, setChecked] = useState<"no" | "yes" | "failed">(deleted ? "yes" : "no");
  const { reload } = data;
  const check = useCallback(async () => setChecked((await reload()) ? "yes" : "failed"), [reload]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the plan again; state is set after it loads
    if (!deleted) void check();
  }, [deleted, check]);
  const back = (
    <Button size="sm" onClick={onBack}>
      Open Content plan
    </Button>
  );
  if (checked === "no") return <Thinking text="Opening the piece" />;
  if (checked === "failed")
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorNote
          error="This page couldn't load."
          onRetry={() => {
            setChecked("no");
            void check();
          }}
        />
        {back}
      </div>
    );
  return (
    <>
      <EmptyNote figure="lockers" action={back}>
        {deleted ? "This piece was deleted." : "This piece isn't on this brand's plan."}
      </EmptyNote>
      <UnsavedText textKey={notesKey(id)} label="Your unsaved notes" />
    </>
  );
}

function Piece({ piece: p, sb, auth, site, data, view, userId, canEdit, onBack, detailsOpen = false }: Shared & { piece: PlanPiece }) {
  const [titleAt, setTitleAt] = useState<HTMLElement | null>(null);
  const [factsAt, setFactsAt] = useState<HTMLElement | null>(null);
  const [articleOpen, setArticleOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  /** "Add live link" was pressed, here or on the plan: Details opens at the link's field. */
  const [linking, setLinking] = useState(detailsOpen);
  const heading = titleAt;
  const details = useRef<HTMLDivElement>(null);

  // The plan may have been scrolled far down, and what opened this page is out of sight.
  useEffect(() => {
    if (detailsOpen) return;
    window.scrollTo(0, 0);
    heading?.focus({ preventScroll: true });
  }, [heading, detailsOpen]);
  useEffect(() => {
    if (!linking) return;
    const field = details.current?.querySelector<HTMLElement>(`[aria-label="${LIVE_LINK}"]`) ?? details.current;
    field?.scrollIntoView({ block: "center" });
    field?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- done, so the next press opens Details again
    setLinking(false);
  }, [linking]);

  const { written, error, load } = usePieceArticle({ sb, auth, piece: p, canEdit });
  const notes = useKeptText(notesKey(p.id), { text: p.notes ?? null, began: data.began.pieces.get(p.id) ?? 0 }, (text, from) => data.saveNotes(p, text, from), () => void data.reload());

  const { brief = null, draft = null, doc = null } = written ?? {};
  const zippieWrites = p.write.kind === "busy";
  const stopped = p.write.kind === "retry" && !p.assignee_id;
  // The visual agent works on the finished article, so that stays open meanwhile.
  const article = zippieWrites && draft?.status !== "ready" ? null : doc;
  const outlineId = p.write.kind === "review" || (p.write.kind === "draft" && !p.assignee_id) ? p.write.briefId : null;
  const waits = !written && !error;
  const headline = brief?.brief?.h1 || p.keyword;
  useZippieRecord(article ? { id: article.id, kind: "draft", item: p.id, title: headline } : brief ? { id: brief.id, kind: "outline", item: p.id, title: headline } : null);

  const save = (change: PieceChange) => void data.save(p, change);
  const act = () => {
    if (p.next?.id === "link") return setLinking(true);
    // The open editor has the newest words, so it publishes those.
    if (p.next?.id === "publish" && articleOpen) return setPublishing(true);
    void data.act(p, notes.leave);
  };
  const onPublishing = (open: boolean) => {
    setPublishing(open);
    if (!open) void data.reload();
  };

  const planned = !article && !zippieWrites && !stopped && !outlineId && p.shown !== "ready" && p.shown !== "published" && !writtenByHand(p);
  const unsaved = notes.state !== "saved";
  const writersNotes = canEdit ? (
    <KeptBox label="Notes for the writer" kept={notes} noun="notes" canEdit placeholder="What to cover, what to leave out, who it's for" />
  ) : (
    <ReadNotes text={notes.saved} />
  );
  return (
    <div className="aw-piece-wrap">
      <Top piece={p} canEdit={canEdit} onBack={onBack} onCover={(cover) => save({ cover })} />
      <div className="aw-piece">
        <div className="aw-piece-head">
          <span className={`aw-piece-icon aw-tone--${clusterTone(p.cluster_id ?? null)}`}>
            <PlanIcon name={p.cluster_id ? "layers" : "drafts"} />
          </span>
          {p.next && !outlineId ? (
            <Button variant="primary" className="aw-piece-next" disabled={p.next.id === "publish" && Boolean(article) && !articleOpen} onClick={act}>
              {p.next.label}
            </Button>
          ) : null}
        </div>
        <h1 ref={setTitleAt} tabIndex={-1} className="text-display text-ink outline-none [overflow-wrap:anywhere]">
          {articleOpen ? null : article || outlineId ? headline : p.keyword}
        </h1>
        <Properties piece={p} data={data} canEdit={canEdit} onSave={save} />
        <div className="border-b border-rule pb-4">
          <Comments sb={sb} item={p} people={data.people} workspaceId={auth.workspaceId} userId={userId} canEdit={canEdit} />
        </div>
        {p.needs ? (
          <p className="aw-callout aw-callout--warn">
            <span className="font-medium">Needs attention: </span>
            {p.needs}
          </p>
        ) : null}
        {error ? <ErrorNote error={error} onRetry={load} /> : null}
        {waits && p.shown !== "planned" ? <Thinking text="Opening the piece" /> : null}
        {written && (zippieWrites || stopped) ? <PieceWriting piece={p} brief={brief} draft={draft} /> : null}
        {planned ? <PieceBrief piece={p} pieces={data.pieces ?? []} /> : null}
        {planned ? writersNotes : null}
        {p.shown === "published" ? <PieceResults piece={p} view={view} canEdit={canEdit} /> : null}
        {outlineId ? <OutlineView key={outlineId} frame="piece" sb={sb} auth={auth} id={outlineId} canEdit={canEdit} domain={site.domain} onBack={onBack} onDraft={() => void data.reload()} /> : null}
        {article ? (
          <PieceArticle
            key={article.version}
            sb={sb}
            auth={auth}
            site={site}
            brandId={view.brand.id}
            docId={article.id}
            keyword={p.keyword}
            brief={brief}
            canEdit={canEdit}
            onBack={onBack}
            onOpen={setArticleOpen}
            titleAt={titleAt}
            factsAt={factsAt}
            publishing={publishing}
            onPublishing={onPublishing}
          />
        ) : null}
        {written && !article && writtenByHand(p) && !canEdit ? <p className="text-muted">Nothing is written yet.</p> : null}
        {written && !article && p.shown === "ready" && !outlineId ? <p className="text-muted">There&apos;s no article here. Add its live link once it&apos;s on your site.</p> : null}
        <div ref={details} tabIndex={-1} className="scroll-mt-20 outline-none">
          <PieceDetails
            piece={p}
            data={data}
            view={view}
            canEdit={canEdit}
            // Notes that didn't save are never out of sight.
            open={linking || (!planned && unsaved)}
            extra={
              <>
                {article ? <dl ref={setFactsAt} className="flex flex-col gap-1.5" /> : null}
                {!planned && (notes.saved || unsaved) ? writersNotes : null}
              </>
            }
            onDeleted={onBack}
          />
        </div>
      </div>
    </div>
  );
}

function ReadNotes({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="aw-label">Notes for the writer</h2>
      <p className="whitespace-pre-line text-body [overflow-wrap:anywhere]">{text}</p>
    </section>
  );
}

/** The cover, with the way back on it. Change cover opens the drawings under it. A featured image can't be swapped here. */
function Top({ piece: p, canEdit, onBack, onCover }: { piece: PlanPiece; canEdit: boolean; onBack: () => void; onCover: (cover: number) => void }) {
  const [picking, setPicking] = useState(false);
  const canPick = canEdit && !p.image;
  const now = coverFor(p.id, p.cover);
  return (
    <>
      <div className="relative">
        <Cover item={coverItem(p)} image={p.image} size="page" />
        <IconButton label="Back to the plan" className="aw-piece-back" onClick={onBack}>
          <PlanIcon name="back" />
        </IconButton>
        {canPick ? (
          <Button size="sm" className="aw-piece-change" aria-expanded={picking} onClick={() => setPicking((on) => !on)}>
            Change cover
          </Button>
        ) : null}
      </div>
      {canPick && picking ? (
        <div role="group" aria-label="Covers" className="aw-piece-covers">
          {COVERS.map((c, i) => (
            <button key={c.name} type="button" className="aw-piece-covers__one" title={c.name} aria-label={c.name} aria-pressed={i === now} onClick={() => i !== now && onCover(i)}>
              <Cover item={{ ...coverItem(p), cover: i }} image={null} size="pick" />
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** Status, owner, due date, volume, cluster and, once it's live, the way to the post. */
function Properties({ piece: p, data, canEdit, onSave }: { piece: PlanPiece; data: PlanData; canEdit: boolean; onSave: (change: PieceChange) => void }) {
  const { people, clusters, today } = data;
  const owner = assigneeKey(p);
  const live = p.shown === "published" ? webAddress(p.url) : null;
  const cluster = clusters.find((c) => c.id === p.cluster_id);
  const owners = [{ id: "", label: "Nobody" }, { id: ZIPPIE, label: "Zippie" }, ...people.list.map((m) => ({ id: m.id, label: m.name }))];
  return (
    <div role="group" aria-label="Properties" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <StatusPill piece={p} />
      {canEdit ? (
        <span className="flex items-center gap-0.5">
          <Avatar id={owner} people={people} />
          {/* Zippie finishes what he's writing, so nobody takes it from him halfway. */}
          <Dropdown label="Owner" className="aw-dropdown--sm" value={owner} options={owners} disabled={p.write.kind === "busy"} onChange={(id) => onSave({ assigned_zippie: id === ZIPPIE, assignee_id: id && id !== ZIPPIE ? id : null })} />
        </span>
      ) : (
        <span className="flex items-center gap-1.5">
          <OwnerMark piece={p} people={people} />
          {owner ? people.name(p.assigned_zippie ? null : p.assignee_id) : "Nobody"}
        </span>
      )}
      {canEdit && p.shown !== "published" ? (
        <DateField label="Due date" className="aw-dropdown--sm" placeholder="No date" value={p.due_date ?? ""} onChange={(due_date) => onSave({ due_date })} />
      ) : p.due_date ? (
        <span className="aw-plan-meta">
          <PlanIcon name="calendar" />
          <span className="sr-only">Due date: </span>
          {dayLabel(p.due_date, today)}
        </span>
      ) : null}
      <Volume value={p.volume} />
      {canEdit ? (
        <Dropdown
          label="Cluster"
          className={`aw-dropdown--sm aw-piece-cluster aw-tone--${clusterTone(p.cluster_id ?? null)}`}
          value={cluster?.id ?? ""}
          options={[{ id: "", label: "No cluster" }, ...clusters.map((c) => ({ id: c.id, label: c.name }))]}
          onChange={(id) => onSave({ cluster_id: id || null })}
        />
      ) : cluster ? (
        <span className={`aw-piece-cluster aw-tone--${clusterTone(cluster.id)}`}>{cluster.name}</span>
      ) : null}
      {live ? (
        <a className="aw-text-link" href={live} target="_blank" rel="noopener noreferrer">
          View post ↗
        </a>
      ) : null}
    </div>
  );
}
