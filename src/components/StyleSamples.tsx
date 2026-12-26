"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { errorText } from "@/lib/errors";
import type { RunAuth } from "@/lib/runner";
import { GOOD_SAMPLES, MAX_SAMPLES, MIN_WORDS, readPaste, sameSample, siteOf, wordCount, type SampleCard, type StyleSample } from "@/lib/styleSamples";
import { BrandLogo } from "./BrandLogo";
import { NavIcon } from "./NavIcon";
import { post } from "./research/shared";
import { Button, Chip, ErrorNote, favicon, IconButton, Input, SidePanel, Switch, Tag, Thinking } from "./ui";
import { useWriterSettings } from "./writer/WriterSettings";

type Failed = { id: string; url: string; error: string };
type Loaded = { samples: SampleCard[]; failed: Failed[]; starters: SampleCard[]; posts: { url: string; title: string }[]; setup?: string };
type Added = { url: string; error?: string; sample?: SampleCard };

const many = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
const pathOf = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");

/**
 * Brand › Writing style: the articles Zippie writes like (src/lib/styleSamples.ts). Links or pasted writing go in the
 * box and show up as pages below it. Until the brand has one, the starter articles are used.
 */
export function StyleSamples({ sb, auth, brand, canEdit }: { sb: SupabaseClient; auth: RunAuth; brand: { id: string; name: string }; canEdit: boolean }) {
  const cfg = useWriterSettings(sb, brand, auth.workspaceId);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
  const [error, setError] = useState("");
  // Addresses being read now, and the ones that couldn't be, with why.
  const [reading, setReading] = useState<string[]>([]);
  const [missed, setMissed] = useState<Added[]>([]);
  const [open, setOpen] = useState<SampleCard | null>(null);

  useEffect(() => {
    let live = true;
    post<Loaded>(auth, "/api/style-samples", { action: "get", brandId: brand.id })
      .then((r) => live && setData(r))
      .catch((e) => live && setFailed(errorText(e)));
    return () => {
      live = false;
    };
  }, [auth, brand.id, tries]);

  async function add(input: string): Promise<boolean> {
    const { urls } = readPaste(input);
    const now = urls.length ? urls : [""];
    setError("");
    setMissed((m) => m.filter((x) => !now.some((u) => u === x.url || sameSample(u, x.url))));
    setReading((r) => [...r, ...now]);
    try {
      const { added } = await post<{ added: Added[] }>(auth, "/api/style-samples", { action: "add", brandId: brand.id, input });
      const saved = added.flatMap((a) => (a.sample ? [a.sample] : []));
      setData((d) => d && { ...d, samples: [...d.samples, ...saved], posts: d.posts.filter((p) => !saved.some((s) => sameSample(s.url, p.url))) });
      setMissed((m) => [...m, ...added.filter((a) => a.error)]);
      return saved.length > 0;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setReading((r) => r.filter((u) => !now.includes(u)));
    }
  }

  async function remove(id: string) {
    const before = data;
    setOpen(null);
    setError("");
    setData((d) => d && { ...d, samples: d.samples.filter((s) => s.id !== id), failed: d.failed.filter((f) => f.id !== id) });
    try {
      await post(auth, "/api/style-samples", { action: "remove", brandId: brand.id, id });
    } catch (e) {
      setData(before);
      setError(errorText(e));
    }
  }

  if (failed || cfg.failed)
    return (
      <ErrorNote
        error={failed || cfg.failed}
        onRetry={() => {
          setFailed("");
          setTries((n) => n + 1);
          cfg.retry();
        }}
      />
    );
  if (!data || !cfg.settings) return <Thinking text="Getting the writing samples..." />;

  const settings = cfg.settings;
  const own = data.samples;
  const using = own.length ? own : data.starters;
  const starters = data.starters.filter((s) => !own.some((o) => sameSample(o.url, s.url)));
  const full = own.length + data.failed.length >= MAX_SAMPLES;
  const off = !canEdit || Boolean(data.setup);
  const short = GOOD_SAMPLES - own.length;

  return (
    <div className="ws-page">
      <div className="aw-frame ws-switch">
        <span className="ws-switch__pages" aria-hidden="true">
          {using.slice(0, 3).map((s) => (
            <span key={s.id}>{s.url ? <BrandLogo src={favicon(siteOf(s.url))} name={siteOf(s.url)} size={16} /> : <NavIcon name="doc" />}</span>
          ))}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-read text-ink">Write from samples</span>
          <span className="text-note text-muted">
            {settings.samples ? `${brand.name}'s articles are written like the ${using.length === 1 ? "article" : `${using.length} articles`} below. The writing rules are off.` : `Zippie reads the articles below and writes ${brand.name}'s the same way. Until you turn this on, it follows the writing rules.`}
          </span>
        </span>
        <Switch on={settings.samples} label="Write from samples" disabled={off} onChange={(samples) => cfg.change({ ...settings, samples })} />
      </div>
      {data.setup ? <ErrorNote error={data.setup} /> : null}
      {cfg.error ? <ErrorNote error={cfg.error} onRetry={cfg.save} /> : null}

      {canEdit ? <AddBox brand={brand.name} full={full} disabled={off} busy={reading.length > 0} posts={full ? [] : data.posts} onAdd={add} /> : null}
      {error ? <ErrorNote error={error} onClose={() => setError("")} /> : null}
      {missed.length ? (
        <ul className="ws-missed">
          {missed.map((m) => (
            <li key={m.url || "text"}>
              <span className="min-w-0 flex-1">
                {m.url ? <b>{pathOf(m.url)}</b> : null}
                {m.error}
              </span>
              <IconButton size="xs" label="Dismiss" onClick={() => setMissed((all) => all.filter((x) => x !== m))}>
                ×
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}

      {own.length || reading.length || data.failed.length ? (
        <section className="flex flex-col gap-3">
          <div className="ws-head">
            <h2 className="aw-h3">{brand.name}&apos;s samples</h2>
            <span className="aw-num text-note text-muted">
              {own.length} of {MAX_SAMPLES}
            </span>
            {own.length && short > 0 ? <span className="ws-head__tip">Add {short} more, so Zippie can tell the style from the topic.</span> : null}
          </div>
          <div className="ws-grid">
            {own.map((s) => (
              <Page key={s.id} s={s} onOpen={() => setOpen(s)} />
            ))}
            {data.failed.map((f) => (
              <div key={f.id} className="ws-card ws-card--bad">
                <p className="ws-card__text">{f.error}</p>
                <Foot url={f.url} />
                {canEdit ? (
                  <Button size="sm" className="self-start" onClick={() => void remove(f.id)}>
                    Remove
                  </Button>
                ) : null}
              </div>
            ))}
            {reading.map((u) => (
              <div key={u || "text"} className="ws-card ws-card--reading" role="status">
                <span className="ws-lines" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <Foot url={u} line={u ? `Reading ${siteOf(u)}` : "Saving your writing"} />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {starters.length ? (
        <section className="flex flex-col gap-3">
          <div className="ws-head">
            <h2 className="aw-h3">Starter articles</h2>
            {own.length ? null : <Tag tone="brand">In use</Tag>}
            <span className="ws-head__tip">{own.length ? `Not in use, since ${brand.name} has its own.` : "Written by people at Salt Water Digital and monday.com. Add one of your own and these step aside."}</span>
          </div>
          <div className="ws-grid">
            {starters.map((s) => (
              <Page key={s.id} s={s} quiet={own.length > 0} onOpen={() => setOpen(s)} onKeep={canEdit && !off && !full && !reading.some((u) => sameSample(u, s.url)) ? () => void add(s.url) : undefined} />
            ))}
          </div>
        </section>
      ) : null}

      {canEdit && !off ? <TryIt auth={auth} brand={brand} like={using.length} /> : null}
      {open ? <Reader auth={auth} brandId={brand.id} card={open} onClose={() => setOpen(null)} onRemove={canEdit && !open.id.startsWith("starter:") ? () => void remove(open.id) : undefined} /> : null}
    </div>
  );
}

/** Where a sample is from: its site's mark and name, then who wrote it. */
function Foot({ url, author, line }: { url: string; author?: string; line?: string }) {
  return (
    <span className="ws-card__foot">
      {url ? <BrandLogo src={favicon(siteOf(url))} name={siteOf(url)} size={16} /> : <NavIcon name="doc" />}
      <span className="truncate">{line ?? (url ? siteOf(url) : "Pasted")}</span>
      {author ? <span className="truncate text-faint">{author}</span> : null}
    </span>
  );
}

/** A sample as a page: its title and opening lines, fading out where the page is cut. */
function Page({ s, quiet, onOpen, onKeep }: { s: SampleCard; quiet?: boolean; onOpen: () => void; onKeep?: () => void }) {
  return (
    <article className={`ws-card ${quiet ? "is-quiet" : ""}`}>
      <h3 className="ws-card__title">
        <button type="button" onClick={onOpen}>
          {s.title}
        </button>
      </h3>
      <p className="ws-card__text">{s.opening}</p>
      <div className="ws-card__end">
        <Foot url={s.url} author={s.author} />
        {onKeep ? (
          <Button size="sm" className="ws-card__keep" aria-label={`Add ${s.title} to your samples`} onClick={onKeep}>
            Add
          </Button>
        ) : s.words ? (
          <span className="aw-num text-note text-faint">{many(s.words, "word")}</span>
        ) : null}
      </div>
    </article>
  );
}

/** One box for links and for writing: it says what it sees as you type. */
function AddBox({ brand, full, disabled, busy, posts, onAdd }: { brand: string; full: boolean; disabled: boolean; busy: boolean; posts: Loaded["posts"]; onAdd: (input: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const seen = readPaste(text);
  const words = wordCount(seen.text);
  const ready = seen.urls.length > 0 || words >= MIN_WORDS;
  const says = !text.trim() ? "One link a line, or a few paragraphs." : seen.urls.length ? many(seen.urls.length, "article") : words < MIN_WORDS ? `${many(words, "word")}. Paste at least ${MIN_WORDS}, or links to articles.` : many(words, "word");

  async function send() {
    if (!ready || busy || disabled || full) return;
    const sent = text;
    setText("");
    // What couldn't be saved comes back to the box, unless something new is there.
    if (!(await onAdd(sent))) setText((now) => now || sent);
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="ws-add">
        <label htmlFor="ws-add" className="aw-h3">
          Which articles should {brand} sound like?
        </label>
        <textarea
          id="ws-add"
          className="ws-add__text aw-bare"
          rows={2}
          disabled={disabled || full}
          placeholder={full ? `That's all ${MAX_SAMPLES}. Remove one to make room.` : "Paste links to articles you like, or the writing itself"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends links. In pasted writing it's a new line, and Cmd or Ctrl with it sends.
            if (e.key !== "Enter" || e.shiftKey || !(e.metaKey || e.ctrlKey || seen.urls.length)) return;
            e.preventDefault();
            void send();
          }}
        />
        <div className="ws-add__end">
          <span className="text-note text-muted" aria-live="polite">
            {full ? "" : says}
          </span>
          <Button variant="primary" disabled={!ready || busy || disabled || full} onClick={() => void send()}>
            {busy ? "Reading..." : seen.urls.length > 1 ? "Add articles" : "Add article"}
          </Button>
        </div>
      </div>
      {posts.length ? (
        <div className="ws-posts">
          <span className="text-note text-muted">From your site</span>
          {posts.map((p) => (
            <Chip key={p.url} title={p.url} onClick={() => void onAdd(p.url)}>
              <span className="truncate">{p.title}</span>
            </Chip>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A topic in, an opening out: the quickest way to hear the style. */
function TryIt({ auth, brand, like }: { auth: RunAuth; brand: { id: string; name: string }; like: number }) {
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [out, setOut] = useState<{ topic: string; text: string } | null>(null);

  async function write() {
    if (busy || topic.trim().length < 3) return;
    setBusy(true);
    setError("");
    try {
      const { text } = await post<{ text: string }>(auth, "/api/style-samples", { action: "try", brandId: brand.id, topic });
      setOut({ topic, text });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="aw-frame">
      <div className="ws-try">
        <span className="flex flex-col">
          <h2 className="aw-h3">Hear it first</h2>
          <span className="text-ui text-muted">Zippie writes an opening like the {like === 1 ? "article" : `${like} articles`} above. Uses 3 tasks.</span>
        </span>
        <form
          className="ws-try__row"
          onSubmit={(e) => {
            e.preventDefault();
            void write();
          }}
        >
          <Input aria-label="What the opening is about" placeholder="What should it be about?" maxLength={160} value={topic} onChange={(e) => setTopic(e.target.value)} />
          <Button type="submit" disabled={busy || topic.trim().length < 3}>
            {busy ? "Writing..." : out ? "Write another" : "Write an opening"}
          </Button>
        </form>
        {error ? <ErrorNote error={error} /> : null}
      </div>
      {out ? (
        <div className={`ws-try__out ${busy ? "is-busy" : ""}`} aria-live="polite">
          <div>
            <h3 className="aw-h2">{out.topic}</h3>
            {out.text.split(/\n+/).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** A sample, whole, in the panel. */
function Reader({ auth, brandId, card, onClose, onRemove }: { auth: RunAuth; brandId: string; card: SampleCard; onClose: () => void; onRemove?: () => void }) {
  const [sample, setSample] = useState<StyleSample | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    post<{ sample: StyleSample }>(auth, "/api/style-samples", { action: "read", brandId, id: card.id })
      .then((r) => live && setSample(r.sample))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [auth, brandId, card.id, tries]);
  return (
    <SidePanel
      narrow
      title={card.title}
      kicker={[card.url ? siteOf(card.url) : "Pasted", card.author, card.words ? many(card.words, "word") : ""].filter(Boolean).join(" · ")}
      onClose={onClose}
      footer={
        card.url || onRemove ? (
          <div className="flex items-center gap-2">
            {card.url ? (
              <a className="aw-btn aw-btn--secondary" href={card.url} target="_blank" rel="noopener noreferrer">
                Open the article
              </a>
            ) : null}
            {onRemove ? (
              <Button variant="ghost" onClick={onRemove}>
                Remove
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      {error ? (
        <ErrorNote
          error={error}
          onRetry={() => {
            setError("");
            setTries((n) => n + 1);
          }}
        />
      ) : sample ? (
        <div className="ws-read">
          {sample.text.split(/\n+/).map((l, i) => {
            const head = l.match(/^(#{2,4}) (.+)$/);
            if (head) return head[1].length === 2 ? <h3 key={i}>{head[2]}</h3> : <h4 key={i}>{head[2]}</h4>;
            return l.startsWith("- ") ? (
              <p key={i} className="is-item">
                {l.slice(2)}
              </p>
            ) : (
              <p key={i}>{l}</p>
            );
          })}
        </div>
      ) : (
        <Thinking text="Opening the article..." />
      )}
    </SidePanel>
  );
}
