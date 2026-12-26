"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { chatSkill, matchSkills, type Skill } from "@/lib/skills/format";
import { APP_PAGES } from "@/lib/appPages";
import { GROUPS } from "@/lib/skills/defs/shared";
import { figureOf } from "@/lib/skillFigures";
import { Figure } from "../Figure";
import { NavIcon } from "../NavIcon";
import { Chip } from "../ui";
import { goTo, I, Icon } from "./Cards";
import { FILE_TYPES, readFile, type PickedFile } from "./pickedFile";
import { ConnectionsButton } from "./Connections";
import { CHAT_FILES } from "@/lib/chatFiles";
import { useOpenInApp, useZippieMaybe } from "./ZippieContext";

// The box people type to Zippie in, on every page and in the panel. Typing / or the Skills button opens the skills
// menu: the team's own skills first, then the system groups, with the highlighted skill's description beside the list.
// A skill picked shows as a chip and goes with the message. The Knowledge button opens the Knowledge panel. Both
// have their own pages in Zippie Training (ZippieTraining.tsx). The page chip says what's on screen; ✕ asks without
// it. The menu ends with the app's pages, so /drafts is also a quick way there.

/** A page of the app in the / menu. */
type PageOption = { key: string; title: string; description: string; icon: string; path: string };
const PAGES: PageOption[] = APP_PAGES.map((p) => ({ key: `page:${p.path}`, title: p.name, description: p.holds, icon: p.icon, path: p.path }));

// The "/word" being typed at the end: matches "/dra" in "show /dra"; rejects "a/b". https://regex101.com/?regex=%28%5E%7C%5Cs%29%5C%2F%5B%5Cw-%5D*%24&testString=show%20%2Fdra
const TYPED_SLASH = /(^|\s)\/[\w-]*$/;

/** The hint in the bar at rest: short enough to fit in full on a phone. */
const AT_REST = "Ask Zippie anything";

const SPEED = { quick: "Quick", deep: "Deep" } as const;

export function Composer({
  skills,
  busy,
  onSend,
  onStop,
  here,
  pending,
  onPending,
  placeholder = "Ask Zippie, or type / for skills and pages",
  big = false,
  dock = false,
  autoFocus = false,
  initial = "",
}: {
  skills: Skill[];
  busy: boolean;
  onSend: (text: string, skillKey: string | null, withHere: boolean, files: PickedFile[]) => void;
  onStop: () => void;
  /** What's on screen: `label` in full, `name` for the chip, where there's little room. */
  here?: { label: string; name: string } | null;
  pending?: Pick<Skill, "key" | "title"> | null;
  onPending?: (s: Pick<Skill, "key" | "title"> | null) => void;
  placeholder?: string;
  big?: boolean;
  /** The chat bar floating on every page: one quiet line at rest, the whole box once the person types in it. */
  dock?: boolean;
  autoFocus?: boolean;
  /** Words already typed in when the box first shows, such as a question an email link carried. */
  initial?: string;
}) {
  const [text, setText] = useState(initial);
  const [skill, setSkill] = useState<Pick<Skill, "key" | "title"> | null>(null);
  const [withHere, setWithHere] = useState(true);
  const [menu, setMenu] = useState<{ q: string; i: number } | null>(null);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [fileError, setFileError] = useState("");
  /** The person is in the box. Only typing opens it, so a button never moves away from under a press. */
  const [inUse, setInUse] = useState(false);
  const slim = dock && !inUse && !text && !skill && !files.length && !fileError;
  const frame = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const ready = useMemo(() => skills.filter(chatSkill), [skills]);
  const z = useZippieMaybe();
  const openInApp = useOpenInApp();

  // A skill picked on the Skills page lands here.
  const [seenPending, setSeenPending] = useState(pending);
  if (pending !== seenPending) {
    setSeenPending(pending);
    if (pending) setSkill(pending);
  }
  useEffect(() => {
    if (!pending) return;
    box.current?.focus();
    onPending?.(null);
  }, [pending, onPending]);
  // So does a follow-up the person wants to change first. It goes after anything already typed.
  const [seenTyped, setSeenTyped] = useState<string | null>(null);
  if (z && z.typed !== seenTyped) {
    setSeenTyped(z.typed);
    if (z.typed) setText((t) => [t.trimEnd(), z.typed].filter(Boolean).join(" "));
  }
  const taken = z?.setTyped;
  useEffect(() => {
    if (!z?.typed) return;
    box.current?.focus();
    taken?.(null);
  }, [z?.typed, taken]);
  useEffect(() => {
    const t = box.current;
    if (!t) return;
    if (slim) return void t.style.removeProperty("height");
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 200)}px`;
  }, [text, slim]);
  // A press elsewhere on the page puts an empty bar back to one line. One in its own menus doesn't.
  useEffect(() => {
    if (!dock || !inUse) return;
    const leave = (e: Event) => {
      const at = e.target as Element;
      if (!frame.current?.contains(at) && !at.closest?.(".aw-pop")) setInUse(false);
    };
    document.addEventListener("pointerdown", leave);
    document.addEventListener("focusin", leave);
    return () => {
      document.removeEventListener("pointerdown", leave);
      document.removeEventListener("focusin", leave);
    };
  }, [dock, inUse]);
  // A new page brings its chip back.
  const [seenHere, setSeenHere] = useState(here?.label);
  if (here?.label !== seenHere) {
    setSeenHere(here?.label);
    setWithHere(true);
  }

  const hits = menu ? matchSkills(ready, menu.q) : [];
  const sections = menu
    ? [{ key: "yours", label: "Your skills", items: hits.filter((s) => s.scope !== "system") }, ...GROUPS.map((g) => ({ key: g.key as string, label: g.label as string, items: hits.filter((s) => s.scope === "system" && s.group === g.key) }))].filter((x) => x.items.length)
    : [];
  // Pages come after the skills, and open instead of going with the message.
  const pages = menu && z ? matchSkills(PAGES, menu.q) : [];
  const ordered: (Skill | PageOption)[] = [...sections.flatMap((x) => x.items), ...pages];
  const at = menu ? Math.min(menu.i, Math.max(0, ordered.length - 1)) : 0;
  // The picked skill stays in view as the person types or presses the arrow keys. Pointing never scrolls the list: that
  // would move it under the pointer.
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [menu?.q]);
  const step = (i: number) => {
    setMenu((m) => (m ? { ...m, i } : m));
    list.current?.querySelectorAll('[role="option"]')[i]?.scrollIntoView({ block: "nearest" });
  };
  const sel = ordered[at];

  const pick = (s: Skill | PageOption) => {
    if ("path" in s) {
      setText((t) => t.replace(TYPED_SLASH, "$1").trimEnd());
      setMenu(null);
      return openInApp(s.path);
    }
    setSkill({ key: s.key, title: s.title });
    setText((t) => t.replace(TYPED_SLASH, "$1").trimStart());
    setMenu(null);
    box.current?.focus();
  };
  const go = () => {
    const msg = text.trim() || (skill ? `Run ${skill.title}` : files.length ? "Read the attached file" : "");
    if (!msg || busy) return;
    onSend(msg, skill?.key ?? null, Boolean(here) && withHere, files);
    setText("");
    setSkill(null);
    setMenu(null);
    setFiles([]);
    setFileError("");
  };
  const attach = async (list: FileList | null) => {
    if (!list?.length) return;
    setFileError("");
    const room = CHAT_FILES - files.length;
    if (list.length > room) setFileError(`Attach up to ${CHAT_FILES} files to one message.`);
    const read = await Promise.allSettled([...list].slice(0, Math.max(0, room)).map(readFile));
    const failed = read.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) setFileError(failed.reason instanceof Error ? failed.reason.message : "Couldn't read that file.");
    setFiles((f) => [...f, ...read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))]);
    box.current?.focus();
  };

  const option = (s: Skill | PageOption) => (
    <button
      key={s.key}
      type="button"
      role="option"
      aria-selected={s === sel}
      className="zp-slash__opt"
      onMouseDown={(e) => e.preventDefault()}
      // Only a real move picks, so a list that scrolls under a still pointer keeps the pick.
      onMouseMove={() => s !== sel && setMenu((m) => (m ? { ...m, i: ordered.indexOf(s) } : m))}
      onClick={() => pick(s)}
    >
      {"path" in s ? <NavIcon name={s.icon} /> : <Icon d={I.box} size={14} />}
      <span className="min-w-0 flex-1 wrap-break-word">{s.title}</span>
    </button>
  );

  return (
    <div ref={frame} className="relative">
      {menu ? (
        // Pressing inside the menu (its scroll bar too) keeps the text box focused, so the menu stays open.
        <div className="zp-slash" onMouseDown={(e) => e.preventDefault()}>
          {ordered.length ? (
            <>
              <div className="zp-slash__list" ref={list} role="listbox" aria-label="Skills and pages">
                {sections.map((sec) => (
                  <div key={sec.key}>
                    <div className="zp-slash__group">{sec.label}</div>
                    {sec.items.map(option)}
                  </div>
                ))}
                {pages.length ? (
                  <div>
                    <div className="zp-slash__group">Pages</div>
                    {pages.map(option)}
                  </div>
                ) : null}
              </div>
              {sel && "path" in sel ? (
                <div className="zp-slash__prev">
                  <b>{sel.title}</b>
                  <span className="wrap-break-word">{sel.description}</span>
                  <span className="aw-text-link">
                    Open page <Icon d={I.chev} size={13} />
                  </span>
                </div>
              ) : sel ? (
                <div className="zp-slash__prev">
                  <div className="aw-fig-panel">
                    <Figure name={figureOf(sel)} play />
                  </div>
                  <b>{sel.title}</b>
                  <span className="flex flex-wrap gap-1">
                    <span className="aw-tag">{SPEED[sel.speed]}</span>
                    <span className="aw-tag">{sel.scope === "system" ? (GROUPS.find((g) => g.key === sel.group)?.label ?? "System") : sel.scope === "workspace" ? "Workspace" : "Personal"}</span>
                  </span>
                  <span className="wrap-break-word">{sel.description}</span>
                </div>
              ) : null}
            </>
          ) : (
            <div className="zp-slash__prev col-span-full">No matches</div>
          )}
          <div className="zp-slash__foot">
            <span className="flex-1">Type / in any chat to open this list</span>
            <button type="button" className="aw-text-link" onClick={() => (setMenu(null), goTo("/skills"))}>
              All skills
            </button>
          </div>
        </div>
      ) : null}
      <div className={`zp-cbox ${big ? "zp-cbox--big" : ""} ${slim ? "zp-cbox--slim" : ""}`}>
        {skill || (here && withHere) || files.length || fileError ? (
          <div className="zp-cbox__chips">
            {files.map((f, i) => (
              <span key={`${f.name}${i}`} className="zp-chip">
                <Icon d={f.image ? I.picture : f.pdf ? I.file : I.doc} size={12} />
                <span className="wrap-anywhere">{f.name}</span>
                <button type="button" onClick={() => setFiles((all) => all.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>
                  <Icon d={I.x} size={11} />
                </button>
              </span>
            ))}
            {fileError ? <span className="self-center text-note text-neg">{fileError}</span> : null}
            {skill ? (
              <span className="zp-chip zp-chip--skill">
                <Icon d={I.box} size={12} />
                <span className="wrap-anywhere">{skill.title}</span>
                <button type="button" onClick={() => setSkill(null)} aria-label={`Ask without ${skill.title}`}>
                  <Icon d={I.x} size={11} />
                </button>
              </span>
            ) : null}
            {here && withHere ? (
              <span className="zp-chip zp-chip--here" title={`Zippie starts from ${here.label}`}>
                <Icon d={I.doc} size={12} />
                <span>{here.name}</span>
                <button type="button" onClick={() => setWithHere(false)} aria-label={`Ask without ${here.label}`}>
                  <Icon d={I.x} size={11} />
                </button>
              </span>
            ) : null}
          </div>
        ) : null}
        <textarea
          ref={box}
          rows={1}
          value={text}
          autoFocus={autoFocus}
          aria-label="Ask Zippie"
          placeholder={skill ? `Ask with ${skill.title}` : slim ? AT_REST : placeholder}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            const m = /(?:^|\s)\/([\w-]*)$/.exec(v);
            setMenu(m ? { q: m[1], i: menu?.i ?? 0 } : null);
          }}
          onKeyDown={(e) => {
            if (menu && ordered.length) {
              if (e.key === "ArrowDown") return (e.preventDefault(), step(Math.min(ordered.length - 1, at + 1)));
              if (e.key === "ArrowUp") return (e.preventDefault(), step(Math.max(0, at - 1)));
              if (e.key === "Enter" || e.key === "Tab") return (e.preventDefault(), sel && pick(sel));
            }
            if (menu && e.key === "Escape") return (e.preventDefault(), setMenu(null));
            if (dock && e.key === "Escape" && !text) return (e.currentTarget.blur(), setInUse(false));
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              go();
            }
          }}
          onPaste={(e) => {
            // A copied screenshot has no text with it. Cells copied from Excel carry a picture too, and there the text is wanted.
            if (!e.clipboardData.files.length || e.clipboardData.getData("text/plain")) return;
            e.preventDefault();
            void attach(e.clipboardData.files);
          }}
          onFocus={() => setInUse(true)}
          onBlur={() => setTimeout(() => setMenu(null), 150)}
          className="zp-cbox__input aw-bare"
        />
        <div className="zp-cbox__bar">
          <button type="button" className="aw-iconbtn" aria-label="Attach a file" title="Attach a file" onClick={() => picker.current?.click()} disabled={files.length >= CHAT_FILES}>
            <Icon d={I.clip} size={16} />
          </button>
          <input ref={picker} type="file" multiple accept={FILE_TYPES} className="hidden" onChange={(e) => (void attach(e.target.files), (e.target.value = ""))} />
          {z ? <ConnectionsButton /> : null}
          {/* Pressing a button keeps the text box focused, so the skills menu stays open. */}
          <span className="contents" onMouseDown={(e) => e.preventDefault()}>
            <Chip on={Boolean(menu)} onClick={() => setMenu(menu ? null : { q: "", i: 0 })} title="Skills (/)">
              <Icon d={I.box} size={14} />
              <span className="zp-cbox__word">Skills</span>
            </Chip>
          </span>
          {z ? (
            <Chip on={z.knowledgeOpen} title="Knowledge" onClick={() => (setMenu(null), z.setKnowledgeOpen(!z.knowledgeOpen))}>
              <Icon d={I.book} size={14} />
              <span className="zp-cbox__word">Knowledge</span>
              {!dock && z.lib.knowledge.length ? <span className="font-normal text-faint tabular-nums">{z.lib.knowledge.length}</span> : null}
            </Chip>
          ) : null}
          <span className="flex-1" />
          {busy ? (
            <button type="button" className="zp-send" onClick={onStop} aria-label="Stop" title="Stop">
              <Icon d={I.stop} size={14} />
            </button>
          ) : (
            <button type="button" className="zp-send" onClick={go} disabled={!text.trim() && !skill && !files.length} aria-label="Send" title="Send">
              <Icon d={I.up} size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
