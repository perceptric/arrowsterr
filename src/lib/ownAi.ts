// Writing with someone's own AI app over MCP: how each app connects, and the message that has it write a piece and send
// it to Drafts or on to the site. Used by the guide on a piece's page (OwnAiWizard.tsx), Settings › Integrations and the
// server's own prompt (mcp/tools.ts), so they all say the same thing. Pure.

export type AiAppId = "claude" | "chatgpt" | "claude-code" | "cursor";
export type AiApp = {
  id: AiAppId;
  name: string;
  /** What finds it among the workspace's connected apps, by the name it signs in with. */
  match: RegExp;
  about: string;
  steps: string[];
  /** Something to copy besides the address: a command or a settings block. */
  copy?: (url: string) => { label: string; value: string };
  open?: string;
};

export const AI_APPS: AiApp[] = [
  {
    id: "claude",
    name: "Claude",
    match: /^claude(?! code)/i,
    about: "On the web and desktop",
    steps: ["In Claude, open Settings, then Connectors, and choose Add custom connector.", "Name it Arrowsterr and paste the address below.", "Click Connect, sign in to Arrowsterr and pick your workspace. A workspace admin has to do this part."],
    open: "https://claude.ai/new",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    match: /chatgpt|openai/i,
    about: "With developer mode on",
    steps: ["In ChatGPT, open Settings, then Apps and Connectors, and turn on developer mode.", "Create a connector with the address below and choose OAuth, which is the option that lets you sign in.", "ChatGPT sends you here to approve it. A workspace admin has to do this part."],
    open: "https://chatgpt.com/",
  },
  {
    id: "claude-code",
    name: "Claude Code",
    match: /claude code/i,
    about: "In your terminal",
    steps: ["Run the command below in your terminal.", "Type /mcp in Claude Code and sign in to Arrowsterr. A workspace admin has to do this part."],
    copy: (url) => ({ label: "Claude Code command", value: `claude mcp add --transport http arrowsterr ${url}` }),
  },
  {
    id: "cursor",
    name: "Cursor and other apps",
    match: /cursor/i,
    about: "Any app that supports MCP",
    steps: ["Add the lines below to your app's MCP settings. In Cursor, that's the file ~/.cursor/mcp.json.", "The app opens a sign-in page the first time. A workspace admin has to do this part."],
    copy: (url) => ({ label: "MCP settings", value: JSON.stringify({ mcpServers: { arrowsterr: { url } } }, null, 2) }),
  },
];

/** Where the finished draft goes: Drafts here, a draft on the site, or live on it. */
export type SendTo = "drafts" | "site" | "live";

const END: Record<SendTo, string> = {
  drafts: "Show me the score and the draft's link. Don't publish it.",
  site: "Show me the score and the draft's link, then call publish_draft so it's waiting on my website as a draft. Don't put it live.",
  live: "Show me the score and the draft's link, and ask me if it's ready. Once I say yes, call publish_draft with live set to true.",
};

/** The message that has an AI app write a piece from its brief, check it and send it where it goes. */
export function writePrompt(p: { keyword: string; brand: string; title?: string; to?: SendTo }): string {
  return `Write an article on "${p.keyword}" for ${p.brand}${p.title ? `, titled "${p.title}" unless the brief has a title` : ""}. Use Arrowsterr. First call get_brand_voice and get_brief (keyword "${p.keyword}"). get_brand_voice returns the articles to write like: read them first, then write the way they're written. Take the outline, word target and facts from the brief, and never make up a number, a quote or a result. Write the whole draft in Markdown with one # H1, real lists and tables, and every line that leads into a list followed by its list, then call create_draft with keyword "${p.keyword}". Call score_draft, fix what it lists with update_draft, and stop when the score is 85 or more. ${END[p.to ?? "drafts"]}`;
}
