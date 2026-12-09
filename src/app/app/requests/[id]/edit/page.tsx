import "@/styles/screens/governance.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { getRequest, EDITABLE_REQUEST_STATUSES } from "@/server/services/procurement";
import { supplierFilterOptions } from "@/server/services/suppliers";
import { getPolicy } from "@/server/services/policies";
import { db } from "@/server/db/client";
import { loadOr404 } from "@/components/server/load";
import { PageHeader, Panel, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { updateRequestAction } from "../../../actions/procurement";
import { RequestFields, DEPARTMENTS } from "../../request-fields";

export const metadata = { title: "Edit purchase request" };

export default async function EditRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { request: r, events, negotiations } = await loadOr404(() => getRequest(ctx, id));
  const crumbs = [
    { href: "/app/requests", label: "Purchase Requests" },
    { href: `/app/requests/${r.id}`, label: r.reference },
  ];
  const allowed = can(ctx, "requests.create") && (r.requester_id === ctx.userId || can(ctx, "sourcing.manage"));
  const editable = EDITABLE_REQUEST_STATUSES.includes(r.status) && !events.length && !negotiations.length;
  if (!allowed || !editable) {
    return (
      <>
        <PageHeader title={`Edit ${r.reference}`} crumbs={crumbs} />
        <Notice tone="warn" title={!allowed ? "Only the requester or someone who runs sourcing can edit this request" : "This request can no longer be edited"}>
          {!allowed ? "Ask them to make the change." : "Sourcing or ordering has started, or the request is closed. Cancel it and create a new request if the need changed."}
        </Notice>
      </>
    );
  }
  const opts = await supplierFilterOptions(ctx);
  const policy = await getPolicy(ctx.orgId);
  const depts = [...new Set([...DEPARTMENTS, ...(await db().all<{ d: string }>("SELECT DISTINCT department d FROM purchase_orders WHERE org_id = ?", [ctx.orgId])).map((x) => x.d)])].sort();
  const certs = [...new Set([...opts.certifications, ...policy.requiredCertifications])].sort();
  return (
    <>
      <PageHeader title={`Edit ${r.reference}`} sub={r.title} crumbs={crumbs} />
      <div className="mb-4">
        <Notice tone="info">
          {r.status === "rejected"
            ? "Saving sends the request for approval again, with your changes."
            : "If you change the quantity, price or budget, the request is routed for approval again. Every change is recorded in the request's history."}
        </Notice>
      </div>
      <Panel flush>
        <ActionForm action={updateRequestAction} className="gov-flush-form">
          <input type="hidden" name="id" value={r.id} />
          <RequestFields request={r} certs={r.certs} departments={depts} categories={opts.categories} certifications={certs} policyCertifications={policy.requiredCertifications} />
          <div className="gov-form-actions">
            <Link href={`/app/requests/${r.id}`} className="btn">
              Cancel
            </Link>
            <Submit pendingText="Saving…">{r.status === "rejected" ? "Save and resubmit" : "Save changes"}</Submit>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
