"use client";

// One piece of the Content plan as a page, the way Notion shows one (docs/content-plan-rebuild.md, section 3): its icon
// and title, its properties, its comments, then the text. Nothing sits in a box. Its one primary button is the piece's
// next step, and the rest is in the menu beside it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { friendly } from "@/lib/errors";
import { assigneeKey, ZIPPIE } from "@/lib/contentPlan";
import type { PieceChange } from "@/lib/contentPlanDb";
import { pieceHref } from "@/lib/contentRoutes";
import type { Site } from "@/lib/db";
import { webAddress } from "@/lib/pieceDetails";
import { clusterTone, dayLabel, difficultyWord, type PlanPiece } from "@/lib/planView";
import type { RunAuth } from "@/lib/runner";
import { figureOf, type FigureName } from "@/lib/skillFigures";
import type { View } from "@/lib/view";
import { EmptyNote, Figure } from "../Figure";
import { DateField, Dropdown } from "../Pickers";
import { NavIcon } from "../NavIcon";
import { Button, ErrorNote, Prop, Thinking, toast } from "../ui";
import { OutlineView } from "../writer/OutlineView";
import { useZippieMaybe, useZippieRecord } from "../zippie/ZippieContext";
import { MoreMenu, type MoreItem } from "./MoreMenu";
import { OwnAiWizard } from "./OwnAiWizard";
import { KeptBox, UnsavedText } from "./KeptBox";
import { Avatar, OwnerMark, PieceStatus, PlanIcon } from "./parts";
import { PieceArticle } from "./PieceArticle";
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
  const [toolsAt, setToolsAt] = useState<HTMLElement | null>(null);
  const [countAt, setCountAt] = useState<HTMLElement | null>(null);
  const [articleOpen, setArticleOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [ownAi, setOwnAi] = useState(false);
  /** "Add live link" was pressed, here or on the plan: More properties opens at the link's field. */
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- done, so the next press opens More properties again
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
  const headline = brief?.brief?.h1 || data.titleOf(p);
  useZippieRecord(article ? { id: article.id, kind: "draft", item: p.id, title: headline } : brief ? { id: brief.id, kind: "outline", item: p.id, title: headline } : { id: p.id, kind: "piece", item: p.id, title: headline });

  const save = (change: PieceChange) => void data.save(p, change);
  // Nothing is written yet and no teammate has it, so Zippie can: his skills take the place of the Write button.
  const forZippie = canEdit && !data.noWriter && p.shown !== "published" && p.write.kind === "outline" && !p.assignee_id;
  const skills = useSkills(p, notes.leave, data.reload);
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

  const copyLink = () => {
    navigator.clipboard.writeText(window.location.origin + pieceHref(p.id)).then(
      () => toast("Link copied"),
      () => toast("The link couldn't be copied.", "error"),
    );
  };
  const menu: MoreItem[] = [{ label: "Copy link", icon: "chain", run: copyLink }];
  if (canEdit && skills && !forZippie && !zippieWrites && p.shown !== "published") menu.unshift({ label: SKILLS.research.label, icon: SKILLS.research.icon, disabled: skills.busy, run: () => skills.run("research") });
  if (canEdit && !data.noWriter && article && draft?.status === "ready" && brief && p.write.kind === "publish") menu.unshift({ label: "Write again", icon: "pen", run: () => void data.writeAgain(p, brief.id, brief.status === "ready") });
  if (canEdit)
    menu.push({
      label: "Delete piece",
      icon: "bin",
      danger: true,
      run: () => {
        void data.remove([p.id]);
        onBack();
      },
    });

  const planned = !article && !zippieWrites && !stopped && !outlineId && p.shown !== "ready" && p.shown !== "published" && !writtenByHand(p);
  const unsaved = notes.state !== "saved";
  const writersNotes = canEdit ? (
    <KeptBox label="Notes for the writer" kept={notes} noun="notes" canEdit placeholder="What to cover, what to leave out, who it's for" />
  ) : (
    <ReadNotes text={notes.saved} />
  );
  return (
    <div className="aw-piece">
      <div className="flex min-h-[34px] flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <button type="button" className="aw-page-title__group flex items-center gap-1 hover:text-ink" onClick={onBack}>
          <PlanIcon name="back" />
          Content plan
        </button>
        <span className="ml-auto flex items-center gap-1.5">
          <span ref={setToolsAt} className="aw-piece-tools" />
          {forZippie && skills && !planned ? (
            <Button variant="primary" disabled={skills.busy} onClick={() => skills.run("draft")}>
              {SKILLS.draft.label}
            </Button>
          ) : p.next && !outlineId && !(forZippie && skills && planned) ? (
            <Button variant="primary" disabled={p.next.id === "publish" && Boolean(article) && !articleOpen} onClick={act}>
              {p.next.label}
            </Button>
          ) : null}
          <MoreMenu items={menu} />
        </span>
      </div>
      <header className="aw-piece-head">
        <NavIcon name="doc" />
        <h1 ref={setTitleAt} tabIndex={-1} className="text-display text-ink outline-none [overflow-wrap:anywhere]">
          {articleOpen ? null : headline}
        </h1>
      </header>
      <div>
        <Properties piece={p} data={data} canEdit={canEdit} onSave={save} />
        <div ref={details} tabIndex={-1} className="scroll-mt-20 outline-none">
          <PieceDetails
            piece={p}
            data={data}
            view={view}
            canEdit={canEdit}
            // Notes that didn't save are never out of sight.
            open={linking || unsaved}
            extra={
              <>
                {article ? <dl ref={setFactsAt} className="aw-piece-fields" /> : null}
                {notes.saved || unsaved ? writersNotes : null}
              </>
            }
          />
        </div>
      </div>
      <Comments sb={sb} item={p} people={data.people} workspaceId={auth.workspaceId} userId={userId} canEdit={canEdit} />
      <div ref={setCountAt} className="aw-piece-rule" />
      {p.needs && !stopped ? (
        <p className="aw-callout aw-callout--warn">
          <span className="font-medium">Needs attention: </span>
          {p.needs}
        </p>
      ) : null}
      {error ? <ErrorNote error={error} onRetry={load} /> : null}
      {waits && p.shown !== "planned" ? <Thinking text="Opening the piece" /> : null}
      {article && draft?.status === "ready" && brief?.status === "failed" ? <ErrorNote error={`Zippie couldn't write this again, so the article is as it was. ${friendly(brief.error).message}`} /> : null}
      {written && (zippieWrites || stopped) ? <PieceWriting piece={p} brief={brief} draft={draft} /> : null}
      {planned && canEdit && !data.noWriter ? (
        <div role="group" aria-label="Start with" className="grid gap-3 sm:grid-cols-2">
          <StartPanel figure="plug" title="Write and publish from your AI" text="Write it in Claude, ChatGPT or Cursor, then send it to Drafts or your site." onStart={() => setOwnAi(true)} />
          {forZippie && skills
            ? (["research", "outline", "draft"] as const).map((id) => (
                <StartPanel key={id} figure={figureOf({ slug: SKILLS[id].skill })} title={SKILLS[id].label} text={SKILLS[id].about} disabled={skills.busy} onStart={() => skills.run(id)} />
              ))
            : null}
        </div>
      ) : null}
      {ownAi ? <OwnAiWizard auth={auth} brandId={view.brand.id} brand={view.brand.name} piece={{ keyword: p.keyword, title: headline }} onClose={() => setOwnAi(false)} /> : null}
      {p.shown === "published" ? <PieceResults piece={p} view={view} canEdit={canEdit} /> : null}
      {outlineId ? <OutlineView key={outlineId} frame="piece" toolsAt={toolsAt} sb={sb} auth={auth} id={outlineId} canEdit={canEdit} domain={site.domain} onBack={onBack} onDraft={() => void data.reload()} /> : null}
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
          toolsAt={toolsAt}
          countAt={countAt}
          publishing={publishing}
          onPublishing={onPublishing}
        />
      ) : null}
      {written && !article && writtenByHand(p) && !canEdit ? <p className="text-muted">Nothing is written yet.</p> : null}
      {written && !article && p.shown === "ready" && !outlineId ? <p className="text-muted">There&apos;s no article here. Add its live link once it&apos;s on your site.</p> : null}
    </div>
  );
}

/** One way to start the piece, as a card: its picture, which moves while it's pointed at, its name and what you get. */
function StartPanel({ figure, title, text, disabled = false, onStart }: { figure: FigureName; title: string; text: string; disabled?: boolean; onStart: () => void }) {
  const [on, setOn] = useState(false);
  return (
    <div className={`zp-skill ${disabled ? "opacity-50" : ""}`} onPointerEnter={() => setOn(true)} onPointerLeave={() => setOn(false)} onFocus={() => setOn(true)} onBlur={() => setOn(false)}>
      <div className="zp-skill__art aw-fig-panel">
        <Figure name={figure} play={on && !disabled} />
      </div>
      <h2 className="zp-skill__title">
        <button type="button" disabled={disabled} onClick={onStart}>
          {title}
        </button>
      </h2>
      <p className="zp-skill__text">{text}</p>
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

/** What Zippie can do for the piece, each a skill he runs in the chat beside it. */
const SKILLS = {
  research: { label: "Research top 10 results", icon: "search", ask: "Research the top 10 results for", about: "See what ranks on Google for this search, and what those pages leave out.", skill: "top-results" },
  outline: { label: "Write outline", icon: "list", ask: "Write the outline for", about: "Get headings built from real searches, ready for you to edit.", skill: "write-outline" },
  draft: { label: "Write draft", icon: "pen", ask: "Write the draft for", about: "Get the full article in your brand's voice, with its facts checked.", skill: "write-article" },
};

/** Runs a skill on the piece. `ready` saves the notes first, since he reads them. Null where there's no Zippie. */
function useSkills(p: PlanPiece, ready: () => Promise<boolean>, onDone: () => Promise<boolean>) {
  const z = useZippieMaybe();
  const busy = z?.busy ?? false;
  const ran = useRef(false);
  // The writer has started by the time Zippie answers, so the page shows it without waiting for the next poll.
  useEffect(() => {
    if (busy || !ran.current) return;
    ran.current = false;
    void onDone();
  }, [busy, onDone]);
  if (!z) return null;
  const start = async ({ ask, skill }: (typeof SKILLS)["draft"]) => {
    if (!(await ready())) return;
    ran.current = true;
    await z.send(`${ask} "${p.keyword}"`, `system:${skill}`);
  };
  return { busy, run: (id: keyof typeof SKILLS) => void start(SKILLS[id]) };
}

/** What the piece is and who has it, a line each. The rest are under More properties (PieceDetails.tsx). */
function Properties({ piece: p, data, canEdit, onSave }: { piece: PlanPiece; data: PlanData; canEdit: boolean; onSave: (change: PieceChange) => void }) {
  const { people, clusters, today } = data;
  const owner = assigneeKey(p);
  const live = p.shown === "published" ? webAddress(p.url) : null;
  const update = webAddress(p.current_url);
  const cluster = clusters.find((c) => c.id === p.cluster_id);
  const owners = [{ id: "", label: "Nobody" }, { id: ZIPPIE, label: "Zippie" }, ...people.list.map((m) => ({ id: m.id, label: m.name }))];
  const tone = `aw-tone--${clusterTone(p.cluster_id ?? null)}`;
  return (
    <div role="group" aria-label="Properties" className="aw-piece-fields">
      <Prop name="Status" icon="status">
        <span className="aw-piece-value flex items-center gap-3">
          <PieceStatus piece={p} />
          {live ? (
            <a className="aw-text-link" href={live} target="_blank" rel="noopener noreferrer">
              View post ↗
            </a>
          ) : null}
        </span>
      </Prop>
      <Prop name="Owner" icon="user">
        {canEdit ? (
          // Zippie finishes what he's writing, so nobody takes it from him halfway.
          <Dropdown
            label="Owner"
            before={owner ? <Avatar id={owner} people={people} /> : undefined}
            value={owner}
            options={owners}
            disabled={p.write.kind === "busy"}
            onChange={(id) => onSave({ assigned_zippie: id === ZIPPIE, assignee_id: id && id !== ZIPPIE ? id : null })}
          />
        ) : (
          <span className="aw-piece-value flex items-center gap-1.5">
            <OwnerMark piece={p} people={people} />
            {owner ? people.name(p.assigned_zippie ? null : p.assignee_id) : "Nobody"}
          </span>
        )}
      </Prop>
      <Prop name="Due date" icon="calendar">
        {canEdit && p.shown !== "published" ? (
          <DateField label="Due date" placeholder="Pick a date" value={p.due_date ?? ""} onChange={(due_date) => onSave({ due_date })} />
        ) : (
          <span className="aw-piece-value">{p.due_date ? dayLabel(p.due_date, today) : "No date"}</span>
        )}
      </Prop>
      <Prop name="Searches" icon="trend">
        <span className="aw-piece-value">
          {p.volume === null ? "No data yet" : `${p.volume.toLocaleString("en-US")} a month`}
          <span className="text-muted">{` for “${p.keyword}”`}</span>
          {p.difficulty === null ? null : <span className="text-muted">{` · ${difficultyWord(p.difficulty)} to rank for (${p.difficulty})`}</span>}
        </span>
      </Prop>
      {p.shown === "planned" && p.current_url ? (
        // Zippie rewrites this page instead of adding one, so it's never folded away.
        <Prop name="Page to update" icon="globe">
          <span className="aw-piece-value truncate">
            {update ? (
              <a className="aw-text-link" href={update} target="_blank" rel="noopener noreferrer">
                {p.current_url} ↗
              </a>
            ) : (
              p.current_url
            )}
          </span>
        </Prop>
      ) : null}
      <Prop name="Cluster" icon="layers">
        {canEdit ? (
          <Dropdown
            label="Cluster"
            before={cluster ? <i className={`aw-piece-dot ${tone}`} aria-hidden="true" /> : undefined}
            value={cluster?.id ?? ""}
            options={[{ id: "", label: "No cluster" }, ...clusters.map((c) => ({ id: c.id, label: c.name }))]}
            onChange={(id) => onSave({ cluster_id: id || null })}
          />
        ) : (
          <span className="aw-piece-value flex items-center gap-1.5">
            {cluster ? <i className={`aw-piece-dot ${tone}`} aria-hidden="true" /> : null}
            {cluster?.name ?? "No cluster"}
          </span>
        )}
      </Prop>
    </div>
  );
}
