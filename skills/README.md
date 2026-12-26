# Writing skills

The editing methods Agentic Writing uses for its style review and fixes, and for the claim check (docs/agentic-writing.md, section 6). Each one is open source under the MIT License (brand-review, answer-readiness, paragraph-structure and useful-action: Apache License 2.0); its LICENSE file sits next to it. People can turn each one on or off for a brand in Writer › Skills (`src/lib/writerSettings.ts`).

| Skill | Used for | Copyright |
|---|---|---|
| `humanizer` (v3.1.0) | Style review and fixes | Siqi Chen |
| `anti-ai-writing` | Style review and fixes (strict review) | Tato Polanco |
| `writing-enforcer` (with its AI pattern catalog) | Style review and fixes | Contributors |
| `proofread` | Style review | Sergey Skripko |
| `claim-boundary-checker` | Claim check | Contributors |
| `proseshape` | Polish: default shapes (hook, three tips, upbeat close, epilogue) | ProseShape contributors |
| `brand-review` | Polish: voice check against the writer persona | See its LICENSE (Apache 2.0) |
| `plain-language` | Polish: short everyday words | Surendran B |
| `orwells-rules` | Polish: dead phrases, jargon, passive voice | Surendran B |
| `redline-edit` (with its wordy phrases list) | Polish: medium copyedit | Sergey Skripko |
| `humanize-writing` (with its patterns and examples) | Style review and fixes: add nothing, keep each claim's strength | Traction Studio |
| `copy-proof-check` (with its proof types) | Claim check: claims against the sources, scope words kept | Sergey Skripko |
| `copy-edit` (with its edit rules, stock phrasing and claims lists) | Polish: intros, calls to action and stock phrasing | Sergey Skripko |
| `answer-readiness` | Polish: answers people and AI can lift out whole | Adapted from SEO-AEO-GEO Ultimate, see its NOTICE (Apache 2.0) |
| `paragraph-structure` | Polish: one thought a paragraph, clear openings, matching list items | Adapted from SEO Writers by Flexim, see its NOTICE (Apache 2.0) |
| `useful-action` | Polish: every part helps the reader do or decide something | Adapted from SEO Writers by Flexim, see its NOTICE (Apache 2.0) |

After changing a file here, run `node scripts/skills.mjs` to rebuild `src/lib/skillText.ts`.
