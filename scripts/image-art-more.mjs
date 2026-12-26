// Writes src/lib/imageArtMore.ts, the art of two image styles and the shapes of the steps layouts (src/lib/imageStyles.ts,
// src/lib/imageTemplates.ts), all made ahead so drawing an article's image needs no script and no outside server:
//   EMOJI:  Fluent Emoji 3D objects (microsoft/fluentui-emoji, MIT), found by the name of the matching Phosphor object
//   PAINT:  a watercolor wash of every object in imageArt.ts, painted with p5.brush (MIT), dark on white
//   SHAPES: the roads, rings, funnels, pyramids and peaks of AntV Infographic (MIT), without its text
//     node scripts/image-art-more.mjs      needs Chromium through Playwright and the network; run image-art.mjs first
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ICONS } from "../src/lib/imageArt.ts";

const { chromium } = createRequire(import.meta.url)("playwright"); // from the machine, as in image-art.mjs
const root = new URL("..", import.meta.url).pathname;
const CDN = "https://cdn.jsdelivr.net/npm";
const FLUENT = "https://raw.githubusercontent.com/microsoft/fluentui-emoji/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/assets";

/** Each emoji and the Phosphor objects it stands for. */
const EMOJI = `
Accordion: piano-keys | Admission tickets: ticket | Airplane: airplane airplane-tilt airplane-in-flight | Airplane departure: airplane-takeoff | Airplane arrival: airplane-landing | Alarm clock: alarm
Alien: alien | Ambulance: ambulance | American football: football football-helmet | Anchor: anchor | Artist palette: palette swatches | Automobile: car car-profile | Avocado: avocado | Baby bottle: baby
Baggage claim: suitcase-rolling trolley-suitcase | Luggage: suitcase | Balance scale: scales | Balloon: balloon | Bank: bank | Bar chart: chart-bar chart-bar-horizontal ranking graph
Baseball: baseball baseball-helmet | Basket: basket tote | Basketball: basketball court-basketball | Bathtub: bathtub | Battery: car-battery | Beach with umbrella: island | Bed: bed
Beer mug: beer-stein pint-glass beer-bottle | Bell: bell bell-ringing | Bellhop bell: call-bell | Bicycle: bicycle | Billed cap: baseball-cap | Bird: bird | Birthday cake: cake
Blue book: book book-bookmark notebook | Bone: bone | Bookmark: bookmark bookmarks | Bookmark tabs: tabs article files | Books: books lectern | Bouquet: flower-tulip | Bottle with popping cork: champagne
Bowl with spoon: bowl-food | Bowling: bowling-ball | Boxing glove: boxing-glove | Brain: brain head-circuit | Bread: bread | Brick: wall | Briefcase: briefcase briefcase-metal | Broom: broom
Building construction: crane crane-tower building | Bullseye: target crosshair | Bus: bus | Butterfly: butterfly | Cactus: cactus
Calendar: calendar calendar-blank calendar-dot calendar-star calendar-heart | Camera: camera camera-rotate | Camping: tent tipi | Card file box: archive
Card index: address-book address-book-tabs contactless-payment | Card index dividers: folders | Carpentry saw: axe | Carrot: carrot | Castle: castle-turret | Cat face: cat
Chair: chair office-chair stool armchair | Chart increasing: chart-line-up chart-line trend-up | Chart decreasing: chart-line-down trend-down | Check mark button: checks check-fat | Cheese wedge: cheese
Chequered flag: flag-checkered | Cherries: cherries | Church: church | Cityscape: city buildings building-office | Clapper board: film-slate video film-reel | Clapping hands: hands-clapping
Clinking glasses: cheers | Clipboard: kanban clipboard clipboard-text list-checks list list-bullets exam | Cloud: cloud | Cloud with rain: cloud-rain | Cloud with snow: cloud-snow
Cloud with lightning: cloud-lightning | Club suit: club | Coat: hoodie | Coin: coin coins coin-vertical currency-dollar tip-jar | Collision: seal-warning | Compass: compass compass-rose
Computer mouse: mouse mouse-left-click | Confetti ball: confetti | Construction: barricade traffic-sign | Control knobs: sliders sliders-horizontal faders equalizer | Cooking: cooking-pot oven
Cookie: cookie | Couch and lamp: couch | Counterclockwise arrows button: recycle | Cow face: cow | Credit card: credit-card cardholder | Cricket game: cricket | Crown: crown | Crystal ball: magic-wand
Cup with straw: brandy | Deciduous tree: tree park | Delivery truck: truck truck-trailer | Department store: warehouse
Desktop computer: desktop monitor computer-tower desktop-tower projector-screen presentation | Diya lamp: lamp-pendant | Dna: dna | Dog face: dog | Door: door door-open | Dove: feather | Dress: dress
Droplet: drop | Ear: ear | Egg: egg | Electric plug: plug plugs plugs-connected plug-charging | E-mail: envelope-open | Elevator: elevator | Envelope: envelope mailbox | Evergreen tree: tree-evergreen
Eye: eye | Eyes: eyes binoculars | Factory: factory | Ferris wheel: tram | File cabinet: database hard-drives hard-drive | File folder: folder folder-open
Film projector: projector-screen-chart slideshow | Fire: fire flame campfire | Fire engine: fire-truck | Fire extinguisher: fire-extinguisher | Fireworks: shooting-star | Fish: fish
Flashlight: flashlight | Floppy disk: floppy-disk floppy-disk-back | Flying saucer: flying-saucer drone | Fork and knife with plate: fork-knife | Fountain pen: pen-nib pen-nib-straight signature
Framed picture: image images | French fries: popcorn | Fuel pump: gas-pump gas-can charging-station | Game die: dice-five dice-six dice-four dice-three | Gear: gear gear-six gear-fine engine
Ghost: ghost | Glasses: eyeglasses | Globe showing americas: globe-hemisphere-west globe-stand | Globe showing europe-africa: globe-hemisphere-east | Globe with meridians: globe network
Goggles: goggles | Graduation cap: graduation-cap student certificate | Green apple: orange | Guitar: guitar | Hamburger: hamburger | Hammer: hammer | Hammer and wrench: toolbox | Handbag: handbag
Handshake: handshake users users-three users-four | Headphone: headphones headset | High-heeled shoe: high-heel | Hiking boot: boot | Hook: magnet | Horse face: horse | Hospital: hospital first-aid | House: house house-line barn
House with garden: garage | Hourglass not done: hourglass hourglass-medium | Hundred points: percent | Ice cream: ice-cream popsicle | Identification card: identification-card identification-badge
Incoming envelope: paper-plane paper-plane-tilt paper-plane-right | Joystick: joystick | Key: key | Keyboard: keyboard | Kitchen knife: knife | Label: tag tag-chevron | Ladder: ladder
Laptop: laptop code terminal-window app-window terminal layout | Leaf fluttering in wind: leaf plant | Level slider: metronome | Light bulb: lightbulb lightbulb-filament | Locked: lock vault lockers
Locked with key: lock-key | Lotus: flower-lotus | Loudspeaker: broadcast | Magnifying glass tilted left: magnifying-glass list-magnifying-glass | Mans shoe: footprints | Map of japan: map-pin-area
World map: map-trifold | Medical symbol: asclepius | Megaphone: megaphone | Memo: note-pencil note notepad pencil-line | Microphone: microphone microphone-stage | Microscope: microscope
Mobile phone: device-mobile phone-call device-mobile-camera | Money bag: piggy-bank treasure-chest | Dollar banknote: money money-wavy invoice cash-register | Mosque: mosque
Motor scooter: moped scooter | Motorcycle: motorcycle | Musical note: music-note music-notes playlist | Newspaper: newspaper newspaper-clipping | Nut and bolt: nut | Old key: keyhole
Open book: book-open book-open-text book-open-user | Open file folder: folder-star | Page with curl: file note-blank | Paintbrush: paint-brush paint-brush-broad | Palm tree: tree-palm
Paperclip: paperclip | Parachute: parachute | Paw prints: paw-print | Pencil: pencil pencil-ruler highlighter | Pill: pill prescription | Pizza: pizza | Police car: police-car | Police car light: siren
Potted plant: potted-plant | Printer: printer | Puzzle piece: puzzle-piece | Pushpin: push-pin | Rabbit face: rabbit | Racing car: jeep | Radio: radio | Rainbow: rainbow | Receipt: receipt
Red heart: heart heart-straight | Beating heart: heartbeat | Red question mark: question question-mark seal-question | Robot: robot | Rocket: rocket rocket-launch | Roll of paper: toilet-paper
Rosette: seal seal-percent flower | Round pushpin: map-pin map-pin-line gps-fix | Running shoe: sneaker sneaker-move | Safety pin: needle | Sailboat: sailboat boat | Satellite: gps
Satellite antenna: cell-tower | School: chalkboard-teacher chalkboard | Scissors: scissors | Scroll: scroll | Seat: seat | Seedling: grains
Shield: shield shield-checkered shield-star shield-chevron shield-warning | Shopping bags: shopping-bag shopping-bag-open | Shopping cart: shopping-cart | Convenience store: storefront | Shower: shower
Skateboard: road-horizon | Watch: watch | Snow-capped mountain: mountains | Snowflake: snowflake | Soap: spray-bottle | Soccer ball: soccer-ball | Socks: sock | Sparkles: sparkle star-four
Speech balloon: chat chat-text chats chat-centered chat-centered-text chat-teardrop chat-teardrop-text | Sponge: washing-machine | Star: star list-star | Steaming bowl: bowl-steam
Stethoscope: stethoscope | Stopwatch: timer gauge speedometer | Straight ruler: ruler blueprint | Sun: sun solar-panel solar-roof | Sunglasses: sunglasses | Swan: swimming-pool | Syringe: syringe
T-shirt: t-shirt shirt-folded | Taxi: taxi | Teacup without handle: tea-bag | Teddy bear: baby-carriage | Telephone: phone | Telephone receiver: phone-outgoing phone-incoming | Television: television
Tennis: tennis-ball racquet | Test tube: test-tube flask | Thermometer: thermometer thermometer-hot thermometer-cold | Thumbs up: thumbs-up | Thumbs down: thumbs-down | Toilet: toilet | Tooth: tooth
Tractor: tractor bulldozer | Trophy: trophy | Train: train subway train-regional | Umbrella: umbrella | Unlocked: lock-open lock-key-open | Vertical traffic light: traffic-signal traffic-cone
Video camera: video-camera | Video game: game-controller | Violin: vinyl-record | Volleyball: volleyball | Warning: warning | Hot beverage: coffee coffee-bean | Mantelpiece clock: clock
Wastebasket: trash | Water wave: waves | Wheelchair symbol: wheelchair | Wheel: tire steering-wheel | Wind face: wind fan | Window: picture-in-picture | Wine glass: wine martini
Womans clothes: coat-hanger pants | Wrapped gift: gift | Wrench: wrench pipe-wrench screwdriver pipe | Yarn: yarn | Crescent moon: moon moon-stars | Sports medal: medal medal-military
Triangular flag: flag flag-pennant flag-banner | Adhesive bandage: bandaids first-aid-kit | Link: link link-break | Abacus: calculator | Package: package | Trackball: cube
Detective: detective | High voltage: lightning lightning-a | Judge: gavel | Cook: chef-hat
Rescue workers helmet: hard-hat`;

// ─────────────── Fluent Emoji ───────────────
const emoji = {};
const missed = [];
await Promise.all(
  EMOJI.trim().split(/ \| |\n/).map(async (row) => {
    const [name, icons] = row.split(": ");
    const keys = icons.split(" ");
    const file = name.toLowerCase().replace(/ /g, "_");
    const urls = [`${name}/Color/${file}_color.svg`, `${name}/Default/Color/${file}_color_default.svg`];
    for (const u of urls) {
      const res = await fetch(`${FLUENT}/${encodeURI(u)}`);
      if (!res.ok) continue;
      emoji[name] = { keys, svg: await res.text() };
      return;
    }
    missed.push(name);
  }),
);
const EMOJI_OF = Object.fromEntries(Object.entries(emoji).flatMap(([n, e]) => e.keys.map((k) => [k, n])));

// ─────────────── p5.brush ───────────────
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
// As pictures: the vector files run to 70 KB each, and look the same at the size a style shows them.
const pictures = await page.evaluate(async (all) => {
  const N = 440;
  const c = Object.assign(document.createElement("canvas"), { width: N, height: N });
  const x = c.getContext("2d");
  const out = {};
  for (const [name, svg] of Object.entries(all)) {
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    await img.decode();
    x.clearRect(0, 0, N, N);
    x.drawImage(img, 0, 0, N, N);
    out[name] = c.toDataURL("image/webp", 0.7).split(",")[1];
  }
  return out;
}, Object.fromEntries(Object.entries(emoji).map(([n, e]) => [n, e.svg])));
await page.setContent(`<svg id="s" style="position:absolute;visibility:hidden"></svg><script src="${CDN}/p5.brush@3.3.2/dist/brush.js"></script>`, { waitUntil: "networkidle" });
const PAINT = await page.evaluate(async (bodies) => {
  const N = 300; // the object is 256 wide, so a wash has 22 px around it to run into
  const brush = window.brush;
  const canvas = brush.createCanvas(N, N, { pixelDensity: 1 });
  const flat = Object.assign(document.createElement("canvas"), { width: N, height: N });
  const x = flat.getContext("2d");
  const outline = (d) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", "path");
    e.setAttribute("d", d);
    const len = e.getTotalLength();
    const n = Math.max(16, Math.min(120, Math.round(len / 6)));
    return Array.from({ length: n }, (_, i) => e.getPointAtLength((len * i) / n)).map((p) => [p.x - 128, p.y - 128]);
  };
  const out = {};
  let seed = 1;
  for (const [name, d] of Object.entries(bodies)) {
    brush.clear();
    brush.seed(seed++);
    brush.noStroke();
    brush.fill("#1a1a1a", 150);
    brush.fillBleed(0.24, "out", null, 0.35);
    brush.fillTexture(0.55, 0.75, true, 0);
    for (const part of d.split(/(?=M)/)) brush.polygon(outline(part));
    brush.render();
    await new Promise((r) => requestAnimationFrame(r));
    x.fillStyle = "#fff";
    x.fillRect(0, 0, N, N);
    x.drawImage(canvas, 0, 0);
    out[name] = flat.toDataURL("image/webp", 0.45).split(",")[1];
  }
  return out;
}, Object.fromEntries(Object.entries(ICONS).map(([k, v]) => [k, v.b])));

// ─────────────── AntV Infographic ───────────────
/** The layouts, the template each comes from and how many parts it holds. */
const LAYOUTS = { roadmap: ["sequence-roadmap-vertical-simple", 3, 6], cycle: ["sequence-circular-simple", 3, 6], funnel: ["sequence-funnel-simple", 3, 5], pyramid: ["sequence-pyramid-simple", 3, 5], climb: ["sequence-mountain-underline-text", 3, 4] };
await page.route(/antgroup\.com/, (r) => r.abort()); // its own fonts; our text goes on top
await page.setContent(`<div id="c" style="width:1440px"></div><script src="${CDN}/@antv/infographic@0.2.20/dist/infographic.min.js"></script>`, { waitUntil: "networkidle" });
const SHAPES = {};
for (const [layout, [template, min, max]] of Object.entries(LAYOUTS))
  for (let n = min; n <= max; n++)
    SHAPES[`${layout}${n}`] = await page.evaluate(
      async ([template, n, layout]) => {
        const box = document.getElementById("c");
        box.innerHTML = "";
        // Part i is painted in a red of 17 × (i + 1), so each shape says which part it belongs to.
        const palette = Array.from({ length: n }, (_, i) => `#${(17 * (i + 1)).toString(16).padStart(2, "0")}0000`);
        const items = palette.map((_, i) => ({ label: `L${i}`, desc: `D${i}` }));
        new window.AntVInfographic.Infographic({ container: box, width: 1440, template, data: { items, sequences: items, lists: items }, themeConfig: { colorPrimary: "#010000", palette } }).render();
        await new Promise((r) => setTimeout(r, 300));
        const svg = box.querySelector("svg");
        const top = svg.querySelector("#infographic-container");
        const inv = top.getScreenCTM().inverse();
        const part = (f, e) => {
          const m = /^url\(#+([0-9a-f]{2})0000-/.exec(f ?? "") ?? /^#([0-9a-f]{2})0000(?:40)?$/.exec(f ?? "");
          const near = e.closest("[color-primary]")?.getAttribute("color-primary");
          const v = m ? parseInt(m[1], 16) : near ? parseInt(near.slice(1, 3), 16) : 0;
          return v ? Math.round(v / 17) - 1 : -1;
        };
        const r1 = (v) => Math.round(v * 10) / 10;
        const list = [];
        for (const e of top.querySelectorAll("path,polygon,ellipse,circle")) {
          const fill = e.getAttribute("fill");
          const i = part(fill, e);
          const road = layout === "roadmap" && e.tagName === "path";
          if (i < 0 && !road) continue; // trees, clouds and plates
          if (layout === "roadmap" && e.tagName === "polygon") continue; // small pointers
          const m = inv.multiply(e.getScreenCTM());
          const to = (x, y) => [r1(m.a * x + m.c * y + m.e), r1(m.b * x + m.d * y + m.f)];
          let d;
          if (e.tagName === "polygon") d = `M${e.getAttribute("points").trim().split(/\s+/).map((p) => to(...p.split(",").map(Number)).join(" ")).join("L")}Z`;
          else if (e.tagName === "path") {
            // Only moves here, never a turn or a stretch, so absolute points shift by the same amount.
            const [dx, dy] = to(0, 0);
            const kinds = { M: "xy", L: "xy", A: "rrfffxy", Z: "" };
            d = e.getAttribute("d").replace(/([MLAZ])([^MLAZ]*)/g, (_, c, rest) => c + (rest.trim() ? rest.trim().split(/[\s,]+/).map((v, k) => { const t = kinds[c][k % kinds[c].length]; return r1(+v + (t === "x" ? dx : t === "y" ? dy : 0)); }).join(" ") : ""));
          } else {
            const [cx, cy] = to(+e.getAttribute("cx"), +e.getAttribute("cy"));
            list.push({ i, dot: [cx, cy, r1(+(e.getAttribute("rx") ?? e.getAttribute("r")))] });
            continue;
          }
          const group = e.parentElement.querySelectorAll("polygon");
          // Peaks come in four pieces: snow and rock, each lit and in shade.
          const tone = layout === "climb" ? ["snow", "snowdark", "rock", "rockdark"][[...group].indexOf(e)] : /40$/.test(fill) ? "soft" : road ? (fill === "none" ? "dash" : "road") : "solid";
          list.push({ i, tone, d });
        }
        return list;
      },
      [template, n, layout],
    );
await browser.close();

const lines = (o) => Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n");
writeFileSync(
  `${root}src/lib/imageArtMore.ts`,
  `// Made by scripts/image-art-more.mjs. Do not edit by hand.
// EMOJI: Fluent Emoji, MIT, Copyright (c) Microsoft Corporation. 440 px webp pictures. EMOJI_OF: the emoji for an object in imageArt.ts.
// PAINT: washes painted with p5.brush, MIT, Copyright (c) 2023-2026 Alejandro Campos Uribe. A 300 px webp of the object at 22, 22, dark on white.
// SHAPES: drawings from AntV Infographic, MIT, Copyright (c) 2025 AntV. i: the part a shape belongs to, or -1.
export const EMOJI_OF: Record<string, string> = ${JSON.stringify(EMOJI_OF)};
export const EMOJI: Record<string, string> = {\n${lines(Object.fromEntries(Object.entries(pictures).sort()))}\n};
export const PAINT: Record<string, string> = {\n${lines(PAINT)}\n};
export type Shape = { i: number; tone?: string; d?: string; dot?: [number, number, number] };
export const SHAPES: Record<string, Shape[]> = {\n${lines(SHAPES)}\n};\n`,
);
console.log(`${Object.keys(emoji).length} emoji for ${Object.keys(EMOJI_OF).length} objects, ${Object.keys(PAINT).length} washes, ${Object.keys(SHAPES).length} layouts. Not found: ${missed.join(", ") || "none"}`);
