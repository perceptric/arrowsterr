"use client";
/* eslint-disable @next/next/no-img-element -- logos come from any site, like BrandLogo */

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { cleanKit, type BrandKit } from "@/lib/brandKit";
import type { PdfDesign } from "@/lib/pdf/design";
import type { PdfPage } from "@/lib/pdf/pages";
import type { RunAuth } from "@/lib/runner";
import type { PdfTarget } from "../research/pdfTarget";
import { post } from "../reports/reportApi";
import { errorText } from "@/lib/errors";
import { Figure } from "../Figure";
import { openPlans, PlanTag } from "../Locked";
import { NavIcon } from "../NavIcon";
import { Button, ErrorNote } from "../ui";
import { Wizard } from "../Wizard";
import { goTo } from "../zippie/Cards";
import { CoverPicture } from "../WizardPictures";

// Download PDF on every page (docs/reports.md, section 32.2): pick a design, the server makes the file,
// it downloads and is kept in Settings › Imports and exports.

/** Every PDF made before, with a way to download it again. */
const PAST_PDFS = "/settings/imports-exports?show=files";

type State = { at: "pick" } | { at: "making" } | { at: "stalled" } | { at: "failed"; error: string };

export function DownloadPdf({
  sb,
  auth,
  page,
  brand,
  target,
  whiteLabel,
  onBrandKit,
}: {
  sb: SupabaseClient;
  auth: RunAuth;
  page: PdfPage;
  brand: { id: string; name: string };
  /** What the file is made from, read when the setup page opens: the page's filters, or the search open on a research page. */
  target: () => PdfTarget;
  whiteLabel: boolean;
  onBrandKit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState<PdfTarget>({ error: "" });
  const [kit, setKit] = useState<BrandKit | null | undefined>(undefined);
  const [design, setDesign] = useState<PdfDesign>("arrowsterr");
  const [state, setState] = useState<State>({ at: "pick" });

  useEffect(() => {
    if (!open || kit !== undefined) return;
    sb.from("brand_kits")
      .select("kit, learned_at, confirmed_at")
      .eq("workspace_id", auth.workspaceId)
      .eq("key", "workspace")
      .maybeSingle()
      .then(({ data: row }) => {
        // A starter kit nobody has learned or saved yet counts as no kit.
        const r = row as { kit: unknown; learned_at: string | null; confirmed_at: string | null } | null;
        const data = r && (r.learned_at || r.confirmed_at) ? r : null;
        setKit(data ? cleanKit(data.kit) : null);
        // White label teams with a kit mostly send their own look, so it starts picked.
        if (data && whiteLabel) setDesign("brand");
      });
  }, [open, kit, sb, auth.workspaceId, whiteLabel]);

  const close = () => {
    setOpen(false);
    setState({ at: "pick" });
  };

  async function download() {
    if ("error" in what) return;
    setState({ at: "making" });
    try {
      const { fileId } = await post<{ fileId: string }>(auth, "/api/files", { page, brandId: brand.id, design, params: what.params });
      const until = Date.now() + 4 * 60_000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2000));
        const s = await post<{ status: string; url?: string; error?: string }>(auth, "/api/files", { action: "status", fileId });
        if (s.status === "ready" && s.url) {
          window.location.assign(s.url);
          close();
          return;
        }
        if (s.status === "failed") return setState({ at: "failed", error: s.error ?? "The PDF failed." });
        if (s.status === "stalled") return setState({ at: "stalled" });
      }
      setState({ at: "stalled" });
    } catch (e) {
      setState({ at: "failed", error: errorText(e) });
    }
  }

  const brandReady = whiteLabel && Boolean(kit);

  return (
    <>
      <Button
        size="sm"
        title="Download this page as a PDF"
        onClick={() => {
          setWhat(target());
          setOpen(true);
        }}
      >
        <NavIcon name="download" />
        <span className="max-md:sr-only">Download PDF</span>
      </Button>
      {open ? (
        <Wizard
          icon="report"
          name="Download PDF"
          about={brand.name}
          title={"error" in what ? "Download PDF" : what.title}
          sub={"error" in what ? undefined : `${what.line}. Pick how it looks.`}
          stage={
            design === "brand" && kit ? (
              <CoverPicture title={"error" in what ? "" : what.title} line={"error" in what ? "" : what.line} look={{ paper: kit.logoOnDark ? kit.colors.ink : kit.colors.surface, ink: kit.logoOnDark ? kit.colors.surface : kit.colors.ink, accent: kit.colors.primary }} maker={kit.logo ? <img src={kit.logo} alt="" /> : kit.name} />
            ) : (
              <CoverPicture title={"error" in what ? "" : what.title} line={"error" in what ? "" : what.line} look={{ paper: "#0B1B3F", ink: "#FFFFFF", accent: "#0943B0" }} maker={<img src="/brand/arrowsterr-logo-white.svg" alt="" />} />
            )
          }
          onClose={close}
          footer={
            <Button variant="primary" onClick={download} disabled={"error" in what || state.at === "making" || (design === "brand" && !brandReady)}>
              {state.at === "making" ? "Making your PDF…" : "Download"}
            </Button>
          }
        >
          {"error" in what ? <p className="aw-callout">{errorText(what.error)}</p> : null}
          <div className="aw-design" role="radiogroup" aria-label="Design">
            <button type="button" role="radio" aria-checked={design === "arrowsterr"} className={`aw-design__card ${design === "arrowsterr" ? "is-on" : ""}`} onClick={() => setDesign("arrowsterr")}>
              <span className="aw-design__cover" style={{ background: "#0B1B3F" }}>
                <img src="/brand/arrowsterr-logo-white.svg" alt="" />
                <i style={{ background: "#0943B0" }} />
              </span>
              <b>Arrowsterr</b>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={design === "brand"}
              disabled={!brandReady}
              className={`aw-design__card ${design === "brand" ? "is-on" : ""}`}
              onClick={() => setDesign("brand")}
            >
              {!whiteLabel ? (
                <span className="aw-design__cover aw-design__cover--locked">
                  <Figure name="stamp" />
                </span>
              ) : kit ? (
                <span className="aw-design__cover" style={{ background: kit.logoOnDark ? kit.colors.ink : kit.colors.surface, boxShadow: "inset 0 0 0 1px var(--line)" }}>
                  {kit.logo ? <img src={kit.logo} alt="" /> : <b style={{ color: kit.colors.ink }}>{kit.name}</b>}
                  <i style={{ background: kit.colors.primary }} />
                </span>
              ) : (
                <span className="aw-design__cover aw-design__cover--empty">Brand Kit</span>
              )}
              <b>{kit?.name ? `${kit.name} style` : "Your brand's style"}</b>
              {!whiteLabel ? <PlanTag id="whitelabel" /> : null}
            </button>
          </div>
          {!whiteLabel ? (
            <button
              type="button"
              className="aw-text-link self-start"
              onClick={() => {
                close();
                openPlans();
              }}
            >
              See Agency
            </button>
          ) : null}
          {whiteLabel && kit === null ? (
            <button type="button" className="aw-text-link self-start" onClick={onBrandKit}>
              Set up your Brand Kit
            </button>
          ) : null}
          <button
            type="button"
            className="aw-text-link self-start"
            onClick={() => {
              close();
              goTo(PAST_PDFS);
            }}
          >
            Past downloads
          </button>
          {state.at === "failed" ? <ErrorNote error={state.error} /> : null}
          {state.at === "stalled" ? (
            <p className="aw-callout flex flex-wrap items-center gap-3 text-ui">
              The PDF is taking longer than usual.
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                Print this page instead
              </Button>
            </p>
          ) : null}
        </Wizard>
      ) : null}
    </>
  );
}
