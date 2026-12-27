"use client";

import { createContext, useContext, useEffect, useId, useState } from "react";
import { ARTICLE_TASKS, articlesOn, cardPrice, PLANS, PROMPT_STEP, SELF_SERVE, TASK_COST, TASK_STEP, UNLIMITED, type Interval, type Plan, type PlanId } from "@/lib/plans";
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
/** The website's steps for connecting an AI app and publishing from it. */
const AI_GUIDE = "https://arrowsterr.com/mcp/#publish";

/** What each feature does, for the (i) tooltips on the cards. The website's aw_plan_tips() has the same words. */
export const FEATURE_TIPS = {
  auto: ["Auto-publish", "Turn on Autopilot and pick a time, every day or on weekdays. It takes the next article on your calendar, writes it in your brand voice and puts it live on your website. Want to read it first? It can save drafts instead. Works with WordPress, Shopify, Webflow, Framer, Wix, Ghost, HubSpot, Contentful, Sanity, Strapi or any webhook."],
  ai: ["Publish from your favorite AI", "Connect your website once, then connect Arrowsterr to Claude, ChatGPT, Cursor or another AI app. Ask it to write your next article, and it sends the article to your website, live or as a draft."],
  strategy: ["Revenue-driven content strategy", "An AI agent studies your business and finds what people search when they're close to buying. Then it fills your calendar with articles to win those searches, each with a title, a target keyword and its own day."],
  links: ["Backlink research", "See who links to any website or page, the words they link with and how that changed over 12 months. Look up a competitor to find websites worth asking for a link."],
  google: ["Google Search Console and GA4", "Clicks and positions from Search Console, next to visits and conversions from Google Analytics 4. See which articles bring people in and which pages are slipping."],
  prompts: ["AI search tracking", "Track the questions your buyers ask AI. We ask ChatGPT, Gemini, AI Overviews and AI Mode every day, and Claude and Perplexity every week. You see if your brand is named, where it ranks and who AI recommends instead."],
  api: ["Slack, Zapier & API", "Slack alerts when AI starts or stops naming you. Send your data to Zapier, Make, n8n, Google Sheets and Looker Studio, or build on our REST API."],
  wl: ["White-label reports", "Your logo and colors on every report, with no Arrowsterr branding. Send it to clients as your own."],
} as const;
type TipKey = keyof typeof FEATURE_TIPS;

/** What each action uses, for the articles tooltip. */
export const TASK_USES: { text: string; tasks: number }[] = [
  { text: "One article (research, outline, write)", tasks: ARTICLE_TASKS },
  { text: "A content brief", tasks: TASK_COST.brief },
  { text: "A competitive analysis", tasks: TASK_COST.gap },
  { text: "A backlink lookup", tasks: TASK_COST.backlinks },
  { text: "A keyword lookup", tasks: TASK_COST.keyword },
  { text: "A message to Zippie, your AI agent", tasks: TASK_COST.ai },
  { text: "A step from your own AI", tasks: TASK_COST.mcp },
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

/** What someone picked on a card: extra task steps (sold as articles) and extra prompt steps. */
export type Choice = { tasks: number; prompts: number };
const NO_STEPS: Choice = { tasks: 0, prompts: 0 };

const tipBox = "absolute top-full z-40 rounded-aw border border-rule bg-paper p-3.5 text-left text-ui leading-relaxed font-normal text-muted shadow-aw-lg";

/** Which (i) tooltip is open on the grid. Only one at a time; a click outside or Escape closes it. */
const OpenTip = createContext<{ open: string | null; setOpen: (id: string | null) => void }>({ open: null, setOpen: () => {} });

/** An (i) button, or the underlined words in `under`. Clicking it opens or closes the box in `children`, which the caller places with `place`. */
function InfoTip({ label, title, place, under, children }: { label?: string; title: string; place: string; under?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  const { open, setOpen } = useContext(OpenTip);
  const shown = open === id;
  const look = under
    ? "cursor-pointer text-left underline decoration-brand decoration-2 underline-offset-4 hover:text-brand"
    : `inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full border border-current text-tiny leading-none font-medium hover:text-brand ${shown ? "text-brand" : "text-muted"}`;
  return (
    <>
      <button type="button" data-tip={id} aria-label={label} aria-expanded={shown} aria-controls={id} onClick={() => setOpen(shown ? null : id)} className={look}>
        {under ?? "i"}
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

/** One feature: icon, a label with an (i) that explains it on click, and a check, or `end` in its place. */
function Row({ icon, text, end, logos, tip }: { icon: React.ReactNode; text: React.ReactNode; end?: React.ReactNode; logos?: React.ReactNode; tip?: TipKey }) {
  return (
    <li className="relative flex items-start gap-3 py-2 text-read leading-snug text-ink">
      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center text-brand">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-balance">
          {text}
          {tip ? (
            <span className="ml-1.5 inline-flex align-middle">
              <InfoTip label={`About ${FEATURE_TIPS[tip][0]}`} title={FEATURE_TIPS[tip][0]} place="-right-2 -left-2 mt-1">
                <span className="mb-1 block text-lead font-semibold text-ink">{FEATURE_TIPS[tip][0]}</span>
                {FEATURE_TIPS[tip][1]}
              </InfoTip>
            </span>
          ) : null}
        </span>
        {logos}
      </span>
      <span className="ml-2 shrink-0">{end ?? <Check />}</span>
    </li>
  );
}

const Icon = ({ name }: { name: string }) => <NavIcon name={name} />;
const Logo = ({ l }: { l: { name: string; logo: string } }) => <BrandLogo src={l.logo} name={l.name} size={18} />;

/** "60+ SEO skills", with an (i) that lists what they cover. */
function SkillsRow() {
  return (
    <Row
      icon={<Icon name="bot" />}
      text={
        <>
          60+ SEO skills built from 10+ years of SEO consulting
          <span className="ml-1.5 inline-flex align-middle">
            <InfoTip label="What the skills cover" title="What the skills cover" place="-right-2 -left-2 mt-1">
              <span className="mb-1 block text-lead font-semibold text-ink">What the skills cover</span>
              {SKILL_GROUPS.map((s) => (
                <span key={s} className="block">
                  • {s}
                </span>
              ))}
            </InfoTip>
          </span>
        </>
      }
    />
  );
}

function Price({ id, pick, interval }: { id: PlanId; pick: Choice; interval: Interval }) {
  const monthly = Math.round(cardPrice(id, "month", pick.prompts, pick.tasks));
  const yearly = cardPrice(id, "year", pick.prompts, pick.tasks);
  return (
    <div>
      <div className="flex items-end gap-1.5">
        {interval === "year" ? <span className="aw-num mb-1.5 text-head text-faint line-through">${n(monthly)}</span> : null}
        <span className="aw-num text-display leading-none font-semibold text-ink">${n(interval === "year" ? Math.round(yearly) : monthly)}</span>
        <span className="mb-1 text-lead text-muted">/mo</span>
      </div>
      <p className="aw-small mt-2">{interval === "year" ? `$${n(Math.round(yearly * 12))} billed yearly after your trial` : "Billed monthly after your trial"}</p>
    </div>
  );
}

const stepBtn = "flex h-7 w-7 items-center justify-center rounded-full bg-paper text-lead text-ink shadow-aw-sm hover:bg-surface-2 disabled:cursor-default disabled:text-faint disabled:opacity-60";

/** A "–  +" pair. Only the card's price changes. */
function Steps({ value, max, onChange, less, more }: { value: number; max: number; onChange: (v: number) => void; less: string; more: string }) {
  return (
    <span className="ml-auto flex shrink-0 gap-2">
      <button type="button" className={stepBtn} aria-label={less} disabled={value <= 0} onClick={() => onChange(value - 1)}>
        –
      </button>
      <button type="button" className={stepBtn} aria-label={more} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </span>
  );
}

/** "10 articles/mo", underlined: a click shows the tasks behind it. Starter's leave room for research, so only the bigger plans say "up to". */
function Articles({ id, pick, setPick }: { id: PlanId; pick: Choice; setPick: (p: Choice) => void }) {
  const articles = articlesOn(id, pick.tasks);
  const tasks = PLANS[id].tasksPerMonth + pick.tasks * TASK_STEP.tasks;
  const upTo = tasks <= articles * ARTICLE_TASKS;
  return (
    <div className="relative flex items-center gap-3 text-head font-semibold text-ink">
      <InfoTip
        title="How articles are counted"
        place="right-0 left-0 mt-2"
        under={
          <>
            {upTo ? "Up to " : ""}
            <span className="aw-num">{n(articles)}</span> articles/mo
          </>
        }
      >
        <span className="mb-1 block text-lead font-semibold text-ink">How articles are counted</span>
        <span className="mb-3 block">
          You get {n(tasks)} tasks a month, and an article takes {ARTICLE_TASKS}. Research and chats use a few each. Press + for {articlesOn(id, 1) - articlesOn(id)} more articles.
        </span>
        {TASK_USES.map((u, i) => (
          <span key={u.text} className={`flex justify-between gap-3 py-1 ${i ? "border-t border-rule-faint" : ""}`}>
            <span>{u.text}</span>
            <span className="aw-num font-semibold text-ink">{n(u.tasks)}</span>
          </span>
        ))}
      </InfoTip>
      <Steps value={pick.tasks} max={TASK_STEP.max} onChange={(v) => setPick({ ...pick, tasks: v })} less="Fewer articles" more={`${articlesOn(id, 1) - articlesOn(id)} more articles a month`} />
    </div>
  );
}

function Card({ id, interval, current, pick, setPick, action }: { id: PlanId; interval: Interval; current: boolean; pick: Choice; setPick: (p: Choice) => void; action: (plan: PlanId, choice: Choice) => React.ReactNode }) {
  const p: Plan = PLANS[id];
  const hot = id === "scale";
  const below = SELF_SERVE[SELF_SERVE.indexOf(id) - 1];
  return (
    <div className={`relative flex flex-col rounded-aw-lg border bg-paper p-6 ${hot || current ? "border-2 border-brand" : "border-rule"}`}>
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
        <Articles id={id} pick={pick} setPick={setPick} />
      </div>
      <div className="mt-5 flex items-center justify-center gap-4 border-y border-dashed border-rule py-3.5 text-read text-muted">
        <span className="flex items-center gap-2">
          <span className="text-brand">
            <Icon name="user" />
          </span>
          {count(p.seats, "seat")}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-brand">
            <Icon name="globe" />
          </span>
          {count(p.brands, "brand")}
        </span>
      </div>
      <ul className="flex flex-1 flex-col pt-2">
        {below ? (
          <li className="py-2 text-read font-semibold text-ink">Everything in {PLANS[below].name}, plus:</li>
        ) : (
          <>
            <Row icon={<Icon name="upload" />} text="Auto-publish to your website" logos={<LogoRow logos={CMS} more={CMS_MORE} />} tip="auto" />
            <Row
              icon={<Icon name="code" />}
              text={
                <>
                  Connect your website and publish from your favorite AI (
                  <a href={AI_GUIDE} target="_blank" rel="noopener" className="text-brand underline underline-offset-2">
                    guide
                  </a>
                  )
                </>
              }
              logos={<LogoRow logos={MCP_APPS} more={2} />}
              tip="ai"
            />
            <Row icon={<Icon name="calendar" />} text="Revenue-driven content strategy" tip="strategy" />
            <Row icon={<Icon name="chain" />} text="Backlink research" tip="links" />
            <SkillsRow />
            <Row icon={<Logo l={LOGOS.gsc} />} text="Google Search Console and GA4" tip="google" />
          </>
        )}
        {id === "scale" ? <Row icon={<Icon name="plug" />} text="Slack, Zapier & API" logos={<LogoRow logos={[LOGOS.slack, LOGOS.zapier]} />} tip="api" /> : null}
        {id === "agency" ? <Row icon={<Icon name="tag" />} text="White-label reports" tip="wl" /> : null}
        <Row
          icon={<Icon name="radar" />}
          text={`${n(p.prompts + pick.prompts * PROMPT_STEP.prompts)} prompts tracked in AI search`}
          tip="prompts"
          end={<Steps value={pick.prompts} max={PROMPT_STEP.max} onChange={(v) => setPick({ ...pick, prompts: v })} less="Fewer prompts" more={`${PROMPT_STEP.prompts} more prompts`} />}
        />
      </ul>
    </div>
  );
}

/**
 * Starter, Pro and Agency side by side, then Enterprise. Each card has its own articles and prompts steppers. `action` draws each plan's button for what's picked on its card. `current` starts the current plan's card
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
              {n(PLANS.enterprise.articlesPerMonth)}+ articles and {n(PLANS.enterprise.tasksPerMonth)}+ tasks a month, unlimited seats and brands, SSO, a security review and a named success manager. From ${n(PLANS.enterprise.price)}/mo.
            </p>
          </div>
          <div className="shrink-0 lg:w-56">{action("enterprise", null)}</div>
        </div>
      </div>
    </OpenTip.Provider>
  );
}
