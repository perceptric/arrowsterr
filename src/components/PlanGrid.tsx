"use client";

import { createContext, useContext, useEffect, useId, useState } from "react";
import { ARTICLE_TASKS, articlesIn, betterPlan, cardPrice, PLANS, priceOf, PROMPT_STEP, promptStepPrice, SELF_SERVE, stepPrice, TASK_COST, TASK_STEP, UNLIMITED, USAGE_STEP, USAGE_TASKS, usageOn, type Interval, type Plan, type PlanId } from "@/lib/plans";
import { BrandLogo } from "./BrandLogo";
import { ENGINE_LOGOS } from "./Engines";
import { NavIcon } from "./NavIcon";
import { Seg } from "./ui";

/** The AIs every plan tracks, for the logo rows. */
export const AIS: { name: string; logo: string }[] = [
  { name: "ChatGPT", logo: ENGINE_LOGOS.ChatGPT },
  { name: "Claude", logo: ENGINE_LOGOS.Claude },
  { name: "Gemini", logo: ENGINE_LOGOS.Gemini },
  { name: "Perplexity", logo: ENGINE_LOGOS.Perplexity },
  { name: "AI Overviews", logo: ENGINE_LOGOS["AI Overview"] },
  { name: "AI Mode", logo: ENGINE_LOGOS["AI Mode"] },
];
/** The other logos the cards show, from public/logos. */
export const LOGOS = {
  wordpress: { name: "WordPress", logo: "/logos/wordpress.png" },
  shopify: { name: "Shopify", logo: "/logos/shopify.png" },
  webflow: { name: "Webflow", logo: "/logos/webflow.png" },
  framer: { name: "Framer", logo: "/logos/framer.png" },
  cursor: { name: "Cursor", logo: "/logos/cursor.png" },
  slack: { name: "Slack", logo: "/logos/slack.png" },
  zapier: { name: "Zapier", logo: "/logos/zapier.png" },
  gsc: { name: "Google Search Console", logo: "/logos/search-console.png" },
  ga4: { name: "Google Analytics 4", logo: "/logos/google-analytics.svg" },
};
export const CMS = [LOGOS.wordpress, LOGOS.shopify, LOGOS.webflow, LOGOS.framer];
/** The CMSs past the four logos: Wix, Ghost, HubSpot, Contentful, Sanity, Strapi and webhooks. */
export const CMS_MORE = 7;
export const MCP_APPS = [{ name: "Claude", logo: ENGINE_LOGOS.Claude }, { name: "ChatGPT", logo: ENGINE_LOGOS.ChatGPT }, LOGOS.cursor];

const n = (v: number) => v.toLocaleString("en-US");
const count = (v: number, one: string, many = `${one}s`) => (v >= UNLIMITED ? `Unlimited ${many}` : `${n(v)} ${v === 1 ? one : many}`);
/** What each feature does, for the (i) tooltips on the cards. The website's aw_plan_tips() has the same words. */
export const FEATURE_TIPS = {
  optimize: ["Tell Zippie to optimize", "Ask in plain words, like \"win back clicks on my pricing page\". Zippie reads the page and its Search Console data, rewrites the parts that slipped and shows you every change. Nothing goes live until you approve it."],
  strategy: ["Revenue-driven content strategy", "An AI agent studies your business and finds what people search when they're close to buying. Then it fills your calendar with articles to win those searches, each with a title, a target keyword and its own day."],
  content: ["Shakespeare-level content production", "The AI Writer reads the top results on Google, then writes in your brand voice and cuts any claim its sources don't back. Turn on Autopilot, and it publishes the next article on your calendar at the time you pick. It can save drafts instead if you'd like to read them first."],
  research: ["Keyword and backlink research", "Look up any keyword in a database of 8.4 billion, with how many people search it and how hard it is to rank. See who links to any website, and look up a competitor to find sites worth asking for a link."],
  google: ["Google Search Console and GA4", "Clicks and positions from Search Console, next to visits and conversions from Google Analytics 4. See which articles bring people in and which pages are slipping."],
  prompts: ["AI visibility tracking", "Track the questions your buyers ask AI. We ask ChatGPT, Gemini, AI Overviews and AI Mode every day, and Claude and Perplexity every week. You see if your brand is named, where it ranks and who AI recommends instead."],
  api: ["Slack, Zapier & API", "Slack alerts when AI starts or stops naming you. Send your data to Zapier, Make, n8n, Google Sheets and Looker Studio, or build on our REST API."],
  wl: ["White-label reports", "Your logo and colors on every report, with no Arrowsterr branding. Send it to clients as your own."],
} as const;
type TipKey = keyof typeof FEATURE_TIPS;

/** What each action uses, for the usage tooltip. */
export const TASK_USES: { text: string; tasks: number }[] = [
  { text: "One article (research, outline, write)", tasks: ARTICLE_TASKS },
  { text: "A content brief", tasks: TASK_COST.brief },
  { text: "A competitive analysis", tasks: TASK_COST.gap },
  { text: "A backlink lookup", tasks: TASK_COST.backlinks },
  { text: "A keyword lookup", tasks: TASK_COST.keyword },
  { text: "A message to Zippie, your AI agent", tasks: TASK_COST.ai },
  { text: "A step from your own AI", tasks: TASK_COST.mcp },
  { text: "A tracked shopping prompt, each day", tasks: 1 },
];

/** What the 60+ skills cover, for their (i) list. */
export const SKILL_GROUPS = [
  "Keyword research and content gaps",
  "Outlines and full articles",
  "Internal links and orphan pages",
  "Site health, speed and indexing",
  "Structured data and AI crawlers",
  "Competitor teardowns",
  "Fact checks, edits and proofreading",
  "AI search reviews and prompt finding",
];

/** Overlapping AI logos. */
export function LogoStack({ size = 20 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5" role="img" aria-label={AIS.map((a) => a.name).join(", ")}>
      {AIS.filter((a, i) => AIS.findIndex((b) => b.logo === a.logo) === i).map((a) => (
        <BrandLogo key={a.name} src={a.logo} name={a.name} size={size} />
      ))}
    </span>
  );
}

/** A row of small logos, with "+N" for the ones left out. */
export function LogoRow({ logos, more = 0 }: { logos: { name: string; logo: string }[]; more?: number }) {
  return (
    <span className="flex items-center gap-1.5" role="img" aria-label={logos.map((l) => l.name).join(", ") + (more ? ` and ${more} more` : "")}>
      {logos.map((l) => (
        <BrandLogo key={l.name} src={l.logo} name={l.name} size={18} />
      ))}
      {more ? <span className="text-note text-muted">+{more}</span> : null}
    </span>
  );
}

export function IntervalSwitch({ value, onChange }: { value: Interval; onChange: (v: Interval) => void }) {
  return (
    <Seg
      label="Billing period"
      value={value}
      onChange={onChange}
      options={[
        { id: "month", label: "Monthly" },
        { id: "year", label: <>Yearly <span className="rounded-full bg-pos-bg px-2 py-0.5 text-tiny text-pos">Save 15%</span></> },
      ]}
    />
  );
}

/** What someone picked on a card: extra task steps (2 steps are 1x usage) and extra prompt steps. */
export type Choice = { tasks: number; prompts: number };
const NO_STEPS: Choice = { tasks: 0, prompts: 0 };

const tipBox = "absolute top-full z-40 rounded-aw border border-rule bg-paper p-3.5 text-left text-ui leading-relaxed font-normal text-muted shadow-aw-lg";

/** Which (i) tooltip is open on the grid. Only one at a time; a click outside or Escape closes it. */
const OpenTip = createContext<{ open: string | null; setOpen: (id: string | null) => void }>({ open: null, setOpen: () => {} });

/** An (i) button. Clicking it opens or closes the box in `children`, which the caller places with `place`. */
function InfoTip({ label, title, place, children }: { label: string; title: string; place: string; children: React.ReactNode }) {
  const id = useId();
  const { open, setOpen } = useContext(OpenTip);
  const shown = open === id;
  const look = `inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full border border-current text-tiny leading-none font-medium hover:text-brand ${shown ? "text-brand" : "text-muted"}`;
  return (
    <>
      <button type="button" data-tip={id} aria-label={label} aria-expanded={shown} aria-controls={id} onClick={() => setOpen(shown ? null : id)} className={look}>
        i
      </button>
      {shown ? (
        <span id={id} data-tip={id} role="dialog" aria-label={title} className={`${tipBox} ${place}`}>
          {children}
        </span>
      ) : null}
    </>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 24 24" aria-label="Included" className="h-[18px] w-[18px] fill-none stroke-brand stroke-[2.2]" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}

/** One feature: icon, a label with an (i) that explains it on click, and a check. `off` greys it out: this plan doesn't have it. `more` goes under the tooltip's words. */
function Row({ icon, text, logos, tip, more, off = false }: { icon: React.ReactNode; text: string; logos?: React.ReactNode; tip: { title: string; body: React.ReactNode }; more?: React.ReactNode; off?: boolean }) {
  return (
    <li className={`relative flex items-start gap-3 py-2 text-read leading-snug ${off ? "text-muted" : "text-ink"}`}>
      <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center ${off ? "text-faint" : "text-brand"}`}>
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-balance">
          {text}
          <span className="ml-1.5 inline-flex align-middle">
            <InfoTip label={`About ${tip.title}`} title={tip.title} place="-right-2 -left-2 mt-1">
              <span className="mb-1 block text-lead font-semibold text-ink">{tip.title}</span>
              {tip.body}
              {more}
            </InfoTip>
          </span>
        </span>
        {logos ? <span className={off ? "opacity-45 grayscale" : undefined}>{logos}</span> : null}
      </span>
      <span className="ml-2 shrink-0">
        {off ? (
          <span role="img" aria-label="Not included" className="block w-[18px] text-center text-faint">
            –
          </span>
        ) : (
          <Check />
        )}
      </span>
    </li>
  );
}
const tipOf = (k: TipKey) => ({ title: FEATURE_TIPS[k][0], body: FEATURE_TIPS[k][1] });

const Icon = ({ name }: { name: string }) => <NavIcon name={name} />;
const Logo = ({ l }: { l: { name: string; logo: string } }) => <BrandLogo src={l.logo} name={l.name} size={18} />;

/** Zippie's row, with an (i) that lists what its skills cover. */
const SKILLS_TIP = {
  title: "What Zippie can do",
  body: (
    <>
      <span className="mb-1.5 block">Zippie is the AI agent inside Arrowsterr. Its skills cover:</span>
      {SKILL_GROUPS.map((s) => (
        <span key={s} className="block">
          • {s}
        </span>
      ))}
    </>
  ),
};

function Price({ id, pick, interval }: { id: PlanId; pick: Choice; interval: Interval }) {
  const monthly = Math.round(cardPrice(id, "month", pick.prompts, pick.tasks));
  const yearly = cardPrice(id, "year", pick.prompts, pick.tasks);
  const better = betterPlan(id, interval, pick.prompts, pick.tasks);
  return (
    <div>
      <div className="flex items-end gap-1.5">
        {interval === "year" ? <span className="aw-num mb-1.5 text-head text-faint line-through">${n(monthly)}</span> : null}
        <span className="aw-num text-display leading-none font-semibold text-ink">${n(interval === "year" ? Math.round(yearly) : monthly)}</span>
        <span className="mb-1 text-lead text-muted">/mo</span>
      </div>
      <p className="aw-small mt-2">
        {better ? <strong className="font-medium text-brand">{PLANS[better].name} has {usageOn(better)}x usage for ${n(priceOf(better, interval))}</strong> : interval === "year" ? `$${n(Math.round(yearly * 12))} billed yearly after your trial` : "Billed monthly after your trial"}
      </p>
    </div>
  );
}

const stepBtn = "flex h-7 w-7 items-center justify-center rounded-full bg-paper text-lead text-ink shadow-aw-sm hover:bg-surface-2 disabled:cursor-default disabled:text-faint disabled:opacity-60";

/** A "–  +" pair. Only the card's price changes. */
function Steps({ value, by = 1, max, onChange, less, more }: { value: number; by?: number; max: number; onChange: (v: number) => void; less: string; more: string }) {
  return (
    <span className="ml-auto flex shrink-0 gap-2">
      <button type="button" className={stepBtn} aria-label={less} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - by))}>
        –
      </button>
      <button type="button" className={stepBtn} aria-label={more} disabled={value >= max} onClick={() => onChange(Math.min(max, value + by))}>
        +
      </button>
    </span>
  );
}

const perMonth = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}/mo`;

/** "3x usage", with an (i) that shows the tasks behind it. Each press of + adds 1x. */
function Usage({ id, pick, interval, setPick }: { id: PlanId; pick: Choice; interval: Interval; setPick: (p: Choice) => void }) {
  const tasks = PLANS[id].tasksPerMonth + pick.tasks * TASK_STEP.tasks;
  return (
    <div className="relative flex items-center gap-2 text-head font-semibold text-ink">
      <span>
        <span className="aw-num">{usageOn(id, pick.tasks).toLocaleString("en-US")}x</span> usage
      </span>
      <InfoTip label="How usage works" title="How usage works" place="right-0 left-0 mt-2">
        <span className="mb-1 block text-lead font-semibold text-ink">How usage works</span>
        <span className="mb-3 block">
          1x usage is {n(USAGE_TASKS)} tasks a month, and you get {n(tasks)} here. That&apos;s enough for up to {n(articlesIn(tasks))} articles, or a mix of articles, research and chats with Zippie. Each press of + adds 1x for {perMonth(stepPrice(USAGE_STEP, interval))}.
        </span>
        {TASK_USES.map((u, i) => (
          <span key={u.text} className={`flex justify-between gap-3 py-1 ${i ? "border-t border-rule-faint" : ""}`}>
            <span>{u.text}</span>
            <span className="aw-num font-semibold text-ink">{n(u.tasks)}</span>
          </span>
        ))}
      </InfoTip>
      <Steps value={pick.tasks} by={USAGE_STEP} max={TASK_STEP.max} onChange={(v) => setPick({ ...pick, tasks: v })} less="Less usage" more="Add 1x usage" />
    </div>
  );
}

function Card({ id, interval, current, pick, setPick, action }: { id: PlanId; interval: Interval; current: boolean; pick: Choice; setPick: (p: Choice) => void; action: (plan: PlanId, choice: Choice) => React.ReactNode }) {
  const p: Plan = PLANS[id];
  const hot = id === "scale";
  return (
    <div className={`relative flex flex-col rounded-aw-lg bg-paper ${hot || current ? "border-2 border-brand p-[23px]" : "border border-rule p-6"}`}>
      {hot ? <span className="aw-tag aw-tag--brand absolute -top-3 left-6">Most popular</span> : null}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-title text-ink">{p.name}</h3>
        {current ? <span className="aw-chip aw-chip--brand">Current</span> : null}
      </div>
      <p className="mt-1 min-h-10 text-lead text-muted">{p.tagline}</p>
      <div className="mt-4">
        <Price id={id} pick={pick} interval={interval} />
      </div>
      <div className="mt-4">{action(id, pick)}</div>
      <div className="mt-6">
        <Usage id={id} pick={pick} interval={interval} setPick={setPick} />
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-y border-dashed border-rule py-3.5 text-read text-muted">
        <span className="flex items-center gap-2">
          <span className="text-brand">
            <Icon name="user" />
          </span>
          {count(p.seats, "member")}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-brand">
            <Icon name="globe" />
          </span>
          {count(p.brands, "connected site")}
        </span>
      </div>
      <ul className="flex flex-1 flex-col pt-2">
        <Row icon={<Icon name="bot" />} text="Zippie brings 60+ SEO skills built from 10 years of best practices" tip={SKILLS_TIP} />
        <Row icon={<Icon name="upload" />} text="Connect your website and tell Zippie to optimize" logos={<LogoRow logos={CMS} more={CMS_MORE} />} tip={tipOf("optimize")} />
        <Row icon={<Icon name="calendar" />} text="Revenue-driven content strategy" tip={tipOf("strategy")} />
        <Row icon={<Icon name="pen" />} text="Shakespeare-level content production" tip={tipOf("content")} />
        <Row icon={<Icon name="search" />} text="Keyword & backlink research" tip={tipOf("research")} />
        <Row icon={<Logo l={LOGOS.gsc} />} text="Google Search Console & GA4 analysis" tip={tipOf("google")} />
        <Row
          icon={<Icon name="radar" />}
          text="AI visibility tracking"
          tip={tipOf("prompts")}
          more={
            <span className="mt-3 flex items-center gap-3 border-t border-rule-faint pt-3">
              <span>
                <span className="block font-semibold text-ink">{n(p.prompts + pick.prompts * PROMPT_STEP.prompts)} prompts tracked</span>
                {PROMPT_STEP.prompts} more for {perMonth(promptStepPrice(1, interval))}
              </span>
              <Steps value={pick.prompts} max={PROMPT_STEP.max} onChange={(v) => setPick({ ...pick, prompts: v })} less="Fewer prompts" more={`${PROMPT_STEP.prompts} more prompts`} />
            </span>
          }
        />
        <Row icon={<Icon name="plug" />} text="Slack, Zapier & API" logos={<LogoRow logos={[LOGOS.slack, LOGOS.zapier]} />} tip={tipOf("api")} off={!p.alerts} />
        <Row icon={<Icon name="tag" />} text="White-label reports" tip={tipOf("wl")} off={p.reports !== "whitelabel"} />
      </ul>
    </div>
  );
}

/**
 * Starter, Pro and Agency side by side, then Enterprise. Each card has its own usage stepper, and a prompts one inside the AI visibility tooltip. `action` draws each plan's button for what's picked on its card. `current` starts the current plan's card
 * on what it has. `start` does the same for someone with no plan yet, who picked one before signing up.
 */
export function PlanGrid({
  interval,
  current,
  start,
  action,
}: {
  interval: Interval;
  current?: ({ plan: PlanId } & Choice) | null;
  start?: ({ plan: PlanId } & Choice) | null;
  action: (plan: PlanId, choice: Choice | null) => React.ReactNode;
}) {
  const [picks, setPicks] = useState<Partial<Record<PlanId, Choice>>>(() => {
    const first = current ?? start;
    return first ? { [first.plan]: { tasks: first.tasks, prompts: first.prompts } } : {};
  });
  const [open, setOpen] = useState<string | null>(null);
  // A click outside the open tooltip and its (i), or Escape, closes it.
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => {
      const t = e.target as Element | null;
      // An (i) button opens or closes its own tooltip; any other click outside the open one closes it.
      if (t?.closest?.("button[data-tip]") || t?.closest?.(`[data-tip="${CSS.escape(open)}"]`)) return;
      setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <OpenTip.Provider value={{ open, setOpen }}>
      <div className="flex flex-col gap-5">
        <div className="grid gap-5 lg:grid-cols-3">
          {SELF_SERVE.map((id) => {
            const pick = picks[id] ?? NO_STEPS;
            const same = current?.plan === id && current.tasks === pick.tasks && current.prompts === pick.prompts;
            return <Card key={id} id={id} interval={interval} current={Boolean(same)} pick={pick} setPick={(p) => setPicks((all) => ({ ...all, [id]: p }))} action={action} />;
          })}
        </div>
        <div className="flex flex-col gap-5 rounded-aw-lg bg-mist p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-2">
            <span className="text-ui font-medium text-muted">Enterprise</span>
            <h3 className="text-title text-ink">{PLANS.enterprise.tagline}</h3>
            <p className="text-read text-body">
              {n(PLANS.enterprise.tasksPerMonth / USAGE_TASKS)}x usage and up, unlimited members and connected sites, SSO, a security review and a named success manager. From ${n(PLANS.enterprise.price)}/mo.
            </p>
          </div>
          <div className="shrink-0 lg:w-56">{action("enterprise", null)}</div>
        </div>
      </div>
    </OpenTip.Provider>
  );
}
