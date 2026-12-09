/**
 * Procurement Orchestrator: turns a natural-language command into a structured,
 * auditable workflow. Language understanding may use Claude; every step below is
 * deterministic code operating on organization-scoped data, and any outbound or
 * financial step is routed through the policy engine and approvals.
 */
import { db, json } from "@/server/db/client";
import { rateLimit } from "@/server/security/rate-limit";
import { newId } from "@/shared/ids";
import { llm } from "@/server/integrations/llm";
import type { IntentResult } from "@/server/integrations/llm/types";
import { assertCan, type Ctx, ValidationError } from "@/server/services/context";
import { listSuppliers, addEvent } from "@/server/services/suppliers";
import { compareEvent, listEvents } from "@/server/services/procurement";
import { listNegotiations } from "@/server/services/negotiations";
import { listContracts } from "@/server/services/contracts";
import { performanceOverview, runOpportunityDetection } from "@/server/services/intelligence";
import { getPolicy } from "@/server/services/policies";
import { recordAudit } from "@/server/services/audit";
import { AGENTS, type AgentKey } from "./registry";

interface Step {
  agent: AgentKey;
  title: string;
  output: string;
  status?: "completed" | "blocked" | "needs_input";
}

export interface RunResult {
  runId: string;
  intent: IntentResult;
  summary: string;
  link: string | null;
  steps: Step[];
  provider: string;
}

export async function runCommand(ctx: Ctx, command: string): Promise<RunResult> {
  assertCan(ctx, "agents.run");
  const text = command.trim();
  if (text.length < 4) throw new ValidationError("Describe what you want Margin to do.");
  if (text.length > 1000) throw new ValidationError("Keep commands under 1,000 characters.");
  await rateLimit(`agent-command:${ctx.userId}`, 20, 600); // stored in the database, so it holds across server instances
  const provider = llm();
  const intent = await provider.classifyIntent(text);
  const steps: Step[] = [{ agent: "orchestrator", title: "Interpreted request", output: intent.interpretation }];
  const policy = await getPolicy(ctx.orgId);
  let summary = "";
  let link: string | null = null;

  switch (intent.intent) {
    case "find_suppliers":
    case "find_reliable_suppliers": {
      const want = intent.quantity && intent.quantity < 20 ? intent.quantity : 3;
      const pool = (await listSuppliers(ctx, intent.category ? { category: intent.category } : {})).filter((s) => s.status !== "suspended");
      steps.push({ agent: "research", title: `Searched supplier records${intent.category ? ` for ${intent.category}` : ""}`, output: `${pool.length} candidate(s). External directory not configured, so only your own records were searched.` });
      const required = policy.requiredCertifications;
      const qualified = pool.filter((s) => required.every((c) => s.certifications.includes(c)) && s.risk !== "high");
      steps.push({ agent: "compliance", title: `Checked qualification: ${required.join(", ") || "no required certifications"}, risk not high`, output: `${qualified.length} of ${pool.length} meet requirements.` });
      let ranked = [...qualified];
      if (intent.intent === "find_reliable_suppliers") {
        ranked = ranked.filter((s) => s.onTime != null).sort((a, b) => (b.onTime ?? 0) - (a.onTime ?? 0));
        steps.push({ agent: "relationship", title: "Ranked by on-time delivery (last three periods)", output: ranked.slice(0, want).map((s) => `${s.name} ${Math.round((s.onTime ?? 0) * 100)}%`).join(", ") || "No delivery history" });
      } else {
        ranked.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      }
      const top = ranked.slice(0, want);
      summary = top.length
        ? `Shortlisted ${top.map((s) => s.name).join(", ")}.${top.length < want ? ` Only ${top.length} qualified supplier(s) found; connect a supplier directory or add prospects to widen the search.` : ""}`
        : "No qualified suppliers found in your records. Add prospects or connect a supplier directory.";
      link = `/app/discovery?${new URLSearchParams({ ...(intent.category ? { category: intent.category } : {}), shortlist: top.map((s) => s.id).join(",") }).toString()}`;
      break;
    }
    case "compare_proposals": {
      const events = (await listEvents(ctx)).filter((e) => e.responses > 0);
      const ref = text.match(/\b(SE|PR)-\d+\b/i)?.[0].toUpperCase();
      if (ref && !events.some((e) => e.reference.toUpperCase() === ref || e.request_reference.toUpperCase() === ref)) {
        summary = `There's no sourcing event with proposals for ${ref}.`;
        steps.push({ agent: "proposal", title: `Looked for ${ref}`, output: "No matching event with proposals", status: "needs_input" });
        break;
      }
      const target = ref
        ? events.find((e) => e.reference.toUpperCase() === ref || e.request_reference.toUpperCase() === ref)
        : intent.category
          ? events.find((e) => e.title.toLowerCase().includes(intent.category!.toLowerCase().split(" ")[0])) ?? events[0]
          : events[0];
      if (!target) {
        summary = "There are no sourcing events with proposals to compare yet.";
        steps.push({ agent: "proposal", title: "Looked for proposals", output: "None found", status: "needs_input" });
        break;
      }
      const cmp = await compareEvent(ctx, target.id);
      steps.push({ agent: "proposal", title: `Normalized ${cmp.rows.length} proposals for ${target.reference}`, output: cmp.rows.map((r) => `${r.supplierName}: ${r.landedCost != null ? `$${Math.round(r.landedCost).toLocaleString("en-US")}` : "incomplete"}`).join("; ") });
      steps.push({ agent: "compliance", title: "Flagged issues against requirements", output: `${cmp.rows.reduce((a, r) => a + r.issues.length, 0)} issue(s), ${cmp.rows.filter((r) => r.missing.length).length} incomplete proposal(s)` });
      summary = cmp.summary;
      link = `/app/comparisons/${target.id}`;
      break;
    }
    case "negotiate": {
      const name = intent.supplierName?.toLowerCase();
      const open = await listNegotiations(ctx, { status: "open" });
      const match = name ? open.find((n) => n.supplier_name.toLowerCase().includes(name.replace(/^supplier\s+/, ""))) : open[0];
      if (match) {
        steps.push({ agent: "negotiation", title: `Opened ${match.reference} with ${match.supplier_name}`, output: `Status ${match.status.replace(/_/g, " ")}; supplier at ${match.supplier_price != null ? `$${match.supplier_price.toFixed(2)}` : "—"}, target $${match.target_price.toFixed(2)}, max $${match.max_price.toFixed(2)}.` });
        steps.push({ agent: "compliance", title: "Authority check", output: `Mode ${match.mode}. Any counteroffer is checked by the policy engine; commitments need a human approver.` });
        summary = `Negotiation ${match.reference} is ready in the workspace. Review the recommendation and prepare the next counter.`;
        link = `/app/negotiations/${match.id}`;
      } else {
        const supplier = name ? (await listSuppliers(ctx, { q: name.replace(/^supplier\s+/, "") }))[0] : undefined;
        steps.push({ agent: "negotiation", title: "Prepared a new negotiation", output: supplier ? `Supplier ${supplier.name} found. Limits must be set by a person before any message is drafted.` : "Supplier not identified." , status: "needs_input" });
        summary = supplier ? `Set the target and maximum price for ${supplier.name} to begin. Margin never sets its own limits.` : "Name the supplier to negotiate with, or start from a sourcing event.";
        link = supplier ? `/app/negotiations/new?supplier=${supplier.id}` : "/app/negotiations/new";
      }
      break;
    }
    case "review_expiring_contracts": {
      const days = intent.days ?? 90;
      const contracts = await listContracts(ctx, { expiringWithin: days });
      steps.push({ agent: "contract", title: `Found contracts ending within ${days} days`, output: contracts.map((c) => `${c.reference} ${c.supplier_name ?? ""} (${c.end_date})`).join("; ") || "None" });
      const auto = contracts.filter((c) => c.auto_renewal);
      steps.push({ agent: "compliance", title: "Checked renewal terms against policy", output: auto.length ? `${auto.length} renew automatically: ${auto.map((c) => c.reference).join(", ")}. Automatic renewal is ${policy.prohibitedClauses.includes("auto_renewal") ? "prohibited" : "allowed"} by policy.` : "No automatic renewals." });
      for (const c of contracts) if (c.supplier_id) await addEvent(ctx.orgId, c.supplier_id, "contract", `Renewal review: ${c.reference}`, `Ends ${c.end_date}.`, AGENTS.contract.name, { type: "contract", id: c.id });
      summary = contracts.length ? `${contracts.length} contract(s) end within ${days} days${auto.length ? `; ${auto.length} renew automatically unless notice is given` : ""}.` : `No contracts end within ${days} days.`;
      link = "/app/contracts?expiring=" + days;
      break;
    }
    case "identify_opportunities": {
      const r = await runOpportunityDetection(ctx, "agent");
      const perf = (await performanceOverview(ctx)).filter((p) => (p.onTimeChange ?? 0) < -0.03);
      steps.push({ agent: "opportunity", title: "Analyzed purchase orders, quotations and contracts", output: `${r.total} opportunities (${r.created} new, ${r.updated} refreshed).` });
      steps.push({ agent: "relationship", title: "Checked supplier performance trends", output: perf.length ? perf.map((p) => `${p.name} on-time ${Math.round((p.onTime ?? 0) * 100)}%`).join("; ") : "No deteriorating suppliers" });
      summary = `${r.total} opportunities identified from your own purchasing data. Savings are estimates until verified.`;
      link = "/app/opportunities";
      break;
    }
    default: {
      steps.push({ agent: "orchestrator", title: "Could not map the request to a workflow", output: "Try: find suppliers, compare proposals, negotiate with a supplier, review expiring contracts, or identify opportunities.", status: "needs_input" });
      summary = "Margin couldn't match that to a workflow. Try one of the suggested commands.";
    }
  }

  const runId = newId("run");
  const now = new Date().toISOString();
  await db().tx(async () => {
    await db().run("INSERT INTO agent_runs (id, org_id, command, intent, status, summary, provider, result_link, started_by, created_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", [
      runId, ctx.orgId, text, intent.intent, steps.some((s) => s.status === "needs_input") ? "needs_input" : "completed", summary, provider.name, link, ctx.userId, now, now,
    ]);
    for (const [i, s] of steps.entries()) {
      await db().run("INSERT INTO agent_tasks (id, org_id, run_id, position, agent, title, status, output, created_at) VALUES (?,?,?,?,?,?,?,?,?)", [newId("tsk"), ctx.orgId, runId, i, AGENTS[s.agent].name, s.title, s.status ?? "completed", s.output, now]);
    }
    await recordAudit({ orgId: ctx.orgId, actor: { type: "agent", agent: AGENTS.orchestrator.name }, action: "agent.run", entityType: "agent_run", entityId: runId, authorization: `requested by ${ctx.name}; permission:agents.run`, result: "success", detail: { intent: intent.intent, provider: provider.name } });
  });
  void json;
  return { runId, intent, summary, link, steps, provider: provider.name };
}
