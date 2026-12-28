// The journey emails after the first week: after the trial, the paying run, milestones, the monthly recap,
// growing, keeping customers, new teammates and what's new. Plan: docs/email-flows-plan.md, sections 3.2 to 3.9.
// Who gets which one, and when: src/lib/nurturePlan.ts and src/lib/milestones.ts (pure), sent by src/lib/nurture.ts,
// src/lib/emailJourney.ts and src/lib/billingEmails.ts.
//
// Every one opens with a Signal Blue hero and an animated Zippie scene, greets the reader by name (the footer
// carries it), keeps each chunk to one or two lines on a phone, has one button and signs off warmly.
// Voice: CLAUDE.md, warm voice. The word is always "competitor".

import { day, num, pct, ptsTag, renderEmail, type Block, type Email, type Scene, type Tag } from "./emailKit.ts";
import { closing, numbered, plural, signOff, type Footer } from "./emails.ts";

type Row = { title: string; meta?: string; url?: string; tag?: Tag; right?: string };
const scene = (name: Scene, what: string) => ({ name, alt: `Zippie, the Arrowsterr mascot, ${what}` });
const SCENE = {
  vault: scene("vault", "beside a vault door with its dial turning"),
  terrain: scene("terrain", "beside pillars rising and falling like a chart"),
  dish: scene("dish", "beside a satellite dish turning to listen"),
  plug: scene("plug", "beside a plug lifting toward its socket"),
  riffle: scene("riffle", "beside a box of files flipping open"),
  phone: scene("phone", "beside a phone opening up for a closer look"),
  basket: scene("basket", "happy beside a shopping basket"),
  keyboard: scene("keyboard", "beside a keyboard whose keys press down"),
  rail: scene("rail", "happy beside a rail of hangers sliding along"),
  elevator: scene("elevator", "happy beside a lift rising up a building"),
  rebuild: scene("rebuild", "happy beside a tree of tiles building itself"),
  terminal: scene("terminal", "thinking beside a code window filling with lines"),
  lockers: scene("lockers", "beside a row of lockers, one door swinging open"),
  plot: scene("plot", "happy beside a chart whose bars rise one by one"),
  turntable: scene("turntable", "happy beside a turning stand of blocks"),
  query: scene("query", "thinking beside a big question mark"),
  stack: scene("stack", "beside layers stacking neatly into place"),
  router: scene("router", "smiling beside a router with its antennas turning"),
  patch: scene("patch", "beside a patch panel getting its cables plugged back in"),
  drawer: scene("drawer", "beside a cabinet with a drawer sliding open"),
  relay: scene("relay", "smiling beside a hub whose paths light up tile by tile"),
  exploded: scene("exploded", "happy beside the layers of a card coming together"),
} as const;

// ─────────────── 3.2 after the trial ───────────────

export type StillHereData = { workspace: string; brand?: string | null; visibility?: number | null; asOf?: Date | null; url: string };

/** 14 days after the trial ended: everything they set up is still here, with the last number we have. */
export function stillHereEmail(d: StillHereData, footer: Footer): Email {
  const has = d.brand && d.visibility !== null && d.visibility !== undefined;
  return renderEmail({
    subject: has ? `${d.brand} was in ${pct(d.visibility!)} of AI answers` : `Your Arrowsterr workspace is still here`,
    preview: "Your brands, prompts and history are safe, ready for when you want them.",
    title: "Your data is still here",
    sub: { text: `${d.workspace} is waiting for you, just as you left it.` },
    hero: { kicker: "Still here", scene: SCENE.vault, ...(has ? { visual: { k: "big" as const, value: pct(d.visibility!), label: `of AI answers named ${d.brand}${d.asOf ? `, as of ${day(d.asOf)}` : ""}` } } : {}) },
    blocks: [
      { t: "p", text: "We've kept everything you set up during your trial, so nothing is lost." },
      { t: "p", text: "AI answers change every week, so it's worth a fresh look when you have a minute." },
    ],
    button: { label: "Pick a plan →", url: d.url },
    after: [closing("Not the right time? That's completely fine. Your workspace will be here when you're ready."), ...signOff()],
    flow: { event: "still_here", details: { workspace: d.workspace, subject: has ? `${d.brand} was in ${pct(d.visibility!)} of AI answers` : null, ...(has ? { brand: d.brand, share: pct(d.visibility!), as_of: d.asOf ? `, as of ${day(d.asOf)}` : null } : {}) } },
    footer,
  });
}

/** 30 days after the trial ended: one last friendly note, and a way to tell us what was missing. */
export function lastLookEmail(d: { workspace: string; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Can we ask what was missing?",
    preview: "One last note from us, and a quick question if you have a moment.",
    title: "One last look, and a quick question",
    sub: { text: `${d.workspace} is still saved, read-only.` },
    hero: { kicker: "One last look", scene: SCENE.terrain },
    blocks: [
      { t: "p", text: "This is the last note we'll send about your trial, so we won't crowd your inbox." },
      { t: "p", text: "If Arrowsterr wasn't quite right, we'd love to know why. Just hit reply." },
      { t: "p", text: "A few words help us build something better, and a real person reads every reply." },
    ],
    button: { label: "Pick a plan →", url: d.url },
    after: [closing("Thank you for giving Arrowsterr a try. We hope to see you again."), ...signOff()],
    flow: { event: "last_look", details: { workspace: d.workspace } },
    footer,
  });
}

// ─────────────── 3.3 the paying run: one feature a week ───────────────

/** Fewer than 3 competitors: add some, so the battle cards and share of voice mean more. */
export function competitorsEmail(d: { brand: string; count: number; ideas: string[]; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `Who does AI compare ${d.brand} with?`,
    preview: "Add your competitors and see them side by side in every AI answer.",
    title: "See your competitors side by side",
    sub: { text: `${d.brand} tracks ${plural(d.count, "competitor")} so far.` },
    hero: { kicker: "Competitors", scene: SCENE.terrain },
    blocks: [
      { t: "p", text: "Add the brands you compete with, and we'll track them in every answer next to you." },
      { t: "p", text: "Each one gets a battle card, so you can see where they win and where you can catch up." },
      ...(d.ideas.length ? [{ t: "label" as const, text: "AI already names these" }, { t: "rows" as const, items: d.ideas.slice(0, 4).map((n) => ({ title: n, meta: "Named in your answers" })) }] : []),
    ],
    button: { label: "Add competitors →", url: d.url },
    after: [closing("A good rule is three to five, so the comparison stays clear and useful."), ...signOff()],
    flow: { event: "add_competitors", details: { brand: d.brand, count: plural(d.count, "competitor"), ...numbered(d.ideas, 4, (x, i) => ({ [`idea${i}`]: x })) } },
    footer,
  });
}

/** Answers are in: the sites AI reads before it answers, and the skill that finds who to reach out to. */
export function sourcesEmail(d: { brand: string; sources: { domain: string; count: number }[]; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "The sites AI reads before it answers",
    preview: "See the sources behind your answers, and where a mention would help most.",
    title: "Meet the sites AI trusts",
    sub: { text: `The sources behind ${d.brand}'s answers.` },
    hero: { kicker: "Sources", scene: SCENE.dish },
    blocks: [
      { t: "p", text: "Before AI answers, it often reads a few websites first. Those are its sources." },
      { t: "p", text: "Being mentioned on them is one of the surest ways to show up more, so they're worth knowing." },
      ...(d.sources.length
        ? [{ t: "label" as const, text: "Cited most in your answers" }, { t: "rows" as const, items: d.sources.slice(0, 4).map((s) => ({ title: s.domain, right: plural(s.count, "answer") })) }]
        : []),
    ],
    button: { label: "See your sources →", url: d.url },
    after: [closing("Tip: ask Zippie to plan outreach to these sites, and he'll draft a short list for you."), ...signOff()],
    flow: { event: "sources", details: { brand: d.brand, ...numbered(d.sources, 4, (s, i) => ({ [`source${i}`]: s.domain, [`source${i}_count`]: plural(s.count, "answer") })) } },
    footer,
  });
}

/** No Search Console yet: clicks from Google next to AI answers. */
export function searchConsoleEmail(d: { brand: string; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "See Google clicks next to your AI answers",
    preview: "Connect Search Console in two clicks and see the whole picture in one place.",
    title: "Connect Search Console",
    sub: { text: `Google and AI, side by side for ${d.brand}.` },
    hero: { kicker: "Search Console", scene: SCENE.plug },
    blocks: [
      { t: "p", text: "Search Console is Google's free tool that shows which searches bring people to your site." },
      { t: "p", text: "Connect it, and you'll see your clicks right next to your AI answers." },
      {
        t: "rows",
        items: [
          { title: "Clicks and searches", meta: "What people typed before they found you" },
          { title: "Before and after", meta: "How a page you published is doing a month later" },
        ],
      },
    ],
    button: { label: "Connect Search Console →", url: d.url },
    after: [closing("It's read-only, so we can see your numbers but never change anything in Google."), ...signOff()],
    flow: { event: "search_console", details: { brand: d.brand } },
    footer,
  });
}

/** No report schedule: send a monthly report to the team or a client without lifting a finger. */
export function reportScheduleEmail(d: { brand: string; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Send a report without lifting a finger",
    preview: "Pick the pages once, and we'll email a fresh PDF every week or month.",
    title: "Send a report without lifting a finger",
    sub: { text: `A fresh PDF about ${d.brand}, on a schedule.` },
    hero: { kicker: "Reports", scene: SCENE.riffle },
    blocks: [
      { t: "p", text: "Pick the pages you want once, and we'll send them as a PDF every week or month." },
      { t: "p", text: "It's handy for your boss, your team or a client, since nobody has to remember to ask." },
    ],
    button: { label: "Schedule a report →", url: d.url },
    after: [closing("Try sending the first one to yourself, so you can see how it looks."), ...signOff()],
    flow: { event: "report_schedule", details: { brand: d.brand } },
    footer,
  });
}

/** Pro and up, no chat webhook: alerts in Slack, Teams or Discord. */
export function chatAlertsEmail(d: { url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Get your alerts where you already work",
    preview: "Send visibility alerts to Slack, Teams or Discord.",
    title: "Get alerts where you work",
    sub: { text: "Slack, Microsoft Teams or Discord." },
    hero: { kicker: "Alerts", scene: SCENE.phone },
    blocks: [
      { t: "p", text: "When a competitor passes you or your visibility moves, we can post it to your team's chat." },
      { t: "p", text: "That way the right people see it the same day, without digging through email." },
    ],
    button: { label: "Connect a chat →", url: d.url },
    after: [closing("It takes about a minute, and you can choose how big a change sends an alert."), ...signOff()],
    flow: { event: "chat_alerts", details: {} },
    footer,
  });
}

/** A shop with AI Shopping off: see its products in AI shopping answers. */
export function shoppingEmail(d: { brand: string; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `See ${d.brand}'s products in AI shopping answers`,
    preview: "ChatGPT and Google now suggest products. See which ones they pick.",
    title: "See your products in AI shopping",
    sub: { text: "Which products AI suggests, and why." },
    hero: { kicker: "AI Shopping", scene: SCENE.basket },
    blocks: [
      { t: "p", text: "More people now ask AI what to buy, and it answers with products and prices." },
      { t: "p", text: `Turn on AI Shopping to see when ${d.brand}'s products show up, and when they don't.` },
    ],
    button: { label: "Turn on AI Shopping →", url: d.url },
    after: [closing("It helps to start with your best sellers, since that's where a mention counts most."), ...signOff()],
    flow: { event: "ai_shopping", details: { brand: d.brand } },
    footer,
  });
}

/** A plan exists, no voice yet: teach the Writer how the brand sounds. */
export function voiceEmail(d: { brand: string; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `Teach the Writer how ${d.brand} sounds`,
    preview: "Add a few pages you're proud of, and every draft sounds more like you.",
    title: "Teach the Writer your voice",
    sub: { text: "Up to 5 pages you're proud of." },
    hero: { kicker: "Tone of voice", scene: SCENE.keyboard },
    blocks: [
      { t: "p", text: "Show the Writer a few pages you love, and it learns how you write." },
      { t: "p", text: "Your drafts then sound like you, so there's much less to rewrite." },
    ],
    button: { label: "Set your tone of voice →", url: d.url },
    after: [closing("Blog posts and your About page usually work well, since they sound the most like you."), ...signOff()],
    flow: { event: "tone_of_voice", details: { brand: d.brand } },
    footer,
  });
}

/** A draft is ready, no CMS connected: publish in one click. */
export function publishEmail(d: { brand: string; piece?: string | null; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: d.piece ? `Publish "${d.piece}" in one click` : "Publish your drafts in one click",
    preview: "Connect WordPress, Webflow, Framer, Shopify or another site builder.",
    title: "Publish in one click",
    sub: { text: `Send drafts straight to ${d.brand}'s site.` },
    hero: { kicker: "Publishing", scene: SCENE.rail },
    blocks: [
      { t: "p", text: "Connect your site once, and every finished draft can go live with one click." },
      { t: "p", text: "No copying and pasting, so headings, images and links arrive just as you wrote them." },
      { t: "rows", items: [{ title: "Works with", meta: "WordPress, Webflow, Framer, Shopify, HubSpot, Ghost and more" }] },
    ],
    button: { label: "Connect your site →", url: d.url },
    after: [closing("You can send drafts as drafts first, so you always get a final look before they're live."), ...signOff()],
    flow: { event: "publish_drafts", details: { brand: d.brand, subject: d.piece ? `Publish "${d.piece}" in one click` : null } },
    footer,
  });
}

/** Two or more pieces published, Autopilot off: let Zippie keep the calendar full. */
export function autopilotEmail(d: { brand: string; published: number; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Let Zippie keep your calendar full",
    preview: "Autopilot writes the next piece on your plan every day, and stops where you choose.",
    title: "Let Zippie keep the calendar full",
    sub: { text: `${plural(d.published, "piece")} published for ${d.brand}. Nice work!` },
    hero: { kicker: "Autopilot", scene: SCENE.elevator },
    blocks: [
      { t: "p", text: "Autopilot picks the next piece on your plan and starts writing it for you." },
      { t: "p", text: "You choose where it stops, at the outline or the full draft, so you stay in charge." },
    ],
    button: { label: "Turn on Autopilot →", url: d.url },
    after: [closing("It only uses your monthly tasks, and you can pause it any time."), ...signOff()],
    flow: { event: "autopilot", details: { brand: d.brand, published: plural(d.published, "piece") } },
    footer,
  });
}

/** Has chatted with Zippie, never used a skill. */
export function skillsEmail(d: { url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Zippie has skills",
    preview: "Ready-made playbooks for audits, outreach and writing, one click away.",
    title: "Zippie has skills",
    sub: { text: "Playbooks he follows step by step." },
    hero: { kicker: "Skills", scene: SCENE.rebuild },
    blocks: [
      { t: "p", text: "A skill is a playbook Zippie follows, like a visibility review or a page audit." },
      { t: "p", text: "Type / in the chat to see them all. Each one gives you a thorough answer in one go." },
      {
        t: "rows",
        items: [
          { title: "Visibility review", meta: "Where you show up, where you don't, and what to do first" },
          { title: "Page audit", meta: "What to fix on one page so AI can quote it" },
        ],
      },
    ],
    button: { label: "Try a skill →", url: d.url },
    after: [closing("Your team can write its own skills too, so Zippie works the way you do."), ...signOff()],
    flow: { event: "zippie_skills", details: {} },
    footer,
  });
}

/** No MCP use yet: use Arrowsterr inside ChatGPT or Claude. */
export function mcpEmail(d: { url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Use Arrowsterr inside ChatGPT or Claude",
    preview: "Connect the Arrowsterr app and ask about your numbers wherever you work.",
    title: "Use Arrowsterr inside ChatGPT or Claude",
    sub: { text: "Your data, in the AI you already use." },
    hero: { kicker: "Connect", scene: SCENE.terminal },
    blocks: [
      { t: "p", text: "Connect the Arrowsterr app to ChatGPT or Claude, and ask about your numbers there." },
      { t: "p", text: "For example, you can ask which prompts you lost this week, or for keyword ideas." },
    ],
    button: { label: "Connect the app →", url: d.url },
    after: [closing("It only reads what your workspace allows, and you can disconnect it any time."), ...signOff()],
    flow: { event: "connect_app", details: {} },
    footer,
  });
}

/** One member, and the plan has more seats. */
export function teamEmail(d: { workspace: string; seats: number; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Bring your team into Arrowsterr",
    preview: `Your plan has ${plural(d.seats, "seat")}. Invite a teammate in a few seconds.`,
    title: "Bring your team",
    sub: { text: `${d.workspace} has room for ${plural(d.seats, "person", "people")}.` },
    hero: { kicker: "Team", scene: SCENE.lockers },
    blocks: [
      { t: "p", text: "Invite a teammate, and they'll see the same answers, plans and drafts you do." },
      { t: "p", text: "Editors can pick up pieces from the Content Plan, so the work gets shared out." },
    ],
    button: { label: "Invite a teammate →", url: d.url },
    after: [closing("Viewers are a nice fit for a boss or a client who wants to look without changing things."), ...signOff()],
    flow: { event: "invite_team", details: { workspace: d.workspace, seats: plural(d.seats, "seat"), people: plural(d.seats, "person", "people") } },
    footer,
  });
}

// ─────────────── 3.4 milestones ───────────────

/** An AI named the brand for a prompt that never named it before. */
export function firstNamedEmail(d: { brand: string; engine: string; prompt: string; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `${d.engine} just named ${d.brand} for the first time`,
    preview: `For "${d.prompt}". A lovely milestone worth a moment.`,
    title: `${d.engine} named you for the first time`,
    sub: { text: "A milestone worth celebrating." },
    hero: { kicker: "Milestone", scene: SCENE.dish },
    blocks: [
      { t: "p", text: `Great news! ${d.engine} named ${d.brand} in an answer it had never named you in before.` },
      { t: "label", text: "The question" },
      { t: "callout", text: d.prompt },
      { t: "p", text: "Wins like this often spread to similar questions, so it's a good sign of what's working." },
    ],
    button: { label: "See the answer →", url: d.url },
    after: [closing("Enjoy this one. You earned it."), ...signOff()],
    flow: { event: "first_named", details: { brand: d.brand, engine: d.engine, question: d.prompt } },
    footer,
  });
}

/** The brand's weekly visibility rose above a competitor's. */
export function passedEmail(d: { brand: string; competitor: string; you: number; them: number; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `${d.brand} passed ${d.competitor} in AI answers`,
    preview: `${pct(d.you)} this week, ahead of ${d.competitor} at ${pct(d.them)}.`,
    title: `You passed ${d.competitor}`,
    sub: { text: "This week's AI answers, side by side." },
    hero: { kicker: "Milestone", scene: SCENE.terrain, visual: { k: "duel", you: { name: d.brand, value: pct(d.you) }, them: { name: d.competitor, value: pct(d.them) } } },
    blocks: [
      { t: "p", text: `This week, AI named ${d.brand} more often than ${d.competitor}. Congratulations!` },
      { t: "p", text: "The app shows which questions moved, so you can see what made the difference." },
    ],
    button: { label: "See what moved →", url: d.url },
    after: [closing("Keep going. The pages that got you here will keep working for you."), ...signOff()],
    flow: { event: "passed_competitor", details: { brand: d.brand, competitor: d.competitor, share: pct(d.you), their_share: pct(d.them) } },
    footer,
  });
}

/** Weekly visibility hit the brand's highest so far, after four weeks of history. */
export function bestWeekEmail(d: { brand: string; visibility: number; before: number; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `${d.brand}'s best week in AI answers yet`,
    preview: `${pct(d.visibility)} of AI answers, your highest so far.`,
    title: "Your best week yet",
    sub: { text: `Up from your previous best of ${pct(d.before)}.` },
    hero: { kicker: "Milestone", scene: SCENE.elevator, visual: { k: "big", value: pct(d.visibility), label: `of AI answers named ${d.brand}`, tag: ptsTag(d.visibility - d.before) } },
    blocks: [
      { t: "p", text: `This was ${d.brand}'s best week in AI answers since you started tracking. Well done!` },
      { t: "p", text: "Take a look at which AIs moved most, so you know where your work is paying off." },
    ],
    button: { label: "See this week →", url: d.url },
    after: [closing("Here's to the next one."), ...signOff()],
    flow: { event: "best_week", details: { brand: d.brand, share: pct(d.visibility), before: pct(d.before), change: ptsTag(d.visibility - d.before).text } },
    footer,
  });
}

/** The first piece went live through Arrowsterr. */
export function firstLiveEmail(d: { brand: string; title: string; pageUrl?: string | null; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `Your first piece is live: ${d.title}`,
    preview: "Congratulations on publishing! Here's what happens next.",
    title: "Your first piece is live",
    sub: { text: `Published for ${d.brand}. Congratulations!` },
    hero: { kicker: "Milestone", scene: SCENE.rail },
    blocks: [
      { t: "rows", items: [{ title: d.title, ...(d.pageUrl ? { url: d.pageUrl, meta: d.pageUrl } : {}), tag: { text: "Live", tone: "good" } }] },
      { t: "p", text: "Google and AI usually take a few weeks to find a new page, so give it a little time." },
      { t: "p", text: "We'll keep an eye on it and let you know when it starts to work." },
    ],
    button: { label: "Write the next piece →", url: d.url },
    after: [closing("A good rule is to publish steadily, since a site that grows each week earns trust faster."), ...signOff()],
    flow: { event: "first_live", details: { brand: d.brand, piece: d.title, page: d.pageUrl, page_url: d.pageUrl ?? d.url } },
    footer,
  });
}

/** 28 days after publishing, Search Console shows clicks or an AI cites the page. */
export function pageWorkingEmail(d: { title: string; clicks?: number | null; citedBy?: string[]; url: string }, footer: Footer): Email {
  const cited = d.citedBy?.length ? `Cited by ${d.citedBy.join(", ")}` : "";
  const preview = [d.clicks ? `${plural(d.clicks, "click")} from Google.` : "", cited].filter(Boolean).join(" ");
  return renderEmail({
    subject: `"${d.title}" is working`,
    preview,
    title: "Your page is working",
    sub: { text: "A month after it went live." },
    hero: { kicker: "Milestone", scene: SCENE.plot },
    blocks: [
      { t: "p", text: `"${d.title}" is bringing people in. That's a real result from your writing.` },
      {
        t: "rows",
        items: [
          ...(d.clicks ? [{ title: "Clicks from Google", right: num(d.clicks) }] : []),
          ...(d.citedBy?.length ? [{ title: "Quoted by AI", meta: d.citedBy.join(", "), tag: { text: "Cited", tone: "good" as const } }] : []),
        ],
      },
    ],
    button: { label: "See the before and after →", url: d.url },
    after: [closing("Pages like this one are worth refreshing every few months, so they keep their place."), ...signOff()],
    flow: { event: "page_working", details: { piece: d.title, preview, clicks: d.clicks ? num(d.clicks) : null, cited_by: d.citedBy?.join(", ") } },
    footer,
  });
}

// ─────────────── 3.5 the monthly recap ───────────────

export type MonthlyData = {
  workspace: string;
  month: string; // "November"
  brands: { name: string; visibility: number; change: number | null }[];
  did: { answers: number; drafts: number; published: number; tasks: number };
  tip?: { title: string; meta: string; url: string } | null;
  url: string;
};

const MONTH_BRANDS = 10;

/** The first weekday of the month: the month's visibility, what Arrowsterr did, and one thing to try. */
export function monthlyEmail(d: MonthlyData, footer: Footer): Email {
  const lead = [...d.brands].sort((a, b) => b.visibility - a.visibility)[0];
  const preview = lead ? `${lead.name} was in ${pct(lead.visibility)} of AI answers in ${d.month}.` : `What Arrowsterr did for ${d.workspace} in ${d.month}.`;
  const did: Row[] = [
    { title: "AI answers checked", right: num(d.did.answers) },
    ...(d.did.drafts ? [{ title: "Drafts written", right: num(d.did.drafts) }] : []),
    ...(d.did.published ? [{ title: "Pages published", right: num(d.did.published) }] : []),
    ...(d.did.tasks ? [{ title: "Tasks used", right: num(d.did.tasks) }] : []),
  ];
  return renderEmail({
    subject: `Your ${d.month} in AI answers`,
    preview,
    title: `Your ${d.month} in AI`,
    sub: { text: `A look back at ${d.workspace}'s month.` },
    hero: {
      kicker: "Monthly recap",
      scene: SCENE.turntable,
      ...(lead ? { visual: { k: "big" as const, value: pct(lead.visibility), label: `of AI answers named ${lead.name}`, ...(lead.change !== null ? { tag: ptsTag(lead.change) } : {}) } } : {}),
    },
    blocks: [
      { t: "p", text: `Here's your ${d.month} at a glance. Thanks for another month with us!` },
      ...(d.brands.length > 1
        ? [{ t: "label" as const, text: "Your brands" }, { t: "rows" as const, items: d.brands.map((b) => ({ title: b.name, right: pct(b.visibility), ...(b.change !== null ? { tag: ptsTag(b.change) } : {}) })) }]
        : []),
      { t: "label", text: "What Arrowsterr did for you" },
      { t: "rows", items: did },
      ...(d.tip ? [{ t: "label" as const, text: "One thing to try this month" }, { t: "rows" as const, items: [d.tip] }] : []),
    ],
    button: { label: "See the month →", url: d.url },
    after: [closing("Have a great month ahead."), ...signOff()],
    // More brands than the workflow has lines for: the app's own copy shows them all.
    ...(d.brands.length > MONTH_BRANDS ? {} : { flow: { event: "monthly_recap", details: { workspace: d.workspace, month: d.month, preview, answers: num(d.did.answers), drafts: d.did.drafts ? num(d.did.drafts) : null, published: d.did.published ? num(d.did.published) : null, tasks: d.did.tasks ? num(d.did.tasks) : null, ...(lead ? { lead: lead.name, lead_share: pct(lead.visibility), lead_change: lead.change !== null ? `, ${ptsTag(lead.change).text}` : null } : {}), ...(d.brands.length > 1 ? numbered(d.brands, MONTH_BRANDS, (b, i) => ({ [`brand${i}`]: b.name, [`brand${i}_share`]: pct(b.visibility), [`brand${i}_change`]: b.change !== null ? ptsTag(b.change).text : null })) : {}), ...(d.tip ? { tip: d.tip.title, tip_about: d.tip.meta, tip_url: d.tip.url } : {}) } } }),
    footer,
  });
}

// ─────────────── 3.6 growing ───────────────

/** Prompts at the plan's limit for a week. */
export function promptsFullEmail(d: { brand: string; limit: number; addPrice: number; addPrompts: number; next?: { name: string; price: number; prompts: number } | null; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "You've filled your prompts",
    preview: `${num(d.limit)} of ${num(d.limit)} prompts tracked. Add more whenever you're ready.`,
    title: "You've filled your prompts",
    sub: { text: `${d.brand} tracks all ${num(d.limit)} prompts your plan includes.` },
    hero: { kicker: "Prompts", scene: SCENE.query, visual: { k: "big", value: `${num(d.limit)}/${num(d.limit)}`, label: "prompts tracked" } },
    blocks: [
      { t: "p", text: "You're using every prompt on your plan, which means you're asking AI the right things." },
      { t: "p", text: "More prompts give you a truer score, since one answer can swing a small sample a lot." },
      {
        t: "rows",
        items: [
          { title: `${num(d.addPrompts)} more prompts`, meta: "Added to your current plan", right: `$${num(d.addPrice)} a month` },
          ...(d.next ? [{ title: d.next.name, meta: `${num(d.next.prompts)} prompts, and more of everything`, right: `$${num(d.next.price)} a month` }] : []),
        ],
      },
    ],
    button: { label: "Add prompts →", url: d.url },
    after: [closing("Happy where you are? That's fine too. Your prompts keep running just as they are."), ...signOff()],
    flow: { event: "prompts_full", details: { brand: d.brand, limit: num(d.limit), more: num(d.addPrompts), more_price: `$${num(d.addPrice)}`, ...(d.next ? { plan: d.next.name, plan_prompts: num(d.next.prompts), plan_price: `$${num(d.next.price)}` } : {}) } },
    footer,
  });
}

/** Brands at the plan's limit. */
export function moreBrandsEmail(d: { brands: number; next: { name: string; price: number; brands: number }; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "More brands, one dashboard",
    preview: `${d.next.name} tracks up to ${num(d.next.brands)} brands, all in one place.`,
    title: "More brands, one dashboard",
    sub: { text: `You're tracking all ${plural(d.brands, "brand")} your plan includes.` },
    hero: { kicker: "Your plan", scene: SCENE.stack },
    blocks: [
      { t: "p", text: "You've filled every brand slot on your plan. That's a sign things are growing!" },
      { t: "p", text: `${d.next.name} tracks up to ${num(d.next.brands)} brands, so a new product or client fits right in.` },
      { t: "rows", items: [{ title: d.next.name, meta: `Up to ${num(d.next.brands)} brands`, right: `$${num(d.next.price)} a month` }] },
    ],
    button: { label: `See ${d.next.name} →`, url: d.url },
    after: [closing("Questions about plans? Reply anytime and we'll help you choose."), ...signOff()],
    flow: { event: "more_brands", details: { brands: plural(d.brands, "brand"), plan: d.next.name, plan_brands: num(d.next.brands), plan_price: `$${num(d.next.price)}` } },
    footer,
  });
}

/** Two or more report schedules on Pro or below: reports with the agency's own logo. */
export function whiteLabelEmail(d: { schedules: number; next: { name: string; price: number }; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Send reports with your own logo",
    preview: `${d.next.name} sends every report under your brand, with your colors.`,
    title: "Reports with your logo",
    sub: { text: `You send ${plural(d.schedules, "report")} on a schedule.` },
    hero: { kicker: "Reports", scene: SCENE.riffle },
    blocks: [
      { t: "p", text: "You're sending reports regularly, so your clients already rely on them." },
      { t: "p", text: `On ${d.next.name}, each one carries your logo and colors, so it looks like your own work.` },
      { t: "rows", items: [{ title: d.next.name, meta: "White-label reports and share links", right: `$${num(d.next.price)} a month` }] },
    ],
    button: { label: `See ${d.next.name} →`, url: d.url },
    after: [closing("Questions about plans? Reply anytime and we'll help you choose."), ...signOff()],
    flow: { event: "white_label", details: { reports: plural(d.schedules, "report"), plan: d.next.name, plan_price: `$${num(d.next.price)}` } },
    footer,
  });
}

/** Starter, active, a month or more after paying: alerts, chat and the API on the next plan. */
export function alertsApiEmail(d: { plan: string; next: { name: string; price: number }; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Know the same day when AI answers change",
    preview: `${d.next.name} adds alerts, Slack and the API.`,
    title: "Alerts, chat and the API",
    sub: { text: `What ${d.next.name} adds to ${d.plan}.` },
    hero: { kicker: "Your plan", scene: SCENE.router },
    blocks: [
      { t: "p", text: "Right now you hear about changes in your Monday summary." },
      { t: "p", text: `${d.next.name} tells you the same day, so you can act while it still matters.` },
      {
        t: "rows",
        items: [
          { title: "Visibility alerts", meta: "When you drop, or a competitor passes you" },
          { title: "Slack, Teams and Discord", meta: "Alerts posted where your team already talks" },
          { title: "The API", meta: "Your numbers in your own dashboards" },
        ],
      },
    ],
    button: { label: `See ${d.next.name} →`, url: d.url },
    after: [closing("Happy on your plan? That's completely fine, and nothing changes unless you choose."), ...signOff()],
    flow: { event: "alerts_api", details: { current_plan: d.plan, plan: d.next.name } },
    footer,
  });
}

// ─────────────── 3.7 keeping them ───────────────

/** Stripe couldn't take a payment. An account email, so it always sends. */
export function cardFailedEmail(d: { workspace: string; amount?: string | null; retry?: Date | null; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: "Your card didn't go through",
    preview: "A quick card update keeps everything running. Nothing has stopped yet.",
    title: "Your card didn't go through",
    sub: { text: `${d.workspace}'s latest payment${d.amount ? ` of ${d.amount}` : ""} didn't work.` },
    hero: { kicker: "Billing", scene: SCENE.patch },
    blocks: [
      { t: "p", text: "This happens to everyone now and then, often when a card expires or a bank says no." },
      { t: "p", text: d.retry ? `We'll try again on ${day(d.retry)}. Nothing stops in the meantime.` : "We'll try again soon. Nothing stops in the meantime." },
      { t: "p", text: "If the payment keeps failing, the workspace goes read-only. Your data is always kept." },
    ],
    button: { label: "Update my card →", url: d.url },
    after: [closing("Stuck on something? Reply to this email and we'll sort it out together."), ...signOff()],
    flow: { event: "card_failed", details: { workspace: d.workspace, payment: d.amount ? `payment of ${d.amount}` : null, retry: d.retry ? `on ${day(d.retry)}` : null } },
    footer,
  });
}

/** The plan is set to end: what they keep, the date it changes, and a line for feedback. No guilt. */
export function beforeYouGoEmail(d: { workspace: string; ends: Date; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `Your plan ends on ${day(d.ends)}`,
    preview: "Everything stays saved. Here's what changes, and how to come back.",
    title: "Before you go",
    sub: { text: `${d.workspace}'s plan ends on ${day(d.ends)}.` },
    hero: { kicker: "Your plan", scene: SCENE.vault },
    blocks: [
      { t: "p", text: "Thanks for being with us. Everything keeps working until the date above." },
      { t: "p", text: "After that the workspace goes read-only, and all your data is kept safe." },
      { t: "p", text: "If something wasn't right, we'd love to hear about it. Just hit reply." },
    ],
    button: { label: "Keep my plan →", url: d.url },
    after: [closing("Changed your mind? You can keep your plan with one click before it ends."), ...signOff()],
    flow: { event: "plan_ending", details: { workspace: d.workspace, ends: day(d.ends) } },
    footer,
  });
}

/** A read-only workspace paid again. */
export function welcomeBackEmail(d: { workspace: string; plan: string; untried?: { title: string; meta: string; url: string } | null; url: string }, footer: Footer): Email {
  return renderEmail({
    subject: `Welcome back to Arrowsterr`,
    preview: `${d.workspace} is up and running again on ${d.plan}.`,
    title: "Welcome back!",
    sub: { text: `${d.workspace} is up and running on ${d.plan}.` },
    hero: { kicker: "Welcome back", scene: SCENE.rebuild },
    blocks: [
      { t: "p", text: "We're so happy to have you back. Everything you set up is just where you left it." },
      { t: "p", text: "Your prompts are being checked again today, so fresh answers land within a day." },
      ...(d.untried ? [{ t: "label" as const, text: "Something you haven't tried yet" }, { t: "rows" as const, items: [d.untried] }] : []),
    ],
    button: { label: "Open your workspace →", url: d.url },
    after: [closing("If there's anything we can help with, just reply."), ...signOff()],
    flow: { event: "welcome_back", details: { workspace: d.workspace, plan: d.plan, ...(d.untried ? { try: d.untried.title, try_about: d.untried.meta, try_url: d.untried.url } : {}) } },
    footer,
  });
}

// ─────────────── 3.8 new teammates ───────────────

export type TeammateData = { workspace: string; role: "admin" | "editor" | "viewer"; inviter?: string | null; brands: { name: string; visibility: number | null }[]; url: string };

/** The day someone accepts an invite: what the workspace tracks, with its current numbers. */
export function teammateWelcomeEmail(d: TeammateData, footer: Footer): Email {
  const viewer = d.role === "viewer";
  const as = d.role === "viewer" ? "a viewer" : `an ${d.role}`;
  const sub = d.inviter ? `${d.inviter} added you as ${as}.` : `You're in, as ${as}.`;
  return renderEmail({
    subject: `Welcome to ${d.workspace} on Arrowsterr`,
    preview: viewer ? "Where the reports and share links live." : "What your team tracks, and where to start.",
    title: `Welcome to ${d.workspace}`,
    sub: { text: sub },
    hero: { kicker: "Welcome", scene: SCENE.lockers },
    blocks: [
      { t: "p", text: "We're glad you're here! Arrowsterr shows how AI talks about your brands." },
      ...(d.brands.length
        ? [{ t: "label" as const, text: "What your team tracks" }, { t: "rows" as const, items: d.brands.slice(0, 5).map((b) => ({ title: b.name, ...(b.visibility !== null ? { right: `${pct(b.visibility)} of AI answers` } : {}) })) }]
        : []),
      {
        t: "p",
        text: viewer ? "Reports and share links live under Reports, so you can look any time." : "The Content Plan Inbox is where pieces get assigned to you, so it's a good place to start.",
      },
    ],
    button: { label: "Open the workspace →", url: d.url },
    after: [closing("Questions? Zippie lives in the app and knows your team's data, so ask him anything."), ...signOff()],
    flow: { event: viewer ? "team_welcome_viewer" : "team_welcome", details: { workspace: d.workspace, sub, ...numbered(d.brands, 5, (b, i) => ({ [`brand${i}`]: b.name, [`brand${i}_share`]: b.visibility !== null ? `${pct(b.visibility)} of AI answers` : null })) } },
    footer,
  });
}

/** Three days later: editors learn the Inbox, viewers learn to ask Zippie. */
export function teammateDay3Email(d: { workspace: string; role: "admin" | "editor" | "viewer"; url: string }, footer: Footer): Email {
  if (d.role === "viewer") {
    return renderEmail({
      subject: "Ask Zippie about the numbers",
      preview: "Questions about a report? Zippie answers from your team's own data.",
      title: "Ask Zippie about the numbers",
      sub: { text: `He knows everything in ${d.workspace}.` },
      hero: { kicker: "Zippie", scene: SCENE.relay },
      blocks: [
        { t: "p", text: "Zippie is the helper inside Arrowsterr. Ask him about any number, in plain words." },
        { t: "callout", text: "Why did our visibility change this week?" },
        { t: "p", text: "He answers from your team's own data, so you don't need to dig through reports." },
      ],
      button: { label: "Ask Zippie →", url: d.url },
      after: [closing("You can look all you like, and nothing changes in the workspace."), ...signOff()],
      flow: { event: "team_tips_viewer", details: { workspace: d.workspace } },
      footer,
    });
  }
  return renderEmail({
    subject: "Your Content Plan Inbox",
    preview: "Where pieces get assigned to you, and how to pick one up.",
    title: "Pick up a piece from the Inbox",
    sub: { text: `How work moves in ${d.workspace}.` },
    hero: { kicker: "Inbox", scene: SCENE.drawer },
    blocks: [
      { t: "p", text: "When someone assigns you a piece or mentions you, it lands in your Inbox." },
      { t: "p", text: "Open a piece to see its brief, and the Writer can start a draft for you." },
    ],
    button: { label: "Open the Inbox →", url: d.url },
    after: [closing("We'll email you when something new arrives, so you never miss a handoff."), ...signOff()],
    flow: { event: "team_tips", details: { workspace: d.workspace } },
    footer,
  });
}

// ─────────────── 3.9 what's new ───────────────

export type WhatsNewItem = { id: string; title: string; text: string; path: string };

/** One or two shipped features, each with a button into the workspace. Sent only when something real shipped. */
export function whatsNewEmail(d: { items: WhatsNewItem[]; app: string; month: string }, footer: Footer): Email {
  const top = d.items[0]!;
  const blocks: Block[] = [{ t: "p", text: "We've been busy building. Here's what's new, and where to find it." }];
  for (const x of d.items.slice(0, 2)) blocks.push({ t: "label", text: x.title }, { t: "p", text: x.text });
  return renderEmail({
    subject: `New in Arrowsterr: ${top.title}`,
    preview: d.items.slice(0, 2).map((x) => x.title).join(", and "),
    title: "What's new in Arrowsterr",
    sub: { text: `Fresh this ${d.month}.` },
    hero: { kicker: "What's new", scene: SCENE.exploded },
    blocks,
    button: { label: `Try ${top.title} →`, url: `${d.app}${top.path}` },
    after: [closing("Got an idea for what we should build next? Reply and tell us. We read every one."), ...signOff()],
    flow: { event: "whats_new", details: { month: d.month, title: top.title, text: top.text, preview: d.items.slice(0, 2).map((x) => x.title).join(", and "), title2: d.items[1]?.title, text2: d.items[1]?.text } },
    footer,
  });
}

// ─────────────── automations ───────────────

/** Markdown from Zippie as short email paragraphs: marks dropped, list items kept as their own lines. */
export function answerParagraphs(text: string, max = 2400): { paras: string[]; cut: boolean } {
  const plain = text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ");
  const cut = plain.length > max;
  const body = cut ? `${plain.slice(0, max).replace(/\s+\S*$/, "")}…` : plain;
  return { paras: body.split(/\n{2,}|\n(?=• )/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean), cut };
}

/** The lines its workflow has: a longer answer goes out as the app's own copy. */
const AUTO_PARAS = 30;

/** An automation's Send email step: Zippie's last answer in the run, with a link to the whole chat. */
export function automationEmail(d: { name: string; answer: string; subject?: string | null; url: string }, footer: Footer): Email {
  const { paras, cut } = answerParagraphs(d.answer);
  return renderEmail({
    subject: d.subject?.trim() || `${d.name}: Zippie's latest`,
    preview: paras[0]?.slice(0, 120) ?? "Zippie finished a run of your automation.",
    title: d.name,
    sub: { text: "Zippie finished this run for you." },
    hero: { kicker: "Automation", scene: SCENE.terminal },
    blocks: paras.map((text) => ({ t: "p" as const, text })),
    button: { label: cut ? "Read the rest in the chat →" : "Open the chat →", url: d.url },
    after: [closing("You can change what this automation does, or turn it off, in Zippie, then Automations."), ...signOff()],
    ...(paras.length > AUTO_PARAS ? {} : { flow: { event: "automation_done", details: { name: d.name, subject: d.subject?.trim() || `${d.name}: Zippie's latest`, preview: paras[0]?.slice(0, 120), button: cut ? "Read the rest in the chat →" : null, ...numbered(paras, AUTO_PARAS, (x, i) => ({ [`line${i}`]: x })) } } }),
    footer,
  });
}
