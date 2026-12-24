"use client";

import { useState } from "react";
import type { RunAuth } from "@/lib/runner";
import { fitSnapshot } from "@/lib/shareSnapshot";
import type { CompetitorsSnapshot, PromptsSnapshot } from "@/lib/reportTypes";
import { LinkSettings, type LinkLock } from "./reports/LinkSettings";
import { post } from "./reports/reportApi";
import { errorText } from "@/lib/errors";
import { Button, buttonClass, ErrorNote, Field, Input } from "./ui";
import { Wizard } from "./Wizard";
import { BrowserPicture } from "./WizardPictures";
import { goTo } from "./zippie/Cards";

// Share on Prompts and Competitors (docs/reports.md, section 32.7): the setup page opens at once, the page is frozen
// into a link, and the link is copied as soon as it is ready.

/** Every link shared before, to change or turn off. */
const ALL_LINKS = "/settings/imports-exports?show=links";

type State = { busy: boolean; url: string; copied: boolean; error: string; link: LinkLock | null } | null;

export function ShareIcon() {
  return (
    <svg className="aw-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v12M7 8l5-5 5 5M8 11H5v10h14V11h-3" />
    </svg>
  );
}

/** A link as a browser shows it; the app's own address until there is one. */
export const shown = (url: string) => (url || `${window.location.origin}/r/`).replace(/^https?:\/\//, "");

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The top bar's Share: an icon button next to Download PDF. snapshot builds the frozen page when it is clicked. */
export function ShareButton({
  auth,
  brandId,
  title,
  secure,
  snapshot,
  make,
}: {
  auth: RunAuth;
  brandId: string;
  title: string;
  /** The plan allows a password and an expiry date on links. */
  secure: boolean;
  snapshot?: () => Promise<PromptsSnapshot | CompetitorsSnapshot> | PromptsSnapshot | CompetitorsSnapshot;
  /** Makes the link on the server instead, returning it as the share route does. */
  make?: () => Promise<{ url: string; id: string }>;
}) {
  const [state, setState] = useState<State>(null);

  async function share() {
    setState({ busy: true, url: "", copied: false, error: "", link: null });
    try {
      const { url, id } = make ? await make() : await post<{ url: string; id: string }>(auth, "/api/reports/share", { brandId, data: fitSnapshot(await snapshot!()) });
      const copied = await copy(url);
      setState((s) => s && { ...s, busy: false, url, copied, link: { id, locked: false, expires_at: null } });
    } catch (e) {
      setState((s) => s && { ...s, busy: false, error: errorText(e) });
    }
  }

  return (
    <>
      <button type="button" className="aw-iconbtn" aria-label="Share" title="Share" onClick={share} disabled={Boolean(state?.busy)}>
        <ShareIcon />
      </button>
      {state ? (
        <Wizard
          icon="chain"
          name="Share"
          about={title}
          title={state.busy ? "Making your link" : state.error ? "No link this time" : "Your link is ready"}
          label={`${title} link`}
          sub={state.error ? undefined : `Anyone with the link sees ${title} as it looks right now.`}
          stage={<BrowserPicture url={shown(state.url)} title={title} shows="report" live={Boolean(state.url)} />}
          onClose={() => setState(null)}
          footer={
            state.error ? (
              <Button variant="primary" onClick={share}>
                Try again
              </Button>
            ) : (
              <>
                <Button
                  variant="primary"
                  disabled={state.busy}
                  onClick={async () => {
                    const ok = await copy(state.url);
                    setState((s) => s && { ...s, copied: ok });
                  }}
                >
                  {state.copied ? "Copied" : "Copy link"}
                </Button>
                {state.url ? (
                  <a href={state.url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost")}>
                    Open link
                  </a>
                ) : null}
              </>
            )
          }
        >
          {state.error ? (
            <ErrorNote error={state.error} />
          ) : (
            <Field label="Link" htmlFor="aw-share-link">
              <Input id="aw-share-link" readOnly value={state.busy ? "Creating link…" : state.url} onFocus={(e) => e.target.select()} />
            </Field>
          )}
          <button
            type="button"
            className="aw-text-link self-start"
            onClick={() => {
              setState(null);
              goTo(ALL_LINKS);
            }}
          >
            All shared links
          </button>
          {state.link ? <LinkSettings auth={auth} link={state.link} secure={secure} onSaved={(link) => setState((s) => s && { ...s, link })} /> : null}
        </Wizard>
      ) : null}
    </>
  );
}
