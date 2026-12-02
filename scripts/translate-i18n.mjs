// Translates the app's English messages into every other language with Claude (docs/i18n.md).
//   npm run i18n:translate-diff           new keys, and keys whose English changed since the last run
//   npm run i18n:translate-full           every key, in every language
//   npm run i18n:translate-new -- <code>  a new language, for example `-- sv` (add it to src/lib/locales.ts too)
// Needs ANTHROPIC_API_KEY. Writes src/messages/<code>.json and scripts/i18n-source.json (the English each run
// translated from, so the next diff run knows what changed). Review French and German by a native speaker before release.

import Anthropic from "@anthropic-ai/sdk";
import { jsonrepair } from "jsonrepair";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const DIR = new URL("../src/messages/", import.meta.url);
const SOURCE = new URL("i18n-source.json", import.meta.url);
const MODEL = process.env.I18N_MODEL || "claude-opus-5-5";
const BATCH = 80;

// One tone per language, written down once (docs/i18n.md).
const LANGS = {
  fr: "French. Formal \"vous\". French spacing: a space before : ; ? ! and inside « ».",
  de: "German. Formal \"Sie\". Nouns capitalized. Keep compounds readable.",
  es: "Spanish (Spain and Latin America both read it). Casual \"tú\".",
  it: "Italian. Casual \"tu\".",
  nl: "Dutch. Casual \"je\".",
  "pt-PT": "European Portuguese. Formal, no \"tu\": address the reader with verb forms and \"o seu\". Use Portugal's words (definições, palavra-passe, ecrã).",
  "pt-BR": "Brazilian Portuguese. \"Você\". Use Brazil's words (configurações, senha, tela).",
};

// Words that stay as written in every language.
const KEEP = ["Arrowsterr", "Zippie", "ChatGPT", "Claude", "Gemini", "Perplexity", "Google AI", "Google Analytics", "Slack", "API", "MCP", "Pro", "Prompt", "Prompts", "AEO", "GEO", "SEO"];

const read = (url) => JSON.parse(readFileSync(url, "utf8"));
const write = (url, obj) => writeFileSync(url, JSON.stringify(Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b))), null, 2) + "\n");
const slots = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

const [mode = "--diff", newLang] = process.argv.slice(2);
if (!["--diff", "--full", "--new-lang"].includes(mode)) throw new Error(`Unknown mode ${mode}. Use --diff, --full or --new-lang <code>.`);
if (mode === "--new-lang" && !newLang) throw new Error("Name the language: npm run i18n:translate-new -- <code>");
if (!process.env.ANTHROPIC_API_KEY) throw new Error("Set ANTHROPIC_API_KEY first.");

const en = read(new URL("en.json", DIR));
const before = existsSync(SOURCE) ? read(SOURCE) : {};
const client = new Anthropic();

async function translateBatch(lang, rule, entries) {
  const prompt = [
    `Translate these user interface strings from English for Arrowsterr, an app that shows brands how AI search engines mention them.`,
    `Language: ${rule}`,
    `Rules:`,
    `- Keep these exactly as written: ${KEEP.join(", ")}.`,
    `- Keep every {slot} exactly as written, untranslated.`,
    `- Short and plain, the way a polished app in this language says it. Match the length of the English where you can.`,
    `- Keep sentence case, ending punctuation and "&" as the English has them.`,
    `Reply with one JSON object only: the same keys, translated values.`,
    "",
    JSON.stringify(Object.fromEntries(entries), null, 2),
  ].join("\n");
  const res = await client.messages.create({ model: MODEL, max_tokens: 16000, messages: [{ role: "user", content: prompt }] });
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  const out = JSON.parse(jsonrepair(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
  const bad = entries.filter(([k, v]) => typeof out[k] !== "string" || !out[k].trim() || slots(out[k]) !== slots(v)).map(([k]) => k);
  return { out, bad };
}

async function run(lang) {
  const rule = LANGS[lang] ?? `${lang}. Pick the tone a polished app in this language uses.`;
  const file = new URL(`${lang}.json`, DIR);
  const have = existsSync(file) ? read(file) : {};
  const todo = Object.entries(en).filter(([k, v]) => mode !== "--diff" || !(k in have) || before[k] !== v);
  const next = Object.fromEntries(Object.entries(have).filter(([k]) => k in en));
  for (let i = 0; i < todo.length; i += BATCH) {
    let batch = todo.slice(i, i + BATCH);
    for (let attempt = 0; attempt < 2 && batch.length; attempt++) {
      const { out, bad } = await translateBatch(lang, rule, batch);
      for (const [k] of batch) if (!bad.includes(k)) next[k] = out[k];
      batch = batch.filter(([k]) => bad.includes(k));
    }
    if (batch.length) console.warn(`${lang}: left in English after two tries: ${batch.map(([k]) => k).join(", ")}`);
  }
  write(file, next);
  console.log(`${lang}: ${todo.length} translated, ${Object.keys(next).length} of ${Object.keys(en).length} keys`);
}

const langs = mode === "--new-lang" ? [newLang] : Object.keys(LANGS);
for (const lang of langs) await run(lang);
write(SOURCE, en);
