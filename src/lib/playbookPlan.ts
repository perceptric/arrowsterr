// Which playbook email a workspace gets next, if any. Pure, so tests can walk every path.
// The sender (src/lib/playbook.ts) loads the state; the words live in src/lib/emails.ts (playbookEmail). Plan: docs/emails.md.
//
// The playbook is a run of short lessons, two a week, in the style of a founder's newsletter: one idea, one Zippie
// question and a button that opens Zippie with it typed in (/home?ask=). Each lesson goes out once per
// workspace, in order, on Tuesday and Thursday between 9:00 and 18:00 in the workspace's time zone.
//
// It starts once the workspace is 7 days old and has AI answers, so the getting-started emails go first. It never goes
// out within 20 hours of another app email to the same workspace.

/**
 * The one switch for the lessons: whether they send, and whether Settings, Notifications shows them. When it turns on,
 * every workspace older than START_DAYS gets its first lesson on the next Tuesday or Thursday.
 */
export const PLAYBOOK_ON: boolean = false;

export const LESSONS = ["buyers", "competitors", "sources", "crawlers", "engines", "facts", "pages", "monday"] as const;
export type Lesson = (typeof LESSONS)[number];

/** Lessons that need the brand's website to make sense. */
const NEEDS_SITE = new Set<Lesson>(["crawlers"]);

const TUESDAY = 2;
const THURSDAY = 4;
/** Days of the week a lesson can go out (0 is Sunday). */
export const SEND_DAYS = [TUESDAY, THURSDAY];
/** The playbook starts once the workspace is this many days old, after the getting-started emails. */
export const START_DAYS = 7;
/** Lessons go out from this hour until just before the end hour, in the workspace's time zone. */
const FIRST_HOUR = 9;
const END_HOUR = 18;

export type PlaybookState = {
  /** Days since the workspace was made. */
  ageDays: number;
  /** The workspace's first brand has AI answers. */
  hasAnswers: boolean;
  /** The first brand has a website. */
  hasSite: boolean;
  /** The weekday (0 Sunday) and hour (0 to 23) now in the workspace's time zone. */
  weekday: number;
  localHour: number;
  /** Lessons already sent. */
  sent: ReadonlySet<string>;
  /** Another app email went out to this workspace in the last 20 hours. */
  sentRecently: boolean;
};

export function pickLesson(s: PlaybookState): Lesson | null {
  if (s.ageDays < START_DAYS || !s.hasAnswers || s.sentRecently) return null;
  if (!SEND_DAYS.includes(s.weekday) || s.localHour < FIRST_HOUR || s.localHour >= END_HOUR) return null;
  return LESSONS.find((l) => !s.sent.has(l) && (s.hasSite || !NEEDS_SITE.has(l))) ?? null;
}

/** Opens Zippie on a brand with the question typed in (Chat.tsx reads it). The person sends it, so a link never uses tasks on its own. */
export const askUrl = (app: string, brandId: string, prompt: string) => `${app}/home?brand=${encodeURIComponent(brandId)}&ask=${encodeURIComponent(prompt)}`;
