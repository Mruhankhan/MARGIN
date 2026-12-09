import "@/styles/screens/governance.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { supplierFilterOptions } from "@/server/services/suppliers";
import { db } from "@/server/db/client";
import { getPolicy } from "@/server/services/policies";
import { PageHeader, Panel, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { createRequestAction } from "../../actions/procurement";
import { RequestFields, DEPARTMENTS } from "../request-fields";

export const metadata = { title: "New purchase request" };

export default async function NewRequestPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "requests.create")) {
    return (
      <>
        <PageHeader title="New purchase request" crumbs={[{ href: "/app/requests", label: "Purchase Requests" }]} />
        <Notice tone="warn" title="Your role can't create purchase requests">
          Ask an administrator to add the requests.create permission to your role.
        </Notice>
      </>
    );
  }
  const opts = await supplierFilterOptions(ctx);
  const depts = [...new Set([...DEPARTMENTS, ...(await db().all<{ d: string }>("SELECT DISTINCT department d FROM purchase_orders WHERE org_id = ?", [ctx.orgId])).map((r) => r.d)])].sort();
  const policy = await getPolicy(ctx.orgId);
  const certs = [...new Set([...opts.certifications, ...policy.requiredCertifications])].sort();
  return (
    <>
      <PageHeader title="New purchase request" sub="Describe the need in plain terms. Margin checks for duplicates and uses this to draft the RFQ." crumbs={[{ href: "/app/requests", label: "Purchase Requests" }]} />
      <Panel flush>
        <ActionForm action={createRequestAction} className="gov-flush-form">
          <RequestFields departments={depts} categories={opts.categories} certifications={certs} policyCertifications={policy.requiredCertifications} />
          <div className="gov-form-actions">
            <Link href="/app/requests" className="btn">
              Cancel
            </Link>
            <Submit pendingText="Submitting…">Submit request</Submit>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
