// Text that saves when the person leaves its box. What they typed is kept until the database has confirmed those exact
// words or they choose to drop them, so a refused save never loses any. No React: useKeptText.ts puts it on a page.

/** Words that aren't known to be saved yet, and the saved text they started from. */
export type Kept = { text: string; from: string | null };
/** Where the words wait. It has to outlive the page. */
export type KeptStore = { get(): Kept | null; set(kept: Kept | null): void };
/** Save `text`, but only if the database still has `from`. True once it's saved, false when it was refused. */
export type SaveText = (text: string | null, from: string | null) => Promise<boolean>;
/** What a page shows. "changed" means someone saved another text since these words were started, so the person picks.
 *  `refused` means the last save of these words failed. */
export type KeptView = { text: string; saved: string | null; state: "saved" | "unsaved" | "changed"; refused: boolean };
export type TextKeeper = ReturnType<typeof textKeeper>;

let marks = 0;
/** A place in the order of reads and saves. Take one as a read starts, and give it to the keeper with what was read. */
export const readMark = () => ++marks;

/** The words as they're stored: no spaces around them, and null when there are none. */
export const storedText = (text: string) => text.trim() || null;

export function keptState(kept: Kept | null, saved: string | null): KeptView["state"] {
  if (!kept || storedText(kept.text) === saved) return "saved";
  return kept.from === saved ? "unsaved" : "changed";
}

/** Keeps one text. `confirmed` is the last text the database gave, from a read that began at `mark` or a save since. */
export function textKeeper(store: KeptStore, confirmed: string | null, mark: number) {
  const listeners = new Set<() => void>();
  let send: SaveText;
  let leaving = false;
  let busy = false;
  let done: Promise<boolean> = Promise.resolve(true);
  /** Reads that began before this know nothing of the last save. */
  let since = mark;
  /** The texts of failed saves. The database may have one of them, until a read or a save tells. */
  let doubts: (string | null)[] = [];
  let refused = false;

  const stateNow = (kept: Kept | null): KeptView["state"] => {
    const state = keptState(kept, confirmed);
    return doubts.length && kept && state === "saved" ? "unsaved" : state;
  };
  const look = (): KeptView => {
    const kept = store.get();
    const state = stateNow(kept);
    return { text: kept?.text ?? confirmed ?? "", saved: confirmed, state, refused: refused && state !== "saved" };
  };
  let view = look();
  const refresh = () => {
    const next = look();
    if (next.text === view.text && next.saved === view.saved && next.state === view.state && next.refused === view.refused) return;
    view = next;
    listeners.forEach((draw) => draw());
  };
  const put = (kept: Kept | null) => {
    store.set(kept);
    refresh();
  };

  /** Save the words if they can be. Gives them back when the save was refused. */
  async function saveOnce(): Promise<Kept | null> {
    const mine = store.get();
    const state = stateNow(mine);
    if (!mine || state === "changed") return null;
    if (state === "saved") {
      refused = false;
      put(null);
      return null;
    }
    const text = storedText(mine.text);
    let ok = false;
    try {
      ok = await send(text, mine.from);
    } catch {
      // Refused, like a save that says so.
    }
    refused = !ok;
    if (!ok) {
      doubts.push(text);
      refresh();
      return mine;
    }
    doubts = [];
    confirmed = text;
    const now = store.get();
    if (now?.text === mine.text) put(null);
    // Newer words were typed over the text that is saved now.
    else if (now?.from === mine.from) put({ text: now.text, from: text });
    else refresh();
    return null;
  }

  /** One save at a time. Someone who left again meanwhile gets another, unless it would repeat the one just refused. */
  async function saveAll(): Promise<boolean> {
    let failed: Kept | null = null;
    while (leaving) {
      leaving = false;
      const now = store.get();
      if (failed && now?.text === failed.text && now.from === failed.from) break;
      failed = await saveOnce();
      since = readMark();
    }
    busy = false;
    return !store.get();
  }

  /** The person left the box or the page. True when none of their words are left to save. */
  function leave(save: SaveText): Promise<boolean> {
    send = save;
    leaving = true;
    if (!busy) {
      busy = true;
      done = saveAll();
    }
    return done;
  }

  return {
    leave,
    /** The page's picture, the same object until something changes. */
    view: () => view,
    subscribe(draw: () => void) {
      listeners.add(draw);
      return () => void listeners.delete(draw);
    },
    /** The text a read of the database gave, and the mark taken as it began. One that began before the last save ended
     *  may hold the old text, so it's left out. */
    read(saved: string | null, began: number) {
      if (busy || began < since) return;
      since = began;
      const kept = store.get();
      // A failed save landed after all, so the words typed since go on top of it.
      const landed = saved !== confirmed && doubts.includes(saved);
      doubts = [];
      confirmed = saved;
      if (kept && landed) store.set({ text: kept.text, from: saved });
      refresh();
    },
    type(text: string) {
      const kept = store.get();
      put({ text, from: kept ? kept.from : confirmed });
    },
    /** The person picks their words over the saved ones. */
    pickMine(save: SaveText) {
      const kept = store.get();
      if (kept) put({ text: kept.text, from: confirmed });
      return leave(save);
    },
    /** The person drops their words for the saved ones. */
    drop: () => put(null),
  };
}

/** Where every text's words wait, by key. */
export type KeptShelf = { get(key: string): Kept | null; set(key: string, kept: Kept | null): void };

/** One keeper for each text, for as long as the app is open: a save can end after its page has closed, or while it's
 *  open again. A key names the kind of text and its id. */
export function keeperBook(shelf: KeptShelf) {
  let keepers = new Map<string, TextKeeper>();
  return {
    keeper(key: string, saved: string | null, began: number): TextKeeper {
      const known = keepers.get(key);
      if (known) return known;
      const mine = keepers;
      // Once the book is emptied, a save still on its way finds nothing to change.
      const store: KeptStore = { get: () => (mine === keepers ? shelf.get(key) : null), set: (kept) => void (mine === keepers && shelf.set(key, kept)) };
      const made = textKeeper(store, saved, began);
      keepers.set(key, made);
      return made;
    },
    /** Forget them all, for sign out. */
    empty() {
      keepers = new Map();
    },
  };
}
