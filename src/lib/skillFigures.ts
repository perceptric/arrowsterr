// Which moving picture each of Zippie's skills gets. Most are Hairline's own figures (@lucasmarkes/hairline); the
// sheet, chain, flags, stamp, mark and Visitors ones are ours (src/lib/hairline), and Zippie is himself in 3D (src/lib/zippie3d). A new system skill needs a line here:
// tests/skillFigures.test.ts checks that each has one.

import type { Skill } from "./skills/format";

/** Hairline's figures, by the name the package exports. */
export const STOCK = [
  "riffle", "terrain", "exploded", "phosphor", "slow", "turntable", "keyboard", "elevator", "phone", "laptop", "terminal", "cabinet", "branches", "vault", "lockers", "padlock", "patch",
  "dish", "router", "loupe", "sieve", "rail", "plug", "query", "drawer", "basket", "plot", "hub", "relay", "settle", "format", "rebuild", "stack",
] as const;
/** Our own. The second line sets up Visitors; the rest are one page of text, each doing what its skill does. */
export const OWN = [
  "mark", "chain", "flags", "stamp",
  "site", "build", "tag", "mail", "visits",
  "write", "lead", "vary", "scan", "repeat", "reorder", "check", "plain", "edit", "ring", "trim", "index", "brief", "columns", "picture", "chart",
  "swap", "talk", "bold", "twin", "arc", "bridge", "heads", "list", "notes", "button", "deal", "steps", "scenes",
] as const;
export type DrawingName = (typeof STOCK)[number] | (typeof OWN)[number];
/** Zippie is a figure too, but in 3D and not a drawing (src/lib/zippie3d). */
export type FigureName = DrawingName | "zippie";

export const SKILL_FIGURES: Record<string, FigureName> = {
  // Technical SEO
  "site-health-check": "laptop",
  "page-audit": "loupe",
  "indexing-check": "drawer",
  "page-speed": "slow",
  "broken-links": "chain",
  "structured-data": "format",
  "image-check": "phosphor",
  canonicals: "stack",
  hreflang: "flags",
  "site-move": "elevator",
  "ai-crawlers": "padlock",
  "llms-txt": "terminal",
  // Internal linking
  "cluster-link-plan": "hub",
  "add-internal-links": "relay",
  "orphan-pages": "settle",
  "link-new-post": "plug",
  "anchor-review": "patch",
  cannibalization: "branches",
  // On-page
  "top-results": "scan",
  "write-outline": "rebuild",
  "write-article": "write",
  "drafts-to-review": "stack",
  "meta-writer": "keyboard",
  "faq-builder": "query",
  "content-refresh": "turntable",
  "answer-first": "lead",
  "content-brief": "riffle",
  // AI visibility
  "ai-visibility-review": "dish",
  "competitor-teardown": "vault",
  "prompt-finder": "basket",
  "source-outreach": "router",
  "community-replies": "phone",
  // Research and reports
  "content-gaps": "sieve",
  "cluster-review": "terrain",
  "rank-drop": "plot",
  "monthly-report": "chart",
  // Writing
  "writer-persona": "rail",
  humanize: "vary",
  "anti-ai-review": "scan",
  "pattern-check": "repeat",
  "fix-structure": "reorder",
  "claim-check": "check",
  "fact-safety": "lockers",
  "house-lint": "format",
  "plain-language": "plain",
  "brand-review": "stamp",
  copyedit: "edit",
  proofread: "ring",
  "cut-to-length": "trim",
  "style-sheet": "index",
  headlines: "keyboard",
  introductions: "lead",
  endings: "elevator",
  subheadings: "heads",
  transitions: "bridge",
  "calls-to-action": "button",
  "scannable-layout": "list",
  "reader-questions": "notes",
  counterarguments: "swap",
  "repetition-check": "repeat",
  "summary-writer": "brief",
  "visual-planning": "picture",
  // Writing style
  "style-guide": "index",
  "style-match": "twin",
  "tone-shift": "slow",
  "audience-rewrite": "turntable",
  "ap-style": "columns",
  "chicago-style": "cabinet",
  "regional-english": "flags",
  "conversational-style": "talk",
  "confident-style": "bold",
  "active-voice": "swap",
  "sentence-rhythm": "vary",
  "concise-style": "plain",
  "concrete-detail": "edit",
  "storytelling-style": "arc",
  "analogy-builder": "plug",
  "technical-style": "terminal",
  "founder-voice": "write",
  "inclusive-language": "ring",
  // Writing formats
  "business-writing": "brief",
  "press-release": "columns",
  newsletter: "mail",
  "cold-email": "dish",
  "email-sequence": "steps",
  "linkedin-post": "phone",
  "x-thread": "relay",
  "content-repurpose": "deal",
  "landing-page-copy": "build",
  "product-description": "basket",
  "case-study": "chart",
  "ad-copy": "stack",
  "video-script": "scenes",
  "opinion-piece": "stamp",
  "interview-article": "talk",
  "help-article": "check",
  "release-notes": "exploded",
  "interface-copy": "laptop",
  // Helpers
  "create-a-skill": "zippie",
  "add-to-knowledge": "cabinet",
};

/** A skill's figure. One you made yourself, or a copy, keeps the figure of the skill it's named after, else it's Zippie. */
export const figureOf = (s: Pick<Skill, "slug">): FigureName => SKILL_FIGURES[s.slug.replace(/-copy$/, "")] ?? "zippie";
