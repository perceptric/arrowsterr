"use client";

import { useEffect, useState } from "react";
import type { RunAuth } from "@/lib/runner";
import { errorText } from "@/lib/errors";
import { answersText, PERMISSION, SHOPIFY_SCOPE, type PermissionCard, type QuestionCard } from "@/lib/storeCards";
import { NavIcon } from "../NavIcon";
import { Button, Chip, ErrorNote, Input } from "../ui";
import { goTo, type SendFn, type useApi } from "./Cards";

// The two cards where Zippie asks the person something (docs/store-skills-plan.md, section 3). Both go quiet
// once the chat has moved on: `past` is true when a later message is there.

/** One to three questions with answers to press, room for the person's own words, and Skip. */
export function AskPersonCard({ card, past, onSend }: { card: QuestionCard; past: boolean; onSend: SendFn }) {
  const [picked, setPicked] = useState<string[][]>(() => card.questions.map(() => []));
  const [own, setOwn] = useState<string[]>(() => card.questions.map(() => ""));
  const answers = card.questions.map((_, i) => [...picked[i], ...(own[i].trim() ? [own[i].trim()] : [])]);
  const toggle = (i: number, option: string) => {
    const has = picked[i].includes(option);
    setPicked(picked.map((p, j) => (j !== i ? p : has ? p.filter((x) => x !== option) : card.questions[i].many ? [...p, option] : [option])));
    // One answer to a question: picking one drops the words typed for it.
    if (!card.questions[i].many) setOwn(own.map((t, j) => (j === i ? "" : t)));
  };
  const type = (i: number, text: string) => {
    setOwn(own.map((t, j) => (j === i ? text : t)));
    if (!card.questions[i].many && text.trim()) setPicked(picked.map((p, j) => (j === i ? [] : p)));
  };
  return (
    <form
      className="zp-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (answers.some((a) => a.length)) onSend(answersText(card, answers));
      }}
    >
      {card.questions.map((q, i) => (
        <fieldset key={q.question} className="flex min-w-0 flex-col gap-2.5" disabled={past}>
          <legend className="mb-2.5 text-lead font-medium text-ink">{q.question}</legend>
          <div className="flex flex-wrap gap-2">
            {q.options.map((o) => (
              <Chip key={o} className="py-1 text-left whitespace-normal" on={picked[i].includes(o)} onClick={past ? undefined : () => toggle(i, o)}>
                {o}
              </Chip>
            ))}
          </div>
          {past ? null : <Input value={own[i]} onChange={(e) => type(i, e.target.value)} placeholder="Something else" aria-label={`Your own answer: ${q.question}`} maxLength={500} />}
        </fieldset>
      ))}
      {past ? null : (
        <div className="flex gap-2">
          <Button type="submit" variant="primary" size="sm" disabled={!answers.some((a) => a.length)}>
            Send
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onSend(answersText(card, card.questions.map(() => [])))}>
            Skip
          </Button>
        </div>
      )}
    </form>
  );
}

/** Something Zippie needs the person to allow. Only the store's own answer counts, so the button goes to Shopify. */
export function AskPermissionCard({ card, past, api, auth, onSend }: { card: PermissionCard; past: boolean; api: ReturnType<typeof useApi>; auth: RunAuth; onSend: SendFn }) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const p = PERMISSION[card.kind];
  const { store } = card;

  // The sign-in window's answer (api/cms/shopify/callback).
  useEffect(() => {
    if (!waiting || !store) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== "arrowsterr:shopify") return;
      setWaiting(false);
      if (e.data.ok) onSend(`I allowed it on ${store.name}. Go on.`);
      else setError(String(e.data.reason ?? "Shopify didn't allow it. Try again."));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [waiting, store, onSend]);

  const allow = async () => {
    if (!store) return;
    setError("");
    // Open the window first, inside the click, so the browser doesn't block it; then send it to Shopify.
    const w = window.open("about:blank", "arrowsterr-shopify", "width=760,height=820");
    if (!w) return setError("Your browser blocked the Shopify window. Allow pop-ups for this site and try again.");
    try {
      const r = await api<{ url: string }>("/api/cms", { action: "oauth_start", kind: "shopify", connectionId: store.connectionId, brandId: auth.brandId, scopes: [SHOPIFY_SCOPE[card.kind as "products" | "pictures"]] });
      w.location.href = r.url;
      setWaiting(true);
    } catch (e) {
      w.close();
      setError(errorText(e));
    }
  };

  return (
    <div className="zp-card">
      <div className="flex items-start gap-3">
        <span className="zp-card__icon">
          <NavIcon name="lock" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-lead font-medium text-ink">{store ? `${p.title} on ${store.name}` : p.title}</p>
          {card.why ? <p className="text-ui text-body">{card.why}</p> : null}
          <p className="text-ui text-muted">{p.what}</p>
          {!past && store && !card.admin ? <p className="text-ui text-ink">Ask a workspace admin to allow it. They can open this chat and press the button.</p> : null}
          {!past && store && card.admin && !store.signIn ? (
            <p className="text-ui text-ink">
              This store is connected with a pasted token. In Shopify, open the app you made for Arrowsterr, add the {SHOPIFY_SCOPE[card.kind as "products" | "pictures"]} scope and install it again.
            </p>
          ) : null}
        </div>
      </div>
      {error ? <ErrorNote error={error} /> : null}
      {past ? null : (
        <div className="flex flex-wrap gap-2">
          {store?.signIn ? (
            <Button variant="primary" size="sm" onClick={allow} disabled={waiting} aria-busy={waiting || undefined}>
              {waiting ? "Waiting for Shopify..." : p.action}
            </Button>
          ) : p.path ? (
            <Button variant="primary" size="sm" onClick={() => goTo(p.path!)}>
              {p.action}
            </Button>
          ) : null}
          {store?.signIn ? null : (
            <Button variant="secondary" size="sm" onClick={() => onSend(store ? "It's allowed now. Go on." : "It's connected now. Go on.")}>
              Continue
            </Button>
          )}
          {store ? (
            <Button variant="ghost" size="sm" onClick={() => onSend("Give me the text instead, and I'll paste it in myself.")}>
              Give me the text instead
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}
