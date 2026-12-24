"use client";

// Write a piece with your own AI app: pick the app, connect it over MCP, then paste a message that has it write from the
// piece's brief and send the article to Drafts or on to the site. The apps, their steps and the message are in ownAi.ts.

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { track } from "@/lib/analytics";
import type { CmsConnection } from "@/lib/cmsTypes";
import { AI_APPS, writePrompt, type AiApp, type AiAppId, type SendTo } from "@/lib/ownAi";
import { PLANS } from "@/lib/plans";
import type { RunAuth } from "@/lib/runner";
import { useShownBrand } from "@/lib/shownBrand";
import { BrandLogo } from "../BrandLogo";
import { ConnectWizard } from "../ConnectWizard";
import { CopyRow, useCopy } from "../CopyRow";
import { ENGINE_LOGOS } from "../Engines";
import { openPlans } from "../Locked";
import { NavIcon } from "../NavIcon";
import { post } from "../research/shared";
import { Button } from "../ui";
import { Choice, Wizard } from "../Wizard";
import { appMark, FigurePicture, FlowPicture, iconMark, LinkPicture } from "../WizardPictures";
import { usePoll } from "../writer/parts";

/** How often the connect step looks for the app, so it says so by itself once someone has signed in there. */
const LOOK_MS = 5000;
const ORIGIN = "https://app.arrowsterr.com";
const STEPS = 3;
const LOGOS: Record<AiAppId, string> = { claude: ENGINE_LOGOS.Claude, chatgpt: ENGINE_LOGOS.ChatGPT, "claude-code": ENGINE_LOGOS.Claude, cursor: "/logos/cursor.png" };

const SEND: { id: SendTo; icon: string; title: string; sub: string }[] = [
  { id: "drafts", icon: "doc", title: "Save to Drafts", sub: "You read it here first, then publish it yourself." },
  { id: "site", icon: "globe", title: "Send to your site as a draft", sub: "It waits in your website's own drafts." },
  { id: "live", icon: "send", title: "Publish on your site", sub: "Your AI asks you first. A piece with a later date goes live on that day." },
];

export function OwnAiWizard({ auth, brandId, brand, piece, onClose }: { auth: RunAuth; brandId: string; brand: string; piece: { keyword: string; title: string }; onClose: () => void }) {
  const [app, setApp] = useState<AiApp | null>(null);
  const [step, setStep] = useState(1);
  const [to, setTo] = useState<SendTo>("drafts");
  const [allowed, setAllowed] = useState(true);
  const [apps, setApps] = useState<string[]>([]);
  const [site, setSite] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [copied, copy] = useCopy();
  const shown = useShownBrand();
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ORIGIN,
  );
  const url = `${origin}/api/mcp`;

  // Both only say what's ready, so a read that fails leaves the steps as they are.
  const look = useCallback(
    () =>
      post<{ mcp?: boolean; keys?: { name: string }[] }>(auth, "/api/integrations", { action: "get" })
        .then((r) => {
          setAllowed(r.mcp !== false);
          setApps((r.keys ?? []).map((k) => k.name));
        })
        .catch(() => {}),
    [auth],
  );
  useEffect(() => {
    void look();
    void post<{ connections: CmsConnection[] }>(auth, "/api/cms", { action: "list", brandId })
      .then((r) => setSite(r.connections[0]?.name ?? null))
      .catch(() => {});
  }, [auth, brandId, look]);
  usePoll(step === 2, LOOK_MS, () => void look());

  const connected = (a: AiApp) => apps.some((name) => a.match.test(name));
  const page = { name: "Write with your AI", icon: "pen", about: piece.title, of: STEPS, onClose };

  if (adding)
    return (
      <ConnectWizard
        auth={auth}
        brandId={brandId}
        onConnected={(c) => setSite(c.name)}
        onClose={() => setAdding(false)}
      />
    );

  if (!allowed)
    return (
      <Wizard
        {...page}
        of={undefined}
        title="Write with your own AI"
        sub={`Connecting Claude, ChatGPT and other AI apps comes with ${PLANS.foundation.name} and up.`}
        stage={<FigurePicture figure="plug" line="Your own AI" />}
        footer={
          <Button variant="primary" onClick={openPlans}>
            See plans
          </Button>
        }
      />
    );

  if (step === 1 || !app)
    return (
      <Wizard {...page} step={1} title="Which AI do you write with?" sub="It writes from this piece's brief and your brand's voice, then sends the article back here." stage={<FigurePicture figure="plug" line="Your own AI" />}>
        <div className="flex flex-col gap-2.5">
          {AI_APPS.map((a) => (
            <Choice
              key={a.id}
              icon={<BrandLogo src={LOGOS[a.id]} name={a.name} size={20} />}
              title={a.name}
              tag={connected(a) ? "Connected" : undefined}
              sub={a.about}
              onPick={() => {
                setApp(a);
                setStep(connected(a) ? 3 : 2);
              }}
            />
          ))}
        </div>
      </Wizard>
    );

  const mark = appMark(LOGOS[app.id], app.name);
  if (step === 2) {
    const on = connected(app);
    const extra = app.copy?.(url);
    return (
      <Wizard
        {...page}
        step={2}
        title={`Connect ${app.id === "cursor" ? "your app" : app.name}`}
        sub="You do this once. After that, it can write any piece on your plan."
        onBack={() => setStep(1)}
        stage={<LinkPicture to={{ icon: mark, name: app.name, line: on ? "Connected" : "Waiting for your sign-in" }} state={on ? "on" : "open"} />}
        footer={
          <Button variant="primary" onClick={() => setStep(3)}>
            {on ? "Continue" : "I've connected it"}
          </Button>
        }
      >
        <ol className="ml-5 flex list-decimal flex-col gap-2 text-lead text-body">
          {app.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <CopyRow value={extra?.value ?? url} label={extra?.label ?? "Server address"} />
        {on ? (
          <p className="flex items-center gap-2 text-lead text-pos [&_svg]:size-4">
            <NavIcon name="tick" />
            {`${app.name} is connected.`}
          </p>
        ) : null}
      </Wizard>
    );
  }

  const text = writePrompt({ keyword: piece.keyword, title: piece.title, brand, to });
  const needsSite = to !== "drafts" && !site;
  return (
    <Wizard
      {...page}
      step={3}
      title="Where should the article go?"
      sub={`Paste the message into ${app.id === "cursor" ? "your app" : app.name} and it does the rest. The article shows up on this piece's page.`}
      onBack={() => setStep(connected(app) ? 1 : 2)}
      stage={
        <FlowPicture
          now={to === "drafts" ? 1 : 2}
          steps={[
            { icon: mark, name: app.name, line: "Writes and checks it" },
            { icon: iconMark("doc"), name: "Drafts", line: piece.title },
            ...(to === "drafts" ? [] : [{ icon: iconMark("globe"), name: site ?? shown.domain, line: to === "live" ? "Published" : "Saved as a draft" }]),
          ]}
        />
      }
      footer={
        <>
          {needsSite ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              Connect your site
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => {
                copy(text);
                track("own_ai_prompt_copied", { app: app.id, to });
              }}
            >
              {copied ? "Copied" : "Copy message"}
            </Button>
          )}
          {app.open && !needsSite ? (
            <a className="aw-text-link" href={app.open} target="_blank" rel="noopener noreferrer">
              {`Open ${app.name} ↗`}
            </a>
          ) : null}
        </>
      }
    >
      <div role="radiogroup" aria-label="Where the article goes" className="flex flex-col gap-2.5">
        {SEND.map((s) => (
          <Choice key={s.id} on={to === s.id} icon={<NavIcon name={s.icon} />} title={s.title} sub={s.sub} onPick={() => setTo(s.id)} />
        ))}
      </div>
      {needsSite ? (
        <p className="text-lead text-muted">Your website isn&apos;t connected yet, so connect it first and you&apos;ll come right back here.</p>
      ) : (
        <p aria-label="Message" className="max-h-44 overflow-y-auto rounded-aw border border-rule bg-surface-2 p-3 text-ui text-body">
          {text}
        </p>
      )}
    </Wizard>
  );
}
