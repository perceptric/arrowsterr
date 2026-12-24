// Shows an AI answer the way the model wrote it: headings, lists, tables, bold and links.
// Builds React elements only, so nothing in the answer runs as HTML.
import type { ReactNode } from "react";
import { appPageOf, appPath } from "@/lib/appPages";
import { NavIcon } from "./NavIcon";

/** Opens a page of the app in place. Only Zippie's own words get it: a link in anyone else's text stays as it's written. */
type OpenPage = (path: string) => void;

const CITE = /\[((?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+)\]\((https?:\/\/[^)\s]+)\)/gi;

/** A run of cited sites as one small tag: "eve.legal +2". It links to the first site; the rest are in its tooltip. */
function Cite({ run }: { run: string }) {
  const links = [...run.matchAll(CITE)].map((m) => ({ site: m[1].replace(/^www\./i, "").toLowerCase(), url: m[2] }));
  const [first, ...rest] = links;
  return (
    <a className="aw-cite" href={first.url} target="_blank" rel="noopener noreferrer nofollow" title={links.map((l) => l.site).join(", ")}>
      {first.site}
      {rest.length ? <span className="aw-cite__more">+{rest.length}</span> : null}
    </a>
  );
}

/** Bold, italic, links and cited sites inside one line. A backslash before punctuation ("\\[Category\\]", "\\$3.7M")
 * shows the character itself, never the backslash. */
function inline(text: string, key: string, open?: OpenPage): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\\([\\`*_{}[\]()#+\-.!|$<>~"'])|((?:\s*\[(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\]\(https?:\/\/[^)\s]+\))+)|\*\*((?:\\\*|[^*])+)\*\*|\[((?:\\\]|[^\]])+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)|\*([^*]+)\*|`([^`]+)`/gi;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1]) out.push(m[1]);
    else if (m[2]) out.push(" ", <Cite key={k} run={m[2]} />);
    else if (m[3]) out.push(<strong key={k} className="font-semibold text-ink">{inline(m[3], k, open)}</strong>);
    else if (m[4] && open && appPath(m[5])) out.push(<AppLink key={k} path={appPath(m[5])!} onOpen={open}>{inline(m[4], k)}</AppLink>);
    else if (m[4] && m[5].startsWith("/")) out.push(...(open ? inline(m[4], k) : [m[0]]));
    else if (m[4])
      out.push(
        <a key={k} href={m[5]} target="_blank" rel="noopener noreferrer nofollow">
          {inline(m[4], k)}
        </a>,
      );
    else if (m[7]) out.push(<code key={k} className="aw-md-inline">{m[7]}</code>);
    else out.push(<em key={k}>{inline(m[6], k, open)}</em>);
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** A page of the app, with its icon. A press opens it here; with ⌘ or Ctrl it opens in a new tab, as any link does. */
function AppLink({ path, onOpen, children }: { path: string; onOpen: OpenPage; children: ReactNode }) {
  return (
    <a
      className="aw-applink"
      href={path}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onOpen(path);
      }}
    >
      <NavIcon name={path.includes("item=") ? "doc" : (appPageOf(path)?.icon ?? "doc")} />
      <span>{children}</span>
    </a>
  );
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());

export function Markdown({ text, onOpen }: { text: string; onOpen?: OpenPage }) {
  const say = (words: string, key: string) => inline(words, key, onOpen);
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const k = `b${i}`;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={k} className="aw-md-code">
          <code>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={k} className="border-0 border-t border-rule-faint" />);
      i++;
      continue;
    }
    if (/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line)) {
      i++;
      continue;
    }
    // Headings, and a line that is all bold ("**1. Discovered Labs**"), which answers use as a small heading.
    const h = line.match(/^(#{1,6})\s+(.*)/) ?? line.match(/^\s*()\*\*([^*]+)\*\*:?\s*$/);
    if (h) {
      const level = h[1].length || 4;
      blocks.push(
        <p key={k} role="heading" aria-level={Math.min(level + 1, 6)} className={`font-semibold tracking-[-0.01em] text-ink first:mt-0 ${level <= 2 ? "mt-4 text-read leading-6" : level === 3 ? "mt-3 text-read leading-6" : "mt-1 text-lead"}`}>
          {say(h[2].replace(/\*\*/g, ""), k)}
        </p>,
      );
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|?\s*:?-{2,}/.test(lines[i])) rows.push(cells(lines[i]));
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={k} className="overflow-x-auto">
          <table className="aw-table aw-table--compact aw-table--tight">
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j}>{say(c, `${k}h${j}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, j) => (
                    <td key={j}>{say(c, `${k}r${ri}c${j}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*(?:[-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*(?:[-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""));
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={k} className={`flex flex-col gap-1.5 pl-5 marker:text-muted ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((it, j) => (
            <li key={j}>{say(it, `${k}i${j}`)}</li>
          ))}
        </List>,
      );
      continue;
    }
    blocks.push(<p key={k}>{say(line.replace(/^>\s?/, ""), k)}</p>);
    i++;
  }
  return <div className="flex flex-col gap-3 text-lead leading-relaxed text-body">{blocks}</div>;
}
