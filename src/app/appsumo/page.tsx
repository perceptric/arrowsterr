import type { Metadata } from "next";
import { ArriveFromAppSumo } from "@/components/AppSumo";

export const metadata: Metadata = { title: "AppSumo license · Arrowsterr", robots: { index: false, follow: false } };

// The OAuth redirect URL in AppSumo's Partner Portal: where a buyer lands after "Activate" (docs/appsumo.md).
export default function AppSumoPage() {
  return <ArriveFromAppSumo />;
}
