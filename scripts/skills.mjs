// Writes src/lib/skillText.ts from the writing skills in skills/ (docs/agentic-writing.md, section 6).
// Each skill keeps its LICENSE (MIT, or Apache 2.0, see skills/README.md) next to it. Run after changing a file in skills/: node scripts/skills.mjs
import { readFileSync, writeFileSync } from "node:fs";

const SKILLS = {
  humanizer: ["humanizer/SKILL.md"],
  antiAi: ["anti-ai-writing/SKILL.md"],
  enforcer: ["writing-enforcer/SKILL.md", "writing-enforcer/ai-pattern-taxonomy.md"],
  claims: ["claim-boundary-checker/SKILL.md", "claim-boundary-checker/classification.md"],
  proofread: ["proofread/SKILL.md"],
  // The polish pass (voice check and copyedit, writerPolish.ts).
  proseshape: ["proseshape/SKILL.md"],
  brandReview: ["brand-review/SKILL.md"],
  plain: ["plain-language/SKILL.md"],
  orwell: ["orwells-rules/SKILL.md"],
  redline: ["redline-edit/SKILL.md", "redline-edit/wordy-phrases.md"],
  // Added with the Writer's settings (writerSettings.ts): people turn each one on or off.
  humanizeWriting: ["humanize-writing/SKILL.md", "humanize-writing/patterns.md", "humanize-writing/examples.md"],
  proofCheck: ["copy-proof-check/SKILL.md", "copy-proof-check/proof-types.md"],
  copyEdit: ["copy-edit/SKILL.md", "copy-edit/edit-rules.md", "copy-edit/stock-phrasing.md", "copy-edit/claims.md"],
  answerReady: ["answer-readiness/SKILL.md"],
  paragraphs: ["paragraph-structure/SKILL.md"],
  usefulAction: ["useful-action/SKILL.md"],
};
const read = (f) => readFileSync(new URL(`../skills/${f}`, import.meta.url), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "").trim();
const body = Object.entries(SKILLS)
  .map(([key, files]) => `  ${key}: ${JSON.stringify(files.map(read).join("\n\n"))},`)
  .join("\n");
writeFileSync(
  new URL("../src/lib/skillText.ts", import.meta.url),
  `// Made by scripts/skills.mjs from skills/ (see each skill's LICENSE). Do not edit by hand.\nexport const SKILL_TEXT = {\n${body}\n} as const;\n`,
);
console.log("src/lib/skillText.ts written");
