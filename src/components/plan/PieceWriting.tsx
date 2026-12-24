"use client";

// Zippie writing a piece: the line that says where he is, a bar for each part, and the outline filling in.

import type { PlanPiece } from "@/lib/planView";
import { writingLine } from "@/lib/piece";
import type { FullBrief, FullDraft } from "@/lib/writerLibrary";
import { Zippie } from "../Zippie";
import { Sections } from "./parts";

const ZIPPIE_SIZE = 44;
/** The part every article opens with, and the writer's name for its last one (FAQ in writerDraft.ts). */
const INTRO = "Intro";
const FAQ = "Frequently asked questions";
/** How wide each line of a written part is drawn, in percent. The part being written has two, the second one moving. */
const WRITTEN = [100, 96, 58];
const BEING_WRITTEN = [100, 42];

/** The step the writer is on, in the words writingLine reads. */
function stepNow(p: PlanPiece, brief: FullBrief | null, draft: FullDraft | null): string {
  if (draft?.status === "generating") return draft.step;
  if (draft?.status === "ready") return draft.doc_id ? "visuals" : "save";
  if (brief?.status === "generating") return brief.step === "research" ? "research" : "outline";
  // The plan has just sent the piece off, or knows of a step that hasn't been read here yet.
  return p.write.kind === "busy" && p.write.label === "Researching" ? "research" : "starting";
}

export function PieceWriting({ piece, brief, draft }: { piece: PlanPiece; brief: FullBrief | null; draft: FullDraft | null }) {
  const stopped = piece.write.kind === "retry";
  const outline = brief?.brief;
  const heads = outline ? [INTRO, ...outline.outline.map((part) => part.h2), ...(outline.faqs?.length ? [FAQ] : [])] : [];
  const sections = draft && draft.status !== "ready" ? (draft.sections ?? []) : [];
  const step = stepNow(piece, brief, draft);
  const { line, at, total } = writingLine("Zippie", heads, sections, step);
  const drafting = stopped || step === "sections";
  const written = drafting ? at : draft ? total : 0;
  const filling = heads.length > 0 && draft !== null && draft.status !== "ready";
  return (
    <>
      <div className="flex items-center gap-3">
        <Zippie size={ZIPPIE_SIZE} mood={stopped ? "idle" : "thinking"} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p role="status" className={`text-read font-medium ${stopped ? "text-neg" : "text-ink"}`}>
            {stopped ? (piece.needs ?? "Zippie got stuck here.") : line}
          </p>
          {filling ? <Sections total={total} done={written} stopped={stopped} className="p-0" /> : null}
        </div>
      </div>
      {filling ? (
        <ol className="flex flex-col gap-5">
          {heads.map((head, i) => {
            const now = !stopped && drafting && i === written;
            const bars = i < written ? WRITTEN : now ? BEING_WRITTEN : [];
            return (
              <li key={`${i}:${head}`} className="flex flex-col gap-2.5">
                <h2 className={`text-head [overflow-wrap:anywhere] ${bars.length ? "text-ink" : "text-muted"}`}>
                  {head}
                  <span className="sr-only">{i < written ? ", written" : now ? ", being written" : ", not written yet"}</span>
                </h2>
                {bars.map((width, n) => (
                  <i key={n} className={`aw-piece-line ${now && n === bars.length - 1 ? "is-now" : ""}`} style={{ width: `${width}%` }} aria-hidden="true" />
                ))}
              </li>
            );
          })}
        </ol>
      ) : null}
    </>
  );
}
