// Writes src/lib/imageArt.ts, the drawings the image styles use (src/lib/imageStyles.ts): objects from Phosphor
// (@phosphor-icons/core, MIT) in three layers, and stills of the Hairline figures (@lucasmarkes/hairline, MIT).
//   node scripts/image-art.mjs      needs Chromium through Playwright; the file is committed, so only run it to change the set
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright"); // from the machine, as in email-art.mjs
const { icons } = require("@phosphor-icons/core");
const root = new URL("..", import.meta.url).pathname;

// Left out: other companies' logos, arrows, symbols and near copies of an object that stays. A picture needs a thing.
const DROP =
  /logo|arrow|caret|slash|text-|-simple|-plus|-minus|-circle$|-square$|number|letter|align|-x$|-check$|gender|rows|columns|selection|hand-|cursor|corners|-half|-quarter|dots|file-|format|square|circle|triangle|diamond|paragraph|spinner|battery-|wifi-|cell-signal-|clock-|speaker-|sun-|smiley-|vector|git-|equals|-than|subset|superset|member-of|union|intersect|exclude|divide|cross$|skull|cigarette|sword|bomb|coffin|biohazard|star-and-crescent|pentagram|rectangle|parallelogram|octagon|pentagon|hexagon|^(x|plus|minus|dot|check|asterisk|at|hash|hash-straight|tilde|empty|infinity|sigma|pi|radical|placeholder|option|control|command|perspective|gradient|resize|swap|repeat|repeat-once|shuffle|stop|pause|play|eject|rewind|lasso|line-.*|math-operations|exclamation-mark|sidebar|split-.*|flip-.*|sort-.*|skip-.*|fast-forward|copyright|copyleft|trademark.*|function|gif|four-k|high-definition|standard-definition|three-d|finn-the-human|article-ny-times|currency-(?!dollar).*|peace|yin-yang|prohibit.*|notches|crop|angle|strategy)$/;
const layer = (name, weight) => {
  const svg = readFileSync(`${root}node_modules/@phosphor-icons/core/assets/${weight}/${name}${weight === "regular" ? "" : `-${weight}`}.svg`, "utf8");
  return [...svg.matchAll(/<path d="([^"]+)"([^>]*)>/g)];
};
const ICONS = {};
for (const i of icons) {
  if (DROP.test(i.name)) continue;
  const [f, l, d] = [layer(i.name, "fill"), layer(i.name, "light"), layer(i.name, "duotone")];
  const back = d.filter((m) => /opacity/.test(m[2]));
  if (!f.length || !l.length || !back.length) continue; // drawn with other shapes
  const join = (list) => list.map((m) => m[1]).join("");
  ICONS[i.name] = { t: i.tags.filter((t) => /^[a-z -]+$/.test(t)).slice(0, 10).join(","), f: join(f), l: join(l), b: join(back) };
}

/** What each figure stands for, so an article about it can find it. */
const FIGURES = {
  basket: "shop,shopping,store,ecommerce,grocery,buy,product", branches: "git,code,version,developer,workflow,release", cabinet: "server,hosting,data,cloud,infrastructure,storage",
  dish: "signal,outreach,broadcast,marketing,listen,satellite", drawer: "file,document,record,organize,invoice,template", elevator: "level,growth,step,career,stage,plan",
  exploded: "app,software,website,design,tool,page,interface", format: "clean,writing,edit,content,text,copy", hub: "integration,platform,crm,connect,system,center", keyboard: "typing,shortcut,writing,computer",
  laptop: "laptop,remote,online,work,computer,software,course", lockers: "storage,school,gym,password,private", loupe: "search,research,seo,keyword,audit,review,find,analysis", padlock: "security,privacy,password,safe,compliance,protect",
  phone: "phone,mobile,app,smartphone,call,text", plot: "chart,report,analytics,metric,cost,price,budget,score,statistics", plug: "electric,power,energy,plug,connect,charge,appliance,heater",
  query: "question,faq,what,why,answer,help", rail: "clothes,fashion,wardrobe,apparel,shirt,dress", rebuild: "structure,hierarchy,organization,team,tree,manager", relay: "automation,agent,network,email,campaign,flow",
  riffle: "note,card,library,index,recipe,idea,list,crm,contact", router: "internet,wifi,network,network,smart,home", settle: "organize,project,plan,cluster,group,management", sieve: "filter,compare,choose,select,quality,best",
  slow: "process,factory,delivery,shipping,logistics,order,warehouse,production", stack: "stack,layer,framework,foundation,bundle", terminal: "terminal,code,developer,command,script,api", terrain: "city,market,data,real estate,property,map",
  turntable: "building,block,home,house,construction,remodel", vault: "bank,money,saving,finance,ira,retirement,fund,credit,invest,insurance",
};
const server = createServer((q, r) => {
  const js = q.url.endsWith(".js");
  r.setHeader("content-type", js ? "text/javascript" : "text/html");
  r.end(js ? readFileSync(`${root}node_modules/@lucasmarkes/hairline/dist/index.js`) : "<!doctype html><body style='margin:0'>");
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 1500 } });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.evaluate(async (names) => {
  const m = await import("/index.js");
  document.body.innerHTML = names.map((n) => `<div id="${n}" style="width:240px;display:inline-block"></div>`).join("");
  for (const n of names) m[n](document.getElementById(n), { theme: "light", intensity: 0.7 });
}, Object.keys(FIGURES));
const figures = {};
for (const [name, t] of Object.entries(FIGURES)) {
  // The pointer rests on the figure, so the still shows it answering: a drawer open, a card up.
  const box = await (await page.$(`#${name}`)).boundingBox();
  await page.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.42, { steps: 4 });
  await page.waitForTimeout(600);
  const [inner, view] = await page.evaluate((n) => {
    const s = document.querySelector(`#${n} svg`);
    const b = s.getBBox();
    return [s.innerHTML, [b.x - 6, b.y - 6, b.width + 12, b.height + 12].map(Math.round).join(" ")];
  }, name);
  figures[name] = { t, box: view, svg: inner.replace(/(\d+\.\d)\d+/g, "$1") };
}
await browser.close();
server.close();

const lines = (o) => Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n");
writeFileSync(
  `${root}src/lib/imageArt.ts`,
  `// Made by scripts/image-art.mjs. Do not edit by hand.
// ICONS: Phosphor Icons, MIT, Copyright (c) 2023 Phosphor Icons. t: words it answers to, f: solid, l: outline, b: the soft layer.
// FIGURES: Hairline, MIT, Copyright (c) 2026 Lucas Marques. t: words it answers to, box: its viewBox, svg: the still.
export type Icon = { t: string; f: string; l: string; b: string };
export const ICONS: Record<string, Icon> = {\n${lines(ICONS)}\n};
export const FIGURES: Record<string, { t: string; box: string; svg: string }> = {\n${lines(figures)}\n};\n`,
);
console.log(`${Object.keys(ICONS).length} icons, ${Object.keys(figures).length} figures`);
