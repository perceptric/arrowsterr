"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ago } from "@/lib/docCollab";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { currentSupabase } from "@/lib/supa";
import { post } from "../research/shared";
import { goTo } from "../zippie/Cards";
import { NavIcon } from "../NavIcon";
import { Button, ErrorNote, favicon, Field, Input, toast, UploadIcon } from "../ui";
import { Choice, Wizard } from "../Wizard";
import { appMark, iconMark, LinkPicture, ListPicture } from "../WizardPictures";
import { useShownBrand } from "@/lib/shownBrand";
import { SourceTag } from "./parts";

// Add content to Drafts (docs/drafts-api.md, Import): a file, a Google Doc, a Google Drive folder that syncs every
// day, a live page, or a draft pushed from the person's own AI through the MCP server. Each becomes a draft tied to a
// Content plan piece, and importing the same thing again updates its draft.

type Mode = "file" | "gdoc" | "drive" | "url" | "ai";
/** Where a draft can come from: a card on the first step, then a step of its own. */
const SOURCES: { id: Mode; name: string; line: string; ask: string; icon?: string; logo?: string }[] = [
  { id: "file", name: "File", line: "Word, Markdown, HTML or text", ask: "Add your files", icon: "upload" },
  { id: "gdoc", name: "Google Doc", line: "One doc from its link", ask: "Which Google Doc?", logo: favicon("docs.google.com") },
  { id: "drive", name: "Drive folder", line: "Every doc in it, read again each day", ask: "Which Drive folder?", logo: favicon("drive.google.com") },
  { id: "url", name: "Page", line: "A post that's live on your site", ask: "Which page?", icon: "globe" },
  { id: "ai", name: "Your AI", line: "Claude, ChatGPT or any app that takes MCP servers", ask: "Write in your own AI", icon: "bot" },
];
type Saved = { draft: { id: string; title: string; words: number }; created: boolean; skipped?: string };
type Folder = { id: string; folder_id: string; name: string; last_run_at: string | null; last_error: string | null; imported: number };
type Sync = { added: number; updated: number; skipped: number; error?: string };
type Recent = { id: string; title: string; source: string; updated_at: string };

const PATH = "/api/drafts/import";
const ACCEPT = ".docx,.md,.markdown,.html,.htm,.txt";
const AI_PROMPT = 'Write a draft on "best crm for startups" in our brand voice and push it to Arrowsterr.';
const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Not yet");
const syncLine = (s: Sync) => `${s.added} added, ${s.updated} updated${s.skipped ? `, ${s.skipped} unchanged or edited here` : ""}.`;

function base64(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => fail(new Error(`Couldn't read ${file.name}.`));
    r.readAsDataURL(file);
  });
}

/**
 * The last drafts that came from outside Drafts, newest first. siteId saves a lookup when the caller knows it.
 * They are a shortcut, so a failed read gives none and the section stays hidden.
 */
async function recentImports(brandId: string, siteId?: string): Promise<Recent[]> {
  const sb = currentSupabase();
  let site = siteId;
  if (!site) {
    const found = await sb.from("sites").select("id").eq("brand_id", brandId).limit(1);
    site = (found.data as { id: string }[] | null)?.[0]?.id;
  }
  if (!site) return [];
  const r = await sb.from("docs").select("id, title, source, updated_at").eq("site_id", site).not("source", "is", null).order("updated_at", { ascending: false }).limit(5);
  return (r.data ?? []) as Recent[];
}

export function AddContent({
  auth,
  brandId,
  siteId,
  canEdit,
  onAdded,
}: {
  auth: RunAuth;
  brandId: string;
  siteId?: string;
  canEdit: boolean;
  /** Opens the draft when given an id, otherwise reloads the list. */
  onAdded: (docId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!canEdit) return null;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <UploadIcon /> Add content
      </Button>
      {open ? <AddPanel auth={auth} brandId={brandId} siteId={siteId} onClose={() => setOpen(false)} onAdded={onAdded} /> : null}
    </>
  );
}

type PanelProps = {
  auth: RunAuth;
  brandId: string;
  siteId?: string;
  onClose: () => void;
  onAdded: (docId: string | null) => void;
  /** Open one of the recent imports. Without it, it counts as added. */
  onOpen?: (docId: string) => void;
};

export function AddPanel({ auth, brandId, siteId, onClose, onAdded, onOpen = onAdded }: PanelProps) {
  const [mode, setMode] = useState<Mode | null>(null);
  const brand = useShownBrand();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [drive, setDrive] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const file = useRef<HTMLInputElement>(null);

  // Recent imports sit under the choices, and in the picture beside them.
  const loadRecent = useCallback(() => {
    recentImports(brandId, siteId).then(setRecent, () => setRecent([]));
  }, [brandId, siteId]);
  useEffect(loadRecent, [loadRecent]);

  const loadFolders = useCallback(async () => {
    try {
      const r = await post<{ folders: Folder[]; drive: boolean }>(auth, PATH, { action: "folders", brandId });
      setFolders(r.folders);
      setDrive(r.drive);
    } catch (e) {
      setError(errorText(e));
      setFolders([]);
    }
  }, [auth, brandId]);
  useEffect(() => {
    // The folders list loads when the Drive step opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (mode === "drive" && folders === null) void loadFolders();
  }, [mode, folders, loadFolders]);

  async function run(body: Record<string, unknown>, after: (r: Saved) => void = (r) => done(r)) {
    setBusy(true);
    setError("");
    try {
      after(await post<Saved>(auth, PATH, { ...body, brandId }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function done(r: Saved) {
    toast(`${r.created ? "Added" : "Updated"} "${r.draft.title}" (${r.draft.words.toLocaleString("en-US")} words).`);
    onClose();
    onAdded(r.draft.id);
  }
  /** One file opens its draft. Several are imported one after another, and the grid shows them all. */
  async function upload(files: File[]) {
    const ok = files.filter((f) => ACCEPT.split(",").some((x) => f.name.toLowerCase().endsWith(x)));
    if (!ok.length) return setError("Drop a Word file (.docx), Markdown, HTML or plain text.");
    if (ok.some((f) => f.size > 8 * 1024 * 1024)) return setError(`${ok.length === 1 ? "That file is" : "One of those files is"} over 8 MB. Files can be up to 8 MB.`);
    if (ok.length === 1) return run({ action: "file", name: ok[0].name, data: await base64(ok[0]) });
    setBusy(true);
    setError("");
    const failed: string[] = [];
    let added = 0;
    for (const f of ok) {
      try {
        await post<Saved>(auth, PATH, { action: "file", name: f.name, data: await base64(f), brandId });
        added++;
      } catch (e) {
        failed.push(`${f.name}: ${errorText(e)}`);
      }
    }
    setBusy(false);
    if (added) toast(`Imported ${added} of ${ok.length} files.`);
    if (failed.length) {
      if (added) {
        loadRecent();
        onAdded(null);
      }
      return setError(failed.join(" "));
    }
    onClose();
    onAdded(null);
  }
  async function folderCall(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const r = await post<{ sync?: Sync }>(auth, PATH, { ...body, brandId });
      if (r.sync) toast(syncLine(r.sync), r.sync.error ? "error" : "ok");
      if (r.sync?.error) setError(r.sync.error);
      setLink("");
      await loadFolders();
      loadRecent();
      onAdded(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const source = SOURCES.find((x) => x.id === mode);
  const mark = (x: (typeof SOURCES)[number]) => (x.logo ? appMark(x.logo, x.name) : iconMark(x.icon ?? "doc"));
  const page = { icon: "upload", name: "Add content", of: 2, onClose };
  const problem = error ? <ErrorNote error={error} onClose={() => setError("")} /> : null;
  if (!source) {
    return (
      <Wizard
        {...page}
        step={1}
        title="Where is your draft?"
        sub="It goes on the Content plan. Add the same thing again to update it."
        stage={<ListPicture title={brand.name || "Content plan"} count="Content plan" rows={recent.map((d) => ({ icon: <NavIcon name="doc" />, name: d.title || "Untitled", line: ago(d.updated_at) }))} />}
      >
        <div className="flex flex-col gap-2.5">
          {SOURCES.map((x) => (
            <Choice key={x.id} icon={mark(x)} title={x.name} sub={x.line} onPick={() => setMode(x.id)} />
          ))}
        </div>
        {recent.length ? (
          <section className="flex flex-col gap-2" aria-labelledby="recent-imports">
            <h3 id="recent-imports" className="aw-label">
              Recent imports
            </h3>
            <ul className="flex flex-col divide-y divide-rule overflow-hidden rounded-aw-lg border border-rule">
              {recent.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2"
                    onClick={() => {
                      onClose();
                      onOpen(d.id);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate text-lead text-ink">{d.title || "Untitled"}</span>
                    <SourceTag source={d.source} />
                    <span className="shrink-0 text-note text-muted">{ago(d.updated_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </Wizard>
    );
  }

  const step = {
    ...page,
    about: source.name,
    step: 2,
    title: source.ask,
    onBack: () => {
      setMode(null);
      setError("");
      setLink("");
    },
    stage: <LinkPicture to={{ icon: mark(source), name: source.name, line: link.trim() ? link.trim().replace(/^https?:\/\//, "").slice(0, 60) : source.line }} />,
  };
  /** A step that asks for one link. */
  const linkForm = (label: string, placeholder: string, send: () => void) => (
    <form
      id="aw-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (link.trim() && !busy) send();
      }}
    >
      <Field label={label} htmlFor="aw-add-link">
        <Input id="aw-add-link" type="url" value={link} placeholder={placeholder} disabled={busy} onChange={(e) => setLink(e.target.value)} />
      </Field>
    </form>
  );
  const send = (label: string, working: string) => (
    <Button type="submit" form="aw-add" variant="primary" disabled={busy || !link.trim()}>
      {busy ? working : label}
    </Button>
  );

  if (mode === "file") {
    return (
      <Wizard
        {...step}
        sub="Headings, lists, tables, links and images come through. Upload a file with the same name again to update its draft."
        footer={
          <Button variant="primary" disabled={busy} onClick={() => file.current?.click()}>
            {busy ? "Importing" : "Choose files"}
          </Button>
        }
      >
        <div
          className={`flex flex-col items-center gap-3 rounded-aw-lg border border-dashed px-6 py-12 text-center ${dragging ? "border-brand bg-brand-pale" : "border-rule"}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!busy) void upload([...e.dataTransfer.files]);
          }}
        >
          <UploadIcon />
          <p className="text-lead text-ink">{busy ? "Importing" : "Drop files here"}</p>
          <p className="text-ui text-muted">Word (.docx), Markdown, HTML or text, up to 8 MB each</p>
        </div>
        <input
          ref={file}
          type="file"
          aria-label="Files"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) void upload(files);
          }}
        />
        {problem}
      </Wizard>
    );
  }
  if (mode === "gdoc") {
    return (
      <Wizard {...step} sub="Share the doc as “Anyone with the link can view”, or connect Google Drive in Settings → Integrations to import private docs." footer={send("Import doc", "Importing")}>
        {linkForm("Google Docs link", "https://docs.google.com/document/d/…", () => void run({ action: "gdoc", link }))}
        {problem}
      </Wizard>
    );
  }
  if (mode === "url") {
    return (
      <Wizard {...step} sub="A post or page that's live, like one on your CMS. Only the article is read, without the menus and footer." footer={send("Import page", "Importing")}>
        {linkForm("Page address", `https://${brand.domain || "yoursite.com"}/blog/post`, () => void run({ action: "url", url: link }))}
        {problem}
      </Wizard>
    );
  }
  if (mode === "drive") {
    const needsDrive = folders !== null && !drive;
    return (
      <Wizard
        {...step}
        sub="Every Google Doc in the folder becomes a draft. Arrowsterr reads the folder again each day: new docs are added and changed docs update their drafts. A draft someone edited here is never written over."
        footer={
          needsDrive ? (
            <Button variant="primary" onClick={() => goTo("/settings/integrations")}>
              Connect Google Drive
            </Button>
          ) : (
            send("Sync folder", "Syncing")
          )
        }
      >
        {needsDrive ? null : linkForm("Folder link", "https://drive.google.com/drive/folders/…", () => void folderCall({ action: "folder_add", link }))}
        {folders?.length ? (
          <ul className="flex flex-col divide-y divide-rule rounded-aw-lg border border-rule">
            {folders.map((f) => (
              <li key={f.id} className="flex flex-col gap-1 px-3 py-2.5">
                <span className="flex items-center gap-2">
                  <a className="aw-text-link min-w-0 flex-1 truncate text-lead" href={`https://drive.google.com/drive/folders/${f.folder_id}`} target="_blank" rel="noopener noreferrer">
                    {f.name || "Drive folder"}
                  </a>
                  <button type="button" className="aw-text-link text-note" disabled={busy} onClick={() => void folderCall({ action: "folder_sync", id: f.id })}>
                    Sync now
                  </button>
                  <button type="button" className="aw-text-link text-note" disabled={busy} onClick={() => void folderCall({ action: "folder_remove", id: f.id })}>
                    Stop
                  </button>
                </span>
                <span className="text-note text-muted">
                  {f.imported} imported · last read {when(f.last_run_at)}
                </span>
                {f.last_error ? <span className="text-note text-neg">{f.last_error}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {problem}
      </Wizard>
    );
  }
  return (
    <Wizard
      {...step}
      sub="Write in Claude, ChatGPT or any AI app that takes MCP servers, and push the draft here. Add the Arrowsterr MCP server from Settings → Integrations, then ask:"
      footer={
        <Button variant="primary" onClick={() => goTo("/settings/integrations")}>
          Set up MCP
        </Button>
      }
    >
      <div className="flex items-start gap-3 rounded-aw-lg bg-surface-2 px-4 py-3 text-lead">
        <p className="flex-1 text-ink">{AI_PROMPT}</p>
        <button
          type="button"
          className="aw-text-link shrink-0 text-ui"
          onClick={() =>
            void navigator.clipboard.writeText(AI_PROMPT).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-ui text-muted">Your AI reads the brand voice and the piece&apos;s brief, writes the draft, pushes it with create_draft, scores it with score_draft and fixes what it finds. Each tool call uses 1 task. Scripts can do the same with the REST API at /api/v1/drafts.</p>
    </Wizard>
  );
}
