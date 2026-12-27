"use client";

import { useCallback, useEffect, useState } from "react";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { BrandLogo } from "./BrandLogo";
import { askText } from "./Dialogs";
import { post } from "./research/shared";
import { Button, ErrorNote } from "./ui";

type Row = { id: string; name: string; domain: string; logo: string; used: number; limit: number | null };
type Usage = { brands: Row[]; used: number; limit: number; setup?: string };

const n = (v: number) => v.toLocaleString("en-US");

/** Where this month's tasks went, brand by brand. Admins can give a brand a limit of its own. Hidden with one brand. */
export function BrandUsage({ auth, isAdmin }: { auth: RunAuth; isAdmin: boolean }) {
  const [u, setU] = useState<Usage | null>(null);
  const [error, setError] = useState("");
  const { workspaceId, token } = auth;
  const load = useCallback(
    () =>
      post<Usage>({ workspaceId, token }, "/api/brand-usage", { action: "get" })
        .then(setU)
        .catch((e) => setError(errorText(e))),
    // token changes identity on every app render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceId],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function setLimit(b: Row) {
    const typed = await askText({
      title: `Monthly task limit for ${b.name}`,
      text: "Work for this brand stops when it reaches the limit, so one brand can't use up everyone's tasks. Type 0 for no limit.",
      value: String(b.limit ?? ""),
      placeholder: "500",
      action: "Save limit",
      about: { icon: "card", kind: "Task limit", name: b.name },
    });
    if (typed === null) return;
    const limit = Number(typed.replace(/[,\s]/g, "")) || null;
    if (limit === null && typed.trim() !== "0") return setError("Type a number of tasks, like 500, or 0 for no limit.");
    setError("");
    try {
      await post(auth, "/api/brand-usage", { action: "limit", brandId: b.id, limit });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (error && !u) return <ErrorNote error={error} onRetry={() => (setError(""), void load())} />;
  if (!u || u.brands.length < 2) return null;
  const rest = Math.max(0, u.used - u.brands.reduce((sum, b) => sum + b.used, 0));
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="aw-h4 mb-0">Tasks by brand</h2>
        <p className="text-lead text-muted">Where this month&apos;s tasks went. All brands share the plan&apos;s tasks, and you can give any brand a limit of its own.</p>
      </div>
      {error ? <ErrorNote error={error} onClose={() => setError("")} /> : null}
      <div className="aw-table-wrap">
        <table className="aw-table aw-table--compact">
          <thead>
            <tr>
              <th>Brand</th>
              <th className="text-right">Tasks this month</th>
              <th className="text-right">Limit</th>
              {isAdmin ? <th className="w-36" aria-label="Actions" /> : null}
            </tr>
          </thead>
          <tbody>
            {u.brands.map((b) => (
              <tr key={b.id}>
                <td>
                  <span className="flex items-center gap-2 text-ink">
                    <BrandLogo src={b.logo} name={b.name} size={18} />
                    {b.name}
                    {b.limit !== null && b.used >= b.limit ? <span className="aw-tag aw-tag--warn">Limit reached</span> : null}
                  </span>
                </td>
                <td className="aw-num text-right">{n(b.used)}</td>
                <td className="aw-num text-right text-muted">{b.limit === null ? "None" : n(b.limit)}</td>
                {isAdmin ? (
                  <td className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => void setLimit(b)}>
                      {b.limit === null ? "Set limit" : "Change limit"}
                    </Button>
                  </td>
                ) : null}
              </tr>
            ))}
            {rest ? (
              <tr>
                <td className="text-muted">Work for no single brand</td>
                <td className="aw-num text-right">{n(rest)}</td>
                <td />
                {isAdmin ? <td /> : null}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
