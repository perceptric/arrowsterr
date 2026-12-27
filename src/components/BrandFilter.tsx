"use client";

import { useState } from "react";
import { Dropdown } from "./Pickers";

/** One brand's rows, or every brand's, for a list the whole workspace shares. `filter` is null with one brand. */
export function useBrandFilter(brands: { id: string; name: string }[]) {
  const [brandId, setBrandId] = useState("");
  const only = brands.some((b) => b.id === brandId) ? brandId : "";
  return {
    keep: (id: string | null) => !only || id === only,
    filter:
      brands.length > 1 ? (
        <div className="w-56">
          <Dropdown label="Brand" value={only} onChange={setBrandId} className="aw-dropdown--sm w-full" options={[{ id: "", label: "All brands" }, ...brands.map((b) => ({ id: b.id, label: b.name }))]} />
        </div>
      ) : null,
  };
}
