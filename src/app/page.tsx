import Link from "next/link";
import "@/styles/app.css";
import "@/styles/site.css";
import { Badge, StatusBadge, Provenance, Icon } from "@/components/ui";
import { PriceCorridor, type CorridorPoint } from "@/components/client/charts";
import { SiteNav } from "@/components/client/site-nav";
import { SiteFooter } from "@/components/site-footer";

export const metadata = {
  title: { absolute: "Margin — AI commercial operations" },
  description: "Margin discovers suppliers, negotiates better agreements and manages your business relationships, with a person approving every commitment.",
};

// Illustrative example for the product preview. Not customer data.
const NORTHGATE: CorridorPoint[] = [
  { round: 1, party: "supplier", price: 11.8 },
  { round: 1, party: "us", price: 10.4 },
  { round: 2, party: "supplier", price: 11.45 },
  { round: 2, party: "us", price: 10.85 },
  { round: 3, party: "supplier", price: 11.2, label: "Exclusivity, auto-renewal" },
];

// Illustrative scoring example for the product preview. Not customer data.
const ORRIN: [string, number | null, string | null][] = [
  ["Price", 80, "verified"],
  ["Quality", 78, "verified"],
  ["Delivery", 82, "verified"],
  ["Financial health", null, null],
  ["Compliance", 75, "verified"],
  ["Responsiveness", 74, "verified"],
  ["Location", 70, "ai_estimate"],
];

export default function Home() {
  return (
    <div className="site">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <SiteNav />
      <main id="main">
        {/* 1. Hero */}
        <section className="hero">
          <div className="site-wrap">
            <div className="hero-top">
              <h1>Your procurement department. Always working.</h1>
              <div>
                <p className="hero-copy">Meet the AI commercial operations platform that discovers suppliers, negotiates better agreements, and manages your business relationships.</p>
                <div className="hero-ctas">
                  <Link className="btn btn-primary btn-lg" href="/signup">
                    Create your workspace
                  </Link>
                  <a className="btn btn-lg" href="#how-it-works">
                    See How It Works
                  </a>
                </div>
              </div>
            </div>

            <div className="preview" role="region" aria-label="Illustrative product preview with example data">
              <div className="preview-bar">
                <span className="preview-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>Negotiation NEG-101 with Northgate Precision Components</span>
                <span className="site-hide-sm" style={{ marginLeft: "auto" }}>
                  Illustrative example
                </span>
              </div>
              <div className="preview-grid">
                <div className="preview-main">
                  <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
                    <div>
                      <div className="preview-label">Latest supplier offer for valve housing VH-220</div>
                      <div className="preview-big">$11.20</div>
                    </div>
                    <StatusBadge status="escalated" />
                  </div>
                  <div className="mt-3">
                    <PriceCorridor points={NORTHGATE} target={10.5} max={11.25} baseline={12} title="Northgate offers against our target and walk-away price" />
                  </div>
                  <div className="notice mt-3" data-tone="warn" role="note">
                    <div>
                      <div className="notice-title">Waiting for a person</div>
                      Northgate tied $11.20 to exclusivity and automatic renewal. Both are prohibited by policy, so the negotiation agent stopped and escalated to the procurement manager.
                    </div>
                  </div>
                </div>
                <div className="preview-side">
                  <div>
                    <div className="preview-label">Annual savings at $11.20</div>
                    <div className="preview-big">$96,000</div>
                    <div className="xs ink2">Against the $12.00 incumbent price, 10,000 units a month for 12 months</div>
                  </div>
                  <div>
                    <div className="row-between">
                      <span className="preview-label">Approval waiting</span>
                      <Badge tone="copper">Purchase order</Badge>
                    </div>
                    <div className="strong mt-1">Bridge order of 9,000 O-ring kits</div>
                    <div className="xs ink2">$4,230 from Tamsin Industrial Supply, requested by a buyer</div>
                  </div>
                  <div>
                    <div className="row-between">
                      <span className="preview-label">Supplier performance</span>
                      <Badge tone="warn">Declining</Badge>
                    </div>
                    <div className="strong mt-1">Kestrel Polymer Works on time 79%</div>
                    <div className="xs ink2">Down from 96% six months ago, three periods of decline</div>
                  </div>
                  <div style={{ borderBottom: 0 }}>
                    <div className="row-between">
                      <span className="preview-label">Opportunity</span>
                      <Badge tone="info">New</Badge>
                    </div>
                    <div className="strong mt-1">Steel price up 12.8% in a year</div>
                    <div className="xs ink2">Ridgeline Steel Service moved from $4.30 to $4.85 per kg. Worth a market check.</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Problem */}
        <section className="sec sec-first" id="product">
          <div className="site-wrap">
            <p className="sec-kicker">The problem</p>
            <h2 style={{ maxWidth: "20ch" }}>Most purchasing money is spent without anyone looking twice.</h2>
            <div className="problems">
              <div>
                <h3>Renewals happen by default</h3>
                <p className="ink2">Contracts roll over on old terms because nobody had time to re-quote. Price adjustment clauses get applied and never questioned.</p>
              </div>
              <div>
                <h3>Suppliers drift</h3>
                <p className="ink2">Late deliveries and slower replies build up slowly. By the time someone notices, the line is already waiting on parts.</p>
              </div>
              <div>
                <h3>Negotiation is rationed</h3>
                <p className="ink2">A buyer can properly negotiate a handful of agreements a quarter. The long tail of spend is accepted at list price.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Engine */}
        <section className="sec">
          <div className="site-wrap sec-grid">
            <div>
              <p className="sec-kicker">The commercial intelligence engine</p>
              <h2>Specialist agents, one rulebook, and a person at the gate.</h2>
              <p className="sec-lede">Each agent does one job. All of them read the same company policies, and none of them can change those policies or approve their own work.</p>
            </div>
            <dl className="engine">
              <div className="engine-row">
                <dt>You ask</dt>
                <dd>“Find alternatives to Halvorsen for the VH-220 housing and get quotes.”</dd>
              </div>
              <div className="engine-row">
                <dt>Agents work</dt>
                <dd>
                  <div className="agents">
                    <span>Supplier discovery</span>
                    <span>Sourcing</span>
                    <span>Negotiation</span>
                    <span>Contract review</span>
                    <span>Supplier relationship</span>
                    <span>Opportunity detection</span>
                  </div>
                </dd>
              </div>
              <div className="engine-row">
                <dt>Policy checks</dt>
                <dd>Price limits, prohibited terms, spend authority, payment safety and duplicate detection run on every action.</dd>
              </div>
              <div className="engine-row" data-gate="true">
                <dt>A person decides</dt>
                <dd>Commitments, awards, contract signatures and payment changes wait for someone with the authority to approve them.</dd>
              </div>
              <div className="engine-row">
                <dt>Everything is recorded</dt>
                <dd>Each step lands in the audit log with who or what did it, under which policy, and what the outcome was.</dd>
              </div>
            </dl>
          </div>
        </section>

        {/* 4. Supplier discovery */}
        <section className="sec">
          <div className="site-wrap sec-grid">
            <div>
              <p className="sec-kicker">Supplier discovery</p>
              <h2>Find suppliers, and know where every fact came from.</h2>
              <p className="sec-lede">Margin scores suppliers on price, quality, delivery, financial health, compliance, responsiveness and location. Where a fact is missing, it says so instead of guessing.</p>
              <ul className="sec-points">
                <li>Each score shows its coverage, so a high score built on two facts is easy to spot.</li>
                <li>Facts are labelled as verified, supplier-provided, third-party, AI estimate or not available.</li>
                <li>Shortlist, compare side by side and invite to a sourcing event in one place.</li>
              </ul>
            </div>
            <div className="frag">
              <div className="frag-head">
                <span>Orrin Metalworks, scoring facts</span>
                <span>Fictional demo data</span>
              </div>
              <table className="table">
                <caption className="sr-only">Scoring facts for Orrin Metalworks</caption>
                <thead>
                  <tr>
                    <th>Factor</th>
                    <th className="r">Score</th>
                    <th className="r">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {ORRIN.map(([f, v, p]) => (
                    <tr key={f}>
                      <td>{f}</td>
                      <td className="r tnum">{v ?? "—"}</td>
                      <td className="r">
                        <Provenance p={p} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* 5. Sourcing and comparison */}
        <section className="sec" id="how-it-works">
          <div className="site-wrap sec-grid">
            <div>
              <p className="sec-kicker">How it works</p>
              <h2>From a purchase request to a signed agreement.</h2>
              <p className="sec-lede">The same path every time, with the decisions that matter left to the people accountable for them.</p>
            </div>
            <ol className="flow">
              <li>
                <strong>Request.</strong> <span className="ink2">Someone describes what they need. Margin checks for duplicates and routes it.</span>
              </li>
              <li>
                <strong>Source.</strong> <span className="ink2">Agents shortlist suppliers, draft the RFQ and collect quotes into one comparison.</span>
              </li>
              <li>
                <strong>Compare.</strong> <span className="ink2">Quotes are normalised for price, lead time, minimum order and terms, then scored with your weights.</span>
              </li>
              <li>
                <strong>Negotiate.</strong> <span className="ink2">The negotiation agent counters inside your target and walk-away price, and escalates anything outside policy.</span>
              </li>
              <li>
                <strong>Approve.</strong> <span className="ink2">The award goes to the person whose approval limit covers it.</span>
              </li>
              <li>
                <strong>Contract and monitor.</strong> <span className="ink2">Terms are reviewed clause by clause and the supplier is tracked from the first delivery.</span>
              </li>
            </ol>
          </div>
        </section>

        {/* 6. Autonomous negotiation, 10. Security and oversight */}
        <section className="sec sec-dark" id="security">
          <div className="site-wrap">
            <p className="sec-kicker">Negotiation and oversight</p>
            <h2 style={{ maxWidth: "22ch" }}>You choose how much authority Margin has. It never takes more.</h2>
            <p className="sec-lede">An administrator sets the workspace’s authority level. Agents cannot raise it, and nothing a supplier writes can raise it either.</p>
            <div className="ladder mt-6">
              <div>
                <span className="xs ink2">Level 1</span>
                <h3>Research</h3>
                <p className="small ink2">Researches suppliers and analyses information. Sends nothing.</p>
              </div>
              <div>
                <span className="xs ink2">Level 2</span>
                <h3>Communicate</h3>
                <p className="small ink2">Prepares supplier messages. Each one is sent only after a person approves the draft.</p>
              </div>
              <div>
                <span className="xs ink2">Level 3</span>
                <h3>Negotiate</h3>
                <p className="small ink2">Counters inside signed-off limits on negotiations set to delegated mode. Escalates anything else.</p>
              </div>
              <div data-human="true">
                <span className="xs ink2">Level 4</span>
                <h3>Commit</h3>
                <p className="small ink2">Never granted to the AI. Acceptances, awards, signatures and payment changes need a person.</p>
              </div>
            </div>

            <div className="controls">
              <div>
                <h3>Supplier documents cannot give orders</h3>
                <p className="small ink2">Text in a quote or contract that tries to change policy or grant permissions is flagged and ignored.</p>
              </div>
              <div>
                <h3>Payment changes are held</h3>
                <p className="small ink2">New bank details stay unverified until someone confirms them through a known contact.</p>
              </div>
              <div>
                <h3>Duplicate orders are blocked</h3>
                <p className="small ink2">A matching request or purchase order is stopped before it reaches a supplier.</p>
              </div>
              <div>
                <h3>Each company is sealed off</h3>
                <p className="small ink2">Every query is scoped to one organization, and roles decide who can see and approve what.</p>
              </div>
              <div>
                <h3>One switch stops everything</h3>
                <p className="small ink2">An administrator can halt all agent activity at once. Nothing resumes until they say so.</p>
              </div>
              <div>
                <h3>A complete audit trail</h3>
                <p className="small ink2">Every agent action and human decision is logged with its policy basis and result.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Contract intelligence */}
        <section className="sec">
          <div className="site-wrap sec-grid">
            <div>
              <p className="sec-kicker">Contract intelligence</p>
              <h2>Read every clause before it becomes a problem.</h2>
              <p className="sec-lede">Upload an agreement and Margin pulls out the key terms, flags clauses that differ from your policy and proposes alternative wording for a person to accept or reject.</p>
              <ul className="sec-points">
                <li>Renewal deadlines and notice periods surface well before they pass.</li>
                <li>Auto-renewal, exclusivity and liability caps are checked against policy.</li>
                <li>Signature is always a human step.</li>
              </ul>
            </div>
            <div className="frag">
              <div className="frag-head">
                <span>Clause flagged for review</span>
                <Badge tone="warn">Outside policy</Badge>
              </div>
              <div className="frag-body">
                <div className="clause">
                  <div className="clause-ref xs ink2">Term and renewal</div>
                  <p className="clause-orig small">This Agreement shall renew automatically for successive twelve-month terms unless terminated by written notice 90 days prior to expiry.</p>
                  <p className="clause-rev small">
                    <strong>Suggested:</strong> renewal only by written agreement of both parties, with 60 days’ notice.
                  </p>
                </div>
                <p className="xs ink2 mt-2">Example wording for illustration.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 8. Relationship monitoring, 9. Opportunity discovery */}
        <section className="sec">
          <div className="site-wrap sec-grid">
            <div>
              <p className="sec-kicker">Relationships and opportunities</p>
              <h2>Notice the drift, and the money left on the table.</h2>
              <p className="sec-lede">Margin watches delivery, quality and response times for every supplier, and scans orders, quotes and contracts for savings you can act on.</p>
            </div>
            <ul className="sec-points" style={{ marginTop: 0 }}>
              <li>
                <strong>Performance trends.</strong> <span className="ink2">Three periods of decline raise a warning before a stock-out does.</span>
              </li>
              <li>
                <strong>Price creep.</strong> <span className="ink2">Increases applied under adjustment clauses are measured against what you used to pay.</span>
              </li>
              <li>
                <strong>Consolidation.</strong> <span className="ink2">The same item bought by several departments is grouped for one negotiation.</span>
              </li>
              <li>
                <strong>Every estimate shows its working.</strong> <span className="ink2">Savings are calculated from your own orders and quotes, never from invented market prices.</span>
              </li>
            </ul>
          </div>
        </section>

        {/* 11. Industry use cases */}
        <section className="sec" id="solutions">
          <div className="site-wrap">
            <p className="sec-kicker">Where it fits</p>
            <h2 style={{ maxWidth: "20ch" }}>Built for companies that buy what they make with.</h2>
            <div className="cases mt-6">
              <div>
                <h3>Manufacturing</h3>
                <p className="ink2">Machined parts, castings, seals and raw material, with drawings and tolerances carried through to the RFQ.</p>
              </div>
              <div>
                <h3>Food and beverage</h3>
                <p className="ink2">Ingredients and packaging with certification tracking, so a lapsed food-safety certificate is caught before an order.</p>
              </div>
              <div>
                <h3>Distribution</h3>
                <p className="ink2">Large catalogues of indirect spend where most lines never get negotiated by hand.</p>
              </div>
              <div>
                <h3>Construction and facilities</h3>
                <p className="ink2">Steel, electrical and service contracts with price adjustment clauses that need watching.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section className="sec" id="pricing">
          <div className="site-wrap">
            <p className="sec-kicker">Pricing</p>
            <h2>Priced on the spend Margin manages.</h2>
            <p className="sec-lede">Plans are agreed with each customer. These outlines show what each one includes. Creating a workspace is free while you set it up.</p>
            <div className="plans mt-6">
              <div>
                <h3>Pilot</h3>
                <ul>
                  <li>One category of spend</li>
                  <li>Research and assisted negotiation</li>
                  <li>Contract review</li>
                </ul>
                <Link className="btn" href="/signup">
                  Create a workspace
                </Link>
              </div>
              <div>
                <h3>Team</h3>
                <ul>
                  <li>All categories</li>
                  <li>Delegated negotiation inside policy</li>
                  <li>Supplier monitoring and opportunities</li>
                </ul>
                <Link className="btn btn-primary" href="/signup">
                  Create a workspace
                </Link>
              </div>
              <div>
                <h3>Enterprise</h3>
                <ul>
                  <li>Multiple business units</li>
                  <li>ERP and email connectors, as they become available</li>
                  <li>Custom roles and approval chains</li>
                </ul>
                <Link className="btn" href="/signup">
                  Create a workspace
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 12. Final CTA */}
        <section className="cta">
          <div className="site-wrap">
            <h2>Put your next purchase through Margin.</h2>
            <p className="sec-lede">Sign in with Google, set your approval limits, add a supplier and raise your first request. Nothing is committed without a person approving it.</p>
            <div className="hero-ctas">
              <Link className="btn btn-primary btn-lg" href="/signup">
                Create your workspace
              </Link>
              <Link className="btn btn-lg" href="/login">
                Sign in
              </Link>
            </div>
            <p className="xs ink2 mt-4" style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <Icon name="info" size={14} /> Joining a colleague&apos;s workspace? Use the invitation link they sent you.
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
