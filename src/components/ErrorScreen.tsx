import type { ReactNode } from "react";
import { Figure } from "./Figure";
import { Logo } from "./Logo";

/** The full-page message behind the 404 and error pages. */
export function ErrorScreen({ code, title, children, actions }: { code: string; title: string; children: ReactNode; actions: ReactNode }) {
  return (
    <main className="flex min-h-screen bg-paper items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-md flex-col items-center gap-6 text-center">
        <Logo size="md" />
        <Figure name="zippie" play className="w-80" />
        <span className="sr-only">{code}</span>
        <h1 className="text-title text-ink">{title}</h1>
        <div className="text-lead text-muted">{children}</div>
        <div className="flex flex-wrap justify-center gap-2">{actions}</div>
      </div>
    </main>
  );
}
