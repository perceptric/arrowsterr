"use client";

import { useState } from "react";
import { CMS } from "@/lib/cmsTypes";
import { SITES_SLUG } from "@/lib/contentRoutes";
import { GA4_LOGO, GSC_LOGO } from "../analytics/google";
import { CmsLogo } from "../CmsLogo";
import { Pop, useAnchoredPop } from "../Pickers";
import { Button } from "../ui";
import { goTo, I, Icon } from "./Cards";
import { useZippie } from "./ZippieContext";

// What Zippie can reach for the brand on screen: Google (Search Console, Analytics) and the website it publishes to.
// The plug in every chat box lists them, with a dot while one is missing. On Home, a strip on top of the chat box
// asks for the first one missing, until it's connected or closed on this device.

const GOOGLE = "/analytics";
const SITES = SITES_SLUG;

/** One line in the list: a logo, a name, and Connected or a Connect link. */
function Row({ logo, name, on, onConnect }: { logo: React.ReactNode; name: string; on: boolean; onConnect: () => void }) {
  return (
    <div className="zp-link">
      {logo}
      <span className="min-w-0 flex-1 truncate text-ink">{name}</span>
      {on ? (
        <span className="zp-link__on">
          <i aria-hidden="true" />
          Connected
        </span>
      ) : (
        <button type="button" className="aw-text-link" onClick={onConnect}>
          Connect
        </button>
      )}
    </div>
  );
}

const img = (src: string) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={src} alt="" width={18} height={18} className="shrink-0" />
);

/** The plug in the chat box and its list of integrations. */
export function ConnectionsButton() {
  const z = useZippie();
  const pop = useAnchoredPop();
  const l = z.links;
  const missing = Boolean(l && (!l.gsc || !l.sites.length));
  const go = (path: string) => {
    pop.close();
    goTo(path);
  };
  return (
    <>
      <button
        type="button"
        className="aw-iconbtn relative"
        aria-label={missing ? "Integrations, one not connected" : "Integrations"}
        title="Integrations"
        aria-expanded={Boolean(pop.anchor)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => pop.toggle(e.currentTarget)}
      >
        <Icon d={I.plug} size={16} />
        {missing ? <span className="zp-dot" aria-hidden="true" /> : null}
      </button>
      {pop.anchor ? (
        <Pop anchor={pop.anchor} onClose={pop.close} width={300} label="Integrations">
          {l ? (
            <div className="flex flex-col">
              <div className="aw-pop__group">Google</div>
              <Row logo={img(GSC_LOGO)} name="Search Console" on={l.gsc} onConnect={() => go(GOOGLE)} />
              <Row logo={img(GA4_LOGO)} name="Google Analytics 4" on={l.ga4} onConnect={() => go(GOOGLE)} />
              <div className="aw-pop__group">Website</div>
              {l.sites.length ? (
                l.sites.map((s) => <Row key={s.id} logo={<CmsLogo kind={s.kind} size={18} />} name={s.name || CMS.find((c) => c.id === s.kind)?.label || s.kind} on onConnect={() => go(SITES)} />)
              ) : (
                <Row logo={<CmsLogo kind="wordpress" size={18} />} name="Your website" on={false} onConnect={() => go(SITES)} />
              )}
              <div className="mt-1 border-t border-rule px-2 pt-2">
                <button type="button" className="aw-text-link text-note" onClick={() => go(SITES)}>
                  Publishing sites
                </button>
              </div>
            </div>
          ) : (
            <p className="px-2 py-1.5 text-note text-muted">Checking your integrations</p>
          )}
        </Pop>
      ) : null}
    </>
  );
}

const NUDGE = {
  gsc: { logo: GSC_LOGO, text: "Connect Google Search Console so Zippie can see your clicks and rankings.", path: GOOGLE },
  site: { logo: null, text: "Connect your website so Zippie can publish drafts and fix pages for you.", path: SITES },
} as const;
type Nudge = keyof typeof NUDGE;
const nudgeKey = (brand: string, which: Nudge) => `arrowsterr.nudge.${brand}.${which}`;
const closed = (key: string) => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};

/** The strip on top of Home's chat box: the first integration missing, with Connect and ✕. */
export function ConnectNudge() {
  const z = useZippie();
  const [shut, setShut] = useState<string[]>([]);
  const l = z.links;
  if (!l || !z.brandId) return null;
  const has: Record<Nudge, boolean> = { gsc: l.gsc, site: l.sites.length > 0 };
  const which = (Object.keys(NUDGE) as Nudge[]).find((w) => !has[w]);
  if (!which) return null;
  const key = nudgeKey(z.brandId, which);
  if (shut.includes(key) || closed(key)) return null;
  const n = NUDGE[which];
  return (
    <div className="zp-nudge">
      {n.logo ? img(n.logo) : <CmsLogo kind="wordpress" size={18} />}
      <span className="min-w-0 flex-1 text-ui text-ink">{n.text}</span>
      <Button size="sm" variant="ghost" onClick={() => goTo(n.path)}>
        Connect
      </Button>
      <button
        type="button"
        className="aw-iconbtn aw-iconbtn--sm"
        aria-label="Close"
        title="Close"
        onClick={() => {
          try {
            localStorage.setItem(key, "1");
          } catch {
            /* storage blocked: it closes for now */
          }
          setShut((x) => [...x, key]);
        }}
      >
        <Icon d={I.x} size={14} />
      </button>
    </div>
  );
}
