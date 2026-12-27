import assert from "node:assert/strict";
import { test } from "node:test";
import { articleSchema, faqsIn, type ArticleFacts } from "../src/lib/articleSchema.ts";

const brand = { name: "Acme", domain: "acme.com", logo: "https://acme.com/logo.png" };
const HTML = `<h1>CRM tools</h1><p>Intro.</p><h2>Pricing</h2><h3>Free plans</h3><p>Some.</p>
<h2>Frequently asked questions</h2><h3>What is the <em>cheapest</em> CRM?</h3><p>HubSpot has a <a href="https://a.com">free plan</a>.</p><h3>Is it for startups?</h3><p>Yes.</p><ul><li>It grows.</li></ul><h3>No answer yet?</h3>
<h2>Next steps</h2><h3>Try it</h3><p>Today.</p>`;
type Node = Record<string, unknown> & { "@type": string };
const graph = (a: Partial<ArticleFacts>) => (JSON.parse(articleSchema({ title: "CRM tools", html: HTML, brand, at: null, ...a })) as { "@graph": Node[] })["@graph"];

test("the FAQ is the questions under the FAQ heading that have an answer, and nothing after its section", () => {
  assert.deepEqual(faqsIn(HTML), [
    { q: "What is the cheapest CRM?", a: "HubSpot has a free plan." },
    { q: "Is it for startups?", a: "Yes. It grows." },
  ]);
  assert.deepEqual(faqsIn("<h2>Pricing</h2><h3>Is it free?</h3><p>Yes.</p>"), []);
});

test("every article gets a blog post by its brand, and a FAQ page only when it has a FAQ", () => {
  assert.deepEqual(graph({}).map((n) => n["@type"]), ["BlogPosting", "FAQPage"]);
  const [post, ...rest] = graph({ html: "<p>Hi.</p>", description: "About CRMs.", image: "https://acme.com/a.png" });
  assert.equal(rest.length, 0);
  assert.deepEqual(post, {
    "@type": "BlogPosting",
    headline: "CRM tools",
    description: "About CRMs.",
    image: "https://acme.com/a.png",
    publisher: { "@type": "Organization", name: "Acme", logo: { "@type": "ImageObject", url: "https://acme.com/logo.png" } },
    author: { "@type": "Organization", name: "Acme", url: "https://acme.com" },
  });
});

test("a draft has no dates, and an update keeps the day the page first went live", () => {
  assert.equal(graph({})[0].datePublished, undefined);
  const first = articleSchema({ title: "T", html: "", brand, at: "2027-01-04T09:00:00Z" });
  assert.equal(JSON.parse(first)["@graph"][0].datePublished, "2027-01-04");
  const [again] = graph({ at: "2027-03-01T09:00:00Z", url: "https://acme.com/crm", was: first });
  assert.deepEqual([again.datePublished, again.dateModified, again.url], ["2027-01-04", "2027-03-01", "https://acme.com/crm"]);
  // A page that was live before this has no first day on record, so none is made up.
  const [old] = graph({ at: "2027-03-01T09:00:00Z", was: null });
  assert.deepEqual([old.datePublished, old.dateModified], [undefined, "2027-03-01"]);
});

test("text in the article can't close the script tag it goes in", () => {
  const out = articleSchema({ title: "Escaping </script> tags", html: "", brand, at: null });
  assert.equal(out.includes("</script>"), false);
  assert.equal(JSON.parse(out)["@graph"][0].headline, "Escaping </script> tags");
});
