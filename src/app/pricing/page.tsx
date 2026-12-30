import type { Metadata } from "next";
import { PricingPage } from "@/components/PricingPage";

export const metadata: Metadata = {
  title: "Pricing · Arrowsterr",
  description: "AI agents that get customers from Google and AI answers. Zippie plans, writes and publishes the articles. From $39 a month. 7-day free trial, no card.",
};

export default function Pricing() {
  return <PricingPage />;
}
