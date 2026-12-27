"use client";

import { useBrandFilter } from "../BrandFilter";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import type { RunAuth } from "@/lib/runner";
import { EmptyScreen } from "../Figure";
import { Button, ErrorNote, Field, Input, Thinking } from "../ui";
import { shown } from "../ShareDialog";
import { Wizard } from "../Wizard";
import { BrowserPicture } from "../WizardPictures";
import { Confirm } from "../Dialogs";
import { LinkSettings, type LinkLock } from "./LinkSettings";
import { ago, post, type ReportBrand } from "./reportApi";
import { errorText } from "@/lib/errors";

// Settings › Imports and exports › Shared links (docs/reports.md, section 32.7): every link shared from the app, with its views. Editors add a
// password or an expiry date, or revoke a link so it stops opening at once.

type LinkRow = LinkLock & { token: string; mode: "live" | "frozen"; brand_id: string | null; kind: string | null; revoked_at: string | null; views: number; last_viewed_at: string | null; created_at: string };
const expired = (l: LinkLock, now: number) => Boolean(l.expires_at && Date.parse(l.expires_at) < now);
// The kind is read from inside the snapshot, so the snapshot itself (up to a few MB) never loads here.
const COLS = "id, token, mode, brand_id, kind:snapshot->>kind, locked, expires_at, revoked_at, views, last_viewed_at, created_at";
const TITLES: Record<string, string> = { prompts: "Prompts", competitors: "Competitors", intel: "Content Performance", pdf: "PDF report" };
const day = (t: string) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function LinksTab({ sb, auth, brands, canEdit, secure }: { sb: SupabaseClient; auth: RunAuth; brands: ReportBrand[]; canEdit: boolean; secure: boolean }) {
  const [links, setLinks] = useState<LinkRow[] | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [editing, setEditing] = useState<LinkRow | null>(null);
  const [revoking, setRevoking] = useState<LinkRow | null>(null);
  const [busy, setBusy] = useState(false);
  // When the list loaded, for telling which links have expired.
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const { data, error: e } = await sb.from("report_links").select(COLS).eq("workspace_id", auth.workspaceId).order("created_at", { ascending: false }).limit(200);
    if (e) setError(errorText(e));
    else {
      setNow(Date.now());
      setLinks((data ?? []) as unknown as LinkRow[]);
    }
  }, [sb, auth.workspaceId]);
  useEffect(() => {
    // Loading the links when the tab opens is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const url = (l: LinkRow) => `${window.location.origin}/r/${l.token}`;
  const patch = (id: string, p: Partial<LinkRow>) => setLinks((x) => x?.map((l) => (l.id === id ? { ...l, ...p } : l)) ?? null);

  async function copy(l: LinkRow) {
    try {
      await navigator.clipboard.writeText(url(l));
      setCopied(l.id);
    } catch {
      setError("The link could not be copied. Open it and copy it from the address bar.");
    }
  }

  async function revoke(l: LinkRow) {
    setBusy(true);
    try {
      await post(auth, "/api/reports/links", { action: "revoke", id: l.id });
      patch(l.id, { revoked_at: new Date().toISOString() });
      setRevoking(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const { filter, keep } = useBrandFilter(brands);
  if (!links) return error ? <ErrorNote error={error} className="max-w-2xl" /> : <Thinking text="Loading your links..." />;
  const brandName = (id: string | null) => brands.find((b) => b.id === id)?.name ?? "–";
  const state = (l: LinkRow) =>
    l.revoked_at ? (
      <span className="aw-tag aw-tag--neg">Revoked</span>
    ) : expired(l, now) ? (
      <span className="aw-tag aw-tag--warn">Expired</span>
    ) : (
      <span className="aw-tag aw-tag--pos">Open</span>
    );

  return (
    <>
      {error ? <ErrorNote error={error} /> : null}
      {links.length ? filter : null}
      {!links.length ? (
        <EmptyScreen figure="chain" title="Shared links" fill={false}>
          Click Share on Prompts or Competitors to make one.
        </EmptyScreen>
      ) : (
        <section className="aw-frame overflow-x-auto">
          <table className="aw-table aw-table--compact">
            <thead>
              <tr>
                <th>Report</th>
                <th>Brand</th>
                <th>Shared</th>
                <th className="text-right">Views</th>
                <th>Expires</th>
                <th>State</th>
                <th className="w-56" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {links.filter((l) => keep(l.brand_id)).map((l) => {
                const open = !l.revoked_at;
                return (
                  <tr key={l.id}>
                    <td className="font-medium text-ink">
                      {TITLES[l.kind ?? ""] ?? "Client report"}
                      {l.locked ? <span className="aw-tag aw-tag--muted ml-2 align-middle">Password</span> : null}
                    </td>
                    <td>{brandName(l.brand_id)}</td>
                    <td className="text-ui text-muted">{day(l.created_at)}</td>
                    <td className="aw-num text-right text-ui" title={l.last_viewed_at ? `Last viewed ${ago(l.last_viewed_at)}` : undefined}>
                      {l.views.toLocaleString("en-US")}
                    </td>
                    <td className="text-ui text-muted">{l.expires_at ? day(l.expires_at) : "Never"}</td>
                    <td>{state(l)}</td>
                    <td className="text-right">
                      <span className="inline-flex items-center gap-2">
                        {open ? (
                          <Button variant="secondary" size="sm" onClick={() => copy(l)}>
                            {copied === l.id ? "Copied" : "Copy link"}
                          </Button>
                        ) : null}
                        {open && canEdit ? (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => setEditing(l)}>
                              Settings
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setRevoking(l)}>
                              Revoke
                            </Button>
                          </>
                        ) : null}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      {editing ? (
        <Wizard
          icon="chain"
          name="Link settings"
          about={brandName(editing.brand_id)}
          title={TITLES[editing.kind ?? ""] ?? "Client report"}
          sub="Choose when the link stops working, or add a password."
          stage={<BrowserPicture brand={brands.find((b) => b.id === editing.brand_id)} url={shown(url(editing))} title={TITLES[editing.kind ?? ""] ?? "Client report"} shows="report" live={!expired(editing, now)} />}
          onClose={() => setEditing(null)}
          footer={
            <Button variant="primary" onClick={() => copy(editing)}>
              {copied === editing.id ? "Copied" : "Copy link"}
            </Button>
          }
        >
          <Field label="Link" htmlFor="aw-link">
            <Input id="aw-link" readOnly value={url(editing)} onFocus={(e) => e.target.select()} />
          </Field>
          <LinkSettings
            auth={auth}
            link={editing}
            secure={secure}
            onSaved={(l) => {
              patch(l.id, l);
              setEditing((x) => (x ? { ...x, ...l } : x));
            }}
          />
        </Wizard>
      ) : null}
      {revoking ? (
        <Confirm title="Revoke this link?" text="It stops opening for everyone at once. Share the page again for a new link." action="Revoke" about={{ icon: "chain", kind: "Link", name: TITLES[revoking.kind ?? ""] ?? "Shared report" }} busy={busy} onConfirm={() => revoke(revoking)} onClose={() => setRevoking(null)} />
      ) : null}
    </>
  );
}
