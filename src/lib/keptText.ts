// Text that saves when the person leaves its box. What they typed is kept until the database has confirmed those exact
// words or they choose to drop them, so a refused save never loses any. No React: useKeptText.ts puts it on a page.

/** Words that aren't known to be saved yet, and the saved text they started from. */
export type Kept = { text: string; from: string | null };
/** Where the words wait. It has to outlive the page. */
export type KeptStore = { get(): Kept | null; set(kept: Kept | null): void };
/** Save `text`, but only over `from`. True once the database has it, false when it was refused. */
export type SaveText = (text: string | null, from: string | null) => Promise<boolean>;
/** What a page shows. "changed" means someone saved another text since these words were started, so the person picks. */
export type KeptView = { text: string; saved: string | null; state: "saved" | "unsaved" | "changed" };
export type TextKeeper = ReturnType<typeof textKeeper>;

/** The words as they're stored: no spaces around them, and null when there are none. */
export const storedText = (text: string) => text.trim() || null;

export function keptState(kept: Kept | null, saved: string | null): KeptView["state"] {
  if (!kept || storedText(kept.text) === saved) return "saved";
  return kept.from === saved ? "unsaved" : "changed";
}

/** Keeps one text. `confirmed` is the last text the database gave, from a read or a save that returned. */
export function textKeeper(store: KeptStore, confirmed: string | null) {
  const listeners = new Set<() => void>();
  let send: SaveText;
  let leaving = false;
  let busy = false;
  let done: Promise<void> = Promise.resolve();

  const look = (): KeptView => {
    const kept = store.get();
    return { text: kept?.text ?? confirmed ?? "", saved: confirmed, state: keptState(kept, confirmed) };
  };
  let view = look();
  const refresh = () => {
    const next = look();
    if (next.text === view.text && next.saved === view.saved && next.state === view.state) return;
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
    const state = keptState(mine, confirmed);
    if (!mine || state === "changed") return null;
    if (state === "saved") {
      put(null);
      return null;
    }
    const text = storedText(mine.text);
    if (!(await send(text, mine.from).catch(() => false))) return mine;
    confirmed = text;
    const now = store.get();
    if (now?.text === mine.text) put(null);
    // Newer words were typed over the text that is saved now.
    else if (now?.from === mine.from) put({ text: now.text, from: text });
    else refresh();
    return null;
  }

  /** One save at a time. Someone who left again meanwhile gets another, unless it would repeat the one just refused. */
  async function saveAll() {
    let refused: Kept | null = null;
    while (leaving) {
      leaving = false;
      const now = store.get();
      if (refused && now?.text === refused.text && now.from === refused.from) break;
      refused = await saveOnce();
    }
    busy = false;
  }

  /** The person left the box or the page. */
  function leave(save: SaveText): Promise<void> {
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
    /** The text a read of the database gave. Leave out reads that began before the last save ended: they give the old text. */
    read(saved: string | null) {
      confirmed = saved;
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
