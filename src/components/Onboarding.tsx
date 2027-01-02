"use client";

import { useEffect, useRef, useState } from "react";
import { flatPrompts, type Brand, type BusinessType, type Profile, type Topic } from "@/lib/db";
import { ANGLES, BUSINESS_TYPES, MAX_PROMPTS, TOPIC_KINDS, type Angle, type PickedTopic } from "@/lib/onboarding";
import type { RunAuth } from "@/lib/runner";
import { BrandLogo } from "./BrandLogo";
import { KitLearn } from "./BrandKit";
import { ENGINE_LOGOS } from "./Engines";
import { Dropdown } from "./Pickers";
import { Logo } from "./Logo";
import { ZippieGame } from "./ZippieGame";
import { NavIcon } from "./NavIcon";
import { Button, Chevron, ErrorNote, Field, Input, Thinking } from "./ui";
import { WizardFrame, type WizardFrameProps } from "./Wizard";
import { BrowserPicture, DocPicture, LinkPicture, ListPicture, personMark } from "./WizardPictures";
import { useShowBrand } from "@/lib/shownBrand";
import { cleanDomain } from "@/lib/visits";
import { PersonaCard, SharperBox, type Built } from "./WriterPersona";
import { errorText, httpError } from "@/lib/errors";

export type NewBrand = Omit<Brand, "id" | "workspace_id" | "daily">;
type Step = "you" | "workspace" | "about" | "site" | "topics" | "prompts" | "writer" | "done";
/** A new account's first steps: who they are and what to call the workspace. null skips that step. */
export type Welcome = { you: { first: string; last: string } | null; workspace: string | null; about: About | null };
/** Who the person is and what kind of company they work at, asked once at the start. */
export type About = { role: string; size: string; type: string };
/** The first check, model by model: answers in so far out of the prompts each one gets. */
export type Checking = { engine: string; done: number; total: number }[];
export const ROLES = ["Founder / CEO", "Marketing lead", "SEO or content", "Growth", "Agency", "Developer", "Other"];
export const COMPANY_SIZES = ["Just me", "2–10", "11–50", "51–200", "201–1,000", "1,000+"];
export const COMPANY_TYPES: { id: string; label: string; business: BusinessType }[] = [
  { id: "saas", label: "SaaS", business: "saas" },
  { id: "ecommerce", label: "Ecommerce", business: "ecommerce" },
  { id: "agency", label: "Agency", business: "service" },
  { id: "local", label: "Local business", business: "local" },
  { id: "other", label: "Other", business: "other" },
];
type TopicPick = PickedTopic & { on: boolean };
type PromptPick = { text: string; angle: Angle; on: boolean };
type PlanTopic = { name: string; prompts: PromptPick[] };
type Saved = { step: Step; website: string; name: string; domain: string; url: string; logo: string; profile: Profile; topics: TopicPick[]; plan: PlanTopic[]; brandId?: string };
type PromptsReply = { topics: { name: string; prompts: { text: string; angle: Angle }[] }[] };

const angleLabel = (a: Angle) => ANGLES.find((x) => x.id === a)?.label ?? a;
const kindLabel = (k: string) => TOPIC_KINDS.find((x) => x.id === k)?.label ?? k;

async function call(path: string, auth: RunAuth, body: Record<string, unknown>) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
    body: JSON.stringify({ ...body, workspaceId: auth.workspaceId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw httpError(res.status, data);
  return data;
}

/** "acme.com" as "Acme", until the research reads the site's own name. */
const nameFrom = (domain: string) => {
  const word = domain.split(".")[0] ?? "";
  return word ? word[0].toUpperCase() + word.slice(1) : "";
};

/** Grow a text box to fit its text, so nothing hides behind a scroll bar. */
const fit = (el: HTMLTextAreaElement | null) => {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + 2}px`;
};

/** Tick every prompt of each tracked topic, within the plan's limit, one topic at a time in turn. */
function pick(list: { name: string; prompts: { text: string; angle: Angle }[] }[], cap: number): PlanTopic[] {
  const on = list.map((t) => t.prompts.map(() => false));
  let left = cap;
  for (let round = 0; left > 0 && list.some((t) => round < t.prompts.length); round++)
    list.forEach((t, ti) => {
      if (left > 0 && round < t.prompts.length) {
        on[ti][round] = true;
        left--;
      }
    });
  return list.map((t, ti) => ({ name: t.name, prompts: t.prompts.map((p, pi) => ({ ...p, on: on[ti][pi] })) }));
}

/** Website, then the topics, then the prompts. The AI researches the brand on its own. */
export function Onboarding({
  auth,
  onDone,
  onExit,
  onCancel,
  importCount,
  onImport,
  promptRoom = MAX_PROMPTS,
  engines = [],
  checkEvery = 1,
  seo = false,
  welcome,
  onWelcome,
  checking,
  kit,
}: {
  /** First onboarding: learn the workspace's Brand Kit while the brand is researched. agencySite is a guess from the work email. */
  kit?: { role: string; agencySite: string };
  /** The first check while it runs; null once it is done. */
  checking?: Checking | null;
  /** First onboarding of a new account: ask for a profile and a workspace name first. */
  welcome?: Welcome;
  onWelcome?: (w: { you?: { first: string; last: string }; workspace?: string; about?: About }) => Promise<void>;
  seo?: boolean; // Starter on Organic Research: no prompts to set up
  promptRoom?: number; // prompts the workspace's plan still has room for
  engines?: string[]; // AI engines the first check runs on
  checkEvery?: number; // days between checks on this plan
  auth: RunAuth;
  /** Adds the brand and returns its id. */
  onDone: (b: NewBrand) => Promise<string | void>;
  onExit: () => void; // leave the finish screen
  onCancel?: () => void;
  importCount: number;
  onImport: () => Promise<void>;
}) {
  // Progress is saved in this browser, so a refresh or a closed tab picks up where it left off.
  const saveKey = `arrowsterr.onboarding.${auth.workspaceId}`;
  const [saved] = useState<Saved | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(saveKey) || "null") as Saved | null;
      return v && (["site", "topics", "prompts"].includes(v.step) || (v.step === "writer" && v.brandId)) && Array.isArray(v.topics) ? v : null;
    } catch {
      return null;
    }
  });
  // The step to open once the research is done. The loader shows a button to it.
  const [ready, setReady] = useState<Step | null>(null);
  // Zippie's game runs while the brand is researched, and on until the person opens what's ready.
  const [playing, setPlaying] = useState(false);
  // The welcome steps that apply, in order: profile, workspace, then about the company. Then the brand's site.
  // Kept from the first render: saving a step changes the account, which would otherwise drop it from the list.
  const [welcomeSteps] = useState(() => ([welcome?.you ? "you" : null, welcome?.workspace != null ? "workspace" : null, welcome?.about ? "about" : null] as (Step | null)[]).filter((x): x is Step => Boolean(x)));
  const after = (s: Step): Step => welcomeSteps[welcomeSteps.indexOf(s) + 1] ?? saved?.step ?? "site";
  /** How far through the welcome a step is, for the bars on top. */
  const welcomeAt = (s: Step) => ({ step: welcomeSteps.indexOf(s) + 1, of: welcomeSteps.length });
  const [step, setStep] = useState<Step>(welcomeSteps[0] ?? saved?.step ?? "site");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [website, setWebsite] = useState(saved?.website ?? "");
  const [name, setName] = useState(saved?.name ?? "");
  const [domain, setDomain] = useState(saved?.domain ?? "");
  const [url, setUrl] = useState(saved?.url ?? "");
  const [logo, setLogo] = useState(saved?.logo ?? "");
  const [profile, setProfile] = useState<Profile>(saved?.profile ?? { country: "United States" });
  const [topics, setTopics] = useState<TopicPick[]>(saved?.topics ?? []);
  const [plan, setPlan] = useState<PlanTopic[]>(saved?.plan ?? []);
  const [brandId, setBrandId] = useState(saved?.brandId ?? "");
  // The Brand Kit step shows while the research runs. role can change on the first step.
  const [kitOpen, setKitOpen] = useState(false);
  const [role, setRole] = useState(kit?.role ?? "");
  const [companyType, setCompanyType] = useState(welcome?.about?.type ?? "");
  const cap = Math.max(1, promptRoom);
  // Every picture shows the brand being set up: the address as it's typed, then the name and logo its site has.
  const typed = cleanDomain(website);
  useShowBrand(name || nameFrom(typed), domain || typed, logo, "page");

  useEffect(() => {
    try {
      if (step === "done") localStorage.removeItem(saveKey);
      else if (step !== "site" || website) localStorage.setItem(saveKey, JSON.stringify({ step, website, name, domain, url, logo, profile, topics, plan, brandId } satisfies Saved));
    } catch {}
  }, [saveKey, step, website, name, domain, url, logo, profile, topics, plan, brandId]);

  const go = (s: Step) => {
    setStep(s);
    window.scrollTo({ top: 0 });
  };
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };
  const chosen = topics.filter((t) => t.on);
  const used = plan.reduce((n, t) => n + t.prompts.filter((p) => p.on).length, 0);

  // Prompts for every topic start while the user reads the topics, so the next step opens at once.
  const promptsJob = useRef<{ key: string; promise: Promise<PromptsReply> } | null>(null);
  const allTopics = topics.map((t) => t.topic);
  const jobKey = JSON.stringify({ name, allTopics });
  const getPrompts = () => {
    if (promptsJob.current?.key !== jobKey) {
      const promise = call("/api/prompts", auth, { name, domain, profile, topics: allTopics }) as Promise<PromptsReply>;
      promise.catch(() => {});
      promptsJob.current = { key: jobKey, promise };
    }
    return promptsJob.current.promise;
  };
  useEffect(() => {
    // Also while the "Your topics are ready" button waits for a click.
    if ((step === "topics" || ready === "topics") && topics.length) void getPrompts();
    // Only when the step changes or the topics come in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, ready]);

  // The writer persona is built while the person picks topics and prompts, so "Your writer" opens at once.
  const personaJob = useRef<{ key: string; promise: Promise<Built> } | null>(null);
  const getPersona = (site = domain, brand = name, added: { urls?: string[]; text?: string } = {}, fresh = false) => {
    const key = JSON.stringify({ site, added });
    if (fresh || personaJob.current?.key !== key) {
      const promise = call("/api/writer-persona", auth, { action: "build", domain: site, name: brand, ...added }) as Promise<Built>;
      promise.catch(() => {});
      personaJob.current = { key, promise };
    }
    return personaJob.current.promise;
  };

  const finish = (final: PlanTopic[]) =>
    run(seo ? "Setting up your brand..." : "Setting up your brand and starting the first check...", async () => {
      const kept: Topic[] = final.map((t) => ({ name: t.name, prompts: t.prompts.filter((p) => p.on).map((p) => p.text) })).filter((t) => t.prompts.length);
      const site = domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase();
      const id = await onDone({
        name: name.trim(),
        domain: site,
        url: url || `https://${site}`,
        logo: logo || `https://www.google.com/s2/favicons?domain=${site}&sz=128`,
        category: BUSINESS_TYPES.find((b) => b.id === profile.businessType)?.label ?? "",
        profile,
        topics: kept,
        prompts: flatPrompts(kept),
      });
      if (id) {
        setBrandId(id);
        go("writer");
      } else go("done");
    });

  const advance = (to: Step) => {
    setReady(null);
    setPlaying(false);
    go(to);
  };
  const readSite = () => {
    setPlaying(true);
    if (kit) setKitOpen(true);
    run("Researching your brand and finding its best topics...", async () => {
      const d = await call("/api/onboard", auth, { website }).catch((e) => {
        setPlaying(false); // nothing left to wait for
        throw e;
      });
      setName(d.name);
      setDomain(d.domain);
      setUrl(d.url);
      setLogo(d.logo);
      // The person said what kind of company theirs is; on the first brand that beats the research's guess.
      // Agencies add their clients' brands, so their answer says nothing about the brand.
      const said = COMPANY_TYPES.find((t) => t.id === companyType);
      if (said && said.id !== "agency" && kit) d.profile = { ...d.profile, businessType: said.business };
      setProfile(d.profile);
      setTopics((d.topics as PickedTopic[]).map((t) => ({ ...t, on: true })));
      void getPersona(d.domain, d.name);
      if (seo) {
        // Organic Research only: no prompts to track, so the brand is ready now.
        setBusy("Setting up your brand...");
        const p = d.profile as Profile;
        const id = await onDone({ name: d.name, domain: d.domain, url: d.url, logo: d.logo, category: BUSINESS_TYPES.find((b) => b.id === p.businessType)?.label ?? "", profile: p, topics: [], prompts: [] });
        if (id) setBrandId(id);
        setReady(id ? "writer" : "done");
      } else setReady("topics");
    });
  };
  const loadPrompts = async () => {
    const d = await getPrompts().catch(() => {
      promptsJob.current = null; // a failed job is never reused
      return getPrompts();
    });
    const list = chosen.map((t) => d.topics.find((x) => x.name === t.topic) ?? { name: t.topic, prompts: [{ text: t.topic, angle: "head" as Angle }] });
    const next = pick(list, cap);
    setPlan(next);
    return next;
  };
  const makePrompts = () =>
    run("Writing prompts from every buyer angle...", async () => {
      await loadPrompts();
      go("prompts");
    });
  // "Looks good": track the picked topics with their recommended prompts, then finish.
  const acceptAll = () =>
    run("Setting everything up with our picks...", async () => {
      const next = await loadPrompts();
      setBusy("Setting up your brand and starting the first check...");
      await finish(next);
    });

  const steps: { id: Step; label: string }[] = [
    { id: "topics", label: "Topics" },
    { id: "prompts", label: "Prompts" },
    { id: "writer", label: "Writer" },
  ];
  const at = step === "done" ? steps.length : steps.findIndex((s) => s.id === step);
  // A question fills the window under the logo bar, and scrolls inside it so its picture stays in view.
  const asking = !busy && !ready && !kitOpen;

  return (
    <main className={`aw-onb flex flex-col ${asking ? "h-dvh" : "min-h-screen"}`}>
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-paper/95 px-5 py-3 backdrop-blur">
        <Logo size="sm" />
        {step !== "site" && step !== "you" && step !== "workspace" && step !== "about" && !seo ? (
          <ol className="aw-steps" aria-label="Steps">
            {steps.map((s, i) => (
              <li key={s.id} className={`aw-steps__item ${i === at ? "is-on" : i < at ? "is-done" : ""}`}>
                <button type="button" className="aw-steps__step" disabled={i > at || Boolean(busy) || step === "done" || step === "writer" || (s.id === "prompts" && !plan.length)} onClick={() => go(s.id)} aria-current={i === at ? "step" : undefined}>
                  <span className="aw-steps__dot">{i < at ? "✓" : i + 1}</span>
                  <span className="aw-steps__label">{s.label}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : null}
        <div className="flex items-center gap-3">
          {onCancel && step !== "done" ? (
            <Button
              variant="secondary" size="sm"
              onClick={() => {
                try {
                  localStorage.removeItem(saveKey);
                } catch {}
                onCancel();
              }}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </header>

      {error ? <ErrorNote error={error} className="mx-4 mt-4" /> : null}
      {kitOpen && kit ? <KitStep auth={auth} website={website} agency={role === "Agency" || companyType === "agency"} agencySite={kit.agencySite} onClose={() => setKitOpen(false)} /> : null}
      {(busy || ready) && !kitOpen ? (
        <div className="aw-onb__wait">
          <div className="mx-auto w-full max-w-4xl">
            <Thinking text={ready ? (ready === "done" || ready === "writer" ? "Setup done" : "Research done") : busy} done={Boolean(ready)}>
              {ready ? (
                <Button variant="primary" size="lg" onClick={() => advance(ready)}>
                  {ready === "done" ? "Your brand is ready" : ready === "writer" ? "Meet your writer" : "Your topics are ready"} →
                </Button>
              ) : (
                <p className="aw-small">{playing ? "This takes about a minute. Play while you wait." : "This takes a few seconds."}</p>
              )}
              {playing ? <ZippieGame /> : null}
            </Thinking>
          </div>
        </div>
      ) : null}
      {step === "you" && !busy && welcome?.you ? (
        <YouStep
          at={welcomeAt("you")}
          init={welcome.you}
          onNext={(you) => run("Saving your profile...", async () => {
            await onWelcome?.({ you });
            go(after("you"));
          })}
        />
      ) : null}
      {step === "workspace" && !busy && welcome?.workspace != null ? (
        <WorkspaceStep
          at={welcomeAt("workspace")}
          init={welcome.workspace}
          onBack={welcome.you ? () => go("you") : undefined}
          onNext={(name) => run("Creating your workspace...", async () => {
            await onWelcome?.({ workspace: name });
            go(after("workspace"));
          })}
        />
      ) : null}
      {step === "about" && !busy && welcome?.about ? (
        <AboutStep
          at={welcomeAt("about")}
          workspace={welcome.workspace ?? ""}
          init={welcome.about}
          onBack={welcomeSteps.indexOf("about") > 0 ? () => go(welcomeSteps[welcomeSteps.indexOf("about") - 1]) : undefined}
          onNext={(about) => run("Saving...", async () => {
            await onWelcome?.({ about });
            setRole(about.role);
            setCompanyType(about.type);
            go(after("about"));
          })}
        />
      ) : null}

      {step === "site" && !busy && !ready && !kitOpen ? <SiteStep seo={seo} website={website} setWebsite={setWebsite} onSubmit={readSite} importCount={importCount} onImport={onImport} /> : null}

      {step === "topics" && !busy && !ready ? (
        <TopicsStep
          name={name}
          topics={topics}
          setTopics={setTopics}
          onBack={() => go("site")}
          onNext={makePrompts}
          quick={chosen.length ? { label: "Looks good, set it all up", onClick: acceptAll } : undefined}
        />
      ) : null}

      {step === "prompts" && !busy && !ready ? (
        <PromptsStep name={name} plan={plan} setPlan={setPlan} used={used} cap={cap} engines={engines} checkEvery={checkEvery} onBack={() => go("topics")} onNext={() => finish(plan)} />
      ) : null}

      {step === "writer" && !busy && !ready ? (
        <WriterStep
          auth={auth}
          name={name}
          brandId={brandId}
          build={(added, fresh) => getPersona(domain, name, added, fresh)}
          onNext={() => go("done")}
        />
      ) : null}

      {step === "done" && !busy && !ready ? <DoneStep name={name} domain={domain} seo={seo} engines={engines} prompts={used} checking={checking ?? null} onExit={onExit} /> : null}
    </main>
  );
}

// ─────────────────────────────── steps ───────────────────────────────

/**
 * Your brand: Zippie learns the Brand Kit on screen while the research runs. Agencies give their own website,
 * since the kit brands the reports they send. Everyone else uses the site they just entered.
 */
function KitStep({ auth, website, agency, agencySite, onClose }: { auth: RunAuth; website: string; agency: boolean; agencySite: string; onClose: () => void }) {
  const [site, setSite] = useState<string | null>(agency ? null : website);
  const [draft, setDraft] = useState(agency ? agencySite : website);
  const confirm = async () => {
    // Saying it looks right is worth keeping, but never worth blocking the next step.
    await call("/api/brand-kit", auth, { action: "confirm" }).catch(() => {});
    onClose();
  };
  if (!site)
    return (
      <Ask
        icon="palette"
        name="Brand"
        title={agency ? "What's your agency's website?" : "What's your website?"}
        sub={agency ? "Reports you send to clients use its logo and colors." : "Every report and article uses its logo and colors."}
        stage={<BrowserPicture url={draft.trim()} brand={{ name: nameFrom(cleanDomain(draft)), domain: cleanDomain(draft), logo: "" }} />}
        onSubmit={() => draft.trim() && setSite(draft.trim())}
        footer={
          <>
            <Button type="submit" form={FORM} variant="primary" disabled={!draft.trim()}>
              Learn my brand
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Skip for now
            </Button>
          </>
        }
      >
        <Field label="Website" htmlFor="aw-kit-site">
          <Input id="aw-kit-site" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={agency ? "youragency.com" : "yoursite.com"} required autoFocus />
        </Field>
      </Ask>
    );
  return (
    <div className="aw-onb__wait">
      <KitLearn key={site} auth={auth} website={site} onDone={confirm} onAnother={() => setSite(null)} onSkip={onClose} />
    </div>
  );
}

/**
 * "Writer": the persona built from the brand's site and posts, with its sample paragraph. Looks right saves it
 * to the brand's voice and to Knowledge. The brand already exists here, so there is no way back to the prompts.
 */
function WriterStep({ auth, name, brandId, build, onNext }: { auth: RunAuth; name: string; brandId: string; build: (added?: { urls?: string[]; text?: string }, fresh?: boolean) => Promise<Built>; onNext: () => void }) {
  const [built, setBuilt] = useState<Built | null>(null);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState<"" | "build" | "save">("build");
  const [error, setError] = useState("");
  const load = (added?: { urls?: string[]; text?: string }, fresh = false) => {
    setBusy("build");
    setError("");
    build(added, fresh)
      .then((b) => {
        setBuilt(b);
        setEdit(false);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(""));
  };
  useEffect(() => {
    // Once: the job started while the person picked topics.
    build()
      .then(setBuilt)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const save = async () => {
    if (!built) return;
    setBusy("save");
    setError("");
    try {
      await call("/api/writer-persona", auth, { action: "save", brandId, persona: built.persona, stats: built.stats, postText: built.postText });
      onNext();
    } catch (e) {
      setError(errorText(e));
      setBusy("");
    }
  };
  return (
    <Ask
      icon="pen"
      name="Writer"
      about={name}
      title="Meet your writer"
      sub="Every article is written by this persona, from your own pages and posts."
      size="lg"
      stage={<DocPicture title="" meta={built?.persona.reader ? `Written for ${built.persona.reader}` : undefined} />}
      footer={
        built && busy !== "build" ? (
          <>
            <Button variant="primary" disabled={Boolean(busy) || !built.persona.tone.length || !built.persona.reader} onClick={() => void save()}>
              {busy === "save" ? "Saving..." : "Looks right"}
            </Button>
            <Button variant="secondary" disabled={Boolean(busy)} onClick={() => setEdit(!edit)}>
              {edit ? "Done editing" : "Edit"}
            </Button>
          </>
        ) : null
      }
    >
      {error ? (
        <div className="flex flex-wrap items-center gap-3">
          <ErrorNote error={error} />
          <Button variant="secondary" size="sm" onClick={() => load(undefined, true)}>
            Retry
          </Button>
          {!built ? (
            <button type="button" className="aw-text-link text-ui" onClick={onNext}>
              Set it up later in Brand
            </button>
          ) : null}
        </div>
      ) : null}
      {busy === "build" ? <Thinking text={`Reading ${name || "your site"}'s pages and posts...`} /> : null}
      {built && busy !== "build" ? (
        <>
          <PersonaCard persona={built.persona} edit={edit} onChange={(persona) => setBuilt({ ...built, persona })} />
          {built.noBlog ? <SharperBox busy={Boolean(busy)} onBuild={(urls, text) => load({ urls, text }, true)} /> : null}
        </>
      ) : null}
    </Ask>
  );
}

const FORM = "aw-onb-form";
/** One onboarding question: a setup page (Wizard.tsx) in the window under the logo bar. */
function Ask({ onSubmit, children, ...page }: WizardFrameProps & { onBack?: () => void; onSubmit?: () => void }) {
  return (
    <section className="aw-wiz aw-wiz--window" aria-label={page.title}>
      <WizardFrame {...page}>
        {onSubmit ? (
          <form
            id={FORM}
            className="contents"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            {children}
          </form>
        ) : (
          children
        )}
      </WizardFrame>
    </section>
  );
}
type At = { step: number; of: number };
type Quick = { label: string; onClick: () => void };
const next = (label: string, ready: boolean) => (
  <Button type="submit" form={FORM} variant="primary" disabled={!ready}>
    {label}
  </Button>
);

function YouStep({ at, init, onNext }: { at: At; init: { first: string; last: string }; onNext: (v: { first: string; last: string }) => void }) {
  const [first, setFirst] = useState(init.first);
  const [last, setLast] = useState(init.last);
  return (
    <Ask
      {...at}
      icon="user"
      name="Welcome"
      title="What's your name?"
      sub="Your team sees it beside your comments and drafts."
      stage={<LinkPicture to={{ icon: personMark(first), name: `${first} ${last}`.trim(), line: "Your profile" }} />}
      onSubmit={() => first.trim() && onNext({ first: first.trim(), last: last.trim() })}
      footer={next("Continue", Boolean(first.trim()))}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name" htmlFor="aw-first">
          <Input id="aw-first" value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="given-name" required autoFocus />
        </Field>
        <Field label="Last name" htmlFor="aw-last">
          <Input id="aw-last" value={last} onChange={(e) => setLast(e.target.value)} autoComplete="family-name" />
        </Field>
      </div>
    </Ask>
  );
}

function AboutStep({ at, workspace, init, onBack, onNext }: { at: At; workspace: string; init: About; onBack?: () => void; onNext: (v: About) => void }) {
  const [role, setRole] = useState(init.role);
  const [size, setSize] = useState(init.size);
  const [type, setType] = useState(init.type);
  const ok = Boolean(role && size && type);
  const kind = COMPANY_TYPES.find((t) => t.id === type)?.label;
  return (
    <Ask
      {...at}
      icon="briefcase"
      name="Welcome"
      title="What's your company like?"
      sub="It helps Arrowsterr pick topics and prompts that fit."
      stage={
        <ListPicture
          title={workspace}
          count="Company"
          rows={[
            { icon: <NavIcon name="user" />, name: role || "Your role" },
            { icon: <NavIcon name="competitors" />, name: size ? (size === COMPANY_SIZES[0] ? size : `${size} people`) : "Company size" },
            { icon: <NavIcon name="briefcase" />, name: kind ?? "Company type" },
          ]}
          least={3}
        />
      }
      onBack={onBack}
      onSubmit={() => ok && onNext({ role, size, type })}
      footer={next("Continue", ok)}
    >
      <Field label="Role">
        <Dropdown label="Your role" value={role} onChange={setRole} placeholder="Pick one" className="aw-dropdown--field w-full" options={ROLES.map((r) => ({ id: r, label: r }))} />
      </Field>
      <Field label="Company size">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Company size">
          {COMPANY_SIZES.map((x) => (
            <button key={x} type="button" role="radio" aria-checked={size === x} className={`aw-onb__choice ${size === x ? "is-on" : ""}`} onClick={() => setSize(x)}>
              {x}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Company type">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Company type">
          {COMPANY_TYPES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={type === t.id} className={`aw-onb__choice ${type === t.id ? "is-on" : ""}`} onClick={() => setType(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </Field>
    </Ask>
  );
}

function WorkspaceStep({ at, init, onBack, onNext }: { at: At; init: string; onBack?: () => void; onNext: (name: string) => void }) {
  const [name, setName] = useState(init);
  return (
    <Ask
      {...at}
      icon="layers"
      name="Welcome"
      title="What's your workspace called?"
      sub="Your team shares one workspace: brands, prompts, research and the Content plan."
      stage={<ListPicture title={name.trim()} count="Workspace" rows={[]} />}
      onBack={onBack}
      onSubmit={() => name.trim() && onNext(name.trim())}
      footer={next("Continue", Boolean(name.trim()))}
    >
      <Field label="Workspace name" htmlFor="aw-workspace">
        <Input id="aw-workspace" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company or team name" required autoFocus />
      </Field>
    </Ask>
  );
}

function SiteStep(p: { seo: boolean; website: string; setWebsite: (v: string) => void; onSubmit: () => void; importCount: number; onImport: () => Promise<void> }) {
  return (
    <Ask
      icon="globe"
      name="Brand setup"
      title="What's your website?"
      sub={`${p.seo ? "Find the keywords that bring you buyers." : "Track your brand in AI search."} Our AI analyst researches your business on its own, then picks the buying topics and prompts worth tracking.`}
      stage={<BrowserPicture url={p.website.trim().replace(/^https?:\/\//, "")} />}
      onSubmit={p.onSubmit}
      footer={next("Analyze my brand", Boolean(p.website.trim()))}
    >
      <Field label="Website" htmlFor="website">
        <Input id="website" value={p.website} onChange={(e) => p.setWebsite(e.target.value)} placeholder="yoursite.com" required autoFocus />
      </Field>
      {p.importCount ? (
        <div className="aw-callout flex flex-wrap items-center justify-between gap-3">
          This browser has {p.importCount} brands from before accounts existed.
          <Button variant="secondary" size="sm" onClick={p.onImport}>
            Import them
          </Button>
        </div>
      ) : null}
    </Ask>
  );
}

function TopicsStep({ name, topics, setTopics, onBack, onNext, quick }: { name: string; topics: TopicPick[]; setTopics: (t: TopicPick[]) => void; onBack: () => void; onNext: () => void; quick?: Quick }) {
  const on = topics.filter((t) => t.on);
  const count = `${on.length} of ${topics.length} topics`;
  return (
    <Ask
      icon="tag"
      name="Topics"
      about={name}
      title="Which topics matter to you?"
      sub="The buying categories your customers ask AI about. Untick any that do not fit."
      size="lg"
      stage={<ListPicture title={name} count={count} rows={on.map((t) => ({ icon: <NavIcon name="tag" />, name: t.topic, line: kindLabel(t.kind) }))} />}
      onBack={onBack}
      footer={
        <>
          <Button variant="primary" disabled={!on.length} onClick={onNext}>
            Write my prompts
          </Button>
          {quick ? (
            <Button variant="ghost" onClick={quick.onClick}>
              {quick.label}
            </Button>
          ) : null}
        </>
      }
    >
      <section className="aw-frame overflow-x-auto">
        <table className="aw-table aw-table--compact">
          <thead>
            <tr>
              <th className="w-10" aria-label="Track" />
              <th>Topic</th>
              <th className="w-36">Type</th>
            </tr>
          </thead>
          <tbody>
            {topics.map((t, i) => (
              <tr key={i} className={t.on ? "" : "opacity-50"}>
                <td>
                  <input type="checkbox" aria-label={`Track ${t.topic}`} checked={t.on} onChange={(e) => setTopics(topics.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} className="h-4 w-4 accent-[var(--signal)]" />
                </td>
                <td>
                  <input aria-label="Topic" value={t.topic} onChange={(e) => setTopics(topics.map((x, j) => (j === i ? { ...x, topic: e.target.value } : x)))} className="aw-onb__cell font-medium text-ink" />
                </td>
                <td>
                  <span className="aw-tag">{kindLabel(t.kind)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Ask>
  );
}

const WEEKLY = ["Claude", "Perplexity"]; // engines the daily job checks once a week

/** "25 prompts × 4 AI engines = 100 answers a day", from the plan's schedule. */
function costLine(prompts: number, engines: string[], checkEvery: number) {
  const daily = checkEvery === 1 ? engines.filter((e) => !WEEKLY.includes(e)) : engines;
  const weekly = checkEvery === 1 ? engines.filter((e) => WEEKLY.includes(e)) : [];
  if (!daily.length) return null;
  const per = checkEvery === 1 ? "a day" : checkEvery === 7 ? "a week" : `every ${checkEvery} days`;
  return { left: `${prompts} prompts × ${daily.length} AI engines`, right: `${(prompts * daily.length).toLocaleString("en-US")} answers ${per}${weekly.length ? `, plus ${weekly.join(" and ")} weekly` : ""}` };
}

function PromptsStep(p: { name: string; plan: PlanTopic[]; setPlan: (v: PlanTopic[]) => void; used: number; cap: number; engines: string[]; checkEvery: number; onBack: () => void; onNext: () => void }) {
  const set = (ti: number, pi: number, x: Partial<PromptPick>) => p.setPlan(p.plan.map((t, i) => (i === ti ? { ...t, prompts: t.prompts.map((y, j) => (j === pi ? { ...y, ...x } : y)) } : t)));
  const cost = costLine(p.used, p.engines, p.checkEvery);
  return (
    <Ask
      icon="prompts"
      name="Prompts"
      about={p.name}
      title="What should we ask AI?"
      sub="Five prompts per topic, written the way your buyers ask. Untick or edit any of them."
      size="wide"
      stage={<ListPicture title={p.name} count={`${p.used} of ${p.cap} prompts`} rows={p.plan.filter((t) => t.prompts.some((x) => x.on)).map((t) => ({ icon: <NavIcon name="prompts" />, name: t.name, line: `${t.prompts.filter((x) => x.on).length} prompts` }))} />}
      onBack={p.onBack}
      footer={
        <>
          <Button variant="primary" disabled={!p.used || p.used > p.cap} onClick={p.onNext}>
            Start tracking
          </Button>
          <span className="aw-small ml-2">{`${p.used} of ${p.cap} prompts`}</span>
        </>
      }
    >
      {cost ? (
        <div className="aw-cost">
          <b>{cost.left}</b>
          <span aria-hidden="true">=</span>
          <b className="text-brand">{cost.right}</b>
        </div>
      ) : null}
      {p.used > p.cap ? <ErrorNote error={`You picked ${p.used} prompts. Your plan allows ${p.cap}. Untick some to continue.`} /> : null}

      <section className="aw-frame overflow-x-auto">
        <table className="aw-table aw-table--compact aw-table--tight">
          <thead>
            <tr>
              <th>Topic and prompt</th>
              <th className="w-44">Type</th>
            </tr>
          </thead>
          {p.plan.map((t, ti) => (
            <tbody key={t.name}>
              <tr className="bg-surface-2">
                <td colSpan={2}>
                  <span className="flex items-center gap-2 text-read font-medium text-ink">
                    <span aria-hidden="true" className="text-muted">
                      <Chevron />
                    </span>
                    {t.name}
                    <span className="font-normal text-muted">· {t.prompts.filter((x) => x.on).length} prompts</span>
                  </span>
                </td>
              </tr>
              {t.prompts.map((x, pi) => (
                <tr
                  key={pi}
                  className={`cursor-pointer hover:bg-paper ${x.on ? "" : "opacity-50"}`}
                  // A click anywhere on the row picks or drops the prompt. The text box still edits.
                  onClick={(e) => !(e.target as HTMLElement).closest("textarea, input") && set(ti, pi, { on: !x.on })}
                >
                  <td>
                    <span className="flex items-center gap-2 pl-5">
                      <input type="checkbox" aria-label={`Track: ${x.text}`} checked={x.on} onChange={(e) => set(ti, pi, { on: e.target.checked })} className="h-4 w-4 shrink-0 accent-[var(--signal)]" />
                      <textarea
                        rows={1}
                        ref={fit}
                        value={x.text}
                        onChange={(e) => {
                          fit(e.target);
                          set(ti, pi, { text: e.target.value });
                        }}
                        aria-label="Prompt"
                        className="aw-onb__cell resize-none text-ink"
                      />
                    </span>
                  </td>
                  <td>
                    <span className="aw-tag" title={x.angle === "jtbd" ? "Daily checks ask AI to name the tools it would use." : undefined}>
                      {angleLabel(x.angle)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </section>
    </Ask>
  );
}

/** The last page: what happens now, and the way into the app. */
function DoneStep({ name, domain, seo, engines, prompts, checking, onExit }: { name: string; domain: string; seo: boolean; engines: string[]; prompts: number; checking: Checking | null; onExit: () => void }) {
  // While the check runs each model fills its own bar. Once it is done, every bar is full.
  const rows = engines.map((e) => checking?.find((c) => c.engine === e) ?? { engine: e, done: prompts, total: prompts });
  const left = rows.filter((r) => r.done < r.total).length;
  return (
    <Ask
      icon="tick"
      name="Setup"
      about={name}
      title={seo ? `${name || "Your brand"} is ready` : left ? "Your first check is running" : "Your dashboard is ready"}
      sub={
        seo
          ? "Open the Content plan and click Build to plan 12 weeks of revenue-driven content."
          : left
            ? `We are asking ${prompts} prompts on ${engines.length} AI models right now. Results fill in as each one answers, in about 10 minutes. You can leave this page while it runs.`
            : `Every AI model answered your ${prompts} prompts.`
      }
      stage={<BrowserPicture url={domain} title={seo ? "Content plan" : "AI visibility"} shows="report" live={!left} />}
      footer={
        <Button variant="primary" onClick={onExit}>
          {seo ? "Open the Content plan" : "Go to my dashboard"}
        </Button>
      }
    >
          {rows.length && !seo ? (
            <ul className="aw-checks" aria-label="First check by model">
              {rows.map((r) => {
                const full = r.done >= r.total;
                return (
                  <li key={r.engine} className={full ? "is-done" : ""}>
                    <BrandLogo src={ENGINE_LOGOS[r.engine] ?? ""} name={r.engine} size={20} />
                    <span className="aw-checks__name">{r.engine}</span>
                    <span className="aw-checks__bar" role="progressbar" aria-valuemin={0} aria-valuemax={r.total} aria-valuenow={r.done} aria-label={`${r.engine} progress`}>
                      <span className="aw-checks__fill" style={{ width: `${r.total ? Math.max(4, (r.done / r.total) * 100) : 100}%` }} />
                    </span>
                    <span className="aw-checks__count aw-num">{full ? "Done ✓" : `${r.done}/${r.total}`}</span>
                  </li>
                );
              })}
            </ul>
          ) : null}
    </Ask>
  );
}
