"use client";

// Zippie Training: what Zippie knows (Knowledge), what he can do (Skills) and what he does on his own (Automations), as
// three tabs over their pages. Each keeps its own address, so links to them still work.

import { NavIcon } from "../NavIcon";
import { Tabs } from "../ui";
import { useZippie } from "./ZippieContext";

export type TrainingTab = "knowledge" | "skills" | "automations";

export function ZippieTraining({ tab, onTab }: { tab: TrainingTab; onTab: (t: TrainingTab) => void }) {
  const { lib } = useZippie();
  const label = (icon: string, name: string, count = 0) => (
    <>
      <NavIcon name={icon} />
      {name}
      {count ? <span className="aw-num font-normal text-faint">{count}</span> : null}
    </>
  );
  return (
    <div className="zp-training print:hidden">
      <Tabs
        label="Zippie Training"
        value={tab}
        onChange={onTab}
        options={[
          { id: "knowledge", label: label("book", "Knowledge", lib.knowledge.length) },
          { id: "skills", label: label("box", "Skills", lib.skills.length) },
          { id: "automations", label: label("zap", "Automations") },
        ]}
      />
    </div>
  );
}
