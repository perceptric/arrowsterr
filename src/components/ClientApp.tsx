"use client";

import dynamic from "next/dynamic";
import { Opening } from "./ui";

// Sign-in sessions live in browser storage, so the app renders in the browser only. The blocks move
// from the first moment, while the app itself is still on its way.
export const ClientApp = dynamic(() => import("./App").then((m) => m.App), {
  ssr: false,
  loading: () => (
    <main className="flex min-h-screen items-center justify-center p-6">
      <Opening />
    </main>
  ),
});
