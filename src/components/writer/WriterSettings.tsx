"use client";

// Settings › Writing: Rules, Skills and Knowledge: how a brand's AI writer works (src/lib/writerSettings.ts, 115_writer_settings.sql).
// Laid out like an agent's training pages: each list is a table with an On switch, and Rules has a New row for the
// team's own. Changes save as you make them. The writer reads them the next time it writes a brief or a draft.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { putStash, useStash } from "@/lib/stash";
import { askConfirm } from "@/components/Dialogs";
import { NOT_READY, errorText } from "@/lib/errors";
import { HOUSE_RULES } from "@/lib/houseRules";
import {
  cleanSettings,
  EMPTY_SETTINGS,
  LOCKED_RULES,
  MAX_CUSTOM,
  MAX_RULE_LABEL,
  MAX_RULE_PROMPT,
  newRule,
  PASSES,
  RULE_GROUPS,
  ruleOn,
  skillOn,
  WRITING_SKILLS,
  type CustomRule,
  type WriterSettings,
} from "@/lib/writerSettings";
import { I, Icon } from "../zippie/Cards";
import { FILE_TYPES } from "../zippie/pickedFile";
import { KnowledgeDoc, useKnowledgeAdd } from "../zippie/KnowledgePage";
import { useZippie } from "../zippie/ZippieContext";
import { useAutoSave } from "../useAutoSave";
import { useShownBrand } from "@/lib/shownBrand";
import { NavIcon } from "../NavIcon";
import { Wizard } from "../Wizard";
import { ListPicture } from "../WizardPictures";
import { Button, ErrorNote, Field, Input, SidePanel, Switch, Tag, TextArea, Thinking } from "../ui";

type Brand = { id: string; name: string };

/** A brand's Writer settings: loaded once, saved a moment after each change. */
export function useWriterSettings(sb: SupabaseClient, brand: Brand, workspaceId: string) {
  const [settings, setSettings] = useState<WriterSettings | null>(null);
  const [setup, setSetup] = useState("");
  const [error, setError] = useState("");
  const [state, setState] = useState<"" | "saving" | "saved" | "unsaved">("");
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
  const saver = useAutoSave(600);

  useEffect(() => {
    let live = true;
    sb.from("writer_settings")
      .select("settings")
      .eq("brand_id", brand.id)
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (!live) return;
        // Before 115 runs the table is missing: show the defaults, and say saving waits for the update.
        // Any other error shows no settings at all, or the next change would save the defaults over the real ones.
        const missing = Boolean(e && /writer_settings/.test(e.message));
        setFailed(e && !missing ? errorText(e) : "");
        if (e && !missing) return;
        setSetup(missing ? NOT_READY : "");
        setSettings(data ? cleanSettings((data as { settings: unknown }).settings) : EMPTY_SETTINGS);
      });
    return () => {
      live = false;
    };
  }, [sb, brand.id, tries]);

  const change = useCallback(
    (next: WriterSettings) => {
      const clean = cleanSettings(next);
      setSettings(next);
      setState("saving");
      saver.queue(async () => {
        const { error: e } = await sb.from("writer_settings").upsert({ brand_id: brand.id, workspace_id: workspaceId, settings: clean, updated_at: new Date().toISOString() });
        if (e) {
          setError(errorText(e));
          setState("unsaved");
          throw e;
        }
        setError("");
        setState("saved");
      });
    },
    [sb, brand.id, workspaceId, saver],
  );
  return { brandId: brand.id, settings, change, setup, error, setError, state, failed, retry: () => setTries((n) => n + 1), save: () => void saver.flush().catch(() => {}) };
}

export type WriterSettingsApi = ReturnType<typeof useWriterSettings>;

function SaveState({ api }: { api: WriterSettingsApi }) {
  return (
    <span className="text-note text-faint" aria-live="polite">
      {api.state === "saving" ? "Saving…" : api.state === "saved" ? "Saved" : api.state === "unsaved" ? "Not saved" : ""}
    </span>
  );
}

/** Instead of a list that didn't load or is still loading. */
function Loading({ api, text }: { api: WriterSettingsApi; text: string }) {
  return api.failed ? <ErrorNote error={api.failed} onRetry={api.retry} /> : <Thinking text={text} />;
}

function Notes({ api }: { api: WriterSettingsApi }) {
  return (
    <>
      {api.setup ? <ErrorNote error={api.setup} /> : null}
      {api.error ? <ErrorNote error={api.error} onRetry={api.save} onClose={() => api.setError("")} /> : null}
    </>
  );
}

/** One group of a table page: a heading with an icon and a count, the rows, and an optional New row. */
function Group({ icon, title, count, children, onNew, newLabel = "New" }: { icon: string; title: string; count?: number; children: React.ReactNode; onNew?: () => void; newLabel?: string }) {
  return (
    <section className="wr-group">
      <h2 className="wr-group__head">
        <Icon d={icon} size={16} />
        {title}
        {count !== undefined ? <span className="wr-group__count">{count}</span> : null}
      </h2>
      <div className="aw-table-wrap">
        <table className="aw-table wr-table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="wr-table__on">On</th>
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
        {onNew ? (
          <button type="button" className="wr-table__new" onClick={onNew}>
            <Icon d={I.plus} size={14} /> {newLabel}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Row({ title, line, tags, on, locked, disabled, onToggle, onOpen }: { title: string; line: string; tags?: React.ReactNode; on: boolean; locked?: string; disabled?: boolean; onToggle: (on: boolean) => void; onOpen?: () => void }) {
  const name = (
    <>
      <span className="wr-row__title">
        {title}
        {tags}
      </span>
      <span className="wr-row__line">{line}</span>
    </>
  );
  return (
    <tr className={on ? "" : "is-off"}>
      <td>
        {onOpen ? (
          <button type="button" className="wr-row" onClick={onOpen}>
            {name}
          </button>
        ) : (
          <div className="wr-row">{name}</div>
        )}
      </td>
      <td className="wr-table__on">{locked ? <Tag tone="muted">{locked}</Tag> : <Switch on={on} label={`${title}: ${on ? "on" : "off"}`} disabled={disabled} onChange={onToggle} />}</td>
    </tr>
  );
}

// ─────────────── Rules ───────────────

export function WriterRules({ api, canEdit }: { api: WriterSettingsApi; canEdit: boolean }) {
  const [editing, setEditing] = useState<CustomRule | null>(null);
  const s = api.settings;
  if (!s) return <Loading api={api} text="Loading the rules" />;
  const toggle = (id: string, on: boolean) => api.change({ ...s, rulesOff: on ? s.rulesOff.filter((x) => x !== id) : [...s.rulesOff, id] });
  const save = (r: CustomRule) => {
    const has = s.custom.some((x) => x.id === r.id);
    api.change({ ...s, custom: has ? s.custom.map((x) => (x.id === r.id ? r : x)) : [...s.custom, r] });
  };
  return (
    <div className="wr-page">
      <div className="wr-page__head">
        <p className="wr-page__lead">{s.samples ? "Your articles are written like the samples in Writing style, so the house rules are off. Rules of your own still count." : "The rules every brief and draft follows. Turn off a house rule your brand writes differently, and add your own in plain words."}</p>
        <SaveState api={api} />
      </div>
      <Notes api={api} />
      {(s.samples ? [] : RULE_GROUPS).map((g) => {
        const rules = g.rules.map((id) => HOUSE_RULES.find((r) => r.id === id)!).filter(Boolean);
        return (
          <Group key={g.id} icon={g.id === "facts" ? I.check : g.id === "shape" ? I.note : I.edit} title={g.label} count={rules.filter((r) => ruleOn(s, r.id)).length}>
            {rules.map((r) => (
              <Row key={r.id} title={r.label} line={r.prompt} on={ruleOn(s, r.id)} locked={LOCKED_RULES.includes(r.id) ? "Always on" : undefined} disabled={!canEdit} onToggle={(on) => toggle(r.id, on)} />
            ))}
          </Group>
        );
      })}
      <Group icon={I.bolt} title="Your rules" count={s.custom.filter((r) => r.on).length} onNew={canEdit && s.custom.length < MAX_CUSTOM ? () => setEditing(newRule()) : undefined}>
        {s.custom.length ? (
          s.custom.map((r) => (
            <Row
              key={r.id}
              title={r.label}
              line={r.prompt}
              on={r.on}
              disabled={!canEdit}
              onToggle={(on) => save({ ...r, on })}
              onOpen={() => setEditing(r)}
            />
          ))
        ) : (
          <tr>
            <td colSpan={2} className="wr-table__none">
              No rules of your own yet. Add one for anything {s.samples ? "the samples can't show" : "the house rules don't cover"}, like how you write prices or which words you always use.
            </td>
          </tr>
        )}
      </Group>
      {editing ? (
        <RuleEditor
          brandId={api.brandId}
          rule={editing}
          canEdit={canEdit}
          isNew={!s.custom.some((x) => x.id === editing.id)}
          onSave={(r) => (save(r), api.save(), setEditing(null))}
          onDelete={() => (api.change({ ...s, custom: s.custom.filter((x) => x.id !== editing.id) }), setEditing(null))}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function RuleEditor({ brandId, rule, canEdit, isNew, onSave, onDelete, onClose }: { brandId: string; rule: CustomRule; canEdit: boolean; isNew: boolean; onSave: (r: CustomRule) => void; onDelete: () => void; onClose: () => void }) {
  const brand = useShownBrand();
  // What's typed stays if you leave before saving, and is there when you come back.
  const kept = `rule:${brandId}:${isNew ? "new" : rule.id}`;
  const [typed, setTyped] = useStash<{ label: string; prompt: string } | null>(kept, null);
  const { label, prompt } = typed ?? rule;
  return (
    <Wizard
      icon="check"
      name="Your rules"
      title={isNew ? "What should the writer always do?" : "Edit rule"}
      sub={isNew ? "The writer follows it in every brief and draft." : undefined}
      stage={<ListPicture title={brand.name || "Your rules"} count="Writing rules" rows={[{ icon: <NavIcon name="check" />, name: label.trim() || "New rule", line: prompt.trim() }]} least={5} />}
      onClose={onClose}
      footer={
        canEdit ? (
          <>
            <Button variant="primary" disabled={!prompt.trim()} onClick={() => (putStash(kept, null), onSave({ ...rule, label: label.trim() || prompt.trim().slice(0, 48), prompt: prompt.trim() }))}>
              Save rule
            </Button>
            {!isNew ? (
              <Button
                variant="ghost"
                onClick={async () => {
                  if (await askConfirm({ title: "Delete this rule?", text: "The writer stops following it from the next brief or draft.", action: "Delete", danger: true, about: { icon: "check", kind: "Rule", name: rule.label } })) onDelete();
                }}
              >
                Delete rule
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
        <Field label="Name" hint="A short name, so you can find it in the list.">
          <Input value={label} maxLength={MAX_RULE_LABEL} disabled={!canEdit} placeholder="Prices" onChange={(e) => setTyped({ label: e.target.value, prompt })} />
        </Field>
        <Field label="The rule" hint="Write it the way you'd tell a new writer on your team. It helps to say why, so the writer gets the edge cases right.">
          <TextArea rows={7} value={prompt} maxLength={MAX_RULE_PROMPT} disabled={!canEdit} placeholder="Write prices with the currency and no cents, like $49, so they read the same as on our pricing page." onChange={(e) => setTyped({ label, prompt: e.target.value })} />
        </Field>
    </Wizard>
  );
}

// ─────────────── Skills ───────────────

export function WriterSkills({ api, canEdit }: { api: WriterSettingsApi; canEdit: boolean }) {
  const s = api.settings;
  if (!s) return <Loading api={api} text="Loading the skills" />;
  const toggle = (id: string, on: boolean) => api.change({ ...s, skills: { ...s.skills, [id]: on } });
  return (
    <div className="wr-page">
      <div className="wr-page__head">
        <p className="wr-page__lead">The editing methods the writer&apos;s editors use, from open-source writing skills. Each pass reads the whole draft, so a skill you turn on works on every article.</p>
        <SaveState api={api} />
      </div>
      <Notes api={api} />
      {PASSES.map((p) => {
        const list = WRITING_SKILLS.filter((k) => k.pass === p.id);
        return (
          <Group key={p.id} icon={p.id === "claims" ? I.check : p.id === "polish" ? I.bolt : I.edit} title={p.label} count={list.filter((k) => skillOn(s, k)).length}>
            {list.map((k) => (
              <Row
                key={k.id}
                title={k.name}
                line={`${k.what} ${k.by} · ${k.license}`}
                tags={k.added ? <Tag tone="brand">New</Tag> : null}
                on={skillOn(s, k)}
                disabled={!canEdit}
                onToggle={(on) => toggle(k.id, on)}
              />
            ))}
          </Group>
        );
      })}
      <p className="text-note leading-5 text-muted">Whatever you turn on, every edit still passes the fact check, so a skill can change the wording and never the facts, numbers or links.</p>
    </div>
  );
}

// ─────────────── Knowledge ───────────────

const kindIcon = (k: string) => (k === "url" ? I.link : k === "file" ? I.file : I.doc);
const kindLabel = (k: string) => (k === "url" ? "Link" : k === "file" ? "File" : "Page");

export function WriterKnowledge({ api, canEdit }: { api: WriterSettingsApi; canEdit: boolean }) {
  const z = useZippie();
  const [open, setOpen] = useState("");
  const add = useKnowledgeAdd(setOpen);
  const fileInput = useRef<HTMLInputElement>(null);
  const s = api.settings;
  const pages = z.lib.knowledge.filter((d) => d.scope === "workspace" && (!d.brand_id || d.brand_id === z.brandId));
  const doc = z.lib.knowledge.find((d) => d.id === open) ?? null;
  if (!s) return <Loading api={api} text="Loading Knowledge" />;
  const toggle = (id: string, on: boolean) => api.change({ ...s, knowledgeOff: on ? s.knowledgeOff.filter((x) => x !== id) : [...s.knowledgeOff, id] });
  return (
    <div className="wr-page">
      <div className="wr-page__head">
        <p className="wr-page__lead">What the writer knows about your brand: your product, your proof and how you write. It reads the pages that are on, up to about 12,000 characters, and uses them for facts about you.</p>
        <SaveState api={api} />
      </div>
      <Notes api={api} />
      {add.error ? <ErrorNote error={add.error} onClose={() => add.setError("")} /> : null}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void add.create("workspace")} disabled={Boolean(add.busy)}>
            <Icon d={I.plus} size={13} /> New page
          </Button>
          <Button variant="secondary" size="sm" onClick={() => fileInput.current?.click()} disabled={Boolean(add.busy)}>
            <Icon d={I.upload} size={13} /> Upload
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void add.addLink()} disabled={Boolean(add.busy)}>
            <Icon d={I.link} size={13} /> Add a link
          </Button>
          <input ref={fileInput} type="file" multiple accept={FILE_TYPES} className="hidden" onChange={(e) => (void add.upload(e.target.files), (e.target.value = ""))} />
          {add.busy ? <span className="text-note text-muted">{add.busy}…</span> : null}
        </div>
      ) : null}
      <Group icon={I.doc} title="Workspace pages" count={pages.filter((p) => !s.knowledgeOff.includes(p.id)).length}>
        {pages.length ? (
          pages.map((p) => (
            <Row
              key={p.id}
              title={p.name || "Untitled"}
              line={`${kindLabel(p.kind)} · ${Math.max(1, Math.round(p.chars / 1000)).toLocaleString("en-US")}K characters${p.source ? ` · ${p.source}` : ""}`}
              tags={<Icon d={kindIcon(p.kind)} size={13} />}
              on={!s.knowledgeOff.includes(p.id)}
              disabled={!canEdit}
              onToggle={(on) => toggle(p.id, on)}
              onOpen={() => setOpen(p.id)}
            />
          ))
        ) : (
          <tr>
            <td colSpan={2} className="wr-table__none">
              No pages yet. Add your product facts, proof you can share and anything a new writer would need to know.
            </td>
          </tr>
        )}
      </Group>
      <p className="text-note leading-5 text-muted">These are the same pages as Zippie&apos;s Knowledge, so Zippie reads them in chats too. Personal pages stay with their owner, and the writer doesn&apos;t read them.</p>
      {doc ? (
        <SidePanel
          title={doc.name || "Untitled"}
          kicker="Knowledge"
          onClose={() => setOpen("")}
          footer={
            <div className="flex w-full items-center gap-2">
              <span className="flex-1 text-note text-muted">{s.knowledgeOff.includes(doc.id) ? "The writer doesn't read this page." : "The writer reads this page."}</span>
            </div>
          }
        >
          <KnowledgeDoc key={doc.id} doc={doc} onDeleted={() => (z.reloadLib(), setOpen(""))} />
        </SidePanel>
      ) : null}
    </div>
  );
}
