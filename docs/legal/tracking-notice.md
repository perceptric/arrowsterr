# Tracking script: notice for customers

Customers who install the Arrowsterr tracking script can paste this into their own privacy policy.

---

**Website analytics**

We use Arrowsterr to understand how people find and use this website, including visits that come from AI assistants like ChatGPT and Perplexity. Arrowsterr records pages viewed, the site you came from, your device and browser type, your country, how far you scroll, and clicks on buttons and links. It does not use cookies, does not record what you type into forms, and does not store your full IP address. The data is used only for statistics about this website. Arrowsterr processes it on our behalf under a data processing agreement. Our legal basis is our legitimate interest in understanding and improving our website.

---

## Do customers need a cookie banner for it?

In most cases, no. The script sets no cookies and stores nothing on the visitor's device, so the EU cookie consent rule (ePrivacy) usually does not apply to it. Customers still need to mention it in their privacy policy, as above. Some countries' regulators read the rules more strictly. A customer who already asks for consent for all analytics can load the script only after consent.

## With Visitors on

Everything above stays true until you add your Visitors key to the tag (the `data-site` part). Once it's there, add this paragraph too, so your visitors know what changed.

---

**Company and contact matching**

We also use Arrowsterr to see which companies visit this website. Arrowsterr asks a data partner which company owns the network you browse from, and keeps only a scrambled version of your IP address, never the address itself. When you send us a form, Arrowsterr reads the email address and name you entered (and no other field), so we can connect your visit to your enquiry. It keeps visits for 90 days, and you can ask us to delete yours at any time. Arrowsterr respects Global Privacy Control and Do Not Track.

---

Here's why the wording matters: an email from a form ties a visit to a named person, which is personal data under the GDPR and similar laws. Outside the EU, the UK and Switzerland, your legal basis is usually legitimate interest. Inside them, you'll usually want consent first. The easy way is to call `Arrowsterr.consent(false)` when the page loads and `Arrowsterr.consent(true)` once your cookie banner says yes. That call stores one small "off" flag in the browser, which counts as a strictly necessary setting. It's worth a quick check with whoever handles privacy for you before you add the key.

