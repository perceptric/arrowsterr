// The saving behind every page that saves as you type (components/useAutoSave.ts). Pure, so the tests share it.

type Job = () => Promise<unknown>;

export function autoSaver(after: number) {
  let waiting: Job | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<unknown> = Promise.resolve();
  /** Save what's waiting now, after any save already on its way. Rejects when it fails, and the change keeps waiting. */
  const flush = () => {
    clearTimeout(timer);
    const sent = last.then(async () => {
      const job = waiting;
      if (!job) return;
      await job();
      if (waiting === job) waiting = null;
    });
    last = sent.catch(() => {});
    return sent;
  };
  return {
    /** Save this after a pause. The job says on screen when it fails. */
    queue: (job: Job) => {
      waiting = job;
      clearTimeout(timer);
      timer = setTimeout(() => void flush().catch(() => {}), after);
    },
    flush,
    /** Forget what's waiting, for a page that was just deleted. */
    drop: () => {
      clearTimeout(timer);
      waiting = null;
    },
    unsaved: () => waiting !== null,
  };
}
