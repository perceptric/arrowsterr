"use client";

// A page's less used actions, behind three dots.

import { useCallback, useRef } from "react";
import { NavIcon } from "../NavIcon";
import { Pop, useAnchoredPop } from "../Pickers";
import { IconButton } from "../ui";
import { PlanIcon } from "./parts";

export type MoreItem = { label: string; icon: string; run: () => void; disabled?: boolean; danger?: boolean };

export function MoreMenu({ items }: { items: MoreItem[] }) {
  const { anchor, toggle, close } = useAnchoredPop();
  const button = useRef<HTMLButtonElement>(null);
  const leave = useCallback(() => {
    close();
    button.current?.focus();
  }, [close]);
  return (
    <>
      <IconButton ref={button} className="-mr-2" label="More" aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(e) => toggle(e.currentTarget)}>
        <PlanIcon name="more" />
      </IconButton>
      {anchor ? (
        <Pop anchor={anchor} onClose={leave} width={230} label="More" align="end">
          <div className="aw-pop__list" role="menu">
            {items.map((item, i) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={`aw-pop__opt disabled:opacity-50 ${item.danger ? "text-neg" : ""}`}
                autoFocus={i === 0}
                disabled={item.disabled}
                onClick={() => {
                  leave();
                  item.run();
                }}
              >
                <NavIcon name={item.icon} />
                <span className="min-w-0 flex-1">{item.label}</span>
              </button>
            ))}
          </div>
        </Pop>
      ) : null}
    </>
  );
}
