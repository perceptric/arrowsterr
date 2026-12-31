"use client";

import { useEffect, useState } from "react";
import { CMS, CMS_LOGO, type CmsConnection, type CmsKind } from "@/lib/cmsTypes";
import type { RunAuth } from "@/lib/runner";
import { ConnectWizard } from "./ConnectWizard";
import { CmsLogo } from "./CmsLogo";
import { Dropdown } from "./Pickers";
import { Confirm } from "./Dialogs";
import { post } from "./research/shared";
import { errorText } from "@/lib/errors";
import { Button, ErrorNote } from "./ui";
import { useZippie } from "./zippie/ZippieContext";

type BrandRef = { id: string; name: string };

/** Connect the sites this brand publishes to, through the connect wizard (one click where the CMS allows it). Admins only; keys are tested, then kept on the server. */
export function CmsSettings({ auth, isAdmin, brand, brands }: { auth: RunAuth; isAdmin: boolean; brand: BrandRef; brands: BrandRef[] }) {
  // The Content plan and Zippie show the same sites, so they hear about each change.
  const { reloadLinks } = useZippie();
  const [list, setList] = useState<CmsConnection[] | null>(null);
  const [setup, setSetup] = useState("");
  const [notice, setNotice] = useState(false);
  const [kind, setKind] = useState<CmsKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [removing, setRemoving] = useState<CmsConnection | null>(null);

  useEffect(() => {
    let live = true;
    post<{ connections: CmsConnection[]; setup?: string; notice?: boolean }>(auth, "/api/cms", { action: "list", brandId: brand.id })
      .then((r) => {
        if (!live) return;
        setList(r.connections);
        setSetup(r.setup ?? "");
        setNotice(Boolean(r.notice));
      })
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [auth, brand.id]);

  // A sign-in window (Webflow, Shopify, HubSpot) comes back here when it lost its opener: say how it went, then tidy the address.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const kind = (["webflow", "shopify", "hubspot"] as const).find((k) => q.has(k));
    if (!kind) return;
    const name = CMS.find((c) => c.id === kind)?.label ?? kind;
    // Reading the address once on open is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (q.get(kind) === "connected") setDone(`${name} connected.`);
    else setError(q.get("reason") || `Could not connect ${name}.`);
    q.delete(kind);
    q.delete("reason");
    window.history.replaceState(null, "", window.location.pathname + (q.size ? `?${q}` : ""));
  }, []);
  async function remove(c: CmsConnection) {
    setBusy(true);
    try {
      await post(auth, "/api/cms", { action: "remove", id: c.id });
      setList((l) => (l ?? []).filter((x) => x.id !== c.id));
      setRemoving(null);
      reloadLinks();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  /** Give a site to another brand. It leaves this brand's list. */
  async function move(c: CmsConnection, to: string) {
    if (to === brand.id) return;
    setError("");
    try {
      await post(auth, "/api/cms", { action: "move", id: c.id, brandId: to });
      setList((l) => (l ?? []).filter((x) => x.id !== c.id));
      setDone(`${c.name} moved to ${brands.find((b) => b.id === to)?.name ?? "the other brand"}.`);
      reloadLinks();
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function dismiss() {
    setNotice(false);
    await post(auth, "/api/cms", { action: "dismiss" }).catch(() => {});
  }

  return (
    <section className="flex flex-col gap-6">
      {setup ? <div className="aw-callout max-w-2xl">{setup}</div> : null}
      {notice && isAdmin ? (
        <div className="aw-callout flex max-w-2xl items-start justify-between gap-3">
          <span>Each brand now has its own publishing sites. Your sites were added to {brands[0]?.name ?? "your first brand"}. Move any that belong to another brand.</span>
          <button type="button" className="aw-text-link shrink-0 text-ui" onClick={dismiss}>
            Dismiss
          </button>
        </div>
      ) : null}
      {error ? <ErrorNote error={error} className="max-w-2xl" /> : null}
      {done ? <div className="aw-callout max-w-2xl">{done}</div> : null}

      {list?.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="aw-int-head">Connected sites</h2>
          <ul className="aw-int-list">
            {list.map((c) => (
              <li key={c.id} className="aw-int-row">
                <CmsLogo kind={c.kind} size={40} />
                <div className="flex min-w-0 flex-1 basis-40 flex-col">
                  <span className="text-read font-medium text-ink wrap-anywhere">{c.name}</span>
                  <span className="text-ui text-muted">{CMS.find((x) => x.id === c.kind)?.label}</span>
                </div>
                <span className="aw-tag aw-tag--pos">Connected</span>
                {isAdmin ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {brands.length > 1 ? (
                      <Dropdown label="Brand" value={brand.id} onChange={(to) => move(c, to)} className="aw-dropdown--sm" options={brands.map((b) => ({ id: b.id, label: b.name }))} />
                    ) : null}
                    <Button variant="ghost" size="sm" className="text-neg" onClick={() => setRemoving(c)}>
                      Disconnect
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {list?.some((c) => c.kind === "wordpress") || kind === "wordpress" ? (
        <div className="aw-int-note">
          <CmsLogo kind="wordpress" size={36} />
          <span className="min-w-0 flex-1 text-lead text-muted max-md:basis-3/4">
            <span className="font-medium text-ink">Arrowsterr Connector for WordPress (1.1)</span> carries interactive modules, SEO titles and structured data. Works with Yoast SEO and Rank Math.
          </span>
          <a href="/downloads/arrowsterr-connector.zip" download className="aw-btn aw-btn--secondary aw-btn--sm">
            Download the plugin
          </a>
        </div>
      ) : null}

      {!setup ? (
        <section className="flex flex-col gap-3">
          <h2 className="aw-int-head">{list?.length ? "More sites" : "Where is your site built?"}</h2>
          <ul className="aw-int-grid">
            {CMS.map((c) => {
              const count = list?.filter((x) => x.kind === c.id).length ?? 0;
              return (
                <li key={c.id} className="aw-int-card">
                  <CmsLogo kind={c.id} size={36} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-lead font-medium text-ink">{c.label}</span>
                    {count ? <span className="text-note text-muted">{count} connected</span> : null}
                  </span>
                  <Button variant="secondary" size="sm" disabled={!isAdmin} title={isAdmin ? undefined : "Admins connect sites"} onClick={() => setKind(c.id)}>
                    Connect
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {kind ? (
        <ConnectWizard
          auth={auth}
          platform={kind}
          brandId={brand.id}
          onClose={() => setKind(null)}
          onConnected={(c) => {
            setList((l) => [...(l ?? []).filter((x) => x.id !== c.id), c]);
            setDone("");
            reloadLinks();
          }}
        />
      ) : null}

      {removing ? <Confirm title="Disconnect site" text={`Disconnect ${removing.name}? Articles already published stay on the site.`} action="Disconnect" about={{ icon: "globe", kind: CMS.find((c) => c.id === removing.kind)?.label ?? "Site", name: removing.name, logo: CMS_LOGO[removing.kind] ?? undefined }} busy={busy} onConfirm={() => remove(removing)} onClose={() => setRemoving(null)} /> : null}
    </section>
  );
}
