import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { officeText } = await import("../src/lib/officeText.ts");

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([n, s]) => [n, strToU8(s)])));
const BOOK = (sheets: string, pr = "") => `<workbook xmlns:r="r">${pr}<sheets>${sheets}</sheets></workbook>`;
const RELS = `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>`;
const STYLES = `<styleSheet><numFmts><numFmt numFmtId="170" formatCode="d\\ mmm&quot; of &quot;yyyy"/><numFmt numFmtId="171" formatCode="0 &quot;days&quot;"/><numFmt numFmtId="172" formatCode="[h]:mm"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="9"/><xf numFmtId="172"/><xf numFmtId="22"/></cellXfs></styleSheet>`;
const excel = (sheet1: string, more: Record<string, string> = {}) =>
  zip({ "xl/workbook.xml": BOOK('<sheet name="Q1 &amp; Q2" sheetId="1" r:id="rId1"/>'), "xl/_rels/workbook.xml.rels": RELS, "xl/styles.xml": STYLES, "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheet1}</sheetData></worksheet>`, ...more });

test("Excel: words, numbers, gaps and quotes land in their columns, and empty rows go", () => {
  const out = officeText(
    "a.xlsx",
    excel('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>a, "b"</t></is></c></row><row r="2"/><row r="3"><c r="B3"><v>4.5</v></c><c r="C3" t="b"><v>1</v></c><c r="D3" t="e"><v>#DIV/0!</v></c></row>', {
      "xl/sharedStrings.xml": "<sst><si><r><t>Search </t></r><r><t xml:space=\"preserve\">&amp; ads</t></r><rPh><t>no</t></rPh></si></sst>",
    }),
  );
  assert.deepEqual(out, { text: '## Q1 & Q2\nSearch & ads,,"a, ""b"""\n,4.5,TRUE,#DIV/0!' });
});

test("Excel: dates and percentages read as people see them, and other numbers stay numbers", () => {
  const cells = [[1, 46095], [2, 46095], [3, 0.256], [4, 1.5], [5, 46095.5], [1, 0.75]].map(([s, v]) => `<c s="${s}"><v>${v}</v></c>`).join("");
  assert.equal(officeText("a.xlsx", excel(`<row>${cells}</row>`)).text, "## Q1 & Q2\n2026-03-14,46095,25.6%,1.5,2026-03-14 12:00:00,18:00:00");
  const old = excel(`<row><c s="1"><v>${46095 - 1462}</v></c></row>`, { "xl/workbook.xml": BOOK('<sheet name="Mac" r:id="rId1"/>', '<workbookPr date1904="1"/>') });
  assert.equal(officeText("a.xlsx", old).text, "## Mac\n2026-03-14");
});

test("Excel: prefixed tags, a second sheet, hidden sheets and a formula with no result yet", () => {
  const out = officeText(
    "a.xlsx",
    excel("", {
      "xl/workbook.xml": BOOK('<sheet name="Empty" r:id="rId1"/><sheet name="Two" state="hidden" r:id="rId2"/>'),
      "xl/worksheets/sheet2.xml": '<x:worksheet><x:row><x:c r="A1"><x:v>7</x:v></x:c><x:c r="B1"><x:f>SUM(A1:A9)</x:f></x:c></x:row></x:worksheet>',
      "xl/media/image1.png": "x",
      "xl/charts/chart1.xml": "<c/>",
      "xl/charts/style1.xml": "<c/>",
    }),
  );
  assert.deepEqual(out, { text: "## Two (hidden sheet)\n7,=SUM(A1:A9)", missed: "Not read from this file: 1 picture, 1 chart." });
});

test("Excel: a workbook too long to read whole says where reading stopped", () => {
  const rows = Array.from({ length: 30_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="str"><v>${"word ".repeat(10)}</v></c></row>`).join("");
  const out = officeText("a.xlsx", excel(rows));
  assert.ok(out.text.length < 1_001_000);
  assert.match(out.missed!, /reading stopped at row 19608 of the sheet "Q1 & Q2"/);
});

test("Word: headings and tables come through, and what can't is named", () => {
  const p = (t: string, pr = "") => `<w:p>${pr}<w:r><w:t>${t}</w:t></w:r></w:p>`;
  const body = `${p("Plan", '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>')}${p("Ship it.")}<w:tbl><w:tr><w:tc>${p("Owner")}</w:tc><w:tc>${p("Ana")}</w:tc></w:tr></w:tbl><w:p><w:r><w:txbxContent>${p("Aside")}</w:txbxContent></w:r></w:p>`;
  const out = officeText("a.docx", zip({ "word/document.xml": `<w:document><w:body>${body}</w:body></w:document>`, "word/media/image1.png": "x", "word/media/image2.png": "x" }));
  assert.match(out.text, /^# Plan\n\nShip it\.\n\n\| Owner \| Ana \|/);
  assert.equal(out.missed, "Not read from this file: 2 pictures, text boxes.");
});

test("files that can't be read say what to do", () => {
  assert.throws(() => officeText("old.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0])), /old\.xls has a password, or it's an old Word or Excel format/);
  assert.throws(() => officeText("a.docx", strToU8("not a zip")), /Couldn't open a\.docx/);
  assert.throws(() => officeText("a.docx", zip({ "ppt/presentation.xml": "<p/>" })), /isn't a Word or Excel file/);
  assert.throws(() => officeText("a.docx", zipSync({ "word/document.xml": new Uint8Array(13_000_000) })), /too much in it/);
});
