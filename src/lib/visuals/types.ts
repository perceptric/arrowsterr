// The shapes the visual agent tools pass around. Types only.
import type { DrawnKind } from "../imageTemplates.ts";
import type { PartLevel } from "./parts.ts";

export type VisualKind = "screenshot" | Exclude<DrawnKind, "featured">;
/**
 * A section of the article: the intro (level 0) or one H2, H3 or H4 and what follows it. parents are the texts of the
 * headings it sits under, outermost first (an H4's H2, then its H3), so the same H3 under each tool ("Overview",
 * "Pricing") is told apart.
 */
export type PartRef = { id: string; level: PartLevel; text: string; index: number; parents: string[] };
/** An image already in the article: where it points, its alt text and its caption (empty when missing). */
export type SeenImage = { src: string; alt: string; caption: string };
export type Part = PartRef & { start: number; end: number; words: number; links: string[]; visuals: string[]; seen: SeenImage[]; body: string };
export type Where = { at: "top" } | { at: "after"; words: string } | { at: "end" };
export type Visual = { id: string; kind: VisualKind; src: string; width: number; height: number; url?: string };
export type Placement = { visual: Visual; part: PartRef; where: Where; alt: string; caption: string };
export type VisualNote = { part: PartRef; text: string };
