// Word and Excel files as text, for Zippie's chat box (chatFiles.ts) and Knowledge. Both kinds are a zip of XML. Word goes
// through the Drafts converter (draftConvert.ts) and comes out as Markdown; Excel comes out as one CSV table a sheet.
// What can't come along (pictures, charts, text boxes) is named in `missed`. Pure: no network.
import { unzipSync } from "fflate";
import { docToMarkdown } from "./articles.ts";
import { ChatFileError } from "./chatFiles.ts";
import { docxToDoc } from "./draftConvert.ts";

/** Characters of XML opened from one file, so a small zip can't fill the server's memory: Word is read into a tree, Excel isn't. */
const WORD_XML = 12_000_000;
const EXCEL_XML = 80_000_000;
/** Characters of a workbook that are read. The chat keeps no more of any file (chatFiles.ts CHAT_FILE_KEPT). */
const EXCEL_TEXT = 1_000_000;

type Read = { text: string; missed?: string };

/** The text of a .docx, .xlsx or .xlsm file. What the file is comes from what's inside, not from its name. */
export function officeText(name: string, bytes: Uint8Array): Read {
  // Old Word and Excel files, and new ones locked with a password, start with these four bytes instead of a zip's.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new ChatFileError(`${name} has a password, or it's an old Word or Excel format. Save it as .docx or .xlsx without a password and try again.`);
  }
  const sizes = new Map<string, number>();
  try {
    unzipSync(bytes, { filter: (f) => (sizes.set(f.name, f.originalSize), false) });
  } catch {
    throw new ChatFileError(`Couldn't open ${name}. It may be damaged.`);
  }
  const has = (start: string) => [...sizes.keys()].filter((n) => n.startsWith(start) && !n.endsWith("/")).length;
  const word = sizes.has("word/document.xml");
  if (!word && !sizes.has("xl/workbook.xml")) throw new ChatFileError(`${name} isn't a Word or Excel file Zippie can read.`);
  const xml = [...sizes].reduce((n, [f, size]) => n + (f.endsWith(".xml") ? size : 0), 0);
  if (xml > (word ? WORD_XML : EXCEL_XML)) throw new ChatFileError(`${name} has too much in it. Split it into smaller files.`);
  const parts = (keep: (n: string) => boolean) => Object.fromEntries(Object.entries(unzipSync(bytes, { filter: (f) => keep(f.name) })).map(([n, b]) => [n, new TextDecoder().decode(b)]));
  const many = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
  if (word) {
    const boxes = parts((n) => n === "word/document.xml")["word/document.xml"].includes("<w:txbxContent");
    const left = [...many(has("word/media/"), "picture"), ...many(has("word/charts/chart"), "chart"), ...(boxes ? ["text boxes"] : []), ...(sizes.has("word/footnotes.xml") ? ["footnotes"] : [])];
    return { text: docToMarkdown(docxToDoc(bytes).content).trim(), ...(left.length ? { missed: `Not read from this file: ${left.join(", ")}.` } : {}) };
  }
  const sheets = workbook(parts((n) => n.startsWith("xl/") && (n.endsWith(".xml") || n === "xl/_rels/workbook.xml.rels")));
  const left = [...many(has("xl/media/"), "picture"), ...many(has("xl/charts/chart"), "chart")];
  const missed = [left.length ? `Not read from this file: ${left.join(", ")}.` : "", sheets.stopped].filter(Boolean).join(" ");
  return { text: sheets.text, ...(missed ? { missed } : {}) };
}

// ─────────────── Excel ───────────────

// One XML tag with the text right after it: slash, name without its prefix, attributes, closing slash, text.
// Matches '<c r="B2" t="s">' and '<x:v>4200.5' in '<x:v>4200.5</x:v>'; rejects "a < b".
// https://regex101.com/?flavor=javascript&regex=%3C%28%5C%2F%3F%29%28%3F%3A%5B%5Cw.-%5D%2B%3A%29%3F%28%5B%5Cw.-%5D%2B%29%28%5B%5E%3C%3E%5D%2A%3F%29%28%5C%2F%3F%29%3E%28%5B%5E%3C%5D%2A%29&testString=%3Cc%20r%3D%22B2%22%20t%3D%22s%22%3E%3Cx%3Av%3E4200.5%3C%2Fx%3Av%3E
const TAG = /<(\/?)(?:[\w.-]+:)?([\w.-]+)([^<>]*?)(\/?)>([^<]*)/g;

type Tag = { name: string; attrs: string; text: string; opens: boolean; closes: boolean };
function* tags(xml = ""): Generator<Tag> {
  for (const [, end, name, attrs, self, text] of xml.matchAll(TAG)) yield { name, attrs, text, opens: !end, closes: Boolean(end || self) };
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// An escaped character. Matches "&amp;", "&#10;" and "&#x41;"; rejects "R&D".
// https://regex101.com/?flavor=javascript&regex=%26%28%3F%3A%23x%28%5B%5Cda-f%5D%2B%29%7C%23%28%5Cd%2B%29%7C%28amp%7Clt%7Cgt%7Cquot%7Capos%29%29%3B&flags=gi&testString=%26amp%3B%20%26%2310%3B%20%26%23x41%3B%20R%26D
const ESCAPED = /&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi;
const plain = (s: string) => s.replace(ESCAPED, (all, hex?: string, dec?: string, word?: string) => {
  if (word) return ENTITY[word.toLowerCase()];
  const code = hex ? parseInt(hex, 16) : Number(dec);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

/** An attribute's value, whatever its prefix: attr(' r:id="rId1"', "id") → "rId1". */
function attr(attrs: string, name: string): string {
  // For "id": matches ' r:id="rId1"'; rejects ' sheetId="1"'.
  // https://regex101.com/?flavor=javascript&regex=%5Cs%28%3F%3A%5Cw%2B%3A%29%3Fid%3D%28%5B%22%27%5D%29%28.%2A%3F%29%5C1&testString=%20r%3Aid%3D%22rId1%22%20sheetId%3D%221%22
  return plain(new RegExp(`\\s(?:\\w+:)?${name}=(["'])(.*?)\\1`, "s").exec(attrs)?.[2] ?? "");
}

/** The column in a cell's address, from 0: "A1" → 0, "AB7" → 27. */
function column(ref: string): number {
  let n = 0;
  for (const c of ref) {
    const at = c.charCodeAt(0) - 64;
    if (at < 1 || at > 26) break;
    n = n * 26 + at;
  }
  return n - 1;
}

type Look = "date" | "percent" | "";
/** How each cell style shows a number. Excel keeps dates as day counts, so only the style tells them from numbers. */
function looks(xml?: string): Look[] {
  const codes = new Map<number, string>();
  const out: Look[] = [];
  let inCells = false;
  for (const t of tags(xml)) {
    if (t.name === "cellXfs") inCells = t.opens;
    else if (t.name === "numFmt" && t.opens) codes.set(Number(attr(t.attrs, "numFmtId")), attr(t.attrs, "formatCode"));
    else if (t.name === "xf" && t.opens && inCells) {
      const id = Number(attr(t.attrs, "numFmtId"));
      const code = codes.get(id) ?? "";
      // The parts of a number format that are only words or colors. Matches '"days"', "[Red]" and "\-"; rejects "yyyy".
      // https://regex101.com/?flavor=javascript&regex=%22%5B%5E%22%5D%2A%22%7C%5C%5B%5B%5E%5C%5D%5D%2A%5C%5D%7C%5C%5C.&testString=%22days%22%20%5BRed%5D%20%5C-%20yyyy
      const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
      // [h]:mm counts hours past a day, so it's a length of time and stays a number.
      const date = (id >= 14 && id <= 22) || (/[ymdhs]/i.test(bare) && !/\[[hms]+\]/i.test(code) && !/general/i.test(code));
      out.push(date ? "date" : id === 9 || id === 10 || bare.includes("%") ? "percent" : "");
    }
  }
  return out;
}

function shown(raw: string, look: Look, from1904: boolean): string {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || !look) return raw;
  if (look === "percent") return `${Number((n * 100).toFixed(4))}%`;
  const days = n + (from1904 ? 1462 : 0);
  if (days < 0 || days > 2_958_465) return raw;
  // Day 25569 is 1 January 1970.
  const iso = new Date(Math.round((days - 25_569) * 86_400) * 1000).toISOString();
  if (n < 1) return iso.slice(11, 19);
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
}

// A cell CSV has to put in quotes. Matches "Search, paid"; rejects "Search paid". https://regex101.com/?flavor=javascript&regex=%5B%22%2C%5Cn%5Cr%5D&testString=Search%2C%20paid
const csv = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

/** Every sheet with something on it as a heading and a CSV table. Empty rows are left out. */
function workbook(files: Record<string, string>): { text: string; stopped: string } {
  const strings: string[] = [];
  let sound = false;
  for (const t of tags(files["xl/sharedStrings.xml"])) {
    // rPh is a reading aid over Japanese text, not part of the words.
    if (t.name === "rPh") sound = t.opens;
    else if (t.name === "si" && t.opens) strings.push("");
    else if (t.name === "t" && t.opens && !sound) strings[strings.length - 1] += plain(t.text);
  }
  const styles = looks(files["xl/styles.xml"]);
  const paths = new Map<string, string>();
  for (const t of tags(files["xl/_rels/workbook.xml.rels"])) if (t.name === "Relationship") paths.set(attr(t.attrs, "Id"), attr(t.attrs, "Target"));
  let from1904 = false;
  const out: string[] = [];
  let size = 0;
  for (const s of tags(files["xl/workbook.xml"])) {
    if (s.name === "workbookPr") from1904 = ["1", "true"].includes(attr(s.attrs, "date1904"));
    if (s.name !== "sheet" || !s.opens) continue;
    const name = attr(s.attrs, "name");
    const target = paths.get(attr(s.attrs, "id")) ?? "";
    const rows: string[] = [];
    let row: string[] = [];
    let at = 0;
    let cell = { type: "", style: 0, value: "", formula: "" };
    const done = () => {
      if (cell.type === "s") cell.value = strings[Number(cell.value)] ?? "";
      else if (cell.type === "b") cell.value = cell.value === "1" ? "TRUE" : "FALSE";
      else if (!cell.type || cell.type === "n") cell.value = shown(cell.value, styles[cell.style] ?? "", from1904);
      // A file no one has opened in Excel yet can hold a formula without its result.
      row[at] = cell.value || (cell.formula ? `=${cell.formula}` : "");
    };
    let line = 0;
    for (const t of tags(files[target.startsWith("/") ? target.slice(1) : `xl/${target}`])) {
      if (t.name === "row") {
        if (t.opens) [row, at, line] = [[], -1, Number(attr(t.attrs, "r")) || line + 1];
        if (!t.closes || !row.some(Boolean)) continue;
        rows.push(Array.from(row, (c) => csv(c ?? "")).join(","));
        size += rows[rows.length - 1].length + 1;
        if (size > EXCEL_TEXT) {
          out.push(`## ${name}\n${rows.join("\n")}`);
          return { text: out.join("\n\n"), stopped: `It's too long to read whole: reading stopped at row ${line} of the sheet "${name}".` };
        }
      } else if (t.name === "c") {
        if (t.opens) {
          const ref = attr(t.attrs, "r");
          at = ref ? column(ref) : at + 1;
          cell = { type: attr(t.attrs, "t"), style: Number(attr(t.attrs, "s")), value: "", formula: "" };
        }
        if (t.closes) done();
      } else if (t.opens && (t.name === "v" || t.name === "t")) cell.value += plain(t.text);
      else if (t.opens && t.name === "f") cell.formula = plain(t.text);
    }
    if (rows.length) out.push(`## ${name}${attr(s.attrs, "state").toLowerCase().includes("hidden") ? " (hidden sheet)" : ""}\n${rows.join("\n")}`);
  }
  return { text: out.join("\n\n"), stopped: "" };
}
