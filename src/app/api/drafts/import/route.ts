import { hasApp } from "@/lib/composio";
import { importFile, importGoogleDoc, importPage, addFolder, syncFolder, MAX_FILE_BYTES } from "@/lib/draftImport";
import { draftFailure, siteFor, type DraftScope } from "@/lib/drafts";
import { requireTrack } from "@/lib/entitlements";
import { adminClient, requireRole } from "@/lib/serverAuth";

const err = (error: string, status = 400) => Response.json({ error }, { status });

// Add content to Drafts (docs/drafts-api.md, Import). Reads and writes run with the server's access, for one brand in
// a workspace where the person is an editor (viewers can only list the synced folders).
//   file: { brandId, name, data }     a .docx, .md, .html or .txt file, data in base64. The same name again updates it.
//   gdoc: { brandId, link }            a Google Doc
//   url: { brandId, url }              a live page, like a post on the brand's site
//   folders: { brandId }               the brand's synced Drive folders, and whether Google Drive is connected
//   folder_add: { brandId, link }      sync a Drive folder: now, then every day
//   folder_sync: { brandId, id }       sync a folder now
//   folder_remove: { brandId, id }     stop syncing a folder. Its drafts stay.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");
  const auth = await requireRole(request, body.workspaceId, action === "folders" ? "viewer" : "editor");
  if ("denied" in auth) return auth.denied;
  const ws = String(body.workspaceId);
  const db = adminClient();
  if (!db) return err("Add SUPABASE_SECRET_KEY to the server's settings.", 500);
  const brandId = String(body.brandId ?? "");
  const { data: brand } = await auth.sb.from("brands").select("id").eq("id", brandId).eq("workspace_id", ws).maybeSingle();
  if (!brand) return err("That brand is not in this workspace.", 404);
  const s: DraftScope = { db, ws, brandId };
  try {
    const site = await siteFor(s, brandId);
    if (action === "folders") {
      const { data } = await db.from("draft_syncs").select("id, folder_id, name, last_run_at, last_error, imported").eq("site_id", site.id).order("created_at");
      return Response.json({ folders: data ?? [], drive: await hasApp(ws, "googledrive").catch(() => false) });
    }
    const locked = await requireTrack(ws, "seo");
    if (locked) return locked;
    const str = (k: string) => String(body[k] ?? "").trim();
    if (action === "file") {
      const data = str("data");
      if (data.length > Math.ceil((MAX_FILE_BYTES * 4) / 3) + 16) return err("Files can be up to 8 MB.");
      const r = await importFile(s, { brandId, name: str("name").slice(0, 200) || "Untitled.md", bytes: new Uint8Array(Buffer.from(data, "base64")), userId: auth.userId });
      return Response.json(r);
    }
    if (action === "gdoc") return Response.json(await importGoogleDoc(s, { brandId, link: str("link"), userId: auth.userId }));
    if (action === "url") return Response.json(await importPage(s, { brandId, url: str("url"), userId: auth.userId }));
    if (action === "folder_add") {
      const folder = await addFolder(db, { ws, siteId: site.id, link: str("link"), userId: auth.userId });
      return Response.json({ folder, sync: await syncFolder(db, folder.id) });
    }
    const { data: folder } = await db.from("draft_syncs").select("id").eq("id", str("id")).eq("site_id", site.id).maybeSingle();
    if (!folder && (action === "folder_sync" || action === "folder_remove")) return err("That folder isn't synced.", 404);
    if (action === "folder_sync") return Response.json({ sync: await syncFolder(db, folder!.id as string) });
    if (action === "folder_remove") {
      await db.from("draft_syncs").delete().eq("id", folder!.id);
      return Response.json({ ok: true });
    }
    return err("Unknown action.");
  } catch (e) {
    return draftFailure(e, "api/drafts/import");
  }
}
