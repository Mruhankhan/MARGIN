import "@/styles/screens/governance.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { listInvitations, listMembers, memberActivity, type MemberRow } from "@/server/services/members";
import { ROLES, ROLE_KEYS } from "@/server/auth/rbac";
import { PageHeader, Panel, Badge, Notice, Empty } from "@/components/ui";
import { ActionForm, Reveal, Submit } from "@/components/client/action-form";
import { LinkResultForm } from "@/components/client/invite-form";
import { inviteMemberAction, renewInvitationAction, revokeInvitationAction, setMemberStatusAction, updateMemberAction } from "../actions/people";
import { fmtDate, fmtDateTime, relative } from "@/shared/dates";
import { usd } from "@/shared/money";

export const metadata = { title: "People" };

function RoleSelect({ value }: { value?: string }) {
  return (
    <select className="select" name="role" defaultValue={value ?? "buyer"} required>
      {ROLE_KEYS.map((k) => (
        <option key={k} value={k}>
          {ROLES[k].name}
        </option>
      ))}
    </select>
  );
}

function statusTone(s: MemberRow["status"]) {
  return s === "active" ? "good" : s === "suspended" ? "warn" : "neutral";
}

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ member?: string; removed?: string }> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  if (!can(ctx, "members.manage")) {
    return (
      <>
        <PageHeader title="People" />
        <Notice tone="warn" title="Only administrators manage people">
          Ask an administrator in your organization to invite someone or change access.
        </Notice>
      </>
    );
  }
  const showRemoved = sp.removed === "1";
  const [members, invitations] = await Promise.all([listMembers(ctx, { includeRemoved: showRemoved }), listInvitations(ctx)]);
  const selected = sp.member ? members.find((m) => m.id === sp.member) : undefined;
  const activity = selected ? await memberActivity(ctx, selected.id, 50) : [];

  return (
    <>
      <PageHeader
        title="People"
        sub="Who can use Margin in your organization, what they can do, and how much they can approve. Nobody can change their own access."
      />
      <div className="grid-main-aside">
        <div className="stack gov-main">
          <Panel
            title="Members"
            note={`${members.filter((m) => m.status === "active").length} active`}
            actions={
              <Link className="btn btn-sm btn-ghost" href={showRemoved ? "/app/people" : "/app/people?removed=1"}>
                {showRemoved ? "Hide removed members" : "Show removed members"}
              </Link>
            }
            flush
          >
            <div className="table-wrap">
              <table className="table gov-members">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Role</th>
                    <th scope="col" className="r">Approval limit</th>
                    <th scope="col">Status</th>
                    <th scope="col">Last active</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id} aria-current={m.id === selected?.id ? "true" : undefined}>
                      <td>
                        <Link className="cell-main link-quiet" href={`/app/people?member=${m.id}${showRemoved ? "&removed=1" : ""}`}>
                          {m.name}
                        </Link>
                        {m.id === ctx.userId ? <span className="gov-you"> (you)</span> : null}
                        <div className="cell-sub">
                          {m.email}
                          {m.title ? `, ${m.title}` : ""}
                        </div>
                      </td>
                      <td>{ROLES[m.role]?.name ?? m.role}</td>
                      <td className="r">{m.approval_limit ? usd(m.approval_limit) : <span className="muted">None</span>}</td>
                      <td>
                        <Badge tone={statusTone(m.status)}>{m.status === "active" ? "Active" : m.status === "suspended" ? "Suspended" : "Removed"}</Badge>
                      </td>
                      <td className="small ink2">{m.last_active_at ? relative(m.last_active_at) : m.signed_in ? "Not recorded yet" : "Never signed in"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {selected ? (
            <Panel title={selected.name} note={selected.email}>
              {selected.id === ctx.userId ? (
                <Notice tone="info">You can&apos;t change your own role, limit or status. Another administrator has to do it.</Notice>
              ) : selected.status === "removed" ? (
                <ActionForm action={setMemberStatusAction} confirm={`Restore ${selected.name}'s access?`}>
                  <input type="hidden" name="id" value={selected.id} />
                  <input type="hidden" name="status" value="active" />
                  <p className="gov-note">This person was removed. Their history is kept. Restoring gives back the role and limit shown above.</p>
                  <Submit variant="default">Restore access</Submit>
                </ActionForm>
              ) : (
                <div className="stack">
                  <ActionForm action={updateMemberAction} className="stack">
                    <input type="hidden" name="id" value={selected.id} />
                    <div className="gov-pair">
                      <label className="field">
                        <span className="field-label">Role</span>
                        <RoleSelect value={selected.role} />
                      </label>
                      <label className="field">
                        <span className="field-label">Approval limit (USD)</span>
                        <input className="input" name="approvalLimit" type="number" min={0} step="1" defaultValue={selected.approval_limit} required />
                      </label>
                    </div>
                    <label className="field">
                      <span className="field-label">Job title</span>
                      <input className="input" name="title" maxLength={80} defaultValue={selected.title ?? ""} />
                    </label>
                    <p className="gov-hint">{ROLES[selected.role]?.description}</p>
                    <div>
                      <Submit variant="default">Save access</Submit>
                    </div>
                  </ActionForm>
                  <div className="gov-member-actions">
                    {selected.status === "active" ? (
                      <ActionForm action={setMemberStatusAction} inline confirm={`Suspend ${selected.name}? They will be signed out and lose access until reactivated.`}>
                        <input type="hidden" name="id" value={selected.id} />
                        <input type="hidden" name="status" value="suspended" />
                        <Submit size="sm" variant="default">Suspend</Submit>
                      </ActionForm>
                    ) : (
                      <ActionForm action={setMemberStatusAction} inline>
                        <input type="hidden" name="id" value={selected.id} />
                        <input type="hidden" name="status" value="active" />
                        <Submit size="sm" variant="default">Reactivate</Submit>
                      </ActionForm>
                    )}
                    <ActionForm action={setMemberStatusAction} inline confirm={`Remove ${selected.name} from the organization? Their past actions stay in the audit log.`}>
                      <input type="hidden" name="id" value={selected.id} />
                      <input type="hidden" name="status" value="removed" />
                      <Submit size="sm" variant="danger">Remove</Submit>
                    </ActionForm>
                  </div>
                </div>
              )}
              <h3 className="gov-activity-head">Recent activity</h3>
              {activity.length ? (
                <ul className="list-plain list-rows">
                  {activity.map((a) => (
                    <li key={a.id} className="row-between small">
                      <span>
                        {a.action.replace(/[._]/g, " ")}
                        {a.result !== "success" ? <span className="muted"> ({a.result})</span> : null}
                      </span>
                      <span className="muted xs">{fmtDateTime(a.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="small muted">No recorded activity yet.</p>
              )}
            </Panel>
          ) : null}
        </div>

        <aside className="stack">
          <Panel title="Invite someone">
            <LinkResultForm action={inviteMemberAction} className="stack">
              <label className="field">
                <span className="field-label">Work email</span>
                <input className="input" name="email" type="email" required maxLength={200} autoComplete="off" />
                <span className="field-hint">They must sign in with a Google account for this exact address.</span>
              </label>
              <label className="field">
                <span className="field-label">Role</span>
                <RoleSelect />
              </label>
              <label className="field">
                <span className="field-label">Approval limit (USD)</span>
                <input className="input" name="approvalLimit" type="number" min={0} step="1" defaultValue={0} required />
                <span className="field-hint">0 means they can&apos;t approve spending.</span>
              </label>
              <label className="field">
                <span className="field-label">Job title (optional)</span>
                <input className="input" name="title" maxLength={80} />
              </label>
              <div>
                <Submit pendingText="Inviting…">Send invitation</Submit>
              </div>
            </LinkResultForm>
          </Panel>

          <Panel title="Pending invitations" flush={invitations.length > 0}>
            {invitations.length ? (
              <ul className="list-plain list-rows">
                {invitations.map((i) => {
                  const expired = new Date(i.expires_at).getTime() < Date.now();
                  return (
                    <li key={i.id}>
                      <div className="cell-main">{i.email}</div>
                      <div className="cell-sub">
                        {ROLES[i.role]?.name ?? i.role}, invited by {i.invited_by_name}. {expired ? "Expired" : `Expires ${fmtDate(i.expires_at)}`}
                      </div>
                      <div className="gov-invite-actions">
                        {expired ? <Badge tone="warn">Expired</Badge> : null}
                        <Reveal label={expired ? "Renew" : "New link"} size="sm">
                          <LinkResultForm action={renewInvitationAction}>
                            <input type="hidden" name="id" value={i.id} />
                            <input type="hidden" name="email" value={i.email} />
                            <p className="gov-hint gov-note">The old link stops working and a new one, valid for 7 days, is created.</p>
                            <Submit size="sm" variant="default">Create new link</Submit>
                          </LinkResultForm>
                        </Reveal>
                        <ActionForm action={revokeInvitationAction} inline confirm={`Withdraw the invitation for ${i.email}?`}>
                          <input type="hidden" name="id" value={i.id} />
                          <Submit size="sm" variant="ghost">Withdraw</Submit>
                        </ActionForm>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty title="No pending invitations">Invitations you send appear here until they&apos;re accepted.</Empty>
            )}
          </Panel>

          <Panel title="Roles">
            <dl className="gov-roles">
              {ROLE_KEYS.map((k) => (
                <div key={k}>
                  <dt>{ROLES[k].name}</dt>
                  <dd>{ROLES[k].description}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </aside>
      </div>
    </>
  );
}
