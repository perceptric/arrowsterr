// A brief item's shape, a brief as Markdown, and a document saved as a Word file. Pure, shared by the browser and tests.
import type { WriterBrief } from "./writerBrief.ts";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A Word file that opens editable in Word and Google Docs. */
export function wordFile(title: string, html: string) {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:Arial,sans-serif;font-size:11pt;line-height:1.5}h1{font-size:20pt}h2{font-size:15pt;margin-top:18pt}h3{font-size:12.5pt}h4{font-size:11pt}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:6pt;vertical-align:top;text-align:left}th{background:#f1f3f6}</style></head><body>${html}</body></html>`;
}

/** The research's sources a brief's Markdown lists. */
const MARKDOWN_SOURCES = 15;

/** A piece's brief as Markdown an AI can write from. */
export function briefMarkdown(keyword: string, b: WriterBrief): string {
  const lines: string[] = [`# Brief: ${keyword}`, "", `H1: ${b.h1}`];
  if (b.titles?.length) lines.push(`Title options: ${b.titles.join(" | ")}`);
  if (b.metaDescription) lines.push(`Meta description: ${b.metaDescription}`);
  if (b.slug) lines.push(`Slug: ${b.slug}`);
  if (b.wordTarget) lines.push(`Word target: about ${b.wordTarget}`);
  if (b.reader) lines.push(`Reader: ${b.reader}`);
  if (b.searchIntent) lines.push(`Search intent: ${b.searchIntent}`);
  if (b.angle) lines.push(`Angle: ${b.angle}`);
  if (b.job) lines.push(`The piece's job: ${b.job}`);
  lines.push("", "## Outline");
  lines.push(...(b.outline ?? []).flatMap((o) => [`### ${o.h2}`, ...(o.points ?? []).map((p) => `- ${p}`), ...(o.h3 ?? []).map((h) => `- H3: ${h.title}${h.points?.length ? ` (${h.points.join("; ")})` : ""}`)]));
  if (b.entities?.length) lines.push("", "## Names and terms to use", b.entities.join(", "));
  if (b.gaps?.length) lines.push("", "## What the top pages miss", ...b.gaps.map((g) => `- ${g}`));
  if (b.faqs?.length) lines.push("", "## FAQ", ...b.faqs.map((f) => `- ${f.question}`));
  if (b.internalLinks?.length) lines.push("", "## Internal links", ...b.internalLinks.map((l) => `- [${l.anchor}](${l.url}) in ${l.where}`));
  if (b.cta?.text) lines.push("", `## Call to action`, `${b.cta.text} (${b.cta.where})`);
  if (b.examples?.length) lines.push("", "## Examples to feature", ...b.examples.map((e) => `- ${e.name} (${e.url}): ${e.opener}`));
  if (b.checks?.length) lines.push("", "## Facts to check before stating them", ...b.checks.map((c) => `- ${c}`));
  const sources = (b.research?.sources ?? []).slice(0, MARKDOWN_SOURCES);
  if (sources.length) lines.push("", "## Sources the research read", ...sources.map((x) => `${x.n}. ${x.title || x.domain}: ${x.url}`));
  return lines.join("\n");
}
