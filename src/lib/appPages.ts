// The app's pages by address, for Zippie: what he may link to in a reply (ask.ts), which links the chat opens in place
// (Markdown.tsx) and the pages in the / menu (Composer.tsx). Pure, so tests can cover it.

import { CONTENT_SLUGS, SITES_SLUG } from "./contentRoutes.ts";

/** `icon` is a NavIcon name. `holds` tells Zippie, and the / menu, what the page is for. */
export type AppPage = { path: string; name: string; icon: string; holds: string };

export const DRAFTS_PATH = "/drafts";

export const APP_PAGES: AppPage[] = [
  { path: DRAFTS_PATH, name: "Drafts", icon: "doc", holds: "Outlines to review, articles being written and the ones ready to publish" },
  { path: CONTENT_SLUGS.plan, name: "Content plan", icon: "board", holds: "Every piece, planned to published, by day or in a list" },
  { path: SITES_SLUG, name: "Publishing sites", icon: "plug", holds: "The sites finished pieces go live on" },
  { path: "/prompts", name: "Prompts", icon: "prompts", holds: "The questions tracked in each AI, with every answer" },
  { path: "/analytics", name: "Analytics", icon: "trend", holds: "Search Console and Google Analytics numbers, with what to fix first" },
  { path: "/competitors", name: "Competitors", icon: "competitors", holds: "Who AI names beside the brand, and how often" },
  { path: "/sources", name: "Sources", icon: "sources", holds: "The sites and pages AI cites, and whether the brand is named beside them" },
  { path: "/ai-shopping", name: "AI Shopping", icon: "bag", holds: "The products AI suggests to shoppers" },
  { path: "/visitors", name: "Visitor Identification", icon: "eye", holds: "The companies that visit the brand's site and what they read" },
  { path: "/research/keywords", name: "Keyword research", icon: "search", holds: "Searches a month, difficulty and related searches" },
  { path: "/research/domains", name: "Domain research", icon: "globe", holds: "A site's keywords, top pages and traffic" },
  { path: "/research/backlinks", name: "Backlinks", icon: "chain", holds: "The sites that link to a page or a domain" },
  { path: "/research/competitors", name: "Keyword gap", icon: "gap", holds: "What competitors rank for and the brand doesn't" },
  { path: "/skills", name: "Skills", icon: "box", holds: "The playbooks Zippie follows" },
  { path: "/knowledge", name: "Knowledge", icon: "book", holds: "What the team taught Zippie about the business" },
  { path: "/automations", name: "Automations", icon: "zap", holds: "Work Zippie does on a schedule" },
  { path: "/email-reports", name: "Email reports", icon: "report", holds: "PDF reports sent every week or month" },
  { path: "/settings/imports-exports", name: "Imports and exports", icon: "download", holds: "CSV files, past PDF downloads and shared links" },
  { path: "/settings/integrations", name: "Integrations", icon: "swap", holds: "The apps Zippie can use" },
  { path: "/settings/writing", name: "Writing settings", icon: "pen", holds: "How drafts are written, and Autopilot" },
  { path: "/settings/writing-style", name: "Writing style", icon: "lines", holds: "The articles the brand's writing is written like" },
  { path: "/settings/tone-of-voice", name: "Tone of voice", icon: "voice", holds: "How the brand sounds" },
  { path: "/settings/billing", name: "Billing", icon: "card", holds: "The plan, tasks left and invoices" },
];

/** The app's own address, which Zippie may write in full. */
const APP_HOST = "app.arrowsterr.com";
/** The parts of an address a link in a reply may carry. The rest are dropped, since some do things, such as pick a plan. */
const LINK_PARTS = ["item", "cluster", "doc", "show"];

/** Where a link in Zippie's reply leads inside the app, or null when it isn't one of the pages above. */
export function appPath(href: string): string | null {
  if (!URL.canParse(href, `https://${APP_HOST}`)) return null;
  const url = new URL(href, `https://${APP_HOST}`);
  if (url.protocol !== "https:" || url.host !== APP_HOST) return null;
  if (!APP_PAGES.some((p) => p.path.split("?")[0] === url.pathname)) return null;
  const kept = new URLSearchParams([...url.searchParams].filter(([part]) => LINK_PARTS.includes(part)));
  return url.pathname + (kept.size ? `?${kept}` : "");
}

/** The page a link opens, for its icon: the one with the same address, or else the same page without its tab. */
export function appPageOf(path: string): AppPage | null {
  return APP_PAGES.find((p) => p.path === path) ?? APP_PAGES.find((p) => p.path === path.split("?")[0]) ?? null;
}

/** The part of Zippie's instructions on linking. */
export const linkRules = (): string => `Linking to the app:
- When you name a page of the app or a piece on the Content plan, make it a Markdown link, so one click opens it beside this chat: [Prompts](/prompts). Link each one once, where it helps the person take the next step.
- One piece, its outline and its draft share one address, with the item_id a tool gave you: [Best CRM for startups](${CONTENT_SLUGS.plan}?item=ITEM_ID).
- Use only these addresses, never one you made up, and never show an address as bare text:
${APP_PAGES.map((p) => `  ${p.path} (${p.name}): ${p.holds}`).join("\n")}`;
