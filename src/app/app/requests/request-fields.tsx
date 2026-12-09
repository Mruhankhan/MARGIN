import { DateInput } from "@/components/client/date-input";
import type { RequestRow } from "@/server/services/procurement";

export const DEPARTMENTS = ["Assembly", "Facilities", "Fabrication", "Finance", "IT", "Logistics", "Maintenance", "Operations", "Quality"];

/** The purchase request form's fields, shared by the new and edit pages. */
export function RequestFields({
  request,
  certs: chosenCerts,
  departments,
  categories,
  certifications,
  policyCertifications,
}: {
  request?: RequestRow;
  certs?: string[];
  departments: string[];
  categories: string[];
  certifications: string[];
  policyCertifications: string[];
}) {
  const r = request;
  const picked = chosenCerts ?? policyCertifications;
  const num = (v: number | null | undefined) => (v == null ? undefined : String(Number(v)));
  return (
    <div className="gov-sections">
      <fieldset className="gov-section" data-tour="request-need">
        <legend className="gov-section-title">What do you need?</legend>
        <div className="form-grid gov-section-fields">
          <label className="field span-2">
            <span className="field-label">Title</span>
            <input className="input" name="title" required minLength={4} maxLength={140} placeholder="Aluminum enclosures, 6061-T6, anodized" defaultValue={r?.title} />
          </label>
          <label className="field">
            <span className="field-label">Category</span>
            <input className="input" name="category" required list="categories" placeholder="Machined metal parts" defaultValue={r?.category} />
            <datalist id="categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span className="field-label">Department</span>
            <select className="select" name="department" required defaultValue={r?.department ?? ""}>
              <option value="" disabled>
                Choose a department
              </option>
              {[...new Set([...departments, ...(r ? [r.department] : [])])].sort().map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Quantity</span>
            <input className="input" name="quantity" type="number" min="1" step="any" required inputMode="decimal" defaultValue={num(r?.quantity)} />
          </label>
          <div className="gov-pair">
            <label className="field">
              <span className="field-label">Unit</span>
              <input className="input" name="unit" defaultValue={r?.unit ?? "units"} required />
            </label>
            <label className="field">
              <span className="field-label">Frequency</span>
              <select className="select" name="recurrence" defaultValue={r?.recurrence ?? "one_time"}>
                <option value="one_time">One time</option>
                <option value="week">Every week</option>
                <option value="month">Every month</option>
                <option value="quarter">Every quarter</option>
                <option value="year">Every year</option>
              </select>
            </label>
          </div>
          <label className="field span-2">
            <span className="field-label">Specifications</span>
            <textarea className="textarea" name="specifications" placeholder="Material, tolerances, finish, packaging, drawings referenced" defaultValue={r?.specifications} />
          </label>
          <label className="field span-2">
            <span className="field-label">Why it’s needed</span>
            <textarea className="textarea gov-textarea-short" name="description" placeholder="Optional context for approvers" defaultValue={r?.description} />
          </label>
        </div>
      </fieldset>
      <fieldset className="gov-section" data-tour="request-requirements">
        <legend className="gov-section-title">Requirements</legend>
        <div className="form-grid gov-section-fields">
          <label className="field">
            <span className="field-label">Needed by</span>
            <DateInput className="input" name="neededBy" defaultValue={r?.needed_by?.slice(0, 10)} />
          </label>
          <label className="field">
            <span className="field-label">Delivery location</span>
            <input className="input" name="deliveryLocation" placeholder="Plant 2, Dock B" defaultValue={r?.delivery_location ?? undefined} />
          </label>
          <label className="field">
            <span className="field-label">Estimated unit price (USD)</span>
            <input className="input" name="estimatedUnitPrice" type="number" min="0" step="any" inputMode="decimal" defaultValue={num(r?.estimated_unit_price)} />
            <span className="field-hint">Your best estimate. With the quantity, it decides who has to approve the request. Never shared with suppliers.</span>
          </label>
          <label className="field">
            <span className="field-label">Budget (total, USD)</span>
            <input className="input" name="budgetTotal" type="number" min="0" step="any" inputMode="decimal" defaultValue={num(r?.budget_total)} />
            <span className="field-hint">Optional. If set, it is used for approval routing instead of the estimate, and proposals over it are flagged. Never shared with suppliers.</span>
          </label>
          <label className="field">
            <span className="field-label">Maximum lead time (days)</span>
            <input className="input" name="maxLeadTimeDays" type="number" min="1" step="1" defaultValue={num(r?.max_lead_time_days)} />
          </label>
          <div className="field span-2">
            <span className="field-label">Required certifications</span>
            <div className="gov-choices">
              {[...new Set([...certifications, ...picked])].sort().map((c) => (
                <label key={c} className="checkline">
                  <input type="checkbox" name="certifications" value={c} defaultChecked={picked.includes(c)} />
                  {c}
                </label>
              ))}
            </div>
            <span className="field-hint">{r ? "The certifications this request requires." : "Certifications required by company policy are pre-selected."}</span>
          </div>
          {r ? null : (
            <label className="checkline span-2">
              <input type="checkbox" name="confirmDuplicate" />
              If Margin finds a similar open request, create this one anyway
            </label>
          )}
        </div>
      </fieldset>
    </div>
  );
}
