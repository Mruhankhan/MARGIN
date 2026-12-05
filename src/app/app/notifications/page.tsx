import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listNotifications } from "@/server/services/notifications";
import { relative } from "@/shared/dates";
import { PageHeader, Panel, Empty, Tabs, Badge } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { markReadAction } from "../actions/other";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const ctx = await requireCtx();
  const { filter = "all" } = await searchParams;
  const all = await listNotifications(ctx, "all");
  const items = filter === "unread" ? all.filter((n) => !n.read_at) : all;
  const unread = all.filter((n) => !n.read_at).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        sub="Escalations, security flags, payment holds and approvals that concern your workspace."
        actions={
          unread ? (
            <ActionForm action={markReadAction} inline showMessage={false}>
              <input type="hidden" name="id" value="all" />
              <Submit variant="default">Mark all as read</Submit>
            </ActionForm>
          ) : null
        }
      />
      <Tabs
        current={`/app/notifications?filter=${filter}`}
        items={[
          { href: "/app/notifications?filter=all", label: "All", count: all.length },
          { href: "/app/notifications?filter=unread", label: "Unread", count: unread },
        ]}
      />
      <Panel flush>
        {items.length === 0 ? (
          <Empty title={filter === "unread" ? "You're up to date" : "No notifications"}>Escalations and approvals will appear here as they happen.</Empty>
        ) : (
          <ul className="list-plain list-rows">
            {items.map((n) => (
              <li key={n.id} style={{ opacity: n.read_at ? 0.72 : 1 }}>
                <div className="row-between" style={{ alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row wrap">
                      <Badge tone={n.severity === "critical" ? "bad" : n.severity === "warning" ? "warn" : "info"}>{n.severity === "critical" ? "Critical" : n.severity === "warning" ? "Warning" : "Info"}</Badge>
                      {n.link ? (
                        <Link href={n.link} className="strong link-quiet">
                          {n.title}
                        </Link>
                      ) : (
                        <span className="strong">{n.title}</span>
                      )}
                    </div>
                    {n.body ? <p className="small ink2 mt-1">{n.body}</p> : null}
                    <div className="xs muted mt-1">{relative(n.created_at)}</div>
                  </div>
                  {!n.read_at ? (
                    <ActionForm action={markReadAction} inline showMessage={false}>
                      <input type="hidden" name="id" value={n.id} />
                      <Submit variant="ghost" size="sm">
                        Mark read
                      </Submit>
                    </ActionForm>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
