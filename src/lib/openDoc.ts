// Opening an article after an editor on this device had it: any save still on its way ends first, and words the database
// never took are put back (docSaver.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { getDoc, saveDocIf, type Doc } from "./db";
import { saveVersion } from "./docCollab";
import { isOwn, KEPT_LABEL, reopen, SpareShelf, type Spare } from "./docSaver";
import { whenCleared } from "./stash";

/** The articles' words the database hasn't taken yet, held on this device until the article opens again. */
export const spares = new SpareShelf(() => localStorage);
whenCleared(() => {
  try {
    spares.clear(Object.keys(localStorage));
  } catch {
    // Storage blocked: nothing was kept there.
  }
});

/** Who opened each article here, so words held on a shared browser go back to them alone. */
const openedBy = new Map<string, string>();
/** Hold an open article's words on this device. */
export const holdWords = (docId: string, spare: Spare) => spares.hold(docId, { ...spare, by: openedBy.get(docId) });

const closing = new Map<string, Promise<void>>();
type Opened = { doc: Doc; kept: boolean };
/** One at a time for each article, so words held here are put back once. */
const opening = new Map<string, Promise<Opened>>();

/** The editor closed, and `saving` is its last save. */
export function closeDoc(docId: string, saving: Promise<void>) {
  closing.set(docId, saving);
  void saving.then(() => closing.get(docId) === saving && closing.delete(docId));
}

/** An article to edit. `kept` is true when words held on this device went to its Versions instead of its text. */
export function openDoc(sb: SupabaseClient, workspaceId: string, docId: string): Promise<Opened> {
  const going = opening.get(docId) ?? load(sb, workspaceId, docId).finally(() => opening.delete(docId));
  opening.set(docId, going);
  return going;
}

async function load(sb: SupabaseClient, workspaceId: string, docId: string): Promise<Opened> {
  await closing.get(docId);
  const me = (await sb.auth.getSession()).data.session?.user.id;
  if (me) openedBy.set(docId, me);
  const spare = spares.find(docId);
  const own = !spare || isOwn(spare, me);
  const opened = await reopen<Doc>(
    {
      load: () => getDoc(sb, docId),
      saveIf: (d, since) => saveDocIf(sb, docId, d, since),
      keep: async (d) => void (await saveVersion(sb, { workspaceId, docId, ...d, label: KEPT_LABEL, me: null })),
    },
    own ? spare : null,
  );
  if (own) spares.drop(docId);
  return opened;
}
