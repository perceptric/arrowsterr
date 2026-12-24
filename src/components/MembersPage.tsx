"use client";

import { askConfirm } from "@/components/Dialogs";
import { Dropdown } from "./Pickers";
import { recordUndo } from "@/lib/undo";
import { IntegrationsSettings } from "./IntegrationsSettings";
import type { RunAuth } from "@/lib/runner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, ErrorNote, Meter, SkeletonRows } from "./ui";
import { WorkspaceAvatar, avatarFromFile } from "./WorkspaceAvatar";
import {
  atLeast,
  createInvite,
  getPlanUsage,
  getUsage,
  listInvites,
  listMembers,
  removeMember,
  renameWorkspace,
  setWorkspaceAvatar,
  revokeInvite,
  setMemberRole,
  type Invite,
  type Member,
  type Role,
  type PlanUsage,
  type Usage,
  type Workspace,
} from "@/lib/db";
import { errorText } from "@/lib/errors";

const ROLES: { id: Role; label: string; can: string }[] = [
  { id: "owner", label: "Owner", can: "Full control. Made the workspace." },
  { id: "admin", label: "Admin", can: "Invites people, changes roles, renames the workspace." },
  { id: "editor", label: "Editor", can: "Adds brands, edits prompts, runs checks." },
  { id: "viewer", label: "Viewer", can: "Sees the dashboard and prompts." },
];
const label = (r: Role) => ROLES.find((x) => x.id === r)?.label ?? r;
const inviteLink = (token: string) => `${window.location.origin}/?invite=${token}`;

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary" size="sm"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
      }
    >
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

/** Workspace name, members and their roles, and invites. */
/** One Settings tab: the workspace itself, its members, or its integrations. Plans & billing lives in BillingPage; publishing sites in BrandSettings. */
export function MembersPage({
  sb,
  ws,
  brandLogo,
  userId,
  onChanged,
  auth,
  section,
}: {
  sb: SupabaseClient;
  ws: Workspace;
  brandLogo: string | null;
  userId: string;
  onChanged: () => Promise<void>;
  auth: RunAuth;
  section: "workspace" | "members" | "integrations";
}) {
  const isAdmin = atLeast(ws.role, "admin");
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [plan, setPlan] = useState<PlanUsage | null>(null);
  const [name, setName] = useState(ws.name);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [made, setMade] = useState<Invite | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  // Read at once, so a double click sends one invite even before the button dims.
  const acting = useRef(false);

  const load = useCallback(async () => {
    try {
      setMembers(await listMembers(sb, ws.id));
      setUsage(await getUsage(sb, ws.id));
      setPlan(await getPlanUsage(sb, ws.id).catch(() => null));
      if (isAdmin) setInvites(await listInvites(sb, ws.id));
    } catch (e) {
      setError(errorText(e));
    }
  }, [sb, ws.id, isAdmin]);

  useEffect(() => {
    // Loading from Supabase on first render is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function act(fn: () => Promise<unknown>, done?: string) {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await fn();
      if (done) setSaved(done);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    await act(async () => {
      setMade(await createInvite(sb, ws.id, userId, email, role));
      setEmail("");
    });
  }

  return (
    <div className="flex flex-col gap-8">
      {error ? <ErrorNote error={error} onRetry={members ? undefined : () => (setError(""), void load())} /> : null}
      {saved ? <p className="aw-callout text-read">{saved}</p> : null}

      {section === "workspace" ? (
        <>
      <section className="flex flex-col gap-3">
        <label className="aw-label mb-0" htmlFor="ws-name">
          Workspace name
        </label>
        {isAdmin ? (
          <form
            className="flex gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim())
                act(async () => {
                  await renameWorkspace(sb, ws.id, name.trim());
                  await onChanged();
                }, "Workspace renamed.");
            }}
          >
            <input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} className="aw-input" required />
            <Button type="submit" variant="secondary" disabled={busy || name.trim() === ws.name}>
              Save
            </Button>
          </form>
        ) : (
          <p id="ws-name" className="text-read text-ink">
            {ws.name}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <span className="aw-label mb-0">Workspace picture</span>
        <div className="flex items-center gap-4">
          <WorkspaceAvatar ws={ws} brandLogo={brandLogo} size={56} />
          {isAdmin ? (
            <>
              <label className="aw-btn aw-btn--secondary aw-btn--sm cursor-pointer">
                Upload picture
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file)
                      act(async () => {
                        await setWorkspaceAvatar(sb, ws.id, await avatarFromFile(file));
                        await onChanged();
                      }, "Picture saved.");
                  }}
                />
              </label>
              {ws.avatar ? (
                <button
                  type="button"
                  className="aw-text-link text-ui"
                  onClick={() =>
                    act(async () => {
                      await setWorkspaceAvatar(sb, ws.id, null);
                      await onChanged();
                    }, "Picture reset to the first brand's logo.")
                  }
                >
                  Use first brand&apos;s logo
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </section>

      {usage ? (
        <section className="flex flex-col gap-3">
          <h2 className="aw-h4">Usage</h2>
          <div className="aw-meters">
            {usage.brandLimit < 1000 ? <Meter label="Brands" used={usage.brands} limit={usage.brandLimit} /> : null}
            <Meter label="Prompts" used={usage.prompts} limit={usage.promptLimit} />
            <Meter label="AI answers today" used={usage.answersToday} limit={usage.answerLimit} />
          </div>
        </section>
      ) : null}
        </>
      ) : null}

      {section === "members" ? (
        <>
      <section className="flex flex-col gap-3">
        <h2 className="aw-h4">
          Members
          {plan && members ? (
            <span className="aw-num ml-2 text-lead font-normal text-muted">
              {members.length + invites.length} of {plan.limits.seats} seats
            </span>
          ) : null}
        </h2>
        <div className="aw-table-wrap">
          <table className="aw-table aw-table--compact">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(members ?? []).map((m) => {
                const self = m.user_id === userId;
                const editable = isAdmin && m.role !== "owner";
                return (
                  <tr key={m.user_id}>
                    <td className="break-all">
                      {m.email ?? "Unknown"}
                      {self ? <span className="aw-small"> (you)</span> : null}
                    </td>
                    <td>
                      {editable ? (
                        <Dropdown<Role>
                          label={`Role for ${m.email ?? "member"}`}
                          className="aw-dropdown--sm"
                          value={m.role}
                          onChange={(next) => {
                            const was = m.role;
                            const who = m.email ?? "a member";
                            recordUndo({
                              label: `the role change for ${who}`,
                              undo: () => act(() => setMemberRole(sb, ws.id, m.user_id, was), "Role put back."),
                              redo: () => act(() => setMemberRole(sb, ws.id, m.user_id, next), "Role updated."),
                            });
                            act(() => setMemberRole(sb, ws.id, m.user_id, next), "Role updated.");
                          }}
                          options={ROLES.filter((r) => r.id !== "owner").map((r) => ({ id: r.id, label: r.label }))}
                        />
                      ) : (
                        <span className="aw-tag">{label(m.role)}</span>
                      )}
                    </td>
                    <td className="text-right">
                      {m.role === "owner" ? null : self ? (
                        <Button
                          variant="secondary" size="sm"
                          onClick={async () => {
                            if (await askConfirm({ title: `Leave ${ws.name}?`, action: "Leave", about: { icon: "user", kind: "Member", name: "You" } })) act(async () => {
                              await removeMember(sb, ws.id, userId);
                              await onChanged();
                            });
                          }}
                        >
                          Leave workspace
                        </Button>
                      ) : isAdmin ? (
                        <Button
                          variant="secondary" size="sm"
                          onClick={async () => {
                            if (await askConfirm({ title: `Remove ${m.email ?? "this member"}?`, action: "Remove", about: { icon: "user", kind: "Member", name: m.email ?? undefined } })) act(() => removeMember(sb, ws.id, m.user_id), "Member removed.");
                          }}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {members === null ? (
                <tr>
                  <td colSpan={3}>
                    <SkeletonRows rows={3} cols={3} />
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {isAdmin ? (
        <section className="flex flex-col gap-4">
          <h2 className="aw-h4">New invite</h2>
          <form onSubmit={invite} className="flex flex-col gap-3 sm:flex-row">
            <input
              type="email"
              aria-label="Email to invite"
              placeholder="teammate@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="aw-input"
            />
            <Dropdown<Role> label="Role" className="aw-dropdown--field sm:w-40" value={role} onChange={setRole} options={ROLES.filter((r) => r.id !== "owner").map((r) => ({ id: r.id, label: r.label }))} />
            <Button type="submit" variant="primary" disabled={busy}>
              Create invite
            </Button>
          </form>
          {made ? (
            <div className="aw-callout flex flex-col gap-3 text-read">
              <span>
                Send this link to {made.email}. They sign in or create an account with that email to join as {label(made.role)}.
              </span>
              <code className="break-all text-ui">{inviteLink(made.token)}</code>
              <div>
                <CopyButton text={inviteLink(made.token)} />
              </div>
            </div>
          ) : null}

          {invites.length ? (
            <div className="aw-table-wrap">
              <table className="aw-table aw-table--compact">
                <thead>
                  <tr>
                    <th>Pending invite</th>
                    <th>Role</th>
                    <th>
                  <span className="sr-only">Actions</span>
                </th>
                  </tr>
                </thead>
                <tbody>
                  {invites.map((i) => (
                    <tr key={i.id}>
                      <td className="break-all">{i.email}</td>
                      <td>
                        <span className="aw-tag">{label(i.role)}</span>
                      </td>
                      <td className="text-right">
                        <span className="inline-flex gap-2">
                          <CopyButton text={inviteLink(i.token)} />
                          <Button
                            variant="secondary" size="sm"
                            onClick={() =>
                              act(async () => {
                                await revokeInvite(sb, i.id);
                                if (made?.id === i.id) setMade(null);
                              }, "Invite revoked.")
                            }
                          >
                            Revoke
                          </Button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="aw-h4">Roles</h2>
        <ul className="aw-list aw-list--tight">
          {ROLES.map((r) => (
            <li key={r.id} className="text-read">
              <strong>{r.label}:</strong> {r.can}
            </li>
          ))}
        </ul>
      </section>
        </>
      ) : null}

      {section === "integrations" ? <IntegrationsSettings auth={auth} isAdmin={isAdmin} /> : null}
    </div>
  );
}
