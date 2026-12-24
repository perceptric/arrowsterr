import "server-only";
import { askClaude, askJson } from "./claude";
import type { Profile } from "./db";
import { cleanProfile, cleanTopics, PLAN_PROMPT, PLAN_SCHEMA, RESEARCH_PROMPT, type PickedTopic } from "./onboarding";
import { fetchSitePages, logoFor } from "./site";

/** Reads a brand's website and the web around it: its name, logo, business and topics. For onboarding and for filling in Knowledge. */
export async function researchBrand(site: { url: string; domain: string }): Promise<{ name: string; logo: string; profile: Profile; topics: PickedTopic[] }> {
  const page = await fetchSitePages(site.url);
  // Pass 1 searches the web for the offering, buyers and competitors. Pass 2 writes the business and its topics as fixed JSON.
  const { text: notes } = await askClaude(RESEARCH_PROMPT(site.url, page.title, page.desc, page.text || "Not available. Look the company up on the web."), {
    searches: 3,
    maxTokens: 5000,
  });
  const data = await askJson<Record<string, unknown>>(PLAN_PROMPT(site.url, notes, page.text), PLAN_SCHEMA, { maxTokens: 6000 });
  const name = (typeof data.name === "string" && data.name.trim()) || page.siteName || site.domain;
  return { name, logo: page.icon || logoFor(site.domain), profile: cleanProfile(data), topics: cleanTopics(data.topics, name) };
}
