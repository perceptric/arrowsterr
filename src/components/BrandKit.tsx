"use client";
/* eslint-disable @next/next/no-img-element -- logos come from any site, like BrandLogo */

import type { SupabaseClient } from "@supabase/supabase-js";
import { useStash } from "@/lib/stash";
import { useEffect, useRef, useState } from "react";
import { preinit } from "react-dom";
import { cleanKit, contrast, DEFAULT_KIT, kitCss, kitToTheme, readKitStream, type BrandKit, type KitColors, type KitPart, type KitRow } from "@/lib/brandKit";
import { FONTS, fontStack, fontsUrl, type Font } from "@/lib/reportTheme";
import { IMAGE_STYLES, type ImageStyleId } from "@/lib/imageStyleList";
import type { RunAuth } from "@/lib/runner";
import { Copy } from "./InstallGuide";
import { Dropdown } from "./Pickers";
import { EmptyScreen } from "./Figure";
import { LockedNote } from "./Locked";
import { Button, ErrorNote, Glyph, type GlyphName, SkeletonRows, Thinking } from "./ui";
import { NOT_READY, errorText, httpError } from "@/lib/errors";

// Brand Kits (docs/reports.md, section 31): the learning animation shown in onboarding and Settings,
// and the Settings → Brand Kit page.


/** Learn a kit. onPart gets each part as the agent finds it; the promise ends with the finished kit. */
export async function streamKit(auth: RunAuth, website: string, brandId: string | null, onPart: (p: KitPart) => void) {
  const res = await fetch("/api/brand-kit", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` },
    body: JSON.stringify({ workspaceId: auth.workspaceId, website, brandId }),
  });
  if (!res.ok || !res.body) {
    throw httpError(res.status, await res.json().catch(() => ({})));
  }
  return readKitStream(res.body.pipeThrough(new TextDecoderStream()), onPart);
}

const WEIGHT: Record<number, string> = { 100: "Thin", 200: "Extra light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };
const weightName = (w: number) => WEIGHT[Math.round(w / 100) * 100] ?? String(w);
const typeLine = (t: BrandKit["type"]["h1"]) => `${t.size}px ${weightName(t.weight).toLowerCase()}${t.upper ? ", all caps" : ""}`;
const corners = (r: number) => (r >= 999 ? "Pill" : r === 0 ? "Square" : `${r}px corners`);
const fontLine = (site: string, near: Font) => (site && site !== near ? `${site} (reports use ${near})` : near);

/** One tile of the learned kit: an icon and a name, the thing drawn in the brand's own style, and a short note. */
function Fact({ icon, title, note, wide, i, dark, children }: { icon: GlyphName; title: string; note: string; wide?: "two" | "all"; i: number; dark?: boolean; children: React.ReactNode }) {
  return (
    <div className={`aw-frame aw-kit__fact aw-rise ${wide === "two" ? "aw-kit__fact--two" : wide === "all" ? "aw-kit__fact--all" : ""}`} style={{ ["--i" as string]: i }}>
      <span className="aw-kit__fact-head">
        <Glyph name={icon} />
        {title}
      </span>
      <div className={`aw-kit__fact-stage ${dark ? "is-dark" : ""}`}>{children}</div>
      <span className="aw-kit__fact-note">{note}</span>
    </div>
  );
}

/** Everything learned from the site, drawn: logo, fonts, type sizes, buttons, cards, links, tone and footer. */
function KitFacts({ kit, domain }: { kit: BrandKit; domain: string }) {
  const { head, body } = kitFonts(kit);
  const c = kit.colors;
  const sizes: [string, BrandKit["type"]["h1"], string][] = [
    ["Title", kit.type.h1, head],
    ["Heading", kit.type.h2, head],
    ["Subheading", kit.type.h3, head],
    ["Text", kit.type.body, body],
  ];
  return (
    <section className="flex flex-col gap-3" aria-label="Findings">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="text-read font-semibold text-ink">Findings</h2>
        <span className="text-ui text-muted">From {domain}</span>
      </div>
      <div className="aw-kit__facts">
        <Fact icon="image" title="Logo" note={kit.logo ? (kit.logoOnDark ? "A light logo, shown on dark" : "Found on your site") : "None found, so reports show your name"} i={0} dark={kit.logoOnDark}>
          {kit.logo ? <img src={kit.logo} alt={`${kit.name || domain} logo`} className="max-h-12 max-w-[80%] object-contain" /> : <b style={{ fontFamily: head, fontSize: 24, color: c.ink }}>{kit.name || domain}</b>}
        </Fact>
        <Fact icon="type" title="Heading font" note={fontLine(kit.siteFonts.heading, kit.fonts.heading)} i={1}>
          <span className="flex flex-col items-center leading-none">
            <b style={{ fontFamily: head, fontSize: 52, fontWeight: kit.type.h1.weight, color: c.ink }}>Aa</b>
            <small className="mt-2 text-ui" style={{ fontFamily: head, color: c.text }}>{kit.siteFonts.heading || kit.fonts.heading}</small>
          </span>
        </Fact>
        <Fact icon="type" title="Text font" note={fontLine(kit.siteFonts.body, kit.fonts.body)} i={2}>
          <span className="flex flex-col items-center leading-none">
            <b style={{ fontFamily: body, fontSize: 52, fontWeight: kit.type.body.weight, color: c.ink }}>Aa</b>
            <small className="mt-2 text-ui" style={{ fontFamily: body, color: c.text }}>{kit.siteFonts.body || kit.fonts.body}</small>
          </span>
        </Fact>
        <Fact icon="size" title="Type sizes" note="Headings shown at half size" wide="two" i={3}>
          <ul className="flex w-full flex-col gap-2">
            {sizes.map(([name, t, font]) => (
              <li key={name} className="flex items-baseline justify-between gap-4">
                <span className="min-w-0 truncate" style={{ ...typeStyle(t, name === "Text" ? 1 : 0.45), lineHeight: 1.15, fontFamily: font, color: c.ink }}>
                  {name}
                </span>
                <span className="aw-tag shrink-0">{typeLine(t)}</span>
              </li>
            ))}
          </ul>
        </Fact>
        <Fact icon="button" title="Buttons" note={`${corners(kit.buttons.primary.radius)}, ${weightName(kit.buttons.primary.weight).toLowerCase()} text`} i={4}>
          <span className="flex flex-wrap items-center justify-center gap-2">
            <span style={{ ...buttonStyle(kit.buttons.primary, body), fontSize: 13 }}>Book a demo</span>
            <span style={{ ...buttonStyle(kit.buttons.secondary, body), fontSize: 13 }}>Learn more</span>
          </span>
        </Fact>
        <Fact icon="card" title="Cards" note={`${corners(kit.radius)}, ${kit.shadow === "none" ? "no shadow" : "soft shadow"}`} i={5}>
          <span className="flex w-[78%] flex-col gap-1.5 p-4" style={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: kit.radius, boxShadow: kit.shadow === "none" ? undefined : kit.shadow }}>
            <b style={{ fontFamily: head, fontSize: 14, color: c.ink }}>A card</b>
            <i className="block h-1.5 w-full rounded-full opacity-15" style={{ background: c.ink }} />
            <i className="block h-1.5 w-2/3 rounded-full opacity-15" style={{ background: c.ink }} />
          </span>
        </Fact>
        <Fact icon="link" title="Links" note={kit.link.underline ? "Underlined" : "No underline"} i={6}>
          <span style={{ fontFamily: body, fontSize: 15, color: c.text }}>
            Read <span style={{ color: kit.link.color, textDecoration: kit.link.underline ? "underline" : "none", fontWeight: 500 }}>our guide</span> today
          </span>
        </Fact>
        <Fact icon="mic" title="Tone" note="How your site sounds" i={7}>
          {kit.voice.tone.length ? (
            <span className="flex flex-wrap justify-center gap-1.5">
              {kit.voice.tone.map((t) => (
                <span key={t} className="aw-tag bg-paper">
                  {t}
                </span>
              ))}
            </span>
          ) : (
            <span className="text-ui text-muted">Not enough text to tell</span>
          )}
        </Fact>
        <Fact icon="footer" title="Report footer" note="The last line of every report" wide="all" i={8}>
          <span className="flex w-full items-center justify-between gap-3 border-t pt-3 text-note" style={{ borderColor: c.line, color: c.muted, fontFamily: body }}>
            <span className="truncate">{kit.footer || domain}</span>
            <span className="shrink-0">Page 1</span>
          </span>
        </Fact>
      </div>
    </section>
  );
}

/**
 * Zippie reads a website and builds its Brand Kit. A loader shows while it reads; then the finished kit shows at
 * once: the site's look, a report in that look, and everything found, in words. onDone gets the saved kit.
 */
export function KitLearn({ auth, website, brandId = null, onDone, onAnother, onSkip }: { auth: RunAuth; website: string; brandId?: string | null; onDone: (kit: BrandKit, saved: boolean) => void; onAnother?: () => void; onSkip?: () => void }) {
  const [done, setDone] = useState<Extract<KitPart, { part: "done" }> | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const started = useRef("");
  const domain = website.replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();

  useEffect(() => {
    const key = `${website}|${brandId}|${tries}`;
    if (started.current === key) return; // once per try, also under React's double effects in development
    started.current = key;
    setDone(null);
    setError("");
    streamKit(auth, website, brandId, () => {})
      .then(setDone)
      .catch((e) => setError(errorText(e)));
  }, [auth, website, brandId, tries]);

  if (error)
    return (
      <section className="aw-kit" aria-label="Brand Kit">
        <p className="aw-h4">We could not read that site.</p>
        <div className="aw-kit__actions">
          <ErrorNote error={error} />
          <Button variant="primary" onClick={() => setTries((n) => n + 1)}>
            Try again
          </Button>
          {onAnother ? (
            <button type="button" className="aw-text-link" onClick={onAnother}>
              Use another website
            </button>
          ) : null}
          {onSkip ? (
            <button type="button" className="aw-text-link text-muted" onClick={onSkip}>
              Skip for now
            </button>
          ) : null}
        </div>
      </section>
    );

  if (!done)
    return (
      <section className="aw-kit" aria-label="Brand Kit">
        <div className="w-full">
          <Thinking text={`Learning your brand from ${domain}...`}>
            <p className="aw-small">This takes about a minute.</p>
          </Thinking>
        </div>
      </section>
    );

  const kit = done.kit;
  return (
    <section className="aw-kit" aria-label="Brand Kit">
      <div className="flex flex-col items-center gap-1 text-center">
        <h1 className="aw-onb__title">Brand Kit</h1>
        <p className="text-read text-muted">{done.saved === false ? NOT_READY : "Every report and article uses this look."}</p>
      </div>
      <div className="aw-kit__show">
        <KitSpecimen kit={kit} />
        <KitCover kit={kit} />
      </div>
      <KitFacts kit={kit} domain={domain} />
      <div className="aw-kit__actions">
        <Button variant="primary" size="lg" onClick={() => onDone(done.kit, done.saved)}>
          Looks right →
        </Button>
        {onAnother ? (
          <button type="button" className="aw-text-link" onClick={onAnother}>
            Use another website
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** A small report cover in a kit's look. With no kit it shows Arrowsterr's own, ready to turn into theirs. */
export function KitCover({ kit }: { kit: BrandKit | null }) {
  const k = kit ?? { ...DEFAULT_KIT, name: "Your brand" };
  const t = kitToTheme(k);
  // Load the kit's fonts once into <head>.
  if (kit) preinit(fontsUrl(t), { as: "style", precedence: "default" });
  const vars = {
    "--k-hero": t.heroBg,
    "--k-hero-text": t.heroText,
    "--k-paper": t.paper,
    "--k-surface": t.surface,
    "--k-ink": t.ink,
    "--k-text": t.text,
    "--k-muted": t.muted,
    "--k-line": t.line,
    "--k-accent": t.accent,
    "--k-accent2": t.accent2,
    "--k-radius": `${Math.min(t.radius, 14)}px`,
    "--k-heading": fontStack(t.heading),
    "--k-body": fontStack(t.body),
  } as React.CSSProperties;
  return (
    <div className={`aw-kit__cover ${kit ? "is-theirs" : ""}`} style={vars} aria-hidden="true">
      <div className="aw-kit__hero">
        {kit?.logo ? <img src={kit.logo} alt="" /> : <b>{k.name}</b>}
        <span>AI visibility report</span>
      </div>
      <div className="aw-kit__body">
        <div className="aw-kit__kpis">
          <span>
            <small>Visibility</small>
            <b>64%</b>
          </span>
          <span>
            <small>Share of voice</small>
            <b>38%</b>
          </span>
        </div>
        <div className="aw-kit__bars">
          {[82, 64, 48, 31].map((w, i) => (
            <i key={i} style={{ width: `${w}%`, background: i ? "var(--k-accent2)" : "var(--k-accent)" }} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────── Settings → Brand Kit ───────────────────────────────

const COLOR_FIELDS: { id: keyof KitColors; label: string }[] = [
  { id: "primary", label: "Main color" },
  { id: "secondary", label: "Second color" },
  { id: "ink", label: "Headings" },
  { id: "text", label: "Text" },
  { id: "muted", label: "Small notes" },
  { id: "paper", label: "Page" },
  { id: "surface", label: "Cards" },
  { id: "line", label: "Borders" },
];

type BrandLite = { id: string; name: string; domain: string };

/** Load the workspace's kits. null means the table is missing. */
function useKits(sb: SupabaseClient, workspaceId: string) {
  const [rows, setRows] = useState<KitRow[] | null | undefined>(undefined);
  const load = () =>
    sb
      .from("brand_kits")
      .select("key, brand_id, website, kit, learned_at, confirmed_at")
      .eq("workspace_id", workspaceId)
      .then(({ data, error }) => setRows(error ? (/brand_kits/.test(error.message) ? null : []) : ((data ?? []) as KitRow[]).map((r) => ({ ...r, kit: cleanKit(r.kit) }))));
  useEffect(() => {
    void load();
    // Once per workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);
  return { rows, reload: load };
}

/** Learn a kit from a website: one field and one button. */
function LearnForm({ website, canEdit, label, onLearn }: { website: string; canEdit: boolean; label: string; onLearn: (site: string) => void }) {
  const [site, setSite] = useState(website);
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (site.trim()) onLearn(site.trim());
      }}
    >
      <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="acme.com" aria-label="Website" className="aw-input w-64" disabled={!canEdit} />
      <Button type="submit" variant="primary" disabled={!canEdit || !site.trim()}>
        {label}
      </Button>
    </form>
  );
}

/** Mark a kit as looked at and right, after it was learned. */
const confirm = (sb: SupabaseClient, workspaceId: string, key: string) => sb.from("brand_kits").update({ confirmed_at: new Date().toISOString() }).eq("workspace_id", workspaceId).eq("key", key);

/**
 * The Workspace Brand Kit: the workspace's own look, used on its reports. Every workspace has one
 * (supabase/058_workspace_kits.sql); if the starter kit is missing, an editor's visit makes it.
 * Until it is learned or saved, a bar on top offers to learn it from a website.
 */
export function WorkspaceKitPanel({ sb, auth, canEdit, website, name }: { sb: SupabaseClient; auth: RunAuth; canEdit: boolean; website: string; name: string }) {
  const { rows, reload } = useKits(sb, auth.workspaceId);
  const [learning, setLearning] = useState<string | null>(null);
  const making = useRef(false);
  const own = rows?.find((r) => r.key === "workspace");
  useEffect(() => {
    if (!rows || own || !canEdit || making.current) return;
    making.current = true;
    void sb
      .from("brand_kits")
      .upsert({ workspace_id: auth.workspaceId, key: "workspace", kit: cleanKit({ name }) }, { onConflict: "workspace_id,key", ignoreDuplicates: true })
      .then(() => reload());
  }, [rows, own, canEdit, sb, auth.workspaceId, name, reload]);

  if (rows === undefined) return <SkeletonRows rows={3} cols={2} />;
  if (rows === null) return <p className="aw-callout max-w-xl text-read">{NOT_READY}</p>;
  if (learning)
    return (
      <KitLearn
        key={learning}
        auth={auth}
        website={learning}
        brandId={null}
        onDone={async () => {
          await confirm(sb, auth.workspaceId, "workspace");
          setLearning(null);
          void reload();
        }}
        onSkip={() => setLearning(null)}
      />
    );
  if (!own) return canEdit ? <SkeletonRows rows={3} cols={2} /> : <p className="aw-callout max-w-xl text-read">No Workspace Brand Kit yet.</p>;
  const starter = !own.learned_at && !own.confirmed_at;
  return (
    <div className="flex flex-col gap-6">
      {starter && canEdit ? (
        <div className="aw-frame flex flex-wrap items-center justify-between gap-3 p-4">
          <span className="font-medium text-ink">Learn {name}&apos;s brand from its website</span>
          <LearnForm website={own.website || website} canEdit={canEdit} label="Learn" onLearn={setLearning} />
        </div>
      ) : null}
      <KitEditor key={`ws-${own.learned_at ?? ""}`} sb={sb} auth={auth} row={own} canEdit={canEdit} onLearn={() => setLearning(own.website || website)} />
    </div>
  );
}

/** Settings → Brand Kit: the Workspace Brand Kit, then each client brand's kit on white label plans. */
export function BrandKitSettings({ sb, auth, canEdit, website, brands, clientKits, name }: { sb: SupabaseClient; auth: RunAuth; canEdit: boolean; website: string; brands: BrandLite[]; clientKits: boolean; name: string }) {
  const { rows, reload } = useKits(sb, auth.workspaceId);
  const [learning, setLearning] = useState<{ website: string; brandId: string } | null>(null);
  if (learning)
    return (
      <KitLearn
        key={`${learning.website}|${learning.brandId}`}
        auth={auth}
        website={learning.website}
        brandId={learning.brandId}
        onDone={async () => {
          await confirm(sb, auth.workspaceId, learning.brandId);
          setLearning(null);
          void reload();
        }}
        onSkip={() => setLearning(null)}
      />
    );
  return (
    <div className="flex flex-col gap-10">
      <WorkspaceKitPanel sb={sb} auth={auth} canEdit={canEdit} website={website} name={name} />
      {clientKits && brands.length && rows ? (
        <section className="flex flex-col gap-3">
          <h2 className="aw-h4 mb-0">Client brands</h2>
          <div className="aw-frame overflow-x-auto">
            <table className="aw-table aw-table--compact">
              <tbody>
                {brands.map((b) => {
                  const r = rows.find((x) => x.brand_id === b.id);
                  return (
                    <tr key={b.id}>
                      <td className="font-medium text-ink">{b.name}</td>
                      <td>
                        {r ? (
                          <span className="aw-kit__mini">
                            {[r.kit.colors.primary, r.kit.colors.secondary, r.kit.colors.ink].map((c, i) => (
                              <i key={i} style={{ background: c }} />
                            ))}
                          </span>
                        ) : (
                          <span className="aw-tag aw-tag--muted">Not learned</span>
                        )}
                      </td>
                      <td className="text-right">
                        {canEdit ? (
                          <Button variant="secondary" size="sm" onClick={() => setLearning({ website: r?.website || b.domain, brandId: b.id })}>
                            {r ? "Learn again" : "Learn"}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : clientKits ? null : (
        <LockedNote id="clientKits" />
      )}
    </div>
  );
}

/**
 * Brand › Brand Kit: the brand's own kit. Without one, learn it from the brand's site, or start from a copy of the
 * Workspace Brand Kit. The writer still falls back to the workspace kit for a one-brand workspace (kitRowForBrand).
 */
export function BrandKitPanel({ sb, auth, canEdit, brand }: { sb: SupabaseClient; auth: RunAuth; canEdit: boolean; brand: BrandLite }) {
  const { rows, reload } = useKits(sb, auth.workspaceId);
  const [learning, setLearning] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (rows === undefined) return <SkeletonRows rows={3} cols={2} />;
  if (rows === null) return <p className="aw-callout max-w-xl text-read">{NOT_READY}</p>;
  const row = rows.find((r) => r.key === brand.id);
  const ws = rows.find((r) => r.key === "workspace" && (r.learned_at || r.confirmed_at));

  if (learning)
    return (
      <KitLearn
        key={learning}
        auth={auth}
        website={learning}
        brandId={brand.id}
        onDone={async () => {
          await confirm(sb, auth.workspaceId, brand.id);
          setLearning(null);
          void reload();
        }}
        onSkip={() => setLearning(null)}
      />
    );

  if (!row)
    return (
      <EmptyScreen
        figure="stamp"
        title="Brand Kit"
        fill={false}
        action={
          <div className="flex flex-col items-center gap-3">
            {error ? <ErrorNote error={error} /> : null}
            <LearnForm website={brand.domain} canEdit={canEdit} label="Learn the brand" onLearn={setLearning} />
            {ws && canEdit ? (
              <button
                type="button"
                className="aw-text-link"
                onClick={async () => {
                  const now = new Date().toISOString();
                  const { error: e } = await sb
                    .from("brand_kits")
                    .upsert({ workspace_id: auth.workspaceId, key: brand.id, brand_id: brand.id, website: ws.website, kit: ws.kit, learned_at: ws.learned_at, confirmed_at: now, updated_at: now }, { onConflict: "workspace_id,key" });
                  if (e) setError(errorText(e));
                  else void reload();
                }}
              >
                Start from the Workspace Brand Kit
              </button>
            ) : null}
          </div>
        }
      >
        Give reports your brand&apos;s look. Arrowsterr reads {brand.name}&apos;s site for its colors, fonts and logo.
      </EmptyScreen>
    );

  return <KitEditor key={`${row.key}-${row.learned_at ?? ""}`} sb={sb} auth={auth} row={row} canEdit={canEdit} onLearn={() => setLearning(row.website || brand.domain)} />;
}

const TYPE_ROWS: { id: keyof BrandKit["type"]; label: string }[] = [
  { id: "h1", label: "Heading 1" },
  { id: "h2", label: "Heading 2" },
  { id: "h3", label: "Heading 3" },
  { id: "body", label: "Body" },
];
const hexOk = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

/** A color as a swatch picker and its hex, in one framed tile. */
function ColorField({ label, value, disabled, onChange }: { label: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <label className="aw-kit__color">
      <input type="color" value={hexOk(value) ? value : "#000000"} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      <span>
        <small>{label}</small>
        <input className="aw-num aw-bare" value={value} maxLength={7} disabled={disabled} onChange={(e) => onChange(e.target.value.trim())} aria-label={`${label} hex`} />
      </span>
    </label>
  );
}

/** A small number field with its unit. */
function NumField({ label, value, min, max, step = 1, disabled, onChange }: { label: string; value: number; min: number; max: number; step?: number; disabled: boolean; onChange: (v: number) => void }) {
  return (
    <input type="number" className="aw-input aw-num w-full" aria-label={label} title={label} value={value} min={min} max={max} step={step} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
  );
}

/** A section of the editor: a mono label in brackets, then its fields. */
function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="aw-kit__part">
      <legend className="aw-kit__legend">[ {title} ]</legend>
      {children}
    </fieldset>
  );
}

/** Google Fonts for the site's own font names, when Google has them. Others fall back to the closest report font. */
function siteFontsUrl(kit: BrandKit) {
  const names = [...new Set([kit.siteFonts.heading, kit.siteFonts.body])].filter((n) => n && !FONTS.includes(n as Font));
  if (!names.length) return null;
  return `https://fonts.googleapis.com/css2?${names.map((n) => `family=${encodeURIComponent(n).replace(/%20/g, "+")}:wght@300;400;500;600;700;800`).join("&")}&display=swap`;
}

/** A small page in the kit's look: headings, text, a link, both buttons and a card. Shows every style at once. */
/** Load a kit's fonts once into <head>, and give the CSS font stacks for its headings and text. */
function kitFonts(kit: BrandKit) {
  preinit(fontsUrl(kitToTheme(kit)), { as: "style", precedence: "default" });
  const site = siteFontsUrl(kit);
  if (site) preinit(site, { as: "style", precedence: "default" });
  const stack = (name: string, near: Font) => (name && name !== near ? `'${name.replace(/'/g, "")}', ${fontStack(near)}` : fontStack(near));
  return { head: stack(kit.siteFonts.heading, kit.fonts.heading), body: stack(kit.siteFonts.body, kit.fonts.body) };
}

/** One of the kit's text styles as inline CSS, shrunk by scale. */
const typeStyle = (x: BrandKit["type"]["h1"], scale: number) =>
  ({ fontSize: Math.max(11, Math.round(x.size * scale)), fontWeight: x.weight, lineHeight: x.lineHeight, letterSpacing: `${x.tracking}em`, textTransform: x.upper ? "uppercase" : undefined }) as React.CSSProperties;

/** One of the kit's buttons as inline CSS. */
const buttonStyle = (b: BrandKit["buttons"]["primary"], font: string) =>
  ({ background: b.bg, color: b.text, border: `1px solid ${b.border}`, borderRadius: b.radius, fontWeight: b.weight, padding: `${Math.round(b.padY * 0.7)}px ${Math.round(b.padX * 0.7)}px`, textTransform: b.upper ? "uppercase" : undefined, fontFamily: font }) as React.CSSProperties;

export function KitSpecimen({ kit }: { kit: BrandKit }) {
  const t = kitToTheme(kit);
  const { head, body } = kitFonts(kit);
  const type = typeStyle;
  const btn = (b: BrandKit["buttons"]["primary"]) => buttonStyle(b, body);
  const c = kit.colors;
  return (
    <div className="aw-kit__spec" style={{ background: c.paper, color: c.text, fontFamily: body }} aria-hidden="true">
      <div className="aw-kit__spec-top" style={{ borderColor: c.line }}>
        {kit.logo ? <img src={kit.logo} alt="" className={kit.logoOnDark ? "is-on-dark" : ""} style={kit.logoOnDark ? { background: t.heroBg } : undefined} /> : <b style={{ fontFamily: head, color: c.ink }}>{kit.name || "Brand"}</b>}
        <span style={{ ...btn(kit.buttons.primary), fontSize: 11, padding: "5px 10px" }}>Get started</span>
      </div>
      <div className="aw-kit__spec-body">
        <p style={{ ...type(kit.type.h1, 0.5), fontFamily: head, color: c.ink }}>{kit.name || "Your brand"}, said your way</p>
        <p style={{ ...type(kit.type.h2, 0.55), fontFamily: head, color: c.ink }}>A clear second heading</p>
        <p style={{ ...type(kit.type.body, 0.85), color: c.text }}>
          Body text in your font and color, with <span style={{ color: kit.link.color, textDecoration: kit.link.underline ? "underline" : "none" }}>a link</span> and a{" "}
          <span style={{ color: c.muted }}>small note</span>.
        </p>
        <div className="flex flex-wrap gap-2">
          <span style={btn(kit.buttons.primary)}>Book a demo</span>
          <span style={btn(kit.buttons.secondary)}>Learn more</span>
        </div>
        <div className="aw-kit__spec-card" style={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: kit.radius, boxShadow: kit.shadow === "none" ? undefined : kit.shadow }}>
          <p style={{ ...type(kit.type.h3, 0.7), fontFamily: head, color: c.ink }}>A card</p>
          <p style={{ fontSize: 12, color: c.muted }}>Cards, corners and shadow</p>
        </div>
      </div>
    </div>
  );
}

/** Keeps the 1600 pixel wide page inside as wide as its box. */
function fit(box: HTMLDivElement | null) {
  if (!box) return;
  const o = new ResizeObserver(() => box.style.setProperty("--fit", String(box.clientWidth / 1600)));
  o.observe(box);
  return () => o.disconnect();
}

/** The style every article image of the brand is drawn in, and a featured image in it. The server draws it: the drawings are too big for the page. */
function ImageStyle({ auth, kit, canEdit, onChange }: { auth: RunAuth; kit: BrandKit; canEdit: boolean; onChange: (v: ImageStyleId | "") => void }) {
  const [shown, setShown] = useState<{ style: ImageStyleId; html: string } | null>(null);
  const body = JSON.stringify({ action: "image", workspaceId: auth.workspaceId, kit });
  useEffect(() => {
    if (!canEdit) return;
    const stop = new AbortController();
    // A moment's wait, so dragging a color asks once.
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/brand-kit", { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` }, body });
        if (res.ok) setShown(await res.json());
      } catch {
        // The picture is only a preview: the last one stays.
      }
    }, 400);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
    // auth is a new object on every render; its workspace is in body.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, canEdit]);
  const style = IMAGE_STYLES.find((s) => s.id === (kit.imageStyle || shown?.style));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span className="aw-label">Style</span>
        <Dropdown<ImageStyleId | ""> label="Image style" value={kit.imageStyle ?? ""} disabled={!canEdit} onChange={onChange} options={[{ id: "", label: "Best fit", sub: "Arrowsterr picks from your colors, fonts and voice" }, ...IMAGE_STYLES.map((s) => ({ id: s.id, label: s.label, sub: s.line }))]} />
      </div>
      {shown ? (
        <div className="aw-frame aw-kit__image" ref={fit}>
          <iframe title="Example article image" sandbox="" srcDoc={shown.html} tabIndex={-1} />
        </div>
      ) : null}
      {style ? <p className="aw-small">{kit.imageStyle ? "" : `${style.label}. `}{style.line}. Every article keeps this style, and the drawing changes with its topic.</p> : null}
    </div>
  );
}

/** Every field of a kit, grouped, with a live page and report next to it. Saves on the button. */
function KitEditor({ sb, auth, row, canEdit, onLearn }: { sb: SupabaseClient; auth: RunAuth; row: KitRow; canEdit: boolean; onLearn: () => void }) {
  const workspaceId = auth.workspaceId;
  // Changes not saved yet stay while you look at another page.
  const [draft, setKit] = useStash<BrandKit | null>(`kit:${workspaceId}:${row.key}`, null);
  const [saved, setSaved] = useState<BrandKit>(row.kit);
  const kit = draft ?? saved;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = JSON.stringify(kit) !== JSON.stringify(saved);
  const off = !canEdit;
  const set = (patch: Partial<BrandKit>) => setKit((k) => ({ ...(k ?? saved), ...patch }));
  const setColor = (id: keyof KitColors, v: string) => set({ colors: { ...kit.colors, [id]: v } });
  const setType = (id: keyof BrandKit["type"], patch: Partial<BrandKit["type"]["h1"]>) => set({ type: { ...kit.type, [id]: { ...kit.type[id], ...patch } } });
  const setButton = (id: keyof BrandKit["buttons"], patch: Partial<BrandKit["buttons"]["primary"]>) => set({ buttons: { ...kit.buttons, [id]: { ...kit.buttons[id], ...patch } } });
  // Text that will not read on the cards. Saving swaps it for a color that does.
  const weak = (["ink", "text", "muted"] as const).filter((k) => hexOk(kit.colors[k]) && hexOk(kit.colors.surface) && contrast(kit.colors[k], kit.colors.surface) < 4.5);
  const live = cleanKit(kit, row.kit);

  async function save() {
    setBusy(true);
    setError("");
    const clean = cleanKit(kit, row.kit);
    const now = new Date().toISOString();
    const { error: e } = await sb.from("brand_kits").update({ kit: clean, confirmed_at: now, updated_at: now }).eq("workspace_id", workspaceId).eq("key", row.key);
    if (e) setError(errorText(e));
    else {
      setKit(null);
      setSaved(clean);
    }
    setBusy(false);
  }

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_360px]">
      <form
        className="flex min-w-0 flex-col gap-8"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) void save();
        }}
      >
        {error ? <ErrorNote error={error} /> : null}

        <Part title="Identity">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Name</span>
              <input className="aw-input" value={kit.name} maxLength={60} disabled={off} onChange={(e) => set({ name: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Logo address</span>
              <input className="aw-input" value={kit.logo.startsWith("data:") ? "Logo from the site" : kit.logo} disabled={off || kit.logo.startsWith("data:")} placeholder="https://" onChange={(e) => set({ logo: e.target.value.trim() })} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-lead text-ink">
            <input type="checkbox" className="h-4 w-4" checked={kit.logoOnDark} disabled={off} onChange={(e) => set({ logoOnDark: e.target.checked })} />
            Light logo on a dark background
          </label>
        </Part>

        <Part title="Colors">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {COLOR_FIELDS.map((f) => (
              <ColorField key={f.id} label={f.label} value={kit.colors[f.id]} disabled={off} onChange={(v) => setColor(f.id, v)} />
            ))}
          </div>
          {weak.length ? <p className="aw-small text-warn">{weak.map((k) => COLOR_FIELDS.find((f) => f.id === k)?.label).join(" and ")} hard to read on cards. Saving picks a darker color.</p> : null}
        </Part>

        <Part title="Typography">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Heading font on the site</span>
              <input className="aw-input" value={kit.siteFonts.heading} maxLength={60} disabled={off} onChange={(e) => set({ siteFonts: { ...kit.siteFonts, heading: e.target.value } })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Text font on the site</span>
              <input className="aw-input" value={kit.siteFonts.body} maxLength={60} disabled={off} onChange={(e) => set({ siteFonts: { ...kit.siteFonts, body: e.target.value } })} />
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="aw-label">Heading font in reports</span>
              <Dropdown label="Heading font in reports" value={kit.fonts.heading} disabled={off} onChange={(v) => set({ fonts: { ...kit.fonts, heading: v } })} options={FONTS.map((f) => ({ id: f, label: f }))} />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="aw-label">Text font in reports</span>
              <Dropdown label="Text font in reports" value={kit.fonts.body} disabled={off} onChange={(v) => set({ fonts: { ...kit.fonts, body: v } })} options={FONTS.map((f) => ({ id: f, label: f }))} />
            </div>
          </div>
          <div className="aw-frame overflow-x-auto">
            <table className="aw-table aw-table--compact aw-kit__scale">
              <thead>
                <tr>
                  <th>Style</th>
                  <th>Size (px)</th>
                  <th>Weight</th>
                  <th>Line height</th>
                  <th>Tracking (em)</th>
                  <th>Caps</th>
                </tr>
              </thead>
              <tbody>
                {TYPE_ROWS.map((r) => {
                  const x = kit.type[r.id];
                  return (
                    <tr key={r.id}>
                      <td className="font-medium text-ink">{r.label}</td>
                      <td>
                        <NumField label={`${r.label} size`} value={x.size} min={10} max={120} disabled={off} onChange={(v) => setType(r.id, { size: v })} />
                      </td>
                      <td>
                        <NumField label={`${r.label} weight`} value={x.weight} min={100} max={900} step={100} disabled={off} onChange={(v) => setType(r.id, { weight: v })} />
                      </td>
                      <td>
                        <NumField label={`${r.label} line height`} value={x.lineHeight} min={0.9} max={2.2} step={0.05} disabled={off} onChange={(v) => setType(r.id, { lineHeight: v })} />
                      </td>
                      <td>
                        <NumField label={`${r.label} tracking`} value={x.tracking} min={-0.1} max={0.3} step={0.005} disabled={off} onChange={(v) => setType(r.id, { tracking: v })} />
                      </td>
                      <td>
                        <input type="checkbox" className="h-4 w-4" aria-label={`${r.label} in capitals`} checked={x.upper} disabled={off} onChange={(e) => setType(r.id, { upper: e.target.checked })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Part>

        <Part title="Buttons and links">
          <div className="flex flex-col gap-6">
            {(["primary", "secondary"] as const).map((id) => {
              const b = kit.buttons[id];
              const name = id === "primary" ? "Main button" : "Second button";
              return (
                <div key={id} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="aw-label">{name}</span>
                    <span className="aw-kit__spec aw-kit__btn-sample" aria-hidden="true">
                      <span style={{ background: b.bg, color: b.text, border: `1px solid ${b.border}`, borderRadius: b.radius, fontWeight: b.weight, padding: `${Math.round(b.padY * 0.6)}px ${Math.round(b.padX * 0.7)}px`, textTransform: b.upper ? "uppercase" : undefined }}>
                        {id === "primary" ? "Book a demo" : "Learn more"}
                      </span>
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <ColorField label="Fill" value={b.bg} disabled={off} onChange={(v) => setButton(id, { bg: v })} />
                    <ColorField label="Label" value={b.text} disabled={off} onChange={(v) => setButton(id, { text: v })} />
                    <ColorField label="Border" value={b.border} disabled={off} onChange={(v) => setButton(id, { border: v })} />
                  </div>
                  <div className="grid grid-cols-4 items-end gap-2">
                    <label className="flex flex-col gap-1">
                      <small className="text-muted">Corners</small>
                      <NumField label={`${name} corners`} value={b.radius} min={0} max={999} disabled={off} onChange={(v) => setButton(id, { radius: v })} />
                    </label>
                    <label className="flex flex-col gap-1">
                      <small className="text-muted">Weight</small>
                      <NumField label={`${name} weight`} value={b.weight} min={100} max={900} step={100} disabled={off} onChange={(v) => setButton(id, { weight: v })} />
                    </label>
                    <label className="flex flex-col gap-1">
                      <small className="text-muted">Padding</small>
                      <NumField label={`${name} side padding`} value={b.padX} min={8} max={48} disabled={off} onChange={(v) => setButton(id, { padX: v })} />
                    </label>
                    <label className="flex h-9 items-center gap-2 text-ui text-ink">
                      <input type="checkbox" className="h-4 w-4" checked={b.upper} disabled={off} onChange={(e) => setButton(id, { upper: e.target.checked })} />
                      Caps
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="grid items-end gap-2 sm:grid-cols-4">
            <ColorField label="Links" value={kit.link.color} disabled={off} onChange={(v) => set({ link: { ...kit.link, color: v } })} />
            <label className="flex h-9 items-center gap-2 text-ui text-ink">
              <input type="checkbox" className="h-4 w-4" checked={kit.link.underline} disabled={off} onChange={(e) => set({ link: { ...kit.link, underline: e.target.checked } })} />
              Underlined
            </label>
          </div>
        </Part>

        <Part title="Shape">
          <div className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Corners (px)</span>
              <input type="number" min={0} max={28} className="aw-input aw-num" value={kit.radius} disabled={off} onChange={(e) => set({ radius: Number(e.target.value) })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Card shadow</span>
              <input className="aw-input aw-num" value={kit.shadow} maxLength={160} disabled={off} placeholder="none" onChange={(e) => set({ shadow: e.target.value })} />
            </label>
          </div>
        </Part>

        <Part title="Article images">
          <ImageStyle auth={auth} kit={live} canEdit={canEdit} onChange={(imageStyle) => set({ imageStyle })} />
        </Part>

        <Part title="Voice">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Tone of voice</span>
              <input className="aw-input" value={kit.voice.tone.join(", ")} disabled={off} placeholder="Clear, warm, expert" onChange={(e) => set({ voice: { ...kit.voice, tone: e.target.value.split(",").map((t) => t.trim()).slice(0, 3) } })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="aw-label">Footer line</span>
              <input className="aw-input" value={kit.footer} maxLength={140} disabled={off} placeholder="hello@acme.com, acme.com" onChange={(e) => set({ footer: e.target.value })} />
            </label>
          </div>
        </Part>

        <Part title="Stylesheet">
          <div className="aw-frame flex flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-rule-faint px-4 py-2">
              <span className="aw-small">brand.css</span>
              <Copy text={kitCss(live)} label="Copy CSS" />
            </div>
            <pre className="aw-kit__css">{kitCss(live)}</pre>
          </div>
        </Part>

        {canEdit ? (
          <div className="aw-kit__save">
            <Button type="submit" variant="primary" disabled={busy || !changed}>
              Save
            </Button>
            {changed ? (
              <Button variant="secondary" onClick={() => setKit(null)}>
                Discard changes
              </Button>
            ) : null}
            <button type="button" className="aw-text-link ml-auto" onClick={() => (setKit(null), onLearn())}>
              Learn again{row.website ? ` from ${row.website}` : ""}
            </button>
          </div>
        ) : null}
      </form>
      <div className="flex flex-col gap-4 xl:sticky xl:top-6 xl:self-start">
        <KitSpecimen kit={live} />
        <KitCover kit={live} />
      </div>
    </div>
  );
}
