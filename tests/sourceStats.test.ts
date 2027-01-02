import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, Run } from "../src/lib/chats.ts";
import { siteReach, siteTrend } from "../src/lib/sourceStats.ts";

const chat = (engine: string, sites: string[], brands: string[]): Chat => ({
  engine,
  prompt: "best crm",
  text: "x",
  error: null,
  sources: sites.map((d) => ({ url: `https://${d}/a`, title: null, domain: d })),
  brands: brands.map((name) => ({ name, position: 1, sentiment: 50 }) as Chat["brands"][number]),
});
const runs: Run[] = [
  { at: "2026-12-02T01:00:00Z", engines: [], chats: [chat("Claude", ["www.g2.com"], ["Acme"]), chat("ChatGPT", ["g2.com", "reddit.com"], [])] },
  { at: "2026-12-01T01:00:00Z", engines: [], chats: [chat("Claude", ["reddit.com"], ["acme"]), { ...chat("ChatGPT", ["g2.com"], []), text: "" }] },
];

test("siteTrend gives the share of each day's answers that cite a site, oldest day first", () => {
  const points = siteTrend(runs, ["g2.com", "reddit.com"], () => true);
  assert.deepEqual(points.map((p) => p.at), ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(points.map((p) => p.values), [{ "g2.com": 0, "reddit.com": 100 }, { "g2.com": 100, "reddit.com": 50 }]);
});

test("siteReach gives how often the brand is named beside a site, and who cites it", () => {
  const reach = siteReach(runs.flatMap((r) => r.chats).filter((c) => c.text), "Acme");
  assert.deepEqual(reach.get("g2.com"), { named: 50, engines: ["Claude", "ChatGPT"] });
  assert.deepEqual(reach.get("reddit.com"), { named: 50, engines: ["ChatGPT", "Claude"] });
});
