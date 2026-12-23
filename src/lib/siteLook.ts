// What a site's home page says about itself, for Visitors' setup (docs/visitors.md): its name and what it's built with,
// so the wizard can pick the right steps before anyone is asked. Pure: the server reads the page (api/visitors, look).

import { pageMeta } from "./pageMeta.ts";

/** The site builders the setup has steps for (PLATFORMS in InstallGuide.tsx, but for "other"). */
export type Builder = "wordpress" | "shopify" | "webflow" | "wix" | "squarespace" | "framer" | "gtm";
export type SiteLook = { name: string; builder: Builder | null };

// A page that names its maker is believed first: a builder's own site can show another's logos and files.
const MADE_BY = /<meta(?=[^>]*\bname=["']generator["'])[^>]*\bcontent=["'](WordPress|Webflow|Framer|Wix\.com|Shopify|Squarespace)/i;
// Else the signs each builder leaves in the pages it serves, checked in this order: a Shopify theme can carry a Webflow
// export, and any of them can load images from an old WordPress, so WordPress goes last.
const SIGNS: [Builder, RegExp][] = [
  ["shopify", /<(?:script|link)\b[^>]*cdn\.shopify\.com|Shopify\.theme|\/cdn\/shop\//i],
  ["webflow", /\bdata-wf-(?:page|site)=/i],
  ["framer", /framerusercontent\.com\/sites\//i],
  ["wix", /static\.parastorage\.com/i],
  ["squarespace", /static1\.squarespace\.com|assets\.squarespace\.com|<!-- This is Squarespace/i],
  ["wordpress", /\/wp-content\/(?:themes|plugins)\/|\/wp-includes\//i],
];

/** What a page is built with. A site we can't name that loads Tag Manager says so, as that's its easiest way in. */
export function builderOf(html: string): Builder | null {
  const made = html.match(MADE_BY)?.[1]?.toLowerCase().replace(".com", "");
  if (made) return made as Builder;
  return SIGNS.find(([, sign]) => sign.test(html))?.[0] ?? (/googletagmanager\.com\/gtm\.js|\bGTM-[A-Z0-9]{4,10}\b/.test(html) ? "gtm" : null);
}

export function siteLook(html: string, url: string): SiteLook {
  const { siteName, title } = pageMeta(html, url);
  // "Acme | Invoices for small teams" is "Acme". A title that is one long line says no name.
  const first = title.split(/\s+[|–—·:-]\s+/)[0] ?? "";
  return { name: (siteName || (first.length <= 40 ? first : "")).slice(0, 80), builder: builderOf(html) };
}
