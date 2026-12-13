// The worker image copies scripts one by one (Dockerfile.worker). A local import the image leaves out stops the
// worker at start, and then no job runs at all.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// A local import in a script: matches `from "./shotFocus.mjs"` and `import("./x.mjs")`, rejects `from "node:net"`.
// Tester: https://regex101.com/?regex=(%3F%3Afrom%7Cimport%5C()%5Cs*%5B%22%27%5D%5C.%2F(%5B%5E%22%27%5D%2B)%5B%22%27%5D&testString=import%20%7B%20focusClip%20%7D%20from%20%22.%2FshotFocus.mjs%22%3B
const LOCAL_IMPORT = /(?:from|import\()\s*["']\.\/([^"']+)["']/g;

/** The ./x.mjs files a script imports, statically or with import(). */
const localImports = (source: string) => [...source.matchAll(LOCAL_IMPORT)].map((m) => m[1]);

test("the worker image copies every script worker.mjs imports", () => {
  const copied = read("Dockerfile.worker").split("\n").filter((line) => line.startsWith("COPY ")).join(" ");
  const imports = localImports(read("scripts/worker.mjs"));
  const missing = ["worker.mjs", ...imports].filter((file) => !copied.includes(`scripts/${file}`));
  assert.deepEqual(missing, [], "Dockerfile.worker must copy every script the worker loads");
  const nested = imports.filter((file) => localImports(read(`scripts/${file}`)).length > 0);
  assert.deepEqual(nested, [], "a script the worker imports has its own local imports; copy those too");
});
