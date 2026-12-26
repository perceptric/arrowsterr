"use client";

import { EmptyNote } from "./Figure";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import type { Brand } from "@/lib/db";
import { ALERT_POINTS } from "@/lib/integrationTypes";
import { useShowBrand } from "@/lib/shownBrand";
import type { RunAuth } from "@/lib/runner";
import { LockedNote } from "./Locked";
import { Dropdown } from "./Pickers";
import { ConnectChannel } from "./ConnectChannel";
import { Confirm } from "./Dialogs";
import { post } from "./research/shared";
import type { BrandTab } from "./SettingsPage";
import { BrandLogo } from "./BrandLogo";
import { BrandGuidelines } from "./BrandGuidelines";
import { BrandKitPanel } from "./BrandKit";
import { BrandVoiceSettings } from "./BrandVoice";
import { StyleSamples } from "./StyleSamples";
import { WriterPersonaSettings } from "./WriterPersona";
import { Button, ErrorNote, favicon, Thinking } from "./ui";
import { WritingSettings } from "./writer/WritingSettings";
import { useWriterSettings } from "./writer/WriterSettings";
import { ShoppingSwitch } from "./ShoppingPage";
import { errorText, httpError } from "@/lib/errors";

type BrandRef = { id: string; name: string; domain: string; logo: string };

/**
 * Settings › Brand: what each brand has of its own. Its writing style, tone of voice, Brand Kit, guidelines and writing settings (what
 * Zippie writes from, read through loadBrandContext in src/lib/brandContext.ts), Google Analytics,
 * and its Slack channel and alert size. A picker on top switches the brand.
 */
export function BrandSettings({
  sb,
  tab,
  auth,
  brand,
  brands,
  canEdit,
  isAdmin,
  onBrand,
}: {
  sb: SupabaseClient;
  tab: BrandTab;
  auth: RunAuth;
  brand: Brand | null;
  brands: BrandRef[];
  canEdit: boolean;
  isAdmin: boolean;
  onBrand: (id: string) => void;
}) {
  // The picker here can be on another brand than the rest of the app: its setup pages show the picked one.
  useShowBrand(brand?.name ?? "", brand?.domain ?? "", brand?.logo ?? "", "page");
  if (!brand) return <EmptyNote figure="flags">This workspace has no brands yet.</EmptyNote>;
  return (
    <div className="flex flex-col gap-6">
      {brands.length > 1 ? (
        <label className="flex items-center gap-2 text-ui text-muted">
          <span className="aw-label">Brand</span>
          <Dropdown label="Brand" value={brand.id} onChange={onBrand} className="aw-dropdown--sm" options={brands.map((b) => ({ id: b.id, label: b.name }))} />
        </label>
      ) : null}
      {tab === "style" ? (
        <StyleSamples key={brand.id} sb={sb} auth={auth} brand={brand} canEdit={canEdit} />
      ) : tab === "voice" ? (
        <div className="flex flex-col gap-10">
          <SamplesNote key={`n${brand.id}`} sb={sb} brand={brand} workspaceId={auth.workspaceId} />
          <WriterPersonaSettings key={`p${brand.id}`} auth={auth} brand={brand} canEdit={canEdit} />
          <BrandVoiceSettings key={brand.id} auth={auth} brand={brand} canEdit={canEdit} />
        </div>
      ) : tab === "kit" ? (
        <BrandKitPanel key={brand.id} sb={sb} auth={auth} canEdit={canEdit} brand={brand} />
      ) : tab === "guidelines" ? (
        <BrandGuidelines key={brand.id} sb={sb} workspaceId={auth.workspaceId} brand={brand} canEdit={canEdit} />
      ) : tab === "writing" ? (
        <WritingSettings key={brand.id} sb={sb} brand={brand} canEdit={canEdit} workspaceId={auth.workspaceId} />
      ) : tab === "google" ? (
        <BrandGoogle key={brand.id} auth={auth} brand={brand} />
      ) : tab === "shopsettings" ? (
        <ShoppingSwitch key={brand.id} auth={auth} brand={brand} canEdit={canEdit} />
      ) : (
        <BrandAlerts key={brand.id} auth={auth} brand={brand} isAdmin={isAdmin} />
      )}
    </div>
  );
}

/** On Tone of voice, for a brand that writes from sample articles: what on this page the writer still reads. */
function SamplesNote({ sb, brand, workspaceId }: { sb: SupabaseClient; brand: Brand; workspaceId: string }) {
  const { settings } = useWriterSettings(sb, brand, workspaceId);
  if (!settings?.samples) return null;
  return (
    <div className="aw-callout">
      {brand.name}&apos;s tone comes from the articles in{" "}
      <button
        type="button"
        className="aw-text-link"
        onClick={() => {
          window.history.pushState(null, "", "/settings/writing-style");
          window.dispatchEvent(new PopStateEvent("popstate"));
        }}
      >
        Writing style
      </button>
      . From this page, Zippie still reads the names, the reader, the approved proof and what never to claim.
    </div>
  );
}

/** Google Analytics for this brand. Connecting happens on Analytics, where Search Console joins the same sign-in. */
function BrandGoogle({ auth, brand }: { auth: RunAuth; brand: BrandRef }) {
  const [ga4, setGa4] = useState<Ga4 | null | undefined>(undefined);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const res = await fetch("/api/site", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
        body: JSON.stringify({ action: "status", workspaceId: auth.workspaceId, brandId: brand.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw httpError(res.status, data);
      if (live) setGa4((data as { ga4?: Ga4 | null }).ga4 ?? null);
    })().catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [auth, brand.id]);

  return (
    <section className="flex flex-col gap-3">
      {error ? <ErrorNote error={error} /> : null}
      {ga4 === undefined && !error ? (
        <Thinking text="Getting the brand settings..." />
      ) : (
        <div className="aw-frame flex items-center justify-between gap-3 px-5 py-3">
          <span className="flex flex-col">
            <span className="text-read text-ink">{ga4?.property ? (ga4.name ?? ga4.property) : "Not connected"}</span>
            <span className="text-note text-muted">{ga4?.email ?? "Connect Google Analytics and Search Console on Analytics."}</span>
          </span>
          {ga4?.property ? (
            <span className="aw-tag aw-tag--pos">Connected</span>
          ) : (
            <Button
              variant="secondary" size="sm"
              onClick={() => {
                window.history.pushState(null, "", "/analytics");
                window.dispatchEvent(new PopStateEvent("popstate"));
              }}
            >
              Open Analytics
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

type Ga4 = { email: string; property: string | null; name: string | null };

type AlertState = { allowed: boolean; setup?: string; slack?: boolean; workspaceSlack?: boolean; points?: number | null; defaultPoints?: number };

/** This brand's Slack channel and alert size. Empty means the workspace's. */
function BrandAlerts({ auth, brand, isAdmin }: { auth: RunAuth; brand: BrandRef; isAdmin: boolean }) {
  const [s, setS] = useState<AlertState | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [asking, setAsking] = useState(false);

  const load = useCallback(
    () =>
      post<AlertState>(auth, "/api/integrations", { action: "brandGet", brandId: brand.id })
        .then(setS)
        .catch((e) => setError(errorText(e))),
    [auth, brand.id],
  );
  useEffect(() => {
    load();
  }, [load]);

  async function act(name: string, body: Record<string, unknown>, done?: string) {
    setBusy(name);
    setError("");
    setNotice("");
    try {
      await post(auth, "/api/integrations", { ...body, brandId: brand.id });
      if (done) setNotice(done);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  if (!s) return error ? <ErrorNote error={error} /> : <Thinking text="Getting the brand settings..." />;
  if (!s.allowed) return <LockedNote id="alerts" />;
  const can = isAdmin && !s.setup;
  return (
    <section className="flex flex-col gap-4">
      {s.setup ? <div className="aw-callout">{s.setup}</div> : null}
      {error ? <ErrorNote error={error} /> : null}
      {notice ? <div className="aw-callout">{notice}</div> : null}

      <div className="aw-frame flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-read font-medium text-ink">
            <BrandLogo src={favicon("slack.com")} name="Slack" size={18} />
            Slack channel
          </span>
          <span className="aw-tag">{s.slack ? "Own channel" : s.workspaceSlack ? "Workspace channel" : "Not connected"}</span>
        </div>
        {can ? (
          s.slack ? (
            <button type="button" className="aw-text-link self-start text-ui text-neg" onClick={() => setAsking(true)}>
              Disconnect
            </button>
          ) : (
            <Button variant="primary" size="sm" className="self-start" onClick={() => setAdding(true)}>
              Connect
            </Button>
          )
        ) : null}
      </div>

      <div className="aw-frame flex flex-wrap items-center justify-between gap-3 p-5">
        <span className="text-read font-medium text-ink">Alert size</span>
        <Dropdown
          label="Alert size"
          value={s.points === null || s.points === undefined ? "ws" : String(s.points)}
          disabled={!can || Boolean(busy)}
          onChange={(v) => act("points", { action: "brandPoints", points: v === "ws" ? null : Number(v) }, "Saved.")}
          className="aw-dropdown--sm"
          options={[{ id: "ws", label: `Workspace default (${s.defaultPoints ?? 5} points)` }, ...ALERT_POINTS.map((p) => ({ id: String(p), label: `${p} points` }))]}
        />
      </div>

      {asking ? (
        <Confirm
          title="Disconnect channel"
          text={`${brand.name}'s alerts go back to the workspace's channel.`}
          action="Disconnect"
          about={{ icon: "bell", kind: "Alerts", name: "Slack channel", logo: "/logos/slack.png" }}
          onConfirm={() => {
            setAsking(false);
            act("off", { action: "brandSlackOff" });
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
      {adding ? (
        <ConnectChannel
          channel="slack"
          scope={`${brand.name}'s alerts go to a channel of their own.`}
          connect={async (url) => {
            await post(auth, "/api/integrations", { action: "brandSlack", url, brandId: brand.id });
            await load();
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </section>
  );
}
