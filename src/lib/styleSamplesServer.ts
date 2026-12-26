import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cached, DAY } from "./cache";
import { articleSample } from "./pageText";
import { safeFetch } from "./safeFetch";
import { MAX_SAMPLE_CHARS, MAX_SAMPLES, MIN_WORDS, sameSample, STARTERS, wordCount, type StyleSample } from "./styleSamples";
import { cleanSettings } from "./writerSettings";

// A brand's writing samples (styleSamples.ts, 120_style_samples.sql): reading an article from its site, keeping the
// brand's list, and handing the writer the articles it writes like.

const COLS = "id, url, title, author, text, words";
const STARTER_DAYS = 90;

/** One article, read from its own site. safeFetch refuses private addresses. */
export async function readArticle(url: string): Promise<Omit<StyleSample, "id">> {
  const r = await safeFetch(url, { timeout: 20_000, maxBytes: 4_000_000 });
  if (!r.ok || !r.body) throw new Error(`Couldn't open this page (${r.error ?? `it answered ${r.status}`}). Paste the writing instead.`);
  const a = articleSample(r.body, MAX_SAMPLE_CHARS);
  if (a.words < MIN_WORDS) throw new Error("There's too little writing on this page to learn from. Paste the writing instead.");
  return { url, ...a };
}

/** The starter articles, read from their own sites and kept for 90 days. One that can't be read is left out. */
export async function starterSamples(): Promise<StyleSample[]> {
  const read = await Promise.all(
    STARTERS.map((s) =>
      cached(`style-sample:${s.url}`, STARTER_DAYS * DAY, () => readArticle(s.url))
        .then(({ data }): StyleSample => ({ ...data, id: `starter:${s.url}`, title: s.title, author: s.author }))
        .catch((e) => (console.error(`Starter sample ${s.url}:`, e instanceof Error ? e.message : e), null)),
    ),
  );
  return read.filter((s): s is StyleSample => s !== null);
}

/** The brand's own samples, oldest first. A link carried over from Tone of voice is read the first time it's needed. */
export async function ownSamples(db: SupabaseClient, brandId: string): Promise<{ samples: StyleSample[]; failed: { id: string; url: string; error: string }[] }> {
  const { data, error } = await db.from("style_samples").select(COLS).eq("brand_id", brandId).order("created_at").limit(MAX_SAMPLES);
  if (error) throw new Error(error.message);
  const failed: { id: string; url: string; error: string }[] = [];
  const samples = await Promise.all(
    ((data ?? []) as StyleSample[]).map(async (s) => {
      if (s.text || !s.url) return s;
      try {
        const a = await readArticle(s.url);
        // A viewer can't save it, so it's only read again next time.
        await db.from("style_samples").update({ title: a.title, author: a.author, text: a.text, words: a.words }).eq("id", s.id);
        return { ...s, ...a };
      } catch (e) {
        failed.push({ id: s.id, url: s.url, error: e instanceof Error ? e.message : String(e) });
        return s;
      }
    }),
  );
  return { samples: samples.filter((s) => s.text), failed };
}

/** The articles this brand's writing is written like: its own, or the starter articles until it has one. */
export async function samplesFor(db: SupabaseClient, brandId: string): Promise<StyleSample[]> {
  const { samples } = await ownSamples(db, brandId);
  const list = samples.length ? samples : await starterSamples();
  if (!list.length) throw new Error("None of the writing samples could be read. Add one in Brand, Writing style.");
  return list;
}

// A post on the brand's own site: matches "/blog/how-to-hire" and "/resources/guides/crm", rejects "/blog" and "/pricing".
const POST = /\/(blog|articles?|guides?|resources|insights|learn|news|journal|stories)\/[^?#]*[a-z0-9]+-[a-z0-9-]+\/?$/i;

const SHORT = /\b(ai|seo|geo|aeo|crm|b2b|roi|api)\b/g;

/** Posts on the brand's own site, from its sitemap, to offer as samples. The name comes from the address. */
export async function ownPosts(db: SupabaseClient, brandId: string): Promise<{ url: string; title: string }[]> {
  const { data } = await db.from("sites").select("pages").eq("brand_id", brandId).limit(1).maybeSingle();
  const pages = (data as { pages: { url?: unknown }[] | null } | null)?.pages ?? [];
  return pages
    .map((p) => String(p?.url ?? ""))
    .filter((u) => POST.test(u))
    .slice(0, 20)
    .map((url) => {
      const slug = url.replace(/[/?#]*$/, "").split("/").pop()!.replace(/\.\w+$/, "").replace(/-/g, " ").replace(SHORT, (w) => w.toUpperCase());
      return { url, title: slug.charAt(0).toUpperCase() + slug.slice(1) };
    });
}

/** Whether the brand writes from its samples, or still from the writing rules (writer_settings). */
export async function samplesOn(db: SupabaseClient, brandId: string): Promise<boolean> {
  const { data } = await db.from("writer_settings").select("settings").eq("brand_id", brandId).maybeSingle();
  return cleanSettings((data as { settings?: unknown } | null)?.settings).samples;
}

/** Whether Zippie writes from samples in this chat: the brand on screen does or, with none picked, any brand does. */
export async function chatSamplesOn(db: SupabaseClient, ws: string, brand: string | null): Promise<boolean> {
  const [brands, rows] = await Promise.all([db.from("brands").select("id, name").eq("workspace_id", ws), db.from("writer_settings").select("brand_id, settings").eq("workspace_id", ws)]);
  const on = new Set(((rows.data ?? []) as { brand_id: string; settings: unknown }[]).filter((r) => cleanSettings(r.settings).samples).map((r) => r.brand_id));
  const all = (brands.data ?? []) as { id: string; name: string }[];
  const picked = brand ? all.find((b) => b.name.toLowerCase() === brand.toLowerCase()) : undefined;
  return picked ? on.has(picked.id) : all.some((b) => on.has(b.id));
}

export type Added = { sample?: StyleSample; url: string; error?: string };

/** Read and save links or pasted writing. Each link stands alone: one that fails says why and the rest are kept. */
export async function addSamples(db: SupabaseClient, brand: { id: string; workspace_id: string }, input: { urls: string[]; text: string }): Promise<Added[]> {
  const { data, error } = await db.from("style_samples").select("id, url").eq("brand_id", brand.id);
  if (error) throw new Error(error.message);
  const have = (data ?? []) as { url: string }[];
  let room = MAX_SAMPLES - have.length;
  const full = `A brand can have ${MAX_SAMPLES} samples. Remove one to make room.`;
  const save = async (a: Omit<StyleSample, "id">): Promise<Added> => {
    const row = { ...a, brand_id: brand.id, workspace_id: brand.workspace_id };
    const { data: made, error: e } = await db.from("style_samples").insert(row).select(COLS).single();
    if (e) return { url: a.url, error: e.code === "23505" ? "This article is already here." : "Couldn't save it. Try again." };
    return { url: a.url, sample: made as StyleSample };
  };
  if (input.text) {
    if (wordCount(input.text) < MIN_WORDS) return [{ url: "", error: `Paste at least ${MIN_WORDS} words, or links to articles.` }];
    if (room < 1) return [{ url: "", error: full }];
    const text = input.text.slice(0, MAX_SAMPLE_CHARS);
    const first = text.split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "").trim() ?? "";
    // A short first line is the title. Otherwise its opening words name it.
    const title = wordCount(first) <= 14 ? first : `${first.split(/\s+/).slice(0, 8).join(" ")}…`;
    return [await save({ url: "", title: title.slice(0, 200), author: "", text, words: wordCount(text) })];
  }
  return Promise.all(
    input.urls.map(async (url): Promise<Added> => {
      if (have.some((h) => sameSample(h.url, url))) return { url, error: "This article is already here." };
      if (room-- < 1) return { url, error: full };
      try {
        return await save(await readArticle(url));
      } catch (e) {
        return { url, error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );
}
