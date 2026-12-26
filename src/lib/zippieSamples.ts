import "server-only";

// Zippie's tools for a brand's writing samples (styleSamples.ts): the articles its writing is written like.

import { ToolError } from "./mcp/protocol";
import { CHAT_SAMPLES, MAX_SAMPLES, readPaste, samplesText } from "./styleSamples";
import { addSamples, samplesFor } from "./styleSamplesServer";
import { brandOf } from "./zippieBrand";
import type { ZippieTool } from "./zippieTools";

const MAX_PASTE = 60_000;

export const SAMPLE_TOOLS: ZippieTool[] = [
  {
    name: "get_writing_samples",
    label: "Reading the writing samples",
    description: "The articles a brand's writing is written like: its own samples or, until it has one, the default ones. Read them before writing or rewriting an article, page or section for the brand, then write the way they're written.",
    input_schema: { type: "object", properties: { brand: { type: "string", description: "Brand name or domain. Leave out for the brand picked in the app." } } },
    async run(ctx, args) {
      const brand = await brandOf(ctx, args.brand);
      const samples = await samplesFor(ctx.db, brand.id);
      return { brand: brand.name, default_samples: samples[0].id.startsWith("starter:"), samples: samplesText(samples, CHAT_SAMPLES) };
    },
  },
  {
    name: "add_writing_samples",
    label: "Saving the writing samples",
    description: `Save articles the person likes the style of, so everything written for the brand is written like them. Give links to articles, or the writing itself. A brand can have ${MAX_SAMPLES}. The person sees and removes them in Settings, Writing style (/settings/writing-style).`,
    input_schema: { type: "object", properties: { links: { type: "array", items: { type: "string" }, description: "Links to articles." }, text: { type: "string", description: "Writing the person pasted, when it isn't on a public page." }, brand: { type: "string" } } },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can add writing samples.");
      const brand = await brandOf(ctx, args.brand);
      const { urls } = readPaste((Array.isArray(args.links) ? args.links : []).map(String).join("\n"));
      const text = String(args.text ?? "").trim().slice(0, MAX_PASTE);
      if (!urls.length && !text) throw new ToolError("Give links to articles, or the writing itself.");
      const row = { id: brand.id, workspace_id: ctx.ws };
      const added = [...(urls.length ? await addSamples(ctx.db, row, { urls: urls.slice(0, MAX_SAMPLES), text: "" }) : []), ...(text ? await addSamples(ctx.db, row, { urls: [], text }) : [])];
      return { brand: brand.name, saved: added.filter((a) => a.sample).map((a) => ({ title: a.sample!.title, url: a.url, words: a.sample!.words })), not_saved: added.filter((a) => a.error).map((a) => ({ url: a.url, why: a.error })) };
    },
  },
];
