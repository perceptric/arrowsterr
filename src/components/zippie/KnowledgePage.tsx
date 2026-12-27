"use client";

import { useEffect, useRef, useState } from "react";
import { askConfirm, askText } from "@/components/Dialogs";
import { EmptyScreen } from "../Figure";
import { NavIcon } from "../NavIcon";
import { Markdown } from "../Markdown";
import { goTo, I, Icon } from "./Cards";
import { FILE_TYPES, readFile } from "./pickedFile";
import { useZippie, type KnowledgeRow } from "./ZippieContext";
import { Dropdown } from "../Pickers";
import { Button, ErrorNote, Input, SidePanel, Tabs, Thinking, toast } from "../ui";
import { errorText } from "@/lib/errors";
import { useAutoSave } from "../useAutoSave";

export const TREE_W = 288;

// Knowledge, laid out like Omniscient's: the pages on the left (the brand's on screen, those for all brands, then your Personal ones),
// the open page on the right with Preview and Edit. Onboarding writes the first pages; "Fill in from a website" does it later. Zippie reads all of those; the writer reads the team pages that are on in Settings → Writing → Knowledge. Files and links become
// pages too; their text can be edited like any other.

const ago = (iso: string) => {
  const d = (Date.now() - Date.parse(iso)) / 1000;
  if (d < 90) return "just now";
  if (d < 3600) return `${Math.round(d / 60)} minutes ago`;
  if (d < 86400) return `${Math.round(d / 3600)} hours ago`;
  if (d < 172800) return "yesterday";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
const readOpen = () => (typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("page") ?? ""));
function writeOpen(id: string) {
  const p = new URLSearchParams(window.location.search);
  if (id) p.set("page", id);
  else p.delete("page");
  window.history.replaceState(null, "", window.location.pathname + (p.size ? `?${p}` : ""));
}

/** The Knowledge groups to show: the brand's on screen, those for every brand, and your own. Another brand's pages stay out. */
function useGroups() {
  const z = useZippie();
  const brand = z.brands.length > 1 ? z.brands.find((b) => b.id === z.brandId) : undefined;
  const team = z.lib.knowledge.filter((d) => d.scope === "workspace");
  const personal = { id: "personal" as const, label: "Personal", scope: "personal" as const, brandId: null, pages: z.lib.knowledge.filter((d) => d.scope === "personal") };
  // With one brand there's nothing to tell apart: its pages are the workspace's.
  if (!brand) return [{ id: "workspace" as const, label: "Workspace", scope: "workspace" as const, brandId: z.brandId, pages: team }, personal];
  return [
    { id: "brand" as const, label: brand.name, scope: "workspace" as const, brandId: z.brandId, pages: team.filter((d) => d.brand_id === brand.id) },
    { id: "all" as const, label: "All brands", scope: "workspace" as const, brandId: null, pages: team.filter((d) => !d.brand_id) },
    personal,
  ];
}

/** Knowledge on the right of any page, opened from the chat box: the pages, and a way to the full Knowledge page. */
export function KnowledgePanel() {
  const z = useZippie();
  const groups = useGroups();
  const [picked, setPicked] = useState("");
  if (!z.knowledgeOpen) return null;
  const close = () => z.setKnowledgeOpen(false);
  const open = (path: string) => {
    close();
    goTo(path);
  };
  const group = groups.find((g) => g.id === picked) ?? groups[0];
  const shown = group.pages;
  return (
    <SidePanel
      title="Knowledge"
      narrow
      onClose={close}
      footer={
        <div className="flex w-full items-center gap-2">
          <span className="aw-small flex-1">Zippie reads all of these pages. The writer reads the team pages you turn on.</span>
          {z.canEdit ? (
            <Button size="sm" onClick={() => open("/knowledge")}>
              <Icon d={I.plus} size={13} /> Add page
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col items-start gap-3">
        <Tabs
          label="Whose pages"
          value={group.id as string}
          onChange={setPicked}
          options={groups.map((g) => ({ id: g.id as string, label: `${g.label} ${g.pages.length}` }))}
        />
        {shown.length ? (
          <div className="flex w-full flex-col gap-0.5">
            {shown.map((d) => (
              <button key={d.id} type="button" className="zp-tree__row" onClick={() => open(`/knowledge?page=${encodeURIComponent(d.id)}`)}>
                <Icon d={d.kind === "url" ? I.link : d.kind === "file" ? I.file : I.doc} size={15} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="wrap-break-word">{d.name || "Untitled"}</span>
                  <span className="text-tiny font-normal text-faint">Edited {ago(d.updated_at ?? d.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="aw-small">{group.id === "personal" ? "No personal pages yet." : group.id === "all" ? "No pages for every brand yet." : "No pages yet. Add your product facts and how you write."}</p>
        )}
      </div>
    </SidePanel>
  );
}

/** Adding Knowledge pages: a blank page, uploaded files or a link. `onOpen` gets the new page's id. */
export function useKnowledgeAdd(onOpen: (id: string) => void) {
  const z = useZippie();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  /** A blank page. It belongs to the brand on screen unless `brandId` says otherwise: null is every brand's. */
  async function create(scope: "workspace" | "personal", brandId: string | null = z.brandId) {
    setError("");
    try {
      const r = await z.api<{ item: KnowledgeRow }>("/api/ask/library", { action: "knowledge_save", name: "Untitled", content: "", scope, brandId });
      z.reloadLib();
      onOpen(r.item.id);
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setError("");
    // Every file gets its say: one with a problem doesn't hide another's.
    const said: string[] = [];
    for (const f of [...list]) {
      setBusy(`Reading ${f.name}`);
      try {
        const r = await z.api<{ missed: string }>("/api/ask/library", { action: "knowledge_add", kind: "file", brandId: z.brandId, ...(await readFile(f)) });
        if (r.missed) said.push(`${f.name}: ${r.missed}`);
      } catch (e) {
        const text = errorText(e);
        said.push(text.startsWith(f.name) ? text : `${f.name}: ${text}`);
      }
    }
    setError(said.join(" "));
    setBusy("");
    z.reloadLib();
  }
  async function addLink() {
    const url = await askText({ title: "Page link", text: "Zippie and the writer read this page before they write for you.", placeholder: "https://", action: "Add page", about: { icon: "book", kind: "Knowledge" } });
    if (!url) return;
    setBusy("Reading the page");
    setError("");
    try {
      const r = await z.api<{ item: KnowledgeRow }>("/api/ask/library", { action: "knowledge_add", kind: "url", url, brandId: z.brandId });
      z.reloadLib();
      onOpen(r.item.id);
    } catch (e) {
      setError(errorText(e));
    }
    setBusy("");
  }
  return { create, upload, addLink, busy, error, setError };
}

/** Knowledge filled in from a website: Zippie reads it and writes the first pages. */
function FillFromSite({ site, onFilled, onBlank }: { site: string; onFilled: (id: string) => void; onBlank: () => void }) {
  const z = useZippie();
  const [website, setWebsite] = useState(site);
  const [reading, setReading] = useState("");
  const [error, setError] = useState("");
  async function fill() {
    const from = website.trim();
    if (!from) return;
    setReading(from);
    setError("");
    try {
      const r = await z.api<{ ids: string[]; added: number }>("/api/knowledge-fill", { brandId: z.brandId, website: from });
      toast(r.added ? `${r.added} ${r.added === 1 ? "page" : "pages"} added to Knowledge` : "Those pages are already in Knowledge");
      z.reloadLib();
      onFilled(r.ids[0]);
    } catch (e) {
      setError(errorText(e));
      setReading("");
    }
  }
  if (reading)
    return (
      <Thinking text={`Reading ${reading}`}>
        <p className="aw-small">Writing down what you sell, who buys it and who you compete with. This can take a minute.</p>
      </Thinking>
    );
  return (
    <>
      <EmptyScreen figure="riffle" title="Teach Zippie your business" fill={false}>
        {z.canEdit ? "Type your website. Zippie reads it and writes down what you sell, who buys it and who you compete with." : "An editor can add pages here about your product, your proof and your competitors."}
      </EmptyScreen>
      {z.canEdit ? (
        <form
          className="zp-fill"
          onSubmit={(e) => {
            e.preventDefault();
            void fill();
          }}
        >
          <Input value={website} onChange={(e) => setWebsite(e.target.value)} aria-label="Website" placeholder="acme.com" inputMode="url" autoCapitalize="none" spellCheck={false} />
          <Button type="submit" variant="primary" disabled={!website.trim()}>
            <NavIcon name="spark" /> Fill it in
          </Button>
        </form>
      ) : null}
      {error ? <ErrorNote error={error} className="mx-auto mt-3 max-w-md" /> : null}
      {z.canEdit ? (
        <button type="button" className="aw-text-link mx-auto mt-4" onClick={onBlank}>
          Start with a blank page
        </button>
      ) : null}
    </>
  );
}

export function KnowledgePage({ site }: { /** The website of the brand on screen. */ site: string }) {
  const z = useZippie();
  const [filling, setFilling] = useState(false);
  const groups = useGroups();
  const docs = groups.flatMap((g) => g.pages);
  const [openId, setOpenId] = useState(readOpen);
  // A page picked in the Knowledge panel while this page is open.
  useEffect(() => {
    const follow = () => setOpenId(readOpen());
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);
  const open = (id: string) => {
    setOpenId(id);
    writeOpen(id);
    setFilling(false);
  };
  const { create, upload, addLink, busy, error } = useKnowledgeAdd(open);
  const fileInput = useRef<HTMLInputElement>(null);
  const current = docs.find((d) => d.id === openId) ?? docs[0] ?? null;
  const total = docs.reduce((n, d) => n + d.chars, 0);

  const group = ({ id, label, scope, brandId, pages: mine }: (typeof groups)[number]) => (
      <div key={id}>
        <div className="zp-tree__head">
          <span className="aw-micro flex-1 px-2">{label}</span>
          {z.canEdit ? (
            <button type="button" className="aw-iconbtn aw-iconbtn--sm" onClick={() => void create(scope, brandId)} aria-label={`New ${label.toLowerCase()} page`} title={`New ${label.toLowerCase()} page`}>
              <Icon d={I.plus} size={14} />
            </button>
          ) : null}
        </div>
        {mine.length ? (
          mine.map((d) => (
            <button key={d.id} type="button" className={`zp-tree__row ${!filling && current?.id === d.id ? "is-on" : ""}`} aria-current={!filling && current?.id === d.id ? "page" : undefined} onClick={() => open(d.id)}>
              <Icon d={d.kind === "url" ? I.link : d.kind === "file" ? I.file : I.doc} size={15} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="wrap-break-word">{d.name || "Untitled"}</span>
                <span className="text-tiny font-normal text-faint">Edited {ago(d.updated_at ?? d.created_at)}</span>
              </span>
            </button>
          ))
        ) : (
          <p className="zp-tree__none">No pages</p>
        )}
        {id === "all" && mine.length && z.canEdit ? <p className="px-2 pt-1 text-note text-faint">Zippie and the writer use these for every brand. If one is about a single brand, open it and pick that brand at the top.</p> : null}
      </div>
  );

  return (
    <div className="zp-split">
      <h1 className="sr-only">Knowledge</h1>
      <aside className="zp-tree" style={{ width: TREE_W }} aria-label="Knowledge pages">
        <div className="flex gap-1 px-1 pt-3">
          <Button variant="secondary" size="sm" className="flex-1" onClick={() => fileInput.current?.click()} disabled={!z.canEdit || Boolean(busy)}>
            <Icon d={I.upload} size={13} /> Upload
          </Button>
          <Button variant="secondary" size="sm" className="flex-1" onClick={() => void addLink()} disabled={!z.canEdit || Boolean(busy)}>
            <Icon d={I.link} size={13} /> Link
          </Button>
          <input ref={fileInput} type="file" multiple accept={FILE_TYPES} className="hidden" onChange={(e) => (void upload(e.target.files), (e.target.value = ""))} />
        </div>
        {groups.map(group)}
        {docs.length && z.canEdit ? (
          <button type="button" className={`zp-tree__row mt-3 ${filling ? "is-on" : ""}`} onClick={() => setFilling(true)}>
            <NavIcon name="spark" />
            Fill in from a website
          </button>
        ) : null}
        <p className="px-2 pt-4 text-note text-faint">Zippie reads all of these pages, and the writer reads the team pages that are on in Settings → Writing → Knowledge. {total >= 1000 ? `${Math.round(total / 1000).toLocaleString("en-US")}K characters.` : null}</p>
      </aside>
      <section className="zp-pane">
        {busy ? <p className="mx-6 mt-4 text-ui text-muted">{busy}...</p> : null}
        {error ? <ErrorNote error={error} className="mx-6 mt-4" /> : null}
        {current && !filling ? (
          <KnowledgeDoc key={current.id} doc={current} onDeleted={() => (z.reloadLib(), open(""))} />
        ) : (
          <div className="zp-pane__in is-mid">
            <FillFromSite site={site} onFilled={open} onBlank={() => void create("workspace")} />
          </div>
        )}
      </section>
    </div>
  );
}

/** One Knowledge page: title and text, Preview or Edit, saved a moment after you stop typing. */
export function KnowledgeDoc({ doc, onDeleted }: { doc: KnowledgeRow; onDeleted: () => void }) {
  const z = useZippie();
  const [name, setName] = useState(doc.name);
  const [body, setBody] = useState<string | null>(null);
  const [mode, setMode] = useState<"read" | "edit">("read");
  const [state, setState] = useState("");
  const [error, setError] = useState("");
  const saver = useAutoSave(900);
  const editable = z.canEdit && (doc.scope === "workspace" || doc.owner_id === z.lib.me);

  useEffect(() => {
    z.api<{ item: { content: string } }>("/api/ask/library", { action: "knowledge_get", id: doc.id })
      .then((r) => {
        setBody(r.item.content);
        if (!r.item.content.trim() && editable) setMode("edit");
      })
      .catch((e) => setError(errorText(e)));
    // Once per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  const save = (next: { name: string; content: string }) => {
    setState("Not saved");
    saver.queue(async () => {
      setState("Saving");
      try {
        await z.api("/api/ask/library", { action: "knowledge_save", id: doc.id, name: next.name, content: next.content });
        setState("Saved");
        setError("");
        z.reloadLib();
      } catch (e) {
        setError(errorText(e));
        setState("Not saved");
        throw e;
      }
    });
  };

  /** Say whose page it is: one brand's, or "" for every brand. */
  const give = async (brandId: string) => {
    try {
      await saver.flush();
      await z.api("/api/ask/library", { action: "knowledge_save", id: doc.id, name, content: body ?? "", brandId: brandId || null });
      toast(brandId ? `Only ${z.brands.find((b) => b.id === brandId)?.name} uses this page now` : "Every brand uses this page now");
      z.reloadLib();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="zp-pane__in">
      <div className="flex flex-wrap items-center gap-2">
        {doc.scope === "workspace" && z.brands.length > 1 ? (
          <Dropdown
            label="Brand"
            value={doc.brand_id ?? ""}
            disabled={!editable || body === null}
            onChange={(id) => void give(id)}
            className="aw-dropdown--sm"
            options={[{ id: "", label: "All brands" }, ...z.brands.map((b) => ({ id: b.id, label: b.name }))]}
          />
        ) : (
          <span className={`aw-tag ${doc.scope === "workspace" ? "aw-tag--brand" : ""}`}>{doc.scope === "workspace" ? "Shared with the team" : "Only you"}</span>
        )}
        {doc.source ? <span className="text-note text-muted wrap-anywhere">{doc.kind === "url" ? doc.source : `From ${doc.source}`}</span> : null}
        <span className="text-note text-faint">{state}</span>
        <span className="ml-auto flex items-center gap-2">
          {editable ? (
            <span className="aw-seg aw-seg--sm">
              <button type="button" aria-pressed={mode === "read"} onClick={() => setMode("read")}>
                Preview
              </button>
              <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>
                Edit
              </button>
            </span>
          ) : null}
          {editable ? (
            <button
              type="button"
              className="aw-iconbtn"
              aria-label="Delete page"
              title="Delete page"
              onClick={async () => {
                if (!(await askConfirm({ title: `Delete ${doc.name || "this page"}?`, text: "Zippie and the writer stop reading it.", action: "Delete", danger: true, about: { icon: "book", kind: "Knowledge", name: doc.name || undefined } }))) return;
                try {
                  await z.api("/api/ask/library", { action: "knowledge_delete", id: doc.id });
                  saver.drop();
                  onDeleted();
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            >
              <Icon d={I.trash} size={15} />
            </button>
          ) : null}
        </span>
      </div>
      <input
        value={name}
        readOnly={!editable}
        aria-label="Title"
        placeholder="Untitled"
        onChange={(e) => {
          setName(e.target.value);
          if (body !== null) save({ name: e.target.value, content: body });
        }}
        className="zp-kn-title aw-bare"
      />
      {error ? <ErrorNote error={error} className="mt-2" /> : null}
      <div className="zp-filebox">
        {body === null && error ? null : body === null ? (
          <p className="px-5 py-4 text-ui text-muted">Opening...</p>
        ) : editable && mode === "edit" ? (
          <textarea
            value={body}
            aria-label="Page"
            placeholder="Write in plain words. Use ## for headings and - for lists."
            onChange={(e) => {
              setBody(e.target.value);
              save({ name, content: e.target.value });
            }}
            className="zp-filebox__edit zp-filebox__edit--prose aw-bare"
          />
        ) : (
          <div className="zp-md">{body.trim() ? <Markdown text={body} /> : <p className="text-faint">Nothing here yet.</p>}</div>
        )}
      </div>
    </div>
  );
}
