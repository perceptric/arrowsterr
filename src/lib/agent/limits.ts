// Limits for one agent run (docs/draft-visuals-design.md, section 4). Pure.

const MINUTE_MS = 60_000;
const RUN_MINUTES = 15;
const RENDER_WAIT_MINUTES = 4;

export const MAX_TURNS = 40;
export const MAX_RENDERS = 30; // screenshots and drawings together; the tools count these
export const MAX_TAKES_PER_URL = 3;
export const RUN_MS = RUN_MINUTES * MINUTE_MS; // 15 * 60_000
export const MAX_COST_USD = 2;
export const RENDER_WAIT_MS = RENDER_WAIT_MINUTES * MINUTE_MS; // 4 * 60_000: the longest wait for one worker job
export const TURN_BUDGET_MS = 90_000; // model time in one job-turn before handing back to the queue
export const MAX_ERRORS = 3; // model errors in a row
export const WAIT_S = 10; // seconds between job-turns while waiting on the worker or after a model error
