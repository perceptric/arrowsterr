"use client";

import { useState } from "react";
import { ENGINE_LOGOS, EngineName } from "./Engines";
import { Button } from "./ui";

/** Pick the AIs the workspace's prompts are checked on, for a plan that covers some of them. */
export function EnginePicks({ picks, value, canEdit, saving, onSave }: { picks: number; value: string[]; canEdit: boolean; saving: boolean; onSave: (engines: string[]) => void }) {
  const [on, setOn] = useState(value);
  const changed = on.length !== value.length || on.some((e) => !value.includes(e));
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="aw-h4 mb-0">AI tools</h2>
        <p className="text-lead text-muted">Your prompts are checked every week on the {picks} you pick. Take one off to swap it for another.</p>
      </div>
      <div role="group" aria-label="AI tools" className="grid gap-2 sm:grid-cols-3">
        {Object.keys(ENGINE_LOGOS).map((e) => {
          const picked = on.includes(e);
          return (
            <button key={e} type="button" aria-pressed={picked} disabled={!canEdit || (!picked && on.length >= picks)} className={`aw-onb__choice ${picked ? "is-on" : ""}`} onClick={() => setOn(picked ? on.filter((x) => x !== e) : [...on, e])}>
              <EngineName engine={e} />
            </button>
          );
        })}
      </div>
      {changed ? (
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={!canEdit || on.length !== picks} onClick={() => onSave(on)}>
            {saving ? "Saving..." : "Save AI tools"}
          </Button>
          <span className="text-note text-muted">
            {on.length} of {picks} picked
          </span>
        </div>
      ) : null}
    </section>
  );
}
