// The animated scenes at the top of the getting-started emails: a Hairline figure (@lucasmarkes/hairline, MIT) with
// Zippie beside it, recorded as looping GIFs, because email apps run no scripts and few play CSS animation.
//   npm run email-art            writes public/emails/<scene>.gif (name scenes to make only those: npm run email-art -- dish)
// Needs Chromium through Playwright, and ffmpeg (gifsicle makes them smaller). The GIFs are committed, so only run this to change a scene.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { createRequire } from "node:module";

// Playwright is not a dependency here; it comes from the machine (NODE_PATH), which only require() reads.
const { chromium } = createRequire(import.meta.url)("playwright");

const root = new URL("..", import.meta.url).pathname;
const out = join(root, "public/emails");

/**
 * One scene per email. `figure` is a Hairline function, `mood` is Zippie's. A figure's play loop lasts one lap of its
 * tour: 2.1s for each stop, 1.8s for each rest (see the tour in @lucasmarkes/hairline), so the GIF loops without a jump.
 */
const LAP = 4 * 2100 + 1800;
const SHORT = 3 * 2100 + 1800;
export const SCENES = {
  welcome: { figure: "settle", lap: SHORT, mood: "happy" },
  plug: { figure: "plug", lap: LAP, mood: "idle" },
  dish: { figure: "dish", lap: LAP, mood: "idle" },
  query: { figure: "query", lap: LAP, mood: "thinking" },
  format: { figure: "format", lap: SHORT, mood: "happy" },
  slow: { figure: "slow", lap: LAP, mood: "idle" },
  vault: { figure: "vault", lap: LAP, mood: "idle" },
  router: { figure: "router", lap: LAP, mood: "happy" },
  keyboard: { figure: "keyboard", lap: LAP, mood: "idle" },
  terrain: { figure: "terrain", lap: LAP, mood: "idle" },
  cabinet: { figure: "cabinet", lap: LAP, mood: "thinking" },
  relay: { figure: "relay", lap: 5 * 2100 + 1800, mood: "happy" },
  laptop: { figure: "laptop", lap: LAP, mood: "idle" },
  loupe: { figure: "loupe", lap: LAP, mood: "thinking" },
  plot: { figure: "plot", lap: LAP, mood: "happy" },
  branches: { figure: "branches", lap: LAP, mood: "idle" },
  sieve: { figure: "sieve", lap: LAP, mood: "thinking" },
  basket: { figure: "basket", lap: LAP, mood: "happy" },
  drawer: { figure: "drawer", lap: LAP, mood: "idle" },
  elevator: { figure: "elevator", lap: LAP, mood: "happy" },
  exploded: { figure: "exploded", lap: LAP, mood: "happy" },
  lockers: { figure: "lockers", lap: LAP, mood: "idle" },
  padlock: { figure: "padlock", lap: LAP, mood: "idle" },
  patch: { figure: "patch", lap: LAP, mood: "thinking" },
  phone: { figure: "phone", lap: LAP, mood: "idle" },
  phosphor: { figure: "phosphor", lap: LAP, mood: "idle" },
  rail: { figure: "rail", lap: LAP, mood: "happy" },
  rebuild: { figure: "rebuild", lap: LAP, mood: "happy" },
  riffle: { figure: "riffle", lap: LAP, mood: "idle" },
  stack: { figure: "stack", lap: LAP, mood: "idle" },
  terminal: { figure: "terminal", lap: LAP, mood: "thinking" },
  turntable: { figure: "turntable", lap: LAP, mood: "happy" },
};

// The scene: 496 by 200 in the email, drawn at 1.5x: sharp on most screens, and light enough for an inbox.
const W = 496;
const H = 200;
const SCALE = 1.5;
const FPS = 10;

const tmp = mkdtempSync(join(tmpdir(), "email-art-"));
try {
  // Zippie from the app's own component, so there is one drawing of him.
  // Built next to node_modules, so it finds React there.
  const zippieJs = join(root, "node_modules/.cache/email-art-zippie.cjs");
  await build({
    stdin: {
      contents: `import { renderToStaticMarkup } from "react-dom/server"; import { createElement } from "react"; import { Zippie } from "./src/components/Zippie.tsx";
exports.zippie = (mood) => renderToStaticMarkup(createElement(Zippie, { size: 112, mood }));`,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    format: "cjs",
    platform: "node",
    packages: "external",
    jsx: "automatic",
    outfile: zippieJs,
    logLevel: "warning",
  });
  const { zippie } = createRequire(import.meta.url)(zippieJs);

  // Zippie's motion, from globals.css: the keyframes and the rules for his parts.
  const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
  const zippieCss = [...css.matchAll(/^(\.zippie[^{]*\{[^}]*\}|@keyframes zippie-[^\n]*)$/gm)].map((m) => m[1]).join("\n");

  const hairline = join(tmp, "hairline.js");
  await build({ entryPoints: [join(root, "node_modules/@lucasmarkes/hairline/dist/index.js")], bundle: true, format: "iife", globalName: "hairline", outfile: hairline, logLevel: "warning" });

  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const only = process.argv.slice(2);
  for (const [name, s] of Object.entries(SCENES).filter(([n]) => !only.length || only.includes(n))) {
    // Each of Zippie's loops is stretched a little to fit the lap a whole number of times, so the GIF loops cleanly.
    const fit = (ms) => `${(s.lap / Math.max(1, Math.round(s.lap / ms)) / 1000).toFixed(4)}s`;
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, reducedMotion: "no-preference" });
    await page.clock.install({ time: 0 });
    await page.setContent(`<!doctype html><html><head><style>
html,body{margin:0;background:#F3F6FD}
.scene{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#F3F6FD}
.fig{position:absolute;left:56px;top:-10px;width:262px;
  --hairline-plate:#F3F6FD;--hairline-hi:#0943B0;--hairline-edge:#3D5E9E;--hairline-mid:#9AAACB;--hairline-lo:#D5DEEF;--hairline-stroke:1.1}
.zip{position:absolute;right:76px;bottom:26px}
${zippieCss}
.zippie__body{animation-duration:${fit(3200)}}
.zippie__eyes{animation-duration:${fit(4600)}}
.zippie__spark{animation-duration:${fit(2400)}}
.zippie--thinking .zippie__spark{animation-duration:${fit(1100)}}
.zippie--thinking .zippie__body{animation-duration:${fit(1200)}}
.zippie--happy .zippie__body{animation:zippie-hop ${fit(1800)} ease-out infinite}
</style></head><body><div class="scene"><div class="fig" id="fig"></div><div class="zip">${zippie(s.mood)}</div></div>
<script>${readFileSync(hairline, "utf8")}</script>
<script>hairline.${s.figure}(document.getElementById("fig"), { play: true, intensity: 0.7, theme: "light" });</script></body></html>`);

    // One lap to settle, then record the next one. CSS animations follow the same clock.
    const step = 1000 / FPS;
    const at = (ms) => page.clock.runFor(ms);
    const seek = (ms) => page.evaluate((t) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; }), ms);
    await at(1200 + s.lap);
    const frames = join(tmp, name);
    mkdirSync(frames);
    const frameCount = Math.round(s.lap / step);
    for (let i = 0; i < frameCount; i++) {
      await seek(i * step);
      await page.screenshot({ path: join(frames, `${String(i).padStart(4, "0")}.png`) });
      await at(step);
    }
    await page.close();

    const gif = join(out, `${name}.gif`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(frames, "%04d.png"), "-vf", "split[a][b];[a]palettegen=max_colors=40:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", "-loop", "0", gif]);
    // gifsicle, when the machine has it, takes about a seventh off with no change you can see.
    try {
      execFileSync("gifsicle", ["-b", "-O3", "--lossy=40", gif]);
    } catch {
      console.warn("gifsicle not found; the GIF is a little larger.");
    }
    console.log(`${name}.gif  ${frameCount} frames`);
  }
  await browser.close();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
