"use client";

// What a planned piece knows before it's written: its searches beside the cluster's, how hard it is, the page to
// update and the notes for the writer.

import { webAddress } from "@/lib/pieceDetails";
import { difficultyWord, volumePeers, type PlanPiece } from "@/lib/planView";
import { Cover } from "./Cover";
import { coverItem } from "./parts";

/** The tallest bar, in pixels, and the shortest, so a small number can still be seen. */
const BAR_MAX = 80;
const BAR_MIN = 4;
/** The gauge is half a ring of this radius. */
const GAUGE_LENGTH = 36 * Math.PI;
const PERCENT = 100;

const count = (n: number) => n.toLocaleString("en-US");

function Searches({ piece, pieces }: { piece: PlanPiece; pieces: PlanPiece[] }) {
  const peers = volumePeers(piece, pieces);
  const top = Math.max(1, ...peers.map((p) => p.volume!));
  return (
    <section className="aw-frame aw-piece-tile min-h-42">
      <h2 className="text-ui text-muted">Monthly searches</h2>
      {peers.length ? (
        <ul className="aw-piece-bars">
          {peers.map((p) => (
            <li key={p.id} className={`aw-piece-bars__one ${p.id === piece.id ? "is-own" : ""}`} title={p.keyword}>
              <span className="sr-only">{p.keyword}: </span>
              <span>{count(p.volume!)}</span>
              <i style={{ height: Math.max(BAR_MIN, (p.volume! / top) * BAR_MAX) }} aria-hidden="true" />
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-auto text-muted">No data yet</p>
      )}
    </section>
  );
}

function Difficulty({ value }: { value: number | null }) {
  return (
    <section className="aw-frame aw-piece-tile min-h-42">
      <h2 className="text-ui text-muted">Difficulty</h2>
      {value === null ? (
        <p className="m-auto text-muted">No data yet</p>
      ) : (
        <div className="flex flex-col items-center">
          <svg className="aw-piece-gauge" viewBox="0 0 88 48" aria-hidden="true">
            <path d="M8 44a36 36 0 0 1 72 0" />
            <path className="aw-piece-gauge__on" d="M8 44a36 36 0 0 1 72 0" strokeDasharray={`${(value / PERCENT) * GAUGE_LENGTH} ${2 * GAUGE_LENGTH}`} />
          </svg>
          <span className="aw-num -mt-8 text-title text-ink">{value}</span>
          <span className="text-note text-muted">{difficultyWord(value)}</span>
        </div>
      )}
    </section>
  );
}

function PageToUpdate({ piece, address }: { piece: PlanPiece; address: string }) {
  const link = webAddress(address);
  return (
    <section className="aw-frame flex items-center overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3">
        <h2 className="font-medium text-ink">Page to update</h2>
        {link ? (
          <a className="truncate text-note text-muted hover:text-ink hover:underline" href={link} target="_blank" rel="noopener noreferrer">
            {address}
          </a>
        ) : (
          <span className="truncate text-note text-muted">{address}</span>
        )}
      </div>
      <Cover item={coverItem(piece)} image={piece.image} size="mark" />
    </section>
  );
}

export function PieceBrief({ piece, pieces }: { piece: PlanPiece; pieces: PlanPiece[] }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Searches piece={piece} pieces={pieces} />
        <Difficulty value={piece.difficulty} />
      </div>
      {piece.current_url ? <PageToUpdate piece={piece} address={piece.current_url} /> : null}
    </>
  );
}
