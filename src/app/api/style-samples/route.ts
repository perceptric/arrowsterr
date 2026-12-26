import { askClaude } from "@/lib/claude";
import { take } from "@/lib/entitlements";
import { NOT_READY } from "@/lib/errors";
import { errorResponse } from "@/lib/errorsServer";
import { meteredRoute } from "@/lib/meter";
import { TASK_COST } from "@/lib/plans";
import type { Profile } from "@/lib/db";
import { requireRole, takeAnswer } from "@/lib/serverAuth";
import { cardOf, MAX_SAMPLES, readPaste, sameSample, samplesText, STARTERS, tryPrompt } from "@/lib/styleSamples";
import { addSamples, ownPosts, ownSamples, samplesFor, starterSamples } from "@/lib/styleSamplesServer";
import { profileText } from "@/lib/writerBrief";
import { writerModel } from "@/lib/writerServer";

const err = (error: string, status = 400) => Response.json({ error }, { status });
const TRY_TOKENS = 1200;
const POSTS_SHOWN = 4;
export const maxDuration = 120;

// A brand's writing samples (src/lib/styleSamples.ts). Reads and writes go through the person's own access.
//   get: { brandId }              viewers: the brand's samples and the starter articles, as cards, and a few of its own posts to add
//   read: { brandId, id }         viewers: one sample's whole text
//   add: { brandId, input }       editors: links or pasted writing; each comes back saved, or with why not
//   remove: { brandId, id }       editors
//   try: { brandId, topic }       editors: an article's opening, written the way the samples are (TASK_COST.ai)
async function handle(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, ["get", "read"].includes(body.action) ? "viewer" : "editor");
  if ("denied" in auth) return auth.denied;
  const ws = String(body.workspaceId);
  const { data: brand } = await auth.sb.from("brands").select("id, workspace_id, name, profile").eq("id", String(body.brandId ?? "")).eq("workspace_id", ws).maybeSingle();
  if (!brand) return err("That brand is not in this workspace.", 404);
  const id = String(body.id ?? "");

  try {
    if (body.action === "get") {
      const [own, starters, posts] = await Promise.all([ownSamples(auth.sb, brand.id), starterSamples(), ownPosts(auth.sb, brand.id)]);
      const have = [...own.samples, ...own.failed].map((s) => s.url);
      return Response.json({ samples: own.samples.map(cardOf), failed: own.failed, starters: starters.map(cardOf), posts: posts.filter((p) => !have.some((h) => sameSample(h, p.url))).slice(0, POSTS_SHOWN) });
    }
    if (body.action === "read") {
      const list = id.startsWith("starter:") ? await starterSamples() : (await ownSamples(auth.sb, brand.id)).samples;
      const sample = list.find((s) => s.id === id);
      return sample ? Response.json({ sample }) : err("That sample is gone.", 404);
    }
    if (body.action === "add") {
      const { urls, text } = readPaste(String(body.input ?? ""));
      if (!urls.length && !text) return err("Paste links to articles, or the writing itself.");
      const out = await addSamples(auth.sb, brand as { id: string; workspace_id: string }, { urls: urls.slice(0, MAX_SAMPLES), text });
      return Response.json({ added: out.map((a) => ({ url: a.url, error: a.error, sample: a.sample ? cardOf(a.sample) : undefined })) });
    }
    if (body.action === "remove") {
      const { error } = await auth.sb.from("style_samples").delete().eq("id", id).eq("brand_id", brand.id);
      if (error) throw new Error(error.message);
      return Response.json({ ok: true });
    }
    if (body.action === "try") {
      const topic = String(body.topic ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
      if (topic.length < 3) return err("Say what the opening should be about.");
      const limited = await takeAnswer(auth.sb, ws);
      if (limited) return limited;
      const samples = await samplesFor(auth.sb, brand.id);
      const took = await take(ws, "tasks", TASK_COST.ai);
      if (!took.ok) return took.response;
      try {
        const { text } = await askClaude(tryPrompt(brand.name, topic, profileText((brand.profile ?? {}) as Profile)), { prefix: samplesText(samples), model: writerModel(), maxTokens: TRY_TOKENS });
        return Response.json({ text: text.trim(), like: samples.length });
      } catch (e) {
        await took.giveBack();
        throw e;
      }
    }
    return err("Unknown action.");
  } catch (e) {
    // Before 120_style_samples.sql runs there's no table: the starter articles still show.
    if (e instanceof Error && /style_samples/.test(e.message)) return Response.json({ samples: [], failed: [], posts: [], starters: STARTERS.map((s) => ({ id: `starter:${s.url}`, url: s.url, title: s.title, author: s.author, words: 0, opening: "" })), setup: NOT_READY });
    return errorResponse(e, "api/style-samples");
  }
}

export const POST = meteredRoute("writing samples", handle);
