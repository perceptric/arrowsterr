"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { NavIcon } from "./NavIcon";
import { PageHead } from "./ui";

export type SettingsTab = "profile" | "security" | "notifications" | "settings" | "members" | "access" | "ai" | "brandkit" | "retention" | "integrations" | "billing" | "exports" | "jobs" | BrandTab;

/** Settings each brand has of its own (docs/content-v2.md, Per brand and per workspace). Brand's own page moved here. */
export type BrandTab = "style" | "voice" | "kit" | "guidelines" | "writing" | "google" | "shopsettings" | "alerts";
export const BRAND_TABS: { id: BrandTab; label: string; icon: string }[] = [
  { id: "style", label: "Writing style", icon: "lines" },
  { id: "voice", label: "Tone of voice", icon: "voice" },
  { id: "kit", label: "Brand Kit", icon: "palette" },
  { id: "guidelines", label: "Guidelines", icon: "book" },
  { id: "writing", label: "Writing", icon: "pen" },
  { id: "google", label: "Google Analytics", icon: "trend" },
  { id: "shopsettings", label: "AI Shopping", icon: "bag" },
  { id: "alerts", label: "Team chat and alerts", icon: "megaphone" },
];
export const isBrandTab = (t: string): t is BrandTab => BRAND_TABS.some((b) => b.id === t);

/** Settings pages, grouped the way the sidebar shows them: the person, the brand on screen, then the workspace. */
export const SETTINGS_GROUPS: {
  label: string;
  tabs: { id: SettingsTab; label: string; icon: string }[];
}[] = [
  {
    label: "Account",
    tabs: [
      { id: "profile", label: "Profile", icon: "user" },
      { id: "security", label: "Password and security", icon: "lock" },
      { id: "notifications", label: "Notifications", icon: "bell" },
    ],
  },
  { label: "Brand", tabs: BRAND_TABS },
  {
    label: "Workspace",
    tabs: [
      { id: "settings", label: "General", icon: "gear" },
      { id: "members", label: "Members", icon: "competitors" },
      { id: "access", label: "Identity and access", icon: "shield" },
      { id: "ai", label: "AI", icon: "bot" },
      { id: "brandkit", label: "Workspace Brand Kit", icon: "palette" },
      { id: "retention", label: "Data retention", icon: "archive" },
      { id: "integrations", label: "Integrations", icon: "plug" },
      { id: "billing", label: "Plans & billing", icon: "card" },
    ],
  },
  {
    label: "Jobs",
    tabs: [
      { id: "exports", label: "Imports and exports", icon: "swap" },
      { id: "jobs", label: "Background actions", icon: "clock" },
    ],
  },
];

export const SETTINGS_TABS = SETTINGS_GROUPS.flatMap((g) => g.tabs);

/** Settings' pages, in a list beside the page. On a phone they're a row of pills. */
export function SettingsPages({ tab, onTab }: { tab: SettingsTab; onTab: (t: SettingsTab) => void }) {
  // The open page stays in sight in the list.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);
  return (
    <nav ref={nav} className="aw-side aw-side--stay" aria-label="Settings">
      {SETTINGS_GROUPS.map((g) => (
        <div key={g.label} className="aw-side__group">
          <span className="aw-side__label">{g.label}</span>
          {g.tabs.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)} className={`aw-nav-link ${tab === t.id ? "is-on" : ""}`}>
              <NavIcon name={t.icon} />
              {t.label}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Pages with a wide table or a preview beside the settings. Every other page has the same right edge. */
const WIDE = new Set<SettingsTab>(["billing", "jobs", "brandkit", "kit"]);

/** One page of Settings: its name, then what it holds. */
export function SettingsPage({ tab, children }: { tab: SettingsTab; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHead title={SETTINGS_TABS.find((t) => t.id === tab)?.label ?? "Settings"} />
      <div className={`flex flex-col gap-6 ${WIDE.has(tab) ? "" : "max-w-3xl"}`}>{children}</div>
    </div>
  );
}
