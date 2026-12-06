"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui";

/*
 * The hero's product picture: an illustrative Margin workspace built in HTML.
 * Every company, person and figure here is an example, and the caption under the stage says so.
 */

const FEED = [
  { kind: "agent", text: "Scored 14 suppliers for CNC valve housings", when: "09:12" },
  { kind: "agent", text: "Normalised 3 proposals to landed cost", when: "09:14" },
  { kind: "agent", text: "Countered Northgate at $112,400, Net 45", when: "09:20" },
  { kind: "risk", text: "Flagged automatic renewal in clause 12.3", when: "09:26" },
  { kind: "agent", text: "Northgate revised to $116,800, inside the limit", when: "09:41" },
  { kind: "person", text: "Award routed to Dana Ortiz for approval", when: "09:42" },
] as const;

const PROPOSALS = [
  { name: "Northgate Precision", price: "$116,800", lead: "4 wk", score: 86, pick: true },
  { name: "Kessler Machining", price: "$114,200", lead: "9 wk", score: 71, pick: false },
  { name: "Orrin Metalworks", price: "$121,500", lead: "5 wk", score: 78, pick: false },
];

export function HeroStage() {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(4);

  // Live activity: the next entry arrives every few seconds while the stage is on screen.
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(FEED.length);
      return;
    }
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);
    const t = window.setInterval(() => {
      if (!visible || document.hidden) return;
      setShown((n) => (n >= FEED.length ? 3 : n + 1));
    }, 2800);
    return () => {
      io.disconnect();
      window.clearInterval(t);
    };
  }, []);

  // Cursor depth: the floating layers drift a few pixels against the pointer.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fine = window.matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)");
    if (!fine.matches) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--px", x.toFixed(3));
        el.style.setProperty("--py", y.toFixed(3));
      });
    };
    const leave = () => {
      el.style.setProperty("--px", "0");
      el.style.setProperty("--py", "0");
    };
    window.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);

  const feed = FEED.slice(Math.max(0, shown - 4), shown).reverse();

  return (
    <div className="stage" ref={ref} data-stage>
      <div className="stage-tilt" data-stage-tilt>
        <div className="ws" role="img" aria-label="Illustrative Margin workspace: an agent negotiating with Northgate Precision, three proposals compared, a flagged contract clause and an award waiting for a person's approval.">
          <aside className="ws-rail" aria-hidden="true">
            <div className="ws-org">Halden Pumps</div>
            {[
              ["home", "Command Center", false, ""],
              ["layers", "Sourcing", false, ""],
              ["handshake", "Negotiations", true, "3"],
              ["file", "Contracts", false, ""],
              ["check", "Approvals", false, "1"],
            ].map(([icon, label, on, count]) => (
              <div key={label as string} className="ws-nav" data-on={on ? "true" : undefined}>
                <Icon name={icon as "home"} size={14} />
                <span>{label}</span>
                {count ? <b>{count}</b> : null}
              </div>
            ))}
          </aside>

          <div className="ws-main" aria-hidden="true">
            <div className="ws-head">
              <div>
                <div className="ws-crumb">Negotiations</div>
                <div className="ws-title">CNC valve housings, 12-month supply</div>
              </div>
              <span className="ws-pill ws-pill-agent">Agent negotiating</span>
            </div>

            <div className="ws-cols">
              <div className="ws-thread">
                <div className="msg msg-them">
                  <div className="msg-who">Northgate Precision</div>
                  We can do $116,800 on Net 45 and hold the 4-week lead time. We&apos;ll drop the automatic renewal.
                </div>
                <div className="msg msg-agent">
                  <div className="msg-who">
                    <Icon name="spark" size={12} /> Margin negotiation agent
                  </div>
                  Inside your limit of $118,000. Renewal removed, terms improved. Recommending award; it needs Dana&apos;s approval.
                </div>
                <div className="typing">
                  <i />
                  <i />
                  <i />
                  <span>Drafting the summary for approval</span>
                </div>
              </div>

              <div className="ws-compare">
                <div className="ws-sub">Proposal comparison</div>
                <table>
                  <thead>
                    <tr>
                      <th>Supplier</th>
                      <th>Landed</th>
                      <th>Lead</th>
                      <th>Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PROPOSALS.map((p) => (
                      <tr key={p.name} data-pick={p.pick ? "true" : undefined}>
                        <td>{p.name}</td>
                        <td>{p.price}</td>
                        <td>{p.lead}</td>
                        <td>
                          <span className="score">
                            <span style={{ width: `${p.score}%` }} />
                          </span>
                          {p.score}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="ws-corridor">
                  <div className="ws-sub">Offer against authority</div>
                  <div className="corridor-scale">
                    <span>$112k</span>
                    <span>Limit $118k</span>
                    <span>$125k</span>
                  </div>
                  <div className="corridor-track">
                    <span className="corridor-band" />
                    <span className="corridor-limit" />
                    <span className="corridor-dot" style={{ left: "92%" }} data-who="them" />
                    <span className="corridor-dot" style={{ left: "62%" }} data-who="them" />
                    <span className="corridor-dot" style={{ left: "18%" }} data-who="us" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="float float-feed" aria-label="Agent activity">
          <div className="float-head">
            <span className="live">Live</span> Agent activity
          </div>
          <ol>
            {feed.map((f) => (
              <li key={f.text} data-kind={f.kind}>
                <span className="feed-text">{f.text}</span>
                <span className="feed-when">{f.when}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="float float-clause" aria-hidden="true">
          <div className="float-head float-head-risk">
            <Icon name="alert" size={13} /> Clause 12.3 flagged
          </div>
          <p>
            &ldquo;&hellip;shall <mark>renew automatically</mark> for successive twelve-month terms&hellip;&rdquo;
          </p>
          <div className="float-note">Your policy requires renewal by written agreement.</div>
        </div>

        <div className="float float-approve" aria-hidden="true">
          <div className="float-head float-head-person">
            <Icon name="lock" size={13} /> Waiting for a person
          </div>
          <div className="approve-amount">$116,800</div>
          <div className="approve-line">Above the $100,000 approval threshold. Dana Ortiz, procurement manager, limit $250,000.</div>
          <div className="approve-actions">
            <span className="mini-btn mini-btn-primary">Approve</span>
            <span className="mini-btn">Review terms</span>
          </div>
        </div>
      </div>
    </div>
  );
}
