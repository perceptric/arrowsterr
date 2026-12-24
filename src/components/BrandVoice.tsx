"use client";

import { useEffect, useRef, useState } from "react";
import { cleanVoice, MAX_URLS, sampleUrls, type BrandVoice, type VoiceRow } from "@/lib/brandVoice";
import type { RunAuth } from "@/lib/runner";
import { post } from "./research/shared";
import { NavIcon } from "./NavIcon";
import { useAutoSave } from "./useAutoSave";
import { Button, ChipsInput, ErrorNote, IconButton, Input, Prop, Thinking } from "./ui";
import { errorText } from "@/lib/errors";

type Status = "" | "saving" | "saved";
const SAVE_AFTER_MS = 700;
const empty = (): BrandVoice => cleanVoice({});
// Drops the scheme and a leading "www.": matches "https://www.momos.com/blog", leaves "momos.com/blog" alone.
// https://regex101.com/?regex=%5Ehttps%3F%3A%5C%2F%5C%2F(www%5C.)%3F&testString=https%3A%2F%2Fwww.momos.com%2Fblog
const SCHEME = /^https?:\/\/(www\.)?/;
// One slash at the very end: matches "momos.com/blog/", not "momos.com/blog".
// https://regex101.com/?regex=%5C%2F%24&testString=momos.com%2Fblog%2F
const TRAILING_SLASH = /\/$/;
const shortUrl = (u: string) => u.replace(SCHEME, "").replace(TRAILING_SLASH, "");
const STATUS_TEXT: Record<Exclude<Status, "">, string> = { saving: "Saving...", saved: "Saved" };
/** What the save note says: the save in flight, the last one, or the date it was last saved. */
const savedNote = (status: Status, updatedAt: string | undefined) => {
  if (status) return STATUS_TEXT[status];
  return updatedAt ? `Saved ${new Date(updatedAt).toLocaleDateString()}` : "";
};
/** The Learn button's words: busy, first run, or again. */
const distillLabel = (busy: boolean, hasVoice: boolean) => {
  if (busy) return "Learning...";
  return hasVoice ? "Learn again" : "Learn from samples";
};

/** Brand › Tone of voice, laid out like a Notion page: the voice as properties, the writing samples as the page body. Every change saves itself. */
export function BrandVoiceSettings({ auth, brand, canEdit }: { auth: RunAuth; brand: { id: string; name: string }; canEdit: boolean }) {
  const [row, setRow] = useState<VoiceRow | null | undefined>(undefined);
  const [setup, setSetup] = useState("");
  const [voice, setVoice] = useState<BrandVoice>(empty);
  const [urls, setUrls] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [distilling, setDistilling] = useState(false);
  const [status, setStatus] = useState<Status>("");
  const [error, setError] = useState("");
  const [skipped, setSkipped] = useState<{ url: string; error: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const saver = useAutoSave(SAVE_AFTER_MS);
  // Bumped by every edit; the save below waits for a pause in typing, then sends what is there.
  const [rev, setRev] = useState(0);
  const distilled = useRef(false);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await post<{ row: VoiceRow | null; setup?: string }>(auth, "/api/brand-voice", { action: "get", brandId: brand.id });
        if (!live) return;
        setRow(r.row);
        setSetup(r.setup ?? "");
        setUrls(r.row?.sample_urls ?? []);
        setText(r.row?.sample_text ?? "");
        setVoice(r.row?.voice ? cleanVoice(r.row.voice) : empty());
      } catch (e) {
        if (!live) return;
        // No form without the saved voice, or the first edit would save blanks over it.
        setFailed(true);
        setError(errorText(e));
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [auth, brand.id, tries]);

  useEffect(() => {
    if (!rev || !canEdit) return;
    saver.queue(async () => {
      setStatus("saving");
      setError("");
      try {
        const r = await post<{ row: VoiceRow }>(auth, "/api/brand-voice", { action: "save", brandId: brand.id, urls: urls.join("\n"), text, voice, distilled: distilled.current });
        distilled.current = false;
        setRow(r.row);
        setStatus("saved");
      } catch (e) {
        setStatus("");
        setError(errorText(e));
        throw e;
      }
    });
    // Only an edit (rev) starts a save; the values are read as they are when it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev]);

  const edit = <K extends keyof BrandVoice>(key: K, value: BrandVoice[K]) => {
    setVoice((v) => ({ ...v, [key]: value }));
    setRev((n) => n + 1);
  };
  const editSamples = (next: { urls?: string[]; text?: string }) => {
    if (next.urls) setUrls(next.urls);
    if (next.text !== undefined) setText(next.text);
    setRev((n) => n + 1);
  };
  const addLink = () => {
    if (!link.trim()) return;
    const { urls: found, bad } = sampleUrls(`${urls.join("\n")}\n${link}`);
    setLinkError(bad.length ? "That isn't a web address. Try one like acme.com/blog/post." : "");
    if (!bad.length) setLink("");
    if (found.length !== urls.length) editSamples({ urls: found });
  };

  async function distill() {
    setDistilling(true);
    setError("");
    setSkipped([]);
    try {
      const r = await post<{ voice: BrandVoice; skipped: { url: string; error: string }[] }>(auth, "/api/brand-voice", { action: "distill", brandId: brand.id, urls: urls.join("\n"), text });
      setVoice(cleanVoice(r.voice));
      setSkipped(r.skipped);
      distilled.current = true;
      setRev((n) => n + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setDistilling(false);
    }
  }

  if (failed)
    return (
      <ErrorNote
        error={error}
        onRetry={() => {
          setFailed(false);
          setError("");
          setTries((n) => n + 1);
        }}
      />
    );
  if (row === undefined) return <Thinking text="Getting the brand voice..." />;
  const hasVoice = Boolean(voice.tone.length || voice.reader || voice.sentences || voice.use.length);
  const noSamples = !urls.length && !text.trim();
  const off = !canEdit || distilling;
  const saved = savedNote(status, row?.updated_at);
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <p className="flex-1 text-ui text-muted">How {brand.name} writes. Every article is written from it.</p>
        {saved ? <span className="text-note text-muted">{saved}</span> : null}
      </div>
      {setup ? <div className="aw-callout">{setup}</div> : null}
      {error ? <ErrorNote error={error} onRetry={saver.unsaved() ? () => void saver.flush().catch(() => {}) : undefined} /> : null}
      {distilling ? <Thinking text="Reading your pages..." /> : null}

      <div className="aw-props-list">
        <Prop name="Tone" icon="voice" top>
          <ChipsInput label="Add a tone word" values={voice.tone} max={5} maxLength={24} disabled={off} onChange={(v) => edit("tone", v)} />
        </Prop>
        <Prop name="Sentence length" icon="lines" top>
          <textarea className="aw-prop__text aw-bare" rows={1} placeholder="Empty" maxLength={200} disabled={off} aria-label="Sentence length" value={voice.sentences} onChange={(e) => edit("sentences", e.target.value)} />
        </Prop>
        <Prop name="Words to use" icon="tick" top>
          <ChipsInput label="Add a word to use" values={voice.use} max={20} disabled={off} onChange={(v) => edit("use", v)} />
        </Prop>
        <Prop name="Words to avoid" icon="x" top>
          <ChipsInput label="Add a word to avoid" values={voice.avoid} max={20} disabled={off} onChange={(v) => edit("avoid", v)} />
        </Prop>
        <Prop name="Brand names" icon="tag" top>
          <textarea className="aw-prop__text aw-bare" rows={1} placeholder="Empty" maxLength={300} disabled={off} aria-label="Brand and product names" value={voice.naming} onChange={(e) => edit("naming", e.target.value)} />
        </Prop>
        <Prop name="Target reader" icon="user" top>
          <textarea className="aw-prop__text aw-bare" rows={1} placeholder="Empty" maxLength={300} disabled={off} aria-label="Target reader" value={voice.reader} onChange={(e) => edit("reader", e.target.value)} />
        </Prop>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 aw-h4">
          <NavIcon name="doc" />
          Writing samples
        </h3>
        <span className="flex items-center gap-3">
          <span className="aw-num text-note text-muted">
            {urls.length} / {MAX_URLS} links
          </span>
          {canEdit ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={distilling || Boolean(setup) || noSamples}
              title={noSamples ? "Add a link or paste some writing first" : undefined}
              onClick={distill}
            >
              {distillLabel(distilling, hasVoice)}
            </Button>
          ) : null}
        </span>
      </div>
      <div className="flex flex-col">
        {urls.map((u) => (
          <div key={u} className="aw-prop">
            <span className="aw-prop__value flex-1">
              <span className="text-muted">
                <NavIcon name="sources" />
              </span>
              <a className="aw-text-link truncate" href={u} target="_blank" rel="noopener noreferrer">
                {shortUrl(u)}
              </a>
            </span>
            {canEdit ? (
              <IconButton size="xs" label={`Remove ${shortUrl(u)}`} disabled={off} onClick={() => editSamples({ urls: urls.filter((x) => x !== u) })}>
                ×
              </IconButton>
            ) : null}
          </div>
        ))}
        {canEdit && urls.length < MAX_URLS ? (
          <div className="flex items-center gap-2 py-1">
            <Input
              placeholder={`Link to a page ${brand.name} wrote`}
              aria-label="Link to a writing sample"
              value={link}
              disabled={off}
              onChange={(e) => setLink(e.target.value)}
              onBlur={addLink}
              onKeyDown={(e) => e.key === "Enter" && addLink()}
            />
            <Button variant="secondary" disabled={off || !link.trim()} onClick={addLink}>
              Add link
            </Button>
          </div>
        ) : null}
        {linkError ? <p className="text-note text-neg">{linkError}</p> : null}
        {skipped.length ? (
          <ul className="flex flex-col gap-1 pt-1 text-note text-muted">
            {skipped.map((s) => (
              <li key={s.url}>
                Skipped {shortUrl(s.url)}: {errorText(s.error)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor="voice-sample-text" className="aw-label">
            Pasted text
          </label>
          {words ? <span className="aw-num text-note text-muted">{words === 1 ? "1 word" : `${words.toLocaleString()} words`}</span> : null}
        </div>
        <p className="text-note text-muted">A few paragraphs {brand.name} wrote, for writing that isn&apos;t on a public page. Zippie reads it with the links above to learn the voice.</p>
        <textarea
          id="voice-sample-text"
          className="aw-prop__text aw-prop__text--body aw-bare max-h-72 overflow-y-auto rounded-aw-lg bg-surface-2 px-4 py-3"
          placeholder={canEdit ? "Paste a few paragraphs here" : "No pasted text yet."}
          value={text}
          disabled={off}
          onChange={(e) => editSamples({ text: e.target.value })}
        />
      </div>
    </section>
  );
}
