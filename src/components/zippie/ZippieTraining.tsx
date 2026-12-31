"use client";

// Zippie Training: what Zippie knows (Knowledge), what he can do (Skills), what he does on his own (Automations) and the
// PDFs he emails (Email reports), as four tabs over their pages. Each keeps its own address, so links to them still work.

import { NavIcon } from "../NavIcon";
import { PageHead, Tabs } from "../ui";
import { useZippie } from "./ZippieContext";

export type TrainingTab = "knowledge" | "skills" | "automations" | "emails";
/** The tabs here, and the pages in the sidebar's menu. */
export const TRAINING_TABS: { id: TrainingTab; label: string; icon: string }[] = [
  { id: "knowledge", label: "Knowledge", icon: "book" },
  { id: "skills", label: "Skills", icon: "box" },
  { id: "automations", label: "Automations", icon: "zap" },
  { id: "emails", label: "Email reports", icon: "report" },
];

export function ZippieTraining({ tab, onTab }: { tab: TrainingTab; onTab: (t: TrainingTab) => void }) {
  const { lib, brandId } = useZippie();
  const count: Partial<Record<TrainingTab, number>> = { knowledge: lib.knowledge.filter((d) => !d.brand_id || d.brand_id === brandId).length, skills: lib.skills.length };
  return (
    <PageHead title="Zippie Training">
      <Tabs
        label="Zippie Training"
        value={tab}
        onChange={onTab}
        options={TRAINING_TABS.map((t) => ({
          id: t.id,
          label: (
            <>
              <NavIcon name={t.icon} />
              {t.label}
              {count[t.id] ? <span className="aw-num font-normal text-faint">{count[t.id]}</span> : null}
            </>
          ),
        }))}
      />
    </PageHead>
  );
}
