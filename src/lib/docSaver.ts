// Saving an article beside other writers: the visual agent's finish (visuals/server.ts), another tab, the Drafts grid.
// A save lands only on the copy the editor last loaded or saved (its updated_at, the stamp). When someone saved the
// article in between, the editor loads their copy instead of writing over it, and keeps its own unsaved edits in
// History. Pure, so tests load it: the reads and writes come in from outside.
import { partNodes, replacePart, type Part } from "./articleGrid.ts";
import type { PmNode } from "./docHtml.ts";

/** The History name for edits that were not saved yet when a newer copy of the article loaded in their place. */
export const KEPT_LABEL = "Your edits before the article loaded again";

/** What an editor writes: the whole article. */
export type DocCopy = { title: string; content: Record<string, unknown>; words: number };

export type SaverIo<F extends { updated_at: string }> = {
  /** Write the copy only if the article's updated_at is still `since`: the new updated_at, or null when it isn't. */
  saveIf: (d: DocCopy, since: string) => Promise<string | null>;
  /** Write the copy whatever is there: for an article with no updated_at to check against. */
  save: (d: DocCopy) => Promise<string>;
  /** The article as the server has it now. */
  load: () => Promise<F>;
  /** Keep a copy in History (KEPT_LABEL). */
  keep: (d: DocCopy) => Promise<void>;
  /** Hold a copy on this device: the editor closed and neither the article nor History took it. */
  hold?: (d: Spare) => void;
};

/** A copy the database never took, and the updated_at of the article it was typed over. */
export type Spare = { copy: DocCopy; since: string | null; by?: string };

/** Whether this person may have the copy back. On a shared browser, someone else's words stay theirs. */
export const isOwn = (spare: Spare, me: string | undefined) => !spare.by || spare.by === me;

/** The part of localStorage the shelf needs. */
export type SpareStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const SPARE_PREFIX = "aw-unsaved-doc:";

/**
 * The copies this device holds, by article. They outlive the tab, as closing it is how most of them come about, so
 * other tabs see them too. `forget` therefore only drops one this page held: a save here says nothing about the words
 * another tab couldn't save.
 */
export class SpareShelf {
  private readonly held = new Map<string, Spare>();
  private readonly store: () => SpareStore;
  /** `store` is asked for each time, as a browser can refuse it. */
  constructor(store: () => SpareStore) {
    this.store = store;
  }
  hold(docId: string, spare: Spare) {
    this.held.set(docId, spare);
    try {
      this.store().setItem(SPARE_PREFIX + docId, JSON.stringify(spare));
    } catch {
      // Storage blocked or full: held until the page closes.
    }
  }
  find(docId: string): Spare | null {
    try {
      const text = this.store().getItem(SPARE_PREFIX + docId);
      if (text) return JSON.parse(text) as Spare;
    } catch {
      // Storage blocked, or a copy that can't be read.
    }
    return this.held.get(docId) ?? null;
  }
  /** This page saved the article, so what it held itself is in there. */
  forget(docId: string) {
    if (this.held.has(docId)) this.drop(docId);
  }
  /** The copy was put back, whichever page held it. */
  drop(docId: string) {
    this.held.delete(docId);
    try {
      this.store().removeItem(SPARE_PREFIX + docId);
    } catch {
      // Storage blocked: nothing was kept there.
    }
  }
  /** Sign out. */
  clear(keys: string[]) {
    this.held.clear();
    for (const key of keys) if (key.startsWith(SPARE_PREFIX)) this.drop(key.slice(SPARE_PREFIX.length));
  }
}

/** clean: nothing to write, or a reload or close is going. missed: a newer copy is there, so reload. */
export type WriteResult = { kind: "clean" } | { kind: "missed" } | { kind: "saved"; at: string; copy: DocCopy };

/** One editor's saving. Writes run one after another, so two never race each other. */
export class DocSaver<F extends { updated_at: string }> {
  /** Edits not saved yet. */
  dirty = false;
  reloading = false;
  closed = false;
  private writing = false;
  /** The updated_at of the copy the editor holds. */
  stamp: string | null;
  private readonly io: SaverIo<F>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(io: SaverIo<F>, stamp: string | null) {
    this.io = io;
    this.stamp = stamp;
  }

  /** Whether something typed isn't known to be saved. */
  get unsaved() {
    return this.dirty || this.writing;
  }

  /** Something was typed. */
  edit() {
    this.dirty = true;
  }

  /** Write the editor's copy (read when the write starts), after any write already going. */
  write(copy: () => DocCopy): Promise<WriteResult> {
    const run = async (): Promise<WriteResult> => {
      if (!this.dirty || this.reloading || this.closed) return { kind: "clean" };
      this.dirty = false;
      this.writing = true;
      const d = copy();
      try {
        const at = this.stamp ? await this.io.saveIf(d, this.stamp) : await this.io.save(d);
        if (at === null) {
          this.dirty = true;
          return { kind: "missed" };
        }
        this.stamp = at;
        return { kind: "saved", at, copy: d };
      } catch (e) {
        this.dirty = true;
        throw e;
      } finally {
        this.writing = false;
      }
    };
    return this.enqueue(run);
  }

  /**
   * Load the article as the server has it, in place of the editor's copy (apply puts it in). Edits not saved yet go to
   * History first, so nothing is lost. Null when a reload is already going or the editor closed.
   */
  async reload(copy: () => DocCopy, apply: (fresh: F) => void): Promise<{ kept: boolean } | null> {
    if (this.reloading || this.closed) return null;
    this.reloading = true;
    try {
      await this.queue;
      const fresh = await this.io.load();
      if (this.closed) return null;
      const kept = this.dirty;
      if (kept) await this.io.keep(copy());
      apply(fresh);
      this.stamp = fresh.updated_at;
      this.dirty = false;
      return { kept };
    } finally {
      this.reloading = false;
    }
  }

  /**
   * The editor is closing: write what's pending (d, read now, or null when the editor is already gone), or keep it in
   * History when the article changed. A copy that neither takes is held on this device (reopen saves it). Nothing
   * writes after. Never fails: there's no one left to tell.
   */
  close(d: DocCopy | null): Promise<void> {
    this.closed = true;
    return this.enqueue(async () => {
      if (!this.dirty || !d) return;
      this.dirty = false;
      try {
        const at = this.stamp ? await this.io.saveIf(d, this.stamp) : await this.io.save(d);
        if (at === null) await this.io.keep(d);
      } catch {
        this.io.hold?.({ copy: d, since: this.stamp });
      }
    });
  }

  /** Writing again after close: React runs an effect's cleanup once in development before the real one. */
  open() {
    this.closed = false;
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const before = this.queue;
    const p = (async () => {
      await before;
      return run();
    })();
    this.queue = settled(p);
    return p;
  }
}

/**
 * Load an article to open it, with the copy this device still holds of it, if any. The held copy is saved when nobody
 * changed the article since, and goes to History when someone did (`kept`). When neither works this fails, and the
 * copy has to stay held.
 */
export async function reopen<F extends DocCopy & { updated_at: string }>(io: Pick<SaverIo<F>, "load" | "saveIf" | "keep">, spare: Spare | null): Promise<{ doc: F; kept: boolean }> {
  const doc = await io.load();
  if (!spare || (spare.copy.title === doc.title && sameJson(spare.copy.content, doc.content))) return { doc, kept: false };
  const at = spare.since === doc.updated_at ? await io.saveIf(spare.copy, spare.since) : null;
  if (at) return { doc: { ...doc, ...spare.copy, updated_at: at }, kept: false };
  await io.keep(spare.copy);
  return { doc, kept: true };
}

/** Waits for p and never fails: the queue goes on after a failed write, whose caller has the error. */
async function settled(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch {
    // Handled by whoever started the write.
  }
}

/** Two JSON values with the same content, whatever order their keys are in (jsonb keeps its own order). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && sameJson(x[k], y[k]));
}

export type SectionDoc = { content: PmNode; updated_at: string; words: number };
export type SectionIo<D extends SectionDoc> = {
  /** The article as the server has it now. */
  load: () => Promise<D>;
  /** Write the content only if the article's updated_at is still `since`: what was written, or null when it isn't. */
  saveIf: (content: PmNode, since: string) => Promise<{ updated_at: string; words: number } | null>;
};
/**
 * doc: the article as written, or as read when not saved. nodes: the section as the article now holds it. Saved, that
 * is the section as written, which is not always as sent (replacePart puts the H2 back on top and splits off an H2
 * typed inside), so it is the panel's next base. Not saved, it is the section someone else changed, for the panel to
 * load.
 */
export type SectionResult<D> = { saved: boolean; doc: D; nodes: PmNode[] };

/** How many times a section save reads the article again when it keeps changing underneath. */
const SECTION_TRIES = 3;

/**
 * Save one section into the article (the Drafts grid's side panel). base is the section as the panel's copy began:
 * when the article's own section is no longer that (the visual agent put a visual in it), nothing is written and the
 * result has the article's section for the panel to load. Without base (Generate) the section is replaced whatever it
 * holds. Changes to other sections stay: the section goes into the newest copy. doc is the grid's copy, which can be
 * behind, so a difference is checked against the server's copy before it counts.
 */
export async function saveSectionInto<D extends SectionDoc>(io: SectionIo<D>, doc: D, part: Part, nodes: PmNode[], base?: PmNode[]): Promise<SectionResult<D>> {
  const attempt = async (d: D, fromServer: boolean, left: number): Promise<SectionResult<D>> => {
    if (!left) throw new Error("The article kept changing while it saved. Try again in a moment.");
    const own = partNodes(d.content, part);
    if (base && !sameJson(own, base)) {
      if (fromServer) return { saved: false, doc: d, nodes: own };
    } else {
      const content = replacePart(d.content, part, nodes);
      const wrote = await io.saveIf(content, d.updated_at);
      if (wrote) return { saved: true, doc: { ...d, content, ...wrote }, nodes: partNodes(content, part) };
    }
    return attempt(await io.load(), true, left - 1);
  };
  return attempt(doc, false, SECTION_TRIES);
}
