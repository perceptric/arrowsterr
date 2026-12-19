import "server-only";
import { friendly, newRef, rawText } from "./errors";
import { adminClient } from "./serverAuth";

// The one way an API route answers with an error (docs/brand.md, Errors): plain words for the person, the raw error in
// the server log under a ref they can quote.

/** Log the raw error on one JSON line and return the words a person sees, with the ref when there is one. */
export function report(e: unknown, where: string, hint?: string) {
  const f = friendly(e, hint);
  const ref = f.ref ?? newRef();
  const stack = e instanceof Error ? e.stack?.split("\n").slice(1, 4).join(" | ") : undefined;
  const message = rawText(e).slice(0, 2000);
  console.error(JSON.stringify({ level: "error", ref, where, message, stack }));
  save(ref, where, message, stack);
  return { error: f.message, ref: f.ref, retry: f.retry };
}

/** An error reply for a route: { error, ref } with the right status. */
export function errorResponse(e: unknown, where: string, opts: { status?: number; hint?: string } = {}) {
  const status = opts.status ?? (typeof (e as { status?: unknown })?.status === "number" && (e as { status: number }).status >= 400 ? (e as { status: number }).status : 500);
  const r = report(e, where, opts.hint);
  return Response.json({ error: r.error, ...(r.ref ? { ref: r.ref } : {}) }, { status });
}

const KEEP_DAYS = 30;

/** Save the raw error under its ref (supabase/111_app_errors.sql). Never waits, never throws: before the table exists it does nothing. */
function save(ref: string, where: string, message: string, stack: string | undefined) {
  const db = adminClient();
  if (!db) return;
  void Promise.resolve(db.from("app_errors").upsert({ ref, where: where.slice(0, 200), message, stack: stack ?? null }))
    .then(() => (Math.random() < 0.02 ? db.from("app_errors").delete().lt("created_at", new Date(Date.now() - KEEP_DAYS * 864e5).toISOString()) : null))
    .catch(() => {});
}
