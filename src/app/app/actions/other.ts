"use server";

import { rateLimit } from "@/server/security/rate-limit";
import { run, str, bool, list, type ActionResult } from "./result";
import { decideApproval } from "@/server/services/approvals";
import { uploadContract, reviewClause, requestExecution } from "@/server/services/contracts";
import { runOpportunityDetection, setOpportunityStatus, recordRealizedSavings } from "@/server/services/intelligence";
import { updatePolicy, setEmergencyStop } from "@/server/services/policies";
import { markRead } from "@/server/services/notifications";
import { runCommand, type RunResult } from "@/server/agents/orchestrator";
import { SCORING_FACTORS } from "@/server/domain/scoring";
import { ValidationError } from "@/server/services/context";

export async function decideApprovalAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    // Never infer a decision: a missing or unknown value is refused rather than treated as approval.
    const raw = str(fd, "decision");
    if (raw !== "approve" && raw !== "reject") throw new ValidationError("Choose Approve or Reject.");
    const decision: "approve" | "reject" = raw;
    const id = str(fd, "id");
    await decideApproval(ctx, id, decision, str(fd, "note"));
    // The decided item leaves the list, so the outcome is shown on the page it redirects to.
    return { redirect: `/app/approvals?decided=${encodeURIComponent(id)}`, message: decision === "approve" ? "Approved." : "Rejected." };
  }, ["/app"]);
}

export async function uploadContractAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ValidationError("Choose a PDF, DOCX or TXT file to upload.");
    await rateLimit(`upload:${ctx.userId}`, 60, 3600);
    const id = await uploadContract(ctx, {
      title: str(fd, "title"),
      supplierId: str(fd, "supplierId") || null,
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      value: str(fd, "value") ? Number(str(fd, "value")) : null,
      startDate: str(fd, "startDate") || null,
      endDate: str(fd, "endDate") || null,
    });
    return { redirect: `/app/contracts/${id}`, message: "Contract analyzed." };
  }, ["/app"]);
}

export async function reviewClauseAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await reviewClause(ctx, str(fd, "clauseId"), str(fd, "status") as "accepted" | "flagged" | "resolved" | "pending");
    return "Clause review saved.";
  }, ["/app/contracts"]);
}

export async function requestExecutionAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await requestExecution(ctx, str(fd, "id"));
    return "Execution request sent to an approver with signing authority.";
  }, ["/app"]);
}

export async function runDetectionAction() {
  return run(async (ctx) => {
    const r = await runOpportunityDetection(ctx);
    return `Analysis complete: ${r.total} opportunities (${r.created} new, ${r.updated} refreshed).`;
  }, ["/app"]);
}

export async function setOpportunityStatusAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await setOpportunityStatus(ctx, str(fd, "id"), str(fd, "status"));
    return "Opportunity updated.";
  }, ["/app"]);
}

export async function recordSavingsAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await recordRealizedSavings(ctx, str(fd, "id"), Number(str(fd, "amount")));
    return "Realized savings recorded with your verification.";
  }, ["/app"]);
}

export async function updatePolicyAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const weights: Record<string, string> = {};
    for (const k of Object.keys(SCORING_FACTORS)) weights[k] = str(fd, `w_${k}`) || "0";
    const p = await updatePolicy(ctx, {
      aiAuthorityLevel: str(fd, "aiAuthorityLevel"),
      maxUnitPrice: str(fd, "maxUnitPrice"),
      maxTotalPurchase: str(fd, "maxTotalPurchase"),
      maxContractValue: str(fd, "maxContractValue"),
      maxContractMonths: str(fd, "maxContractMonths"),
      permittedPaymentTerms: str(fd, "permittedPaymentTerms").split(",").map((s) => s.trim()).filter(Boolean),
      approvedSuppliersOnly: bool(fd, "approvedSuppliersOnly"),
      requiredCertifications: str(fd, "requiredCertifications").split(",").map((s) => s.trim()).filter(Boolean),
      prohibitedClauses: list(fd, "prohibitedClauses"),
      approvalThreshold: str(fd, "approvalThreshold"),
      allowedChannels: list(fd, "allowedChannels"),
      delegatedMaxRounds: str(fd, "delegatedMaxRounds"),
      scoringWeights: weights,
    });
    return `Policy saved as version ${p.version}.`;
  }, ["/app"]);
}

export async function emergencyStopAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const on = str(fd, "on") === "1";
    await setEmergencyStop(ctx, on);
    return on ? "Emergency stop is active. AI agents can research but cannot send or commit anything." : "Emergency stop released.";
  }, ["/app"]);
}

export async function markReadAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await markRead(ctx, str(fd, "id") || "all");
  }, ["/app"]);
}

export async function runCommandAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    const r: RunResult = await runCommand(ctx, str(fd, "command"));
    return { data: r };
  }, ["/app"]);
}

