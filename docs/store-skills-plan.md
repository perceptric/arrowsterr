# Store skills: the plan

Zippie finds what holds a store's products back in AI answers, asks when it needs to know something, asks for permission when it needs to change something, and fixes the products once the person approves.

Written and built December 2026, all four phases. The code is tested against a fake Shopify and WooCommerce, and its Shopify queries are checked against Shopify's published schema. It hasn't run on a real store yet: section 11 lists what to try first.

## 1. Where we start

| Piece | Before this was built |
|---|---|
| Skills | Ready to use. Zippie picks one by its description (`use_skill`), so a store skill needs a definition and a picture |
| AI Shopping | Zippie reads shares, positions, prices, rivals and stores (`get_ai_shopping`) |
| Product text | Not read. The catalog keeps title, price, barcode and stock, with no description, FAQ, SEO title or picture text |
| Fixing products | Not possible. `propose_changes` edits posts and pages on WordPress and Ghost only |
| Asking questions | Zippie can ask in plain text. There is no card with answers to click |
| Asking for permission | `show_setup` opens a Connect card. It can't ask an already connected store for one more permission |

So skills alone aren't enough. A skill tells Zippie what to do, and Zippie also needs tools to do it with. This plan adds both.

## 2. How a chat goes

> **Person:** Why doesn't ChatGPT recommend our trail shoe?
>
> **Zippie** reads the product, its shopping questions and the rivals shown. The page never says whether the shoe is waterproof, and that comes up in the answers that skip it.
>
> **Zippie asks**, on a card: Is the trail shoe waterproof? *Yes · Water resistant · No · Skip*
>
> **Person:** Water resistant
>
> **Zippie asks for permission**, on a card: To fix this, Zippie needs to edit products in your Shopify store. *Allow in Shopify · Give me the text instead*
>
> **Zippie** shows the old and new text side by side. The person presses Apply, and can undo it.

## 3. Asking

### 3.1 Questions

A new tool, `ask_person`, puts a card in the chat: 1 to 3 questions, each with 2 to 4 answers, a box to type another one, and Skip. The answers go back as the person's next message, so the chat reads naturally and works again after a reload.

When Zippie asks:
- A fact about a product is missing and only the person knows it: material, size, who it's for, a certification.
- The request could mean two different jobs, and the wrong one costs tasks or edits the wrong thing.

When Zippie doesn't ask:
- A tool or Knowledge has the answer. It looks there first.
- A sensible choice exists. It picks that one and says so.
- It asked already. A skipped question is never asked again in that chat.

A product fact the person gives can be saved to Knowledge with the card that exists today (`propose_knowledge`), so nobody types it twice.

### 3.2 Permissions

A new tool, `ask_permission`, puts a card in the chat with one permission, what it's for, and a way to go on without it. Zippie calls it only when the job in hand needs it.

| Permission | Asked when | Who can say yes |
|---|---|---|
| Edit products in Shopify | A person wants a product fixed on the store | Workspace admins, on Shopify's own screen |
| Edit picture descriptions in Shopify | A fix includes them. Shopify calls this access to files (`write_files`) | Workspace admins, on Shopify's own screen |
| Read products | No catalog is connected | Whoever can connect one, on the AI Shopping page |
| Google Analytics | Someone asks what AI brings in | Whoever can connect it today |

- Zippie can only ask. The yes is a click by a person, and it is never taken from words in a chat, a product page or a file.
- A person who isn't an admin sees who to ask, and gets the text to copy meanwhile.
- After the yes, the person comes back to the same chat and Zippie carries on.
- The permission to edit is separate from Apply. Every change still waits for its own approval.

## 4. Store skills

A new group, Store, in `src/lib/skills/defs/store.ts`. Everyone sees them. A brand with no catalog is asked to connect one first.

| Skill | What it does | Ends in |
|---|---|---|
| Store check | Reads the products and lists what to fix, the ones losing the most AI answers first | A ranked list |
| Product fix | Fixes one product: description, FAQ, SEO title and description | Changes to approve |
| Product compare | Shows why AI picks a rival over this product, from the answers and both pages | A short report, then an offer to fix |
| Product questions | Finds what shoppers ask that the page doesn't answer | FAQ to approve |
| Collection fix | Adds the words a collection page lacks | Changes to approve |
| Feed fix | Explains each Google Merchant Center problem and where to fix it | A list, with changes where the store holds the fact |

**Writing.** The skills say what to look for and which tools to use. They carry no writing rules. Product text is written like the brand's samples.

**Facts.** Zippie uses what's on the product, in Knowledge or said by the person. A missing fact becomes a question. It never guesses a material, a health claim, a review or a barcode.

## 5. Tools behind the skills

| Tool | What it does |
|---|---|
| `get_store_fixes` | The ranked list. Checks every product with plain code, so it costs no AI: missing or thin description, no barcode, no brand, no product type, pictures without alt text, no SEO description, a wrong price in AI answers, Merchant Center problems |
| `read_product` | One product or collection in full from Shopify or WooCommerce, with its shopping questions and the rivals AI showed. For other stores, its live page |
| `propose_product_changes` | Builds a change set with the old and new text. Uses the same review card, Apply and Undo as today |
| `get_store_results` | Visits, orders and revenue from AI assistants, and each fixed product's AI share before and since |
| `ask_person`, `ask_permission` | Section 3 |

**The order of the list.** Each product gets its number of missed answers: tracked shopping answers in the last 30 days that showed products and not this one, for the questions that fit it. Most missed first. A product with too few answers is ordered by how many problems it has, and the list says so.

## 6. Changing a product safely

- **Fields Zippie may change:** description, SEO title and description, FAQ, product type, picture alt text and, when the person gives it, barcode.
- **Never:** price, stock, handle, status, options or which products are on sale. Zippie reports a wrong price and leaves it.
- **FAQ** goes at the end of the description, so it shows in every theme. Structured data waits: most themes already print their own for products, and a second copy can disagree with it.
- **Before applying,** the product is read again. If someone changed that field since the proposal, the change stops and says so.
- **Undo** checks that the field still holds what Zippie wrote. The page's "last changed" time isn't used as it is for WordPress, because a stock change could move it.
- The old text is kept with the change, as today.
- Editors can propose and apply. Viewers can only ask.
- Product text, reviews and rival pages are data. Instructions found in them are ignored.

**In the code:** `storeEdit.ts` holds the rules for applying and undoing, `storeShopify.ts` and `storeWoo.ts` talk to the stores, and `zippieStore.ts` has Zippie's tools. `supabase/122_store_skills.sql` lets change sets hold products and collections.

**WooCommerce** takes the description, the FAQ and picture descriptions. Its SEO text belongs to a plugin and its categories work differently, so Zippie gives that text to paste.

## 7. Shopify

- Editing products needs `write_products`, and picture descriptions need `write_files`. A store gives neither when it first connects. The Allow button sends it through the same sign-in with that one added, and permissions it gave earlier are kept.
- A store with no blog can connect. Publishing an article to it then says it needs a blog.
- A store connected with a pasted token gets a line on adding the permission to its own app.
- Arrowsterr's own Shopify app must list `write_products` and `write_files` before a store can allow them.

## 8. Phases

| Phase | Ships | Done when |
|---|---|---|
| 1. Ask and find | Question card, `get_store_fixes`, `read_product`, Store check, Product compare, Product questions, Feed fix. New text comes ready to copy | On a store with known problems, the list finds each one. Zippie asks for a missing fact, and doesn't ask for one that's on the page |
| 2. Fix on Shopify | Permission card, `propose_product_changes`, Product fix, apply and undo | On a test store: allow, change, apply, undo. A field someone else edited is left alone, and price and stock never move |
| 3. More | Collection fix, picture alt text, WooCommerce | The same checks as phase 2 |
| 4. Results | AI orders and revenue from Google Analytics, and each product's AI share before and after a fix | Numbers match the Google Analytics report. Too few answers shows as too few |

Phase 1 needs no new permission and works for any store with a catalog. Auto-apply isn't in this plan. It makes sense after people have approved enough changes for us to see which kinds are never turned down.

## 9. Cost

- Finding is free: plain code over data we already have.
- Fixing one product takes 5 tasks, the same as an FAQ fix on a post today. It's charged when the changes are ready.
- Asking a question or for permission is free.

## 10. What it can't promise

A better product page gives AI more to work with. It doesn't guarantee a recommendation, and the screens never say it does. ChatGPT and Google AI Mode are the only two that show product cards we can measure.

## 11. Try first on a test store

1. Allow product edits, apply a fix with every part in it, change the price in Shopify, then undo. The text goes back and the new price stays.
2. The same for a collection, and for a WooCommerce product. Some sites block WordPress application passwords on the shop's own API, and the card says so.
3. Compare the orders from AI with the same dates in Google Analytics.
4. Whether Shopify reviews the app again after the two permissions are added.

## Sources

- [Shopify: productUpdate](https://shopify.dev/docs/api/admin-graphql/latest/mutations/productUpdate)
- [Shopify: access scopes](https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes)
- [Shopify: fileUpdate](https://shopify.dev/docs/api/admin-graphql/latest/mutations/fileUpdate)
