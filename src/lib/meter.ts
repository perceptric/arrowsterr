import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { brandOfBody } from "./brandTasks";
import { adminClient } from "./serverAuth";

// The hidden cost ledger. Every paid call (Claude, DataForSEO, OpenAI, Gemini, Perplexity) adds its
// real cost to the meter for the current request or job, and the total is saved per workspace.
// Customers never see it. It powers margin per plan, per customer, and the cost alert.

// US dollars per million tokens, and per web search. Update when providers change prices.
const CLAUDE: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-sonnet-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-haiku-4-5": [1, 5],
};
export const CLAUDE_SEARCH = 0.01;
/** Haiku 5.5 costs 5 times as much, input and output, when the whole prompt (cached tokens too) is longer than this. */
const HAIKU_LONG = 100_000;
// The same for the ChatGPT models that write (writerModel.ts): input, cached input, output.
const GPT: Record<string, [number, number, number]> = {
  "gpt-6.2-sol": [2, 0.1, 10],
  "gpt-6.2-astra": [8, 0.4, 40],
  "gpt-6.3-astra": [8, 0.4, 40],
};

type Refund = { giveBack: () => Promise<void>; ifFree: boolean };
/** brand: whose tasks the work uses (brandTasks.ts), looked up the first time tasks are taken. Null: nobody's in particular. */
type Brand = () => Promise<string | null>;
type Meter = { cost: number; parts: Record<string, number>; refunds: Refund[]; late: Promise<unknown>[]; brand: Brand };
const store = new AsyncLocalStorage<Meter>();

/** Add a cost to whatever request or job is running now. Does nothing outside a meter. */
export function charge(part: string, usd: number) {
  const m = store.getStore();
  if (!m || !Number.isFinite(usd) || usd <= 0) return;
  m.cost += usd;
  m.parts[part] = (m.parts[part] ?? 0) + usd;
}

/** A paid call nobody waits for any more. The ledger waits for it, so its cost is still counted. */
export function chargeLate(work: Promise<unknown>) {
  store.getStore()?.late.push(work);
}

type ClaudeUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests: number } | null;
};

/** What one reply cost, from its `usage`. Cache reads cost a tenth of input, and cache writes a quarter more. */
export function claudeCost(model: string, u: ClaudeUsage) {
  const [i, o] = CLAUDE[model] ?? CLAUDE["claude-sonnet-5-5"];
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const times = model === "claude-haiku-5-5" && u.input_tokens + read + write > HAIKU_LONG ? 5 : 1;
  return (((u.input_tokens + read * 0.1 + write * 1.25) * i + u.output_tokens * o) * times) / 1e6 + (u.server_tool_use?.web_search_requests ?? 0) * CLAUDE_SEARCH;
}

/** `input` counts the cached tokens too, the way OpenAI reports it. A model not listed is priced as the dearest. */
export function gptCost(model: string, input: number, cachedInput: number, output: number) {
  const [i, c, o] = GPT[model] ?? GPT["gpt-6.3-astra"];
  return ((input - cachedInput) * i + cachedInput * c + output * o) / 1e6;
}

/**
 * Hand an allowance back automatically when the route fails, or (ifFree) when it spent nothing,
 * like a saved result. Used by take() in entitlements.
 */
export function onRefund(giveBack: () => Promise<void>, ifFree: boolean) {
  store.getStore()?.refunds.push({ giveBack, ifFree });
}

/** The brand whose work is running, for counting its tasks. */
export const meterBrand = () => store.getStore()?.brand() ?? Promise.resolve(null);

/** Say whose work is running, once a route or job knows better than its request does. */
export function chargeTo(brandId: string | null) {
  const m = store.getStore();
  if (m) m.brand = async () => brandId;
}

const once = (f: Brand): Brand => {
  let p: Promise<string | null> | null = null;
  return () => (p ??= f().catch(() => null));
};

/** The meter's total so far, for routes that want to report it. */
export const meterTotal = () => store.getStore()?.cost ?? 0;

/**
 * Run work with a meter, then save what it cost to the workspace's ledger.
 * Saving never blocks or fails the work. `about` is a job's payload, which names its brand, site or piece. Without
 * it, work inside other work counts for the same brand.
 */
export async function metered<T>(workspaceId: string | null | undefined, action: string, fn: () => Promise<T>, about?: Record<string, unknown>): Promise<T> {
  const outer = store.getStore()?.brand;
  const m: Meter = { cost: 0, parts: {}, refunds: [], late: [], brand: about && workspaceId ? once(() => brandOfBody(workspaceId, about)) : (outer ?? (async () => null)) };
  try {
    return await store.run(m, fn);
  } finally {
    if (workspaceId && m.cost > 0) void save(workspaceId, action, m);
  }
}

async function save(workspaceId: string, action: string, m: Meter) {
  await Promise.allSettled(m.late);
  const db = adminClient();
  if (!db) return;
  const { error } = await db.from("cost_ledger").insert({ workspace_id: workspaceId, action, cost: Math.round(m.cost * 1e6) / 1e6, parts: m.parts });
  if (error && !/cost_ledger/.test(error.message)) console.error("Cost ledger:", error.message);
}

const open = new WeakMap<Response, Promise<boolean>>();

/** Keep a streamed response's meter open until `work` ends. work resolves false (or throws) when it failed. */
export function streamed(res: Response, work: Promise<boolean>) {
  open.set(res, work);
  return res;
}

/**
 * Wrap a POST route so everything it spends lands on its workspace's ledger, and allowances it took
 * are handed back if it fails or spent nothing. Reads workspaceId from the JSON body.
 * A streamed response (see streamed) settles when its stream ends.
 */
export function meteredRoute(action: string, handler: (request: Request) => Promise<Response>) {
  return async (request: Request) => {
    const body = (await request.clone().json().catch(() => ({}))) as Record<string, unknown>;
    const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : null;
    const m: Meter = { cost: 0, parts: {}, refunds: [], late: [], brand: once(async () => (workspaceId ? brandOfBody(workspaceId, body ?? {}) : null)) };
    let res: Response | null = null;
    const settle = async (ok: boolean) => {
      for (const r of m.refunds) if (!ok || (r.ifFree && m.cost === 0)) await r.giveBack().catch(() => {});
      if (workspaceId && m.cost > 0) void save(workspaceId, action, m);
    };
    try {
      res = await store.run(m, () => handler(request));
      return res;
    } finally {
      const work = res ? open.get(res) : undefined;
      if (work) void work.catch(() => false).then(settle);
      else await settle(Boolean(res) && res!.status < 400);
    }
  };
}
