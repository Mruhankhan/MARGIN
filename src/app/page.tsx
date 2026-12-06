import Link from "next/link";
import "@/styles/app.css";
import "@/styles/site.css";
import "@/styles/marketing.css";
import { Icon } from "@/components/ui";
import { SiteNav } from "@/components/client/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { HeroStage } from "@/components/marketing/hero-stage";
import { AuthorityDemo } from "@/components/marketing/authority-demo";
import { MarketingMotion } from "@/components/marketing/motion";

export const metadata = {
  title: { absolute: "Margin: your business runs better with Margin" },
  description:
    "AI agents that source suppliers, negotiate better terms, and manage business relationships, with human authority built in.",
};

/* Every company, person and figure in the previews below is an illustrative example, not customer data. */

const SUPPLIERS = [
  { name: "Northgate Precision", where: "Dayton, OH", landed: 116_800, lead: "4 weeks", score: 86, facts: "7 of 7 facts", pick: true },
  { name: "Kessler Machining", where: "Monterrey, MX", landed: 114_200, lead: "9 weeks", score: 71, facts: "5 of 7 facts", pick: false },
  { name: "Orrin Metalworks", where: "Hamilton, ON", landed: 121_500, lead: "5 weeks", score: 78, facts: "6 of 7 facts", pick: false },
  { name: "Valmet Tooling", where: "Toledo, OH", landed: 127_900, lead: "3 weeks", score: 69, facts: "4 of 7 facts", pick: false },
];
const MAX_LANDED = 130_000;

const STEPS = [
  {
    title: "Northgate proposes $125,000",
    body: "Net 30, a 6-week lead time and a twelve-month automatic renewal, for a year of CNC valve housings.",
  },
  {
    title: "Margin reads the proposal against your position",
    body: "Three competing quotes, last year's price of $118,600 and an 18% volume increase. Your target is $113,000 and your limit is $118,000.",
  },
  {
    title: "It finds the levers",
    body: "Kessler quoted $114,200. Your policy prohibits automatic renewal. Volume justifies Net 45 and a shorter lead time.",
  },
  {
    title: "Margin counters at $112,400",
    body: "Net 45, a 4-week lead time, renewal by written agreement only. The message cites the competing quote, not a made-up market price.",
  },
  {
    title: "Northgate revises to $116,800",
    body: "It accepts Net 45, the lead time and the renewal change. The offer is inside your limit, $8,200 below the opening proposal.",
  },
  {
    title: "The agent stops at the line",
    body: "The award is above your $100,000 approval threshold, so it goes to Dana Ortiz with the full thread and a recommendation. Margin cannot accept it alone.",
  },
];

const PLATFORM = [
  { name: "Request", line: "A buyer asks for CNC valve housings" },
  { name: "Source", line: "14 suppliers scored, 3 invited" },
  { name: "Compare", line: "Proposals normalised to landed cost" },
  { name: "Negotiate", line: "Countered inside your limits" },
  { name: "Approve", line: "Dana approves the award" },
  { name: "Contract", line: "Clauses checked before signature" },
  { name: "Relationship", line: "Deliveries tracked from day one" },
];

const CASES = [
  ["Manufacturing", "Machined parts, castings, seals and raw material, with drawings and tolerances carried through to the RFQ."],
  ["Food and beverage", "Ingredients and packaging with certification tracking, so a lapsed food-safety certificate is caught before an order."],
  ["Distribution", "Large catalogues of indirect spend where most lines never get negotiated by hand."],
  ["Construction and facilities", "Steel, electrical and service contracts with price adjustment clauses that need watching."],
] as const;

const LEVELS = [
  { n: 1, name: "Research", line: "Researches and analyses. Sends nothing." },
  { n: 2, name: "Communicate", line: "Drafts supplier messages a person approves." },
  { n: 3, name: "Negotiate", line: "Counters inside signed-off limits." },
  { n: 4, name: "Commit", line: "Never granted to the AI." },
];

const CONTROLS = [
  ["Supplier documents cannot give orders", "Text in a quote or contract that tries to change policy is flagged and ignored."],
  ["Payment changes are held", "New bank details stay unverified until confirmed through a known contact."],
  ["Duplicate orders are blocked", "A matching request or purchase order is stopped before it reaches a supplier."],
  ["Each company is sealed off", "Every query is scoped to one organization; roles decide who sees and approves what."],
  ["One switch stops everything", "An administrator can halt all agent activity at once. Nothing resumes until they say so."],
  ["A complete audit trail", "Every agent action and human decision is logged with its policy basis."],
] as const;

const WATCH = [
  {
    kind: "risk",
    label: "Supplier performance",
    fact: "Kestrel Polymer Works on time 79%",
    line: "Down from 96% six months ago. Three periods of decline raise a warning before a stock-out does.",
  },
  {
    kind: "agent",
    label: "Price creep",
    fact: "Steel up 12.8% in a year",
    line: "Ridgeline Steel Service moved from $4.30 to $4.85 per kg, measured against your own orders.",
  },
  {
    kind: "person",
    label: "Waiting for a person",
    fact: "Bridge order of 9,000 O-ring kits",
    line: "$4,230 from Tamsin Industrial Supply. The agent drafted it; a buyer decides.",
  },
] as const;

const PLANS = [
  { name: "Pilot", items: ["One category of spend", "Research and assisted negotiation", "Contract review"], primary: false },
  { name: "Team", items: ["All categories", "Delegated negotiation inside policy", "Supplier monitoring and opportunities"], primary: true },
  { name: "Enterprise", items: ["Multiple business units", "ERP and email connectors, as they become available", "Custom roles and approval chains"], primary: false },
];

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

export default function Home() {
  return (
    <div className="site mk">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <SiteNav />
      <MarketingMotion />
      <main id="main">
        {/* Hero: the headline, then the workspace doing the job */}
        <section className="mk-hero">
          <div className="site-wrap">
            <div className="mk-hero-grid">
              <h1>Your business runs better with Margin.</h1>
              <div className="mk-hero-side">
                <p className="mk-hero-copy">
                  AI agents that source suppliers, negotiate better terms, and manage business relationships, with human authority built in.
                </p>
                <div className="mk-ctas">
                  <Link href="/signup" className="mk-btn mk-btn-primary">
                    Create your workspace
                  </Link>
                  <a href="#how-it-works" className="mk-btn">
                    Watch a negotiation
                  </a>
                </div>
              </div>
            </div>
            <figure className="mk-stage-wrap">
              <HeroStage />
              <figcaption className="mk-caption">Illustrative workspace. Companies, people and figures on this page are examples, not customer data.</figcaption>
            </figure>
          </div>
        </section>

        {/* 1. Intelligent sourcing: the comparison board */}
        <section className="mk-sec" id="product">
          <div className="site-wrap">
            <div className="mk-head" data-reveal>
              <h2>Know every option before you commit to one.</h2>
              <p>
                Margin finds suppliers, scores them on price, quality, delivery, financial health, compliance, responsiveness and location, and puts every proposal on the same landed-cost basis. Where a fact is missing, it says so.
              </p>
            </div>
            <div className="board" data-reveal>
              <div className="board-top">
                <div>
                  <div className="board-title">CNC valve housings, 12-month supply</div>
                  <div className="board-sub">4 proposals, landed cost for the full quantity</div>
                </div>
                <div className="board-legend">
                  <span className="key key-pick">Recommended</span>
                  <span className="key">Proposal</span>
                </div>
              </div>
              <table className="board-table">
                <caption className="sr-only">Illustrative proposal comparison for CNC valve housings</caption>
                <thead>
                  <tr>
                    <th scope="col">Supplier</th>
                    <th scope="col" className="board-cost-h">Landed cost</th>
                    <th scope="col">Lead time</th>
                    <th scope="col">Score</th>
                    <th scope="col">Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {SUPPLIERS.map((s) => (
                    <tr key={s.name} data-pick={s.pick ? "true" : undefined}>
                      <th scope="row">
                        <span className="board-name">{s.name}</span>
                        <span className="board-where">
                          {s.where}
                          <span className="board-lead-sm">, {s.lead}</span>
                        </span>
                      </th>
                      <td className="board-cost">
                        <span className="bar">
                          <i data-bar style={{ width: `${(s.landed / MAX_LANDED) * 100}%` }} />
                        </span>
                        <span className="board-num">{usd(s.landed)}</span>
                      </td>
                      <td>{s.lead}</td>
                      <td className="board-num">{s.score}</td>
                      <td className="board-facts">{s.facts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="board-why">
                <Icon name="spark" size={14} /> Kessler is cheapest, but a 9-week lead time misses your need-by date. Northgate scores highest with every fact verified.
              </p>
            </div>
          </div>
        </section>

        {/* 2. Autonomous negotiation: a scroll story */}
        <section className="mk-sec mk-sec-neg" id="how-it-works">
          <div className="site-wrap">
            <div className="mk-head" data-reveal>
              <h2>A negotiation, start to finish.</h2>
              <p>Margin negotiates inside the target and limit you set, cites real evidence, and stops when a person has to decide. Illustrative scenario.</p>
            </div>
            <div className="neg" data-neg>
              <ol className="neg-steps">
                {STEPS.map((s, i) => (
                  <li key={s.title} data-step-item={i}>
                    <span className="neg-n">{i + 1}</span>
                    <div>
                      <h3>{s.title}</h3>
                      <p>{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="neg-stage">
                <div className="neg-chart" role="img" aria-label="Offers by round: Northgate $125,000, Margin $112,400, Northgate $116,800. Target $113,000 and limit $118,000. The final offer is inside the limit and waits for approval.">
                  <div className="neg-chart-head">
                    <span>Annual price, CNC valve housings</span>
                    <span className="neg-tag">Illustrative scenario</span>
                  </div>
                  <svg viewBox="0 0 560 320" aria-hidden="true">
                    {/* y: $108k at 290, $128k at 30; 13px per $1k */}
                    <rect className="neg-band" x="40" y="160" width="480" height="65" data-at="1" />
                    <line className="neg-limit" x1="40" x2="520" y1="160" y2="160" data-at="1" />
                    <text className="neg-label neg-label-limit" x="48" y="152" data-at="1">
                      Your limit $118,000
                    </text>
                    <text className="neg-label" x="48" y="243" data-at="1">
                      Target $113,000
                    </text>
                    {[128, 124, 120, 116, 112, 108].map((k) => (
                      <g key={k}>
                        <line className="neg-grid" x1="40" x2="520" y1={290 - (k - 108) * 13} y2={290 - (k - 108) * 13} />
                        <text className="neg-axis" x="32" y={294 - (k - 108) * 13} textAnchor="end">
                          ${k}k
                        </text>
                      </g>
                    ))}
                    <path className="neg-path neg-path-them" d="M100 64 L420 147.6" data-at="4" />
                    <path className="neg-path neg-path-us" d="M100 64 L260 232.8" data-at="3" />
                    <circle className="neg-pt neg-pt-them" cx="100" cy="64" r="7" data-at="0" />
                    <text className="neg-val" x="114" y="58" data-at="0">
                      $125,000
                    </text>
                    <circle className="neg-pt neg-pt-us" cx="260" cy="232.8" r="7" data-at="3" />
                    <text className="neg-val" x="274" y="252" data-at="3">
                      $112,400
                    </text>
                    <circle className="neg-pt neg-pt-them" cx="420" cy="147.6" r="7" data-at="4" />
                    <text className="neg-val" x="404" y="130" textAnchor="end" data-at="4">
                      $116,800
                    </text>
                    <g data-at="5" className="neg-stop">
                      <line x1="420" x2="420" y1="40" y2="290" />
                      <rect x="430" y="40" width="112" height="44" rx="6" />
                      <text x="442" y="58">Waits for</text>
                      <text x="442" y="74">Dana Ortiz</text>
                    </g>
                    <text className="neg-axis" x="100" y="312" textAnchor="middle">Proposal</text>
                    <text className="neg-axis" x="260" y="312" textAnchor="middle">Counter</text>
                    <text className="neg-axis" x="420" y="312" textAnchor="middle">Revision</text>
                  </svg>
                  <dl className="neg-terms">
                    <div data-at="0">
                      <dt>Opening</dt>
                      <dd>$125,000, Net 30, 6 weeks, auto-renews</dd>
                    </div>
                    <div data-at="4">
                      <dt>Revised</dt>
                      <dd>$116,800, Net 45, 4 weeks, renewal in writing</dd>
                    </div>
                    <div data-at="5" className="neg-terms-save">
                      <dt>Difference</dt>
                      <dd>$8,200 a year below the opening proposal</dd>
                    </div>
                    <div data-at="5" className="neg-terms-wait">
                      <dt>Status</dt>
                      <dd>Waits for Dana Ortiz to approve</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Contract intelligence: the agreement, annotated in its margin */}
        <section className="mk-sec mk-sec-doc" id="contracts">
          <div className="site-wrap">
            <div className="mk-head" data-reveal>
              <h2>Notes in the margin, before anyone signs.</h2>
              <p>Upload an agreement and Margin pulls out the key terms, flags clauses that differ from your policy and proposes wording for a person to accept or reject. Signature is always a human step.</p>
            </div>
            <div className="doc-wrap" data-doc>
              <article className="doc" aria-label="Illustrative supply agreement with flagged clauses">
                <div className="doc-head">
                  <div className="doc-title">Master supply agreement</div>
                  <div className="doc-meta">Northgate Precision Components and Halden Pumps. Draft 2 of 3.</div>
                </div>
                <p>
                  <b>4.2 Pricing.</b> Prices in Schedule A are fixed for the Initial Term and include delivery to Buyer&apos;s Dayton facility.
                </p>
                <p>
                  <b>7.1 Supply.</b> <span className="doc-hl doc-hl-bad">Buyer shall source the Products exclusively from Supplier</span> for the duration of this Agreement.
                </p>
                <p>
                  <b>9.4 Payment.</b> Invoices are payable <span className="doc-hl doc-hl-ok">within forty-five (45) days</span> of receipt.
                </p>
                <p>
                  <b>12.3 Term.</b> This Agreement <span className="doc-hl doc-hl-warn">shall renew automatically for successive twelve-month terms</span> unless terminated by written notice ninety (90) days prior to expiry.
                </p>
                <p>
                  <b>14.1 Liability.</b> Supplier&apos;s aggregate liability <span className="doc-hl doc-hl-warn">shall not exceed the fees paid in the preceding three (3) months</span>.
                </p>
              </article>
              <ol className="notes">
                <li className="note note-bad">
                  <span className="note-ref">7.1</span>
                  <div>
                    <b>Exclusivity is prohibited by your policy.</b> Suggested: remove the clause.
                  </div>
                </li>
                <li className="note note-ok">
                  <span className="note-ref">9.4</span>
                  <div>
                    <b>Matches the negotiated terms.</b> Net 45, as agreed in round 3.
                  </div>
                </li>
                <li className="note note-warn">
                  <span className="note-ref">12.3</span>
                  <div>
                    <b>Automatic renewal.</b> Your policy needs renewal by written agreement of both parties, with 60 days&apos; notice.
                  </div>
                </li>
                <li className="note note-warn">
                  <span className="note-ref">14.1</span>
                  <div>
                    <b>Liability cap below your minimum.</b> Policy asks for twelve months of fees.
                  </div>
                </li>
              </ol>
            </div>
          </div>
        </section>

        {/* 4. Human authority: the line agents work beneath */}
        <section className="mk-sec mk-sec-auth" id="security">
          <div className="site-wrap">
            <div className="mk-head" data-reveal>
              <h2>Agents work beneath a line only people cross.</h2>
              <p>An administrator sets the authority level, the approval threshold and each person&apos;s approval limit. Agents cannot raise them, and nothing a supplier writes can either.</p>
            </div>
            <div className="auth-grid">
              <div className="auth-panel" data-reveal>
                <div className="auth-panel-title">Authority level</div>
                <ol className="levels" aria-label="Authority levels">
                  {LEVELS.map((l) => (
                    <li key={l.n} data-on={l.n === 3 ? "true" : undefined} data-locked={l.n === 4 ? "true" : undefined}>
                      <span className="level-n">Level {l.n}</span>
                      <span className="level-name">
                        {l.n === 4 ? <Icon name="lock" size={13} /> : null}
                        {l.name}
                      </span>
                      <span className="level-line">{l.line}</span>
                    </li>
                  ))}
                </ol>
                <div className="auth-panel-title auth-panel-title-gap">Who can approve</div>
                <ul className="approvers">
                  <li>
                    <span className="approver-name">Dana Ortiz</span>
                    <span className="approver-role">Procurement manager</span>
                    <span className="approver-limit">Up to $250,000</span>
                  </li>
                  <li>
                    <span className="approver-name">Farah Haddad</span>
                    <span className="approver-role">Chief financial officer</span>
                    <span className="approver-limit">Up to $2,000,000</span>
                  </li>
                  <li>
                    <span className="approver-name">Margin agents</span>
                    <span className="approver-role">Negotiation, sourcing, contracts</span>
                    <span className="approver-limit approver-none">Cannot approve</span>
                  </li>
                </ul>
              </div>
              <div className="auth-panel auth-panel-demo" data-reveal>
                <div className="auth-panel-title">Try the threshold</div>
                <AuthorityDemo />
              </div>
            </div>
            <ul className="controls-row">
              {CONTROLS.map(([t, d]) => (
                <li key={t} data-reveal>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 5. One connected platform: one record, every stage */}
        <section className="mk-sec" id="solutions">
          <div className="site-wrap">
            <div className="mk-head" data-reveal>
              <h2>One record, from request to relationship.</h2>
              <p>Sourcing, negotiation, approvals, contracts and supplier performance share one record, so nothing is retyped and every decision keeps its history.</p>
            </div>
            <ol className="rail" data-rail>
              {PLATFORM.map((p, i) => (
                <li key={p.name} data-station className={i === 4 ? "rail-person" : undefined}>
                  <span className="rail-node" aria-hidden="true" />
                  <span className="rail-name">{p.name}</span>
                  <span className="rail-line">{p.line}</span>
                </li>
              ))}
            </ol>
            <div className="watch" data-reveal>
              <h3 className="watch-title">After the award, Margin keeps watching.</h3>
              <ul className="watch-list">
                {WATCH.map((w) => (
                  <li key={w.fact} data-kind={w.kind}>
                    <span className="watch-label">{w.label}</span>
                    <span className="watch-fact">{w.fact}</span>
                    <span className="watch-line">{w.line}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="cases">
              <h3 className="cases-title">Built for companies that buy what they make with.</h3>
              <ul>
                {CASES.map(([t, d]) => (
                  <li key={t}>
                    <span className="case-name">{t}</span>
                    <span className="case-line">{d}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section className="mk-sec" id="pricing">
          <div className="site-wrap">
            <div className="mk-head" data-reveal>
              <h2>Priced on the spend Margin manages.</h2>
              <p>Plans are agreed with each customer. These outlines show what each one includes. Creating a workspace is free while you set it up.</p>
            </div>
            <div className="plans-row">
              {PLANS.map((p) => (
                <div key={p.name} className="plan-card" data-primary={p.primary ? "true" : undefined}>
                  <h3>{p.name}</h3>
                  <ul>
                    {p.items.map((it) => (
                      <li key={it}>
                        <Icon name="check" size={14} />
                        {it}
                      </li>
                    ))}
                  </ul>
                  <Link className={p.primary ? "mk-btn mk-btn-primary" : "mk-btn"} href="/signup">
                    Create a workspace
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Close */}
        <section className="mk-close">
          <div className="site-wrap mk-close-inner">
            <h2>Put your next purchase through Margin.</h2>
            <p>Sign in with Google, set your approval limits, add a supplier and raise your first request. Nothing is committed without a person approving it.</p>
            <div className="mk-ctas">
              <Link href="/signup" className="mk-btn mk-btn-primary">
                Create your workspace
              </Link>
              <Link href="/login" className="mk-btn">
                Sign in
              </Link>
            </div>
            <p className="mk-close-note">Joining a colleague&apos;s workspace? Use the invitation link they sent you.</p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
