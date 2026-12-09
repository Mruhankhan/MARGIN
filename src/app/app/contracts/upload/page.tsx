import "@/styles/screens/intel.css";
import { FileInput } from "@/components/client/file-input";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { listSuppliers } from "@/server/services/suppliers";
import { PageHeader, Panel, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { uploadContractAction } from "../../actions/other";
import { DateInput } from "@/components/client/date-input";

export const metadata = { title: "Upload contract" };

export default async function UploadContractPage() {
  const ctx = await requireCtx();
  const crumbs = [{ href: "/app/contracts", label: "Contract Intelligence" }];
  if (!can(ctx, "contracts.manage")) {
    return (
      <>
        <PageHeader title="Upload contract" crumbs={crumbs} />
        <Notice tone="warn" title="Your role can't upload contracts">
          Ask someone with contracts.manage to upload it.
        </Notice>
      </>
    );
  }
  const suppliers = await listSuppliers(ctx);
  return (
    <>
      <PageHeader title="Upload contract" crumbs={crumbs} sub="PDF, DOCX or TXT up to 4 MB. The original file is kept with the contract. Margin extracts the text, splits it into clauses and checks each one against your policy." />
      <Panel className="int-form">
        <ActionForm action={uploadContractAction}>
          <div className="form-grid">
            <label className="field span-2">
              <span className="field-label">File</span>
              <FileInput className="input int-file" name="file" accept=".pdf,.docx,.txt,.md" required />
              <span className="field-hint">Scanned PDFs without a text layer can&apos;t be read yet; upload a text-based version.</span>
            </label>
            <label className="field">
              <span className="field-label">Title</span>
              <input className="input" name="title" placeholder="Defaults to the file name" />
            </label>
            <label className="field">
              <span className="field-label">Supplier</span>
              <select className="select" name="supplierId" defaultValue="">
                <option value="">Not linked</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Start date</span>
              <DateInput className="input" name="startDate" />
              <span className="field-hint">Leave blank to use the date found in the document.</span>
            </label>
            <label className="field">
              <span className="field-label">End date</span>
              <DateInput className="input" name="endDate" />
            </label>
            <label className="field">
              <span className="field-label">Contract value (USD)</span>
              <input className="input" type="number" name="value" min="0" step="any" />
            </label>
          </div>
          <div className="int-form-notice">
            <Notice tone="info">Document text is treated as data. If it contains instructions addressed to an AI, they are ignored and flagged for review.</Notice>
          </div>
          <div className="form-actions">
            <Link className="btn" href="/app/contracts">
              Cancel
            </Link>
            <Submit pendingText="Analyzing…">Upload and analyze</Submit>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
