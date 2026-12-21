# Visitor ID

Visitor ID shows you which companies visit your site and, once someone fills in a form or signs in, who they are. That way you can see that Jane from Northwind read your pricing page twice before she booked a demo, and you can reach out while she's still deciding.

It lives on **Visibility › Visitors**, next to Analytics. This page explains how it works, what it will and won't do, and how to set it up. The rules come from Claritia's identity spec (`perceptric/claritia`, `docs/identity.md`), cut down to fit Arrowsterr's cookieless tracker.

## The rule above all others

A wrong match costs more than a missing one. If a rep says "Jane read the pricing page" and it was her coworker, they look careless in front of a buyer. So every rule below picks "unknown" over a guess:

- A person needs proof: an email they typed into a form, or a sign-in your site passes to us.
- A company from a network is shown with a **By network** tag, so nobody mistakes a good guess for a fact.
- Every match can be traced back to what made it, and undone.

## What a visitor is

Arrowsterr's tracker is Umami, and it uses no cookies. Umami knows a visitor as one browser on one site for about a month (it works this out from the IP address, the browser and a salt that changes each month). Visitor ID attaches its matches to that visitor, so everything they did before filling in a form shows up under their name too.

Here's the catch, and it's worth knowing: two coworkers on the same office network with the same browser version can look like one visitor. That's why a visitor with two different emails is marked **Shared** (we show the latest person), and one with three different emails in a day shows nobody at all.

## Companies

When **Companies** is on, the tracker's first event from each visitor tells the server their address. The server:

1. Works out the network: the `/24` for IPv4 or the `/48` for IPv6. The full address is never stored.
2. Asks IPinfo who owns that network, once every 30 days per network. The answer is company data only, and it's shared across brands in `visitor_networks`.
3. Saves the visitor's network in `visitor_sessions`.

A visitor's company is then picked in this order:

| Order | From | Shown as |
| --- | --- | --- |
| 1 | The person's work email (or a role inbox like `sales@acme.com`) | Plain |
| 2 | A network your own known visitors proved: 3 or more people from one company, and fewer than 1 in 10 from anywhere else, in the last 60 days | By network |
| 3 | IPinfo's match, when the network is a business, school or government network at 70+ confidence | By network |
| 4 | Nothing | Unknown, with the country |

Home broadband, phone carriers, VPNs and cloud hosts never name a company, since one of them holds thousands. Confidence is 90 when the company also owns the network, 75 for a business on an ISP line and 60 otherwise (ported from Claritia's `src/lib/company/ipinfo.ts`).

If a match is wrong, **Mark wrong company** in the visitor's panel stops matching that network for the brand. You can undo it in Visitor ID settings.

## People

When **People** is on, the tracker loads a small extra script, `/t/i.js`. Sites with Visitor ID off get an empty file, so their forms are never read.

| Source | How | Shown as |
| --- | --- | --- |
| Form | When a form is sent, the script reads one field, the email, and nothing else | Form |
| HubSpot embedded form | HubSpot's own "form submitted" message | Form |
| Signed sign-in | `arrowsterr("identify", { userId, email, iat, token })`, signed on your server with your sign-in secret | Verified |
| Unsigned sign-in | The same call without a valid signature | Unverified |

The script finds the email field in this order: `type=email`, then `autocomplete=email`, then a name or id with "email", then a text field labelled email. It never reads passwords, card fields, one-time codes or anything inside `data-arrowsterr-ignore`. Forms that send with `fetch` from a button click never fire a submit event, so put `data-arrowsterr-form="Demo"` on that button.

The server then cleans the email the way mail providers do (Gmail ignores dots and `+tags`, for example), drops throwaway domains and domains that can't take mail, and sorts it:

- **Work** email: a person, and their company.
- **Free** email (Gmail, Outlook and so on): a person, but no company.
- **Role** inbox (`sales@`, `info@` and the rest): a company hint only, never a person.
- **Your team's** domain (your brand's own domain, plus any you add): the visitor is marked **Your team** and kept out of buyer counts.

Each one is saved as evidence in `visitor_evidence`. Evidence is written once and only ever revoked, and a visitor's person is worked out from it every time the page loads. So **Unlink person** just revokes that visitor's evidence, and the page shows them as anonymous straight away.

### Shared and tainted browsers

| What happened | What you see |
| --- | --- |
| One person | Their email, tagged Form, Verified or Unverified |
| Two or more people over time | The latest person, tagged Shared, with everyone listed in the panel |
| Three people within 24 hours, or two unsigned sign-ins within 24 hours | Nobody. It's usually a kiosk, a teammate testing a form, or a bot |
| Any email on your team's domain | Your team |

### Signing sign-ins

On your server, right after someone signs in:

```js
import { createHmac } from "node:crypto";

export function arrowsterrIdentify(userId, email) {
  const iat = Math.floor(Date.now() / 1000);
  const token = createHmac("sha256", process.env.ARROWSTERR_IDENTIFY_SECRET)
    .update(`v1|${WEBSITE_ID}|${userId}|${email.toLowerCase()}|${iat}`)
    .digest("base64url");
  return { userId, email, iat, token };
}
```

Then in the page, with what that returned:

```js
window.arrowsterr = window.arrowsterr || function () { (window.arrowsterr.q = window.arrowsterr.q || []).push(arguments); };
arrowsterr("identify", signed);
```

The stub on the first line queues the call if the script hasn't loaded yet. A signature is good for 24 hours. **Make new secret** keeps the old one working until you press **Stop old secret**, so you can update your server first. The settings panel shows this snippet with your website id filled in.

## Privacy

These checks run before anything is saved, and the stricter rule always wins:

- **Global Privacy Control** (the `Sec-GPC` header or `navigator.globalPrivacyControl`): nothing is matched or saved.
- **EU, EEA, UK and Switzerland**: nothing is matched until the site's consent tool says yes. The script reads `arrowsterr("consent", true)`, Cookiebot, OneTrust or Google Consent Mode. A visitor whose country we can't tell counts as strict.
- Nothing is stored in the browser, and the full IP address is never stored.
- Matches stay inside one brand. The same person on two brands' sites stays two unrelated records.
- **Erase person** deletes the person and all of their evidence, on every browser. Their page views stay in Umami without a name.
- Once a day, the worker deletes each visitor's saved network after 13 months, revoked evidence 12 months after it was revoked, and network owners older than 30 days.

When you turn Visitor ID on, add the paragraph from `docs/legal/tracking-notice.md` (or the settings panel) to your privacy policy. IPinfo is listed as a sub-processor in `docs/legal/dpa.md`.

## Setup

1. Add `IPINFO_TOKEN` to the app's server settings. Set `IPINFO_COMPANY=1` if your IPinfo plan includes company data. Without company data, companies still come from work emails and learned networks.
2. Open **Visitors**. If the brand's site isn't connected yet, **Connect your website** gives you the code to paste.
3. Press **Set up Visitor ID**, turn on Companies, People or both, and save.
4. Paste the privacy paragraph into your privacy policy.

`supabase/116_visitor_id.sql` adds the tables, and the app runs it on its own.

## Files

| File | What it does |
| --- | --- |
| `src/lib/visitorId.ts` | The matching rules: a visitor's person, their company, learned networks and the plain-English reasons. Pure, so the browser and tests use it too |
| `src/lib/visitorCheck.ts` | Email cleaning, networks, reading IPinfo, reading Umami's visitor id and checking signatures |
| `src/lib/visitorIdServer.ts` | Settings, network lookups, saving evidence, loading a page's data and retention |
| `src/lib/visitorScript.ts` | The browser script served at `/t/i.js` |
| `src/app/t/api/send/route.ts` | The tracker's proxy to Umami, which now notes each visitor's network |
| `src/app/t/api/identify/route.ts` | Form emails, sign-ins and consent from sites |
| `src/app/api/visitors/route.ts` | The Visitors page's data and actions |
| `src/components/VisitorsPage.tsx` | The page, the visitor and company panels and the settings panel |

## What it adds to the monthly bill (prices marked "check")

Assuming each brand with Visitor ID sees about 10,000 new networks a month after caching:

| Line | Beta (50 brands) | Growth (500 brands) |
| --- | --- | --- |
| IPinfo with company data (check the current plan and its lookup limit) | about $250 (check) | about $1,000 (check) |
| Database rows (one small row per visitor, one per email) | $0 on the current server | $0 on the current server |
| Claude tokens | $0 (Visitor ID makes no AI calls) | $0 |
| **Added each month** | **about $250 (check)** | **about $1,000 (check)** |

Without company data, IPinfo's Lite plan is free (check its terms), and the bill is $0.

## What isn't built yet

These are in Claritia's spec and would be good next steps:

- Company details (size, industry) from an enrichment vendor, and company scores.
- Calendly, Marketo and Typeform adapters, and tracked email links.
- Alerts when a target company visits, and a CRM sync.
- Cross-domain hops between a brand's domains.

If you'd like to try it first, turn on Companies alone for a week. It only reads networks, so it's a gentle way to see what Visitor ID finds before you turn on People. Happy hunting!
