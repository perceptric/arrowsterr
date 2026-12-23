"use client";

// A piece's picture: its featured image, or else a hairline drawing tinted by its cluster.

import { useState } from "react";
import { clusterTone, coverFor, COVERS } from "@/lib/covers";

type CoverSize = "row" | "thumb" | "day" | "card" | "mark" | "page" | "pick";

/** The part of the 240 by 100 drawing each size shows. */
const VIEW_BOXES: Record<CoverSize, string> = { row: "92 22 56 56", thumb: "92 22 56 56", day: "48 20 144 60", card: "48 20 144 60", mark: "24 10 192 80", page: "0 0 240 100", pick: "24 10 192 80" };

export function Cover({ item, image, size }: { item: { id: string; cover: number | null; cluster_id: string | null }; image: string | null; size: CoverSize }) {
  // The address that failed to load, so a new one gets its own try.
  const [broken, setBroken] = useState<string | null>(null);
  const tone = clusterTone(item.cluster_id);
  const box = `aw-cover aw-cover--${size}${tone ? ` aw-tone--${tone}` : ""}`;

  if (image && image !== broken)
    return (
      <span className={box}>
        {/* eslint-disable-next-line @next/next/no-img-element -- featured images come from any site */}
        <img className="aw-cover__img" src={image} alt="" loading="lazy" onError={() => setBroken(image)} />
      </span>
    );

  const art = COVERS[coverFor(item.id, item.cover)];
  return (
    <span className={box}>
      <svg className="aw-cover__art" viewBox={VIEW_BOXES[size]} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <path className="aw-cover__lines" d={art.lines} vectorEffect="non-scaling-stroke" />
        <path className="aw-cover__accent" d={art.accent} vectorEffect="non-scaling-stroke" />
      </svg>
    </span>
  );
}
