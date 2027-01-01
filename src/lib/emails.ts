// Every email Arrowsterr sends, as pure builders: data in, subject, preview line, HTML and plain text out.
// The senders (notify.ts, nudges.ts, scheduleServer.ts, freeTools.ts) load the data; scripts/email-previews.ts
// renders each one with sample data. Look and parts: src/lib/emailKit.ts.

import type { Flow } from "./claritiaFlow.ts";
import { day, fileSize, firstName, num, pct, plainError, ptsTag, renderEmail, STAGE_TAG, type Block, type Email, type EmailParts, type Scene, type Tag } from "./emailKit.ts";
import type { Lesson } from "./playbookPlan.ts";

export type Footer = EmailParts["footer"];
type PromptMove = { prompt: string; engines: string[] };

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

// ─────────────── weekly summary ───────────────

export type WeeklyBrand = {
  name: string;
  visibility: number;
  change: number | null;
  byEngine: { engine: string; visibility: number }[];
  top: { name: string; visibility: number }[];
  position?: number | null;
  sentiment?: number | null;
  gained?: PromptMove[];
  lost?: PromptMove[];
};

const WEEKLY_BRANDS = 5;
const WEEKLY_AIS = 8;
const WEEKLY_TOP = 6;

/** The summary's workflow: one brand line by line, or up to five with a few lines each. More than fit: none, so the app's own copy shows them all. */
function weeklyFlow(w: { workspace: string; brands: WeeklyBrand[]; appUrl: string }, said: { subject: string; preview: string; range: string }): Flow | undefined {
  const ais = (b: WeeklyBrand) => [...b.byEngine].sort((x, y) => y.visibility - x.visibility);
  const beside = (b: WeeklyBrand) => (b.top.length ? [...b.top, { name: b.name, visibility: b.visibility }].sort((x, y) => y.visibility - x.visibility) : []);
  const gained = (b: WeeklyBrand) => (b.gained ?? []).slice(0, 3);
  const lost = (b: WeeklyBrand) => (b.lost ?? []).slice(0, 3);
  const position = (b: WeeklyBrand) => (b.position ? String(Math.round(b.position * 10) / 10) : null);
  const sentiment = (b: WeeklyBrand) => (b.sentiment !== null && b.sentiment !== undefined ? String(Math.round(b.sentiment)) : null);
  const shares = (xs: { name: string; visibility: number }[]) => xs.map((x) => `${x.name} ${pct(x.visibility)}`).join(", ");
  const { subject, preview, range } = said;
  if (w.brands.some((b) => b.byEngine.length > WEEKLY_AIS || b.top.length >= WEEKLY_TOP) || w.brands.length > WEEKLY_BRANDS) return undefined;
  const b = w.brands[0];
  if (b && w.brands.length === 1)
    return {
      event: "weekly_summary",
      details: {
        subject, preview, range, brand: b.name, share: pct(b.visibility), app_url: w.appUrl, position: position(b), sentiment: sentiment(b),
        sub: b.change !== null ? `from ${pct(Math.round((b.visibility - b.change) * 10) / 10)} the week before (${ptsTag(b.change).text})` : null,
        ...numbered(ais(b), WEEKLY_AIS, (x, i) => ({ [`ai${i}`]: x.engine, [`ai${i}_share`]: pct(x.visibility) })),
        ...numbered(beside(b), WEEKLY_TOP, (x, i) => ({ [`top${i}`]: x.name, [`top${i}_share`]: pct(x.visibility) })),
        moved: gained(b).length || lost(b).length ? "yes" : null,
        ...numbered(gained(b), 3, (m, i) => ({ [`new${i}`]: m.prompt, [`new${i}_by`]: list(m.engines) })),
        ...numbered(lost(b), 3, (m, i) => ({ [`lost${i}`]: m.prompt, [`lost${i}_by`]: list(m.engines) })),
      },
    };
  return {
    event: "weekly_summary_brands",
    details: {
      preview, range, workspace: w.workspace, count: String(w.brands.length), app_url: w.appUrl,
      ...numbered(w.brands, WEEKLY_BRANDS, (x, i) => ({
        [`brand${i}`]: x.name,
        [`brand${i}_share`]: pct(x.visibility),
        [`brand${i}_more`]: [x.change !== null ? ptsTag(x.change).text : "", position(x) ? `position ${position(x)}` : "", sentiment(x) ? `sentiment ${sentiment(x)}` : ""].filter(Boolean).join(", "),
        [`brand${i}_ais`]: shares(ais(x).map((e) => ({ name: e.engine, visibility: e.visibility }))),
        [`brand${i}_top`]: shares(beside(x)),
        [`brand${i}_new`]: gained(x).map((m) => `"${m.prompt}" (${list(m.engines)})`).join(", "),
        [`brand${i}_lost`]: lost(x).map((m) => `"${m.prompt}" (${list(m.engines)})`).join(", "),
      })),
    },
  };
}

export function weeklyEmail(w: { workspace: string; from: Date; to: Date; brands: WeeklyBrand[]; url: string; appUrl: string }, footer: Footer): Email {
  const range = `${day(w.from)} to ${day(w.to)}`;
  const one = w.brands.length === 1 ? w.brands[0] : null;
  const lead = one ?? [...w.brands].sort((a, b) => b.visibility - a.visibility)[0];
  const blocks: Block[] = [{ t: "p", text: one ? `Here's how ${one.name} did in AI answers this week. It only takes a minute to read.` : "Here's how your brands did in AI answers this week. It only takes a minute to read." }];
  for (const b of w.brands) {
    if (!one) blocks.push({ t: "label", text: b.name });
    blocks.push({
      t: "stats",
      items: [
        { label: "Visibility", value: pct(b.visibility), ...(b.change !== null && !one ? { tag: ptsTag(b.change) } : {}) },
        ...(b.position ? [{ label: "Average position", value: String(Math.round(b.position * 10) / 10) }] : []),
        ...(b.sentiment !== null && b.sentiment !== undefined ? [{ label: "Sentiment", value: String(Math.round(b.sentiment)) }] : []),
      ],
    });
    if (b.byEngine.length) {
      blocks.push({ t: "label", text: one ? "By AI model" : `${b.name} by AI model` });
      blocks.push({ t: "bars", items: [...b.byEngine].sort((x, y) => y.visibility - x.visibility).map((e) => ({ name: e.engine, value: e.visibility })) });
    }
    if (b.top.length) {
      blocks.push({ t: "label", text: "Named most next to you" });
      const rows = [...b.top.map((t) => ({ name: t.name, value: t.visibility, muted: true })), { name: b.name, value: b.visibility, you: true }].sort((x, y) => y.value - x.value);
      blocks.push({ t: "bars", items: rows });
    }
    const moves = [
      ...(b.gained ?? []).slice(0, 3).map((m) => ({ title: m.prompt, meta: `Named by ${list(m.engines)}`, tag: { text: "New", tone: "good" } as Tag })),
      ...(b.lost ?? []).slice(0, 3).map((m) => ({ title: m.prompt, meta: `${list(m.engines)} stopped naming ${one ? "you" : b.name}`, tag: { text: "Lost", tone: "bad" } as Tag })),
    ];
    if (moves.length) blocks.push({ t: "label", text: "Prompts this week" }, { t: "rows", items: moves });
  }
  const gained = w.brands.reduce((n, b) => n + (b.gained?.length ?? 0), 0);
  const lost = w.brands.reduce((n, b) => n + (b.lost?.length ?? 0), 0);
  const bestEngine = [...lead.byEngine].sort((a, b) => b.visibility - a.visibility)[0]?.engine;
  const preview = [bestEngine ? `${bestEngine} named ${one ? "you" : lead.name} most.` : "", gained || lost ? `${plural(gained, "new prompt")}, ${num(lost)} lost.` : ""].filter(Boolean).join(" ") || `How AI answers talked about ${w.workspace} this week.`;
  const change = lead.change;
  const subject = one
    ? `${one.name}: ${pct(one.visibility)} of AI answers this week${change !== null && Math.abs(change) >= 0.1 ? `, ${change > 0 ? "up" : "down"} ${Math.abs(Math.round(change * 10) / 10)}` : ""}`
    : `Your week in AI answers: ${w.workspace}`;
  return renderEmail({
    subject,
    preview,
    hero: { kicker: `Weekly summary, ${range}`, scene: { name: "stack", alt: "Zippie, the Arrowsterr mascot, beside layers stacking neatly into place" } },
    title: one ? `${one.name} is in ${pct(one.visibility)} of AI answers` : `Your week in AI answers`,
    ...(one && change !== null ? { sub: { text: `from ${pct(Math.round((one.visibility - change) * 10) / 10)} the week before`, tag: ptsTag(change) } } : !one ? { sub: { text: `${w.brands.length} brands in ${w.workspace}` } } : {}),
    blocks,
    button: { label: "See this week →", url: w.url },
    link: { label: "Open Arrowsterr", url: w.appUrl },
    after: [closing("Have a lovely week, and we'll see you next Monday with a fresh summary."), ...signOff()],
    flow: weeklyFlow(w, { subject, preview, range }),
    footer,
  });
}

// ─────────────── visibility alert ───────────────

export type AlertData = {
  brand: string;
  day: Date;
  you: number;
  before: number;
  overtaken?: { name: string; visibility: number; before: number } | null;
  engines: { engine: string; now: number; was: number }[];
  lost?: PromptMove[];
  url: string;
};

export function alertEmail(a: AlertData, footer: Footer): Email {
  const change = Math.round((a.you - a.before) * 10) / 10;
  const o = a.overtaken;
  const moved = [...a.engines].filter((e) => Math.abs(e.now - e.was) >= 0.5).sort((x, y) => Math.abs(y.now - y.was) - Math.abs(x.now - x.was));
  const biggest = moved[0];
  const title = o ? `${o.name} passed ${a.brand} in AI answers` : `${a.brand}'s AI visibility ${change < 0 ? "fell" : "rose"} ${Math.abs(change)} points`;
  const preview = `Visibility ${change < 0 ? "fell" : change > 0 ? "rose" : "held"}${change ? ` ${Math.abs(change)} points` : ""} to ${pct(a.you)}${biggest ? `, mostly in ${biggest.engine}` : ""}.`;
  const blocks: Block[] = [
    { t: "p", text: o || change < 0 ? "Heads up: something moved in today's AI answers. Here's what changed, so you can act early." : "Good news from today's check! Here's what moved." },
    {
      t: "stats",
      items: [
        { label: "Before", value: pct(a.before) },
        { label: "Today", value: pct(a.you), tag: ptsTag(change) },
        ...(o ? [{ label: `${o.name} today`, value: pct(o.visibility), tag: { ...ptsTag(o.visibility - o.before), tone: "neutral" as const } }] : []),
      ],
    },
  ];
  if (moved.length) {
    blocks.push({ t: "label", text: "Changes by AI" }, { t: "rows", items: moved.slice(0, 5).map((e) => ({ title: e.engine, meta: `${pct(e.was)} to ${pct(e.now)}`, tag: ptsTag(e.now - e.was) })) });
  }
  if (a.lost?.length) {
    blocks.push({ t: "label", text: "Lost prompts" }, { t: "rows", items: a.lost.slice(0, 3).map((m) => ({ title: m.prompt, meta: `${list(m.engines)} stopped naming you` })) });
  }
  return renderEmail({
    subject: title,
    preview,
    hero: { kicker: `Visibility alert, ${day(a.day)}`, scene: { name: "phosphor", alt: "Zippie, the Arrowsterr mascot, beside a grid of lights blinking on" } },
    title,
    blocks,
    button: { label: "See what changed →", url: a.url },
    after: [closing(o || change < 0 ? "Dips like this are common, and they often turn around once a page answers the question better." : "Nice work. Keep doing what got you here."), ...signOff()],
    flow: { event: o ? "alert_passed" : change < 0 ? "alert_down" : "alert_up", details: { brand: a.brand, day: day(a.day), preview, points: Math.abs(change), before: pct(a.before), now: pct(a.you), change: ptsTag(change).text, ...(o ? { rival: o.name, rival_share: pct(o.visibility), rival_change: ptsTag(o.visibility - o.before).text } : {}), ...numbered(moved, 5, (e, i) => ({ [`ai${i}`]: e.engine, [`ai${i}_was`]: `${pct(e.was)} to ${pct(e.now)}`, [`ai${i}_change`]: ptsTag(e.now - e.was).text })), ...numbered(a.lost ?? [], 3, (m, i) => ({ [`lost${i}`]: m.prompt, [`lost${i}_by`]: list(m.engines) })) } },
    footer,
  });
}

// ─────────────── content brief ───────────────

export type BriefData = {
  ok: boolean;
  keyword: string;
  volume?: number | null;
  difficulty?: number | null;
  stage?: string | null;
  outline?: string[];
  terms?: number;
  questions?: number;
  error?: string | null;
  tasks?: number;
  url: string;
};

export function briefEmail(b: BriefData, footer: Footer): Email {
  const kw = `"${b.keyword}"`;
  if (!b.ok) {
    return renderEmail({
      subject: `Your brief for ${kw} didn't finish`,
      preview: `${b.tasks ? `${plural(b.tasks, "task")} ${b.tasks === 1 ? "is" : "are"} back in your plan. ` : ""}Try again in a few minutes.`,
      hero: { kicker: "Content brief", scene: { name: "patch", alt: "Zippie, the Arrowsterr mascot, beside a patch panel getting its cables plugged back in" } },
      title: `Your brief for ${kw} didn't finish`,
      blocks: [{ t: "p", text: "Sorry about this one. It's usually a short hiccup, so trying again in a few minutes often works." }, { t: "callout", text: plainError(b.error) }, ...(b.tasks ? [{ t: "rows" as const, items: [{ title: "Returned tasks", meta: "Back in this month's plan", tag: { text: plural(b.tasks, "task"), tone: "good" as const } }] }] : [])],
      button: { label: "Try again →", url: b.url },
      after: [closing("If it keeps happening, reply to this email and we'll look into it for you."), ...signOff()],
      flow: { event: "brief_failed", details: { keyword: b.keyword, reason: plainError(b.error), returned: b.tasks ? plural(b.tasks, "task") : null, preview: b.tasks ? `${plural(b.tasks, "task")} ${b.tasks === 1 ? "is" : "are"} back in your plan. Try again in a few minutes.` : null } },
      footer,
    });
  }
  const extras = [b.terms ? plural(b.terms, "term") + " to use" : "", b.questions ? plural(b.questions, "question") + " people ask" : ""].filter(Boolean);
  const stage = b.stage ? STAGE_TAG[b.stage] : undefined;
  const stats = [
    ...(b.volume !== null && b.volume !== undefined ? [{ label: "Search volume", value: num(b.volume) }] : []),
    ...(b.difficulty !== null && b.difficulty !== undefined ? [{ label: "Difficulty", value: String(b.difficulty) }] : []),
    ...(stage ? [{ label: "Stage", value: stage.text }] : []),
  ];
  const blocks: Block[] = [{ t: "p", text: "Your brief is done! It has everything you need to start writing with confidence." }];
  if (stats.length) blocks.push({ t: "stats", items: stats });
  if (b.outline?.length) blocks.push({ t: "label", text: "Outline" }, { t: "rows", items: b.outline.slice(0, 5).map((h, i) => ({ title: `${i + 1}. ${h}` })) });
  blocks.push({ t: "small", text: `Also inside: search intent${extras.length ? `, ${list(extras)}` : " and the terms to use"}.` });
  const preview = b.outline?.length ? `${plural(b.outline.length, "section")} in the outline${extras.length ? `, ${list(extras)}` : ""}.` : "Search intent, what to cover and the terms to use.";
  return renderEmail({
    subject: `Your brief for ${kw} is ready`,
    preview,
    hero: { kicker: "Content brief", scene: { name: "riffle", alt: "Zippie, the Arrowsterr mascot, beside a box of files flipping open" } },
    title: `Your brief for ${kw} is ready`,
    blocks,
    button: { label: "Open the brief →", url: b.url },
    after: [closing("Happy writing! You can ask Zippie to draft any section when you'd like a head start."), ...signOff()],
    flow: { event: "brief_ready", details: { keyword: b.keyword, preview, volume: b.volume !== null && b.volume !== undefined ? num(b.volume) : null, difficulty: b.difficulty, stage: stage?.text, inside: `search intent${extras.length ? `, ${list(extras)}` : " and the terms to use"}`, ...numbered(b.outline ?? [], 5, (h, i) => ({ [`part${i}`]: `${i}. ${h}` })) } },
    footer,
  });
}

// ─────────────── Content Plan ───────────────

export type PlanData = {
  ok: boolean;
  site: string; // the domain
  pages?: { keyword: string; volume: number; stage: string; update?: boolean }[];
  error?: string | null;
  url: string;
};

const STAGE_ORDER: Record<string, number> = { bofu: 0, mofu: 1, tofu: 2 };

export function planEmail(p: PlanData, footer: Footer): Email {
  if (!p.ok) {
    return renderEmail({
      subject: `Your Content Plan for ${p.site} didn't finish`,
      preview: "Your plan credit came back. Try again in a few minutes.",
      hero: { kicker: "Content Plan", scene: { name: "patch", alt: "Zippie, the Arrowsterr mascot, beside a patch panel getting its cables plugged back in" } },
      title: `Your Content Plan for ${p.site} didn't finish`,
      blocks: [{ t: "p", text: "Sorry about this one. Your plan credit is back, so you can start again whenever you like." }, { t: "callout", text: plainError(p.error) }, { t: "rows", items: [{ title: "Returned plan credit", meta: "You can start again right away", tag: { text: "1 plan", tone: "good" } }] }],
      button: { label: "Try again →", url: p.url },
      after: [closing("If it keeps happening, reply to this email and we'll look into it for you."), ...signOff()],
      flow: { event: "content_plan_failed", details: { site: p.site, reason: plainError(p.error) } },
      footer,
    });
  }
  const pages = p.pages ?? [];
  const count = (s: string) => pages.filter((x) => x.stage === s && !x.update).length;
  const fresh = pages.filter((x) => !x.update);
  const first = [...pages].sort((a, b) => (STAGE_ORDER[a.stage] ?? 3) - (STAGE_ORDER[b.stage] ?? 3) || b.volume - a.volume).slice(0, 5);
  const blocks: Block[] = [];
  if (pages.length) {
    blocks.push({ t: "p", text: "Good news: your Content Plan is done! Start at the top, since those pages are closest to a sale." });
    blocks.push({
      t: "stats",
      items: [
        { label: "Pages", value: num(fresh.length) },
        { label: "Ready to buy", value: num(count("bofu")) },
        { label: "Comparing", value: num(count("mofu")) },
        { label: "Learning", value: num(count("tofu")) },
      ],
    });
    blocks.push({
      t: "label",
      text: "Write these first",
    }, {
      t: "rows",
      items: first.map((x) => ({ title: x.keyword, meta: x.update ? "Update this page" : `${num(x.volume)} searches a month`, tag: x.update ? { text: "Update", tone: "spark" as const } : (STAGE_TAG[x.stage] ?? { text: x.stage, tone: "neutral" as const }) })),
    });
  } else {
    blocks.push({ t: "p", text: `Arrowsterr finished researching ${p.site}. Your plan of pages to write and update is waiting, closest to a sale first.` });
  }
  const top = first.find((x) => !x.update);
  return renderEmail({
    subject: `Your Content Plan for ${p.site} is ready`,
    preview: pages.length ? `${plural(fresh.length, "page")}, ${num(count("bofu"))} ready to buy.${top ? ` Start with ${top.keyword}.` : ""}` : "Your plan of pages to write and update is waiting.",
    hero: { kicker: "Content Plan", scene: { name: "format", alt: "Zippie, the Arrowsterr mascot, smiling beside lines of a page snapping into order" } },
    title: `Your Content Plan for ${p.site} is ready`,
    blocks,
    button: { label: "Open the Content Plan →", url: p.url },
    after: [closing("A good rule is to write one page a week, so the plan keeps moving without taking over your week."), ...signOff()],
    ...(pages.length ? { flow: { event: "content_plan_ready", details: { site: p.site, preview: `${plural(fresh.length, "page")}, ${num(count("bofu"))} ready to buy.${top ? ` Start with ${top.keyword}.` : ""}`, pages: num(fresh.length), ready_to_buy: num(count("bofu")), comparing: num(count("mofu")), learning: num(count("tofu")), ...numbered(first, 5, (x, i) => ({ [`page${i}`]: x.keyword, [`page${i}_about`]: x.update ? "Update this page" : `${num(x.volume)} searches a month`, [`page${i}_kind`]: x.update ? "Update" : (STAGE_TAG[x.stage]?.text ?? x.stage) })) } } } : {}),
    footer,
  });
}

// ─────────────── trial and tasks ───────────────

/** Details for a list, numbered from 1: the first `max` items. */
export const numbered = <T>(items: T[], max: number, of: (x: T, i: number) => Flow["details"]): Flow["details"] => Object.assign({}, ...items.slice(0, max).map((x, i) => of(x, i + 1)));

export type TrialData = {
  workspace: string;
  days: number;
  ends: Date;
  visibility?: number | null;
  prompts?: number;
  briefs?: number;
  plans: { name: string; tagline: string; price: number }[];
  /** Things the trial includes that nobody in the workspace has tried yet, each with why it's worth a look. */
  untried?: { title: string; meta: string; url: string }[];
  url: string;
};

export function trialEmail(t: TrialData, footer: Footer): Email {
  const left = `${t.days} day${t.days === 1 ? "" : "s"}`;
  const found = [
    ...(t.visibility !== null && t.visibility !== undefined ? [{ label: "Visibility", value: pct(t.visibility) }] : []),
    ...(t.prompts ? [{ label: "Prompts tracked", value: num(t.prompts) }] : []),
    ...(t.briefs ? [{ label: "Briefs", value: num(t.briefs) }] : []),
  ];
  const blocks: Block[] = [
    { t: "p", text: `We hope you've enjoyed exploring Arrowsterr with ${t.workspace}! It ends on ${day(t.ends)}.` },
    { t: "p", text: "After that the workspace is read-only until you pick a plan, and prompts stop being checked." },
    { t: "p", text: "Nothing is deleted, so you can come back anytime." },
  ];
  if (found.length) blocks.push({ t: "label", text: "What your trial found" }, { t: "stats", items: found });
  if (t.untried?.length) blocks.push({ t: "label", text: "Still in your trial" }, { t: "rows", items: t.untried.map((x) => ({ title: x.title, meta: x.meta, url: x.url })) });
  blocks.push({ t: "label", text: "Plans" }, { t: "rows", items: t.plans.map((p) => ({ title: p.name, meta: p.tagline, right: `$${num(p.price)} a month` })) });
  return renderEmail({
    subject: `${left} left on your Arrowsterr trial`,
    preview: "Pick a plan to keep every AI checked daily. Nothing is deleted.",
    title: `${left} left on your trial`,
    sub: { text: `Your trial ends on ${day(t.ends)}.` },
    hero: { kicker: "Trial", scene: { name: "slow", alt: "Zippie, the Arrowsterr mascot, beside a conveyor belt that slows down" } },
    blocks,
    button: { label: "Pick a plan →", url: t.url },
    flow: {
      event: "trial_ending",
      details: {
        left,
        ends: day(t.ends),
        workspace: t.workspace,
        found: found.length ? "yes" : null,
        visibility: found.find((x) => x.label === "Visibility")?.value,
        prompts: t.prompts ? num(t.prompts) : null,
        briefs: t.briefs ? num(t.briefs) : null,
        ...numbered(t.untried ?? [], 4, (x, i) => ({ [`try${i}`]: x.title, [`try${i}_about`]: x.meta, [`try${i}_url`]: x.url })),
        ...numbered(t.plans, 4, (p, i) => ({ [`plan${i}`]: p.name, [`plan${i}_about`]: p.tagline, [`plan${i}_price`]: `$${num(p.price)} a month` })),
      },
    },
    after: [{ t: "small", text: "Not sure which plan fits? Write to support@arrowsterr.com and we'll help you choose." }, ...signOff()],
    footer,
  });
}

export type TasksData = { workspace: string; used: number; limit: number; plan: string; resets: Date; packs: { tasks: number; price: number }[]; credits: number; url: string };

export function tasksEmail(t: TasksData, footer: Footer): Email {
  const left = Math.max(0, t.limit - t.used);
  const share = Math.round((t.used / (t.limit || 1)) * 100);
  return renderEmail({
    subject: `${num(left)} tasks left this month`,
    preview: `You've used ${share}% of ${t.plan}'s tasks. They reset ${day(t.resets)}.`,
    title: `${num(left)} tasks left this month`,
    sub: { text: `Your team in ${t.workspace} has been busy.` },
    hero: { kicker: "Usage", scene: { name: "cabinet", alt: "Zippie, the Arrowsterr mascot, beside a rack of server blades sliding out" } },
    blocks: [
      { t: "p", text: `You've used ${share}% of this month's tasks on ${t.plan}. They reset on ${day(t.resets)}.` },
      { t: "p", text: "Need more before then? A task pack keeps you going, and pack tasks never expire." },
      { t: "meter", used: t.used, limit: t.limit, left: `${num(t.used)} of ${num(t.limit)} used on ${t.plan}`, right: `Resets ${day(t.resets)}` },
      ...(t.credits ? [{ t: "small" as const, text: `You also have ${plural(t.credits, "pack task")}.` }] : []),
      { t: "label", text: "Task packs" },
      { t: "rows", items: t.packs.map((p) => ({ title: `${num(p.tasks)} tasks`, meta: "Never expire", right: `$${num(p.price)}` })) },
    ],
    button: { label: "Buy tasks →", url: t.url },
    after: [closing("Thanks for putting Arrowsterr to work. It's great to see your team using it so much."), ...signOff()],
    flow: { event: "tasks_low", details: { workspace: t.workspace, left: num(left), percent: `${share}%`, plan: t.plan, resets: day(t.resets), used: num(t.used), limit: num(t.limit), packs: t.credits ? plural(t.credits, "pack task") : null, ...numbered(t.packs, 5, (p, i) => ({ [`pack${i}`]: `${num(p.tasks)} tasks`, [`pack${i}_price`]: `$${num(p.price)}` })) } },
    footer,
  });
}

// ─────────────── getting started (src/lib/nurture.ts) ───────────────
// The first weeks of a new workspace: one email at a time, each with one thing to do, skipped once it's done.
// Each one opens with a Signal Blue hero (an animated scene with Zippie, a title and one big visual), a few warm
// lines that say why the step helps, one short list, a button and a friendly last line. Voice: CLAUDE.md, warm voice.

export type Sign = { name: string; role?: string };
/** "Talk soon," and who it's from: a real person when one is set (NURTURE_SIGN_NAME), else Zippie and the team. */
export const signOff = (s?: Sign | null): Block[] => [{ t: "sign", lead: "Talk soon,", name: s?.name ?? "Zippie and the Arrowsterr team", ...(s?.role ? { role: s.role } : {}) }];
const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
/** The friendly last line under the button. */
export const closing = (text: string): Block => ({ t: "small", text });

export type WelcomeData = {
  brand?: string | null;
  steps: { title: string; meta?: string; done: boolean }[];
  trialEnds?: Date | null;
  url: string;
  sign?: Sign | null;
};

export function welcomeEmail(w: WelcomeData, footer: Footer): Email {
  const hi = firstName(footer.name) ? `, ${firstName(footer.name)}` : "";
  const done = w.steps.filter((x) => x.done).length;
  return renderEmail({
    subject: w.brand ? `Welcome${hi}! Your first AI answers for ${w.brand} are on the way` : hi ? `Welcome${hi}! See what ChatGPT says about your brand` : "See what ChatGPT says about your brand",
    preview: w.brand ? "First numbers from every AI, usually within a day." : "Add your website to see how often AI names you.",
    title: w.brand ? `Welcome! ${w.brand}'s first AI answers land within a day` : "Welcome! Let's see what AI says about you",
    sub: { text: w.trialEnds ? `Free trial until ${day(w.trialEnds)}. No card needed.` : "Here's your first week." },
    hero: {
      kicker: "Welcome",
      scene: w.brand ? { name: "welcome", alt: "Zippie, the Arrowsterr mascot, smiling beside tiles that slide into place" } : { name: "plug", alt: "Zippie, the Arrowsterr mascot, beside a plug lifting toward a socket" },
      visual: { k: "progress", done, total: w.steps.length, label: `${done} of ${w.steps.length} done` },
    },
    blocks: [
      ...((w.brand
        ? [
            { t: "p", text: `We're so glad you're here! We're already asking every AI about ${w.brand}.` },
            { t: "p", text: "Answers usually land within a day. Check your prompts meanwhile, since they shape your score." },
          ]
        : [
            { t: "p", text: "We're so glad you're here! Add your website to get started." },
            { t: "p", text: "Arrowsterr suggests your prompts and competitors, so you never start from a blank page." },
          ]) as Block[]),
      { t: "steps", items: w.steps },
    ],
    button: { label: w.brand ? "Open your workspace →" : "Add your brand →", url: w.url },
    flow: {
      event: w.brand ? "tips_welcome" : "tips_welcome_no_brand",
      details: { hi, brand: w.brand, done, sub: w.trialEnds ? `Free trial until ${day(w.trialEnds)}. No card needed.` : null, ...numbered(w.steps, 5, (x, i) => ({ [`mark${i}`]: x.done ? "✓" : String(i) })) },
    },
    after: [closing("If you get stuck on anything, just reply and our team will help."), ...signOff(w.sign)],
    footer,
  });
}

export function noBrandEmail(n: { url: string; sign?: Sign | null }, footer: Footer): Email {
  return renderEmail({
    subject: "Your first AI visibility score takes 2 minutes",
    preview: "Paste your website. Arrowsterr suggests the prompts and competitors.",
    title: "2 minutes to your first AI visibility score",
    sub: { text: "Your workspace is ready. It just needs a brand." },
    hero: { kicker: "Quick setup", scene: { name: "plug", alt: "Zippie, the Arrowsterr mascot, beside a plug lifting toward a socket" }, visual: { k: "big", value: "2 min", label: "from your website to your first score" } },
    blocks: [
      { t: "p", text: "All it takes is your website. Arrowsterr suggests prompts and competitors from it." },
      { t: "p", text: "You can change any of them later, so there's no pressure to get it perfect." },
      {
        t: "steps",
        items: [
          { title: "Website", meta: "Paste your homepage address", done: false },
          { title: "Prompts and competitors", meta: "Suggested for you, and easy to edit", done: false },
          { title: "First AI answers", meta: "Usually within a day", done: false },
        ],
      },
    ],
    button: { label: "Add your brand →", url: n.url },
    flow: { event: "tips_add_brand", details: {} },
    after: [closing("Happy to help if anything feels unclear. Just reply to this email."), ...signOff(n.sign)],
    footer,
  });
}

/** The bars' names and shares, most first. */
const barDetails = (bars: { name: string; value: number }[]) => numbered(bars, 4, (b, i) => ({ [`brand${i}`]: b.name, [`share${i}`]: pct(b.value) }));

export type FirstLookData = {
  brand: string;
  visibility: number;
  answers: number;
  top: { name: string; visibility: number }[];
  example?: { engine: string; prompt: string; names: string[]; youNamed: boolean } | null;
  url: string;
};

export function firstLookEmail(f: FirstLookData, footer: Footer): Email {
  const leader = f.top[0];
  const behind = Boolean(leader && leader.visibility > f.visibility);
  const bars = f.top.length ? [...f.top.slice(0, 3).map((t) => ({ name: t.name, value: t.visibility, muted: true })), { name: f.brand, value: f.visibility, you: true }].sort((a, b) => b.value - a.value) : [];
  const blocks: Block[] =
    behind && leader
      ? [
          { t: "p", text: "Your first answers are in! A first look usually shows a few gaps, and that's what it's for." },
          { t: "p", text: `${leader.name} leads for now. Here's one answer where AI skipped ${f.brand}, so you can see what to fix.` },
        ]
      : [
          { t: "p", text: `Your first answers are in, and ${f.brand} leads so far!` },
          { t: "p", text: "It's worth keeping an eye on, because AI answers shift from week to week." },
        ];
  if (f.top.length) {
    blocks.push({ t: "label", text: "Top brands" });
    blocks.push({ t: "bars", items: bars });
  }
  if (f.example) {
    blocks.push({ t: "label", text: f.example.youNamed ? "Sample answer" : "Missed answer" });
    blocks.push({
      t: "answer",
      engine: f.example.engine,
      prompt: f.example.prompt,
      items: f.example.names.slice(0, 3).map((n) => ({ name: n, you: n.toLowerCase() === f.brand.toLowerCase() })),
      ...(f.example.youNamed ? {} : { missing: f.brand }),
    });
  }
  return renderEmail({
    subject: behind && leader ? `${leader.name} shows up in AI answers more than ${f.brand}` : `${f.brand} is in ${pct(f.visibility)} of AI answers so far`,
    preview: behind && leader ? `${leader.name} is in ${pct(leader.visibility)} of answers. ${f.brand} is in ${pct(f.visibility)}.` : `From your first ${num(f.answers)} answers.`,
    title: behind ? "Here's who AI recommends instead of you" : `AI names ${f.brand} more than anyone so far`,
    sub: { text: `From your first ${num(f.answers)} AI answers.` },
    hero: {
      kicker: "First look",
      scene: { name: "dish", alt: "Zippie, the Arrowsterr mascot, beside a satellite dish turning to listen" },
      visual: leader ? { k: "duel", you: { name: f.brand, value: pct(f.visibility) }, them: { name: leader.name, value: pct(leader.visibility) } } : { k: "big", value: pct(f.visibility), label: "of AI answers name you" },
    },
    blocks,
    button: { label: "See every answer →", url: f.url },
    flow: {
      event: behind ? "tips_first_look_behind" : "tips_first_look_leading",
      details: {
        brand: f.brand,
        share: pct(f.visibility),
        answers: num(f.answers),
        rival: leader?.name,
        rival_share: leader ? pct(leader.visibility) : null,
        ...barDetails(bars),
        // The words around it say AI skipped the brand, or named it: an answer that doesn't fit is left out.
        ...(f.example && f.example.youNamed !== behind
          ? { engine: f.example.engine, question: f.example.prompt, named: f.example.names.slice(0, 3).map((n, i) => `${i + 1}. ${n}`).join("  ") }
          : {}),
      },
    },
    after: [closing("Pages that answer questions like these are usually how brands climb."), ...signOff()],
    footer,
  });
}

export type PromptsData = { brand: string; count: number; limit: number; ideas: { prompt: string; stage: string }[]; url: string };

export function promptsEmail(p: PromptsData, footer: Footer): Email {
  return renderEmail({
    subject: "The questions your buyers ask AI",
    preview: `${p.brand} tracks ${plural(p.count, "prompt")}. A few more give you a truer score.`,
    title: "Add the questions your buyers ask AI",
    sub: { text: "More prompts, truer score." },
    hero: { kicker: "Prompts", scene: { name: "query", alt: "Zippie, the Arrowsterr mascot, thinking beside a big question mark" }, visual: { k: "big", value: `${num(p.count)}/${num(p.limit)}`, label: "prompts tracked" } },
    blocks: [
      { t: "p", text: `${p.brand} tracks ${plural(p.count, "prompt")} so far, which is a good start.` },
      { t: "p", text: "A few more give you a truer score, since one answer can swing a small sample a lot." },
      ...(p.ideas.length ? [{ t: "label" as const, text: "Prompt ideas" }, { t: "rows" as const, items: p.ideas.map((x) => ({ title: x.prompt, tag: STAGE_TAG[x.stage] ?? { text: x.stage, tone: "neutral" as const } })) }] : []),
    ],
    button: { label: "Add prompts →", url: p.url },
    flow: {
      event: "tips_prompts",
      details: { brand: p.brand, prompts: plural(p.count, "prompt"), count: num(p.count), limit: num(p.limit), ...numbered(p.ideas, 4, (x, i) => ({ [`idea${i}`]: x.prompt, [`stage${i}`]: STAGE_TAG[x.stage]?.text ?? x.stage })) },
    },
    after: [closing("A good rule is to add the ones that sound like your buyers and skip the rest."), ...signOff()],
    footer,
  });
}

export type ZippieData = { brand: string; competitor?: string | null; question: string; taskCost: number; tasks: number; url: string };

/** The question Zippie's box opens with: why the top competitor leads, or what to do first. */
export const zippieQuestion = (brand: string, competitor?: string | null) =>
  competitor ? `Why does AI recommend ${competitor} more often than ${brand}, and what should we change first?` : `What should ${brand} do first to show up in more AI answers?`;

export function zippieEmail(z: ZippieData, footer: Footer): Email {
  return renderEmail({
    subject: z.competitor ? `Ask Zippie why AI picks ${z.competitor}` : `Meet Zippie, your helper inside Arrowsterr`,
    preview: "He reads your answers and competitors, so you can ask in plain words.",
    title: "Meet Zippie, your helper inside Arrowsterr",
    sub: { text: `He knows ${z.brand}'s answers, prompts and competitors.` },
    hero: { kicker: "Meet Zippie", scene: { name: "relay", alt: "Zippie, the Arrowsterr mascot, smiling beside a hub whose paths light up tile by tile" } },
    blocks: [
      { t: "p", text: "Zippie is the assistant built into Arrowsterr. He knows all your workspace's data." },
      { t: "p", text: "Ask him anything, like you'd ask a teammate. We've typed a first question in for you." },
      { t: "label", text: "Your first question" },
      { t: "callout", text: z.question },
      { t: "label", text: "What else he can do" },
      {
        t: "rows",
        items: [
          { title: "Pull apart a competitor", meta: "Where they're named, and the sources AI trusts for them" },
          { title: "Write a page for a missed question", meta: "A full draft in your brand's voice" },
          { title: "Check a page for problems", meta: "Titles, speed, structured data and links" },
          { title: "Look up keywords and websites", meta: "Searches a month, and what a competitor ranks for" },
        ],
      },
      { t: "small", text: `A question usually uses ${plural(z.taskCost, "task")} of the ${num(z.tasks)} in your trial, so there's lots of room to explore.` },
    ],
    button: { label: "Ask Zippie →", url: z.url },
    flow: { event: "tips_zippie", details: { brand: z.brand, subject: z.competitor ? `Ask Zippie why AI picks ${z.competitor}` : null, question: z.question, cost: plural(z.taskCost, "task"), tasks: num(z.tasks) } },
    after: [closing("Zippie never changes your site on his own. You approve every fix before it goes live."), ...signOff()],
    footer,
  });
}

export type FirstDraftData = { brand: string; piece?: { keyword: string; volume?: number | null; stage?: string | null } | null; draftsPerBrand: number; voice: boolean; url: string; voiceUrl: string; trial?: boolean };

export function firstDraftEmail(d: FirstDraftData, footer: Footer): Email {
  const blocks: Block[] = [
    { t: "p", text: "Your Content Plan is ready! The quickest way to see it work is to draft its top piece." },
    { t: "p", text: `The Writer researches, outlines and writes in ${d.brand}'s voice, so you skip the blank page.` },
  ];
  if (d.piece) {
    blocks.push(
      { t: "label", text: "Top of your plan" },
      {
        t: "rows",
        items: [{ title: d.piece.keyword, ...(d.piece.volume ? { meta: `${num(d.piece.volume)} searches a month` } : {}), ...(d.piece.stage && STAGE_TAG[d.piece.stage] ? { tag: STAGE_TAG[d.piece.stage] } : {}) }],
      },
    );
  }
  if (!d.voice) blocks.push({ t: "callout", text: "Tip: add a few pages you love under Tone of voice, so the draft sounds like you." });
  return renderEmail({
    subject: d.piece ? `Your first draft: ${d.piece.keyword}` : "Write your first draft with Arrowsterr",
    preview: d.trial === false ? `Research, outline and article in ${d.brand}'s voice.` : `Research, outline and article in ${d.brand}'s voice. Your trial includes ${plural(d.draftsPerBrand, "draft")} per brand.`,
    title: "Write your first draft in your own voice",
    sub: { text: d.trial === false ? "Start with the top piece on your plan." : `Your trial includes ${plural(d.draftsPerBrand, "draft")} for each brand.` },
    hero: { kicker: "First draft", scene: { name: "laptop", alt: "Zippie, the Arrowsterr mascot, beside a laptop with its lid opening" } },
    blocks,
    button: { label: "Write the draft →", url: d.url },
    flow: {
      event: d.trial === false ? "tips_first_draft_plan" : "tips_first_draft",
      details: {
        brand: d.brand,
        drafts: plural(d.draftsPerBrand, "draft"),
        subject: d.piece ? `Your first draft: ${d.piece.keyword}` : null,
        piece: d.piece?.keyword,
        searches: d.piece?.volume ? `${num(d.piece.volume)} searches a month` : null,
        stage: d.piece?.stage ? STAGE_TAG[d.piece.stage]?.text : null,
        voice_url: d.voice ? null : d.voiceUrl,
      },
    },
    ...(d.voice ? {} : { link: { label: "Set your tone of voice", url: d.voiceUrl } }),
    after: [closing("We'll email you when the draft is ready, so you can get on with your day while it writes."), ...signOff()],
    footer,
  });
}

export type CompetitorSite = { name: string; domain: string };
const siteAbout = (c: CompetitorSite) => (c.name.toLowerCase() === c.domain ? "Their keywords, top pages and traffic" : `${c.name}: keywords, top pages and traffic`);
export type ResearchData = { brand: string; competitors: CompetitorSite[]; taskCost: number; tasks: number; app: string };

/** Research in the trial: what the brand's competitors rank for on Google, one click from each name. */
export function researchEmail(d: ResearchData, footer: Footer): Email {
  const top = d.competitors[0];
  const domainUrl = (x: string) => `${d.app}/research/domains?q=${encodeURIComponent(x)}`;
  const blocks: Block[] = [
    { t: "p", text: "Arrowsterr has Google research too, right next to your AI answers." },
    { t: "p", text: "It helps to start with a competitor, since their best pages show what your buyers search for." },
  ];
  if (d.competitors.length) {
    blocks.push(
      { t: "label", text: "Your competitors" },
      { t: "rows", items: d.competitors.slice(0, 3).map((c) => ({ title: c.domain, meta: siteAbout(c), url: domainUrl(c.domain) })) },
    );
  }
  blocks.push(
    { t: "label", text: "Also in Research" },
    {
      t: "rows",
      items: [
        { title: "Keyword research", meta: "Searches a month, how hard it is to rank, and related ideas", url: `${d.app}/research/keywords` },
        { title: "Backlinks", meta: "The sites that link to a page, so you know who to ask next", url: `${d.app}/research/backlinks` },
        { title: "Keyword gap", meta: "Searches a competitor shows up for on Google where you don't", url: `${d.app}/research/competitors` },
      ],
    },
    { t: "small", text: `A lookup uses ${plural(d.taskCost, "task")} of the ${num(d.tasks)} in your trial, so you can try plenty.` },
  );
  return renderEmail({
    subject: top ? `See what ${top.domain} ranks for on Google` : "See what your competitors rank for on Google",
    preview: "Keywords, top pages and backlinks for any website, inside your trial.",
    title: "See what your competitors rank for",
    sub: { text: `Keyword and website research is in your trial for ${d.brand}.` },
    hero: { kicker: "Research", scene: { name: "loupe", alt: "Zippie, the Arrowsterr mascot, beside a magnifying glass sweeping over a page" } },
    blocks,
    button: top ? { label: `Look up ${top.domain} →`, url: domainUrl(top.domain) } : { label: "Open Research →", url: `${d.app}/research/domains` },
    flow: {
      event: "tips_research",
      details: {
        brand: d.brand,
        subject: top ? `See what ${top.domain} ranks for on Google` : null,
        button: top ? `Look up ${top.domain} →` : null,
        cost: plural(d.taskCost, "task"),
        tasks: num(d.tasks),
        ...numbered(d.competitors, 3, (c, i) => ({ [`site${i}`]: c.domain, [`site${i}_about`]: siteAbout(c), [`site${i}_url`]: domainUrl(c.domain) })),
      },
    },
    after: [closing("A good first lookup is your own site, so you have something to compare competitors against."), ...signOff()],
    footer,
  });
}

export const RESEARCH_TOOLS = ["keywords", "domains", "backlinks", "gap"] as const;
export type ResearchTool = (typeof RESEARCH_TOOLS)[number];
export type ResearchToolData = { tool: ResearchTool; brand: string; site: string; competitor?: CompetitorSite | null; keyword?: string | null; taskCost: number; app: string };

/** One Research tool for a paying workspace that hasn't used it yet, with its first lookup filled in where the page allows. */
export function researchToolEmail(d: ResearchToolData, footer: Footer): Email {
  const q = (path: string, v?: string | null) => `${d.app}/research/${path}${v ? `?q=${encodeURIComponent(v)}` : ""}`;
  const them = d.competitor?.domain;
  const cost = `Each lookup uses ${plural(d.taskCost, "task")} from your plan's monthly tasks.`;
  const tools: Record<ResearchTool, { subject: string; preview: string; title: string; sub: string; scene: Scene; alt: string; blocks: Block[]; button: { label: string; url: string }; after: string }> = {
    keywords: {
      subject: d.keyword ? `How many people search "${d.keyword}"?` : "Find the searches worth writing for",
      preview: "Searches a month, how hard it is to rank, and the questions people ask around it.",
      title: "Find the searches worth writing for",
      sub: "Keyword research, part of your Arrowsterr plan.",
      scene: "plot",
      alt: "Zippie, the Arrowsterr mascot, beside a chart whose bars rise one by one",
      blocks: [
        { t: "p", text: "Type any word or phrase and see how many people search it on Google each month." },
        { t: "p", text: "You'll also see how hard it is to rank, so you can pick fights you can win." },
        {
          t: "rows",
          items: [
            { title: "Search volume", meta: "How many people search it each month, and the trend" },
            { title: "Difficulty", meta: "How hard the top ten are to beat, from 0 to 100" },
            { title: "Related ideas", meta: "Questions and longer searches you can add to your plan" },
          ],
        },
        { t: "small", text: cost },
      ],
      button: { label: d.keyword ? `Look up ${d.keyword} →` : "Open Keyword research →", url: q("keywords", d.keyword) },
      after: "Tip: longer searches are often easier to rank for, and the people typing them usually know what they want.",
    },
    domains: {
      subject: them ? `What ${them} ranks for on Google` : "See what any website ranks for",
      preview: "Keywords, top pages and traffic for any website, yours included.",
      title: "See what any website ranks for",
      sub: "Website research, part of your Arrowsterr plan.",
      scene: "loupe",
      alt: "Zippie, the Arrowsterr mascot, beside a magnifying glass sweeping over a page",
      blocks: [
        { t: "p", text: "Paste any website and see the keywords it ranks for, its top pages and its traffic." },
        { t: "p", text: them ? `Try ${them} first, since their best pages show what your buyers already search for.` : "Try a competitor first, since their best pages show what your buyers already search for." },
        { t: "callout", text: `Then look up ${d.site}, so you can see both side by side.` },
        { t: "small", text: cost },
      ],
      button: { label: them ? `Look up ${them} →` : "Open Website research →", url: q("domains", them ?? d.site) },
      after: "A good rule is to start with the pages that bring a competitor the most visits, then plan your version.",
    },
    backlinks: {
      subject: "See who links to your competitors",
      preview: "The sites that link to a page, the words they use and how that's changed.",
      title: "See who links to your competitors",
      sub: "Backlink research, part of your Arrowsterr plan.",
      scene: "branches",
      alt: "Zippie, the Arrowsterr mascot, beside a board where paths branch out from a row of points",
      blocks: [
        { t: "p", text: "A backlink is a link from another website to yours." },
        { t: "p", text: "Google and AI both lean on backlinks to decide which sites to trust." },
        { t: "p", text: "Look up a competitor to see which sites link to them, so you know who's worth asking next." },
        {
          t: "rows",
          items: [
            { title: "Referring sites", meta: "Every website that links in, strongest first" },
            { title: "Anchor text", meta: "The words people use when they link" },
            { title: "Twelve months", meta: "Linking sites won and lost over the last year" },
          ],
        },
        { t: "small", text: cost },
      ],
      button: { label: "Open Backlinks →", url: `${d.app}/research/backlinks` },
      after: them ? `Try ${them} first, then ${d.site}, so the sites that link to them and skip you stand out.` : `Try a competitor first, then ${d.site}, so the gaps stand out.`,
    },
    gap: {
      subject: them ? `The searches ${them} wins and you don't` : "Find the searches your competitors win",
      preview: "A keyword gap lists what a competitor ranks for on Google where you don't, ready to plan.",
      title: "Find the searches your competitors win",
      sub: "Keyword gap, part of your Arrowsterr plan.",
      scene: "sieve",
      alt: "Zippie, the Arrowsterr mascot, beside stacked sieve trays sliding apart and back together",
      blocks: [
        { t: "p", text: `A keyword gap lists the searches where a competitor shows up on Google and ${d.site} doesn't.` },
        { t: "p", text: "It's usually the fastest way to fill a Content Plan, since buyers already search those words." },
        { t: "callout", text: them ? `Pick ${them} on the page, and we'll compare it with ${d.site}.` : `Pick a competitor on the page, and we'll compare it with ${d.site}.` },
        { t: "small", text: cost },
      ],
      button: { label: "Run a keyword gap →", url: `${d.app}/research/competitors` },
      after: "Tick the keywords you like and add them to your calendar in one go, so nothing gets lost.",
    },
  };
  const t = tools[d.tool];
  return renderEmail({
    subject: t.subject,
    preview: t.preview,
    title: t.title,
    sub: { text: t.sub },
    hero: { kicker: "Research", scene: { name: t.scene, alt: t.alt } },
    blocks: t.blocks,
    button: t.button,
    after: [closing(t.after), ...signOff()],
    flow: { event: `research_${d.tool}`, details: { brand: d.brand, site: d.site, competitor: them ?? "a competitor", cost: plural(d.taskCost, "task"), subject: (d.tool === "keywords" ? d.keyword : d.tool === "backlinks" ? null : them) ? t.subject : null, button: (d.tool === "keywords" ? d.keyword : d.tool === "domains" ? them : null) ? t.button.label : null } },
    footer,
  });
}

export function contentPlanEmail(c: { brand: string; site: string; trialEnds?: Date | null; url: string }, footer: Footer): Email {
  const sub = c.trialEnds ? `One Content Plan for ${c.site} is in your trial, until ${day(c.trialEnds)}.` : `Planned for ${c.site} in one click.`;
  return renderEmail({
    subject: "Turn your AI gaps into a content plan",
    preview: `The pages to write for ${c.site}, closest to a sale first.`,
    title: "Get the pages to write so AI quotes you",
    sub: { text: sub },
    hero: { kicker: "Content Plan", scene: { name: "format", alt: "Zippie, the Arrowsterr mascot, smiling beside lines of a page snapping into order" } },
    blocks: [
      { t: "p", text: `A Content Plan lists the pages to write where AI skips ${c.brand}.` },
      { t: "p", text: "It starts with the ones closest to a sale, so your first hour of writing counts most." },
      {
        t: "rows",
        items: [
          { title: "New pages", meta: "For questions where AI names someone else", tag: STAGE_TAG.bofu },
          { title: "Page updates", meta: "Small changes to pages you already have", tag: { text: "Update", tone: "spark" } },
          { title: "Briefs", meta: "An outline for each page, ready to write from", tag: { text: "Ready", tone: "good" } },
        ],
      },
    ],
    button: { label: "Make my Content Plan →", url: c.url },
    flow: { event: "tips_content_plan", details: { brand: c.brand, site: c.site, sub } },
    after: [closing("It takes one click to start, and we'll email you when it's ready."), ...signOff()],
    footer,
  });
}

export type TrialOverData = { workspace: string; cols: string[]; rows: { label: string; values: string[] }[]; pick: number; price: number; annual: number; url: string };

export function trialOverEmail(t: TrialOverData, footer: Footer): Email {
  return renderEmail({
    subject: "Your trial ended. Your data is safe.",
    preview: `${t.workspace} is read-only until you pick a plan. Nothing was deleted.`,
    title: "Your trial ended. Your data is safe.",
    sub: { text: `${t.workspace} is read-only until you pick a plan. Nothing was deleted.` },
    hero: { kicker: "Trial end", scene: { name: "vault", alt: "Zippie, the Arrowsterr mascot, beside a vault door with its dial turning" }, visual: { k: "big", value: "100%", label: "of your brands, prompts and history kept" } },
    blocks: [
      { t: "p", text: "Thank you for trying Arrowsterr! Everything you set up is still here." },
      { t: "p", text: "Pick up right where you left off whenever you're ready. Here's what each plan includes." },
      { t: "compare", cols: t.cols, rows: t.rows, pick: t.pick },
    ],
    button: { label: `Get ${t.cols[t.pick]}, $${num(t.price)} a month →`, url: t.url },
    flow: {
      event: "trial_ended",
      details: {
        workspace: t.workspace,
        plan: t.cols[t.pick],
        price: `$${num(t.price)}`,
        cols_trial: t.cols[0],
        cols_starter: t.cols[1],
        cols_pro: t.cols[2],
        ...numbered(t.rows, 6, (r, i) => ({ [`row${i}_label`]: r.label, [`row${i}_trial`]: r.values[0], [`row${i}_starter`]: r.values[1], [`row${i}_pro`]: r.values[2] })),
      },
    },
    after: [closing("Questions about plans or pricing? Reply anytime and we'll help you choose."), ...signOff()],
    footer,
  });
}

export type UpgradeData = { brand: string; visibility?: number | null; prompts: number; promptLimit: number; engines: string[]; missing: string[]; plan: { name: string; price: number; prompts: number; competitors: number }; url: string };

export function upgradeEmail(u: UpgradeData, footer: Footer): Email {
  const seen = u.engines.length;
  const all = seen + u.missing.length;
  return renderEmail({
    subject: `You're seeing ${seen} of ${all} AIs for ${u.brand}`,
    preview: `${list(u.missing)} also answer your buyers.`,
    title: `You're seeing ${seen} of ${all} AIs`,
    sub: { text: `Free checks ${list(u.engines)}, once a week.` },
    hero: { kicker: "Your plan", scene: { name: "router", alt: "Zippie, the Arrowsterr mascot, smiling beside a router with its antennas turning" }, visual: { k: "dots", on: seen, total: all, label: `${u.plan.name} checks all ${all}, every day` } },
    blocks: [
      { t: "p", text: `Each AI picks its own favorites, so doing well in ${u.engines[0] ?? "one AI"} doesn't mean you're in ${u.missing[0] ?? "the rest"}.` },
      { t: "p", text: `${u.plan.name} checks all ${all} every day, so a change never catches you by surprise.` },
      { t: "engines", items: [...u.engines.map((n) => ({ name: n, on: true })), ...u.missing.map((n) => ({ name: n, on: false }))] },
      {
        t: "rows",
        items: [
          { title: "Daily checks", tag: { text: "Daily", tone: "good" } },
          { title: `${num(u.plan.prompts)} prompts, ${num(u.plan.competitors)} competitors`, tag: { text: `Free: ${num(u.promptLimit)}`, tone: "neutral" } },
        ],
      },
    ],
    button: { label: `Get ${u.plan.name}, $${num(u.plan.price)} a month →`, url: u.url },
    flow: {
      event: "tips_upgrade",
      details: {
        brand: u.brand,
        seen,
        all,
        checked: list(u.engines),
        missing: list(u.missing),
        checked1: u.engines[0],
        missing1: u.missing[0],
        plan: u.plan.name,
        price: `$${num(u.plan.price)}`,
        plan_prompts: num(u.plan.prompts),
        plan_competitors: num(u.plan.competitors),
        free_prompts: num(u.promptLimit),
      },
    },
    after: [closing("Happy with Free for now? That's completely fine, and your weekly checks keep running."), ...signOff()],
    footer,
  });
}

export function helpEmail(h: { brand?: string | null; url: string; sign?: Sign | null }, footer: Footer): Email {
  return renderEmail({
    subject: "Want a hand setting up Arrowsterr?",
    preview: "Reply with your website. We'll set it up for you.",
    title: "Want us to set it up for you?",
    sub: { text: "Just reply to this email." },
    hero: {
      kicker: "Setup help",
      scene: { name: "keyboard", alt: "Zippie, the Arrowsterr mascot, beside a keyboard with its keys pressing down" },
      ...(h.sign ? { visual: { k: "avatar" as const, initials: initials(h.sign.name), name: h.sign.name, ...(h.sign.role ? { role: h.sign.role } : {}) } } : {}),
    },
    blocks: [
      { t: "p", text: "Getting started can take time, and that's completely normal. We'd love to help." },
      { t: "p", text: `Tell us ${h.brand ? `what ${h.brand} sells` : "your website"} and who buys it. We'll set up your prompts and competitors.` },
    ],
    button: { label: "Open Arrowsterr →", url: h.url },
    flow: { event: "tips_help", details: { what: h.brand ? `what ${h.brand} sells` : null } },
    after: [closing("Prefer to explore on your own? You can ask Zippie in the app anytime."), ...signOff(h.sign)],
    footer,
  });
}

export type WinBackData = { brand: string; since: Date; before: number; now: number; byEngine: { engine: string; visibility: number }[]; top: { name: string; visibility: number }[]; url: string };

export function winBackEmail(w: WinBackData, footer: Footer): Email {
  const change = Math.round((w.now - w.before) * 10) / 10;
  const moved = Math.abs(change) >= 0.5;
  const bars = w.top.length ? [...w.top.slice(0, 3).map((t) => ({ name: t.name, value: t.visibility, muted: true })), { name: w.brand, value: w.now, you: true }].sort((a, b) => b.value - a.value) : [];
  const blocks: Block[] = [
    { t: "p", text: "It's been a little while, and we've missed you! Here's a quick catch-up." },
    ...((moved
      ? [
          { t: "p", text: `${w.brand} went from ${pct(w.before)} to ${pct(w.now)} of AI answers since the week of ${day(w.since)}.` },
          { t: "p", text: "The app shows which prompts moved, so you'll know where to look first." },
        ]
      : [
          { t: "p", text: `${w.brand} is in ${pct(w.now)} of AI answers this week, about where it was.` },
          { t: "p", text: "The app shows which prompts are close to naming you. It's a nice place to start." },
        ]) as Block[]),
  ];
  if (w.top.length) blocks.push({ t: "label", text: "Who AI names most this week" }, { t: "bars", items: bars });
  return renderEmail({
    subject: moved ? `${w.brand}'s AI visibility ${change > 0 ? "rose" : "fell"} ${Math.abs(change)} points while you were away` : `${w.brand} is in ${pct(w.now)} of AI answers this week`,
    preview: `From ${pct(w.before)} the week of ${day(w.since)} to ${pct(w.now)} now.`,
    title: moved ? `Your AI visibility ${change > 0 ? "rose" : "fell"} while you were away` : "Here's where you stand in AI answers",
    hero: {
      kicker: "Recap",
      scene: { name: "terrain", alt: "Zippie, the Arrowsterr mascot, beside a field of pillars rising and falling" },
      visual: { k: "change", from: { label: `Week of ${day(w.since)}`, value: pct(w.before) }, to: { label: "This week", value: pct(w.now) }, tag: ptsTag(change) },
    },
    blocks,
    button: { label: "See what changed →", url: w.url },
    flow: {
      event: moved ? "tips_win_back_moved" : "tips_win_back_steady",
      details: { brand: w.brand, before: pct(w.before), now: pct(w.now), since: day(w.since), direction: change > 0 ? "rose" : "fell", points: Math.abs(change), change: ptsTag(change).text, ...barDetails(bars) },
    },
    after: [closing("We kept everything running while you were away. Welcome back!"), ...signOff()],
    footer,
  });
}

// ─────────────── playbook ───────────────
// Short lessons after the getting-started run (src/lib/playbookPlan.ts): one idea, one question for Zippie and a button
// that opens him with it typed in.

export type PlaybookData = {
  lesson: Lesson;
  brand: string;
  site?: string | null;
  /** A competitor from the brand's profile, if it has one. */
  competitor?: string | null;
  /** A topic the brand is tracked on, like "guest messaging software". */
  topic?: string | null;
  /** Opens Zippie with the question typed in (askUrl). */
  url: string;
  sign?: Sign | null;
};

type LessonCopy = { kicker: string; scene: { name: Scene; alt: string }; subject: string; preview: string; title: string; lines: string[]; prompt: string; tip: string };

function lessonCopy(d: PlaybookData): LessonCopy {
  const b = d.brand;
  const other = d.competitor || "a competitor";
  const site = d.site || "your site";
  const market = d.topic ? `the best ${d.topic}` : "a pick in your market";
  switch (d.lesson) {
    case "buyers":
      return {
        kicker: "Prompts",
        scene: { name: "query", alt: "Zippie, the Arrowsterr mascot, thinking beside a question mark as it turns" },
        subject: `What buyers ask AI before they know ${b}`,
        preview: "Track the questions people ask while they're still choosing.",
        title: "Track the questions buyers ask",
        lines: [
          `Buyers often ask AI what to buy before they've heard of ${b}.`,
          `They might ask for ${market}, or for "${d.competitor ? `${d.competitor} alternatives` : "alternatives to the big names"}".`,
          "When you track those questions, you can see where a new customer could find you.",
        ],
        prompt: "Which of my prompts would a buyer never type? Suggest 10 better ones from my topics and competitors.",
        tip: "Add the ones you like in Prompts, and they'll count from the next daily check.",
      };
    case "competitors":
      return {
        kicker: "Competitors",
        scene: { name: "plot", alt: "Zippie, the Arrowsterr mascot, smiling beside bars rising on a chart" },
        subject: `Find the AI answers that skip ${b}`,
        preview: "One question shows you where competitors get named and you don't.",
        title: "Find the answers that skip you",
        lines: [
          `When someone asks AI for ${market}, it usually names a handful of brands.`,
          "If yours is missing, that buyer may never reach your site.",
          "Your answers are already saved in Arrowsterr, so Zippie can find the gaps for you.",
        ],
        prompt: `Which 5 competitors do AI answers name most, and on which prompts do they show up without ${b}?`,
        tip: "It helps to ask again in two weeks, so you can see what moved.",
      };
    case "sources":
      return {
        kicker: "Sources",
        scene: { name: "branches", alt: "Zippie, the Arrowsterr mascot, beside paths branching out from a row of points" },
        subject: `Where AI gets its facts about ${b}`,
        preview: "See which pages AI reads, and how to get onto them.",
        title: "Get onto the pages AI already trusts",
        lines: [
          `AI answers often lean on other people's pages, like review sites and "best of" lists.`,
          `If those pages name ${other} and leave out ${b}, the answer often does too.`,
          "A friendly note to the right site can change that, and Zippie can help you write it.",
        ],
        prompt: `Which sources do AI answers cite most? Draft a short pitch for the ones that leave out ${b}.`,
        tip: "A good rule is to start with the top three, since AI leans on those the most.",
      };
    case "crawlers":
      return {
        kicker: "AI crawlers",
        scene: { name: "dish", alt: "Zippie, the Arrowsterr mascot, beside a dish turning to listen" },
        subject: `Can AI read ${site}?`,
        preview: "Some sites block AI by accident, and it's easy to check.",
        title: "Make sure AI can read your site",
        lines: [
          "AI tools send small programs, called crawlers, to read your pages.",
          "It's easy to block them by mistake, because one line in a settings file can do it.",
          "If a crawler can't open a page, AI will have a hard time quoting it.",
        ],
        prompt: `Does ${site} block any AI crawlers? Check my robots.txt and the visits from the last 30 days.`,
        tip: "If something is blocked, the fix is usually small, so it's a good one to do first.",
      };
    case "engines":
      return {
        kicker: "Each AI",
        scene: { name: "router", alt: "Zippie, the Arrowsterr mascot, smiling beside a router with its antennas turning" },
        subject: `ChatGPT may know ${b}. Does Perplexity?`,
        preview: "Each AI reads different sources, so your results can differ.",
        title: "Check each AI on its own",
        lines: [
          "It's easy to check ChatGPT and stop there, and lots of people do.",
          "Each AI reads its own mix of sources, so you can lead in one and be missing in another.",
          "Your weakest AI is often the easiest place to grow, so it's worth a look.",
        ],
        prompt: `Which AI model names ${b} least over the last 30 days, and which sources does it use?`,
        tip: "Google's AI Overviews count too, and many buyers see them before any link.",
      };
    case "facts":
      return {
        kicker: "Brand facts",
        scene: { name: "loupe", alt: "Zippie, the Arrowsterr mascot, thinking beside a lens sweeping over a page" },
        subject: `Does AI have its facts right about ${b}?`,
        preview: "Old prices and past features can hang around in AI answers.",
        title: "Fix what AI gets wrong about you",
        lines: [
          "AI can repeat old facts, like a past price or a feature you've since changed.",
          "Buyers may take the answer as it is, so you might never hear about the mix-up.",
          "The good news is that updating the right page often helps.",
        ],
        prompt: `What do AI answers get wrong or leave out about ${b}, and which page should I update?`,
        tip: "Your About and Pricing pages are usually a good place to start.",
      };
    case "pages":
      return {
        kicker: "Content",
        scene: { name: "laptop", alt: "Zippie, the Arrowsterr mascot, beside a laptop as its lid opens" },
        subject: "How to write a page AI wants to quote",
        preview: "One question per page, with a short answer at the top.",
        title: "Write a page AI wants to quote",
        lines: [
          "AI tends to quote pages that answer one question clearly.",
          "Try a short answer at the top, then real numbers that back it up.",
          `A good place to start is a question where ${other} gets named and you don't.`,
        ],
        prompt: `Find 5 prompts where competitors get named and ${b} doesn't. Which page should I write for each?`,
        tip: "Like the ideas? Ask Zippie to add them to your Content Plan.",
      };
    case "monday":
      return {
        kicker: "Weekly habit",
        scene: { name: "terrain", alt: "Zippie, the Arrowsterr mascot, beside pillars that rise and fall" },
        subject: "A 5-minute check for Monday mornings",
        preview: "See what moved, so you know where to spend your week.",
        title: "Start your week with one question",
        lines: ["AI answers change often, as new pages go up and old ones drop out.", "Five minutes on a Monday can show you where your effort will count most."],
        prompt: `What changed in ${b}'s AI visibility this week? Show the prompts I won and lost, and who took them.`,
        tip: "Save it as a skill in Zippie, and next week it's one click away.",
      };
  }
}

/** The question a lesson types into Zippie's box. */
export const lessonPrompt = (d: Omit<PlaybookData, "url">) => lessonCopy({ ...d, url: "" }).prompt;

export function playbookEmail(d: PlaybookData, footer: Footer): Email {
  const c = lessonCopy(d);
  return renderEmail({
    subject: c.subject,
    preview: c.preview,
    hero: { kicker: c.kicker, scene: c.scene },
    title: c.title,
    blocks: [
      ...c.lines.map((text): Block => ({ t: "p", text })),
      { t: "label", text: "Your question for Zippie" },
      { t: "callout", text: c.prompt },
      { t: "small", text: "The button types it in for you. Change anything you like, then press send." },
    ],
    button: { label: "Ask Zippie →", url: d.url },
    after: [closing(c.tip), ...signOff(d.sign)],
    flow: { event: `lesson_${d.lesson}`, details: { brand: d.brand, site: d.site || "your site", competitor: d.competitor || "a competitor", market: d.topic ? `the best ${d.topic}` : "a pick in your market", others: d.competitor ? `${d.competitor} alternatives` : "alternatives to the big names" } },
    footer,
  });
}

// ─────────────── free tools alarm (to the team) ───────────────

export function freeAlarmEmail(f: { spent: number; limit: number; tools: { name: string; runs: number; cost: number }[]; url: string }): Email {
  const money = (n: number) => `$${n.toFixed(2)}`;
  return renderEmail({
    subject: "Free tools paused for today",
    preview: `${money(f.spent)} spent, past the $${f.limit} limit.`,
    hero: { kicker: "Internal", scene: { name: "cabinet", alt: "Zippie, the Arrowsterr mascot, thinking beside a rack of server blades sliding out" } },
    title: "Free tools paused for today",
    blocks: [
      { t: "stats", items: [{ label: "Spent today", value: money(f.spent) }, { label: "Daily limit", value: `$${f.limit}` }, { label: "Resumes", value: "00:00", tag: { text: "UTC", tone: "neutral" } }] },
      ...(f.tools.length ? [{ t: "label" as const, text: "By tool" }, { t: "rows" as const, items: f.tools.map((x) => ({ title: x.name, meta: plural(x.runs, "run"), right: money(x.cost) })) }] : []),
      { t: "small", text: "Saved results still work. New paid runs wait until midnight UTC. The limit is FREE_SPEND_DAY." },
    ],
    button: { label: "Open Arrowsterr →", url: f.url },
    after: [closing("Nothing's broken, so there's no rush. The tools pick up again on their own at midnight UTC.")],
    flow: { event: "free_tools_paused", details: { spent: money(f.spent), limit: `$${f.limit}`, ...numbered(f.tools, 8, (x, i) => ({ [`tool${i}`]: x.name, [`tool${i}_runs`]: plural(x.runs, "run"), [`tool${i}_cost`]: money(x.cost) })) } },
    footer: { text: "Sent to FREE_ALERT_EMAIL." },
  });
}

// ─────────────── creator payouts (to the team) ───────────────

/** Once a month: who to pay in the creator program (docs/creators.md). */
export function creatorPayoutsEmail(f: { month: string; rows: { code: string; name: string; payout_to: string | null; customers: number; held: number; owed: number; due: number }[] }): Email {
  const money = (n: number) => `$${n.toFixed(2)}`;
  const sum = (k: "held" | "due") => f.rows.reduce((n, r) => n + r[k], 0);
  const month = new Date(`${f.month}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const due = f.rows.filter((r) => r.due > 0);
  const waiting = f.rows.filter((r) => !r.due);
  return renderEmail({
    subject: `Creator payouts for ${month}: ${money(sum("due"))}`,
    preview: due.length ? `${plural(due.length, "creator")} to pay.` : "Nobody to pay this month.",
    hero: { kicker: "Internal", scene: { name: "cabinet", alt: "Zippie, the Arrowsterr mascot, thinking beside a rack of server blades sliding out" } },
    title: `Creator payouts for ${month}`,
    blocks: [
      { t: "stats", items: [{ label: "To pay now", value: money(sum("due")) }, { label: "Still on hold", value: money(sum("held")) }] },
      ...(due.length ? [{ t: "label" as const, text: "Pay these" }, { t: "rows" as const, items: due.map((r) => ({ title: `${r.name} (${r.code})`, meta: `${plural(r.customers, "customer")}, pay to ${r.payout_to || "ask them"}`, right: money(r.due) })) }] : []),
      ...(waiting.length ? [{ t: "label" as const, text: "Not yet" }, { t: "rows" as const, items: waiting.map((r) => ({ title: `${r.name} (${r.code})`, meta: `${money(r.held)} on hold for 30 days`, right: money(r.owed) })) }] : []),
      { t: "small", text: "Creators are paid once they're owed $50. Smaller amounts carry over." },
      { t: "small", text: "After you send the money, mark it as paid. The steps are in docs/creators.md." },
    ],
    footer: { text: "Sent to CREATOR_PAYOUTS_EMAIL, or FREE_ALERT_EMAIL without it." },
  });
}

/** Sent when an account signs in from a device it hasn't used before. */
export function newDeviceEmail(d: { device: string; ip: string; when: Date; resetUrl: string }): Email {
  const when = d.when.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
  return renderEmail({
    subject: "New sign-in to your Arrowsterr account",
    preview: `${d.device}, ${when}`,
    hero: { kicker: "Security", scene: { name: "phone", alt: "Zippie, the Arrowsterr mascot, beside a phone opening up for a closer look" } },
    title: "New sign-in to your account",
    blocks: [
      { t: "p", text: "We noticed a sign-in from a device we haven't seen before, so we wanted to check in with you." },
      { t: "rows", items: [{ title: "Device", right: d.device }, { title: "Address", right: d.ip || "Unknown" }, { title: "Time", right: when }] },
      { t: "p", text: "If this was you, you're all set and there's nothing to do." },
      { t: "p", text: "If it wasn't, reset your password now, then turn on two-step sign-in under Settings." },
    ],
    button: { label: "Reset my password →", url: d.resetUrl },
    after: [closing("Thanks for helping us keep your account safe."), ...signOff()],
    flow: { event: "new_device", details: { device: d.device, address: d.ip || "Unknown", time: when } },
    footer: { text: "Sent to keep your account safe." },
  });
}

// ─────────────── sign-in emails (Supabase Auth templates) ───────────────

export type AuthKind = "confirm" | "magic" | "recovery" | "invite" | "email_change_old" | "email_change_new" | "reauth";

/**
 * Sign-in emails. The Send Email hook (src/app/api/auth/email-hook) sends them (src/lib/email.ts), and
 * scripts/email-previews.ts also writes them to supabase/templates/ with Supabase's placeholders.
 */
export function authEmail(kind: AuthKind, a: { url: string; email: string; code?: string; newEmail?: string; inviter?: string }): Email {
  const footer: Footer = { text: `Sent by Arrowsterr to ${a.email}. This is an account email, so it can't be turned off.` };
  const ignore = (what: string): Block => ({ t: "small", text: `If you didn't ${what}, you can ignore this email. Your account stays as it is.` });
  const code = a.code ? [{ t: "code" as const, label: "Or enter this code", code: a.code }] : [];
  switch (kind) {
    case "recovery":
      return renderEmail({
        subject: "Reset your Arrowsterr password",
        preview: `Choose a new password for ${a.email}. The link works for 1 hour.`,
        hero: { kicker: "Account security", scene: { name: "padlock", alt: "Zippie, the Arrowsterr mascot, beside a padlock clicking open" } },
        title: "Reset your password",
        blocks: [
          { t: "p", text: "Forgot your password? It happens to all of us, and it only takes a minute to fix." },
          { t: "p", text: `Pick a new password for ${a.email}. The link works once, for 1 hour.` },
        ],
        button: { label: "Choose a new password →", url: a.url },
        after: [...code, { t: "small", text: "If you didn't ask for this, your password stays the same. Someone may have typed your email by mistake." }],
        flow: { event: "sign_in_recovery", details: { email: a.email, code: a.code } },
        footer,
      });
    case "invite":
      return renderEmail({
        subject: `${a.inviter ? `${a.inviter} invited you` : "You're invited"} to Arrowsterr`,
        preview: "Join your team on Arrowsterr and see what AI says about your brand.",
        hero: { kicker: "Invite", scene: { name: "lockers", alt: "Zippie, the Arrowsterr mascot, beside a row of lockers, one door swinging open" } },
        title: "You're invited to Arrowsterr",
        blocks: [
          { t: "p", text: `${a.inviter ? `${a.inviter} invited` : "You were invited"} ${a.email} to their workspace on Arrowsterr. We're glad to have you!` },
          { t: "p", text: "Arrowsterr shows how ChatGPT, Gemini, Claude and Perplexity talk about your brand." },
          { t: "p", text: "It also helps you write the pages that get you named more often." },
        ],
        button: { label: "Accept the invite →", url: a.url },
        after: [ignore("expect this invite"), ...signOff()],
        flow: { event: "sign_in_invite", details: { email: a.email, inviter: a.inviter ? `${a.inviter} invited` : null, subject: a.inviter ? `${a.inviter} invited you to Arrowsterr` : null } },
        footer,
      });
    case "email_change_old":
      return renderEmail({
        subject: "Confirm your new Arrowsterr email",
        preview: `Your email is changing to ${a.newEmail ?? "a new address"}.`,
        hero: { kicker: "Account security", scene: { name: "padlock", alt: "Zippie, the Arrowsterr mascot, beside a padlock clicking open" } },
        title: "Confirm your email change",
        blocks: [
          { t: "p", text: `Someone asked to change this account's email from ${a.email} to ${a.newEmail ?? "a new address"}.` },
          { t: "p", text: "If that was you, confirm it here and you're all set." },
        ],
        button: { label: "Confirm the change →", url: a.url },
        after: [...code, { t: "small", text: "If you didn't ask for this, don't click the button, and change your password in Settings." }],
        flow: { event: "email_change", details: { email: a.email, code: a.code, new_email: a.newEmail ?? "a new address" } },
        footer,
      });
    case "email_change_new":
      return renderEmail({
        subject: "Confirm your new Arrowsterr email",
        preview: "One click to start using this address on Arrowsterr.",
        hero: { kicker: "Account security", scene: { name: "padlock", alt: "Zippie, the Arrowsterr mascot, beside a padlock clicking open" } },
        title: "Confirm your new email",
        blocks: [{ t: "p", text: `Almost done! Confirm ${a.newEmail ?? a.email} as the new email for your Arrowsterr account.` }],
        button: { label: "Confirm new email →", url: a.url },
        after: [...code, ignore("ask for this")],
        flow: { event: "email_change_new", details: { code: a.code, email: a.email, new_email: a.newEmail ?? a.email } },
        footer,
      });
    case "reauth":
      return renderEmail({
        subject: `${a.code ?? "Your"} is your Arrowsterr security code`,
        preview: "Enter it to finish the change you started.",
        hero: { kicker: "Account security", scene: { name: "padlock", alt: "Zippie, the Arrowsterr mascot, beside a padlock clicking open" } },
        title: "Your security code",
        blocks: [{ t: "p", text: "Here's your code. Enter it in Arrowsterr to finish the change you started, like a new password." }],
        after: [...(a.code ? [{ t: "code" as const, label: "Security code", code: a.code }] : []), ignore("start a change")],
        flow: { event: "security_code", details: { code: a.code } },
        footer,
      });
    default: {
      const confirm = kind === "confirm";
      return renderEmail({
        subject: confirm ? "Confirm your email for Arrowsterr" : a.code ? `${a.code} is your Arrowsterr sign-in code` : "Sign in to Arrowsterr",
        preview: a.code ? `Your code is ${a.code}. It works for 1 hour.` : confirm ? "One click to finish setting up." : "One click to sign in.",
        hero: confirm
          ? { kicker: "Welcome", scene: { name: "welcome", alt: "Zippie, the Arrowsterr mascot, happy beside tiles sliding into a tree" } }
          : { kicker: "Sign in", scene: { name: "plug", alt: "Zippie, the Arrowsterr mascot, beside a plug lifting toward a socket" } },
        title: confirm ? "Confirm your email" : "Sign in to Arrowsterr",
        blocks: confirm
          ? [
              { t: "p", text: "Welcome to Arrowsterr! We're so glad you're here." },
              { t: "p", text: `Confirm ${a.email} to finish setting up, and we'll start checking what AI says about you.` },
            ]
          : [
              { t: "p", text: "Welcome back! Here's your way in." },
              { t: "p", text: `Use the button or the code to sign in as ${a.email}. Both work once, for 1 hour.` },
            ],
        button: { label: confirm ? "Confirm my email →" : "Sign in →", url: a.url },
        after: [...code, ignore(confirm ? "sign up" : "ask to sign in"), ...(confirm ? signOff() : [])],
        flow: { event: confirm ? "sign_in_confirm" : "sign_in_link", details: { email: a.email, code: a.code, preview: a.code ? `Your code is ${a.code}. It works for 1 hour.` : null, subject: !confirm && a.code ? `${a.code} is your Arrowsterr sign-in code` : null } },
        footer,
      });
    }
  }
}

/** Security notices Supabase can send after a change: a new password, email, sign-in method or 2-step code. */
export function securityNoticeEmail(kind: string, a: { email: string; detail?: string; settingsUrl: string; resetUrl: string }): Email | null {
  const notes: Record<string, [string, string]> = {
    password_changed_notification: ["Your password was changed", "The password for your Arrowsterr account was just changed."],
    email_changed_notification: ["Your email was changed", `Your Arrowsterr account's email was changed${a.detail ? ` to ${a.detail}` : ""}.`],
    identity_linked_notification: ["A sign-in method was added", `${a.detail ?? "A new sign-in method"} can now sign in to your Arrowsterr account.`],
    identity_unlinked_notification: ["A sign-in method was removed", `${a.detail ?? "A sign-in method"} was removed from your Arrowsterr account.`],
    mfa_factor_enrolled_notification: ["2-step sign-in was turned on", "A new 2-step sign-in method was added to your Arrowsterr account."],
    mfa_factor_unenrolled_notification: ["2-step sign-in was removed", "A 2-step sign-in method was removed from your Arrowsterr account."],
    phone_changed_notification: ["Your phone number was changed", "The phone number on your Arrowsterr account was changed."],
  };
  const n = notes[kind];
  if (!n) return null;
  return renderEmail({
    subject: n[0],
    preview: "If this was you, there's nothing to do.",
    hero: { kicker: "Account security", scene: { name: "padlock", alt: "Zippie, the Arrowsterr mascot, beside a padlock clicking shut" } },
    title: n[0],
    blocks: [
      { t: "p", text: `${n[1]} We like to let you know, just in case.` },
      { t: "p", text: "If this was you, you're all set and there's nothing to do." },
      { t: "p", text: "If it wasn't, reset your password now, then check Password and security in Settings." },
    ],
    button: { label: "Reset my password →", url: a.resetUrl },
    link: { label: "Open security settings", url: a.settingsUrl },
    after: [closing("Thanks for helping us keep your account safe."), ...signOff()],
    flow: { event: "account_changed", details: { title: n[0], line: n[1], email: a.email, settings_url: a.settingsUrl } },
    footer: { text: `Sent by Arrowsterr to ${a.email} to keep your account safe.` },
  });
}

export { fileSize };

// ─────────────── Content plan inbox ───────────────

export type InboxData = { workspace: string; alerts: { text: string; kind: "assigned" | "mention" | "review" | "blocked" | "late" }[]; url: string };
const INBOX_TAG: Record<InboxData["alerts"][number]["kind"], Tag> = {
  assigned: { text: "Assigned", tone: "neutral" },
  mention: { text: "Mention", tone: "neutral" },
  review: { text: "Review", tone: "spark" },
  blocked: { text: "Blocked", tone: "bad" },
  late: { text: "Late", tone: "bad" },
};
const INBOX_ROWS = 12;

/** New alerts from the Content plan, sent in one email. */
export function inboxEmail(d: InboxData, footer: Footer): Email {
  const shown = d.alerts.slice(0, INBOX_ROWS);
  const more = d.alerts.length - shown.length;
  return renderEmail({
    subject: d.alerts.length === 1 ? d.alerts[0]!.text : `${plural(d.alerts.length, "update")} on your content plan`,
    preview: shown.map((a) => a.text).join(" · "),
    title: "Your content plan inbox",
    sub: { text: `New in ${d.workspace} since you last looked.` },
    hero: { kicker: "Inbox", scene: { name: "drawer", alt: "Zippie, the Arrowsterr mascot, beside a cabinet with a drawer sliding open" } },
    blocks: [{ t: "p", text: d.alerts.length === 1 ? "Your team has an update for you." : "Your team has a few updates for you, newest first." }, { t: "rows", items: shown.map((a) => ({ title: a.text, tag: INBOX_TAG[a.kind] })) }, ...(more > 0 ? [{ t: "label" as const, text: `And ${plural(more, "more update")}` }] : [])],
    button: { label: "Open the content plan →", url: d.url },
    after: [closing("Thanks for keeping things moving. Your team will be glad you checked in."), ...signOff()],
    flow: { event: "content_inbox", details: { workspace: d.workspace, subject: d.alerts.length === 1 ? d.alerts[0]!.text : `${plural(d.alerts.length, "update")} on your content plan`, preview: shown.map((a) => a.text).join(" · "), first: d.alerts.length === 1 ? "Your team has an update for you." : null, more: more > 0 ? plural(more, "more update") : null, ...numbered(shown, INBOX_ROWS, (a, i) => ({ [`item${i}`]: a.text, [`item${i}_kind`]: INBOX_TAG[a.kind].text })) } },
    footer,
  });
}
