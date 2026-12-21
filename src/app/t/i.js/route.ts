import { siteOf } from "@/lib/visitorIdServer";
import { identifyScript } from "@/lib/visitorScript";

// The Visitor ID script for one site (docs/visitor-id.md). Sites with Visitor ID off get an empty file, so they
// never read a form. Cached for an hour, so a change in settings reaches every visitor within the hour.
export async function GET(request: Request) {
  const website = new URL(request.url).searchParams.get("w") ?? "";
  const site = await siteOf(website).catch(() => null);
  const on = site && (site.settings.companies || site.settings.people);
  const body = on ? identifyScript({ people: site.settings.people }) : "/* Arrowsterr Visitor ID is off for this site */";
  return new Response(body, {
    headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}
