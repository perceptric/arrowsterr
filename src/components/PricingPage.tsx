"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { ARTICLE_TASKS, articlesIn, PLANS, PROMPT_STEP, SELF_SERVE, stepPrice, TASK_COST, UNLIMITED, USAGE_STEP, USAGE_TASKS, usageOn, type Interval, type Plan, type PlanId } from "@/lib/plans";
import { SALES } from "./BillingPage";
import { BrandLogo } from "./BrandLogo";
import { Figure } from "./Figure";
import { Logo } from "./Logo";
import { NavIcon } from "./NavIcon";
import { CMS, CMS_MORE, IntervalSwitch, LogoRow, LogoStack, LOGOS, MCP_APPS, PlanGrid } from "./PlanGrid";
import { buttonClass } from "./ui";
import { signupHref } from "@/lib/planPick";

const n = (v: number) => v.toLocaleString("en-US");
/** Members and sites, where a big number stands for no limit. Tasks are always a real number. */
const cap = (v: number) => (v >= UNLIMITED ? "Unlimited" : n(v));
const yes = (on: boolean) => (on ? "✓" : "–");
const history = (d: number) => (d >= 365 ? `${Math.round(d / 365)} yr` : `${Math.round(d / 30)} months`);

type Cell = (p: Plan, id: PlanId) => string;
type CompareRow = { label: string; icon: React.ReactNode; logos?: React.ReactNode; value: Cell };
const icon = (name: string) => <NavIcon name={name} />;
const logo = (l: { name: string; logo: string }) => <BrandLogo src={l.logo} name={l.name} size={18} />;

const ROWS: { group: string; rows: CompareRow[] }[] = [
  {
    group: "Usage",
    rows: [
      { label: "Usage", icon: icon("zap"), value: (p, id) => `${usageOn(id)}x` },
      { label: "Tasks a month, for everything Zippie does", icon: icon("gauge"), value: (p) => n(p.tasksPerMonth) },
      { label: "Articles, if you only write", icon: icon("pen"), value: (p) => `Up to ${n(articlesIn(p.tasksPerMonth))}` },
      { label: "Connected sites", icon: icon("globe"), value: (p) => cap(p.brands) },
      { label: "Members", icon: icon("user"), value: (p) => cap(p.seats) },
    ],
  },
  {
    group: "Content that brings customers",
    rows: [
      { label: "Zippie with 60+ SEO skills", icon: icon("bot"), value: (p) => yes(p.mcp) },
      { label: "Revenue-driven content strategy and calendar", icon: icon("calendar"), value: (p) => yes(p.plansPerMonth > 0) },
      { label: "Auto-publish to your website", icon: icon("upload"), logos: <LogoRow logos={CMS} more={CMS_MORE} />, value: (p) => yes(p.writer === "full") },
      { label: "Publish from your favorite AI", icon: icon("code"), logos: <LogoRow logos={MCP_APPS} more={2} />, value: (p) => yes(p.mcp) },
    ],
  },
  {
    group: "Research",
    rows: [
      { label: "Keyword research, 8.4 billion keywords", icon: icon("search"), value: () => "✓" },
      { label: "Backlink research", icon: icon("chain"), value: () => "✓" },
      { label: "Competitor and domain research", icon: icon("globe"), value: () => "✓" },
      { label: "Keyword gap", icon: icon("gap"), value: () => "✓" },
    ],
  },
  {
    group: "Results and reports",
    rows: [
      { label: "Google Search Console", icon: logo(LOGOS.gsc), value: () => "✓" },
      { label: "Google Analytics 4", icon: logo(LOGOS.ga4), value: () => "✓" },
      { label: "Visits tracked on your site", icon: icon("trend"), value: (p) => (p.pageviewsPerMonth >= 1_000_000 ? `${p.pageviewsPerMonth / 1_000_000}M` : `${p.pageviewsPerMonth / 1000}k`) },
      { label: "8 report templates", icon: icon("doc"), value: (p) => yes(p.reports === "templates" || p.reports === "whitelabel") },
      { label: "White-label reports", icon: icon("tag"), value: (p) => yes(p.reports === "whitelabel") },
      { label: "Slack, Zapier & API", icon: icon("plug"), logos: <LogoRow logos={[LOGOS.slack, LOGOS.zapier]} />, value: (p) => yes(p.alerts) },
    ],
  },
  {
    group: "AI visibility",
    rows: [
      { label: "Prompts tracked", icon: icon("radar"), logos: <LogoStack size={16} />, value: (p) => n(p.prompts) },
      { label: "On-demand checks a day", icon: icon("pulse"), value: (p) => n(p.checkNowPerDay) },
      { label: "Competitors per site", icon: icon("swap"), value: (p) => n(p.competitors) },
      { label: "History", icon: icon("clock"), value: (p) => history(p.historyDays) },
    ],
  },
];

const FAQ: { q: string; a: string }[] = [
  { q: "Is there a free trial?", a: "Yes. Every plan starts with 7 days free, with the AI Writer and no card. When the trial ends, your workspace waits for you to pick a plan. Nothing is deleted." },
  {
    q: "What does 1x, 3x and 5x usage mean?",
    a: `1x is ${n(USAGE_TASKS)} tasks a month. Everything you run uses a few: an article is ${ARTICLE_TASKS}, a content brief ${TASK_COST.brief}, a keyword or backlink lookup ${TASK_COST.keyword} and a message to Zippie ${TASK_COST.ai}. If you only write articles, that's up to ${SELF_SERVE.map((id) => articlesIn(PLANS[id].tasksPerMonth)).join(", ").replace(/, (\d+)$/, " or $1")} a month. Writing an article again is free.`,
  },
  {
    q: "What do I get on Starter?",
    a: `Everything you need to win customers from search on one website: Zippie and its 60+ SEO skills, a content strategy, articles published for you, keyword and backlink research, Google Search Console and GA4, and AI visibility tracking. It has 1x usage. Slack, Zapier and the API start on Pro, and white-label reports are on Agency.`,
  },
  { q: "Can it publish without me?", a: "Yes. Turn on Autopilot, and it writes the next article on your calendar and puts it live at the time you pick. If you'd like to read each one first, it can save them as drafts. It stays off until you turn it on." },
  { q: "Can I publish from Claude or ChatGPT?", a: "Yes, on every plan. Connect your website and your AI app once. Then ask your AI to write the next article, and it sends it to your website, live or as a draft." },
  {
    q: "What if I need more usage?",
    a: `Press + on any card. Each press adds 1x, which is ${n(USAGE_TASKS)} tasks, for $${stepPrice(USAGE_STEP, "month")} a month, and the price on the card changes as you go. Ran out mid-month? Buy a task pack on the Billing page. Pack tasks never expire and are used after your monthly tasks.`,
  },
  { q: "Will I get more customers?", a: "Nobody can promise that, and new articles often need a few months to climb on Google. You can follow the clicks, visits and conversions for each article as they come in, so you'll know what's working." },
  { q: "Do you track AI visibility too?", a: `Yes. Starter tracks ${PLANS.foundation.prompts} prompts, the questions your buyers ask AI, on ChatGPT, Claude, Gemini, Perplexity, Google AI Overviews and AI Mode. Pro tracks ${PLANS.scale.prompts} and Agency ${PLANS.agency.prompts}, and you can add ${PROMPT_STEP.prompts} more for $${PROMPT_STEP.price} a month.` },
  { q: "Can I change plans later?", a: "Any time. Upgrades start right away and you only pay the difference. Downgrades credit what is left of your month." },
];

/** The public pricing page. */
export function PricingPage() {
  const [cycle, setCycle] = useState<Interval>("month");
  const trial = (href: string, primary: boolean) => (
    <Link href={href} className={`aw-btn aw-btn--block ${primary ? "aw-btn--primary" : "aw-btn--secondary"}`}>
      Try 7 days free
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[15px] w-[15px] fill-none stroke-current stroke-[2.2]" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 17 17 7M8 7h9v9" />
      </svg>
    </Link>
  );
  return (
    <main className="min-h-screen bg-paper">
      <div className="bg-[radial-gradient(1200px_500px_at_50%_-120px,var(--signal-soft),transparent)]">
        <header className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-6 sm:px-8">
          <Link href="/" aria-label="Arrowsterr home">
            <Logo size="sm" />
          </Link>
          <nav className="flex items-center gap-2">
            <Link href="/" className="aw-btn aw-btn--secondary aw-btn--sm">
              Sign in
            </Link>
            <Link href="/signup" className="aw-btn aw-btn--primary aw-btn--sm hidden sm:inline-flex">
              Try 7 days free
            </Link>
          </nav>
        </header>

        <section className="mx-auto flex max-w-4xl flex-col items-center gap-6 px-4 pt-10 pb-12 text-center sm:px-8">
          <h1 className="aw-display mb-0">Pricing</h1>
          <p className="aw-lede max-w-2xl">AI agents that get customers from Google and AI answers. Zippie plans, writes and publishes for you. Every plan starts with a 7-day free trial, no card.</p>
          <IntervalSwitch value={cycle} onChange={setCycle} />
        </section>
      </div>

      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-8">
        <PlanGrid
          interval={cycle}
          action={(id, choice) =>
            id === "enterprise" || !choice ? (
              <a href={SALES} className={buttonClass("secondary", "md", true)}>
                Talk to us
              </a>
            ) : (
              trial(signupHref({ plan: id, interval: cycle, ...choice }), id === "scale")
            )
          }
        />
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-8">
        <h2 className="aw-h2 mb-6 text-center">Compare plans</h2>
        <div className="overflow-x-auto rounded-aw-lg border border-rule bg-paper">
          <table className="w-full min-w-[760px] text-lead">
            <thead>
              <tr className="border-b border-rule">
                <th className="w-[40%] p-4 text-left font-medium text-muted" />
                {SELF_SERVE.map((id) => (
                  <th key={id} className={`p-4 text-center ${id === "scale" ? "bg-brand-pale/50" : ""}`}>
                    <span className="block text-read font-medium text-ink">{PLANS[id].name}</span>
                    <span className="aw-num text-ui font-normal text-muted">${cycle === "year" ? PLANS[id].annual : PLANS[id].price}/mo</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((g) => (
                <Fragment key={g.group}>
                  <tr>
                    <td colSpan={SELF_SERVE.length + 1} className="bg-surface-2 px-4 py-2.5 text-note font-medium text-muted">
                      {g.group}
                    </td>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={r.label} className="border-t border-rule-faint">
                      <td className="p-4 text-ink">
                        <span className="flex items-start gap-3">
                          <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center text-brand">
                            {r.icon}
                          </span>
                          <span className="flex flex-col gap-1.5">
                            {r.label}
                            {r.logos}
                          </span>
                        </span>
                      </td>
                      {SELF_SERVE.map((id) => {
                        const v = r.value(PLANS[id], id);
                        return (
                          <td key={id} className={`p-4 text-center ${id === "scale" ? "bg-brand-pale/50" : ""} ${v === "✓" ? "text-brand" : v === "–" ? "text-faint" : "aw-num text-ink"}`}>
                            {v}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-4 pb-20 sm:px-8">
        <h2 className="aw-h2 mb-6 text-center">Questions</h2>
        <div className="aw-faq">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <div className="aw-faq__a">
                <p>{f.a}</p>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-8">
        <div className="aw-fig-panel items-center gap-6 rounded-aw-xl px-6 py-10 sm:px-14 md:grid-cols-2">
          <div className="flex max-w-md flex-col items-start gap-4 md:justify-self-start">
            <h2 className="text-display text-balance text-ink">Try Arrowsterr free for 7 days</h2>
            <p className="text-read text-body">Add your website, and we&apos;ll fill your calendar with articles made to bring you customers. You don&apos;t need a card to start.</p>
            <Link href="/signup" className={buttonClass("primary", "lg")}>
              Try 7 days free
            </Link>
          </div>
          <Figure name="mark" play />
        </div>
      </section>
    </main>
  );
}
