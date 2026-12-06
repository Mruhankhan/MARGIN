"use client";

import { useId, useState } from "react";
import { Icon } from "@/components/ui";

/* Illustrative: a workspace's approval threshold and the people whose limits cover what's above it. */

const STEPS = [5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000];

const APPROVERS = [
  { name: "Dana Ortiz", role: "Procurement manager", limit: 250_000 },
  { name: "Farah Haddad", role: "Chief financial officer", limit: 2_000_000 },
];

const ITEMS = [
  { what: "Request: O-ring kits, quarterly reorder", amount: 4_230 },
  { what: "Request: corrugated cartons, 20,000 run", amount: 18_500 },
  { what: "Request: stainless bar, annual supply", amount: 42_000 },
  { what: "Request: CNC valve housings, 12 months", amount: 116_800 },
  { what: "Request: aluminium castings, annual supply", amount: 310_000 },
];

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

export function AuthorityDemo() {
  const [i, setI] = useState(4);
  const id = useId();
  const threshold = STEPS[i];

  return (
    <div className="auth-demo">
      <div className="auth-demo-control">
        <label htmlFor={id} className="auth-demo-label">
          Approval threshold
        </label>
        <output htmlFor={id} className="auth-demo-value">
          {usd(threshold)}
        </output>
        <input
          id={id}
          type="range"
          min={0}
          max={STEPS.length - 1}
          step={1}
          value={i}
          aria-valuetext={usd(threshold)}
          onChange={(e) => setI(Number(e.target.value))}
          className="auth-demo-range"
          style={{ "--fill": `${(i / (STEPS.length - 1)) * 100}%` } as React.CSSProperties}
        />
        <div className="auth-demo-scale" aria-hidden="true">
          <span>$5k</span>
          <span>$500k</span>
        </div>
        <p className="auth-demo-hint">Drag it. Purchase requests above the threshold wait for a person whose approval limit covers them.</p>
      </div>

      <ul className="auth-demo-list" aria-live="polite">
        {ITEMS.map((it) => {
          const above = it.amount > threshold;
          const approver = APPROVERS.find((a) => a.limit >= it.amount);
          return (
            <li key={it.what} data-above={above ? "true" : "false"}>
              <div className="auth-demo-what">
                <span>{it.what}</span>
                <span className="auth-demo-amount">{usd(it.amount)}</span>
              </div>
              <div className="auth-demo-route">
                {above ? (
                  <>
                    <Icon name="lock" size={13} /> Waits for {approver?.name}, {approver?.role.toLowerCase()}
                  </>
                ) : (
                  <>
                    <Icon name="check" size={13} /> Under the threshold. Goes to sourcing and is logged.
                  </>
                )}
              </div>
            </li>
          );
        })}
        <li data-above="true" className="auth-demo-fixed">
          <div className="auth-demo-what">
            <span>Awards, signatures and bank-detail changes</span>
          </div>
          <div className="auth-demo-route">
            <Icon name="lock" size={13} /> Always a person, whatever the threshold
          </div>
        </li>
      </ul>
    </div>
  );
}
