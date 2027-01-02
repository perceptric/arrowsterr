"use client";

import { EmptyScreen } from "./Figure";
import { askConfirm, askText } from "@/components/Dialogs";
import { identify, inWorkspace, resetAnalytics } from "@/lib/analytics";
import { closeAllPops, Dropdown, Pop, useAnchoredPop } from "./Pickers";
import { addressFor, planClosed } from "@/lib/researchUrl";
import { recordUndo } from "@/lib/undo";
import { UndoKeys } from "./UndoKeys";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadRuns, type Run } from "@/lib/chats";
import {
  acceptInvite,
  joinByDomain,
  addBrand,
  getUsage,
  getPlanUsage,
  atLeast,
  createWorkspace,
  renameWorkspace,
  deleteBrand,
    listBrands,
  listRuns,
  listWorkspaces,
  saveBrand,
  saveRunChats,
  siteForBrand,
  listKeywordRuns,
  saveAnswers,
  answerRows,
  startRun as startSavedRun,
  latestAnswersFor,
  topicsOf,
  type Brand,
  type PlanUsage,
  type SavedRun,
  type Workspace,
} from "@/lib/db";
import { PLANS, promptAllowance, reportLimits, type PlanId, type Track } from "@/lib/plans";
import { addPlanFor, Glimpse } from "./Glimpse";
import { splitPeriods, type Filter } from "@/lib/metrics";
import type { View } from "@/lib/view";
import { runAll, type RunAuth } from "@/lib/runner";
import { getSupabase, type SupaConfig } from "@/lib/supa";
import { clearStash, primeStash } from "@/lib/stash";
import { openSupportChat, resumeSupportChat } from "@/lib/supportChat";
import { AuthScreen, CodeCheck, NewPassword } from "./AuthScreen";
import { hasLinkParams, linkNotice, withoutLinkParams } from "@/lib/authLink";
import { readPlanPick, savePlanPick, withoutPlanPick } from "@/lib/planPick";
import { WorkspaceAvatar } from "./WorkspaceAvatar";
import { useShowBrand } from "@/lib/shownBrand";
import { NAVIGATE_EVENT } from "./wizardStack";
import { BrandLogo } from "./BrandLogo";
import { CompetitorsPage } from "./CompetitorsPage";
import { MembersPage } from "./MembersPage";
import { MorePlans } from "./Locked";
import { NavIcon } from "./NavIcon";
import { isBrandTab, SettingsPage, SettingsPages, SETTINGS_TABS, type SettingsTab } from "./SettingsPage";
import { BrandSettings } from "./BrandSettings";
import { CmsSettings } from "./CmsSettings";
import { NotificationSettings, ProfileSettings, SecuritySettings } from "./AccountSettings";
import { AccessSettings, AiSettingsPage, RetentionSettings, TimezoneSetting } from "./WorkspaceSettings";
import { BrandKitSettings } from "./BrandKit";
import { DownloadPdf } from "./pdf/DownloadPdf";
import { researchTarget } from "./research/pdfTarget";
import { PDF_PAGES, type PdfPage } from "@/lib/pdf/pages";
import { answersSince, competitorsSnapshot, promptsSnapshot } from "@/lib/shareSnapshot";
import { ShareButton } from "./ShareDialog";
import { ExportsSettings, JobsSettings } from "./JobsSettings";
import { ActivateLicense, savedClaim } from "./AppSumo";
import { BillingPage, choosePlan } from "./BillingPage";
import { Onboarding, type Checking, type NewBrand, type Welcome } from "./Onboarding";
import { PromptsPage } from "./PromptsPage";
import { ResearchPage, type Tool } from "./research/ResearchPage";
import type { SeoStart } from "./research/DomainResearch";
import { AnalyticsPage } from "./AnalyticsPage";
import { DownloadsTab } from "./reports/DownloadsTab";
import { LinksTab } from "./reports/LinksTab";
import { SchedulesTab } from "./reports/SchedulesTab";
import { ENGINE_LOGOS } from "./Engines";
import { SourcesPage } from "./SourcesPage";
import { VisitorsPage } from "./VisitorsPage";
import { AskZippie, ZippieDock, ZippieHome, ZippiePanel } from "./zippie/Chat";
import { ChatsList, NewChat } from "./zippie/ChatsList";
import { ChatsMenu } from "./zippie/ChatsMenu";
import { Zippie } from "./Zippie";
import { TRAINING_TABS, ZippieTraining, type TrainingTab } from "./zippie/ZippieTraining";
import { KnowledgePage, KnowledgePanel } from "./zippie/KnowledgePage";
import { SkillsPage } from "./zippie/SkillsPage";
import { AutomationsPage } from "./zippie/AutomationsPage";
import { useZippie, ZippieProvider } from "./zippie/ZippieContext";
import { PlanIcon } from "./plan/parts";
import { PlanPage } from "./plan/PlanPage";
import { Inbox } from "./plan/Inbox";
import { ShoppingPage } from "./ShoppingPage";
import { shopOn, type ShopMode } from "@/lib/shopDetect";
import { CONTENT_ALIASES, CONTENT_SLUGS, forwardOldPlan, SITES_SLUG, type ContentPage } from "@/lib/contentRoutes";
import { errorText, rawText, readable } from "@/lib/errors";
import { Button, Chevron, ErrorBoundary, ErrorNote, IconButton, Opening, PageHead, Tag } from "./ui";

export type { Brand } from "@/lib/db";
type Page = "prompts" | "competitors" | "sources" | "shopping" | "traffic" | "visitors" | "keywords" | "domain" | "backlinks" | "gap" | ContentPage | "publishing" | ZippiePageId | SettingsTab;
type ZippiePageId = "zippie" | TrainingTab;
/** Zippie's own pages: Home is the chat; the rest are the tabs of Chat (docs/zippie-skills-plan.md). */
const isTraining = (p: Page): p is TrainingTab => TRAINING_TABS.some((t) => t.id === p);
const isZippie = (p: Page): p is ZippiePageId => p === "zippie" || isTraining(p);
const RESEARCH: Page[] = ["keywords", "domain", "backlinks", "gap"];
/** Pages with their own PDF (docs/reports.md, section 32.3). */
/** Pages where a PDF of the screen means nothing. */
const NO_PDF: Page[] = ["plan", "publishing"];
const PDF_OF: Partial<Record<Page, PdfPage>> = { prompts: "prompts", competitors: "competitors", sources: "sources", keywords: "keywords", domain: "domain", gap: "gap" };
/** Pages with Share, a frozen link anyone can open (docs/reports.md, section 32.7). */
const SHARE_OF: Partial<Record<Page, "prompts" | "competitors">> = { prompts: "prompts", competitors: "competitors" };

/** Each page's address. "/" opens Analytics. */
const SLUGS: Record<Page, string> = {
  prompts: "/prompts",
  competitors: "/competitors",
  sources: "/sources",
  shopping: "/ai-shopping",
  traffic: "/analytics",
  visitors: "/visitors",
  keywords: "/research/keywords",
  domain: "/research/domains",
  backlinks: "/research/backlinks",
  gap: "/research/competitors",
  ...CONTENT_SLUGS,
  publishing: SITES_SLUG,
  zippie: "/home",
  skills: "/skills",
  knowledge: "/knowledge",
  automations: "/automations",
  emails: "/email-reports",
  profile: "/settings/profile",
  security: "/settings/security",
  notifications: "/settings/notifications",
  settings: "/settings",
  members: "/settings/members",
  access: "/settings/access",
  ai: "/settings/ai",
  brandkit: "/settings/brand-kit",
  style: "/settings/writing-style",
  voice: "/settings/tone-of-voice",
  kit: "/settings/kit",
  guidelines: "/settings/guidelines",
  writing: "/settings/writing",
  retention: "/settings/data-retention",
  integrations: "/settings/integrations",
  google: "/settings/google-analytics",
  shopsettings: "/settings/ai-shopping",
  alerts: "/settings/alerts",
  billing: "/settings/billing",
  exports: "/settings/imports-exports",
  jobs: "/settings/background-actions",
};
/** Older addresses still open the right page. */
const ALIASES: Record<string, Page> = {
  "/": "prompts",
  "/zippie": "zippie",
  "/zippie/skills": "skills",
  "/zippie/knowledge": "knowledge",
  "/scheduled": "automations",
  "/ask": "zippie",
  "/writer": "zippie",
  "/traffic": "traffic",
  "/agent": "zippie",
  "/overview": "prompts",
  "/domains": "sources",
  "/urls": "sources",
  "/sources/urls": "sources",
  "/keyword-research": "keywords",
  "/keywords": "keywords",
  "/research": "keywords",
  "/domain-research": "domain",
  "/backlinks": "backlinks",
  "/backlink-research": "backlinks",
  "/competitive-analysis": "gap",
  "/settings/publishing": "publishing",
  "/publish/sites": "publishing",
  "/publish/integrations": "publishing",
  "/reports": "exports",
  "/keyword-gap": "gap",
  "/industry-research": "gap",
  "/ai-gap": "gap",
  ...CONTENT_ALIASES,
  "/brand": "style",
  "/brand-voice": "voice",
  "/settings/brand-voice": "voice",
  "/billing": "billing",
};
const isSettings = (p: Page): p is SettingsTab => SETTINGS_TABS.some((t) => t.id === p);
const trimmed = (path: string) => path.replace(/\/+$/, "") || "/";
const knownPage = (path: string) => (Object.entries(SLUGS).find(([, slug]) => slug === trimmed(path))?.[0] as Page | undefined) ?? ALIASES[trimmed(path)];
const pageFromPath = (path: string): Page => knownPage(path) ?? "traffic";
/** An address with no page, like a mistyped link. It opens Analytics, and says why. */
const isLost = (path: string) => trimmed(path) !== "/" && !knownPage(path) && !onOnboarding();
/** The page's own address, for an older one of the Content plan or of Email reports. */
function newAddress(): string | null {
  const { pathname, search } = window.location;
  return pathname === SLUGS.automations && search === "?show=reports" ? SLUGS.emails : forwardOldPlan(pathname, search);
}
/** An older address becomes the page's own in place, so Back never stops on it. */
function replaceOldAddress() {
  const to = newAddress();
  if (to) window.history.replaceState(null, "", to);
}
const PENDING_BRAND = "arrowsterr.brand.pending";
/** Adding a brand has its own address. */
const ONBOARDING = "/onboarding";
const onOnboarding = () => window.location.pathname.replace(/\/+$/, "") === ONBOARDING;

const INVITE_KEY = "arrowsterr.invite";
const DEVICE_KEY = "arrowsterr.device";
const NAV_HIDDEN = "arrowsterr.navHidden";
const NAV_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘B" : "Ctrl+B";
const LEGACY_BRANDS = "arrowsterr.brands";

function readLocal(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked. Nothing important is lost.
  }
}

/** The name a new account's first workspace gets before its owner names it. */
const firstWorkspaceName = (email: string) => `${email.split("@")[0] || "My"}'s workspace`;
const FREE_MAIL = /^(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|aol|proton|protonmail|gmx|yandex|zoho)\./i;
/** The company site behind a work email: vincent@perceptric.com → perceptric.com. Empty for personal email. */
function workDomain(email: string) {
  const d = (email.split("@")[1] ?? "").toLowerCase();
  return d && !FREE_MAIL.test(d) ? d : "";
}
/** A workspace name guessed from a work email: vincent@perceptric.com → Perceptric. */
function guessCompany(email: string) {
  const d = email.split("@")[1] ?? "";
  if (!d || FREE_MAIL.test(d)) return "";
  const base = d.split(".")[0];
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** A few words for what changed on a brand, for the Undo message. */
function brandChange(a: Brand, b: Brand) {
  const n = (x: Brand) => x.prompts.length;
  const t = (x: Brand) => (x.topics ?? []).length;
  if (t(b) > t(a)) return "adding a topic";
  if (t(b) < t(a)) return "removing a topic";
  if (n(b) > n(a)) return n(b) - n(a) === 1 ? "adding a prompt" : "adding prompts";
  if (n(b) < n(a)) return n(a) - n(b) === 1 ? "removing a prompt" : "removing prompts";
  if (JSON.stringify(a.prompts) !== JSON.stringify(b.prompts)) return "editing a prompt";
  if (JSON.stringify(a.topics) !== JSON.stringify(b.topics)) return "renaming a topic";
  return `a change to ${b.name}`;
}

/** Sign-in gate. Everything after sign-in lives in Shell. */
export function App({ config, turnstileSiteKey = null, passkeys = false }: { config: SupaConfig; turnstileSiteKey?: string | null; passkeys?: boolean }) {
  const sb = getSupabase(config);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(false);
  // An email link that came back here and couldn't sign in (opened in another browser, expired): read before the address is cleaned.
  const [linkNote] = useState(() => linkNotice(window.location.search, window.location.hash));

  useEffect(() => {
    // An invite link looks like /?invite=TOKEN. Keep the token until the person is signed in.
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (invite) {
      writeLocal(INVITE_KEY, invite);
      params.delete("invite");
      window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
    }
    // A pricing card's link carries the plan picked on it. Billing starts on it (src/lib/planPick.ts).
    const pick = readPlanPick(window.location.search);
    if (pick) {
      savePlanPick(pick);
      window.history.replaceState(null, "", window.location.pathname + withoutPlanPick(window.location.search));
    }
    sb.auth.getSession().then(({ data }) => {
      // Supabase has read the link by now. What it left (?code= it couldn't use, ?from=, an error) comes off the address.
      const { pathname, search, hash } = window.location;
      if (hasLinkParams(search, hash)) window.history.replaceState(null, "", pathname + withoutLinkParams(search));
      setSession(data.session);
    });
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, [sb]);

  // Focus rings show for the keyboard only: a click or tap hides them until the next key press.
  useEffect(() => {
    const root = document.documentElement;
    const pointer = () => root.setAttribute("data-pointer", "");
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Tab" || e.key.startsWith("Arrow")) root.removeAttribute("data-pointer");
    };
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", keys, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", keys, true);
    };
  }, []);

  // People with 2-step sign-in on enter a code before the app opens. Checked once per person, so a token refresh keeps the app open.
  // Someone who came from AppSumo activates their license before anything else opens (AppSumo.tsx).
  const [claim, setClaim] = useState(savedClaim);
  const uid = session?.user.id;
  const [gate, setGate] = useState<{ user: string; need: boolean } | null>(null);
  useEffect(() => {
    if (!uid) return;
    sb.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data }) => setGate({ user: uid, need: data?.nextLevel === "aal2" && data.currentLevel !== "aal2" }))
      .catch(() => setGate({ user: uid, need: false }));
  }, [sb, uid]);

  // Tell the server which device this is, once per person per visit. A new device gets a security email.
  const token = session?.access_token;
  const seen = useRef("");
  useEffect(() => {
    if (!uid || !token || seen.current === uid) return;
    seen.current = uid;
    let device = readLocal(DEVICE_KEY);
    if (!device) {
      device = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
      try {
        localStorage.setItem(DEVICE_KEY, device);
      } catch {
        // Storage blocked: this visit counts as a new device.
      }
    }
    fetch("/api/auth/seen", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ device }) }).catch(() => {});
  }, [uid, token]);

  if (session === undefined) return null;
  if (recovery && session) return <NewPassword sb={sb} onDone={() => setRecovery(false)} />;
  if (!session) return <AuthScreen sb={sb} invited={Boolean(readLocal(INVITE_KEY))} turnstileSiteKey={turnstileSiteKey} passkeys={passkeys} notice={linkNote} license={Boolean(claim)} />;
  if (gate?.user !== session.user.id) return null;
  if (gate.need) return <CodeCheck sb={sb} onDone={() => setGate({ user: session.user.id, need: false })} />;
  if (claim) return <ActivateLicense sb={sb} session={session} claim={claim} newName={firstWorkspaceName(session.user.email ?? "")} onDone={() => setClaim(null)} />;
  return <Shell sb={sb} session={session} />;
}

function Shell({ sb, session }: { sb: SupabaseClient; session: Session }) {
  const userId = session.user.id;
  const email = session.user.email ?? "";
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [wsId, setWsId] = useState<string | null>(() => readLocal(`arrowsterr.ws.${userId}`));
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [adding, setAdding] = useState(() => window.location.pathname.replace(/\/+$/, "") === ONBOARDING);
  const [promptRoom, setPromptRoom] = useState<number | undefined>(undefined); // prompts the plan still has room for, while adding a brand
  const [page, setPage] = useState<Page>(() => pageFromPath((newAddress() ?? window.location.pathname).split("?")[0]));
  // Hide the sidebar for more room. Remembered on this device. ⌘B / Ctrl+B toggles it outside text fields.
  const [navHidden, setNavHidden] = useState(() => readLocal(NAV_HIDDEN) === "1");
  const toggleNav = useCallback(() => {
    setNavHidden((h) => {
      writeLocal(NAV_HIDDEN, h ? null : "1");
      return !h;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "b") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      toggleNav();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleNav]);
  // Keep the address bar in step with the page, and follow the back and forward buttons.
  const go = useCallback((p: Page) => {
    // An open setup page leaves with the page it was on (Wizard.tsx).
    window.dispatchEvent(new Event(NAVIGATE_EVENT));
    setPage(p);
    // A search belongs to the page it was made on, so it stays behind.
    const to = addressFor(window.location, SLUGS[p]);
    if (!to) return;
    const samePage = window.location.pathname === SLUGS[p];
    window.history.pushState(null, "", to);
    // The page is on screen already, so it has to hear that its address changed.
    if (samePage) window.dispatchEvent(new PopStateEvent("popstate"));
  }, []);
  useEffect(() => {
    replaceOldAddress();
    if (window.location.pathname !== SLUGS[page] && !onOnboarding()) window.history.replaceState(null, "", SLUGS[page] + window.location.search);
    const back = () => {
      replaceOldAddress();
      setPage(pageFromPath(window.location.pathname));
      setAdding(onOnboarding());
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
    // Only on first load: after that, go() moves the address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [runs, setRuns] = useState<Record<string, SavedRun[]>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [engines, setEngines] = useState<string[] | null>(null);
  const [notice, setNotice] = useState(() => (typeof window !== "undefined" && isLost(window.location.pathname) ? "That page isn't here, so this is Analytics. The link may be old or mistyped." : ""));
  const [days, setDays] = useState(30);
  const [model, setModel] = useState("All");
  const [topic, setTopic] = useState("All");
  const [focus, setFocus] = useState<string | null>(null); // competitor to open on the Competitors page
  const [focusTopic, setFocusTopic] = useState<string | null>(null); // topic to scroll to on the Prompts page
  const [seoStart, setSeoStart] = useState<SeoStart | null>(null); // a site or link to open in Domain Research
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<PlanUsage | null>(null);
  // A Starter on the SEO toolset opens on Keyword Research, the first page it has.
  const landed = useRef(false);
  useEffect(() => {
    if (!plan || landed.current) return;
    landed.current = true;
    // Moving to the first open page once the plan is known is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!plan.open.visibility && trackOf(page) === "visibility") go("keywords");
  }, [plan, page, go]);
  const [limitHit, setLimitHit] = useState<{ error: string; boost: PlanId | null; packs?: boolean } | null>(null);
  const [boosting, setBoosting] = useState(false);

  // Any API answer that hits a plan limit shows the Boost bar, wherever it came from.
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const res = await original(...args);
      const url = typeof args[0] === "string" ? args[0] : args[0] instanceof Request ? args[0].url : String(args[0]);
      if ((res.status === 429 || res.status === 402) && url.includes("/api/")) {
        res
          .clone()
          .json()
          .then((d) => {
            if (d?.limit || d?.readOnly) setLimitHit({ error: String(d.error ?? ""), boost: (d.boost as PlanId | null) ?? null, packs: Boolean(d.packs) });
          })
          .catch(() => {});
      }
      return res;
    };
    return () => {
      window.fetch = original;
    };
  }, []);

  const token = useCallback(async () => (await sb.auth.getSession()).data.session?.access_token ?? "", [sb]);

  // Load workspaces. Accept a pending invite first, and make a workspace for brand-new users.
  const loadWorkspaces = useCallback(async () => {
    try {
      const invite = readLocal(INVITE_KEY);
      let stuck: unknown = null;
      if (invite) {
        try {
          const joined = await acceptInvite(sb, invite);
          writeLocal(INVITE_KEY, null);
          setWsId(joined);
          setNotice("You joined the workspace.");
        } catch (e) {
          setError(errorText(e));
          // A refusal is written for a person: used already, or for another email. Anything else, like no connection, keeps
          // the invite for the next try.
          if (readable(rawText(e))) writeLocal(INVITE_KEY, null);
          else stuck = e;
        }
      }
      let list = await listWorkspaces(sb, userId);
      // Someone new waits for their invite, or they'd get an empty workspace of their own.
      if (stuck && !list.length) throw stuck;
      // A company email can join its team's workspace on its own (Settings → Identity and access).
      if (!list.length) {
        const joined = await joinByDomain(sb);
        if (joined) {
          list = await listWorkspaces(sb, userId);
          setWsId(joined);
          setNotice("You joined your team's workspace.");
        }
      }
      if (!list.length) {
        await createWorkspace(sb, firstWorkspaceName(email));
        list = await listWorkspaces(sb, userId);
      }
      setWorkspaces(list);
    } catch (e) {
      setError(errorText(e));
      setWorkspaces([]);
    }
  }, [sb, userId, email]);

  useEffect(() => {
    // Loading from Supabase on first render is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadWorkspaces();
    fetch("/api/engines")
      .then((r) => r.json())
      .then((d) => setEngines(d.engines ?? []))
      .catch(() => setEngines([]));
  }, [loadWorkspaces]);

  const ws = workspaces?.find((w) => w.id === wsId) ?? workspaces?.[0];
  // Product analytics (docs/analytics.md): the person, then the workspace they're in and its plan.
  useEffect(() => {
    const meta = (session.user.user_metadata ?? {}) as { full_name?: string; name?: string };
    identify(userId, { email, name: meta.full_name || meta.name || undefined });
  }, [userId, email, session.user.user_metadata]);
  useEffect(() => {
    if (ws) inWorkspace(ws.id, { name: ws.name, plan: plan?.plan });
  }, [ws, plan?.plan]);
  const needsRoom = Boolean(ws && (adding || brands?.length === 0));
  useEffect(() => {
    if (!ws || !needsRoom) return;
    let live = true;
    getUsage(sb, ws.id)
      .then((u) => live && setPromptRoom(Math.max(0, u.promptLimit - u.prompts)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sb, ws, needsRoom]);
  const canEdit = atLeast(ws?.role, "editor");
  // Onboarding lives at /onboarding. Leaving it puts the page's own address back.
  const onboarding = Boolean(canEdit && brands && (adding || !brands.length));
  useEffect(() => {
    if (!brands) return;
    if (onboarding && !onOnboarding()) window.history.pushState(null, "", ONBOARDING + window.location.search);
    else if (!onboarding && onOnboarding()) window.history.replaceState(null, "", SLUGS[page] + window.location.search);
  }, [onboarding, brands, page]);
  const loadPlan = useCallback(() => {
    if (ws) getPlanUsage(sb, ws.id).then(setPlan).catch(() => setPlan(null));
  }, [sb, ws]);
  useEffect(() => {
    // Tasks get spent all over the app, so read the plan again on each page change.
    loadPlan();
  }, [loadPlan, page]);

  // Load brands whenever the workspace changes.
  useEffect(() => {
    if (!ws) return;
    writeLocal(`arrowsterr.ws.${userId}`, ws.id);
    let live = true;
    listBrands(sb, ws.id)
      .then((list) => {
        if (!live) return;
        setBrands(list);
        const pending = readLocal(PENDING_BRAND);
        writeLocal(PENDING_BRAND, null);
        const saved = readLocal(`arrowsterr.brand.${ws.id}`);
        // A link from another tab (a draft opened in a new tab) names its brand.
        const linked = new URLSearchParams(window.location.search).get("brand");
        setActiveId((id) => [linked, pending, id, saved].find((x) => x && list.some((b) => b.id === x)) ?? list[0]?.id ?? null);
      })
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [sb, ws, userId]);

  const active = brands?.find((b) => b.id === activeId);
  // Every setup page's picture carries this brand's logo, name and site; before the first brand, the workspace's.
  useShowBrand(active?.name ?? ws?.name ?? "", active?.domain ?? "", active?.logo ?? ws?.avatar ?? "");
  // AI Shopping shows for brands that sell products (docs/ai-shopping-plan.md, section 3.1). Read on its own, so the
  // brand list still loads before supabase/079_ai_shopping.sql has run.
  const [shopping, setShopping] = useState<Record<string, boolean>>({});
  const shopKey = isSettings(page) || page === "shopping" ? page : "other";
  useEffect(() => {
    if (!ws) return;
    let live = true;
    sb.from("brands")
      .select("id, shop_mode, shop_on")
      .eq("workspace_id", ws.id)
      .then(({ data, error }) => {
        if (!live || error) return;
        setShopping(Object.fromEntries((data ?? []).map((b) => [b.id as string, shopOn(b.shop_mode as ShopMode, b.shop_on as boolean)])));
      });
    return () => {
      live = false;
    };
  }, [sb, ws, brands, shopKey]);
  const hidePages: Page[] = active && shopping[active.id] ? [] : ["shopping"];
  // Load the brand's website and its content plans in the background, so research pages open at once.
  useEffect(() => {
    if (!active) return;
    let live = true;
    siteForBrand(sb, active, canEdit)
      .then(async (site) => {
        if (!live || !site) return;
        primeStash(`site:${active.id}`, site);
        primeStash(`agentic:${site.id}:runs`, await listKeywordRuns(sb, site.id));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sb, active, canEdit]);
  useEffect(() => {
    if (ws && activeId) writeLocal(`arrowsterr.brand.${ws.id}`, activeId);
  }, [ws, activeId]);
  // What the Content plan has open belongs to one brand, so another brand's plan opens closed. A link's first load keeps it.
  const shownBrand = useRef<string | null>(null);
  useEffect(() => {
    if (!activeId || activeId === shownBrand.current) return;
    const switched = shownBrand.current !== null;
    shownBrand.current = activeId;
    // A link's brand leaves the address once another is on screen, or a reload would go back to it.
    const params = new URLSearchParams(window.location.search);
    if (switched && params.has("brand") && params.get("brand") !== activeId) {
      params.delete("brand");
      window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
    }
    const { pathname, search } = window.location;
    if (!switched || page !== "plan" || planClosed(search) === search) return;
    window.history.replaceState(null, "", pathname + planClosed(search));
    // While a brand is added the address is onboarding's, and the plan isn't on screen to hear it.
    if (pathname === SLUGS.plan) window.dispatchEvent(new PopStateEvent("popstate"));
  }, [activeId, page]);

  /** Show the brand a link's piece belongs to, and keep the piece open. False when it isn't in this workspace. */
  function openLinkedBrand(id: string): boolean {
    if (!brands?.some((b) => b.id === id)) return false;
    shownBrand.current = id;
    setActiveId(id);
    return true;
  }

  // Load a brand's run history: the chosen timeframe and the one before it, for the change numbers.
  // A longer timeframe loads more; a shorter one keeps what is already loaded.
  const loaded = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!active) return;
    const want = Math.min(plan?.limits.historyDays ?? 400, 400, Math.max(14, days * 2));
    if (runs[active.id] && (loaded.current[active.id] ?? 0) >= want) return;
    loaded.current[active.id] = want;
    listRuns(sb, active.id, want)
      .then((list) => setRuns((r) => ({ ...r, [active.id]: list })))
      .catch((e) => setError(errorText(e)));
  }, [sb, active, runs, days, plan]);

  // Free checks only the AIs its plan names (ChatGPT and AI Overviews).
  const usable = engines && plan?.limits.engines ? engines.filter((e) => plan.limits.engines!.includes(e)) : engines;

  async function runBrand(brand: Brand) {
    if (!usable?.length || running || !ws) return;
    // Prompts past the plan (after a downgrade, or on Free) are not checked.
    const room = plan ? (promptAllowance(brands?.some((b) => b.id === brand.id) ? brands : [...(brands ?? []), brand], plan.limits).get(brand.id) ?? brand.prompts.length) : brand.prompts.length;
    if (room <= 0) return;
    setRunning(brand.id);
    setError("");
    setProgress({ done: 0, total: usable.length * brand.prompts.length });
    const past = runs[brand.id] ?? [];
    let runId: string | null = null;
    let saving = Promise.resolve();
    try {
      runId = await startSavedRun(sb, ws.id, brand.id, userId, { at: new Date().toISOString(), engines: usable, chats: [] });
    } catch (e) {
      setError(`Could not save this run: ${errorText(e)}`);
    }
    const finished = await runAll({ ...brand, prompts: brand.prompts.slice(0, room) }, usable, { workspaceId: ws.id, token }, (run, done, total) => {
      setRuns((r) => ({ ...r, [brand.id]: [...past, { ...run, id: runId ?? "live" }] }));
      setProgress({ done, total });
      // Save every 5 chats so a closed tab keeps most of the run.
      if (runId && done % 5 === 0) saving = saving.then(() => saveRunChats(sb, runId!, run.chats)).catch(() => {});
    });
    await saving;
    if (runId) {
      try {
        await saveRunChats(sb, runId, finished.chats);
        await saveAnswers(sb, answerRows(finished.chats, { workspace_id: ws.id, brand_id: brand.id, run_id: runId, at: finished.at }));
      } catch (e) {
        setError(`Could not save this run: ${errorText(e)}`);
      }
    }
    const { limited, ...done } = finished;
    if (limited) setError("Daily limit reached. This workspace used all its AI answers for today, so the run stopped early. It resets at midnight UTC.");
    setRuns((r) => ({ ...r, [brand.id]: [...past, { ...done, id: runId ?? "unsaved" }] }));
    setRunning(null);
  }

  async function onboard(s: NewBrand) {
    if (!ws) return;
    const brand = await addBrand(sb, { ...s, workspace_id: ws.id });
    setBrands((list) => [...(list ?? []), brand]);
    setRuns((r) => ({ ...r, [brand.id]: [] }));
    setActiveId(brand.id);
    // Stay on onboarding for its finish screen. Leaving it opens the brand's first page.
    setAdding(true);
    // Fill Brand Guidelines and Voice now, before the first check uses the day's AI answers.
    // A failure is fine: the writer runs the same setup again the first time it needs it.
    // Knowledge gets its first pages from what the research just learned. The Knowledge page can fill them in later too.
    const send = {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
      body: JSON.stringify({ workspaceId: ws.id, brandId: brand.id }),
    };
    await Promise.all(["/api/brand-setup", "/api/knowledge-fill"].map((path) => fetch(path, send).catch(() => {})));
    // The first check runs right away. After that the daily job keeps it fresh.
    void runBrand(brand);
    // Make the brand's site now. The Content plan waits until someone clicks Build.
    void siteForBrand(sb, brand, true).catch(() => {});
    return brand.id;
  }

  async function update(brand: Brand) {
    const before = brands?.find((b) => b.id === brand.id);
    // Ctrl + Z puts the brand back; Ctrl + Shift + Z makes the change again.
    if (before) recordUndo({ label: brandChange(before, brand), undo: () => update(before), redo: () => update(brand) });
    setBrands((list) => list?.map((b) => (b.id === brand.id ? brand : b)) ?? null);
    try {
      await saveBrand(sb, brand);
    } catch (e) {
      // Put the brand back the way it was, like when a limit blocks the change.
      if (before) setBrands((list) => list?.map((b) => (b.id === brand.id ? before : b)) ?? null);
      setError(`Could not save: ${errorText(e)}`);
    }
  }

  async function remove(id: string) {
    try {
      await deleteBrand(sb, id);
      const next = (brands ?? []).filter((b) => b.id !== id);
      setBrands(next);
      setActiveId(next[0]?.id ?? null);
    } catch (e) {
      setError(`Could not remove: ${errorText(e)}`);
    }
  }

  // Brands and runs saved in this browser before accounts existed.
  async function importLocal() {
    if (!ws) return;
    try {
      const old = JSON.parse(readLocal(LEGACY_BRANDS) || "[]") as { id: string; url: string; domain: string; name: string; logo: string; category?: string; prompts?: string[] }[];
      for (const b of old) {
        const saved = await addBrand(sb, {
          workspace_id: ws.id,
          url: b.url,
          domain: b.domain,
          name: b.name,
          logo: b.logo,
          category: b.category ?? "",
          prompts: b.prompts ?? [],
        });
        for (const run of loadRuns(b.id) as Run[]) {
          const id = await startSavedRun(sb, ws.id, saved.id, userId, run);
          await saveRunChats(sb, id, run.chats);
        }
      }
      writeLocal(LEGACY_BRANDS, null);
      setNotice(`Imported ${old.length} brands from this browser.`);
      setRuns({});
      setBrands(await listBrands(sb, ws.id));
    } catch (e) {
      setError(`Import failed: ${errorText(e)}`);
    }
  }
  const legacyCount = (() => {
    try {
      return (JSON.parse(readLocal(LEGACY_BRANDS) || "[]") as unknown[]).length;
    } catch {
      return 0;
    }
  })();

  if (!workspaces || !ws || brands === null) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        {error ? <ErrorNote error={error} onRetry={() => window.location.reload()} className="max-w-lg" /> : <Opening text={ws ? `Opening ${ws.name}` : "Opening your workspace"} />}
      </main>
    );
  }

  // The first check, model by model: answers in so far out of the prompts each one gets.
  const liveRun = running ? (runs[running] ?? []).at(-1) : undefined;
  const checking: Checking | null =
    running && usable?.length
      ? usable.map((e) => ({ engine: e, done: liveRun?.chats.filter((c) => c.engine === e).length ?? 0, total: Math.round(progress.total / usable.length) }))
      : null;

  const auth: RunAuth = { workspaceId: ws.id, token, brandId: active?.id ?? null };
  // What the plan includes of the monthly content plan and the writer, for the Content plan and research pages.
  const refresh = { paid: Boolean(plan && plan.plan !== "free" && plan.plan !== "trial"), onUpgrade: () => go("billing") };
  const writer = { open: !plan || plan.limits.writer === "full", onUpgrade: () => go("billing") };
  if (onboarding) {
    // A brand-new account first says who they are and names its workspace. Adding more brands later skips this.
    const meta = (session.user.user_metadata ?? {}) as { first_name?: string; last_name?: string; role?: string; full_name?: string; name?: string; company_size?: string; company_type?: string };
    const [gFirst = "", ...gLast] = String(meta.full_name ?? meta.name ?? "").trim().split(/\s+/);
    // Role, company size and company type are asked once per person, so accounts made before the question see it next time.
    const about = meta.role && meta.company_size && meta.company_type ? null : { role: meta.role ?? "", size: meta.company_size ?? "", type: meta.company_type ?? "" };
    const welcome: Welcome = {
      you: !brands.length && !meta.first_name ? { first: gFirst, last: gLast.join(" ") } : null,
      workspace: !brands.length && ws.role === "owner" && ws.name === firstWorkspaceName(email) ? guessCompany(email) : null,
      about,
    };
    return (
      <Onboarding
        auth={auth}
        welcome={welcome.you || welcome.workspace != null || welcome.about ? welcome : undefined}
        onWelcome={async (w) => {
          if (w.you) {
            const { error: e } = await sb.auth.updateUser({ data: { first_name: w.you.first, last_name: w.you.last, full_name: [w.you.first, w.you.last].filter(Boolean).join(" ") } });
            if (e) throw e;
          }
          if (w.about) {
            const { error: e } = await sb.auth.updateUser({ data: { role: w.about.role, company_size: w.about.size, company_type: w.about.type } });
            if (e) throw e;
          }
          if (w.workspace) {
            await renameWorkspace(sb, ws.id, w.workspace);
            await loadWorkspaces();
          }
        }}
        onDone={onboard}
        onExit={() => {
          setAdding(false);
          // A plan with SEO Research only lands on the Content plan; everyone else on Prompts.
          go(plan && !plan.open.visibility ? "plan" : "prompts");
        }}
        engines={engines ?? []}
        checkEvery={plan?.limits.checkEvery ?? 1}
        onCancel={brands.length ? () => setAdding(false) : undefined}
        importCount={!brands.length ? legacyCount : 0}
        onImport={importLocal}
        promptRoom={promptRoom}
        checking={checking}
        seo={Boolean(plan && !plan.open.visibility)}
        kit={!brands.length ? { role: meta.role ?? "", agencySite: workDomain(email) } : undefined}
      />
    );
  }

  // Filters from the top bar, applied to every results page.
  const brandRuns = active ? (runs[active.id] ?? []) : [];
  const allTopics = active ? topicsOf(active) : [];
  const topicList = topic === "All" ? allTopics : allTopics.filter((t) => t.name === topic);
  const topicPrompts = new Set(topicList.flatMap((t) => t.prompts));
  const runEngines = [...new Set(brandRuns.flatMap((r) => r.chats.map((c) => c.engine)))];
  const modelList = [...new Set([...(engines ?? []), ...runEngines])];
  const filter: Filter = (c) => (model === "All" || c.engine === model) && (topic === "All" || topicPrompts.has(c.prompt));
  const { current, previous } = splitPeriods(brandRuns, days);
  // Prompts past the plan's limits, after a downgrade. They stay, but daily checks skip them.
  const checked = active && plan ? (promptAllowance(brands, plan.limits).get(active.id) ?? active.prompts.length) : (active?.prompts.length ?? 0);
  const paused = new Set(active?.prompts.slice(checked) ?? []);
  const view: View | null = active
    ? { brand: active, current, previous, filter, topics: topicList, engines: model === "All" ? modelList : [model], days }
    : null;
  // A lifetime plan only moves on AppSumo, so it has no monthly plan to boost to.
  const boost = plan?.lifetime ? null : (limitHit?.boost ?? null);
  // The Skills, Automations and Email reports pages are lists, so chats started there carry no page.
  const zippieWhere = { brand: active?.name ?? null, page: isTraining(page) && page !== "knowledge" ? "" : pageTitle(page).label };

  const sections = NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.id === page || !hidePages.includes(i.id)) })).filter((g) => g.items.length);
  const filters = (
    <Filters
      days={days}
      onDays={setDays}
      topics={allTopics.map((t) => t.name)}
      topic={topic}
      onTopic={setTopic}
      models={modelList}
      model={model}
      onModel={setModel}
      running={running === active?.id}
      progress={progress}
      hasRuns={brandRuns.length > 0}
      weekly={plan?.limits.checkEvery === 7}
    />
  );
  const shell: ShellProps = {
    sb,
    email,
    workspaces,
    ws,
    brandLogo: brands?.[0]?.logo ?? null,
    page,
    plan,
    sections,
    onWorkspace: (id) => {
      if (id === ws.id) return;
      setWsId(id);
      setBrands(null);
      setTopic("All");
      go("prompts");
    },
    onNewWorkspace: async (name) => {
      const id = await createWorkspace(sb, name);
      await loadWorkspaces();
      setWsId(id);
      setBrands(null);
    },
    onPage: (p) => {
      setFocus(null);
      setFocusTopic(null);
      go(p);
    },
  };

  return (
    <ZippieProvider key={ws.id} auth={auth} canEdit={canEdit} where={zippieWhere} brandId={active?.id ?? null} brands={(brands ?? []).map((b) => ({ id: b.id, name: b.name }))} onBrand={setActiveId} onZippiePage={page === "zippie"}>
    <div className="aw-shell">
      <UndoKeys />
      {navHidden ? <Rail {...shell} /> : <Sidebar {...shell} />}
      <PhoneBar {...shell} />
      <div className="aw-work">
        <TopBar
          title={pageTitle(page)}
          workspace={ws.name}
          brands={brands}
          active={active}
          canEdit={canEdit}
          onSwitch={(id) => {
            setActiveId(id);
            setTopic("All");
          }}
          onAdd={() => setAdding(true)}
          onRemove={async (b) => {
            if (await askConfirm({ title: `Stop tracking ${b.name}?`, text: "This deletes its results, its Content plan with every outline and article, its voice and guidelines, its Knowledge, chats and automations, and its publishing sites. Articles already on your site stay there. You can't undo this.", action: "Stop tracking", danger: true, about: { icon: "trend", kind: "Brand", name: b.name } })) remove(b.id);
          }}
          sidebar={{ hidden: navHidden, onToggle: toggleNav }}
          trial={plan && (plan.plan === "trial" || plan.status !== "active") ? { label: trialLabel(plan), onOpen: () => go("billing") } : undefined}
          share={
            active && view && canEdit && SHARE_OF[page] ? (
              <ShareButton
                key={`${page}-${active.id}`}
                auth={auth}
                brandId={active.id}
                title={PDF_PAGES.find((p) => p.id === SHARE_OF[page])!.title}
                secure={plan ? reportLimits(plan.plan).secure : false}
                snapshot={async () =>
                  SHARE_OF[page] === "prompts"
                    ? promptsSnapshot(view, await latestAnswersFor(sb, active.id, view.topics.flatMap((t) => t.prompts), answersSince(view)))
                    : competitorsSnapshot(view, plan?.limits.competitors)
                }
              />
            ) : undefined
          }
          download={
            active && PDF_OF[page] ? (
              <DownloadPdf
                sb={sb}
                auth={auth}
                page={PDF_OF[page]!}
                brand={{ id: active.id, name: active.name }}
                target={() => {
                  const p = PDF_OF[page]!;
                  if (p === "keywords" || p === "domain" || p === "gap") return researchTarget(p, active.id, days);
                  const line = [`Last ${days} days`, topic !== "All" ? topic : "", model !== "All" ? model : ""].filter(Boolean).join(" · ");
                  return { params: { days, topic, model }, title: PDF_PAGES.find((x) => x.id === p)!.title, line };
                }}
                whiteLabel={plan?.limits.reports === "whitelabel"}
                onBrandKit={() => go("brandkit")}
              />
            ) : page === "traffic" ? (
              // Analytics puts its Export menu here (analytics/Report.tsx, HeadTools).
              <span id="aw-head-tools" className="flex items-center gap-2" />
            ) : NO_PDF.includes(page) || isZippie(page) || isSettings(page) ? null : undefined
          }
          ask={page !== "zippie"}
        />
        <div className="aw-desk">
        {isSettings(page) ? <SettingsPages tab={page} onTab={go} /> : null}
        <div className="aw-stack">
        <main className={`aw-page-body ${isZippie(page) ? "aw-page-body--flush" : ""}`}>
          <ErrorBoundary key={page}>
          {limitHit || (plan && plan.status === "read_only" && page !== "billing") ? (
            <div className="aw-callout aw-callout--warn aw-notice flex flex-wrap items-center justify-between gap-3">
              <span>{limitHit?.error ? errorText(limitHit.error) : (plan?.plan === "trial" ? "Your free trial has ended. Pick a plan to keep going. Your data is safe." : "This workspace is read-only. Pick a plan to keep going. Your data is safe.")}</span>
              <span className="flex items-center gap-3">
                {limitHit?.packs ? (
                  <Button
                    variant="primary" size="sm"
                    onClick={() => {
                      setLimitHit(null);
                      go("billing");
                    }}
                  >
                    Buy tasks
                  </Button>
                ) : null}
                {boost && plan?.firstCharge && atLeast(ws.role, "admin") ? <span>You won&apos;t be charged until {new Date(plan.firstCharge).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.</span> : null}
                {boost && atLeast(ws.role, "admin") ? (
                  <Button
                    variant="primary" size="sm"
                    disabled={boosting}
                    onClick={async () => {
                      setBoosting(true);
                      try {
                        const done = await choosePlan(auth, boost, plan?.interval ?? "month");
                        if (done) {
                          setNotice(done);
                          setLimitHit(null);
                          loadPlan();
                        }
                      } catch (e) {
                        setError(errorText(e));
                      } finally {
                        setBoosting(false);
                      }
                    }}
                  >
                    {boosting ? "Opening..." : `Boost to ${PLANS[boost].name}`}
                  </Button>
                ) : (
                  <Button
                    variant="primary" size="sm"
                    onClick={() => {
                      setLimitHit(null);
                      go("billing");
                    }}
                  >
                    {limitHit ? "See plans" : "Pick a plan"}
                  </Button>
                )}
                {limitHit ? (
                  <button type="button" className="aw-text-link" onClick={() => setLimitHit(null)}>
                    Close
                  </button>
                ) : null}
              </span>
            </div>
          ) : null}
          {notice ? (
            <div className="aw-callout aw-notice flex items-center justify-between gap-4">
              {notice}
              <button type="button" className="aw-text-link" onClick={() => setNotice("")}>
                Close
              </button>
            </div>
          ) : null}
          <ErrorNote error={error} onClose={() => setError("")} className="aw-notice" />
          {isTraining(page) ? <ZippieTraining tab={page} onTab={go} /> : null}
          {isZippie(page) ? (
            page === "skills" ? (
              <SkillsPage />
            ) : page === "knowledge" ? (
              <KnowledgePage key={active?.id} site={active?.domain ?? ""} />
            ) : page === "automations" ? (
              <AutomationsPage
                onChat={() => go("zippie")}
                brands={brands.map((b) => ({ id: b.id, name: b.name, domain: b.domain, logo: b.logo }))}
              />
            ) : page === "emails" ? (
              <SchedulesTab
                key={ws.id}
                sb={sb}
                auth={auth}
                brands={brands.map((b) => ({ id: b.id, name: b.name, domain: b.domain, logo: b.logo }))}
                activeId={active?.id ?? null}
                canEdit={canEdit}
                limits={plan ? reportLimits(plan.plan) : null}
                historyDays={plan?.limits.historyDays ?? 30}
                onUpgrade={() => go("billing")}
              />
            ) : (
              <ZippieHome
                nudge
                hello={greeting()}
                intro={`Ask Zippie anything about ${active?.domain || "your site"}. Zippie does the work and shows you what changed.`}
              />
            )
          ) : isSettings(page) ? (
            <SettingsPage tab={page}>
              {page === "billing" ? (
                <BillingPage key={ws.id} sb={sb} ws={ws} auth={auth} onPlan={loadPlan} />
              ) : page === "profile" ? (
                <ProfileSettings key={userId} sb={sb} user={session.user} />
              ) : page === "security" ? (
                <SecuritySettings key={userId} sb={sb} user={session.user} />
              ) : page === "notifications" ? (
                <NotificationSettings key={`${ws.id}-${userId}`} sb={sb} wsId={ws.id} wsName={ws.name} userId={userId} alertsOnPlan={Boolean(plan?.limits.alerts)} />
              ) : page === "access" ? (
                <AccessSettings key={ws.id} sb={sb} ws={ws} email={email} />
              ) : page === "ai" ? (
                <AiSettingsPage key={ws.id} sb={sb} ws={ws} />
              ) : page === "brandkit" ? (
                <BrandKitSettings
                  key={ws.id}
                  sb={sb}
                  auth={auth}
                  canEdit={canEdit}
                  website={brands?.[0]?.domain ?? workDomain(email)}
                  brands={(brands ?? []).map((b) => ({ id: b.id, name: b.name, domain: b.domain }))}
                  clientKits={plan?.limits.reports === "whitelabel"}
                  name={ws.name}
                />
              ) : page === "retention" ? (
                <RetentionSettings plan={plan} />
              ) : page === "exports" ? (
                <ExportsSettings
                  key={ws.id}
                  sb={sb}
                  ws={ws}
                  brands={brands ?? []}
                  activeId={active?.id ?? null}
                  onBrand={update}
                  files={<DownloadsTab sb={sb} auth={auth} brands={brands ?? []} canEdit={canEdit} />}
                  links={<LinksTab sb={sb} auth={auth} brands={brands ?? []} canEdit={canEdit} secure={plan ? reportLimits(plan.plan).secure : false} />}
                />
              ) : page === "jobs" ? (
                <JobsSettings key={ws.id} sb={sb} ws={ws} brands={brands ?? []} />
              ) : isBrandTab(page) ? (
                <BrandSettings
                  key={ws.id}
                  sb={sb}
                  tab={page}
                  auth={auth}
                  brand={active ?? null}
                  brands={(brands ?? []).map((b) => ({ id: b.id, name: b.name, domain: b.domain, logo: b.logo }))}
                  canEdit={canEdit}
                  isAdmin={atLeast(ws.role, "admin")}
                  onBrand={setActiveId}
                />
              ) : (
                <MembersPage
                  key={`${ws.id}-${page}`}
                  sb={sb}
                  ws={ws}
                  brandLogo={brands?.[0]?.logo ?? null}
                  userId={userId}
                  onChanged={loadWorkspaces}
                  auth={auth}
                  section={page === "settings" ? "workspace" : page}
                />
              )}
              {page === "settings" ? <TimezoneSetting key={`tz-${ws.id}`} sb={sb} ws={ws} /> : null}
            </SettingsPage>
          ) : !view ? (
            <EmptyScreen figure="flags" title="No brands yet">
              Ask an editor or admin to add your first brand.
            </EmptyScreen>
          ) : plan && trackOf(page) && !plan.open[trackOf(page)!] ? (
            <Glimpse
              track={trackOf(page)!}
              plan={plan.plan}
              interval={plan.interval ?? "month"}
              admin={atLeast(ws.role, "admin")}
              busy={boosting}
              onBoost={async () => {
                setBoosting(true);
                try {
                  const done = await choosePlan(auth, addPlanFor(plan.plan), plan.interval ?? "month");
                  if (done) {
                    setNotice(done);
                    loadPlan();
                  }
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBoosting(false);
                }
              }}
              onPlans={() => go("billing")}
            />
          ) : page === "publishing" ? (
            <div className="flex flex-col gap-6">
              <PageHead
                title="Publishing sites"
                back={
                  <button type="button" className="flex items-center gap-1 self-start text-ui text-muted hover:text-ink" onClick={() => go("plan")}>
                    <PlanIcon name="back" />
                    Content plan
                  </button>
                }
              />
              <CmsSettings key={view.brand.id} auth={auth} isAdmin={atLeast(ws.role, "admin")} brand={{ id: view.brand.id, name: view.brand.name }} brands={(brands ?? []).map((b) => ({ id: b.id, name: b.name }))} />
            </div>
          ) : page === "plan" ? (
            <PlanPage key={view.brand.id} onSites={() => go("publishing")} view={view} auth={auth} canEdit={canEdit} refresh={refresh} writer={writer} onBrand={openLinkedBrand} />
          ) : RESEARCH.includes(page) ? (
            <ResearchPage key={view.brand.id} sb={sb} auth={auth} view={view} canEdit={canEdit} tool={page as Tool} onTool={(t) => go(t)} seoStart={seoStart}
              onSeoStarted={() => setSeoStart(null)}
              onSeo={(target, scope) => {
                setSeoStart({ target, scope });
                go("domain");
              }}
            />
          ) : page === "competitors" ? (
            <CompetitorsPage
              key={`${view.brand.id}-${focus ?? ""}`}
              filters={filters}
              view={view}
              auth={canEdit ? auth : null}
              initial={focus}
              limit={plan?.limits.competitors}
              onTopic={(t) => {
                setFocusTopic(t);
                go("prompts");
              }}
            />
          ) : page === "sources" ? (
            <SourcesPage
              key={view.brand.id}
              filters={filters}
              view={view}
              onSeo={(target, scope) => {
                setSeoStart({ target, scope });
                go("domain");
              }}
            />
          ) : page === "visitors" ? (
            <VisitorsPage key={view.brand.id} view={view} auth={auth} canEdit={canEdit} />
          ) : page === "shopping" ? (
            <ShoppingPage key={view.brand.id} auth={auth} brand={{ id: view.brand.id, name: view.brand.name, domain: view.brand.domain }} canEdit={canEdit} onPublishing={() => go("publishing")} />
          ) : page === "traffic" ? (
            <AnalyticsPage key={view.brand.id} view={view} auth={auth} sb={sb} canEdit={canEdit} />
          ) : (
            <PromptsPage
              key={`${view.brand.id}-${focusTopic ?? ""}`}
              filters={filters}
              sb={sb}
              auth={auth}
              view={view}
              focusTopic={focusTopic}
              paused={paused}
              checking={running === view.brand.id ? checking : null}
              readOnly={!canEdit}
              onChange={update}
              onCompetitor={(name) => {
                setFocus(name);
                go("competitors");
              }}
            />
          )}
          </ErrorBoundary>
        </main>
        {page !== "zippie" ? (
          <ErrorBoundary>
            <ZippieDock />
          </ErrorBoundary>
        ) : null}
        </div>
        </div>
      </div>
      <ErrorBoundary>
        <ZippiePanel onOpenFull={() => go("zippie")} />
        <KnowledgePanel />
      </ErrorBoundary>
    </div>
    </ZippieProvider>
  );
}

/** Home's hello, by the time of day where the person is. */
function greeting(hour = new Date().getHours()) {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

// ─────────────────────────────── sidebar ───────────────────────────────

const ROLE_LABEL = { owner: "Owner", admin: "Admin", editor: "Editor", viewer: "Viewer" } as const;

/** Line icons for the page menu, drawn on a 24 × 24 grid. */

/** The toolset a page belongs to. Starter opens one of them. */
const trackOf = (page: Page): Track | null =>
  ["traffic", "visitors", "prompts", "competitors", "sources", "shopping"].includes(page) ? "visibility" : ["keywords", "domain", "backlinks", "gap", "plan"].includes(page) ? "seo" : null;

/** The big modules of the app. Each opens to its own pages. */
const NAV: { group: string; icon: string; items: { id: Page; label: string; icon: string; also?: Page[] }[] }[] = [
  {
    group: "Visibility",
    icon: "radar",
    items: [
      { id: "prompts", label: "Prompts", icon: "prompts" },
      { id: "traffic", label: "Analytics", icon: "trend" },
      { id: "competitors", label: "Competitors", icon: "competitors" },
      { id: "sources", label: "Sources", icon: "sources" },
      { id: "shopping", label: "AI Shopping", icon: "bag" },
      { id: "visitors", label: "Visitor Identification", icon: "eye" },
    ],
  },
  {
    group: "Content",
    icon: "pen",
    items: [
      { id: "keywords", label: "Research", icon: "search", also: ["domain", "backlinks", "gap"] },
      { id: "plan", label: "Content plan", icon: "board", also: ["publishing"] },
    ],
  },
];
type Section = (typeof NAV)[number];
const inSection = (g: Section, page: Page) => g.items.some((i) => i.id === page || Boolean(i.also?.includes(page)));

const TRAINING: Section = { group: "Chat", icon: "zippie", items: TRAINING_TABS };
const SETTINGS_ITEM: Section["items"][number] = { id: "settings", label: "Settings", icon: "gear", also: SETTINGS_TABS.map((t) => t.id) };

/** What the sidebar, the rail and the phone bar all read. */
type ShellProps = {
  sb: SupabaseClient;
  email: string;
  workspaces: Workspace[];
  ws: Workspace;
  brandLogo: string | null;
  page: Page;
  plan: PlanUsage | null;
  /** The app's sections, with the pages this brand can't use left out. */
  sections: Section[];
  onWorkspace: (id: string) => void;
  onNewWorkspace: (name: string) => Promise<void>;
  onPage: (p: Page) => void;
};

const trialLabel = (plan: PlanUsage) => (plan.status === "past_due" ? "Payment failed" : plan.trialLeft ? `${plan.trialLeft} days of trial left` : "Pick a plan");

/** Tasks used and left this month, in words and as a share. */
function tasksOf(plan: PlanUsage | null) {
  const tasks = plan?.allowances.find((a) => a.metric === "tasks");
  if (!plan || !tasks || tasks.limit <= 0) return null;
  const left = Math.max(0, tasks.limit - tasks.used);
  const reset = new Date(plan.resetsAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const packs = plan.credits ? `, plus ${plan.credits.toLocaleString("en-US")} in packs` : "";
  return {
    left,
    used: Math.min(1, tasks.used / tasks.limit),
    low: left / tasks.limit < 0.1,
    line: `${left.toLocaleString("en-US")} of ${tasks.limit.toLocaleString("en-US")} tasks left${packs}. Resets ${reset}.`,
  };
}

const RING_R = 12;
/** Tasks left this month: a ring that fills as they're used. Opens Plans & billing. `wide`: as a row in the sidebar. */
function TasksRing({ plan, onOpen, wide = false }: { plan: PlanUsage | null; onOpen: () => void; wide?: boolean }) {
  const t = tasksOf(plan);
  if (!t) return null;
  const round = 2 * Math.PI * RING_R;
  return (
    <button type="button" onClick={onOpen} className={wide ? "aw-nav-link" : "aw-rail__item"} title={t.line} aria-label={`${t.line} See Plans & billing`}>
      <svg className={`aw-ring ${t.low ? "is-low" : ""}`} viewBox="0 0 30 30" width={wide ? 18 : 30} height={wide ? 18 : 30} aria-hidden="true">
        <circle cx="15" cy="15" r={RING_R} />
        <circle cx="15" cy="15" r={RING_R} strokeDasharray={round} strokeDashoffset={round * (1 - t.used)} />
      </svg>
      {t.left.toLocaleString("en-US", { notation: "compact" })} {wide ? "tasks left" : "left"}
    </button>
  );
}

/** Arrowsterr's mark in its blue tile. Opens Zippie, the app's home. */
function MarkTile({ onHome }: { onHome: () => void }) {
  return (
    <button type="button" onClick={onHome} className="aw-rail__mark" aria-label="Arrowsterr home" title="Home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/arrowsterr-mark-white.svg" alt="" width={20} height={22} />
    </button>
  );
}

/** Every workspace, a new one, and signing out, behind the workspace's picture, or its name in the sidebar (`wide`). */
function WorkspaceMenu({ sb, email, workspaces, ws, brandLogo, onWorkspace, onNewWorkspace, wide = false }: ShellProps & { wide?: boolean }) {
  const menu = useAnchoredPop();
  useEffect(() => resumeSupportChat({ email }), [email]);
  return (
    <>
      <button
        type="button"
        className={wide ? "aw-nav-link min-w-0 flex-1" : "aw-rail__item"}
        title={ws.name}
        aria-label={`Workspace: ${ws.name}`}
        aria-expanded={Boolean(menu.anchor)}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          menu.toggle(e.currentTarget);
        }}
      >
        {wide ? (
          <>
            <span className="min-w-0 truncate font-medium text-ink">{ws.name}</span>
            <Chevron size={12} />
          </>
        ) : (
          <WorkspaceAvatar ws={ws} brandLogo={brandLogo} size={30} />
        )}
      </button>
      {menu.anchor ? (
        <Pop anchor={menu.anchor} onClose={menu.close} width={256} label="Workspaces">
          <div className="aw-pop__group truncate" title={email}>
            {email}
          </div>
          {workspaces.map((w) => (
            <button
              key={w.id}
              type="button"
              className={`aw-pop__item ${w.id === ws.id ? "is-on" : ""}`}
              aria-current={w.id === ws.id ? "true" : undefined}
              onClick={() => {
                onWorkspace(w.id);
                menu.close();
              }}
            >
              <span className="min-w-0 flex-1 truncate">{w.name}</span>
              <span className="text-note font-normal text-muted">{ROLE_LABEL[w.role]}</span>
            </button>
          ))}
          <div className="my-1 h-px shrink-0 bg-rule-faint" />
          <button
            type="button"
            className="aw-pop__item"
            onClick={async () => {
              menu.close();
              const name = await askText({ title: "New workspace", action: "Create", placeholder: "Workspace name", about: { icon: "briefcase", kind: "Workspace" } });
              if (name) await onNewWorkspace(name);
            }}
          >
            <NavIcon name="plus" />
            New workspace
          </button>
          <button
            type="button"
            className="aw-pop__item"
            onClick={() => {
              menu.close();
              void openSupportChat({ email });
            }}
          >
            <NavIcon name="chat" />
            Chat with us
          </button>
          <button
            type="button"
            className="aw-pop__item"
            onClick={() => {
              clearStash();
              resetAnalytics();
              sb.auth.signOut();
            }}
          >
            Sign out
          </button>
        </Pop>
      ) : null}
    </>
  );
}

/** A section's icon. Chat has Zippie himself; the section's name says the rest. */
function SectionIcon({ name }: { name: string }) {
  if (name !== "zippie") return <NavIcon name={name} />;
  return (
    <span className="contents" aria-hidden="true">
      <Zippie size={16} className="aw-nav__icon" />
    </span>
  );
}

/** How long the pointer rests on a section before its pages show, and how long they wait once it has left. */
const HOVER_IN_MS = 90;
const HOVER_OUT_MS = 220;

/**
 * A section in the sidebar (or the rail) and the pages under it. They show beside its name when you point at it. A press,
 * or Enter or the right arrow on the keyboard, opens them too and keeps them open.
 */
function SectionMenu({ section, page, pro = false, rail = false, onPage }: { section: Section; page: Page; pro?: boolean; rail?: boolean; onPage: (p: Page) => void }) {
  const [menu, setMenu] = useState<{ anchor: DOMRect; held: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const soon = (f: () => void, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(f, ms);
  };
  const close = useCallback(() => setMenu(null), []);
  const leave = () => soon(() => setMenu((m) => (m?.held ? m : null)), HOVER_OUT_MS);
  // A press outside the pages closes them before the button hears its click, so the press itself remembers they were open.
  const wasHeld = useRef(false);
  const hold = (el: HTMLElement) => {
    clearTimeout(timer.current);
    closeAllPops();
    setMenu(wasHeld.current ? null : { anchor: el.getBoundingClientRect(), held: true });
    wasHeld.current = false;
  };
  const on = inSection(section, page);
  return (
    <>
      <button
        type="button"
        aria-current={on ? "page" : undefined}
        aria-expanded={Boolean(menu)}
        className={rail ? `aw-rail__item ${on ? "is-on" : ""}` : `aw-nav-link ${on ? "is-on" : ""} ${menu ? "is-open" : ""}`}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return;
          if (menu) return clearTimeout(timer.current);
          const el = e.currentTarget;
          // Another section's pages may still be open, held by a press or on their way out.
          soon(() => {
            closeAllPops();
            setMenu({ anchor: el.getBoundingClientRect(), held: false });
          }, HOVER_IN_MS);
        }}
        onPointerLeave={leave}
        onPointerDown={() => {
          wasHeld.current = Boolean(menu?.held);
        }}
        onClick={(e) => hold(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" || menu?.held) return;
          e.preventDefault();
          hold(e.currentTarget);
        }}
      >
        {rail ? (
          <>
            <span className="aw-rail__tile">
              <SectionIcon name={section.icon} />
            </span>
            {section.group}
          </>
        ) : (
          <>
            <SectionIcon name={section.icon} />
            <span className="min-w-0 flex-1 truncate">{section.group}</span>
            {pro ? <Tag tone="brand">Pro</Tag> : null}
            <span className="aw-nav__caret">
              <Chevron size={12} />
            </span>
          </>
        )}
      </button>
      {menu ? (
        // Held or not makes a new one, so the keyboard moves in when a press takes over from pointing.
        <Pop key={String(menu.held)} anchor={menu.anchor} onClose={close} width={208} label={`${section.group} pages`} align="side" quiet={!menu.held} onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={leave}>
          {section.items.map((i) => (
            <PageLink
              key={i.id}
              item={i}
              page={page}
              onPage={(p) => {
                clearTimeout(timer.current);
                close();
                onPage(p);
              }}
            />
          ))}
        </Pop>
      ) : null}
    </>
  );
}

/** A section in the sidebar or the rail. One with a single page is a plain link under the section's own name. */
function SectionItem({ g, p, rail = false }: { g: Section; p: ShellProps; rail?: boolean }) {
  const track = trackOf(g.items[0].id);
  const pro = Boolean(p.plan && track && !p.plan.open[track]);
  if (g.items.length > 1) return <SectionMenu section={g} page={p.page} pro={pro} rail={rail} onPage={p.onPage} />;
  return rail ? <RailItem icon={g.icon} label={g.group} on={inSection(g, p.page)} onOpen={() => p.onPage(g.items[0].id)} /> : <PageLink item={{ ...g.items[0], label: g.group, icon: g.icon }} page={p.page} onPage={p.onPage} />;
}

function RailItem({ icon, label, on, onOpen }: { icon: string; label: string; on: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-current={on ? "page" : undefined} className={`aw-rail__item ${on ? "is-on" : ""}`}>
      <span className="aw-rail__tile">
        <NavIcon name={icon} />
      </span>
      {label}
    </button>
  );
}

/** The sidebar, folded: the mark, New chat, Chat, the app's sections and the chats, then the inbox, settings, tasks and workspace. */
function Rail(p: ShellProps) {
  const z = useZippie();
  const home = () => p.onPage("zippie");
  return (
    <nav className="aw-rail print:hidden" aria-label="Sections">
      <MarkTile onHome={home} />
      <RailItem icon="plus" label="New chat" on={p.page === "zippie" && !z.threadId} onOpen={() => (z.newChat(), home())} />
      {[TRAINING, ...p.sections].map((g) => (
        <SectionItem key={g.group} g={g} p={p} rail />
      ))}
      <ChatsMenu rail onOpen={home} />
      <span className="flex-1" />
      <Inbox sb={p.sb} workspaceId={p.ws.id} onOpen={() => p.onPage("plan")} rail />
      <RailItem icon="gear" label="Settings" on={isSettings(p.page)} onOpen={() => p.onPage("settings")} />
      <MorePlans plan={p.plan} onOpen={() => p.onPage("billing")} />
      <TasksRing plan={p.plan} onOpen={() => p.onPage("billing")} />
      <WorkspaceMenu {...p} />
    </nav>
  );
}

/** The sidebar: the workspace, New chat, Chat, each section with its pages beside it, then the chats. Settings' pages have their own list beside it (SettingsPages). */
function Sidebar(p: ShellProps) {
  const [q, setQ] = useState("");
  const onChat = p.page === "zippie";
  const home = () => p.onPage("zippie");
  return (
    <nav className="aw-nav print:hidden" aria-label="Pages">
      <div className="aw-nav__head">
        <MarkTile onHome={home} />
        <WorkspaceMenu {...p} wide />
        <Inbox sb={p.sb} workspaceId={p.ws.id} onOpen={() => p.onPage("plan")} />
      </div>
      <div className="aw-nav__top">
        <NewChat on={onChat} q={q} onQ={setQ} onOpen={home} />
        {[TRAINING, ...p.sections].map((g) => (
          <SectionItem key={g.group} g={g} p={p} />
        ))}
      </div>
      <ChatsList on={onChat} q={q} onOpen={home} />
      <div className="aw-nav__foot">
        <PageLink item={SETTINGS_ITEM} page={p.page} onPage={p.onPage} />
        <MorePlans plan={p.plan} onOpen={() => p.onPage("billing")} wide />
        <TasksRing plan={p.plan} onOpen={() => p.onPage("billing")} wide />
      </div>
    </nav>
  );
}

/** A section on a phone: its name opens and closes the pages under it. */
function SectionTree({ section, page, onPage }: { section: Section; page: Page; onPage: (p: Page) => void }) {
  const on = inSection(section, page);
  const [open, setOpen] = useState(on);
  return (
    <div className="aw-side__group">
      {/* A closed section stays lit while one of its pages is on screen. */}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={`aw-nav-link ${on && !open ? "is-on" : ""}`}>
        <SectionIcon name={section.icon} />
        <span className="min-w-0 flex-1 truncate">{section.group}</span>
        <span className={`aw-nav__caret ${open ? "is-open" : ""}`}>
          <Chevron size={12} />
        </span>
      </button>
      {open ? (
        <div className="aw-nav__tree">
          {section.items.map((i) => (
            <PageLink key={i.id} item={i} page={page} onPage={onPage} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One page in a list of pages. */
function PageLink({ item, page, onPage }: { item: Section["items"][number]; page: Page; onPage: (p: Page) => void }) {
  const on = page === item.id || Boolean(item.also?.includes(page));
  return (
    <button type="button" onClick={() => onPage(item.id)} aria-current={on ? "page" : undefined} className={`aw-nav-link ${on ? "is-on" : ""}`}>
      <NavIcon name={item.icon} />
      {item.label}
    </button>
  );
}

/** On a phone the sidebar turns into one bar, with every page and chat behind its menu button. */
function PhoneBar(p: ShellProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const tasks = tasksOf(p.plan);
  const pick = (page: Page) => {
    setOpen(false);
    p.onPage(page);
  };
  return (
    <>
      <div className="aw-phone print:hidden">
        <MarkTile onHome={() => pick("zippie")} />
        <span className="min-w-0 flex-1 truncate font-medium text-ink">{p.ws.name}</span>
        <Inbox sb={p.sb} workspaceId={p.ws.id} onOpen={() => pick("plan")} />
        <IconButton label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
          <NavIcon name={open ? "x" : "lines"} />
        </IconButton>
      </div>
      {open ? (
        <nav className="aw-phone__menu" aria-label="Pages">
          <NewChat on={p.page === "zippie"} q={q} onQ={setQ} onOpen={() => pick("zippie")} />
          {[TRAINING, ...p.sections].map((g) => (
            <SectionTree key={g.group} section={g} page={p.page} onPage={pick} />
          ))}
          <button type="button" onClick={() => pick("settings")} className={`aw-nav-link ${isSettings(p.page) ? "is-on" : ""}`}>
            <NavIcon name="gear" />
            Settings
          </button>
          <MorePlans plan={p.plan} onOpen={() => pick("billing")} wide />
          {tasks ? (
            <button type="button" onClick={() => pick("billing")} className="aw-nav-link">
              <NavIcon name="gauge" />
              {tasks.line}
            </button>
          ) : null}
          <ChatsList on={p.page === "zippie"} q={q} onOpen={() => pick("zippie")} />
        </nav>
      ) : null}
    </>
  );
}

// ─────────────────────────────── top bar ───────────────────────────────

const TIMEFRAMES = [7, 30, 60, 90];

/** Where a page sits in the sidebar, for the page header: "AI Visibility / Prompts". */
function pageTitle(page: Page): { group: string; label: string } {
  if (page === "zippie") return { group: "", label: "Zippie Chats" };
  if (isTraining(page)) return { group: TRAINING.group, label: TRAINING_TABS.find((t) => t.id === page)!.label };
  if (isSettings(page)) return { group: "Settings", label: page === "settings" ? "General" : (SETTINGS_TABS.find((t) => t.id === page)?.label ?? page) };
  for (const g of NAV) {
    const item = g.items.find((i) => i.id === page || i.also?.includes(page));
    if (item) return { group: g.group, label: item.label };
  }
  return { group: "", label: "" };
}

function PageTitle({ group, label }: { group: string; label: string }) {
  return (
    <div className="aw-page-title">
      {group && group !== label ? (
        <>
          <span className="aw-page-title__group max-sm:hidden">{group}</span>
          <span className="contents max-sm:hidden">
            <Slash />
          </span>
        </>
      ) : null}
      <span className="truncate">{label}</span>
    </div>
  );
}

const Slash = () => (
  <span className="aw-page-title__sep" aria-hidden="true">
    /
  </span>
);

/** The bar over every page: the brand, the section and the page, then what you can do with it. */
function TopBar(p: {
  title: { group: string; label: string };
  workspace: string;
  brands: Brand[];
  active: Brand | undefined;
  canEdit: boolean;
  onSwitch: (id: string) => void;
  onAdd: () => void;
  onRemove: (b: Brand) => void;
  /** Folds the sidebar to the slim rail for more room, and back. */
  sidebar: { hidden: boolean; onToggle: () => void };
  trial?: { label: string; onOpen: () => void };
  /** The page's own Download PDF. Pages without one yet print the screen; null shows none. */
  download?: React.ReactNode;
  /** Share on Prompts and Competitors, next to Download PDF. */
  share?: React.ReactNode;
  /** Ask Zippie at the end of the bar. The Writer is Zippie already. */
  ask: boolean;
}) {
  const settings = p.title.group === "Settings";
  return (
    <header className="aw-page-head print:hidden">
      <button
        type="button"
        onClick={p.sidebar.onToggle}
        className="aw-nav-toggle max-md:hidden"
        aria-pressed={!p.sidebar.hidden}
        aria-label={p.sidebar.hidden ? "Show the sidebar" : "Hide the sidebar"}
        title={`${p.sidebar.hidden ? "Show" : "Hide"} the sidebar (${NAV_KEY})`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
          <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
          <path d="M9.5 4.5v15" />
        </svg>
      </button>
      <div className="flex min-w-0 items-center gap-2">
        {settings ? <span className="truncate text-lead font-medium text-ink">{p.workspace}</span> : <BrandCrumb {...p} />}
        <Slash />
        <PageTitle {...p.title} />
      </div>
      <div className="aw-page-head__end">
        {p.trial ? (
          <button type="button" className="aw-chip aw-chip--btn aw-chip--brand" onClick={p.trial.onOpen}>
            {p.trial.label}
          </button>
        ) : null}
        {p.share}
        {p.download === undefined ? (
          <Button size="sm" onClick={() => window.print()} title="Download this page as a PDF">
            <NavIcon name="download" />
            <span className="max-md:sr-only">Download PDF</span>
          </Button>
        ) : (
          p.download
        )}
        {p.ask ? <AskZippie /> : null}
      </div>
    </header>
  );
}

/** The brand on screen, as the first crumb. It opens the list of brands. */
function BrandCrumb(p: { brands: Brand[]; active: Brand | undefined; canEdit: boolean; onSwitch: (id: string) => void; onAdd: () => void; onRemove: (b: Brand) => void }) {
  const menu = useAnchoredPop();
  return (
    <>
      <button
        type="button"
        className="aw-crumb"
        onClick={(e) => {
          e.stopPropagation();
          menu.toggle(e.currentTarget);
        }}
        onMouseDown={(e) => e.stopPropagation()}
        aria-expanded={Boolean(menu.anchor)}
      >
        {p.active ? <BrandLogo src={p.active.logo} name={p.active.name} size={18} /> : null}
        <span className="max-w-40 truncate">{p.active?.name ?? "Pick a brand"}</span>
        <Chevron size={12} />
      </button>
      {menu.anchor ? (
        <Pop anchor={menu.anchor} onClose={menu.close} width={280} label="Brands">
          {p.brands.map((b) => (
            <div key={b.id} className="flex items-center gap-1">
              <button
                type="button"
                className={`aw-pop__item min-w-0 flex-1 ${b.id === p.active?.id ? "is-on" : ""}`}
                aria-current={b.id === p.active?.id ? "true" : undefined}
                onClick={() => {
                  p.onSwitch(b.id);
                  menu.close();
                }}
              >
                <BrandLogo src={b.logo} name={b.name} size={18} />
                <span className="truncate">{b.name}</span>
                <span className="ml-auto truncate text-note font-normal text-muted">{b.domain}</span>
              </button>
              {p.canEdit ? (
                <IconButton
                  size="xs"
                  label={`Remove ${b.name}`}
                  onClick={() => {
                    menu.close();
                    p.onRemove(b);
                  }}
                >
                  <NavIcon name="x" />
                </IconButton>
              ) : null}
            </div>
          ))}
          {p.canEdit ? (
            <>
              <div className="my-1 h-px shrink-0 bg-rule-faint" />
              <button
                type="button"
                className="aw-pop__item"
                onClick={() => {
                  menu.close();
                  p.onAdd();
                }}
              >
                <NavIcon name="plus" />
                Add a brand
              </button>
            </>
          ) : null}
        </Pop>
      ) : null}
    </>
  );
}

/** Which results to show: the period, the topic and the model, over the results they change. */
function Filters(p: {
  days: number;
  onDays: (d: number) => void;
  topics: string[];
  topic: string;
  onTopic: (t: string) => void;
  models: string[];
  model: string;
  onModel: (m: string) => void;
  running: boolean;
  progress: { done: number; total: number };
  hasRuns: boolean;
  weekly: boolean;
}) {
  return (
    <div className="aw-filterbar print:hidden">
      <Dropdown label="Time period" value={p.days} onChange={p.onDays} className="aw-dropdown--bar" options={TIMEFRAMES.map((d) => ({ id: d, label: `Last ${d} days` }))} />
      <Dropdown label="Topic" value={p.topic} onChange={p.onTopic} className="aw-dropdown--bar max-w-56" options={[{ id: "All", label: "All topics" }, ...p.topics.map((t) => ({ id: t, label: t }))]} />
      <Dropdown label="Model" value={p.model} onChange={p.onModel} className="aw-dropdown--bar" options={[{ id: "All", label: "All models", icon: <NavIcon name="layers" /> }, ...p.models.map((m) => ({ id: m, label: m, icon: ENGINE_LOGOS[m] }))]} />
      <div className="aw-filterbar__end">
        {p.running ? (
          <>
            <span className="aw-label">First check running</span>
            <span className="aw-progress aw-progress--live w-32">
              <span className="aw-progress__fill" style={{ width: `${(p.progress.done / Math.max(p.progress.total, 1)) * 100}%` }} />
            </span>
            <span className="text-note text-muted tabular-nums">
              {p.progress.done}/{p.progress.total}
            </span>
          </>
        ) : (
          <span className="aw-live" title={p.weekly ? "Every prompt is checked once a week" : "The daily job checks every prompt on every model"}>
            {p.hasRuns ? `Updates ${p.weekly ? "weekly" : "daily"}` : `First results after the next ${p.weekly ? "weekly" : "daily"} check`}
          </span>
        )}
      </div>
    </div>
  );
}
