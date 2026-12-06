import Link from "next/link";
import "@/styles/app.css";
import "@/styles/site.css";
import { Badge, StatusBadge, Provenance, Icon } from "@/components/ui";
import { PriceCorridor, type CorridorPoint } from "@/components/client/charts";
import { SiteNav } from "@/components/client/site-nav";
import { SiteFooter } from "@/components/site-footer";

export const metadata = {
  title: { absolute: "Margin: AI commercial operations" },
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

const LEVELS = [
  { n: 1, name: "Research", line: "Researches suppliers and analyses information. Sends nothing." },
  { n: 2, name: "Communicate", line: "Prepares supplier messages. Each is sent only after a person approves the draft." },
  { n: 3, name: "Negotiate", line: "Counters inside signed-off limits on delegated negotiations. Escalates anything else." },
  { n: 4, name: "Commit", line: "Never granted to the AI. Acceptances, awards, signatures and payment changes need a person." },
];

const CONTROLS = [
  ["Supplier documents cannot give orders", "Text in a quote or contract that tries to change policy is flagged and ignored."],
  ["Payment changes are held", "New bank details stay unverified until confirmed through a known contact."],
  ["Duplicate orders are blocked", "A matching request or purchase order is stopped before it reaches a supplier."],
  ["Each company is sealed off", "Every query is scoped to one organization; roles decide who sees and approves what."],
  ["One switch stops everything", "An administrator can halt all agent activity at once. Nothing resumes until they say so."],
  ["A complete audit trail", "Every agent action and human decision is logged with its policy basis."],
] as const;

const STAGES = [
  ["Request", "Someone describes what they need. Margin checks for duplicates and routes it."],
  ["Source", "Agents shortlist suppliers, draft the RFQ and collect quotes into one comparison."],
  ["Compare", "Quotes are normalised for price, lead time, minimum order and terms, then scored with your weights."],
  ["Negotiate", "The negotiation agent counters inside your target and walk-away price, and escalates anything outside policy."],
  ["Approve", "The award goes to the person whose approval limit covers it."],
  ["Contract and monitor", "Terms are reviewed clause by clause and the supplier is tracked from the first delivery."],
] as const;

const CASES = [
  ["Manufacturing", "Machined parts, castings, seals and raw material, with drawings and tolerances carried through to the RFQ."],
  ["Food and beverage", "Ingredients and packaging with certification tracking, so a lapsed food-safety certificate is caught before an order."],
  ["Distribution", "Large catalogues of indirect spend where most lines never get negotiated by hand."],
  ["Construction and facilities", "Steel, electrical and service contracts with price adjustment clauses that need watching."],
] as const;

const PLANS = [
  { name: "Pilot", items: ["One category of spend", "Research and assisted negotiation", "Contract review"], primary: false },
  { name: "Team", items: ["All categories", "Delegated negotiation inside policy", "Supplier monitoring and opportunities"], primary: true },
  { name: "Enterprise", items: ["Multiple business units", "ERP and email connectors, as they become available", "Custom roles and approval chains"], primary: false },
];

export default function Home() {
  return (
    <div className="site">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <SiteNav />
      <main id="main">
        {/* Hero: the negotiation that stops and waits for a person */}
        <section className="hero">
          <div className="site-wrap hero-grid">
            <div className="hero-text">
              <h1>Your procurement department. Always working.</h1>
              <p className="hero-copy">It finds suppliers and negotiates terms; a person approves every commitment.</p>
              <div className="hero-ctas">
                <Link className="btn btn-primary btn-lg" href="/signup">
                  Create your workspace
                </Link>
                <a className="btn btn-lg" href="#how-it-works">
                  See how it works
                </a>
              </div>
            </div>

            <figure className="hero-figure">
              <div className="preview" role="region" aria-label="Illustrative product preview with example data">
                <div className="preview-head">
                  <span className="preview-title">Negotiation NEG-101 with Northgate Precision Components</span>
                  <StatusBadge status="escalated" />
                </div>
                <div className="preview-figures">
                  <div>
                    <div className="preview-label">Latest supplier offer for valve housing VH‑220</div>
                    <div className="preview-big">$11.20</div>
                  </div>
                  <div>
                    <div className="preview-label">Annual savings at $11.20</div>
                    <div className="preview-big">$96,000</div>
                    <div className="preview-note">Against the $12.00 incumbent price, 10,000 units a month for 12 months</div>
                  </div>
                </div>
                <div className="preview-chart" tabIndex={0} role="region" aria-label="Northgate offers chart, scrolls sideways on small screens">
                  <PriceCorridor points={NORTHGATE} target={10.5} max={11.25} baseline={12} title="Northgate offers against our target and walk-away price" />
                </div>
                <div className="preview-gate" role="note">
                  <Icon name="info" size={16} />
                  <div>
                    <div className="preview-gate-title">Waiting for a person</div>
                    Northgate tied $11.20 to exclusivity and automatic renewal. Both are prohibited by policy, so the negotiation agent stopped and escalated to the procurement manager.
                  </div>
                </div>
              </div>
              <figcaption className="caption">Illustrative example. Companies and figures in the previews on this site are not customer data.</figcaption>
            </figure>
          </div>
        </section>

        {/* The problem: a statement over three ruled columns */}
        <section className="sec" id="product">
          <div className="site-wrap">
            <h2 className="statement">Most purchasing money is spent without anyone looking twice.</h2>
            <div className="problems">
              <div>
                <h3>Renewals happen by default</h3>
                <p>Contracts roll over on old terms because nobody had time to re-quote. Price adjustment clauses get applied and never questioned.</p>
              </div>
              <div>
                <h3>Suppliers drift</h3>
                <p>Late deliveries and slower replies build up slowly. By the time someone notices, the line is already waiting on parts.</p>
              </div>
              <div>
                <h3>Negotiation is rationed</h3>
                <p>A buyer can properly negotiate a handful of agreements a quarter. The long tail of spend is accepted at list price.</p>
              </div>
            </div>
          </div>
        </section>

        {/* The product at work: one bento of real interface pieces */}
        <section className="sec">
          <div className="site-wrap">
            <div className="head-split">
              <h2>Specialist agents, one rulebook, and a person at the gate.</h2>
              <p className="lead">Each agent does one job. All of them read the same company policies, and none of them can change those policies or approve their own work.</p>
            </div>

            <div className="bento">
              <article className="tile tile-engine">
                <h3>The commercial intelligence engine</h3>
                <dl className="engine">
                  <div className="engine-row">
                    <dt>You ask</dt>
                    <dd>“Find alternatives to Halvorsen for the VH-220 housing and get quotes.”</dd>
                  </div>
                  <div className="engine-row">
                    <dt>Agents work</dt>
                    <dd>
                      <ul className="agents" aria-label="Agents">
                        <li>Supplier discovery</li>
                        <li>Sourcing</li>
                        <li>Negotiation</li>
                        <li>Contract review</li>
                        <li>Supplier relationship</li>
                        <li>Opportunity detection</li>
                      </ul>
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
              </article>

              <article className="tile tile-discovery">
                <h3>Find suppliers, and know where every fact came from.</h3>
                <p className="tile-line">Margin scores suppliers on price, quality, delivery, financial health, compliance, responsiveness and location. Where a fact is missing, it says so instead of guessing.</p>
                <table className="table tile-table">
                  <caption className="sr-only">Scoring facts for Orrin Metalworks, fictional demo data</caption>
                  <thead>
                    <tr>
                      <th>Orrin Metalworks</th>
                      <th className="r">Score</th>
                      <th className="r">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ORRIN.map(([f, v, p]) => (
                      <tr key={f}>
                        <td>{f}</td>
                        <td className="r tnum">{v ?? ""}</td>
                        <td className="r">
                          <Provenance p={p} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="tile-points">
                  <li>Each score shows its coverage, so a high score built on two facts is easy to spot.</li>
                  <li>Facts are labelled as verified, supplier-provided, third-party, AI estimate or not available.</li>
                  <li>Shortlist, compare side by side and invite to a sourcing event in one place.</li>
                </ul>
              </article>

              <article className="tile tile-contract">
                <h3>Read every clause before it becomes a problem.</h3>
                <p className="tile-line">Upload an agreement and Margin pulls out the key terms, flags clauses that differ from your policy and proposes alternative wording for a person to accept or reject.</p>
                <div className="clause-sample">
                  <div className="row-between">
                    <span className="clause-ref">Term and renewal</span>
                    <Badge tone="warn">Outside policy</Badge>
                  </div>
                  <p className="clause-orig">This Agreement shall renew automatically for successive twelve-month terms unless terminated by written notice 90 days prior to expiry.</p>
                  <p className="clause-rev">
                    <strong>Suggested:</strong> renewal only by written agreement of both parties, with 60 days’ notice.
                  </p>
                </div>
                <ul className="tile-points">
                  <li>Renewal deadlines and notice periods surface well before they pass.</li>
                  <li>Auto-renewal, exclusivity and liability caps are checked against policy.</li>
                  <li>Signature is always a human step.</li>
                </ul>
              </article>

              <article className="tile tile-drift">
                <h3>Notice the drift, and the money left on the table.</h3>
                <p className="tile-line">Margin watches delivery, quality and response times for every supplier, and scans orders, quotes and contracts for savings you can act on.</p>
                <dl className="engine drift">
                  <div className="engine-row">
                    <dt>Performance trends</dt>
                    <dd>Three periods of decline raise a warning before a stock-out does.</dd>
                  </div>
                  <div className="engine-row">
                    <dt>Price creep</dt>
                    <dd>Increases applied under adjustment clauses are measured against what you used to pay.</dd>
                  </div>
                  <div className="engine-row">
                    <dt>Consolidation</dt>
                    <dd>The same item bought by several departments is grouped for one negotiation.</dd>
                  </div>
                  <div className="engine-row">
                    <dt>Every estimate shows its working</dt>
                    <dd>Savings are calculated from your own orders and quotes, never from invented market prices.</dd>
                  </div>
                </dl>
              </article>
              <article className="tile tile-signal">
                <div className="row-between">
                  <span className="tile-label">Supplier performance</span>
                  <Badge tone="warn">Declining</Badge>
                </div>
                <p className="tile-fact">Kestrel Polymer Works on time 79%</p>
                <p className="tile-line">Down from 96% six months ago. Three periods of decline raise a warning before a stock-out does.</p>
              </article>

              <article className="tile tile-signal">
                <div className="row-between">
                  <span className="tile-label">Opportunity</span>
                  <Badge tone="info">New</Badge>
                </div>
                <p className="tile-fact">Steel price up 12.8% in a year</p>
                <p className="tile-line">Ridgeline Steel Service moved from $4.30 to $4.85 per kg. Savings are calculated from your own orders and quotes.</p>
              </article>

              <article className="tile tile-signal">
                <div className="row-between">
                  <span className="tile-label">Approval waiting</span>
                  <Badge tone="copper">Purchase order</Badge>
                </div>
                <p className="tile-fact">Bridge order of 9,000 O‑ring kits</p>
                <p className="tile-line">$4,230 from Tamsin Industrial Supply, requested by a buyer. It waits for the person whose limit covers it.</p>
              </article>
            </div>
          </div>
        </section>

        {/* How it works: a real sequence, so a numbered list */}
        <section className="sec" id="how-it-works">
          <div className="site-wrap head-aside">
            <div className="head-aside-head">
              <h2>From a purchase request to a signed agreement.</h2>
              <p className="lead">The same path every time, with the decisions that matter left to the people accountable for them.</p>
            </div>
            <ol className="flow">
              {STAGES.map(([t, d]) => (
                <li key={t}>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Oversight: the authority ladder, with the top step held by a person */}
        <section className="sec sec-dark" id="security">
          <div className="site-wrap">
            <div className="head-split">
              <h2>You choose how much authority Margin has. It never takes more.</h2>
              <p className="lead">An administrator sets the workspace’s authority level. Agents cannot raise it, and nothing a supplier writes can raise it either.</p>
            </div>
            <ol className="ladder" aria-label="Authority levels">
              {LEVELS.map((l) => (
                <li key={l.n} data-human={l.n === 4 ? "true" : undefined}>
                  <span className="ladder-n">Level {l.n}</span>
                  <h3>{l.name}</h3>
                  <p>{l.line}</p>
                </li>
              ))}
            </ol>
            <div className="controls">
              {CONTROLS.map(([t, d]) => (
                <div key={t}>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Where it fits */}
        <section className="sec" id="solutions">
          <div className="site-wrap">
            <h2 className="head-solo">Built for companies that buy what they make with.</h2>
            <div className="cases">
              {CASES.map(([t, d]) => (
                <div key={t}>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing as a table of plans */}
        <section className="sec sec-tint" id="pricing">
          <div className="site-wrap">
            <div className="head-split">
              <h2>Priced on the spend Margin manages.</h2>
              <p className="lead">Plans are agreed with each customer. These outlines show what each one includes. Creating a workspace is free while you set it up.</p>
            </div>
            <div className="plans" role="list">
              {PLANS.map((p) => (
                <div className="plan" role="listitem" key={p.name}>
                  <h3>{p.name}</h3>
                  <ul>
                    {p.items.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                  <Link className={p.primary ? "btn btn-primary btn-lg" : "btn btn-lg"} href="/signup">
                    Create a workspace
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Close: the hero's action again */}
        <section className="cta">
          <div className="site-wrap cta-grid">
            <h2>Put your next purchase through Margin.</h2>
            <div>
              <p className="lead">Sign in with Google, set your approval limits, add a supplier and raise your first request. Nothing is committed without a person approving it.</p>
              <div className="hero-ctas">
                <Link className="btn btn-primary btn-lg" href="/signup">
                  Create your workspace
                </Link>
                <Link className="btn btn-lg" href="/login">
                  Sign in
                </Link>
              </div>
              <p className="cta-note">
                <Icon name="info" size={14} /> Joining a colleague&apos;s workspace? Use the invitation link they sent you.
              </p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
