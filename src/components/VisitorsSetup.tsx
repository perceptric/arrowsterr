"use client";

// Setting up Visitors (docs/visitors.md), one question a step on a setup page of its own (Wizard.tsx), the way
// Claritia's goes: the website, what it's built with, who adds the tag, the tag itself or an email to a developer, then
// a check that it's live. The site is read as it's typed, so its name and builder are there before they're asked for.
// Where someone got to is kept in this browser, so waiting a day on a developer comes back to the check.

import { useEffect, useState } from "react";
import { errorText } from "@/lib/errors";
import { useShownBrand } from "@/lib/shownBrand";
import type { SiteLook } from "@/lib/siteLook";
import { cleanDomain } from "@/lib/visits";
import { BrandLogo } from "./BrandLogo";
import { Copy, PLATFORMS, snippetFor } from "./InstallGuide";
import { NavIcon } from "./NavIcon";
import { Button, buttonClass, favicon, Field, Input, toast } from "./ui";
import { Choice, Permissions, Wizard } from "./Wizard";
import { appMark, BrowserPicture, iconMark, LinkPicture } from "./WizardPictures";

export type Site = { domain: string; key: string; seen_at: string | null };
export type Call = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
type Look = SiteLook & { found: boolean };

type Step = "site" | "builder" | "who" | "tag" | "developer" | "live";
const STEP: Record<Step, number> = { site: 1, builder: 2, who: 3, tag: 4, developer: 4, live: 5 };
const STEPS = 5;
/** How long typing rests before the site is read. */
const READ_AFTER_MS = 450;
const FORM = "aw-visitors-setup";

const BUILDER_LOGO: Record<string, string> = {
  wordpress: "/logos/wordpress.png",
  shopify: "/logos/shopify.png",
  webflow: "/logos/webflow.png",
  framer: "/logos/framer.png",
  wix: favicon("wix.com"),
  squarespace: favicon("squarespace.com"),
  gtm: favicon("tagmanager.google.com"),
};
const labelOf = (id: string) => PLATFORMS.find((p) => p.id === id)?.label ?? "";
const builderMark = (id: string, size: number) => (BUILDER_LOGO[id] ? <BrandLogo src={BUILDER_LOGO[id]} name={labelOf(id)} size={size} /> : <NavIcon name="code" />);

type Saved = { domain: string; builder: string; who: "me" | "developer"; tagged: boolean };
const savedKey = (brandId: string) => `arrowsterr.visitors-setup.${brandId}`;
function readSaved(brandId: string, domain?: string): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(savedKey(brandId)) ?? "null") as Saved | null;
    return s && s.domain === domain ? s : null;
  } catch {
    return null;
  }
}
function save(brandId: string, s: Saved | null) {
  try {
    if (s) localStorage.setItem(savedKey(brandId), JSON.stringify(s));
    else localStorage.removeItem(savedKey(brandId));
  } catch {
    // A private window can refuse storage. Setup still works, it only starts over next time.
  }
}

/** The tag in a box, with where it goes and Copy. */
export function TagBox({ tag, where, copy = "primary" }: { tag: string; where: string; copy?: "primary" | "secondary" }) {
  return (
    <div className="overflow-hidden rounded-aw-lg bg-surface-2">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-2">
        <span className="aw-micro text-muted">{`Paste into ${where}`}</span>
        <Copy text={tag} variant={copy} />
      </div>
      <pre className="m-0 px-4 py-3.5 font-mono text-note leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{tag}</pre>
    </div>
  );
}

export function VisitorsSetup({
  brandId,
  site,
  websiteId,
  brandDomain,
  changing,
  call,
  onSite,
  onLive,
  onClose,
}: {
  brandId: string;
  site: Site | null;
  websiteId: string;
  brandDomain: string;
  /** Moving a live site to another domain, so it starts at the website. */
  changing: boolean;
  call: Call;
  onSite: (s: Site) => void;
  onLive: () => void;
  onClose: () => void;
}) {
  const brand = useShownBrand();
  const [saved] = useState(() => (changing ? null : readSaved(brandId, site?.domain)));
  const [step, setStep] = useState<Step>(saved?.tagged ? "live" : site && !changing ? "builder" : "site");
  const [domain, setDomain] = useState(site?.domain ?? brandDomain);
  const [picked, setPicked] = useState(saved?.builder ?? "");
  const [who, setWho] = useState<"me" | "developer">(saved?.who ?? "me");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  // Every address read so far; null is one that wouldn't open. A slow answer can only fill in its own address.
  const [looks, setLooks] = useState<Record<string, Look | null>>({});
  const typed = cleanDomain(domain);
  const look = looks[typed];
  const reading = Boolean(typed) && look === undefined;
  useEffect(() => {
    if (!reading) return;
    let gone = false;
    const t = setTimeout(() => {
      call({ action: "look", domain: typed }).then(
        (l) => !gone && setLooks((all) => ({ ...all, [typed]: l as unknown as Look })),
        () => !gone && setLooks((all) => ({ ...all, [typed]: null })),
      );
    }, READ_AFTER_MS);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [reading, typed, call]);

  const builder = picked || look?.builder || "";
  const guide = PLATFORMS.find((p) => p.id === builder) ?? PLATFORMS[PLATFORMS.length - 1];
  const known = guide.id !== "other";
  const tag = site ? snippetFor(window.location.origin, websiteId, site.domain, site.key) : "";

  const go = (s: Step) => {
    setError("");
    setNote("");
    setStep(s);
  };
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNote("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const live = () => {
    save(brandId, null);
    toast(`The tag is live on ${typed}`);
    onLive();
  };

  const saveSite = () =>
    run(async () => {
      const moved = site?.domain !== typed;
      const out = await call({ action: "site", domain: typed });
      onSite(out.site as Site);
      if (moved) {
        setPicked("");
        setSentTo("");
      }
      if (look?.found) live();
      else go("builder");
    });
  const sendMail = () =>
    run(async () => {
      const out = await call({ action: "developer", email: email.trim() });
      setSentTo(String(out.sent ?? email));
    });
  const toCheck = () => {
    if (site) save(brandId, { domain: site.domain, builder: guide.id, who, tagged: true });
    go("live");
  };
  const check = () =>
    run(async () => {
      const out = await call({ action: "check" });
      if (out.found) live();
      else setNote(typeof out.error === "string" ? out.error : `The tag isn't on ${site?.domain} yet. Publishing can take a few minutes, so try again shortly.`);
    });
  const submit = (fn: () => void) => (e: React.FormEvent) => {
    e.preventDefault();
    fn();
  };

  // The picture wears the site being set up, which can be another one than the brand's own.
  const shown = !typed || typed === cleanDomain(brand.domain) ? { ...brand, domain: typed } : { name: look?.name || typed, domain: typed, logo: "" };
  const problem = error ? (
    <p className="text-ui text-neg" role="alert">
      {error}
    </p>
  ) : null;
  const page = { icon: "eye", name: "Set up Visitors", about: step === "site" ? undefined : site?.domain, step: STEP[step], of: STEPS, onClose };
  const browser = <BrowserPicture url={typed || undefined} brand={shown} />;

  if (step === "site")
    return (
      <Wizard
        {...page}
        title="What's your website?"
        sub="See which companies visit, what they read and who fills in your forms."
        stage={browser}
        footer={
          <Button type="submit" form={FORM} variant="primary" disabled={!typed || busy}>
            {busy ? "Saving..." : "Continue"}
          </Button>
        }
      >
        <form id={FORM} className="flex flex-col gap-3" onSubmit={submit(() => typed && void saveSite())}>
          <Field label="Website" htmlFor="aw-visitors-site">
            <Input id="aw-visitors-site" value={domain} placeholder="yoursite.com" autoComplete="url" inputMode="url" onChange={(e) => setDomain(e.target.value)} />
          </Field>
          {typed ? (
            <div className="flex min-h-14 items-center gap-3 rounded-aw-lg bg-surface-2 px-4 py-3" role="status">
              <BrandLogo src={favicon(typed)} name={typed} size={24} />
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-lead font-semibold wrap-anywhere text-ink">{look?.name || typed}</b>
                <span className="text-ui text-muted">
                  {reading ? "Checking what it's built with..." : look === null ? "We couldn't open it, so we'll ask what it's built with." : look?.found ? "The tag is already here" : look?.builder === "gtm" ? "Uses Google Tag Manager" : look?.builder ? `Built with ${labelOf(look.builder)}` : "We'll ask what it's built with next."}
                </span>
              </span>
              {look?.builder ? builderMark(look.builder, 20) : null}
            </div>
          ) : null}
          {problem}
        </form>
      </Wizard>
    );

  if (step === "builder")
    return (
      <Wizard
        {...page}
        onBack={() => go("site")}
        title="What is it built with?"
        sub={look?.builder ? `We found ${labelOf(look.builder)} on ${typed}. You can pick another.` : "You'll get the steps for the one you pick."}
        stage={known ? <LinkPicture brand={shown} to={{ icon: appMark(BUILDER_LOGO[guide.id], guide.label), name: guide.label, line: "Site builder" }} /> : browser}
        footer={
          <Button variant="primary" disabled={!builder} onClick={() => go("who")}>
            Continue
          </Button>
        }
      >
        <div role="radiogroup" aria-label="Site builder" className="grid gap-2.5 sm:grid-cols-2">
          {PLATFORMS.map((p) => (
            <Choice key={p.id} on={builder === p.id} onPick={() => setPicked(p.id)} icon={builderMark(p.id, 22)} title={p.id === "other" ? "Something else" : p.label} tag={look?.builder === p.id ? "Found" : undefined} />
          ))}
        </div>
      </Wizard>
    );

  if (step === "who")
    return (
      <Wizard
        {...page}
        onBack={() => go("builder")}
        title="Who adds the tag?"
        sub="It's one line of code, and it takes about 5 minutes."
        stage={who === "me" ? <LinkPicture brand={shown} to={{ icon: iconMark("code"), name: "Arrowsterr tag", line: "Added by you" }} /> : <LinkPicture brand={shown} to={{ icon: iconMark("send"), name: "Your developer", line: "Gets the tag by email" }} />}
        footer={
          <Button variant="primary" onClick={() => go(who === "me" ? "tag" : "developer")}>
            Continue
          </Button>
        }
      >
        <div role="radiogroup" aria-label="Who adds the tag" className="flex flex-col gap-2.5">
          <Choice on={who === "me"} onPick={() => setWho("me")} icon={<NavIcon name="code" />} title="Add it myself" sub={known ? `Copy one line into ${guide.label}.` : "Copy one line into your site's head."} />
          <Choice on={who === "developer"} onPick={() => setWho("developer")} icon={<NavIcon name="send" />} title="Email my developer" sub="They get the tag and where it goes." />
        </div>
        <Permissions title="Privacy" lines={["A name shows only after someone fills in a form on your site.", "No cookies, and visits are deleted after 90 days."]} />
      </Wizard>
    );

  if (step === "tag")
    return (
      <Wizard
        {...page}
        size="lg"
        onBack={() => go("who")}
        title={`Add the tag to ${known ? guide.label : "your site"}`}
        sub={websiteId ? "Already have the Arrowsterr tag? Swap it for this one, so analytics and Visitors share one line." : undefined}
        stage={<LinkPicture brand={shown} to={known ? { icon: appMark(BUILDER_LOGO[guide.id], guide.label), name: guide.label, line: "Arrowsterr tag" } : { icon: iconMark("code"), name: "Arrowsterr tag", line: "In your site's head" }} />}
        footer={
          <Button variant="primary" onClick={toCheck}>
            I&apos;ve added it
          </Button>
        }
      >
        <TagBox tag={tag} where={known ? guide.label : "your site's <head>"} copy="secondary" />
        <ol className="flex flex-col gap-2.5">
          {guide.steps.map((x, i) => (
            <li key={x} className="flex gap-3 text-lead text-body">
              <span className="aw-num flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-note font-semibold text-muted">{i + 1}</span>
              <span className="min-w-0 pt-0.5">{x}</span>
            </li>
          ))}
        </ol>
      </Wizard>
    );

  if (step === "developer")
    return (
      <Wizard
        {...page}
        onBack={() => (sentTo ? setSentTo("") : go("who"))}
        title={sentTo ? "Your developer has the tag" : "What's your developer's email?"}
        sub={sentTo ? `We sent it to ${sentTo}. Come back here once they've added it.` : "We'll send them the tag, where it goes and a short note on what it does."}
        stage={<LinkPicture brand={shown} state={sentTo ? "on" : "open"} to={{ icon: iconMark("send"), name: email.trim() || "Your developer", line: sentTo ? "Sent" : "Gets the tag by email" }} />}
        footer={
          sentTo ? (
            <Button variant="primary" onClick={toCheck}>
              Continue
            </Button>
          ) : (
            <Button type="submit" form={FORM} variant="primary" disabled={!email.includes("@") || busy}>
              {busy ? "Sending..." : "Send email"}
            </Button>
          )
        }
      >
        {sentTo ? null : (
          <form id={FORM} className="flex flex-col gap-3" onSubmit={submit(() => email.includes("@") && void sendMail())}>
            <Field label="Email" htmlFor="aw-visitors-dev">
              <Input id="aw-visitors-dev" type="email" value={email} placeholder={`dev@${typed}`} autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
            </Field>
            {problem}
          </form>
        )}
      </Wizard>
    );

  return (
    <Wizard
      {...page}
      onBack={() => go(who === "me" ? "tag" : "developer")}
      title="Is the tag live?"
      sub={`Once it's published, we'll find it on ${site?.domain}. Your first visitor shows up seconds after that.`}
      stage={browser}
      footer={
        <>
          <Button variant="primary" disabled={busy} onClick={() => void check()}>
            {busy ? "Checking..." : "Check now"}
          </Button>
          <a className={buttonClass("secondary")} href={`https://${site?.domain}`} target="_blank" rel="noreferrer">
            Open {site?.domain}
          </a>
        </>
      }
    >
      {note || problem ? (
        <>
          {note ? (
            <p className="aw-callout aw-callout--warn text-ui" role="status">
              {note}
            </p>
          ) : null}
          {problem}
        </>
      ) : null}
    </Wizard>
  );
}
