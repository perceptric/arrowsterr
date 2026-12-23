"use client";
import { Button } from "@/components/ui";

/** Opens the browser's print window, where the viewer can save the page as a PDF. */
export function PrintButton() {
  return (
    <Button variant="primary" size="sm" className="print:hidden" onClick={() => window.print()}>
      Download PDF
    </Button>
  );
}
