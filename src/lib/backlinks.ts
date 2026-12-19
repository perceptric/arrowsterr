// Backlink research: who links to a site or page. Shared by the API route and the Research page.

/** One month of a site's links, oldest first. */
export type BacklinkMonth = { month: string; backlinks: number; domains: number; newDomains: number; lostDomains: number };

export type ReferringDomain = { domain: string; rank: number | null; backlinks: number; firstSeen: string | null; spam: number | null };

export type BacklinkRow = {
  from: string;
  domain: string;
  title: string | null;
  to: string | null;
  anchor: string;
  follow: boolean;
  type: string;
  firstSeen: string | null;
  rank: number | null;
};

export type AnchorRow = { anchor: string; domains: number; backlinks: number; firstSeen: string | null };

/** A count in a breakdown, like "blogs" and 30,492. */
export type Share = { name: string; count: number };

export type BacklinkReport = {
  target: string;
  scope: "domain" | "page";
  rank: number | null; // 0 to 100
  backlinks: number;
  domains: number;
  followedDomains: number;
  followedLinks: number;
  broken: number;
  sources: Share[]; // the kinds of sites links come from: blogs, news, ecommerce...
  countries: Share[]; // two-letter codes
  spam: number | null; // 0 to 100
  firstSeen: string | null;
  history: BacklinkMonth[];
  referring: ReferringDomain[];
  links: BacklinkRow[];
  anchors: AnchorRow[];
  cost: number;
  cached: boolean;
};

/** Rows each list loads. */
export const BACKLINK_ROWS = 100;
