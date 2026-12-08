import "server-only";

// Import into Drafts (docs/drafts-api.md): a file (Word, Markdown, HTML or text), a Google Doc by its link, a live page
// by its address, and a Google Drive folder that syncs every day. Each becomes a draft through drafts.ts, with an
// external_id, so importing the same thing again updates its draft instead of adding a second one.
//
// Google: a doc shared as "anyone with the link" is read with no sign-in. Anything private, and every Drive folder,
// goes through the workspace's Google Drive app (Settings → Integrations, Apps for Zippie), read-only.

import type { SupabaseClient } from "@supabase/supabase-js";
import { appGet, hasApp } from "./composio";
import { driveFolderId, fileToDoc, googleDocId, htmlToDoc } from "./draftConvert";
import { DraftError, saveDraft, type DraftScope, type SaveResult } from "./drafts";
import { finish, retry, type Job, enqueueMany } from "./jobs";
import { safeFetch } from "./safeFetch";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_FOLDER_DOCS = 50;
const SYNC_EVERY_MS = 20 * 3600_000;
const DRIVE = "https://www.googleapis.com/drive/v3";
const GOOGLE_DOC = "application/vnd.google-apps.document";

type DriveFile = { id: string; name: string; modifiedTime: string; webViewLink?: string };

/** A file someone uploaded. Uploading a file with the same name again updates its draft. */
export async function importFile(s: DraftScope, p: { brandId: string; name: string; bytes: Uint8Array; userId: string | null }): Promise<SaveResult> {
  if (p.bytes.byteLength > MAX_FILE_BYTES) throw new DraftError("Files can be up to 8 MB.");
  let doc;
  try {
    doc = fileToDoc(p.name, p.bytes);
  } catch (e) {
    throw new DraftError(e instanceof Error ? e.message : String(e));
  }
  if (!doc.words) throw new DraftError(`${p.name} has no text Arrowsterr can read.`);
  return saveDraft(s, { brandId: p.brandId, doc, externalId: `upload:${p.brandId}:${p.name.toLowerCase().slice(0, 200)}`, source: "upload", userId: p.userId });
}

/** A Google Doc as HTML: through the workspace's Drive app when it's connected, else the public export. */
async function googleDocHtml(ws: string, id: string): Promise<string> {
  if (await hasApp(ws, "googledrive").catch(() => false)) return appGet<string>(ws, "googledrive", `${DRIVE}/files/${id}/export`, { mimeType: "text/html" });
  const r = await safeFetch(`https://docs.google.com/document/d/${id}/export?format=html`, { timeout: 20_000, maxBytes: 10_000_000 });
  // A private doc sends Google's sign-in page instead of the doc.
  if (!r.ok || !r.body || /accounts\.google\.com/.test(r.url) || /<title>[^<]*sign in/i.test(r.body))
    throw new DraftError("Arrowsterr can't open that doc. Share it as \"Anyone with the link can view\", or connect Google Drive in Settings → Integrations.");
  return r.body;
}

/** A Google Doc by its link. Importing it again updates its draft. */
export async function importGoogleDoc(s: DraftScope, p: { brandId: string; link: string; userId: string | null }): Promise<SaveResult> {
  const id = googleDocId(p.link);
  if (!id) throw new DraftError("Paste a Google Docs link, like https://docs.google.com/document/d/…/edit.");
  const html = await googleDocHtml(s.ws, id);
  const doc = htmlToDoc(html);
  if (!doc.words) throw new DraftError("That doc has no text yet.");
  return saveDraft(s, { brandId: p.brandId, doc, externalId: `gdoc:${id}`, sourceUrl: `https://docs.google.com/document/d/${id}/edit`, source: "gdoc", userId: p.userId });
}

/** A live page, like a post on the brand's CMS, by its address. Only the article or main part is read. */
export async function importPage(s: DraftScope, p: { brandId: string; url: string; userId: string | null }): Promise<SaveResult> {
  const url = p.url.trim();
  if (!/^https?:\/\/\S+$/i.test(url)) throw new DraftError("Paste a full address that starts with https://.");
  const r = await safeFetch(url, { timeout: 20_000, maxBytes: 5_000_000 });
  if (!r.ok || !r.body) throw new DraftError(`Couldn't read ${url} (${r.error ?? `status ${r.status}`}). Check the address is live and public.`);
  const doc = htmlToDoc(r.body);
  if (doc.words < 50) throw new DraftError(`${url} has too little writing to import.`);
  const clean = r.url.replace(/[?#].*$/, "").replace(/\/+$/, "");
  return saveDraft(s, { brandId: p.brandId, doc, externalId: `url:${clean.toLowerCase().slice(0, 280)}`, sourceUrl: r.url, source: "url", userId: p.userId });
}

// ─────────────── Google Drive folders ───────────────

/** The Google Docs in a folder, newest change first. */
async function folderDocs(ws: string, folderId: string): Promise<DriveFile[]> {
  const r = await appGet<{ files?: DriveFile[] }>(ws, "googledrive", `${DRIVE}/files`, {
    q: `'${folderId.replace(/'/g, "")}' in parents and mimeType = '${GOOGLE_DOC}' and trashed = false`,
    fields: "files(id,name,modifiedTime,webViewLink)",
    orderBy: "modifiedTime desc",
    pageSize: MAX_FOLDER_DOCS,
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  return r.files ?? [];
}

/** Start syncing a Drive folder into a brand's Drafts. The first sync runs right away. */
export async function addFolder(db: SupabaseClient, p: { ws: string; siteId: string; link: string; userId: string | null }) {
  const folderId = driveFolderId(p.link);
  if (!folderId) throw new DraftError("Paste a Google Drive folder link, like https://drive.google.com/drive/folders/….");
  if (!(await hasApp(p.ws, "googledrive").catch(() => false))) throw new DraftError("Connect Google Drive in Settings → Integrations, under Apps for Zippie, then add the folder.");
  const folder = await appGet<{ name?: string; mimeType?: string }>(p.ws, "googledrive", `${DRIVE}/files/${folderId}`, { fields: "name,mimeType", supportsAllDrives: "true" }).catch(() => null);
  if (!folder || folder.mimeType !== "application/vnd.google-apps.folder") throw new DraftError("Google Drive can't find that folder with the connected account.");
  const { data, error } = await db
    .from("draft_syncs")
    .upsert({ workspace_id: p.ws, site_id: p.siteId, folder_id: folderId, name: (folder.name ?? "").slice(0, 300), created_by: p.userId }, { onConflict: "site_id,folder_id" })
    .select("id, folder_id, name, last_run_at, last_error, imported")
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string; folder_id: string; name: string; last_run_at: string | null; last_error: string | null; imported: number };
}

/**
 * Read a synced folder: a new doc becomes a draft, a changed doc updates its draft, and a draft someone edited in the
 * app since its last import is left alone. Docs that haven't changed are not read again.
 */
export async function syncFolder(db: SupabaseClient, syncId: string): Promise<{ added: number; updated: number; skipped: number; error?: string }> {
  const { data: sync } = await db.from("draft_syncs").select("id, workspace_id, site_id, folder_id, imported").eq("id", syncId).maybeSingle();
  if (!sync) return { added: 0, updated: 0, skipped: 0, error: "The folder sync was removed." };
  const ws = sync.workspace_id as string;
  const { data: site } = await db.from("sites").select("brand_id").eq("id", sync.site_id).maybeSingle();
  const brandId = (site?.brand_id as string | null) ?? null;
  const out = { added: 0, updated: 0, skipped: 0 } as { added: number; updated: number; skipped: number; error?: string };
  try {
    if (!brandId) throw new DraftError("The folder's brand was removed.");
    const files = await folderDocs(ws, sync.folder_id as string);
    const ids = files.map((f) => `drive:${f.id}`);
    const { data: have } = ids.length ? await db.from("docs").select("external_id, meta").eq("workspace_id", ws).in("external_id", ids) : { data: [] };
    const seen = new Map(((have ?? []) as { external_id: string; meta: { source_version?: string } | null }[]).map((d) => [d.external_id, d.meta?.source_version ?? null]));
    const s: DraftScope = { db, ws, brandId: null };
    for (const f of files) {
      if (seen.get(`drive:${f.id}`) === f.modifiedTime) {
        out.skipped++;
        continue;
      }
      try {
        const html = await appGet<string>(ws, "googledrive", `${DRIVE}/files/${f.id}/export`, { mimeType: "text/html" });
        const doc = htmlToDoc(html, { title: f.name });
        if (!doc.words) {
          out.skipped++;
          continue;
        }
        const r = await saveDraft(s, { brandId, doc, externalId: `drive:${f.id}`, sourceUrl: f.webViewLink ?? `https://docs.google.com/document/d/${f.id}/edit`, sourceVersion: f.modifiedTime, keepEdits: true, source: "drive" });
        if (r.skipped) out.skipped++;
        else if (r.created) out.added++;
        else out.updated++;
      } catch (e) {
        // One doc that can't be read (a keyword that already has a draft, say) never stops the rest.
        out.skipped++;
        out.error = `${f.name}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
      }
    }
  } catch (e) {
    out.error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
  }
  await db
    .from("draft_syncs")
    .update({ last_run_at: new Date().toISOString(), last_error: out.error ?? null, imported: Number(sync.imported ?? 0) + out.added })
    .eq("id", syncId);
  return out;
}

/** Called by the scheduler every 10 minutes: each synced folder about once a day. */
export async function queueDraftSyncs(db: SupabaseClient) {
  const since = new Date(Date.now() - SYNC_EVERY_MS).toISOString();
  const { data, error } = await db.from("draft_syncs").select("id, workspace_id, last_run_at").or(`last_run_at.is.null,last_run_at.lt.${since}`).limit(200);
  if (error || !data?.length) return;
  const day = new Date().toISOString().slice(0, 10);
  await enqueueMany(data.map((x) => ({ kind: "draft_sync" as const, workspace_id: x.workspace_id as string, key: `draft_sync:${x.id}:${day}`, payload: { syncId: x.id } })));
}

/** The draft_sync job: one folder. A failure is saved on the folder for the Drafts page to show, then the job ends. */
export async function draftSyncJob(db: SupabaseClient, job: Job) {
  const syncId = String(job.payload.syncId ?? "");
  const r = await syncFolder(db, syncId);
  if (r.error && /rate|429|quota/i.test(r.error) && job.attempts < 3) return retry(job.id, r.error, 600);
  await finish(job.id);
}
