import type { Metadata } from "next";
import { PricingPage } from "@/components/PricingPage";

export const metadata: Metadata = {
  title: "Pricing · Arrowsterr",
  description: "Zippie plans, writes and publishes the articles that bring you customers. From $39 a month. 7-day free trial, no card.",
};

export default function Pricing() {
  return <PricingPage />;
}
