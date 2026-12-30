"use client";

// A buyer's way in from AppSumo (docs/appsumo.md): /appsumo trades AppSumo's code for a claim on their license, then
// the app's own sign-in runs, and after it the license goes on a workspace. The claim waits in this browser meanwhile.

import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { createWorkspace, listWorkspaces } from "@/lib/db";
import { errorText, httpError } from "@/lib/errors";
import { canTakeLicense, type PlanId } from "@/lib/plans";
import { Logo } from "./Logo";
import { Dropdown } from "./Pickers";
import { Button, buttonClass, ErrorNote, Field, Opening } from "./ui";
import { WizardFrame } from "./Wizard";
import { FigurePicture } from "./WizardPictures";

const CLAIM = "arrowsterr.appsumo";
const APPSUMO = "https://appsumo.com/account/products/";
const NEW = "new";

export function savedClaim(): string | null {
  try {
    return localStorage.getItem(CLAIM);
  } catch {
    return null;
  }
}
const forgetClaim = () => {
  try {
    localStorage.removeItem(CLAIM);
  } catch {
    // Storage blocked: there was nothing to keep.
  }
};

function Page(p: { title: string; sub: string; footer?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <main className="aw-onb flex h-dvh flex-col">
      <header className="flex items-center px-5 py-3">
        <Logo size="sm" />
      </header>
      <section className="aw-wiz aw-wiz--window" aria-label={p.title}>
        <WizardFrame name="AppSumo license" icon="card" {...p} stage={<FigurePicture figure="vault" />} />
      </section>
    </main>
  );
}

/** /appsumo: AppSumo sends buyers here with ?code=. Its code is read before Supabase starts, which uses the same name. */
export function ArriveFromAppSumo() {
  const [state, setState] = useState<"wait" | "none">("wait");
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // the code works once
    started.current = true;
    const code = new URLSearchParams(window.location.search).get("code");
    window.history.replaceState(null, "", window.location.pathname);
    (async () => {
      if (!code) return setState("none");
      try {
        const res = await fetch("/api/appsumo/license", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw httpError(res.status, out);
        // Already on a workspace: sign in as usual.
        if (out.claim) localStorage.setItem(CLAIM, out.claim);
        else forgetClaim();
        window.location.replace(out.claim ? "/signup" : "/");
      } catch (e) {
        setError(errorText(e));
        setState("none");
      }
    })();
  }, []);

  if (state === "wait") return <Page title="Opening your license" sub="This takes a few seconds." />;
  return (
    <Page
      title="Open this from AppSumo"
      sub="Go to your products on AppSumo, find Arrowsterr and activate it. AppSumo then brings you back here."
      footer={
        <a href={APPSUMO} className={buttonClass("primary")}>
          Open AppSumo
        </a>
      }
    >
      {error ? <ErrorNote error={error} /> : null}
    </Page>
  );
}

/** Signed in with a claim: pick the workspace it goes on. */
export function ActivateLicense({ sb, session, claim, newName, onDone }: { sb: SupabaseClient; session: Session; claim: string; newName: string; onDone: () => void }) {
  const [spaces, setSpaces] = useState<{ id: string; name: string }[] | null>(null);
  const [ws, setWs] = useState(NEW);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const userId = session.user.id;

  useEffect(() => {
    (async () => {
      const mine = (await listWorkspaces(sb, userId)).filter((w) => w.role === "owner");
      const { data, error } = await sb.from("workspaces").select("id, plan, plan_status, trial_ends_at").in("id", mine.map((w) => w.id));
      if (error) throw error;
      const free = new Set((data as { id: string; plan: PlanId; plan_status: string; trial_ends_at: string | null }[]).filter(canTakeLicense).map((w) => w.id));
      const open = mine.filter((w) => free.has(w.id));
      setSpaces(open);
      setWs(open[0]?.id ?? NEW);
    })().catch((e) => {
      setError(errorText(e));
      setSpaces([]);
    });
  }, [sb, userId]);

  const leave = () => {
    forgetClaim();
    onDone();
  };

  async function activate() {
    setBusy(true);
    setError("");
    try {
      let id = ws;
      if (id === NEW) {
        id = await createWorkspace(sb, newName);
        // Kept, so trying again uses it instead of making another.
        setSpaces((all) => [...(all ?? []), { id, name: newName }]);
        setWs(id);
      }
      const { data } = await sb.auth.getSession();
      const res = await fetch("/api/appsumo/activate", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ workspaceId: id, claim }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        // This claim can't work any more, so the next visit opens the app.
        if (out.expired) forgetClaim();
        throw httpError(res.status, out);
      }
      leave();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Page
      title={spaces?.length ? "Which workspace gets your license?" : "Your license is ready"}
      sub={`You're signed in as ${session.user.email}. The license stays with ${spaces?.length ? "the workspace you pick" : "your new workspace"}.`}
      footer={
        <>
          <Button variant="primary" onClick={activate} disabled={busy || !spaces}>
            {busy ? "Activating..." : "Activate license"}
          </Button>
          <Button variant="secondary" onClick={leave} disabled={busy}>
            Skip for now
          </Button>
        </>
      }
    >
      {error ? <ErrorNote error={error} /> : null}
      {spaces?.length ? (
        <Field label="Workspace">
          <Dropdown label="Workspace" value={ws} onChange={setWs} className="aw-dropdown--field w-full" options={[...spaces.map((w) => ({ id: w.id, label: w.name })), { id: NEW, label: "New workspace" }]} />
        </Field>
      ) : spaces ? null : (
        <Opening text="Reading your workspaces" />
      )}
    </Page>
  );
}
