"use client";

import { EmptyNote } from "./Figure";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { cleanGuidelines, cleanLinks, filePath, FILES_BUCKET, MAX_BODY, MAX_FILE_BYTES, MAX_FILES, type GuidelineFile, type GuidelinesRow } from "@/lib/brandGuidelines";
import { Confirm } from "./Dialogs";
import { Button, ErrorNote, Thinking, UploadIcon } from "./ui";
import { NOT_READY, errorText } from "@/lib/errors";
import { useStash } from "@/lib/stash";

const COLS = "brand_id, body, links, files, updated_at";
const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Brand › Guidelines: the brand's written rules in Markdown, links, and up to 10 reference files. */
export function BrandGuidelines({ sb, workspaceId, brand, canEdit }: { sb: SupabaseClient; workspaceId: string; brand: { id: string; name: string }; canEdit: boolean }) {
  const [row, setRow] = useState<GuidelinesRow | null | undefined>(undefined);
  const [setup, setSetup] = useState(false);
  // What's typed and not saved yet. It's still here after a look at another page.
  const [typed, setTyped] = useStash<{ body: string; links: string } | null>(`guidelines:${brand.id}`, null);
  const body = typed?.body ?? row?.body ?? "";
  const links = typed?.links ?? row?.links.join("\n") ?? "";
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState<"" | "save" | "upload" | "delete">("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [dropping, setDropping] = useState<GuidelineFile | null>(null);

  useEffect(() => {
    let live = true;
    sb.from("brand_guidelines")
      .select(COLS)
      .eq("brand_id", brand.id)
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (!live) return;
        if (e) {
          if (/brand_guidelines/.test(e.message)) setSetup(true);
          else {
            // No form without the saved guidelines, or Save would write over what didn't load.
            setFailed(true);
            setError(errorText(e));
          }
          return;
        }
        const r = cleanGuidelines(data);
        setRow(r);
      });
    return () => {
      live = false;
    };
  }, [sb, brand.id, tries]);

  /** Write the given columns, making the row when there is none yet. */
  async function write(fields: Partial<Pick<GuidelinesRow, "body" | "links" | "files">>) {
    const { data, error: e } = await sb
      .from("brand_guidelines")
      .upsert({ brand_id: brand.id, workspace_id: workspaceId, ...fields, updated_at: new Date().toISOString() }, { onConflict: "brand_id" })
      .select(COLS)
      .single();
    if (e) throw e;
    const r = cleanGuidelines(data);
    setRow(r);
    return r;
  }

  async function save() {
    const { links: list, bad } = cleanLinks(links);
    if (bad.length) return setError(`Not a web address: ${bad.slice(0, 3).join(", ")}`);
    setBusy("save");
    setError("");
    setSaved(false);
    try {
      await write({ body: body.slice(0, MAX_BODY), links: list });
      setTyped(null);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  async function upload(picked: File[]) {
    const files = row?.files ?? [];
    const room = MAX_FILES - files.length;
    if (picked.length > room) return setError(`Up to ${MAX_FILES} files.`);
    const big = picked.find((f) => f.size > MAX_FILE_BYTES);
    if (big) return setError(`${big.name} is over 10 MB.`);
    setBusy("upload");
    setError("");
    const added: GuidelineFile[] = [];
    try {
      for (const f of picked) {
        const path = filePath(workspaceId, brand.id, f.name);
        const { error: e } = await sb.storage.from(FILES_BUCKET).upload(path, f, { contentType: f.type || undefined, upsert: false });
        if (e) throw e;
        added.push({ name: f.name.slice(0, 200), path, size: f.size, type: f.type, uploaded_at: new Date().toISOString() });
      }
    } catch (e) {
      setError(errorText(e));
    }
    try {
      if (added.length) await write({ files: [...files, ...added] });
    } catch (e) {
      setError(errorText(e));
      await sb.storage.from(FILES_BUCKET).remove(added.map((a) => a.path));
    } finally {
      setBusy("");
    }
  }

  async function removeFile(f: GuidelineFile) {
    setBusy("delete");
    setError("");
    try {
      await write({ files: (row?.files ?? []).filter((x) => x.path !== f.path) });
      await sb.storage.from(FILES_BUCKET).remove([f.path]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
      setDropping(null);
    }
  }

  async function openFile(f: GuidelineFile) {
    const tab = window.open("", "_blank");
    const { data, error: e } = await sb.storage.from(FILES_BUCKET).createSignedUrl(f.path, 3600);
    if (e || !data) {
      tab?.close();
      return setError(e ? errorText(e) : "That file is gone.");
    }
    if (tab) tab.location.href = data.signedUrl;
  }

  if (failed)
    return (
      <ErrorNote
        error={error}
        onRetry={() => {
          setFailed(false);
          setError("");
          setTries((n) => n + 1);
        }}
      />
    );
  if (setup) return <div className="aw-callout max-w-xl">{NOT_READY}</div>;
  if (row === undefined) return <Thinking text="Getting the brand guidelines..." />;
  const files = row?.files ?? [];
  const changed = body !== (row?.body ?? "") || links !== (row?.links.join("\n") ?? "");

  return (
    <section className="flex flex-col gap-5">
      {error ? <ErrorNote error={error} /> : null}

      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="sr-only">Guidelines</span>
          <textarea
            value={body}
            disabled={!canEdit}
            maxLength={MAX_BODY}
            onChange={(e) => {
              setTyped({ body: e.target.value, links });
              setSaved(false);
            }}
            rows={16}
            placeholder="Rules for how your brand writes and looks. Markdown works too."
            className="aw-textarea text-ui"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="aw-label">Links</span>
          <textarea
            value={links}
            disabled={!canEdit}
            onChange={(e) => {
              setTyped({ body, links: e.target.value });
              setSaved(false);
            }}
            rows={3}
            placeholder="https://"
            className="aw-textarea text-ui"
          />
        </label>
        {canEdit ? (
          <span className="flex items-center gap-3">
            <Button variant="primary" size="sm" disabled={Boolean(busy) || !changed} onClick={save}>
              {busy === "save" ? "Saving..." : "Save"}
            </Button>
            {saved ? <span className="text-note text-muted">Saved</span> : changed ? <span className="text-note text-muted">Not saved</span> : null}
          </span>
        ) : null}
      </div>

      <div className="aw-frame flex flex-col">
        <div className="aw-frame__head justify-between">
          <h2 className="aw-h4">Reference files</h2>
          {canEdit ? (
            <label className={`aw-btn aw-btn--secondary aw-btn--sm ${busy || files.length >= MAX_FILES ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
              <UploadIcon />
              {busy === "upload" ? "Uploading..." : "Upload"}
              <input
                type="file"
                multiple
                className="sr-only"
                disabled={Boolean(busy) || files.length >= MAX_FILES}
                onChange={(e) => {
                  const picked = [...(e.target.files ?? [])];
                  e.target.value = "";
                  if (picked.length) void upload(picked);
                }}
              />
            </label>
          ) : null}
        </div>
        {files.length ? (
          <ul>
            {files.map((f) => (
              <li key={f.path} className="flex items-center gap-3 border-t border-rule-faint px-5 py-2.5 first:border-t-0">
                <button type="button" className="aw-text-link min-w-0 flex-1 truncate text-left text-lead" onClick={() => openFile(f)}>
                  {f.name}
                </button>
                <span className="aw-num text-note text-muted">{size(f.size)}</span>
                {canEdit ? (
                  <button type="button" className="aw-text-link text-ui text-neg" disabled={Boolean(busy)} onClick={() => setDropping(f)}>
                    Delete
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote figure="riffle">Add a style guide or brand book.</EmptyNote>
        )}
      </div>

      {dropping ? (
        <Confirm
          title="Delete file"
          text={`${dropping.name} leaves ${brand.name}'s guidelines.`}
          action="Delete"
          about={{ icon: "doc", kind: "Guideline", name: dropping.name }}
          busy={busy === "delete"}
          onConfirm={() => removeFile(dropping)}
          onClose={() => setDropping(null)}
        />
      ) : null}
    </section>
  );
}
