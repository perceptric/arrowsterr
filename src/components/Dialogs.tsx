"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, ErrorNote } from "./ui";
import { Wizard } from "./Wizard";
import { appMark, iconMark, LinkPicture } from "./WizardPictures";

// The app's own small questions, each a setup page of its own (Wizard.tsx), in place of the browser's confirm() and
// prompt(). `askConfirm` and `askText` return a promise; <DialogHost /> (in the root layout) draws whichever is open.
// `Confirm` is the same page for a screen that shows its own progress and errors. The picture beside each one joins the
// brand to the thing the question is about.

/** What the question is about: its kind ("Draft"), that kind's icon (NavIcon.tsx), its own name, and its logo if it is an app. */
export type About = { icon: string; kind: string; name?: string; logo?: string };

type Ask =
  | { kind: "confirm"; title: string; text?: string; action: string; danger: boolean; about: About; resolve: (ok: boolean) => void }
  | { kind: "text"; title: string; text?: string; value: string; placeholder?: string; action: string; about: About; resolve: (v: string | null) => void };

let open: ((a: Ask) => void) | null = null;

/** Ask yes or no. Resolves true on the action button, false on Cancel, Back or Escape. */
export function askConfirm(o: { title: string; text?: string; action?: string; danger?: boolean; about: About }): Promise<boolean> {
  return new Promise((resolve) => {
    if (!open) return resolve(false);
    open({ kind: "confirm", title: o.title, text: o.text, action: o.action ?? "OK", danger: o.danger ?? true, about: o.about, resolve });
  });
}

/** Ask for a line of text. Resolves the text (trimmed), or null when left or empty. The picture shows it as it's typed. */
export function askText(o: { title: string; text?: string; value?: string; placeholder?: string; action?: string; about: About }): Promise<string | null> {
  return new Promise((resolve) => {
    if (!open) return resolve(null);
    open({ kind: "text", title: o.title, text: o.text, value: o.value ?? "", placeholder: o.placeholder, action: o.action ?? "Save", about: o.about, resolve });
  });
}

/** Answer a question as if it was left. */
const leave = (a: Ask) => (a.kind === "confirm" ? a.resolve(false) : a.resolve(null));
const FORM = "aw-ask";

/** The brand joined to what the question is about; coming apart when the answer removes it. */
const picture = (about: About, danger: boolean, name = about.name ?? "") => <LinkPicture to={{ icon: about.logo ? appMark(about.logo, name) : iconMark(about.icon), name: name || (danger ? about.kind : ""), line: name || !danger ? about.kind : undefined }} state={danger ? "off" : "open"} />;

export function DialogHost() {
  const [ask, setAsk] = useState<{ a: Ask; n: number } | null>(null);
  const [value, setValue] = useState("");
  const now = useRef<Ask | null>(null);
  const count = useRef(0);
  const put = (a: Ask | null) => {
    now.current = a;
    setAsk(a ? { a, n: ++count.current } : null);
    if (a?.kind === "text") setValue(a.value);
  };
  useEffect(() => {
    open = (a) => {
      // A new question takes the place of one still open, which counts as left.
      if (now.current) leave(now.current);
      put(a);
    };
    return () => {
      open = null;
    };
  }, []);
  if (!ask) return null;
  const { a } = ask;
  const finish = (yes: boolean) => {
    const text = value.trim();
    // The page is back, with the cursor where it was, before what asked goes on.
    flushSync(() => put(null));
    if (!yes) leave(a);
    else if (a.kind === "confirm") a.resolve(true);
    else a.resolve(text || null);
  };
  const danger = a.kind === "confirm" && a.danger;
  return (
    <Wizard
      key={ask.n}
      over
      icon={a.about.icon}
      name={a.about.kind}
      title={a.title}
      sub={a.text}
      stage={picture(a.about, danger, a.kind === "text" ? value.trim() : a.about.name)}
      onClose={() => finish(false)}
      footer={
        <>
          {a.kind === "text" ? (
            <Button type="submit" form={FORM} variant="primary" disabled={!value.trim()}>
              {a.action}
            </Button>
          ) : (
            <Button autoFocus variant={danger ? "danger" : "primary"} onClick={() => finish(true)}>
              {a.action}
            </Button>
          )}
          <Button variant="ghost" onClick={() => finish(false)}>
            Cancel
          </Button>
        </>
      }
    >
      {a.kind === "text" ? (
        <form
          id={FORM}
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) finish(true);
          }}
        >
          <input autoFocus onFocus={(e) => e.target.select()} className="aw-input w-full" value={value} placeholder={a.placeholder} aria-label={a.title} onChange={(e) => setValue(e.target.value)} />
        </form>
      ) : null}
    </Wizard>
  );
}

/** Ask before something that can't be undone, from a screen that keeps the page up while it works. */
export function Confirm({ title, text, action, busy, error, about, danger = true, onConfirm, onClose }: { title: string; text: string; action: string; busy?: boolean; error?: string; about: About; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Wizard
      over
      icon={about.icon}
      name={about.kind}
      title={title}
      sub={text}
      stage={picture(about, danger)}
      onClose={onClose}
      footer={
        <>
          <Button autoFocus variant={danger ? "danger" : "primary"} disabled={busy} onClick={onConfirm}>
            {busy ? "Working..." : action}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      {error ? <ErrorNote error={error} /> : null}
    </Wizard>
  );
}
