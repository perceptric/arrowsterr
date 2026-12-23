"use client";

// The picture beside every setup page (Wizard.tsx's `stage`): the thing being made, with the logo, name and site of the
// brand the person is on, drawn from the answers so far. Parts still to come are gray bars. Pictures only: hidden from
// screen readers, never clickable, and nothing in them is made up (docs/brand.md, Setup pages).

import { useShownBrand, type ShownBrand } from "@/lib/shownBrand";
import type { FigureName } from "@/lib/skillFigures";
import { BrandLogo } from "./BrandLogo";
import { Figure } from "./Figure";
import { NavIcon } from "./NavIcon";
import { favicon } from "./ui";

/** A gray bar for words not there yet. */
export function Bar({ w, h = 8, dark = false }: { w: string; h?: number; dark?: boolean }) {
  return <span className={`aw-stage__bar ${dark ? "aw-stage__bar--dark" : ""}`} style={{ width: w, height: h }} />;
}

/** The brand's logo: its own, else its site's icon, else its first letter, else a gray square until there is a name. */
export function Mark({ brand, size = 44 }: { brand: ShownBrand; size?: number }) {
  const src = brand.logo || (brand.domain ? favicon(brand.domain) : "");
  return (
    <span className="aw-stage__mark" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {src ? <BrandLogo src={src} name={brand.name || brand.domain} size={Math.round(size * 0.68)} /> : brand.name.trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

/** A window that runs off the stage's right and bottom edges, so it reads as part of something bigger. */
function Window({ children }: { children: React.ReactNode }) {
  return <div className="aw-stage__window">{children}</div>;
}
/** One or more objects in the middle of the stage. */
export function Middle({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return <div className={`aw-stage__mid ${wide ? "aw-stage__mid--wide" : ""}`}>{children}</div>;
}

type Row = { icon: React.ReactNode; name: string; line?: string };
/** One card on the stage: a mark, a name and a line. */
function StageCard({ icon, name, line, tone }: Row & { tone?: "neg" }) {
  return (
    <div className="aw-stage__card">
      <span className={`aw-stage__mark ${tone === "neg" ? "aw-stage__mark--neg" : ""}`}>{icon}</span>
      <span className="aw-stage__words">
        {name ? <b>{name}</b> : <Bar w="120px" h={12} dark />}
        {line === undefined ? null : line ? <span>{line}</span> : <Bar w="84px" />}
      </span>
    </div>
  );
}

/** The brand as a card: logo, name and site. */
export function BrandCard({ brand }: { brand?: ShownBrand }) {
  const shown = useShownBrand();
  const b = brand ?? shown;
  return (
    <div className="aw-stage__card">
      <Mark brand={b} />
      <span className="aw-stage__words">
        {b.name ? <b>{b.name}</b> : <Bar w="120px" h={12} dark />}
        {b.domain ? <span>{b.domain}</span> : b.name ? null : <Bar w="84px" />}
      </span>
    </div>
  );
}

/** The line between two cards. `on`: joined, in blue with a tick. `off`: being taken apart. */
function Line({ state = "open" }: { state?: "open" | "on" | "off" }) {
  return (
    <span className={`aw-stage__line aw-stage__line--${state}`}>
      {state === "on" ? (
        <i>
          <NavIcon name="tick" />
        </i>
      ) : null}
    </span>
  );
}

/** The brand joined to an app, a person or a thing. The base picture for connecting, deleting and naming. */
export function LinkPicture({ to, state = "open", brand }: { to: Row; state?: "open" | "on" | "off"; brand?: ShownBrand }) {
  return (
    <Middle>
      <BrandCard brand={brand} />
      <Line state={state} />
      <StageCard {...to} tone={state === "off" ? "neg" : undefined} />
    </Middle>
  );
}

/** A moving figure of this step with the brand under it, and at the card's end what it's being joined to. */
export function FigurePicture({ figure, line, end, brand }: { figure: FigureName; line?: string; end?: React.ReactNode; brand?: ShownBrand }) {
  const shown = useShownBrand();
  const b = brand ?? shown;
  return (
    <div className="aw-stage__scene">
      <Figure key={figure} name={figure} play />
      <div className="aw-stage__card">
        <Mark brand={b} />
        <span className="aw-stage__words">
          {b.name ? <b>{b.name}</b> : <Bar w="120px" h={12} dark />}
          {line || b.domain ? <span>{line || b.domain}</span> : <Bar w="84px" />}
        </span>
        {end ? <span className="aw-stage__mark aw-stage__mark--sm">{end}</span> : null}
      </div>
    </div>
  );
}

/** An app's logo for LinkPicture, from its site or a file in public/. */
export const appMark = (src: string, name: string) => <BrandLogo src={src} name={name} size={30} />;

type Shows = "site" | "post" | "report";
/** The brand's own site in a browser: its logo and name on top, then what the setup puts there. `live`: it's up. */
export function BrowserPicture({ url, title, lead, live = false, shows = "site", image, brand, children }: { url?: string; title?: string; lead?: string; live?: boolean; shows?: Shows; image?: string; brand?: ShownBrand; children?: React.ReactNode }) {
  const shown = useShownBrand();
  const b = brand ?? shown;
  const at = url ?? b.domain;
  return (
    <Window>
      <div className="aw-stage__address">
        <span className="flex gap-1.5">
          <i />
          <i />
          <i />
        </span>
        <span className="aw-stage__url">
          <NavIcon name="lock" />
          {at ? <span className="min-w-0 flex-1 wrap-anywhere text-ink">{at}</span> : <Bar w="60%" />}
          {live ? <span className="size-2 shrink-0 rounded-full bg-pos" /> : null}
        </span>
      </div>
      <div className="flex items-center gap-2.5 border-b border-rule-faint px-8 py-4">
        <Mark brand={b} size={32} />
        {b.name ? <b className="min-w-0 text-read font-semibold wrap-anywhere text-ink">{b.name}</b> : <Bar w="96px" h={10} dark />}
        <span className="ml-6 flex gap-4">
          <Bar w="40px" />
          <Bar w="52px" />
          <Bar w="36px" />
        </span>
      </div>
      <div className="flex min-h-0 max-w-[440px] flex-1 flex-col gap-3 p-8">
        {title ? <p className="aw-stage__head">{title}</p> : <Bar w="78%" h={20} dark />}
        {lead ? (
          <p className="text-lead leading-6 wrap-anywhere text-muted">{lead}</p>
        ) : (
          <span className="mt-1 flex flex-col gap-3">
            <Bar w="100%" />
            <Bar w="72%" />
          </span>
        )}
        {children ??
          (shows === "report" ? (
            <ReportBody />
          ) : (
            <>
              <span className="mt-3 block h-40 overflow-hidden rounded-aw-lg bg-surface-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- the post's own image, from any site */}
                {image ? <img src={image} alt="" className="size-full object-cover" /> : null}
              </span>
              <span className="mt-2 flex flex-col gap-3">
                <Bar w="94%" />
                <Bar w="100%" />
                <Bar w="63%" />
              </span>
              {shows === "post" ? (
                <span className="mt-3 flex flex-col gap-3">
                  <Bar w="46%" h={14} dark />
                  <Bar w="97%" />
                  <Bar w="88%" />
                </span>
              ) : null}
            </>
          ))}
      </div>
    </Window>
  );
}

/** A report's key numbers and trend line with no numbers in them: those come from the brand's own answers. */
function ReportBody() {
  return (
    <span className="mt-2 flex flex-col gap-4">
      <span className="grid grid-cols-3 gap-3">
        {["56%", "44%", "62%"].map((w) => (
          <span key={w} className="flex flex-col gap-3 rounded-aw-lg bg-surface-2 p-4">
            <Bar w="70%" />
            <Bar w={w} h={14} dark />
          </span>
        ))}
      </span>
      <svg viewBox="0 0 400 120" className="w-full" fill="none" aria-hidden="true">
        <path d="M0 30h400M0 60h400M0 90h400" stroke="var(--line)" strokeDasharray="3 5" />
        <path d="M0 92C50 88 70 70 120 74s80-30 130-26 90-32 150-34v106H0z" fill="var(--signal-soft)" />
        <path d="M0 92C50 88 70 70 120 74s80-30 130-26 90-32 150-34" stroke="var(--signal)" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <Bar w="94%" />
      <Bar w="80%" />
    </span>
  );
}

/** The email a schedule sends: who it's from, what it's called, who gets it and the files on it. */
export function MailPicture({ subject, to, when, files, brand }: { subject: string; to: string[]; when?: string; files: string[]; brand?: ShownBrand }) {
  const shown = useShownBrand();
  const b = brand ?? shown;
  return (
    <Window>
      <div className="flex flex-col gap-6 p-8">
        {subject ? <p className="aw-stage__head max-w-[400px]">{subject}</p> : <Bar w="240px" h={16} dark />}
        <div className="flex min-w-0 items-start gap-3.5">
          <Mark brand={b} />
          <div className="flex max-w-[330px] min-w-0 flex-col gap-1 text-ui leading-5 text-muted">
            {b.name ? <b className="text-read font-semibold wrap-anywhere text-ink">{b.name}</b> : <Bar w="120px" h={12} dark />}
            {to.length ? <span className="wrap-anywhere">to {to.slice(0, 2).join(", ")}{to.length > 2 ? ` and ${to.length - 2} more` : ""}</span> : <Bar w="180px" />}
            {when ? <span>{when}</span> : null}
          </div>
        </div>
        <div className="flex max-w-[420px] flex-col gap-3">
          <Bar w="92%" />
          <Bar w="100%" />
          <Bar w="58%" />
          <span className="mt-3 flex flex-col gap-2">
            {(files.length ? files : [""]).map((f, i) => (
              <span key={`${i}${f}`} className="flex min-h-12 items-center gap-3 rounded-aw-lg bg-surface-2 px-3.5 py-2.5 text-lead font-medium text-ink">
                <span className="aw-stage__kind">PDF</span>
                {f ? <span className="min-w-0 wrap-anywhere">{f}</span> : <Bar w="140px" />}
              </span>
            ))}
          </span>
        </div>
      </div>
    </Window>
  );
}

/** An article on paper: the brand on top, its title, then its sections as they come. */
export function DocPicture({ title, kicker, sections = [], meta }: { title: string; kicker?: string; sections?: string[]; meta?: string }) {
  const b = useShownBrand();
  return (
    <Window>
      <div className="flex max-w-[460px] flex-col gap-3 px-10 py-9">
        <span className="mb-4 flex min-w-0 items-center gap-2.5 text-ui text-muted">
          <Mark brand={b} size={28} />
          {b.name ? <b className="font-semibold wrap-anywhere text-ink">{b.name}</b> : <Bar w="80px" />}
        </span>
        {kicker ? <span className="text-ui font-medium wrap-anywhere text-brand">{kicker}</span> : null}
        {title ? <p className="aw-stage__head">{title}</p> : <Bar w="78%" h={20} dark />}
        {meta ? <span className="text-ui wrap-anywhere text-muted">{meta}</span> : null}
        <span className="mt-2 flex flex-col gap-3">
          <Bar w="100%" />
          <Bar w="94%" />
          <Bar w="62%" />
        </span>
        {(sections.length ? sections.slice(0, 4) : ["", ""]).map((s, i) => (
          <span key={`${i}${s}`} className="mt-4 flex flex-col gap-3">
            {s ? <b className="text-read leading-6 font-semibold wrap-anywhere text-ink">{s}</b> : <Bar w={i % 2 ? "38%" : "52%"} h={14} dark />}
            <Bar w="97%" />
            <Bar w={i % 2 ? "71%" : "84%"} />
          </span>
        ))}
      </div>
    </Window>
  );
}

/** A PDF's cover in the picked design, with the brand it's about. */
export function CoverPicture({ title, line, look, maker }: { title: string; line?: string; look: { paper: string; ink: string; accent: string }; maker: React.ReactNode }) {
  const b = useShownBrand();
  return (
    <Middle>
      <div className="aw-stage__cover" style={{ background: look.paper, color: look.ink }}>
        <span className="flex h-7 items-center text-read font-semibold [&_img]:max-h-7 [&_img]:max-w-40 [&_img]:object-contain">{maker}</span>
        <span className="mt-auto flex min-w-0 flex-col gap-3">
          <span className="flex min-w-0 items-center gap-2.5 text-read font-medium">
            <Mark brand={b} size={32} />
            <span className="min-w-0 wrap-anywhere">{b.name}</span>
          </span>
          <span className="text-display wrap-anywhere">{title}</span>
          {line ? <span className="text-ui leading-5 wrap-anywhere opacity-75">{line}</span> : null}
          <i className="mt-3 block h-1.5 w-2/5 rounded-full" style={{ background: look.accent }} />
        </span>
      </div>
    </Middle>
  );
}

/** What runs on its own for the brand, a card a step under its logo. `now` is the step being set up. */
export function FlowPicture({ steps, now, brand }: { steps: Row[]; now: number; brand?: ShownBrand }) {
  // A long one shows the four around the step being set up.
  const from = Math.max(0, Math.min(now - 1, steps.length - 4));
  return (
    <Middle>
      <BrandCard brand={brand} />
      {steps.slice(from, from + 4).map((s, i) => (
        <span key={from + i} className="contents">
          <Line />
          <span className={`aw-stage__node ${from + i === now ? "is-now" : ""}`}>
            <StageCard {...s} />
          </span>
        </span>
      ))}
    </Middle>
  );
}

/** A list with the brand on top: who or what is on it, and gray rows for what's still to come. */
export function ListPicture({ title, count, rows, least = 6 }: { title: string; count?: string; rows: Row[]; least?: number }) {
  const b = useShownBrand();
  const bars = ["52%", "64%", "44%", "58%", "49%", "61%"];
  return (
    <Window>
      <div className="flex items-center gap-3 px-7 pt-7 pb-5">
        <Mark brand={b} size={36} />
        <span className="flex min-w-0 flex-col">
          <b className="text-read leading-6 font-semibold wrap-anywhere text-ink">{title || b.name}</b>
          {count ? <span className="text-ui text-muted">{count}</span> : null}
        </span>
      </div>
      {Array.from({ length: Math.max(least, Math.min(rows.length, 9)) }, (_, i) => {
        const r = rows[i];
        return (
          <div key={i} className="flex items-center gap-3.5 border-t border-rule-faint px-7 py-4">
            <span className="aw-stage__mark aw-stage__mark--sm">{r?.icon}</span>
            <span className="flex max-w-[330px] min-w-0 flex-1 flex-col">
              {r ? (
                <>
                  <b className="text-lead leading-5 font-medium wrap-anywhere text-ink">{r.name}</b>
                  {r.line ? <span className="text-ui wrap-anywhere text-muted">{r.line}</span> : null}
                </>
              ) : (
                <span className="flex flex-col gap-2">
                  <Bar w={bars[i % bars.length]} dark />
                  <Bar w="38%" />
                </span>
              )}
            </span>
          </div>
        );
      })}
    </Window>
  );
}

/** A person's first letter, for LinkPicture and ListPicture. */
export const personMark = (name: string) => <span className="text-head text-ink uppercase">{name.trim().slice(0, 1) || <NavIcon name="user" />}</span>;
/** A line icon, for LinkPicture and ListPicture. */
export const iconMark = (name: string) => (
  <span className="[&_svg]:size-5">
    <NavIcon name={name} />
  </span>
);
