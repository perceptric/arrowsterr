// The small icon in front of a chat in the sidebar and the Chats menu, so a long list can be scanned. It says where the
// chat came from (Autopilot, an automation, the writer), else what it's about, read from its name. A name with none of
// these words, or in another language, gets the plain chat bubble.

import { isAutopilot } from "./writingChats.ts";

/** NavIcon names, each with the word starts that pick it. The first line that matches wins, so narrower topics come first. */
const TOPICS: [icon: string, words: string[]][] = [
  ["competitors", ["competitor", "teardown", "versus", "vs "]],
  ["chain", ["link", "backlink", "internal link"]],
  ["pulse", ["health", "audit", "crawl", "technical", "speed", "broken", "index", "schema"]],
  ["radar", ["visib", "chatgpt", "perplexity", "gemini", "prompt", "citation", "cited", "ai answer", "ai search"]],
  ["trend", ["rank", "traffic", "click", "drop", "search console", "analytics", "impression"]],
  ["search", ["keyword", "research", "gap", "topic"]],
  ["bag", ["product", "shop", "store"]],
  ["report", ["report", "numbers", "summary", "results"]],
  ["pen", ["write", "rewrite", "draft", "article", "blog", "brief", "outline", "refresh", "headline", "copy", "meta"]],
  ["calendar", ["plan", "calendar", "schedule"]],
];

export function chatIcon(t: { title: string; kind?: string | null; task_id?: string | null }, writing = false): string {
  if (isAutopilot(t)) return "bot";
  if (t.task_id) return "zap";
  if (writing) return "pen";
  const name = ` ${t.title.toLowerCase()} `;
  return TOPICS.find(([, words]) => words.some((w) => name.includes(` ${w}`)))?.[0] ?? "voice";
}
