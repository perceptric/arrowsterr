import "server-only";
// Zippie's tools for the pages that had none: AI Shopping, Visitor Identification, Automations and Email reports.
// The chat's database client is the admin one, so every read and write here is held to the chat's workspace and to
// what the person asking may do on that page.

import { EVENTS } from "./integrationTypes";
import { entitlement } from "./entitlements";
import { ToolError } from "./mcp/protocol";
import { cleanSchedule, WEEKDAYS, whenLine, type When } from "./schedules";
import { addSchedule, SCHEDULE_COLS, turnSchedule } from "./schedulesServer";
import { shopOn, type ShopMode } from "./shopDetect";
import { shopReport } from "./shopReportServer";
import { addShopPrompts } from "./shopRunsServer";
import { buildAccounts, VISIT_CAP, visitCountries, visitsFrom, visitSources } from "./visitorAccounts";
import { SHOWN_DAYS } from "./visits";
import { brandOf, brandsOf, type BrandRef } from "./zippieBrand";
import { MAX_TASKS, REPEATS, runProblem, stepLine, stepsOf, triggerLine, TRIGGERS, type ZippieTask } from "./zippieTasks";
import type { ToolCtx, ZippieTool } from "./zippieTools";

const LIST = 30;
const DAY_MS = 86_400_000;

const str = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const pct = (x: number | null | undefined) => (typeof x === "number" ? Math.round(x * 1000) / 10 : null);
const weekdayOf = (v: unknown) => WEEKDAYS.findIndex((d) => d.toLowerCase() === str(v, 12).toLowerCase());

/** Loaded when it's used: it runs Zippie (ask.ts), which loads this file. */
const automations = () => import("./zippieTasksServer");

/** An automation runs with nobody watching, so it can't start, turn on or schedule more work by itself. */
function attended(ctx: ToolCtx) {
  if (ctx.unattended) throw new ToolError("An automation can't start or schedule other work. Say what you'd suggest, and the person can ask for it in a chat.");
}

/** One automation in this workspace. change: the person must have made it, or be an editor, as on the page. */
async function automationOf(ctx: ToolCtx, id: unknown, change: boolean) {
  const { TASK_COLS } = await automations();
  const { data } = await ctx.db.from("zippie_tasks").select(TASK_COLS).eq("id", str(id, 60)).eq("workspace_id", ctx.ws).maybeSingle();
  if (!data) throw new ToolError("No automation with that id. list_automations shows them.");
  const t = data as unknown as ZippieTask;
  if (change && t.created_by !== ctx.userId && !ctx.canEdit) throw new ToolError("Only the person who made this automation, or an editor, can change it.");
  return { ...t, steps: stepsOf(t), workspace_id: ctx.ws };
}

const automationRow = (t: ZippieTask, brands: BrandRef[]) => {
  const steps = stepsOf(t);
  return { id: t.id, name: t.name, brand: brands.find((b) => b.id === t.brand_id)?.name ?? "All brands", on: t.active, starts: triggerLine(t), timezone: t.trigger === "schedule" ? t.timezone : null, steps: steps.map(stepLine), needs: runProblem({ ...t, steps }), next_run: t.next_run_at, last_run: t.last_run_at, last_result: t.last_status, last_error: t.last_error };
};

type ScheduleRow = When & { id: string; name: string; pages: string[]; recipients: string[]; active: boolean; next_run_at: string | null; last_run_at: string | null };
const scheduleRow = (s: ScheduleRow) => ({ id: s.id, name: s.name, on: s.active, sends: whenLine(s), timezone: s.timezone, pages: s.pages, to: s.recipients, next_send: s.active ? s.next_run_at : null, last_send: s.last_run_at });

export const PLATFORM_TOOLS: ZippieTool[] = [
  {
    name: "get_ai_shopping",
    label: "Reading AI Shopping",
    description: "AI Shopping for a brand: how often ChatGPT and Google's AI Mode show its products to shoppers, against the period before, with the rival brands shown, each product's share, position, price and problems, the shopping questions tracked, the stores and the sources AI uses. Free: uses no tasks.",
    input_schema: { type: "object", properties: { brand: { type: "string" }, days: { type: "number", enum: [7, 30, 90], description: "Default 30." }, engine: { type: "string", enum: ["all", "gpt", "aim"], description: "gpt is ChatGPT, aim is Google's AI Mode. Default all." } } },
    async run(ctx, args) {
      const brand = await brandOf(ctx, args.brand);
      const { data } = await ctx.db.from("brands").select("shop_mode, shop_on").eq("id", brand.id).maybeSingle();
      if (!shopOn((data?.shop_mode ?? "auto") as ShopMode, data?.shop_on ?? null)) return { brand: brand.name, on: false, note: "AI Shopping is off for this brand. It's for brands that sell products, and an editor can turn it on at /ai-shopping." };
      const days = [7, 30, 90].includes(Number(args.days)) ? Number(args.days) : 30;
      const r = await shopReport(ctx.db, brand, days, args.engine === "gpt" || args.engine === "aim" ? args.engine : "all");
      return {
        brand: brand.name,
        on: true,
        days,
        engine: r.engine,
        checks: r.totals,
        numbers: r.numbers,
        numbers_before: r.before,
        brands: r.brands.map((b) => ({ name: b.name, you: b.you, share_pct: pct(b.share?.p), share_before_pct: pct(b.before), position: b.avgPosition })),
        products_total: r.products.length,
        products: r.products.slice(0, LIST).map((p) => ({ title: p.title, share_pct: pct(p.share?.p), position: p.avgPosition, price: p.price, price_shown: p.priceShown, currency: p.currency, in_stock: p.inStock, problems: p.flags, why_missing: p.reason })),
        questions: r.prompts.map((q) => ({ question: q.prompt, category: q.category, on: q.active, share_pct: pct(q.share?.p) })),
        stores: r.stores.slice(0, 15),
        sources: r.sources.slice(0, 15).map((s) => ({ url: s.url, share_pct: pct(s.share) })),
      };
    },
  },
  {
    name: "add_shopping_prompts",
    label: "Adding shopping questions",
    description: "Track new shopping questions in AI Shopping, like \"best running shoes for flat feet\". They're checked every day and each one uses 1 task a day, so list them, say that and get a yes first. Questions that mean the same as a tracked one are skipped.",
    input_schema: { type: "object", properties: { brand: { type: "string" }, prompts: { type: "array", maxItems: 40, items: { type: "object", properties: { prompt: { type: "string" }, category: { type: "string" } }, required: ["prompt"] } } }, required: ["prompts"] },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can add shopping questions.");
      const brand = await brandOf(ctx, args.brand);
      const r = await addShopPrompts(ctx.db, ctx.ws, brand.id, args.prompts);
      if ("error" in r) throw new ToolError(r.error);
      return { brand: brand.name, added: r.added, note: r.added.length ? "They're checked in the next daily run. Each one uses 1 task a day." : "All of those are tracked already." };
    },
  },
  {
    name: "get_visitors",
    label: "Reading site visitors",
    description: `The companies that visited the brand's site in the last ${SHOWN_DAYS} days, from Visitor Identification: each company's visits, pages read, buying stage and score with the reasons, plus where visits came from. people_known counts visitors who gave their name in a form; the names are only on the page. Free: uses no tasks.`,
    input_schema: { type: "object", properties: { brand: { type: "string" }, limit: { type: "number", description: `Companies to list. Default ${LIST}, max 100.` } } },
    async run(ctx, args) {
      const brand = await brandOf(ctx, args.brand);
      const { data: site } = await ctx.db.from("visitor_sites").select("domain, seen_at").eq("brand_id", brand.id).maybeSingle();
      if (!site) return { brand: brand.name, connected: false, note: "Visitor Identification isn't set up for this brand. An editor adds its tag at /visitors." };
      const now = Date.now();
      const { data, error } = await ctx.db
        .from("site_visits")
        .select("id, first_seen, last_seen, company_domain, company_name, country, city, source, referrer, pages, active_ms, person_email, person_name, form_page, filled_at")
        .eq("brand_id", brand.id)
        .gte("day", new Date(now - SHOWN_DAYS * DAY_MS).toISOString().slice(0, 10))
        .order("last_seen", { ascending: false })
        .limit(VISIT_CAP);
      if (error) throw new Error(error.message);
      const visits = visitsFrom(data);
      const accounts = buildAccounts(visits, now);
      const pagesOf = (domain: string) => [...new Set(visits.filter((v) => v.company?.domain === domain).flatMap((v) => v.pages.map((p) => p.path)))].slice(0, 10);
      return {
        brand: brand.name,
        site: site.domain,
        tag_last_seen: site.seen_at,
        days: SHOWN_DAYS,
        visits: visits.length,
        companies_total: accounts.length,
        // People's names and emails stay out: only how many are known.
        companies: accounts.slice(0, Math.min(100, Math.max(1, Math.round(Number(args.limit) || LIST)))).map((a) => ({ name: a.name, domain: a.domain, country: a.country, city: a.city, stage: a.stage, score: a.score, score_week_ago: a.scoreWeekAgo, why: a.reasons.map((x) => x.label), visits: a.visits, people_known: a.people.length, pages: pagesOf(a.domain), last_seen: new Date(a.lastSeen).toISOString() })),
        sources: visitSources(visits).slice(0, 10).map((s) => ({ name: s.name, visits: s.visits })),
        countries: visitCountries(visits).slice(0, 10),
      };
    },
  },
  {
    name: "list_automations",
    label: "Reading automations",
    description: "The workspace's automations: the brand each works on, what starts it, its steps, whether it's on, its next run and how the last one went.",
    input_schema: { type: "object", properties: {} },
    async run(ctx) {
      const { beforeAutomations, TASK_COLS } = await automations();
      const brands = await brandsOf(ctx);
      const { data, error } = await ctx.db.from("zippie_tasks").select(TASK_COLS).eq("workspace_id", ctx.ws).order("created_at", { ascending: false }).limit(MAX_TASKS);
      if (error) throw beforeAutomations(error) ? new ToolError("Automations turn on after the next update.") : new Error(error.message);
      return { automations: ((data ?? []) as unknown as ZippieTask[]).map((t) => automationRow(t, brands)) };
    },
  },
  {
    name: "create_automation",
    label: "Building an automation",
    description: `Build an automation: work Zippie does on a schedule, after an event, or when someone presses Run. It's saved turned off, so show the person what it does and turn it on with turn_automation once they say yes. Steps run in order: ask (Zippie does the prompt, so write it as a complete instruction), wait, email (Zippie's last answer, to people in the workspace) and chat (posts it to Slack, Teams or Discord). It needs at least one ask step. Each ask uses tasks every run. Ask for the person's time zone if you don't know it.`,
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        trigger: { type: "string", enum: TRIGGERS.map((t) => t.id) },
        repeat: { type: "string", enum: REPEATS.map((r) => r.id), description: "For a schedule." },
        weekday: { type: "string", enum: WEEKDAYS, description: "For every week." },
        monthday: { type: "number", description: "For every month, 1 to 28." },
        hour: { type: "number", description: "0 to 23, in the time zone." },
        timezone: { type: "string", description: "Like Europe/London." },
        event: { type: "string", enum: Object.keys(EVENTS), description: "For an event." },
        brand: { type: "string", description: 'The brand it works on, and whose events start it. Leave out for the brand on screen. "all" for every brand.' },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["ask", "wait", "email", "chat"] },
              prompt: { type: "string", description: "For ask." },
              amount: { type: "number", description: "For wait." },
              unit: { type: "string", enum: ["hours", "days"], description: "For wait." },
              to: { type: "string", enum: ["me", "admins", "everyone"], description: "For email." },
              subject: { type: "string", description: "For email." },
            },
            required: ["type"],
          },
        },
      },
      required: ["name", "trigger", "steps"],
    },
    async run(ctx, args) {
      attended(ctx);
      const brand = str(args.brand).toLowerCase() === "all" ? null : (await brandOf(ctx, args.brand)).id;
      const { createAutomation } = await automations();
      const r = await createAutomation(ctx.db, ctx.ws, ctx.userId, { ...args, weekday: weekdayOf(args.weekday), brand_id: brand });
      if ("error" in r) throw new ToolError(r.error);
      return { automation: automationRow(r.task, await brandsOf(ctx)), note: "Saved, and turned off. Say what it does and when, and ask before turning it on. It's at /automations." };
    },
  },
  {
    name: "turn_automation",
    label: "Switching an automation",
    description: "Turn an automation on or off by its id. Turned on, it runs as this person and uses tasks each run, so ask first.",
    input_schema: { type: "object", properties: { id: { type: "string" }, on: { type: "boolean" } }, required: ["id", "on"] },
    async run(ctx, args) {
      attended(ctx);
      const task = await automationOf(ctx, args.id, true);
      const { turnAutomation } = await automations();
      const r = await turnAutomation(ctx.db, task, ctx.userId, args.on === true);
      if ("error" in r) throw new ToolError(r.error);
      return { automation: automationRow(r.task, await brandsOf(ctx)) };
    },
  },
  {
    name: "run_automation",
    label: "Starting an automation",
    description: "Run an automation once now, by its id. It works in the background in its own chat, and its email and team chat steps really send, so ask first.",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    async run(ctx, args) {
      attended(ctx);
      const task = await automationOf(ctx, args.id, false);
      const { startRun } = await automations();
      const r = await startRun(ctx.db, task, "manual", { userId: ctx.userId });
      if ("error" in r) throw new ToolError(r.error);
      return { started: true, name: task.name, note: "It's running in the background. Its chat and progress are at /automations." };
    },
  },
  {
    name: "list_email_reports",
    label: "Reading email reports",
    description: "The PDF reports this workspace emails every week or month: what's in each, who gets it, when it goes out next and whether it's on.",
    input_schema: { type: "object", properties: {} },
    async run(ctx) {
      const { data, error } = await ctx.db.from("report_schedules").select(SCHEDULE_COLS).eq("workspace_id", ctx.ws).order("created_at", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return { reports: ((data ?? []) as unknown as ScheduleRow[]).map(scheduleRow) };
    },
  },
  {
    name: "create_email_report",
    label: "Scheduling an email report",
    description: "Schedule a PDF report on a brand's AI visibility by email, every week or month. It starts sending right away on its schedule, so confirm the pages, people, day, hour and time zone first. From chat it only goes to people in this workspace; anyone outside is added at /email-reports.",
    input_schema: {
      type: "object",
      properties: {
        brand: { type: "string" },
        name: { type: "string" },
        pages: { type: "array", items: { type: "string", enum: ["prompts", "competitors", "sources"] } },
        cadence: { type: "string", enum: ["weekly", "monthly"] },
        weekday: { type: "string", enum: WEEKDAYS, description: "For weekly." },
        monthday: { type: "number", description: "For monthly, 1 to 28." },
        hour: { type: "number", description: "0 to 23, in the time zone." },
        timezone: { type: "string", description: "Like Europe/London." },
        recipients: { type: "array", items: { type: "string" }, description: "Teammates' emails. Leave out for just this person." },
        subject: { type: "string" },
      },
      required: ["pages", "cadence", "hour", "timezone"],
    },
    async run(ctx, args) {
      attended(ctx);
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can schedule email reports.");
      const brand = await brandOf(ctx, args.brand);
      const { data } = await ctx.db.from("workspace_members").select("user_id, email").eq("workspace_id", ctx.ws);
      const members = ((data ?? []) as { user_id: string; email: string | null }[]).filter((m) => m.email).map((m) => ({ id: m.user_id, email: m.email!.toLowerCase() }));
      const asked = (Array.isArray(args.recipients) ? args.recipients : []).map((e) => str(e).toLowerCase()).filter(Boolean);
      // Text Zippie reads on other sites must never be able to send a brand's report to a stranger.
      const outside = asked.filter((e) => !members.some((m) => m.email === e));
      if (outside.length) throw new ToolError(`Not in this workspace: ${outside.join(", ")}. From chat, reports only go to teammates. Anyone else is added at /email-reports.`);
      const recipients = asked.length ? asked : members.filter((m) => m.id === ctx.userId).map((m) => m.email);
      const clean = cleanSchedule({ ...args, brandId: brand.id, recipients, weekday: weekdayOf(args.weekday), params: { days: args.cadence === "monthly" ? 30 : 7 } }, (await entitlement(ctx.ws)).limits.historyDays);
      if ("error" in clean) throw new ToolError(clean.error);
      const r = await addSchedule(ctx.db, ctx.ws, ctx.userId, clean.value);
      if ("error" in r) throw new ToolError(r.error);
      return { report: scheduleRow(r.schedule as unknown as ScheduleRow), note: "It's on. Change or delete it at /email-reports." };
    },
  },
  {
    name: "turn_email_report",
    label: "Switching an email report",
    description: "Pause an email report or turn it back on, by its id from list_email_reports.",
    input_schema: { type: "object", properties: { id: { type: "string" }, on: { type: "boolean" } }, required: ["id", "on"] },
    async run(ctx, args) {
      attended(ctx);
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can change email reports.");
      const r = await turnSchedule(ctx.db, ctx.ws, str(args.id, 60), args.on === true);
      if ("error" in r) throw new ToolError(r.error);
      return { report: scheduleRow(r.schedule as unknown as ScheduleRow) };
    },
  },
];
