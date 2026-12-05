import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, as } from "./helpers";
import { commandCenter, listAgentRuns, listOpportunities, marketIntelligence, performanceOverview, search, spendReport } from "@/server/services/intelligence";
import { listApprovals } from "@/server/services/approvals";
import { listNegotiations } from "@/server/services/negotiations";
import { listContracts } from "@/server/services/contracts";
import { listEvents, listRequests } from "@/server/services/procurement";
import { listSuppliers } from "@/server/services/suppliers";
import { listAudit } from "@/server/services/audit";
import { listNotifications } from "@/server/services/notifications";
import { listMembers, listInvitations } from "@/server/services/members";
import { setupProgress } from "@/server/services/organizations";

/** Every dashboard and list query runs against PostgreSQL, with data and without. */
describe("reporting and list queries", () => {
  for (const empty of [false, true]) {
    describe(empty ? "in an empty organization" : "with data", () => {
      beforeEach(async () => {
        await freshDb();
      });
      it("all run without errors", async () => {
        const ctx = await as(empty ? "usr_b_admin" : "usr_admin");
        const cc = await commandCenter(ctx);
        expect(cc.metrics).toBeDefined();
        await marketIntelligence(ctx);
        await spendReport(ctx);
        await performanceOverview(ctx);
        await search(ctx, "bearing");
        await listAgentRuns(ctx);
        await listOpportunities(ctx);
        await listApprovals(ctx, "all");
        await listNegotiations(ctx);
        await listContracts(ctx);
        await listRequests(ctx);
        await listEvents(ctx);
        await listSuppliers(ctx, { includeArchived: true });
        await listAudit(ctx);
        await listNotifications(ctx);
        await listMembers(ctx, { includeRemoved: true });
        await listInvitations(ctx);
        await setupProgress(ctx);
      });
    });
  }
});
