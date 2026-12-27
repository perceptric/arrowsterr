"use client";

import { useState } from "react";
import { errorText } from "@/lib/errors";
import { Button, ErrorNote, favicon, Field, Input } from "./ui";
import { Permissions, Wizard } from "./Wizard";
import { appMark, LinkPicture } from "./WizardPictures";

// Alerts in Slack, Microsoft Teams or Discord: the setup page that takes a channel's webhook URL, sends a test message
// and says it's on. For the whole workspace (Settings → Integrations) or one brand (Settings → Brand → Team chat and alerts).

export type Channel = "slack" | "teams" | "discord";
type Spec = { name: string; logo: string; field: string; example: string; steps: string[] };
export const CHANNELS: Record<Channel, Spec> = {
  slack: {
    name: "Slack",
    logo: "/logos/slack.png",
    field: "Slack webhook URL",
    example: "https://hooks.slack.com/services/…",
    steps: ["In Slack, open Apps, then Incoming Webhooks, then Add to Slack.", "Pick the channel for your alerts.", "Copy the Webhook URL and paste it here."],
  },
  teams: {
    name: "Microsoft Teams",
    logo: favicon("teams.microsoft.com"),
    field: "Microsoft Teams webhook URL",
    example: "https://….logic.azure.com/workflows/…",
    steps: ["In Teams, open the channel, click the three dots, then Workflows.", "Pick “Send webhook alerts to a channel”.", "Copy the URL it gives you and paste it here."],
  },
  discord: {
    name: "Discord",
    logo: favicon("discord.com"),
    field: "Discord webhook URL",
    example: "https://discord.com/api/webhooks/…",
    steps: ["In Discord, open the channel settings, then Integrations, then Webhooks.", "Create a webhook.", "Copy its URL and paste it here."],
  },
};

/** `connect` saves the URL and sends the test; it throws when the test fails. `scope` says whose alerts go there. */
export function ConnectChannel({ channel, scope, connect, onClose }: { channel: Channel; scope: string; connect: (url: string) => Promise<void>; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const c = CHANNELS[channel];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await connect(url.trim());
      setDone(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const page = { icon: "bell", name: "Alerts", about: c.name, of: 2, onClose, stage: <LinkPicture to={{ icon: appMark(c.logo, c.name), name: c.name, line: done ? "Connected" : "Visibility and AI Shopping alerts" }} state={done ? "on" : "open"} /> };
  if (done) {
    return (
      <Wizard
        {...page}
        step={2}
        title={`${c.name} is connected`}
        sub={`Check ${c.name} for a test message. ${scope}`}
        footer={
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        }
      />
    );
  }
  return (
    <Wizard
      {...page}
      step={1}
      title={`Connect ${c.name}`}
      sub={scope}
      footer={
        <Button type="submit" form="aw-channel" variant="primary" disabled={!url.trim() || busy}>
          {busy ? "Testing..." : "Connect and send a test"}
        </Button>
      }
    >
      <ol className="zp-wiz-steps">
        {c.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <form id="aw-channel" onSubmit={submit} className="contents">
        <Field label="Webhook URL" htmlFor="aw-channel-url">
          <Input id="aw-channel-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={c.example} aria-label={c.field} autoComplete="off" />
        </Field>
      </form>
      {error ? <ErrorNote error={error} /> : null}
      <Permissions lines={["Sends messages to the channel you pick", "Can't read your messages or files"]} />
    </Wizard>
  );
}
