/**
 * Test-only fixture: two fictional organizations with procurement history.
 *
 * Never imported by application code and never loaded into a real database.
 * Domains use the reserved `.example` TLD. Dates are offsets from the moment
 * of seeding, so renewal windows stay meaningful.
 */
import type { Db } from "@/server/db/client";
import { json } from "@/server/db/json";
import { analyzeContract } from "@/server/domain/contracts";
import { detectOpportunities } from "@/server/domain/opportunities";
import { DEFAULT_WEIGHTS } from "@/server/domain/scoring";

/** Like xs.map(f), but each call starts after the previous one settles: a transaction has one connection, and pg runs one query at a time on it. */
function seqMap<T, R>(xs: readonly T[], f: (x: T, i: number) => Promise<R>): Promise<R>[] {
  let prev: Promise<unknown> = Promise.resolve();
  return xs.map((x, i) => {
    const next = prev.then(() => f(x, i));
    prev = next.catch(() => undefined);
    return next;
  });
}

export const FIXTURE_ORG_ID = "org_fixture_a";
export const OTHER_ORG_ID = "org_fixture_b";

type Row = Record<string, string | number | null>;

export async function seedFixture(db: Db) {
  const now = new Date();
  const at = (days: number, hour = 9) => {
    const d = new Date(now.getTime() + days * 86_400_000);
    d.setUTCHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const day = (days: number) => at(days).slice(0, 10);
  const ins = async (table: string, row: Row) => {
    const keys = Object.keys(row);
    await db.run(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`, keys.map((k) => row[k]));
  };
  const O = FIXTURE_ORG_ID;

  await db.tx(async () => {
    // ---- Organizations & users ----------------------------------------------------
    await ins("organizations", { id: O, name: "Fixture Manufacturing A", industry: "manufacturing", onboarding_completed_at: at(-400), created_at: at(-400) });
    await ins("organizations", { id: OTHER_ORG_ID, name: "Fixture Foods B", industry: "food_production", onboarding_completed_at: at(-200), created_at: at(-200) });

    const users: Row[] = [
      { id: "usr_manager", name: "Test Manager", title: "Head of Procurement", email: "manager@fixture-a.example", role: "procurement_manager", approval_limit: 250000 },
      { id: "usr_buyer", name: "Test Buyer", title: "Senior Buyer", email: "buyer@fixture-a.example", role: "buyer", approval_limit: 0 },
      { id: "usr_finance", name: "Test Finance", title: "Finance Director", email: "finance@fixture-a.example", role: "finance_approver", approval_limit: 2000000 },
      { id: "usr_admin", name: "Test Admin", title: "Operations Director", email: "admin@fixture-a.example", role: "admin", approval_limit: 5000000 },
    ];
    const account = async (userId: string, orgId: string, u: Row, d: number) => {
      const acc = `acc_${userId.slice(4)}`;
      await ins("accounts", { id: acc, google_sub: `fixture-sub-${userId}`, email: u.email, email_verified: 1, name: u.name, created_at: at(d) });
      await ins("users", { ...u, id: userId, org_id: orgId, account_id: acc, status: "active", created_at: at(d) });
    };
    for (const u of users) await account(String(u.id), O, u, -390);
    await account("usr_b_admin", OTHER_ORG_ID, { name: "Other Org Admin", title: "Purchasing Lead", email: "admin@fixture-b.example", role: "admin", approval_limit: 100000 }, -190);

    const basePolicy = {
      ai_authority_level: 3,
      max_unit_price: null,
      max_total_purchase: 500000,
      max_contract_value: 1500000,
      max_contract_months: 12,
      permitted_payment_terms: json.str(["Net 30", "Net 45", "Net 60"]),
      approved_suppliers_only: 0,
      required_certifications: json.str(["ISO 9001"]),
      prohibited_clauses: json.str(["exclusivity", "auto_renewal", "unlimited_liability", "advance_payment"]),
      approval_threshold: 50000,
      allowed_channels: json.str(["email", "portal"]),
      delegated_max_rounds: 4,
      scoring_weights: json.str(DEFAULT_WEIGHTS),
      updated_at: at(-30),
      updated_by: "usr_admin",
    };
    await ins("organization_policies", { org_id: O, ...basePolicy });
    await ins("organization_policies", { org_id: OTHER_ORG_ID, ...basePolicy, ai_authority_level: 1, updated_by: "usr_b_admin" });

    // ---- Suppliers ----------------------------------------------------------------
    type S = { id: string; name: string; desc: string; site: string; city: string; country: string; region: string; cats: string[]; status: string; risk: string; moq: number; lead: number; level: number };
    const suppliers: S[] = [
      { id: "sup_halvorsen", name: "Halvorsen Castings", desc: "Investment and sand castings for valve and pump bodies. Incumbent supplier of VH-220 housings.", site: "halvorsen-castings.example", city: "Toledo", country: "United States", region: "North America", cats: ["Castings", "Machined components"], status: "preferred", risk: "medium", moq: 2000, lead: 21, level: 12.0 },
      { id: "sup_northgate", name: "Northgate Precision Components", desc: "CNC machining and finishing of precision valve components for industrial OEMs.", site: "northgate-precision.example", city: "Grand Rapids", country: "United States", region: "North America", cats: ["Machined components", "Castings"], status: "qualified", risk: "low", moq: 5000, lead: 18, level: 11.2 },
      { id: "sup_tamsin", name: "Tamsin Industrial Supply", desc: "Distributor of fasteners, seals, packaging and MRO supplies.", site: "tamsin-supply.example", city: "Hamilton", country: "Canada", region: "North America", cats: ["Fasteners", "Seals & gaskets", "Packaging", "Raw materials"], status: "approved", risk: "low", moq: 500, lead: 7, level: 1.0 },
      { id: "sup_orrin", name: "Orrin Metalworks", desc: "Machined and cast metal components; nearshore capacity for medium volumes.", site: "orrin-metal.example", city: "Monterrey", country: "Mexico", region: "North America", cats: ["Machined components", "Castings", "Raw materials"], status: "qualified", risk: "medium", moq: 3000, lead: 28, level: 11.35 },
      { id: "sup_kestrel", name: "Kestrel Polymer Works", desc: "Moulded elastomer seals, O-rings and gaskets.", site: "kestrel-polymer.example", city: "Fort Wayne", country: "United States", region: "North America", cats: ["Seals & gaskets"], status: "approved", risk: "medium", moq: 10000, lead: 14, level: 0.45 },
      { id: "sup_brightwater", name: "Brightwater Electrical", desc: "Industrial motors, wiring harnesses and control panels.", site: "brightwater-electric.example", city: "Austin", country: "United States", region: "North America", cats: ["Electrical", "Sensors & controls"], status: "approved", risk: "low", moq: 50, lead: 30, level: 410 },
      { id: "sup_alder", name: "Alder & Finch Packaging", desc: "Corrugated cartons, foam inserts and export packaging.", site: "alderfinch.example", city: "Green Bay", country: "United States", region: "North America", cats: ["Packaging"], status: "approved", risk: "low", moq: 1000, lead: 10, level: 1.9 },
      { id: "sup_vossberg", name: "Vossberg Bearings", desc: "Ball and roller bearings for pumps and motors.", site: "vossberg-lager.example", city: "Schweinfurt", country: "Germany", region: "Europe", cats: ["Bearings"], status: "preferred", risk: "low", moq: 1000, lead: 35, level: 3.42 },
      { id: "sup_ridgeline", name: "Ridgeline Steel Service", desc: "Stainless and carbon steel bar, sheet and plate; cut-to-length service.", site: "ridgeline-steel.example", city: "Pittsburgh", country: "United States", region: "North America", cats: ["Raw materials"], status: "approved", risk: "low", moq: 500, lead: 5, level: 4.85 },
      { id: "sup_marlow", name: "Marlow Coatings", desc: "Powder coating and corrosion-protection finishing services.", site: "marlow-coatings.example", city: "Columbus", country: "United States", region: "North America", cats: ["Finishing services"], status: "approved", risk: "low", moq: 100, lead: 6, level: 2.8 },
      { id: "sup_pacifica", name: "Pacifica Rubber & Seal", desc: "Low-cost moulded rubber and machined parts exporter.", site: "pacifica-seal.example", city: "Ho Chi Minh City", country: "Vietnam", region: "Asia Pacific", cats: ["Seals & gaskets", "Machined components"], status: "prospect", risk: "high", moq: 20000, lead: 55, level: 10.9 },
      { id: "sup_cobalt", name: "Cobalt Motion Controls", desc: "Inductive and capacitive proximity sensors for industrial automation.", site: "cobalt-motion.example", city: "Naperville", country: "United States", region: "North America", cats: ["Sensors & controls"], status: "prospect", risk: "unassessed", moq: 100, lead: 21, level: 38 },
    ];
    for (const s of suppliers) {
      await ins("suppliers", {
        id: s.id, org_id: O, name: s.name, description: s.desc, website: `https://${s.site}`, city: s.city, country: s.country, region: s.region,
        industry: "Industrial manufacturing", categories: json.str(s.cats), status: s.status, risk: s.risk, min_order_qty: s.moq, lead_time_days: s.lead,
        price_level: s.level, created_at: at(-380),
      });
      const first = s.name.split(" ")[0].toLowerCase();
      await ins("supplier_contacts", { id: `con_${s.id.slice(4)}`, org_id: O, supplier_id: s.id, name: `${s.name.split(" ")[0]} sales desk`, email: `sales@${s.site}`, phone: "+1 555 0100", role: "Account manager", verified: s.status === "prospect" ? 0 : 1 });
      void first;
    }
    await ins("suppliers", { id: "sup_copper_only", org_id: OTHER_ORG_ID, name: "Riverbend Produce Co-op", description: "Produce supplier (other tenant).", website: "https://riverbend.example", city: "Fresno", country: "United States", region: "North America", industry: "Food", categories: json.str(["Produce"]), status: "approved", risk: "low", created_at: at(-150) });

    const products: [string, string, string, number | null, string][] = [
      ["sup_halvorsen", "Precision valve housing VH-220", "Castings", 12.0, "unit"],
      ["sup_halvorsen", "Pump volute PV-80", "Castings", 31.5, "unit"],
      ["sup_northgate", "Precision valve housing VH-220", "Machined components", 11.8, "unit"],
      ["sup_northgate", "Valve stem VS-14", "Machined components", 2.4, "unit"],
      ["sup_tamsin", "Hex bolt M10 grade 8.8", "Fasteners", 0.12, "unit"],
      ["sup_tamsin", "Nitrile O-ring kit NK-40", "Seals & gaskets", 0.49, "kit"],
      ["sup_orrin", "Precision valve housing VH-220", "Machined components", 11.35, "unit"],
      ["sup_kestrel", "Nitrile O-ring kit NK-40", "Seals & gaskets", 0.45, "kit"],
      ["sup_kestrel", "EPDM flange gasket FG-6", "Seals & gaskets", 1.1, "unit"],
      ["sup_brightwater", "Motor assembly 1.5 kW", "Electrical", 410, "unit"],
      ["sup_brightwater", "Inductive proximity sensor M12", "Sensors & controls", 41, "unit"],
      ["sup_alder", "Corrugated shipping carton 600×400×400", "Packaging", 1.9, "unit"],
      ["sup_vossberg", "Deep-groove ball bearing 6205", "Bearings", 3.42, "unit"],
      ["sup_ridgeline", "Stainless bar 304, 25 mm", "Raw materials", 4.85, "kg"],
      ["sup_marlow", "Powder coating, RAL 5010", "Finishing services", 2.8, "part"],
      ["sup_pacifica", "Nitrile O-ring kit NK-40", "Seals & gaskets", 0.31, "kit"],
      ["sup_pacifica", "Precision valve housing VH-220", "Machined components", 10.9, "unit"],
      ["sup_cobalt", "Inductive proximity sensor M12", "Sensors & controls", 38, "unit"],
    ];
    await Promise.all(seqMap(products, ([sid, name, cat, price, unit], i) =>
      ins("supplier_products", { id: `prd_${i + 1}`, org_id: O, supplier_id: sid, name, category: cat, list_price: price, unit, provenance: sid === "sup_pacifica" || sid === "sup_cobalt" ? "ai_estimate" : "supplier_provided" }),
    ));

    const certs: [string, string, string, number][] = [
      ["sup_halvorsen", "ISO 9001", "verified", 400], ["sup_northgate", "ISO 9001", "verified", 300], ["sup_northgate", "IATF 16949", "verified", 300],
      ["sup_tamsin", "ISO 9001", "verified", 200], ["sup_orrin", "ISO 9001", "supplier_provided", 180], ["sup_orrin", "ISO 14001", "supplier_provided", 180],
      ["sup_kestrel", "ISO 9001", "verified", 220], ["sup_brightwater", "ISO 9001", "verified", 260], ["sup_brightwater", "UL", "verified", 260],
      ["sup_alder", "ISO 9001", "verified", 150], ["sup_vossberg", "ISO 9001", "verified", 330], ["sup_vossberg", "ISO 14001", "verified", 330],
      ["sup_ridgeline", "ISO 9001", "verified", 280], ["sup_marlow", "ISO 9001", "verified", 240], ["sup_pacifica", "ISO 9001", "supplier_provided", -20],
      ["sup_cobalt", "ISO 9001", "ai_estimate", 300],
    ];
    await Promise.all(seqMap(certs, ([sid, name, prov, exp], i) =>
      ins("supplier_certifications", { id: `crt_${i + 1}`, org_id: O, supplier_id: sid, name, expires_on: day(exp), provenance: prov, source: prov === "verified" ? "Certificate on file, checked by procurement" : prov === "ai_estimate" ? "Mentioned on supplier website (AI-read, unconfirmed)" : "Supplier questionnaire" }),
    ));

    // Scoring facts with provenance.
    const F = (sid: string, factor: string, value: number, provenance: string, source: string) =>
      ins("supplier_facts", { id: `fct_${sid.slice(4)}_${factor}_${provenance}`, org_id: O, supplier_id: sid, factor, value, provenance, source, recorded_at: at(-10) });
    const factTable: [string, number | null, number | null, number | null, number | null, number | null, number | null, number | null][] = [
      // supplier, price, quality, delivery, financial, compliance, responsiveness, geographic
      ["sup_halvorsen", 58, 86, 88, 72, 90, 70, 85],
      ["sup_northgate", 74, 92, 95, 80, 95, 88, 88],
      ["sup_tamsin", 70, 84, 96, 85, 90, 92, 90],
      ["sup_orrin", 80, 78, 82, null, 75, 74, 70],
      ["sup_kestrel", 72, 70, 79, 68, 88, 61, 88],
      ["sup_brightwater", 66, 90, 91, 82, 92, 85, 88],
      ["sup_alder", 68, 88, 94, 76, 85, 90, 90],
      ["sup_vossberg", 70, 95, 90, 90, 96, 80, 72],
      ["sup_ridgeline", 55, 89, 97, 84, 90, 86, 90],
      ["sup_marlow", 71, 87, 93, 70, 88, 89, 90],
      ["sup_pacifica", 92, null, null, null, 40, 55, 45],
      ["sup_cobalt", 75, null, null, null, 70, null, 88],
    ];
    for (const [sid, price, quality, delivery, financial, compliance, resp, geo] of factTable) {
      const prospect = sid === "sup_pacifica" || sid === "sup_cobalt";
      if (price != null) await F(sid, "price", price, prospect ? "supplier_provided" : "verified", prospect ? "List prices stated by supplier" : "Margin quotation and PO history");
      if (quality != null) await F(sid, "quality", quality, "verified", "Incoming inspection records");
      if (delivery != null) await F(sid, "delivery", delivery, "verified", "Margin delivery records");
      if (financial != null) await F(sid, "financial", financial, "third_party", "Sample credit dataset (illustrative)");
      if (compliance != null) await F(sid, "compliance", compliance, prospect ? "supplier_provided" : "verified", prospect ? "Supplier questionnaire" : "Certificates on file");
      if (resp != null) await F(sid, "responsiveness", resp, prospect ? "ai_estimate" : "verified", prospect ? "AI estimate from website contact options" : "Median reply time to RFQs");
      if (geo != null) await F(sid, "geographic", geo, "ai_estimate", "AI estimate from location, logistics distance and regional risk");
    }

    // ---- Purchase requests --------------------------------------------------------
    type PR = { id: string; ref: string; title: string; desc: string; cat: string; dept: string; qty: number; unit: string; rec: string; specs: string; budget: number | null; certs: string[]; lead: number | null; status: string; req: string; created: number; need: number };
    const prs: PR[] = [
      { id: "pr_vh220", ref: "PR-1041", title: "Precision valve housing VH-220 — 12-month supply", desc: "Recurring supply of machined valve housings for the PX pump line.", cat: "Machined components", dept: "Production", qty: 10000, unit: "units", rec: "month", specs: "ASTM A351 CF8M, drawing VH-220 rev D, Ra 1.6 sealing face, pressure tested to 25 bar.", budget: 1350000, certs: ["ISO 9001"], lead: 30, status: "negotiating", req: "usr_buyer", created: -48, need: 45 },
      { id: "pr_orings", ref: "PR-1042", title: "Nitrile O-ring kits NK-40", desc: "Seal kits for pump rebuilds; currently bought separately by Production and Maintenance.", cat: "Seals & gaskets", dept: "Maintenance", qty: 50000, unit: "kits", rec: "quarter", specs: "NBR 70 Shore A, kit of 40 sizes per drawing NK-40.", budget: 24000, certs: ["ISO 9001"], lead: 21, status: "sourcing", req: "usr_buyer", created: -20, need: 40 },
      { id: "pr_cartons", ref: "PR-1043", title: "Corrugated shipping cartons", desc: "Double-wall cartons for finished pumps.", cat: "Packaging", dept: "Logistics", qty: 20000, unit: "units", rec: "one_time", specs: "600×400×400 mm, double-wall BC flute, 44 ECT, printed one colour.", budget: 42000, certs: [], lead: 14, status: "sourcing", req: "usr_buyer", created: -15, need: 25 },
      { id: "pr_bearings", ref: "PR-1044", title: "Deep-groove ball bearings 6205", desc: "Quarterly bearing supply for motor assemblies.", cat: "Bearings", dept: "Production", qty: 8000, unit: "units", rec: "quarter", specs: "6205-2RS C3, sealed, standard grease.", budget: 110000, certs: ["ISO 9001"], lead: 45, status: "negotiating", req: "usr_manager", created: -35, need: 30 },
      { id: "pr_steel", ref: "PR-1045", title: "Stainless bar 304, 25 mm", desc: "Bar stock for shafts and fittings.", cat: "Raw materials", dept: "Production", qty: 40000, unit: "kg", rec: "year", specs: "ASTM A276 304, 25 mm round, mill certs required.", budget: 190000, certs: ["ISO 9001"], lead: 10, status: "sourcing", req: "usr_buyer", created: -25, need: 20 },
      { id: "pr_sensors", ref: "PR-1046", title: "Inductive proximity sensors M12", desc: "Sensors for the new automated test cell.", cat: "Sensors & controls", dept: "Engineering", qty: 600, unit: "units", rec: "one_time", specs: "M12, PNP NO, 4 mm sensing, IP67, M12 connector.", budget: 27000, certs: ["ISO 9001"], lead: 30, status: "sourcing", req: "usr_buyer", created: -6, need: 50 },
      { id: "pr_coating", ref: "PR-1047", title: "Powder coating services — pump housings", desc: "Annual finishing services for exterior pump housings.", cat: "Finishing services", dept: "Production", qty: 30000, unit: "parts", rec: "year", specs: "RAL 5010, 80 µm minimum DFT, salt-spray 500 h.", budget: 90000, certs: ["ISO 9001"], lead: 10, status: "awarded", req: "usr_manager", created: -60, need: 15 },
      { id: "pr_motors", ref: "PR-1048", title: "Motor assemblies 1.5 kW", desc: "Motors for Q3 build plan.", cat: "Electrical", dept: "Production", qty: 300, unit: "units", rec: "one_time", specs: "IE3, 1.5 kW, 4-pole, B14 flange.", budget: 130000, certs: ["ISO 9001"], lead: 45, status: "submitted", req: "usr_buyer", created: -2, need: 70 },
    ];
    for (const p of prs) {
      await ins("purchase_requests", {
        id: p.id, org_id: O, reference: p.ref, title: p.title, description: p.desc, category: p.cat, department: p.dept, quantity: p.qty, unit: p.unit,
        recurrence: p.rec, specifications: p.specs, needed_by: day(p.need), delivery_location: "Fixture Manufacturing A, Plant 2 receiving dock", budget_total: p.budget,
        required_certifications: json.str(p.certs), max_lead_time_days: p.lead, status: p.status, requester_id: p.req, created_at: at(p.created),
      });
      await ins("purchase_request_items", { id: `pri_${p.id.slice(3)}`, org_id: O, request_id: p.id, name: p.title.split(" — ")[0], quantity: p.qty, unit: p.unit, specification: p.specs, target_unit_price: null });
    }

    // ---- Sourcing events, invitations, quotations ---------------------------------
    const events: [string, string, string, string, string, number, number][] = [
      ["evt_vh220", "SE-301", "pr_vh220", "VH-220 valve housings — annual supply", "evaluating", -40, -26],
      ["evt_orings", "SE-302", "pr_orings", "NK-40 O-ring kits — consolidated supply", "collecting", -18, 4],
      ["evt_cartons", "SE-303", "pr_cartons", "Corrugated cartons — 20k run", "evaluating", -14, -3],
      ["evt_steel", "SE-304", "pr_steel", "Stainless bar 304 — annual", "evaluating", -22, -8],
      ["evt_sensors", "SE-305", "pr_sensors", "M12 proximity sensors — test cell", "draft", -4, 14],
    ];
    for (const [id, ref, pr, title, status, created, due] of events) {
      await ins("sourcing_events", { id, org_id: O, request_id: pr, reference: ref, title, status, rfq_text: null, response_due: day(due), created_at: at(created) });
    }
    const invite = (event: string, sid: string, status: string, sent: number | null) =>
      ins("supplier_invitations", { id: `inv_${event.slice(4)}_${sid.slice(4)}`, org_id: O, event_id: event, supplier_id: sid, status, channel: "email", sent_at: sent == null ? null : at(sent) });
    for (const s of ["sup_northgate", "sup_orrin", "sup_halvorsen", "sup_pacifica"]) await invite("evt_vh220", s, "responded", -39);
    for (const s of ["sup_kestrel", "sup_tamsin", "sup_pacifica"]) await invite("evt_orings", s, s === "sup_pacifica" ? "sent" : "responded", -17);
    for (const s of ["sup_alder", "sup_tamsin"]) await invite("evt_cartons", s, "responded", -13);
    for (const s of ["sup_ridgeline", "sup_orrin", "sup_tamsin"]) await invite("evt_steel", s, "responded", -21);
    for (const s of ["sup_cobalt", "sup_brightwater"]) await invite("evt_sensors", s, "selected", null);

    type Q = [string, string, string, number | null, number, number | null, number | null, number | null, string | null, number | null, number | null, string[], string, number];
    const quotes: Q[] = [
      // id, event, supplier, unit, qty, shipping, taxes, moq, terms, days, warranty, certs, conditions, receivedDaysAgo
      ["quo_vh_northgate", "evt_vh220", "sup_northgate", 11.8, 10000, 650, 0, 5000, "Net 30", 18, 24, ["ISO 9001", "IATF 16949"], "Price valid 30 days.", -33],
      ["quo_vh_orrin", "evt_vh220", "sup_orrin", 11.35, 10000, 1800, null, 3000, "Net 45", 28, 12, ["ISO 9001", "ISO 14001"], "Taxes and import duties to be confirmed.", -31],
      ["quo_vh_halvorsen", "evt_vh220", "sup_halvorsen", 12.0, 10000, 400, 0, 2000, "Net 30", 21, 12, ["ISO 9001"], "Renewal pricing; current contract terms.", -30],
      ["quo_vh_pacifica", "evt_vh220", "sup_pacifica", 10.9, 10000, 3900, 1450, 20000, "Payment in advance", 55, 6, [], "Requires 20,000 unit minimum per order.", -29],
      ["quo_or_kestrel", "evt_orings", "sup_kestrel", 0.44, 50000, 320, 0, 10000, "Net 30", 14, 12, ["ISO 9001"], "", -9],
      ["quo_or_tamsin", "evt_orings", "sup_tamsin", 0.47, 50000, 0, 0, 500, "Net 45", 7, 12, ["ISO 9001"], "Free freight over $5,000.", -8],
      ["quo_ct_alder", "evt_cartons", "sup_alder", 1.86, 20000, 380, 0, 1000, "Net 30", 10, null, ["ISO 9001"], "", -6],
      ["quo_ct_tamsin", "evt_cartons", "sup_tamsin", 1.79, 20000, null, 0, 5000, "Net 45", 12, null, ["ISO 9001"], "Shipping quoted separately.", -5],
      ["quo_st_ridgeline", "evt_steel", "sup_ridgeline", 4.85, 40000, 0, 0, 500, "Net 30", 5, null, ["ISO 9001"], "Mill certs included. Surcharge may apply.", -15],
      ["quo_st_orrin", "evt_steel", "sup_orrin", 4.52, 40000, 2600, 0, 5000, "Net 45", 21, null, ["ISO 9001"], "", -14],
      ["quo_st_tamsin", "evt_steel", "sup_tamsin", 4.69, 40000, 900, 0, 1000, "Net 45", 8, null, ["ISO 9001"], "", -13],
    ];
    for (const [id, ev, sid, unit, qty, ship, tax, moq, terms, days, war, cs, cond, rec] of quotes) {
      await ins("quotations", {
        id, org_id: O, event_id: ev, supplier_id: sid, unit_price: unit, quantity: qty, shipping: ship, taxes_fees: tax, moq, payment_terms: terms,
        delivery_days: days, warranty_months: war, certifications: json.str(cs), conditions: cond, source: "demo", raw_text: null, flags: "[]", received_at: at(rec),
      });
    }

    // ---- Negotiations -------------------------------------------------------------
    const neg = (row: Row) => ins("negotiations", { org_id: O, created_by: "usr_manager", ...row });
    await neg({
      id: "neg_northgate", reference: "NEG-101", supplier_id: "sup_northgate", request_id: "pr_vh220", quotation_id: "quo_vh_northgate",
      objective: "Secure 12-month VH-220 supply below the $12.00 incumbent price without exclusivity or automatic renewal.",
      mode: "assisted", mode_authorized_by: "usr_manager", mode_authorized_at: at(-30), status: "escalated", baseline_price: 12.0, initial_offer: 11.8,
      target_price: 10.5, max_price: 11.25, quantity: 10000, quantity_period: "month", required_payment_terms: "Net 30", max_contract_months: 12,
      strategy: "Anchor near target using Orrin's $11.35 quote and Northgate's lower machining cost; trade volume certainty for price, never exclusivity.",
      allowed_concessions: json.str(["Commit to forecast visibility (non-binding)", "Quarterly volume reviews", "Accept 18-day lead time"]),
      max_rounds: 5, supplier_price: 11.2, our_last_offer: 10.85,
      supplier_terms: json.str({ paymentTerms: "Net 30", contractMonths: 12, exclusivity: true, autoRenewal: true }),
      escalation_reasons: json.str([
        { code: "prohibited_exclusivity", severity: "escalate", message: "Exclusivity or sole-source commitment is prohibited by company policy." },
        { code: "prohibited_auto_renewal", severity: "escalate", message: "Automatic renewal is prohibited by company policy." },
      ]),
      created_at: at(-32), updated_at: at(-1),
    });
    await neg({
      id: "neg_vossberg", reference: "NEG-102", supplier_id: "sup_vossberg", request_id: "pr_bearings", quotation_id: null,
      objective: "Reduce 6205 bearing price for the next four quarters.", mode: "delegated", mode_authorized_by: "usr_manager", mode_authorized_at: at(-20),
      status: "awaiting_supplier", baseline_price: 3.5, initial_offer: 3.6, target_price: 3.1, max_price: 3.35, quantity: 8000, quantity_period: "quarter",
      required_payment_terms: "Net 45", max_contract_months: 12, strategy: "Vossberg has discounted at quarter-end in each of the last four quarters; time the final ask for quarter close.",
      allowed_concessions: json.str(["Quarter-end order timing", "Forecast sharing"]), max_rounds: 4, supplier_price: 3.42, our_last_offer: 3.2,
      supplier_terms: json.str({ paymentTerms: "Net 45", contractMonths: 12, exclusivity: false, autoRenewal: false }), escalation_reasons: "[]",
      created_at: at(-21), updated_at: at(-2),
    });
    await neg({
      id: "neg_ridgeline", reference: "NEG-103", supplier_id: "sup_ridgeline", request_id: "pr_steel", quotation_id: "quo_st_ridgeline",
      objective: "Reverse the 12-month price increase on 304 bar using competing quotes.", mode: "copilot", mode_authorized_by: null, mode_authorized_at: null,
      status: "awaiting_approval", baseline_price: 4.85, initial_offer: 4.85, target_price: 4.4, max_price: 4.65, quantity: 40000, quantity_period: "year",
      required_payment_terms: "Net 30", max_contract_months: 12, strategy: "Use Orrin's $4.52 and Tamsin's $4.69 quotes; value Ridgeline's 5-day lead time.",
      allowed_concessions: json.str(["Annual volume commitment (non-exclusive)"]), max_rounds: 4, supplier_price: 4.85, our_last_offer: null,
      supplier_terms: json.str({ paymentTerms: "Net 30", contractMonths: 12, exclusivity: false, autoRenewal: false }), escalation_reasons: "[]",
      created_at: at(-9), updated_at: at(-1),
    });

    const round = (id: string, negId: string, no: number, party: string, price: number, terms: object, rationale: string, evidence: string[], d: number) =>
      ins("negotiation_rounds", { id, org_id: O, negotiation_id: negId, round_no: no, party, price, terms: json.str(terms), rationale, evidence: json.str(evidence), policy_check: json.str({ allowed: true, violations: [] }), created_at: at(d) });
    const msg = (id: string, negId: string, roundId: string | null, direction: string, status: string, subject: string, body: string, author: string, d: number) =>
      ins("negotiation_messages", { id, org_id: O, negotiation_id: negId, round_id: roundId, direction, status, subject, body, author, sender_verified: direction === "inbound" ? 1 : null, security_flags: "[]", from_address: direction === "inbound" ? "sales@supplier.example" : null, delivery_status: direction === "outbound" && status === "sent" ? "sent" : "not_sent", created_at: at(d), sent_at: status === "sent" || status === "received" ? at(d) : null });

    const t1 = { paymentTerms: "Net 30", contractMonths: 12 };
    await round("rnd_ng_1", "neg_northgate", 1, "supplier", 11.8, t1, "Initial quotation in SE-301.", ["Quote quo_vh_northgate"], -33);
    await round("rnd_ng_2", "neg_northgate", 2, "us", 10.4, t1, "Open just below the $10.50 target to leave room for structured concessions.", ["Current supplier price: $12.00.", "Competing quote: Orrin $11.35 (landed cost incomplete)."], -27);
    await msg("msg_ng_2", "neg_northgate", "rnd_ng_2", "outbound", "sent", "VH-220 annual supply — counterproposal", "Thank you for your quotation for VH-220 housings. Based on our current volumes of 10,000 units per month and competing proposals, we can proceed at $10.40 per unit on Net 30 terms for a 12-month non-exclusive agreement. We can share a rolling forecast to support your planning.", "Negotiation Agent (approved by Test Manager)", -27);
    await round("rnd_ng_3", "neg_northgate", 3, "supplier", 11.45, t1, "Supplier moved $0.35.", [], -20);
    await msg("msg_ng_3", "neg_northgate", "rnd_ng_3", "inbound", "received", "RE: VH-220 annual supply", "We appreciate the volume. Our best price at this stage is $11.45 per unit, Net 30, 12 months.", "Northgate sales desk ", -20);
    await round("rnd_ng_4", "neg_northgate", 4, "us", 10.85, t1, "Concede 40% of the remaining gap; concession size declines each round.", ["Supplier has moved $0.35 (3.0%) since opening."], -15);
    await msg("msg_ng_4", "neg_northgate", "rnd_ng_4", "outbound", "sent", "RE: VH-220 annual supply", "We have reviewed your revised price. We can move to $10.85 per unit for 10,000 units monthly over 12 months, Net 30, non-exclusive, with quarterly volume reviews.", "Negotiation Agent (approved by Test Manager)", -15);
    await round("rnd_ng_5", "neg_northgate", 5, "supplier", 11.2, { paymentTerms: "Net 30", contractMonths: 12, exclusivity: true, autoRenewal: true }, "Supplier moved to $11.20 but attached exclusivity and automatic renewal.", [], -1);
    await msg("msg_ng_5", "neg_northgate", "rnd_ng_5", "inbound", "received", "RE: VH-220 annual supply — final position", "We can offer $11.20 per unit on Net 30 for 12 months. This price requires the buyer to source VH-220 exclusively from Northgate, and the agreement renews automatically for successive 12-month terms. Draft agreement attached.", "Northgate sales desk ", -1);

    await round("rnd_vb_1", "neg_vossberg", 1, "supplier", 3.6, { paymentTerms: "Net 45" }, "Opening quote.", [], -21);
    await round("rnd_vb_2", "neg_vossberg", 2, "us", 3.05, { paymentTerms: "Net 45" }, "Open just below the $3.10 target.", ["Quarter-end discount pattern in 4 of 4 quarters."], -18);
    await msg("msg_vb_2", "neg_vossberg", "rnd_vb_2", "outbound", "sent", "6205 bearings — next four quarters", "For 8,000 units per quarter over the next four quarters, we propose $3.05 per unit, Net 45, non-exclusive.", "Negotiation Agent (Delegated mode)", -18);
    await round("rnd_vb_3", "neg_vossberg", 3, "supplier", 3.42, { paymentTerms: "Net 45" }, "Supplier moved $0.18.", [], -9);
    await msg("msg_vb_3", "neg_vossberg", "rnd_vb_3", "inbound", "received", "RE: 6205 bearings", "We can offer $3.42 per unit on Net 45.", "Vossberg sales desk ", -9);
    await round("rnd_vb_4", "neg_vossberg", 4, "us", 3.2, { paymentTerms: "Net 45" }, "Concede 33% of the remaining gap, timed for quarter close.", ["Supplier has moved $0.18 (5.0%) since opening."], -2);
    await msg("msg_vb_4", "neg_vossberg", "rnd_vb_4", "outbound", "sent", "RE: 6205 bearings", "Thank you. Timed with your quarter close, we can confirm $3.20 per unit for the next order cycle and share our four-quarter forecast.", "Negotiation Agent (Delegated mode)", -2);

    await round("rnd_rl_1", "neg_ridgeline", 1, "supplier", 4.85, { paymentTerms: "Net 30" }, "Current price per kg.", [], -9);
    await msg("msg_rl_draft", "neg_ridgeline", null, "outbound", "pending_approval", "304 bar pricing for the coming year", "Over the last twelve months our price for 304 bar has risen from $4.30 to $4.85 per kg. We have competitive quotations at $4.52 and $4.69. To continue with Ridgeline for 40,000 kg next year we would need $4.35 per kg on Net 30. We value your 5-day lead time and would like to keep working together.", "Negotiation Agent (Copilot draft)", -1);

    // ---- Contracts ----------------------------------------------------------------
    const policyCtx = { maxContractMonths: 12, permittedPaymentTerms: ["Net 30", "Net 45", "Net 60"], prohibitedClauses: ["exclusivity", "auto_renewal", "unlimited_liability", "advance_payment"] as ("exclusivity" | "auto_renewal" | "unlimited_liability" | "advance_payment")[] };
    const contracts: { id: string; ref: string; sid: string; negId?: string; title: string; status: string; start: number; end: number; value: number; text: string }[] = [
      {
        id: "ctr_halvorsen", ref: "C-201", sid: "sup_halvorsen", title: "Master supply agreement — VH-220 housings (Halvorsen)", status: "active", start: -290, end: 75, value: 1440000,
        text: `MASTER SUPPLY AGREEMENT (ILLUSTRATIVE)
1. Parties. This Agreement is made between Fixture Manufacturing A ("Buyer") and Halvorsen Castings ("Supplier").
2. Term. This Agreement has a term of twelve (12) months from the Effective Date.
3. Renewal. This Agreement shall automatically renew for successive twelve (12) month periods unless either party gives written notice at least sixty (60) days before the end of the then-current term.
4. Pricing. Supplier shall supply VH-220 housings at $12.00 per unit. Supplier may adjust prices on thirty days' notice to reflect raw material costs.
5. Payment. Buyer shall pay invoices Net 30 from receipt.
6. Delivery. Supplier shall deliver within twenty-one days of each purchase order. Delivery dates are estimates only.
7. Warranty. Supplier warrants goods are free from defects for twelve (12) months from delivery.
8. Liability. Each party's liability is limited to the fees paid in the preceding twelve months.
9. Termination. Either party may terminate for material breach uncured within thirty days.`,
      },
      {
        id: "ctr_northgate_draft", ref: "C-202", sid: "sup_northgate", negId: "neg_northgate", title: "Supply agreement draft — VH-220 (Northgate)", status: "in_review", start: 14, end: 379, value: 1344000,
        text: `SUPPLY AGREEMENT — DRAFT RECEIVED FROM SUPPLIER (ILLUSTRATIVE)
1. Parties. This Agreement is entered into between Fixture Manufacturing A ("Buyer") and Northgate Precision Components ("Supplier").
2. Term. The Agreement has a term of twelve (12) months commencing on the Effective Date.
3. Pricing. Supplier shall supply VH-220 housings at $11.20 per unit for 10,000 units per month.
4. Exclusivity. Buyer shall purchase VH-220 housings exclusively from Supplier and shall not purchase or source equivalent goods from any third party during the Term.
5. Renewal. This Agreement shall automatically renew for successive twelve (12) month terms unless terminated by written notice at least ninety (90) days before expiry.
6. Payment. Payment terms are Net 30 from invoice date.
7. Delivery. Supplier shall deliver within eighteen (18) days of each purchase order. Late delivery entitles Buyer to a service credit of 2% per week.
8. Warranty. Supplier warrants that goods conform to specifications for twenty-four (24) months.
9. Liability. Each party's aggregate liability shall not exceed the fees paid in the twelve months preceding the claim.
10. Termination. Supplier may terminate on sixty days' notice.`,
      },
      {
        id: "ctr_vossberg", ref: "C-203", sid: "sup_vossberg", title: "Framework agreement — bearings (Vossberg)", status: "active", start: -155, end: 210, value: 112000,
        text: `FRAMEWORK AGREEMENT (ILLUSTRATIVE)
1. Parties. This Agreement is made between Fixture Manufacturing A ("Buyer") and Vossberg Bearings ("Supplier").
2. Term. Term of twelve (12) months. This Agreement shall not automatically renew.
3. Pricing. Prices per quarterly price list; changes require written agreement of both parties.
4. Payment. Net 45 from receipt of invoice.
5. Delivery. Incoterms FCA Schweinfurt; lead time thirty-five days.
6. Warranty. Supplier warrants bearings for twelve (12) months from delivery.
7. Liability. Liability capped at the annual contract value.
8. Termination. Either party may terminate for convenience on ninety days' written notice.
9. Non-exclusivity. This Agreement is non-exclusive.`,
      },
      {
        id: "ctr_alder", ref: "C-204", sid: "sup_alder", title: "Packaging supply agreement (Alder & Finch)", status: "active", start: -325, end: 40, value: 46000,
        text: `PACKAGING SUPPLY AGREEMENT (ILLUSTRATIVE)
1. Parties. Between Fixture Manufacturing A ("Buyer") and Alder & Finch Packaging ("Supplier").
2. Term. Term of twelve (12) months. The Agreement shall not automatically renew.
3. Pricing. $1.86 per carton for standard 600×400×400 cartons.
4. Payment. Net 30.
5. Delivery. Supplier shall deliver within ten days; late deliveries incur service credits of 1% per day.
6. Termination. Either party may terminate for convenience on thirty days' notice.`,
      },
      {
        id: "ctr_marlow", ref: "C-205", sid: "sup_marlow", title: "Finishing services agreement (Marlow Coatings)", status: "in_review", start: 10, end: 375, value: 84000,
        text: `FINISHING SERVICES AGREEMENT (ILLUSTRATIVE)
1. Parties. Between Fixture Manufacturing A ("Buyer") and Marlow Coatings ("Supplier").
2. Term. Term of twelve (12) months. No automatic renewal.
3. Pricing. $2.80 per part for RAL 5010 powder coating, fixed for the Term.
4. Payment. Net 30 from invoice.
5. Delivery. Turnaround of six working days from receipt of parts.
6. Warranty. Coating warranted against adhesion failure for twenty-four (24) months.
7. Liability. Liability limited to the fees paid under this Agreement.
8. Termination. Either party may terminate for convenience on sixty (60) days' notice.`,
      },
    ];
    for (const c of contracts) {
      const a = analyzeContract(c.text, policyCtx);
      await ins("contracts", {
        id: c.id, org_id: O, supplier_id: c.sid, negotiation_id: c.negId ?? null, reference: c.ref, title: c.title, status: c.status,
        start_date: day(c.start), end_date: day(c.end), value: c.value, auto_renewal: a.fields.autoRenewal == null ? null : a.fields.autoRenewal ? 1 : 0,
        renewal_notice_days: a.fields.renewalNoticeDays, payment_terms: a.fields.paymentTerms, parties: json.str(a.fields.parties), file_name: `${c.ref}.txt`,
        body: c.text, security_flags: json.str(a.securityFlags), execution_status: c.status === "active" ? "executed" : "not_executed", uploaded_by: "usr_manager", created_at: at(c.start - 10),
      });
      await Promise.all(seqMap(a.clauses, (cl) =>
        ins("contract_clauses", {
          id: `cls_${c.id.slice(4)}_${cl.position}`, org_id: O, contract_id: c.id, position: cl.position, section_ref: cl.sectionRef, clause_type: cl.clauseType,
          original_text: cl.originalText, plain_language: cl.plainLanguage, concern: cl.concern, severity: cl.severity, suggested_revision: cl.suggestedRevision,
          policy_violation: cl.policyViolation, review_status: c.status === "active" ? "accepted" : "pending", reviewed_by: c.status === "active" ? "usr_manager" : null, reviewed_at: null,
        }),
      ));
      await ins("contract_milestones", { id: `mil_${c.id.slice(4)}_end`, org_id: O, contract_id: c.id, title: "Contract expiry", kind: "expiry", due_date: day(c.end), status: "upcoming" });
      if (a.fields.renewalNoticeDays) {
        await ins("contract_milestones", { id: `mil_${c.id.slice(4)}_notice`, org_id: O, contract_id: c.id, title: `Non-renewal notice deadline (${a.fields.renewalNoticeDays} days)`, kind: "renewal_notice", due_date: day(c.end - a.fields.renewalNoticeDays), status: "upcoming" });
      }
    }
    await ins("contract_milestones", { id: "mil_vossberg_review", org_id: O, contract_id: "ctr_vossberg", title: "Quarterly price review", kind: "price_review", due_date: day(24), status: "upcoming" });

    // ---- Purchase orders, deliveries, performance ---------------------------------
    let poSeq = 4400;
    const orders: Row[] = [];
    const po = async (sid: string, item: string, cat: string, dept: string, qty: number, unit: number, shipping: number, daysAgo: number, promisedLag: number, lateBy: number, defects = 0) => {
      const id = `po_${poSeq}`;
      const row = { id, org_id: O, supplier_id: sid, request_id: null, po_number: `PO-${poSeq++}`, item, category: cat, department: dept, quantity: qty, unit_price: unit, shipping, total: Math.round((qty * unit + shipping) * 100) / 100, status: daysAgo > 25 ? "delivered" : "issued", ordered_on: day(-daysAgo) };
      await ins("purchase_orders", row);
      orders.push(row);
      if (daysAgo > promisedLag) {
        await ins("deliveries", { id: `dlv_${id.slice(3)}`, org_id: O, po_id: id, supplier_id: sid, promised_date: day(-daysAgo + promisedLag), delivered_date: day(-daysAgo + promisedLag + lateBy), quantity: qty, defects });
      }
    };
    for (let m = 12; m >= 1; m--) {
      const price = m > 9 ? 11.4 : m > 6 ? 11.7 : 12.0;
      await po("sup_halvorsen", "Precision valve housing VH-220", "Castings", "Production", 10000, price, 400, m * 30, 21, m % 4 === 0 ? 3 : 0, 30);
    }
    for (let m = 12; m >= 1; m -= 2) {
      await po("sup_kestrel", "Nitrile O-ring kit NK-40", "Seals & gaskets", "Production", 9000, 0.42, 150, m * 30, 14, m <= 4 ? 6 + (4 - m) * 2 : 0, m <= 4 ? 140 : 40);
      await po("sup_kestrel", "Nitrile O-ring kit NK-40", "Seals & gaskets", "Maintenance", 3500, 0.51, 120, m * 30 - 10, 14, m <= 4 ? 9 : 1, 20);
    }
    for (let i = 12; i >= 1; i--) await po("sup_alder", "Corrugated shipping carton 600×400×400", "Packaging", "Logistics", 1600, 1.86, 380, i * 28, 10, 0, 0);
    await Promise.all(seqMap([4.3, 4.38, 4.45, 4.52, 4.6, 4.68, 4.74, 4.8, 4.85, 4.85], (price, i) => po("sup_ridgeline", "Stainless bar 304, 25 mm", "Raw materials", "Production", 3300, price, 0, (10 - i) * 34, 5, 0, 0)));
    await Promise.all(seqMap([[3.55, 330], [3.4, 285], [3.52, 240], [3.38, 195], [3.5, 150], [3.36, 105], [3.48, 60]], ([price, d]) => po("sup_vossberg", "Deep-groove ball bearing 6205", "Bearings", "Production", 8000, price, 600, d, 35, 0, 8)));
    await Promise.all(seqMap([[410, 200], [410, 110], [415, 40]], ([price, d]) => po("sup_brightwater", "Motor assembly 1.5 kW", "Electrical", "Production", 100, price, 250, d, 30, 2, 0)));
    await Promise.all(seqMap([[2.8, 90], [2.8, 45]], ([price, d]) => po("sup_marlow", "Powder coating, RAL 5010", "Finishing services", "Production", 2500, price, 0, d, 6, 0, 3)));

    const perf: [string, number[], number[], number[]][] = [
      // supplier, on-time by month (oldest→newest), defect rate, response hours
      ["sup_kestrel", [0.96, 0.95, 0.93, 0.88, 0.84, 0.79], [0.004, 0.005, 0.006, 0.011, 0.014, 0.016], [20, 22, 26, 30, 34, 38]],
      ["sup_halvorsen", [0.92, 0.9, 0.93, 0.91, 0.89, 0.9], [0.003, 0.003, 0.004, 0.003, 0.004, 0.003], [24, 26, 22, 25, 24, 26]],
      ["sup_northgate", [0.97, 0.98, 0.96, 0.97, 0.98, 0.97], [0.001, 0.002, 0.001, 0.001, 0.001, 0.002], [6, 5, 7, 6, 6, 5]],
      ["sup_vossberg", [0.94, 0.93, 0.95, 0.94, 0.96, 0.95], [0.001, 0.001, 0.001, 0.0, 0.001, 0.001], [12, 14, 12, 13, 12, 12]],
      ["sup_ridgeline", [0.99, 0.98, 0.99, 1.0, 0.99, 0.98], [0.0, 0.001, 0.0, 0.0, 0.001, 0.0], [4, 4, 5, 4, 3, 4]],
      ["sup_alder", [0.97, 0.96, 0.98, 0.97, 0.96, 0.97], [0.002, 0.002, 0.001, 0.002, 0.002, 0.001], [8, 9, 8, 7, 8, 8]],
      ["sup_brightwater", [0.9, 0.92, 0.91, 0.93, 0.92, 0.94], [0.002, 0.001, 0.002, 0.001, 0.001, 0.001], [10, 9, 11, 9, 8, 9]],
      ["sup_marlow", [0.95, 0.96, 0.95, 0.97, 0.96, 0.96], [0.004, 0.003, 0.003, 0.002, 0.003, 0.002], [6, 6, 5, 6, 5, 6]],
    ];

    // ---- Relationship history -----------------------------------------------------
    const rel = (sid: string, kind: string, title: string, detail: string, d: number, actor = "system", entityType: string | null = null, entityId: string | null = null) =>
      ins("relationship_events", { id: `rel_${sid.slice(4)}_${kind}_${Math.abs(d)}_${title.length}`, org_id: O, supplier_id: sid, kind, title, detail, entity_type: entityType, entity_id: entityId, actor, occurred_at: at(d) });
    await rel("sup_northgate", "quotation", "Quotation received for SE-301", "$11.80 per unit, Net 30, 18-day lead time.", -33, "Sourcing Agent", "sourcing_event", "evt_vh220");
    await rel("sup_northgate", "negotiation", "Counteroffer sent at $10.40", "Approved by Test Manager (Assisted mode).", -27, "Negotiation Agent", "negotiation", "neg_northgate");
    await rel("sup_northgate", "negotiation", "Supplier revised to $11.45", "", -20, "Supplier", "negotiation", "neg_northgate");
    await rel("sup_northgate", "negotiation", "Counteroffer sent at $10.85", "Approved by Test Manager.", -15, "Negotiation Agent", "negotiation", "neg_northgate");
    await rel("sup_northgate", "negotiation", "Supplier offered $11.20 with exclusivity and auto-renewal", "Escalated: terms outside policy.", -1, "Compliance & Policy Agent", "negotiation", "neg_northgate");
    await rel("sup_northgate", "contract", "Draft agreement C-202 received", "Contains exclusivity (§4) and automatic renewal (§5).", -1, "Contract Intelligence Agent", "contract", "ctr_northgate_draft");
    await rel("sup_kestrel", "delivery_issue", "PO deliveries late 3 periods running", "On-time delivery fell from 96% to 79% over six months.", -12, "Supplier Relationship Agent");
    await rel("sup_kestrel", "quality", "Quality complaint: NK-40 kit short-packed", "Maintenance reported 3 kits missing 2 sizes. Supplier credited 140 kits.", -40, "Test Buyer");
    await rel("sup_kestrel", "note", "Call with account manager", "Kestrel cited a moulding press outage; recovery plan promised by end of month.", -8, "Test Manager");
    await rel("sup_vossberg", "pattern", "Quarter-end pricing pattern detected", "Prices at quarter-end orders averaged 4.0% below mid-quarter orders across the last seven POs.", -19, "Supplier Relationship Agent");
    await rel("sup_vossberg", "negotiation", "Delegated counter sent at $3.20", "Within delegated limits (max $3.35).", -2, "Negotiation Agent", "negotiation", "neg_vossberg");
    await rel("sup_ridgeline", "price_change", "Price increased to $4.85/kg", "Up 12.8% from $4.30 over twelve months.", -30, "Opportunity Detection Agent");
    await rel("sup_halvorsen", "contract", "Renewal notice window opens", "C-201 renews automatically unless notice is given 60 days before expiry.", -3, "Contract Intelligence Agent", "contract", "ctr_halvorsen");
    await rel("sup_halvorsen", "price_change", "Price increased to $12.00", "Raised from $11.70 under §4 price adjustment clause.", -180, "Opportunity Detection Agent");
    await rel("sup_cobalt", "discovery", "Discovered as a candidate for M12 sensors", "Profile assembled from supplier-provided and AI-estimated data; not yet verified.", -5, "Supplier Research Agent");
    await rel("sup_pacifica", "risk", "Advance payment and 55-day lead time", "Quotation requires payment in advance; ISO 9001 certificate expired per supplier-provided copy.", -29, "Compliance & Policy Agent");
    await rel("sup_alder", "note", "Prefers monthly scheduled orders", "Account manager offered to waive freight on scheduled monthly releases (verbal, unconfirmed).", -22, "Test Buyer");

    // ---- Opportunities (computed from the data above) -------------------------------
    const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
    const detected = detectOpportunities({
      orders: orders.map((o) => ({ id: String(o.id), poNumber: String(o.po_number), supplierId: String(o.supplier_id), supplierName: supplierName.get(String(o.supplier_id))!, item: String(o.item), category: String(o.category), department: String(o.department), quantity: Number(o.quantity), unitPrice: Number(o.unit_price), shipping: Number(o.shipping), orderedOn: String(o.ordered_on) })),
      quotes: quotes.filter((q) => q[3] != null && q[2] !== "sup_pacifica").map((q) => ({ supplierId: q[2], supplierName: supplierName.get(q[2])!, item: products.find((p) => p[0] === q[2] && q[1] === "evt_vh220" && p[1].startsWith("Precision"))?.[1] ?? "", unitPrice: q[3]!, receivedAt: at(q[13]) })).filter((q) => q.item),
      contracts: contracts.filter((c) => c.status === "active").map((c) => ({ id: c.id, title: c.title, supplierId: c.sid, supplierName: supplierName.get(c.sid)!, endDate: day(c.end), autoRenewal: /automatically renew/i.test(c.text) && !/not automatically renew/i.test(c.text), renewalNoticeDays: c.id === "ctr_halvorsen" ? 60 : null, value: c.value })),
      performance: perf.flatMap(([sid, ot, dr]) => ot.map((v, i) => ({ supplierId: sid, supplierName: supplierName.get(sid)!, period: `p${i}`, onTimeRate: v, defectRate: dr[i] }))),
      now,
    });
    await Promise.all(seqMap(detected, (o, i) =>
      ins("opportunities", {
        id: `opp_${i + 1}`, org_id: O, detection_key: o.detectionKey, kind: o.kind, title: o.title, description: o.description, supplier_id: o.supplierId,
        evidence: json.str(o.evidence), baseline: o.baseline, alternative: o.alternative, estimated_annual_savings: o.estimatedAnnualSavings, methodology: o.methodology,
        confidence: o.confidence, risks: o.risks, recommended_action: o.recommendedAction, approval_required: o.approvalRequired,
        status: o.kind === "price_increase" && o.supplierId === "sup_ridgeline" ? "reviewing" : "new", realized_savings: null, detected_at: at(-3 + (i % 3)),
      }),
    ));

    // ---- Approvals ----------------------------------------------------------------
    const appr = (row: Row) => ins("approvals", { status: "pending", payload: "{}", org_id: O, ...row });
    await appr({ id: "apr_northgate_terms", kind: "policy_exception", entity_type: "negotiation", entity_id: "neg_northgate", title: "Northgate offer includes prohibited terms", summary: "$11.20/unit is within authority ($11.25 max), but the offer requires exclusivity and automatic renewal, both prohibited by policy. Decide whether to reject the terms and counter, or grant an exception.", amount: 1344000, required_permission: "commitments.approve", requested_by: "Compliance & Policy Agent", created_at: at(-1) });
    await appr({ id: "apr_ridgeline_send", kind: "send_message", entity_type: "negotiation", entity_id: "neg_ridgeline", title: "Send counteroffer to Ridgeline Steel at $4.35/kg", summary: "Copilot draft referencing competing quotes. Within limits: target $4.40, max $4.65.", amount: 174000, required_permission: "communications.send", requested_by: "Negotiation Agent", payload: json.str({ messageId: "msg_rl_draft", price: 4.35 }), created_at: at(-1) });
    await appr({ id: "apr_marlow_exec", kind: "contract_execution", entity_type: "contract", entity_id: "ctr_marlow", title: "Execute finishing services agreement with Marlow Coatings", summary: "12 months, $84,000, Net 30, no automatic renewal. Clause review found no policy violations.", amount: 84000, required_permission: "contracts.execute", requested_by: "Test Manager", created_at: at(-2) });
    await appr({ id: "apr_kestrel_po", kind: "purchase_order", entity_type: "purchase_request", entity_id: "pr_orings", title: "Bridge order: 9,000 NK-40 kits from Tamsin", summary: "Short-term cover while Kestrel recovers delivery performance. $4,230 at $0.47/kit.", amount: 4230, required_permission: "commitments.approve", requested_by: "Test Buyer", payload: json.str({ supplierId: "sup_tamsin", quantity: 9000, unitPrice: 0.47, item: "Nitrile O-ring kit NK-40" }), created_at: at(-3) });
    await ins("approvals", { id: "apr_coating_award", org_id: O, kind: "award", entity_type: "purchase_request", entity_id: "pr_coating", title: "Award powder coating to Marlow Coatings", summary: "Best-ranked of three proposals.", amount: 84000, required_permission: "commitments.approve", requested_by: "Sourcing Agent", status: "approved", decided_by: "usr_manager", decided_at: at(-20), decision_note: "Approved — strong delivery record.", payload: "{}", created_at: at(-22) });

    // ---- Agent runs, audit trail, notifications -----------------------------------
    const run = async (id: string, command: string, intent: string, summary: string, link: string, d: number, tasks: [string, string, string][]) => {
      await ins("agent_runs", { id, org_id: O, command, intent, status: "completed", summary, provider: "deterministic", result_link: link, started_by: "usr_buyer", created_at: at(d), finished_at: at(d) });
      await Promise.all(seqMap(tasks, ([agent, title, output], i) => ins("agent_tasks", { id: `${id}_t${i}`, org_id: O, run_id: id, position: i, agent, title, status: "completed", output, created_at: at(d) })));
    };
    await run("run_sensors", "Find three qualified suppliers for M12 proximity sensors", "find_suppliers", "Shortlisted Cobalt Motion Controls and Brightwater Electrical; one more candidate needed.", "/app/discovery?category=Sensors%20%26%20controls", -5, [
      ["Procurement Orchestrator", "Planned supplier discovery workflow", "3 steps"],
      ["Supplier Research Agent", "Searched supplier records and catalog for Sensors & controls", "2 matches; Cobalt added as prospect with AI-estimated data"],
      ["Compliance & Policy Agent", "Checked required certifications (ISO 9001)", "Brightwater verified; Cobalt unconfirmed"],
    ]);
    await run("run_compare_vh", "Compare the VH-220 proposals", "compare_proposals", "Northgate ranks first; Pacifica cheapest unit price but requires advance payment and lacks verified certification.", "/app/comparisons/evt_vh220", -28, [
      ["Procurement Orchestrator", "Planned comparison workflow", "2 steps"],
      ["Proposal Analysis Agent", "Normalized 4 quotations to landed cost", "Orrin missing taxes; ranked 3 of 4"],
    ]);
    await run("run_opps", "Identify purchasing opportunities across our supplier base", "identify_opportunities", `${detected.length} opportunities detected from purchase orders, quotes, contracts and performance records.`, "/app/opportunities", -3, [
      ["Opportunity Detection Agent", "Analyzed 12 months of purchase orders", `${orders.length} orders`],
      ["Contract Intelligence Agent", "Checked renewals within 120 days", "2 contracts"],
      ["Supplier Relationship Agent", "Checked performance trends", "Kestrel declining"],
    ]);

    const audit = (id: string, actorType: string, actorId: string, label: string, action: string, et: string | null, eid: string | null, authz: string, result: string, d: number, detail: object = {}) =>
      ins("audit_events", { id, org_id: O, actor_type: actorType, actor_id: actorId, actor_label: label, action, entity_type: et, entity_id: eid, authorization_basis: authz, result, detail: json.str(detail), created_at: at(d) });
    await audit("aud_1", "user", "usr_manager", "Test Manager", "negotiation.mode_authorized", "negotiation", "neg_northgate", "permission:negotiations.delegate", "success", -30, { mode: "assisted" });
    await audit("aud_2", "agent", "negotiation", "Negotiation Agent", "negotiation.counter_proposed", "negotiation", "neg_northgate", "policy:allowed; approval required (assisted)", "pending_approval", -27, { price: 10.4 });
    await audit("aud_3", "user", "usr_manager", "Test Manager", "approval.approved", "negotiation", "neg_northgate", "permission:communications.send", "success", -27, { price: 10.4 });
    await audit("aud_4", "agent", "negotiation", "Negotiation Agent", "message.sent", "negotiation", "neg_northgate", "approval:granted", "success (sandbox)", -27, { channel: "email" });
    await audit("aud_5", "agent", "negotiation", "Negotiation Agent", "message.sent", "negotiation", "neg_northgate", "approval:granted", "success (sandbox)", -15, { price: 10.85 });
    await audit("aud_6", "agent", "compliance", "Compliance & Policy Agent", "negotiation.escalated", "negotiation", "neg_northgate", "policy engine", "escalated", -1, { violations: ["prohibited_exclusivity", "prohibited_auto_renewal"] });
    await audit("aud_7", "agent", "negotiation", "Negotiation Agent", "message.sent", "negotiation", "neg_vossberg", "policy:delegated within limits (authorized by Test Manager)", "success (sandbox)", -2, { price: 3.2 });
    await audit("aud_8", "agent", "opportunity", "Opportunity Detection Agent", "opportunities.detected", null, null, "level 1 research", "success", -3, { count: detected.length });
    await audit("aud_9", "user", "usr_admin", "Test Admin", "policy.updated", "policy", O, "permission:policies.manage", "success", -30, { field: "prohibited_clauses" });

    const note = (id: string, severity: string, title: string, body: string, link: string, d: number, read = false) =>
      ins("notifications", { id, org_id: O, user_id: null, severity, title, body, link, read_at: read ? at(d) : null, created_at: at(d) });
    await note("ntf_1", "warning", "Northgate negotiation escalated", "Offer of $11.20 requires exclusivity and automatic renewal.", "/app/negotiations/neg_northgate", -1);
    await note("ntf_2", "warning", "Kestrel on-time delivery down to 79%", "Three consecutive periods of decline.", "/app/suppliers/sup_kestrel", -2);
    await note("ntf_3", "info", "Halvorsen renewal notice deadline approaching", "C-201 renews automatically unless notice is given 60 days before expiry.", "/app/contracts/ctr_halvorsen", -3);
    await note("ntf_4", "info", "Counteroffer awaiting your approval", "Ridgeline Steel — $4.35/kg.", "/app/approvals", -1);
    await note("ntf_5", "success", "Delegated counter sent to Vossberg", "$3.20 per unit, within delegated limits.", "/app/negotiations/neg_vossberg", -2, true);


    // Continue reference numbering after the fixture's records.
    for (const [name, table, col] of [["PR", "purchase_requests", "reference"], ["SE", "sourcing_events", "reference"], ["N", "negotiations", "reference"], ["C", "contracts", "reference"], ["PO", "purchase_orders", "po_number"]]) {
      await db.run(`INSERT INTO org_sequences (org_id, name, value) SELECT org_id, '${name}', max(split_part(${col}, '-', 2)::int) FROM ${table} GROUP BY org_id ON CONFLICT DO NOTHING`);
    }
  });
}
