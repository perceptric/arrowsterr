// Opening an article after an editor on this device had it: any save still on its way ends first, and words the database
// never took are put back (docSaver.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { getDoc, saveDocIf, type Doc } from "./db";
import { saveVersion } from "./docCollab";
import { KEPT_LABEL, reopen, type Spare } from "./docSaver";
import { peek, putStash } from "./stash";

const spareKey = (docId: string) => `doc:${docId}:unsaved`;
const closing = new Map<string, Promise<void>>();
type Opened = { doc: Doc; kept: boolean };
/** One at a time for each article, so words held here are put back once. */
const opening = new Map<string, Promise<Opened>>();

/** Hold a copy of the article on this device until it opens again, or forget the one held. */
export const holdSpare = (docId: string, spare: Spare | null) => {
  if (spare || peek(spareKey(docId))) putStash(spareKey(docId), spare);
};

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
  const opened = await reopen<Doc>(
    {
      load: () => getDoc(sb, docId),
      saveIf: (d, since) => saveDocIf(sb, docId, d, since),
      keep: async (d) => void (await saveVersion(sb, { workspaceId, docId, ...d, label: KEPT_LABEL, me: null })),
    },
    peek<Spare | null>(spareKey(docId)) ?? null,
  );
  holdSpare(docId, null);
  return opened;
}
