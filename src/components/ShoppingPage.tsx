"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RunAuth } from "@/lib/runner";
import type { ShopMode, ShopReason } from "@/lib/shopDetect";
import { askConfirm } from "./Dialogs";
import { BrandLogo } from "./BrandLogo";
import { EmptyScreen } from "./Figure";
import { Dropdown } from "./Pickers";
import { post } from "./research/shared";
import { NavIcon } from "./NavIcon";
import { Wizard } from "./Wizard";
import { appMark, ListPicture } from "./WizardPictures";
import { Button, buttonClass, ErrorNote, favicon, Thinking } from "./ui";
import { ShoppingReport } from "./ShoppingReport";
import { FeedHealth } from "./FeedHealth";
import { errorText } from "@/lib/errors";

// AI Shopping (docs/ai-shopping-plan.md). Phase 2: the switch, the Catalog side panel and the product list.

type BrandRef = { id: string; name: string; domain: string };
type Source = { id: string; kind: "shopify" | "woocommerce" | "merchant" | "csv"; name: string | null; account: string | null; email: string | null; status: "new" | "syncing" | "ok" | "error"; error: string | null; products: number; variants: number; synced_at: string | null };
type Product = { id: string; title: string; url: string | null; image: string | null; price_min: number | null; price_max: number | null; currency: string | null; in_stock: boolean | null; variants: number };
type ReviewGroup = { keys: string[]; title: string; seller: string | null; price: number | null; image: string | null; engine: string; cards: number; score: number; suggestion: { productId: string; title: string; image: string | null; price: number | null } | null };
export type ShopState = {
  aliases?: string[];
  retailers?: string[];
  floor?: number | null;
  mode: ShopMode;
  on: boolean;
  auto: { on: boolean; reason: ShopReason | null; checkedAt: string | null };
  sources: Source[];
  shopifyStores: { id: string; name: string }[];
  wordpressSites?: { id: string; name: string }[];
  merchantReady: boolean;
  products: Product[];
};

const REASON: Record<ShopReason, string> = { store: "Store connected", site: "Products on the site", answers: "Products in AI answers", cards: "Cards name the brand" };

export function useShop(auth: RunAuth, brandId: string) {
  const [state, setState] = useState<ShopState | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      setState(await post<ShopState>(auth, "/api/shop", { action: "state", brandId }));
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, [auth, brandId]);
  useEffect(() => {
    let live = true;
    post<ShopState>(auth, "/api/shop", { action: "state", brandId })
      .then((s) => live && setState(s))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [auth, brandId]);
  const act = useCallback((action: string, body: Record<string, unknown> = {}) => post<Record<string, unknown>>(auth, "/api/shop", { action, brandId, ...body }), [auth, brandId]);
  return { state, error, reload, act };
}

// ─────────────── Settings › Brand › AI Shopping ───────────────

export function ShoppingSwitch({ auth, brand, canEdit }: { auth: RunAuth; brand: BrandRef; canEdit: boolean }) {
  const { state, error, reload, act } = useShop(auth, brand.id);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState("");
  if (!state) return error ? <ErrorNote error={error} /> : <Thinking text="Getting your shopping data..." />;
  const pick = async (mode: ShopMode) => {
    setBusy(true);
    setFail("");
    try {
      await act("mode", { mode });
      await reload();
    } catch (e) {
      setFail(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-col gap-4">
      {fail ? <ErrorNote error={fail} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex flex-col gap-1">
          <span className="text-read text-ink">Track product cards in ChatGPT and Google AI Mode</span>
          {state.mode === "auto" ? (
            <span className="aw-small">
              {state.on ? "On now. " : "Off now. "}
              {state.auto.on && state.auto.reason ? REASON[state.auto.reason] : state.auto.checkedAt ? "No products found" : "Checking"}
            </span>
          ) : null}
        </span>
        <Dropdown label="AI Shopping" className="aw-dropdown--bar" value={state.mode} disabled={busy || !canEdit} onChange={pick} options={[{ id: "auto", label: "Auto" }, { id: "on", label: "On" }, { id: "off", label: "Off" }]} />
      </div>
      <Aliases key={(state.aliases ?? []).join("|")} saved={state.aliases ?? []} canEdit={canEdit} onSave={async (aliases) => (await act("aliases", { aliases }), await reload())} />
    </section>
  );
}

/** Other names the brand goes by on product cards ("Fenty" for Fenty Beauty). */
function Aliases({ saved, canEdit, onSave }: { saved: string[]; canEdit: boolean; onSave: (aliases: string[]) => Promise<void> }) {
  const [text, setText] = useState(saved.join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = text.split(",").map((x) => x.trim()).filter(Boolean);
  const changed = list.join("|") !== saved.join("|");
  return (
    <div className="flex flex-col gap-3 border-t border-rule-faint pt-5">
      <h2 className="aw-h4">Other names</h2>
      <p className="aw-small">Names your brand goes by on product cards, separated by commas.</p>
      {error ? <ErrorNote error={error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <input className="aw-input min-w-0 flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="Fenty, Fenty by Rihanna" aria-label="Other names" disabled={!canEdit || busy} />
        {canEdit ? (
          <Button
            variant="primary"
            disabled={busy || !changed}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await onSave(list);
              } catch (e) {
                setError(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Your retailers (stores not on the list show as resellers) and your price floor, as a percent of your price. */
function StoreRules({ retailers, floor, canEdit, onSave }: { retailers: string[]; floor: number | null; canEdit: boolean; onSave: (retailers: string[], floor: number | null) => Promise<void> }) {
  const [list, setList] = useState(retailers);
  const [name, setName] = useState("");
  const [pct, setPct] = useState(floor ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = list.join("|") !== retailers.join("|") || (pct || null) !== floor;
  const addName = () => {
    const n = name.trim();
    if (n && !list.some((x) => x.toLowerCase() === n.toLowerCase())) setList([...list, n]);
    setName("");
  };
  return (
    <section className="flex flex-col gap-4 border-t border-rule pt-4">
      {error ? <ErrorNote error={error} /> : null}
      <div className="flex flex-col gap-2">
        <span className="aw-label">Retailers</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {list.map((r) => (
            <span key={r} className="inline-flex items-center gap-1.5 rounded-aw border border-rule px-2 py-1 text-note text-ink">
              {r}
              {canEdit ? (
                <button type="button" aria-label={`Remove ${r}`} title="Remove" className="text-muted" onClick={() => setList(list.filter((x) => x !== r))}>
                  <svg className="aw-icon size-3" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              ) : null}
            </span>
          ))}
          {canEdit ? (
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                addName();
              }}
            >
              <input className="aw-input h-8 w-36 py-1 text-note" value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a store" aria-label="Add a retailer" />
            </form>
          ) : null}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="aw-label">Price floor</span>
          <span className={`aw-tag ${pct ? "aw-tag--pos" : ""}`}>{pct ? `${pct}% of your price` : "Off"}</span>
        </div>
        <input type="range" min={0} max={100} step={5} value={pct} disabled={!canEdit} onChange={(e) => setPct(Number(e.target.value))} aria-label="Price floor, percent of your price" className="w-full accent-[var(--signal)]" />
      </div>
      {canEdit && changed ? (
        <div className="flex justify-end">
          <Button
            variant="secondary" size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await onSave(name.trim() ? [...list, name.trim()] : list, pct || null);
                setName("");
              } catch (e) {
                setError(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** A score as a ring, for "Is this yours?". */
function Ring({ value }: { value: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const pct = Math.round(value * 100);
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" role="img" aria-label={`${pct}% sure`} className="shrink-0">
      <circle cx="20" cy="20" r={r} fill="none" className="stroke-rule" strokeWidth="4" />
      <circle cx="20" cy="20" r={r} fill="none" className={value >= 0.8 ? "stroke-pos" : "stroke-warn"} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(c * value).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 20 20)" />
      <text x="20" y="24" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="currentColor">
        {pct}%
      </text>
    </svg>
  );
}

const Picture = ({ src }: { src: string | null }) =>
  src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="size-12 shrink-0 rounded-aw border border-rule object-cover" loading="lazy" />
  ) : (
    <span className="size-12 shrink-0 rounded-aw bg-surface-2" />
  );

/** "Is this yours?": cards that might be the brand's products, each with one click to say yes or not ours. */
function Review({ auth, brand, canEdit, products }: { auth: RunAuth; brand: BrandRef; canEdit: boolean; products: Product[] }) {
  const [groups, setGroups] = useState<ReviewGroup[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [pick, setPick] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    post<{ groups: ReviewGroup[] }>(auth, "/api/shop", { action: "review", brandId: brand.id })
      .then((d) => live && setGroups(d.groups))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [auth, brand.id]);
  if (!groups?.length && !error) return null;
  async function answer(g: ReviewGroup, productId: string | null) {
    const id = g.keys[0];
    setBusy(id);
    setError("");
    try {
      await post(auth, "/api/shop", { action: "decide", brandId: brand.id, keys: g.keys, productId });
      setGroups((list) => (list ?? []).filter((x) => x.keys[0] !== id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <span className="aw-label">Is this yours?</span>
        {groups?.length ? <span className="aw-tag aw-tag--warn">{groups.length}</span> : null}
      </div>
      {error ? <ErrorNote error={error} /> : null}
      {(groups ?? []).map((g) => {
        const id = g.keys[0];
        const chosen = g.suggestion?.productId ?? pick[id] ?? "";
        return (
          <div key={id} className="aw-frame flex flex-col gap-3 p-3">
            <div className="flex items-center gap-3">
              <Picture src={g.image} />
              <Ring value={g.score} />
              <Picture src={g.suggestion?.image ?? null} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-note">
                <span className="break-words font-medium text-ink">{g.title}</span>
                <span className="text-muted">{[g.seller, g.price !== null ? `$${g.price}` : null, g.cards > 1 ? `${g.cards} cards` : null].filter(Boolean).join(", ")}</span>
                {g.suggestion ? <span className="break-words text-muted">{g.suggestion.title}?</span> : null}
              </div>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {!g.suggestion ? (
                  <Dropdown label="Which product" value={pick[id] ?? ""} onChange={(v) => setPick((x) => ({ ...x, [id]: v }))} className="aw-dropdown--sm min-w-0 max-w-full" placeholder="Pick a product" options={products.map((p) => ({ id: p.id, label: p.title }))} />
                ) : null}
                <button type="button" className="aw-iconbtn" aria-label="Not ours" title="Not ours" disabled={busy === id} onClick={() => answer(g, null)}>
                  <svg className="aw-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
                <Button variant="secondary" size="sm" disabled={busy === id || !chosen} onClick={() => answer(g, chosen)}>
                  Yes, ours
                </Button>
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

// ─────────────── The Catalog setup page ───────────────

function SourceStatus({ s }: { s: Source }) {
  if (s.status === "error") return <span className="aw-tag aw-tag--neg">Needs attention</span>;
  if (s.status === "syncing" || (s.status === "new" && s.kind !== "merchant")) return <span className="aw-tag aw-tag--muted">Reading products</span>;
  if (s.status === "new") return <span className="aw-tag aw-tag--muted">Pick an account</span>;
  return <span className="aw-tag aw-tag--pos">{s.products.toLocaleString()} products</span>;
}

/** The connected site to read products from: one button, with a picker when there are several. */
function PickSite({ label, sites, busy, onUse }: { label: string; sites: { id: string; name: string }[]; busy: boolean; onUse: (id: string) => void }) {
  const [id, setId] = useState(sites[0].id);
  return (
    <>
      {sites.length > 1 ? <Dropdown label={label} value={id} onChange={setId} className="aw-dropdown--sm" options={sites.map((s) => ({ id: s.id, label: s.name }))} /> : null}
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => onUse(id)}>
        {sites.length > 1 ? "Use this one" : `Use ${sites[0].name}`}
      </Button>
    </>
  );
}

export function CatalogPanel({ auth, brand, canEdit, onClose, onPublishing, notice }: { auth: RunAuth; brand: BrandRef; canEdit: boolean; onClose: () => void; onPublishing: () => void; notice?: string }) {
  const { state, error, reload, act } = useShop(auth, brand.id);
  const [busy, setBusy] = useState("");
  const [fail, setFail] = useState("");
  const [accounts, setAccounts] = useState<{ id: string; name: string }[] | null>(null);
  const [account, setAccount] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const src = (k: Source["kind"]) => state?.sources.find((s) => s.kind === k) ?? null;
  const merchant = src("merchant");

  // Keep reading while a source is syncing.
  const syncing = state?.sources.some((s) => s.status === "syncing" || (s.status === "new" && s.kind !== "merchant"));
  useEffect(() => {
    if (!syncing) return;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [syncing, reload]);
  // Signed in to Merchant Center with more than one account: list them.
  const needsAccount = Boolean(merchant && !merchant.account);
  useEffect(() => {
    if (!needsAccount || !canEdit) return;
    act("accounts")
      .then((d) => {
        const list = (d.accounts as { id: string; name: string }[]) ?? [];
        setAccounts(list);
        setAccount(list[0]?.id ?? "");
      })
      .catch((e) => setFail(errorText(e)));
  }, [needsAccount, canEdit, act]);

  async function run(name: string, fn: () => Promise<unknown>) {
    setBusy(name);
    setFail("");
    try {
      await fn();
      await reload();
    } catch (e) {
      setFail(errorText(e));
    } finally {
      setBusy("");
    }
  }
  const remove = async (s: Source, label: string) => {
    if (await askConfirm({ title: `Remove ${label}?`, text: "Its products leave the catalog.", action: "Remove", danger: true, about: { icon: "bag", kind: "Catalog", name: label } })) await run(`rm-${s.id}`, () => act("remove", { sourceId: s.id }));
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    await run("csv", async () => act("csv", { text: await f.text(), name: f.name }));
    if (file.current) file.current.value = "";
  };

  const tile = (logo: React.ReactNode, title: string, s: Source | null, body: React.ReactNode, label: string) => (
    <div className="aw-frame flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2.5">
        {logo}
        <span className="min-w-0 flex-1 text-lead font-medium text-ink">{title}</span>
        {s ? <SourceStatus s={s} /> : null}
      </div>
      {s?.error ? <ErrorNote error={s.error} className="text-note" /> : null}
      {s && s.name && s.kind !== "csv" ? <span className="aw-small">{s.name}</span> : null}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          {body}
          {s ? (
            <>
              {s.kind !== "csv" && s.status !== "syncing" && (s.kind !== "merchant" || s.account) ? (
                <Button variant="secondary" size="sm" disabled={Boolean(busy)} onClick={() => run(`sync-${s.id}`, () => act("sync", { sourceId: s.id }))}>
                  Sync now
                </Button>
              ) : null}
              <button type="button" className="aw-text-link text-ui" disabled={Boolean(busy)} onClick={() => remove(s, label)}>
                Remove
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const shopify = src("shopify");
  const woo = src("woocommerce");
  const csv = src("csv");
  const total = state?.sources.reduce((n, s) => n + s.products, 0) ?? 0;
  return (
    <Wizard
      icon="bag"
      name="Catalog"
      about={brand.name}
      title={total || !state ? "Catalog" : "Where are your products?"}
      sub={total ? `${total.toLocaleString()} products. Arrowsterr looks for them in AI Shopping answers.` : "Arrowsterr reads them, then looks for them in AI Shopping answers."}
      size="lg"
      stage={<ListPicture title={brand.name} count={total ? `${total.toLocaleString()} products` : "Products"} rows={(state?.products ?? []).slice(0, 8).map((p) => ({ icon: p.image ? appMark(p.image, p.title) : <NavIcon name="bag" />, name: p.title }))} />}
      onClose={onClose}
      footer={
        total ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : null
      }
    >
      {!state ? (
        error ? <ErrorNote error={error} /> : <Thinking text="Getting your products..." />
      ) : (
        <div className="flex flex-col gap-4">
          {notice ? <div className="aw-callout">{notice}</div> : null}
          {fail || error ? <ErrorNote error={fail || error} /> : null}
          {state.products.length ? <Review auth={auth} brand={brand} canEdit={canEdit} products={state.products} /> : null}

          {tile(
            <BrandLogo src={favicon("shopify.com")} name="Shopify" size={22} />,
            "Shopify",
            shopify,
            shopify ? null : state.shopifyStores.length ? (
              <PickSite label="Shopify store" sites={state.shopifyStores} busy={Boolean(busy)} onUse={(connectionId) => run("shopify", () => act("shopify", { connectionId }))} />
            ) : (
              <Button variant="secondary" size="sm" onClick={onPublishing}>
                Connect Shopify
              </Button>
            ),
            "Shopify",
          )}

          {woo || state.wordpressSites?.length
            ? tile(
                <BrandLogo src={favicon("woocommerce.com")} name="WooCommerce" size={22} />,
                "WooCommerce",
                woo,
                woo ? null : <PickSite label="WordPress site" sites={state.wordpressSites ?? []} busy={Boolean(busy)} onUse={(connectionId) => run("woocommerce", () => act("woocommerce", { connectionId }))} />,
                "WooCommerce",
              )
            : null}

          {tile(
            <BrandLogo src={favicon("google.com")} name="Google Merchant Center" size={22} />,
            "Google Merchant Center",
            merchant,
            !merchant ? (
              <Button
                variant="secondary" size="sm"
                disabled={Boolean(busy) || !state.merchantReady}
                onClick={() =>
                  run("merchant", async () => {
                    const d = await act("merchant", { back: `${window.location.pathname}?catalog=open` });
                    window.location.href = String(d.url);
                  })
                }
              >
                Connect Merchant Center
              </Button>
            ) : needsAccount ? (
              accounts === null ? (
                <Thinking text="Loading accounts..." />
              ) : accounts.length ? (
                <>
                  <Dropdown label="Merchant Center account" value={account} onChange={setAccount} className="aw-dropdown--sm" options={accounts.map((a) => ({ id: a.id, label: a.name }))} />
                  <Button variant="secondary" size="sm" disabled={Boolean(busy) || !account} onClick={() => run("account", () => act("account", { account }))}>
                    Use this account
                  </Button>
                </>
              ) : (
                <span className="aw-small">No Merchant Center accounts on {merchant.email ?? "this Google account"}.</span>
              )
            ) : null,
            "Merchant Center",
          )}

          {tile(
            <span className="grid size-[22px] place-items-center rounded-aw bg-surface-2 text-muted" aria-hidden="true">
              <svg className="aw-icon size-3.5" viewBox="0 0 24 24">
                <path d="M12 16V5M7 10l5-5 5 5M5 19h14" />
              </svg>
            </span>,
            "CSV",
            csv,
            <>
              <input ref={file} type="file" accept=".csv,.tsv,text/csv,text/plain" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
              <button type="button" className={buttonClass("secondary", "sm")} disabled={Boolean(busy)} onClick={() => file.current?.click()}>
                {busy === "csv" ? "Reading..." : csv ? "Replace file" : "Upload CSV"}
              </button>
            </>,
            "the CSV",
          )}
          {state.products.length ? <StoreRules key={`${(state.retailers ?? []).join("|")}:${state.floor ?? ""}`} retailers={state.retailers ?? []} floor={state.floor ?? null} canEdit={canEdit} onSave={async (retailers, floor) => (await act("settings", { retailers, floor }), await reload())} /> : null}
        </div>
      )}
    </Wizard>
  );
}

// ─────────────── The page ───────────────

export function ShoppingPage({ auth, brand, canEdit, onPublishing }: { auth: RunAuth; brand: BrandRef; canEdit: boolean; onPublishing: () => void }) {
  const { state, error, reload } = useShop(auth, brand.id);
  // Back from Merchant Center's sign-in: open the panel and say how it went, then tidy the address.
  const [back] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search)));
  const result = back?.get("catalog");
  const [open, setOpen] = useState(Boolean(result));
  const [notice] = useState(result === "error" ? (back?.get("reason") ?? "Could not connect.") : result === "connected" ? "Merchant Center connected." : "");
  useEffect(() => {
    if (result) window.history.replaceState(null, "", window.location.pathname);
  }, [result]);

  const close = useCallback(() => {
    setOpen(false);
    reload();
  }, [reload]);
  const panel = open ? <CatalogPanel auth={auth} brand={brand} canEdit={canEdit} onClose={close} onPublishing={onPublishing} notice={notice} /> : null;

  if (!state) return error ? <ErrorNote error={error} /> : <Thinking text="Getting your shopping data..." />;
  if (!state.products.length) {
    const reading = state.sources.some((s) => s.status === "syncing" || s.status === "new");
    return (
      <div className="flex flex-col gap-5">
        <h1 className="sr-only">AI Shopping</h1>
        {panel}
        <EmptyScreen
          figure="basket"
          title={reading ? "Product sync" : "AI Shopping"}
          action={
            canEdit ? (
              <Button variant="primary" onClick={() => setOpen(true)}>
                {state.sources.length ? "Open catalog" : "Connect a store"}
              </Button>
            ) : undefined
          }
        >
          {reading ? "Reading your products." : "Track your products in AI answers."} See which products ChatGPT and Google AI Mode show, where and at what price.
        </EmptyScreen>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {panel}
      <ShoppingReport auth={auth} brand={brand} canEdit={canEdit} onCatalog={() => setOpen(true)} />
      <FeedHealth key={state.sources.map((s) => `${s.id}:${s.status}:${s.synced_at ?? ""}`).join("|")} auth={auth} brandId={brand.id} canEdit={canEdit} onCatalog={() => setOpen(true)} />
    </div>
  );
}
