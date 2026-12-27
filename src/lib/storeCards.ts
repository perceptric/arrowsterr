// What Zippie's question card and permission card hold (docs/store-skills-plan.md, sections 7 and 8). No server code
// here: the tools make them, the chat draws them, and a reload reads them back from the saved tool result.

export type QuestionCard = { questions: { question: string; options: string[]; many: boolean }[] };
export type PermissionKind = "products" | "pictures" | "catalog" | "analytics";
export type PermissionCard = {
  kind: PermissionKind;
  /** The person's work this is for, in Zippie's words. */
  why: string;
  /** The Shopify store to ask. Null: the button opens a page instead. */
  store: { connectionId: string; name: string; /** Shopify's own sign-in can ask for it. False: it was connected with a pasted token. */ signIn: boolean } | null;
  /** Only an admin can change what a store allows. */
  admin: boolean;
};

export const SHOPIFY_SCOPE: Record<"products" | "pictures", string> = { products: "write_products", pictures: "write_files" };

export const PERMISSION: Record<PermissionKind, { title: string; what: string; path?: string; action: string }> = {
  products: { title: "Edit products", what: "Zippie changes descriptions, FAQs, SEO titles, product types and barcodes, after you approve each one. Shopify's permission covers the whole product, but Zippie never changes prices, stock or orders.", action: "Allow in Shopify" },
  pictures: { title: "Edit picture descriptions", what: "Zippie writes the short description behind each picture, after you approve it. Shopify calls this access to files.", action: "Allow in Shopify" },
  catalog: { title: "Read your products", what: "Connect Shopify, WooCommerce, Google Merchant Center or a product file, so Zippie can see what you sell.", path: "/ai-shopping?catalog=open", action: "Connect products" },
  analytics: { title: "Read your orders", what: "Connect Google Analytics, so Zippie can count the orders and sales that came from AI.", path: "/analytics", action: "Connect Google Analytics" },
};

const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** The questions as Zippie wrote them, checked: one to three, each with two to four different answers. Null when none stand. */
export function questionCard(raw: unknown): QuestionCard | null {
  const list = (Array.isArray(raw) ? raw : []) as { question?: unknown; options?: unknown; many?: unknown }[];
  const questions = list
    .map((q) => ({ question: str(q?.question, 300), options: [...new Set((Array.isArray(q?.options) ? q.options : []).map((o) => str(o, 120)).filter(Boolean))].slice(0, 4), many: q?.many === true }))
    .filter((q) => q.question && q.options.length >= 2)
    .slice(0, 3);
  return questions.length ? { questions } : null;
}

/** The person's answers as the message that goes back to Zippie. A question with none was skipped. */
export function answersText(card: QuestionCard, answers: string[][]): string {
  return card.questions.map((q, i) => `${q.question}\n${answers[i]?.length ? answers[i].join(", ") : "Skipped"}`).join("\n\n");
}
