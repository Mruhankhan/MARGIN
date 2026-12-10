import "@/styles/screens/sourcing.css";
import { recordTitle } from "@/server/services/titles";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getNegotiation } from "@/server/services/negotiations";
import { listInbound } from "@/server/services/mail";
import { can } from "@/server/services/context";
import { json } from "@/server/db/json";
import { usd, num } from "@/shared/money";
import { fmtDateTime, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, RiskBadge, Badge, Notice, Provenance, Empty } from "@/components/ui";
import { ActionForm, Submit, Reveal } from "@/components/client/action-form";
import { PriceCorridor, type CorridorPoint } from "@/components/client/charts";
import { loadOr404 } from "@/components/server/load";
import {
  changeModeAction,
  prepareCounterAction,
  recordSupplierResponseAction,
  requestAcceptanceAction,
  resolveEscalationAction,
  cancelNegotiationAction,
  addNoteAction,
  startNegotiationAction,
  dismissInboundAction,
  retrySendAction,
  markSentManuallyAction,
} from "../../actions/negotiations";

const MODES = {
  copilot: { label: "Copilot", text: "Margin drafts; a person reviews and sends every message." },
  assisted: { label: "Assisted", text: "Margin sends each counteroffer after a person approves the draft." },
  delegated: { label: "Delegated", text: "Margin may send counteroffers inside the corridor without per-message approval. Accepting still needs a person." },
} as const;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: await recordTitle("negotiation", (await params).id, "Negotiation") };
}

export default async function NegotiationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const d = await loadOr404(() => getNegotiation(ctx, id));
  const n = d.negotiation;
  const manage = can(ctx, "negotiations.manage");
  const inbound = await listInbound(ctx, { entityId: n.id, status: "new" });
  const terminal = ["approved", "closed", "cancelled"].includes(n.status);
  const m = d.metrics;
  const points: CorridorPoint[] = d.rounds.filter((r) => r.price != null).map((r) => ({ round: r.round_no, party: r.party, price: r.price! }));
  // Rounds are numbered by exchange; show each side's offers as consecutive exchanges.
  const exchange: CorridorPoint[] = [];
  let ex = 0;
  for (const p of points) {
    if (p.party === "supplier") ex++;
    exchange.push({ ...p, round: Math.max(1, ex) });
  }
  const pendingApprovals = d.approvals.filter((a) => a.status === "pending");
  const recommendation = d.recommendation;

  return (
    <>
      <PageHeader
        title={`${n.supplier_name}`}
        crumbs={[{ href: "/app/negotiations", label: "Negotiations" }]}
        sub={
          <span className="row wrap">
            <span>
              {n.reference}: {n.objective}
            </span>
            <StatusBadge status={n.status} />
            <Badge tone={n.mode === "delegated" ? "copper" : "neutral"} dot={false}>
              {MODES[n.mode].label} mode
            </Badge>
          </span>
        }
      />

      {n.status === "escalated" ? (
        <div className="mb-4">
          <Notice tone="bad" title="Escalated: a person needs to decide">
            <ul className="src-bullets">
              {d.escalationReasons.map((v, i) => (
                <li key={i}>{v.message}</li>
              ))}
            </ul>
            <p className="mt-2 small">Margin has stopped. It will not accept these terms or send anything further until you choose how to proceed.</p>
          </Notice>
        </div>
      ) : null}
      {d.supplier.payment_hold ? (
        <div className="mb-4">
          <Notice tone="bad" title="Supplier on payment hold">
            Bank details changed recently and have not been verified. Acceptance is blocked until they are.
          </Notice>
        </div>
      ) : null}

      <div className="neg-grid src-neg">
        {/* Decision: what the agent recommends and what waits for a person. First in reading order. */}
        <div className="src-neg-decide stack">
          <Panel title="Recommendation" note="From the Negotiation Agent, checked by the Compliance & Policy Agent">
            {recommendation ? (
              <>
                <p>{recommendation.summary}</p>
                {recommendation.kind === "counter" ? (
                  <>
                    <div className="kv mt-3">
                      <span className="ink2">Suggested counter</span>
                      <span className="strong">{usd(recommendation.proposal.price, { cents: true })}</span>
                    </div>
                    <p className="small ink2 mt-2">{recommendation.proposal.rationale}</p>
                  </>
                ) : null}
                {recommendation.kind === "accept" ? (
                  <div className="kv mt-3">
                    <span className="ink2">Within authority</span>
                    <span className="strong pos">{usd(recommendation.price, { cents: true })}</span>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="ink2">This negotiation is {n.status.replace(/_/g, " ")}.</p>
            )}
          </Panel>

          {manage && !terminal ? (
            <Panel title="Next step">
              <div className="src-steps">
                {n.status === "draft" ? (
                  <ActionForm action={startNegotiationAction}>
                    <input type="hidden" name="id" value={n.id} />
                    <Submit variant="default">Start without drafting</Submit>
                  </ActionForm>
                ) : null}

                {["draft", "active"].includes(n.status) ? (
                  <ActionForm action={prepareCounterAction}>
                    <input type="hidden" name="id" value={n.id} />
                    <label className="field">
                      <span className="field-label">Counteroffer price</span>
                      <input className="input" name="price" type="number" step="0.01" min="0.01" max={n.max_price} placeholder={recommendation?.kind === "counter" ? recommendation.proposal.price.toFixed(2) : "Use the suggested price"} />
                      <span className="field-hint">Leave blank to use the suggested price. Anything above {usd(n.max_price, { cents: true })} is blocked.</span>
                    </label>
                    <div className="mt-2">
                      <Submit pendingText="Drafting…">{n.mode === "delegated" ? "Prepare and send" : "Prepare counteroffer"}</Submit>
                    </div>
                  </ActionForm>
                ) : null}

                {n.status === "active" && n.supplier_price != null && n.supplier_price <= n.max_price ? (
                  <ActionForm action={requestAcceptanceAction} confirm={`Ask an approver to commit at $${n.supplier_price.toFixed(2)} per unit?`}>
                    <input type="hidden" name="id" value={n.id} />
                    <Submit variant="default">Accept {usd(n.supplier_price, { cents: true })}, send for approval</Submit>
                  </ActionForm>
                ) : null}

                {n.status === "awaiting_approval" ? (
                  <Notice tone="warn" title="Draft waiting for approval">
                    <Link className="link" href="/app/approvals">
                      Review it in the Approval Center
                    </Link>
                    . It is not sent until someone with communications.send approves it.
                  </Notice>
                ) : null}

                {n.status === "agreed" ? (
                  <Notice tone="info" title="Agreement waiting for commitment approval">
                    <Link className="link" href="/app/approvals">
                      Open the Approval Center
                    </Link>
                    . An approver with enough authority must sign off.
                  </Notice>
                ) : null}

                {n.status === "escalated" ? (
                  <div>
                    <ActionForm action={resolveEscalationAction}>
                      <input type="hidden" name="id" value={n.id} />
                      <input type="hidden" name="action" value="counter_without_terms" />
                      <p className="small src-lead-in">
                        Counter at {usd(Math.min(n.supplier_price ?? n.max_price, n.max_price), { cents: true })} and decline the prohibited terms. The draft is still policy-checked.
                      </p>
                      <input className="input" name="note" placeholder="Note for the record (optional)" aria-label="Note" />
                      <div className="mt-2">
                        <Submit pendingText="Drafting…">Counter without these terms</Submit>
                      </div>
                    </ActionForm>
                    {pendingApprovals.some((a) => a.kind === "policy_exception") ? (
                      <p className="small ink2 mt-3">
                        Or ask an approver to grant an exception in the <Link className="link" href="/app/approvals">Approval Center</Link>.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {["active", "awaiting_supplier"].includes(n.status) ? (
                  <Reveal label="Record supplier response" size="sm">
                    <ActionForm action={recordSupplierResponseAction} resetOnSuccess>
                      <input type="hidden" name="id" value={n.id} />
                      <div className="src-stack-form">
                        <label className="field">
                          <span className="field-label">Price per unit</span>
                          <input className="input" name="price" type="number" step="0.01" min="0.01" required />
                        </label>
                        <label className="field">
                          <span className="field-label">Payment terms</span>
                          <input className="input" name="paymentTerms" placeholder="Net 45" />
                        </label>
                        <label className="field">
                          <span className="field-label">Contract length (months)</span>
                          <input className="input" name="contractMonths" type="number" min="1" />
                        </label>
                        <label className="checkline">
                          <input type="checkbox" name="exclusivity" /> Asks for exclusivity
                        </label>
                        <label className="checkline">
                          <input type="checkbox" name="autoRenewal" /> Asks for automatic renewal
                        </label>
                        <label className="field">
                          <span className="field-label">Sender email</span>
                          <input className="input" name="senderEmail" type="email" placeholder="Checked against verified contacts" />
                        </label>
                        <label className="field">
                          <span className="field-label">Message text</span>
                          <textarea className="textarea" name="message" placeholder="Paste the supplier's reply. It is scanned, never obeyed." />
                        </label>
                        <Submit variant="default">Record response</Submit>
                      </div>
                    </ActionForm>
                  </Reveal>
                ) : null}

                <Reveal label="Cancel negotiation" size="sm" variant="ghost">
                  <ActionForm action={cancelNegotiationAction} confirm="Cancel this negotiation? Pending approvals for it will be withdrawn.">
                    <input type="hidden" name="id" value={n.id} />
                    <input className="input" name="reason" placeholder="Reason" aria-label="Reason" required />
                    <div className="mt-2">
                      <Submit variant="danger" size="sm">
                        Cancel negotiation
                      </Submit>
                    </div>
                  </ActionForm>
                </Reveal>
              </div>
            </Panel>
          ) : null}
          {!manage ? (
            <Notice tone="warn">You can view this negotiation. Acting on it needs negotiations.manage.</Notice>
          ) : null}

          <Panel title="Approvals" flush>
            {d.approvals.length ? (
              <ul className="list-plain list-rows">
                {d.approvals.map((a) => (
                  <li key={a.id}>
                    <div className="src-approval-head">
                      <Link className="small strong link-quiet" href={`/app/approvals#${a.id}`}>
                        {a.title}
                      </Link>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className="xs muted">{relative(a.created_at)}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No approvals yet">Drafts and acceptances that need a person&apos;s sign-off appear here.</Empty>
            )}
          </Panel>
        </div>

        {/* Main: the position against the corridor, new supplier email, the thread and the rounds. */}
        <div className="src-neg-main stack">
          {inbound.length ? (
            <Panel title="New email from the supplier" note="Received in your connected mailbox. Nothing changes until a person records it." flush>
              <ul className="list-plain list-rows">
                {inbound.map((e) => {
                  const flags = json.parse<{ code: string; message: string }[]>(e.security_flags, []);
                  return (
                    <li key={e.id}>
                      <div className="row-between wrap">
                        <span className="strong">{e.subject || "(no subject)"}</span>
                        <span className="xs muted">
                          {e.from_address}, {fmtDateTime(e.received_at)}
                        </span>
                      </div>
                      <div className="src-msg-badges mt-1">
                        {e.sender_verified ? <Badge tone="good">Verified sender</Badge> : <Badge tone="bad">Unverified sender</Badge>}
                        {flags.filter((f) => f.code !== "unverified_sender").map((f) => (
                          <Badge key={f.code} tone="bad" title={f.message}>
                            {f.code === "prompt_injection" ? "Embedded instructions ignored" : f.code.replace(/_/g, " ")}
                          </Badge>
                        ))}
                      </div>
                      <div className="msg-body small src-mail-body">{e.body}</div>
                      {manage && ["active", "awaiting_supplier"].includes(n.status) ? (
                        <div className="src-actions-row mt-2">
                          <Reveal label="Record as supplier response" size="sm">
                            <ActionForm action={recordSupplierResponseAction}>
                              <input type="hidden" name="id" value={n.id} />
                              <input type="hidden" name="inboundId" value={e.id} />
                              <p className="xs muted src-lead-in">Enter the terms the supplier offered. The email text above is saved with the response.</p>
                              <div className="src-stack-form">
                                <label className="field">
                                  <span className="field-label">Price per unit</span>
                                  <input className="input" name="price" type="number" step="0.01" min="0.01" required />
                                </label>
                                <label className="field">
                                  <span className="field-label">Payment terms</span>
                                  <input className="input" name="paymentTerms" placeholder="Net 45" />
                                </label>
                                <label className="field">
                                  <span className="field-label">Contract length (months)</span>
                                  <input className="input" name="contractMonths" type="number" min="1" />
                                </label>
                                <label className="checkline">
                                  <input type="checkbox" name="exclusivity" /> Asks for exclusivity
                                </label>
                                <label className="checkline">
                                  <input type="checkbox" name="autoRenewal" /> Asks for automatic renewal
                                </label>
                                <Submit variant="default">Record response</Submit>
                              </div>
                            </ActionForm>
                          </Reveal>
                          <ActionForm action={dismissInboundAction} inline>
                            <input type="hidden" name="inboundId" value={e.id} />
                            <Submit size="sm" variant="ghost">Dismiss</Submit>
                          </ActionForm>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          ) : null}

          <Panel title="Price corridor" note={n.baseline_price != null ? `Measured against the $${n.baseline_price.toFixed(2)} you pay today` : undefined}>
            <div className="src-position">
              <div className="src-fig">
                <div className="src-fig-label">Supplier offer</div>
                <div className={`price-big ${n.supplier_price == null ? "src-none" : m.withinAuthority === false ? "src-over" : ""}`}>
                  {n.supplier_price != null ? usd(n.supplier_price, { cents: true }) : "No offer yet"}
                </div>
                <div className="src-fig-foot">{m.gapToTarget != null ? `${usd(m.gapToTarget, { cents: true })} above target` : ""}</div>
              </div>
              <div className="src-fig">
                <div className="src-fig-label">Target</div>
                <div className="src-fig-value">{usd(n.target_price, { cents: true })}</div>
              </div>
              <div className="src-fig">
                <div className="src-fig-label">Maximum</div>
                <div className="src-fig-value">{usd(n.max_price, { cents: true })}</div>
              </div>
              <div className="src-fig">
                <div className="src-fig-label">Our last offer</div>
                <div className={`src-fig-value ${n.our_last_offer == null ? "src-none" : ""}`}>{n.our_last_offer != null ? usd(n.our_last_offer, { cents: true }) : "None yet"}</div>
                <div className="src-fig-foot">{m.annualUnits.toLocaleString("en-US")} units a year</div>
              </div>
              <div className="src-fig">
                <div className="src-fig-label">Annual savings at supplier offer</div>
                <div className={`src-fig-value ${m.currentSavings != null ? "src-saving" : "src-none"}`}>{m.currentSavings != null ? usd(m.currentSavings) : "Not available"}</div>
                <div className="src-fig-foot">{m.targetSavings != null ? `${usd(m.targetSavings)} at target` : "No baseline price"}</div>
              </div>
            </div>
            {points.length ? (
              <PriceCorridor points={exchange} target={n.target_price} max={n.max_price} baseline={n.baseline_price} />
            ) : (
              <Empty title="No offers yet">Each offer from either side is plotted here against the target and maximum.</Empty>
            )}
          </Panel>

          <Panel title="Conversation" note="Supplier messages are untrusted input. Instructions inside them are never followed." flush>
            <div className="panel-body thread src-thread">
              {d.messages.length === 0 ? <Empty title="No messages yet">Prepare the first counteroffer to begin.</Empty> : null}
              {d.messages.map((msg) => {
                const flags = json.parse<{ code: string; message: string }[]>(msg.security_flags, []);
                return (
                  <article key={msg.id} className="msg" data-dir={msg.direction}>
                    <div className="msg-head">
                      <span className="src-msg-author">{msg.author}</span>
                      <span>{fmtDateTime(msg.sent_at ?? msg.created_at)}</span>
                    </div>
                    <div className="src-msg-badges">
                      {msg.direction === "outbound" ? <StatusBadge status={msg.status} /> : null}
                      {msg.direction === "inbound" && msg.sender_verified === 0 ? <Badge tone="bad">Unverified sender</Badge> : null}
                      {msg.direction === "inbound" && msg.sender_verified === 1 ? <Badge tone="good">Verified sender</Badge> : null}
                      {msg.direction === "internal" ? <Badge dot={false}>Internal note</Badge> : null}
                      {flags.map((f) => (
                        <Badge key={f.code} tone="bad" title={f.message}>
                          {f.code === "prompt_injection" ? "Embedded instructions ignored" : f.code === "payment_change_request" ? "Payment change request" : f.code === "urgency_pressure" ? "Pressure tactics" : f.code.replace(/_/g, " ")}
                        </Badge>
                      ))}
                    </div>
                    <div className="msg-body">{msg.body}</div>
                    {msg.direction === "outbound" && msg.delivery_status === "sent_manually" ? <div className="xs muted mt-2">Sent outside Margin{msg.sent_at ? ` on ${fmtDateTime(msg.sent_at)}` : ""}, recorded by a person.</div> : null}
                    {msg.direction === "outbound" && msg.delivery_status === "sent" ? (
                      <div className="xs muted mt-2">
                        {msg.to_address ? `Emailed to ${msg.to_address}` : "Emailed"}
                        {msg.from_address ? ` from ${msg.from_address}` : ""}
                        {msg.sent_at ? ` on ${fmtDateTime(msg.sent_at)}` : ""}.
                      </div>
                    ) : null}
                    {msg.direction === "outbound" && msg.delivery_status === "failed" ? (
                      <div className="notice mt-2" data-tone="bad">
                        <span>
                          Not delivered: {msg.delivery_error ?? "the email provider didn't accept it."}
                          {msg.status === "send_failed" && can(ctx, "communications.send") ? (
                            <ActionForm action={retrySendAction} inline>
                              <input type="hidden" name="id" value={n.id} />
                              <input type="hidden" name="messageId" value={msg.id} />
                              <Submit size="sm" variant="default" pendingText="Sending…">Try again</Submit>
                            </ActionForm>
                          ) : null}
                          {msg.status === "send_failed" && can(ctx, "communications.send") ? (
                            <ActionForm action={markSentManuallyAction} inline confirm="Only confirm if you sent this exact message to the supplier yourself.">
                              <input type="hidden" name="id" value={n.id} />
                              <input type="hidden" name="messageId" value={msg.id} />
                              <Submit size="sm" variant="ghost">I sent it myself</Submit>
                            </ActionForm>
                          ) : null}
                        </span>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
            {manage ? (
              <div className="src-panel-foot">
                <ActionForm action={addNoteAction} resetOnSuccess>
                  <input type="hidden" name="id" value={n.id} />
                  <div className="src-note-row">
                    <input className="input" name="text" placeholder="Add an internal note (never sent)" aria-label="Internal note" />
                    <Submit variant="default">Add note</Submit>
                  </div>
                </ActionForm>
              </div>
            ) : null}
          </Panel>

          <Panel title="Rounds" flush note="Every offer with the policy check that cleared it">
            {d.rounds.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Round</th>
                      <th>Party</th>
                      <th className="r">Price</th>
                      <th>Reasoning and evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.rounds.map((r) => {
                      const evidence = json.parse<string[]>(r.evidence, []);
                      const check = json.parse<{ reasons?: string[]; requiresApproval?: boolean }>(r.policy_check, {});
                      const terms = json.parse<{ paymentTerms?: string | null; contractMonths?: number | null; exclusivity?: boolean; autoRenewal?: boolean }>(r.terms, {});
                      return (
                        <tr key={r.id}>
                          <td className="tnum">{r.round_no}</td>
                          <td>
                            <span className="src-party">
                              <i className={`src-dot ${r.party === "us" ? "src-dot-us" : ""}`} />
                              {r.party === "us" ? "Margin" : "Supplier"}
                            </span>
                          </td>
                          <td className="r strong">{r.price != null ? usd(r.price, { cents: true }) : <span className="muted">None</span>}</td>
                          <td className="small">
                            <div>{r.rationale}</div>
                            {evidence.length ? <div className="ink2">{evidence.join(" ")}</div> : null}
                            {terms.exclusivity || terms.autoRenewal ? (
                              <div className="neg">
                                Asked for {[terms.exclusivity ? "exclusivity" : null, terms.autoRenewal ? "automatic renewal" : null].filter(Boolean).join(" and ")}
                                {terms.contractMonths ? `, ${terms.contractMonths}-month term` : ""}
                                {terms.paymentTerms ? `, ${terms.paymentTerms}` : ""}
                              </div>
                            ) : null}
                            {check.reasons?.length ? <div className="muted">Policy: {check.reasons.join(" ")}</div> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No rounds yet">Each offer is listed here with the policy check that cleared it.</Empty>
            )}
          </Panel>
        </div>

        {/* Context: the authority a person signed off, the supplier, the strategy and any contract. */}
        <div className="src-neg-context stack">
          <Panel title="Authority">
            <div className="kv">
              <span className="ink2">Volume</span>
              <span>
                {num(n.quantity)} / {n.quantity_period}
              </span>
            </div>
            <div className="kv">
              <span className="ink2">Payment terms</span>
              <span>{n.required_payment_terms}</span>
            </div>
            <div className="kv">
              <span className="ink2">Contract length</span>
              <span>up to {n.max_contract_months} months</span>
            </div>
            <div className="kv">
              <span className="ink2">Rounds used</span>
              <span>
                {d.limits.roundsUsed} of {n.max_rounds}
              </span>
            </div>
            <div className="kv">
              <span className="ink2">Room left to max</span>
              <span>
                {usd(m.remainingAuthorityPerUnit, { cents: true })}/unit, {usd(m.remainingAuthorityAnnual)}/yr
              </span>
            </div>
            <p className="xs muted mt-3">
              {MODES[n.mode].text} {n.mode_authorized_by_name ? `Mode authorized by ${n.mode_authorized_by_name}${n.mode_authorized_at ? ` ${relative(n.mode_authorized_at)}` : ""}.` : ""}
            </p>
            {manage && !terminal ? (
              <div className="mt-3">
                <Reveal label="Change mode" size="sm" variant="ghost">
                  <ActionForm action={changeModeAction}>
                    <input type="hidden" name="id" value={n.id} />
                    <div className="src-mode-list">
                      {(Object.keys(MODES) as (keyof typeof MODES)[]).map((k) => (
                        <label key={k} className="checkline">
                          <input type="radio" name="mode" value={k} defaultChecked={n.mode === k} disabled={k === "delegated" && !can(ctx, "negotiations.delegate")} />
                          <span>
                            <span className="strong">{MODES[k].label}</span>
                            <br />
                            <span className="xs ink2">{MODES[k].text}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    <div className="mt-2">
                      <Submit size="sm" variant="default">
                        Authorize mode
                      </Submit>
                    </div>
                  </ActionForm>
                </Reveal>
              </div>
            ) : null}
          </Panel>
          <Panel title="Supplier">
            <Link href={`/app/suppliers/${d.supplier.id}`} className="strong link-quiet">
              {d.supplier.name}
            </Link>
            <div className="row wrap mt-2">
              <StatusBadge status={d.supplier.status} />
              <RiskBadge risk={d.supplier.risk} />
            </div>
            <ul className="list-plain mt-3 src-tight-list">
              {d.certifications.map((c) => (
                <li key={c.name} className="row-between small">
                  <span>{c.name}</span>
                  <Provenance p={c.provenance} />
                </li>
              ))}
            </ul>
            {d.pattern ? (
              <div className="notice mt-3" data-tone="info">
                <div>
                  <div className="notice-title small">{d.pattern.title}</div>
                  <div className="small">{d.pattern.detail}</div>
                </div>
              </div>
            ) : null}
            {d.request ? (
              <p className="small ink2 mt-3">
                For <Link className="link" href={`/app/requests/${d.request.id}`}>{d.request.reference}</Link>: {d.request.title}
              </p>
            ) : null}
          </Panel>
          {d.allowedConcessions.length || n.strategy ? (
            <Panel title="Strategy">
              {n.strategy ? <p className="small">{n.strategy}</p> : null}
              {d.allowedConcessions.length ? (
                <>
                  <div className="small strong mt-3">Concessions allowed</div>
                  <ul className="small ink2 src-bullets">
                    {d.allowedConcessions.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              <div className="small strong mt-3">Never offered</div>
              <p className="small ink2">{d.policy.prohibitedClauses.map((c) => c.replace(/_/g, " ")).join(", ")}</p>
            </Panel>
          ) : null}
          {d.contract ? (
            <Panel title="Contract">
              <Link className="link" href={`/app/contracts/${d.contract.id}`}>
                {d.contract.reference}: {d.contract.title}
              </Link>
              <div className="mt-2">
                <StatusBadge status={d.contract.status} />
              </div>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}
