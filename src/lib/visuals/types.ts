// The shapes the visual agent tools pass around. Types only.
import type { DrawnKind } from "../imageTemplates.ts";

export type VisualKind = "screenshot" | Exclude<DrawnKind, "featured">;
/** A section of the article: the intro (level 0) or one H2, H3 or H4 and what follows it. */
export type PartRef = { id: string; level: 0 | 2 | 3 | 4; text: string; index: number };
export type Part = PartRef & { start: number; end: number; words: number; links: string[]; visuals: string[]; body: string };
export type Where = { at: "top" } | { at: "after"; words: string } | { at: "end" };
export type Visual = { id: string; kind: VisualKind; src: string; width: number; height: number; url?: string };
export type Placement = { visual: Visual; part: PartRef; where: Where; alt: string; caption: string };
export type VisualNote = { part: PartRef; text: string };
