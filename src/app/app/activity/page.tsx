import "@/styles/screens/workspace.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listAgentRuns } from "@/server/services/intelligence";
import { listAudit } from "@/server/services/audit";
import { can } from "@/server/services/context";
import { AGENTS } from "@/server/agents/registry";
import { fmtDateTime, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Badge, Empty, Tabs, Notice } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";
import { actionLabel } from "@/components/labels";

export const metadata = { title: "AI Activity" };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await requireCtx();
  const { view = "runs" } = await searchParams;
  const runs = await listAgentRuns(ctx, 50);
  const canAudit = can(ctx, "audit.read");
  const audit = canAudit ? (await listAudit(ctx, { limit: 500 })) : [];

  return (
    <>
      <PageHeader
        title="AI Activity"
        sub="Every command, the agents that worked on it, what they produced, and the full audit trail of who did what under which authority. The trail is append-only."
      />
      <div data-tour="activity">
      <Tabs
        current={`/app/activity?view=${view}`}
        items={[
          { href: "/app/activity?view=runs", label: "Agent runs", count: runs.length },
          { href: "/app/activity?view=audit", label: "Audit log", count: canAudit ? audit.length : undefined },
          { href: "/app/activity?view=agents", label: "Agents" },
        ]}
      />
      </div>

      {view === "agents" ? (
        <Panel title="Specialized agents" note="Each agent has a narrow job and a ceiling on its authority. The policy setting can lower that ceiling, never raise it." flush>
          <table className="table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Responsibility</th>
                <th className="r">Highest authority</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(AGENTS).map((a) => (
                <tr key={a.name}>
                  <td className="cell-main">{a.name}</td>
                  <td className="ink2">{a.role}</td>
                  <td className="r">Level {a.maxLevel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : view === "audit" ? (
        !canAudit ? (
          <Notice tone="warn" title="You don't have access to the audit log">
            Ask an administrator or finance approver for the audit.read permission.
          </Notice>
        ) : (
          <Panel flush>
            <DataTable
              searchPlaceholder="Search actor, action or result"
              columns={[
                { key: "when", label: "When" },
                { key: "actor", label: "Actor" },
                { key: "action", label: "Action" },
                { key: "auth", label: "Authorization", hideSm: true },
                { key: "result", label: "Result" },
              ]}
              filters={[
                {
                  key: "type",
                  label: "Actor type",
                  options: [
                    { value: "user", label: "People" },
                    { value: "agent", label: "AI agents" },
                    { value: "system", label: "System" },
                  ],
                },
              ]}
              pageSize={25}
              initialSort={{ key: "when", dir: "desc" }}
              rows={audit.map((a) => ({
                id: a.id,
                search: `${a.actor_label} ${a.action} ${actionLabel(a.action)} ${a.result} ${a.authorization}`,
                filter: { type: a.actor_type },
                sort: { when: a.created_at, actor: a.actor_label, action: a.action, result: a.result },
                href: entityHref(a.entity_type, a.entity_id),
                cells: {
                  when: <span title={fmtDateTime(a.created_at)}>{relative(a.created_at)}</span>,
                  actor: (
                    <>
                      <div className="cell-main">{a.actor_label}</div>
                      <div className="cell-sub">{a.actor_type === "agent" ? "AI agent" : a.actor_type === "user" ? "Person" : "System"}</div>
                    </>
                  ),
                  action: actionLabel(a.action),
                  auth: <span className="small ink2">{a.authorization}</span>,
                  result: <Badge tone={a.result.startsWith("block") ? "bad" : a.result.includes("pending") ? "warn" : a.result.startsWith("success") ? "good" : "neutral"}>{a.result}</Badge>,
                },
              }))}
            />
          </Panel>
        )
      ) : runs.length === 0 ? (
        <Panel>
          <Empty title="No AI commands yet">Press Ask Margin in the top bar and describe what you need, for example &ldquo;Find three suppliers for aluminum enclosures&rdquo;.</Empty>
        </Panel>
      ) : (
        <Panel flush>
          <ul className="list-plain list-rows ws-runs">
            {runs.map((r) => (
              <li key={r.id}>
                <div className="row-between ws-run-head">
                  <div className="ws-queue-text">
                    <h2 className="ws-run-command">&ldquo;{r.command}&rdquo;</h2>
                    <div className="ws-run-meta">{`${r.started_by_name ?? "Scheduled"}, ${relative(r.created_at)}. Language understanding: ${r.provider === "anthropic" ? "Claude" : "deterministic rules"}.`}</div>
                  </div>
                  <div className="row wrap ws-run-actions">
                    <StatusBadge status={r.status} />
                    {r.result_link ? (
                      <Link className="btn btn-sm" href={r.result_link}>
                        Open result
                      </Link>
                    ) : null}
                  </div>
                </div>
                <div className="ws-run-body">
                  <ol className="steps">
                    {r.tasks.map((t) => (
                      <li key={t.position} data-status={t.status}>
                        <div>
                          <div className="strong">{t.title}</div>
                          <div className="small ink2">{t.output}</div>
                          <div className="xs muted">{AGENTS[t.agent as keyof typeof AGENTS]?.name ?? t.agent}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-3 small">{r.summary}</p>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function entityHref(type: string | null, id: string | null): string | undefined {
  if (!type || !id) return undefined;
  const map: Record<string, string> = {
    negotiation: "/app/negotiations/",
    supplier: "/app/suppliers/",
    contract: "/app/contracts/",
    purchase_request: "/app/requests/",
    sourcing_event: "/app/sourcing/",
    opportunity: "/app/opportunities/",
  };
  return map[type] ? map[type] + id : undefined;
}
