import { useEffect, useState } from "react";

/** The address part that says which tab of a page is open: /settings/imports-exports?show=files. */
const PARAM = "show";

/** A page's open tab, kept in its address so a link can open it. The first tab is the one with no address part. */
export function useShow<T extends string>(tabs: readonly [T, ...T[]]): [T, (tab: T) => void] {
  const now = () => {
    const id = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get(PARAM);
    return tabs.find((t) => t === id) ?? tabs[0];
  };
  const [tab, setTab] = useState<T>(now);
  useEffect(() => {
    const follow = () => setTab(now());
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
    // The tabs are the same list for as long as the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const show = (next: T) => {
    const params = new URLSearchParams(window.location.search);
    if (next === tabs[0]) params.delete(PARAM);
    else params.set(PARAM, next);
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
    setTab(next);
  };
  return [tab, show];
}
