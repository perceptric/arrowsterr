import type { Metadata } from "next";
import { PricingPage } from "@/components/PricingPage";

export const metadata: Metadata = {
  title: "Pricing · Arrowsterr",
  description: "10 articles a month, written and published to your website for you, from $39 a month. 7-day free trial, no card.",
};

export default function Pricing() {
  return <PricingPage />;
}
