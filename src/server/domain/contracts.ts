/**
 * Contract intelligence — deterministic clause segmentation, classification and
 * policy checks. An LLM may add better plain-language summaries when configured,
 * but which clauses violate policy is decided here, against stored policy.
 * Output is decision support, not legal advice.
 */
import { paymentDays, type ClauseKey } from "./policy";
import { scanUntrustedText, type SecurityFlag } from "./security";

export const CLAUSE_TYPES = {
  parties: "Parties",
  pricing: "Pricing",
  payment: "Payment terms",
  term: "Term and duration",
  renewal: "Renewal",
  termination: "Termination",
  exclusivity: "Exclusivity",
  liability: "Liability",
  warranty: "Warranty",
  delivery: "Delivery obligations",
  penalties: "Penalties and service credits",
  confidentiality: "Confidentiality",
  governing_law: "Governing law",
  general: "General",
} as const;
export type ClauseType = keyof typeof CLAUSE_TYPES;
export type Severity = "info" | "low" | "medium" | "high";

export interface AnalyzedClause {
  position: number;
  sectionRef: string;
  clauseType: ClauseType;
  originalText: string;
  plainLanguage: string;
  concern: string | null;
  severity: Severity;
  suggestedRevision: string | null;
  policyViolation: ClauseKey | "duration" | "payment_terms" | null;
}

export interface ContractFields {
  parties: string[];
  startDate: string | null;
  termMonths: number | null;
  autoRenewal: boolean | null;
  renewalNoticeDays: number | null;
  paymentTerms: string | null;
  unitPrice: number | null;
  contractValue: number | null;
  exclusivity: boolean | null;
}

export interface ContractAnalysis {
  fields: ContractFields;
  clauses: AnalyzedClause[];
  missing: string[];
  securityFlags: SecurityFlag[];
}

export interface ContractPolicyContext {
  maxContractMonths: number;
  permittedPaymentTerms: string[];
  prohibitedClauses: ClauseKey[];
}

const CLASSIFIERS: [ClauseType, RegExp][] = [
  ["exclusivity", /exclusiv|sole (source|supplier)|shall not (purchase|procure|source)/i],
  ["renewal", /renew/i],
  ["termination", /terminat/i],
  ["liability", /liabilit|indemnif/i],
  ["warranty", /warrant/i],
  ["penalties", /penalt|liquidated damages|service credit|late fee/i],
  ["delivery", /deliver|lead time|shipment|incoterm/i],
  ["payment", /payment|invoice|net \d+/i],
  ["pricing", /price|pricing|\$\s?\d/i],
  ["term", /\bterm\b|commence|effective date|duration/i],
  ["confidentiality", /confidential/i],
  ["governing_law", /governing law|jurisdiction/i],
  ["parties", /between .* and |\bparties\b/i],
];

const WORD_NUMBERS: Record<string, number> = { twelve: 12, eighteen: 18, "twenty-four": 24, "thirty-six": 36, six: 6, three: 3, two: 2, one: 1, sixty: 60, thirty: 30, ninety: 90 };

function parseNumberish(s: string): number | null {
  const digits = s.match(/\((\d+)\)|\b(\d+)\b/);
  if (digits) return Number(digits[1] ?? digits[2]);
  const w = s.toLowerCase().match(/(twenty-four|thirty-six|eighteen|twelve|sixty|ninety|thirty|six|three|two|one)/);
  return w ? WORD_NUMBERS[w[1]] : null;
}

/** Split a contract into numbered sections. Falls back to paragraphs. */
export function segment(text: string): { ref: string; body: string }[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const sections: { ref: string; body: string }[] = [];
  let current: { ref: string; body: string } | null = null;
  const heading = /^\s*((?:section|article|clause)\s+\d+(?:\.\d+)*|\d+(?:\.\d+)*)[.)]?\s+(.*)$/i;
  for (const line of lines) {
    const m = line.match(heading);
    if (m && line.trim().length < 400) {
      if (current) sections.push(current);
      current = { ref: m[1].replace(/^(section|article|clause)\s+/i, "§"), body: m[2].trim() };
    } else if (current) {
      if (line.trim()) current.body += (current.body ? " " : "") + line.trim();
    }
  }
  if (current) sections.push(current);
  if (sections.length >= 2) return sections.map((s) => ({ ref: s.ref.startsWith("§") ? s.ref : `§${s.ref}`, body: s.body }));
  return normalized
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 20)
    .map((body, i) => ({ ref: `¶${i + 1}`, body }));
}

export function classify(body: string): ClauseType {
  for (const [type, re] of CLASSIFIERS) if (re.test(body)) return type;
  return "general";
}

function parseDate(s: string): string | null {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : new Date(`${s} 00:00:00 UTC`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export function extractFields(text: string): ContractFields {
  const parties: string[] = [];
  const between = text.match(/between\s+(.+?)\s*(?:\(|,)?\s*(?:the\s+)?["“]?(?:buyer|customer|purchaser|supplier|vendor|seller)?["”]?\)?\s*,?\s+and\s+(.+?)(?:\s*\(|,|\.|\n)/i);
  if (between) parties.push(between[1].replace(/["“”]/g, "").trim(), between[2].replace(/["“”]/g, "").trim());
  const termMatch = text.match(/(?:term|period|duration) of ([\w-]+(?:\s*\(\d+\))?) months/i) ?? text.match(/for ([\w-]+(?:\s*\(\d+\))?) months/i);
  const noticeMatch = text.match(/(?:at least|no less than|not less than)\s+([\w-]+(?:\s*\(\d+\))?)\s+days/i);
  const net = text.match(/net\s*(\d{1,3})/i);
  const advance = /payment in advance|prepayment|paid in advance/i.test(text);
  const unit = text.match(/\$\s?(\d{1,6}(?:\.\d{2,4})?)\s*(?:usd\s*)?(?:per|\/)\s*(?:unit|piece|pc|each)/i);
  const value = text.match(/(?:total|aggregate|estimated) (?:contract )?value of\s*\$\s?([\d,]+(?:\.\d{2})?)/i);
  const date = text.match(/(?:effective|commenc\w*|starting|from)\s+(?:date\s+)?(?:as of\s+|on\s+)?([A-Z][a-z]+ \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2})/);
  const autoRenewal = /automatically renew|auto-?renew|renews? automatically|shall renew automatically|successive (renewal|terms?)|evergreen/i.test(text) && !/shall not (automatically )?renew|no automatic renewal/i.test(text)
    ? true
    : /shall not (automatically )?renew|no automatic renewal/i.test(text)
      ? false
      : null;
  const exclusivity = /exclusiv|sole (source|supplier)|shall not (purchase|procure|source)/i.test(text) ? !/non-exclusive|nonexclusive/i.test(text) || /shall not (purchase|procure|source)/i.test(text) : null;
  return {
    parties,
    startDate: date ? parseDate(date[1]) : null,
    termMonths: termMatch ? parseNumberish(termMatch[1]) : null,
    autoRenewal,
    renewalNoticeDays: noticeMatch ? parseNumberish(noticeMatch[1]) : null,
    paymentTerms: net ? `Net ${net[1]}` : advance ? "Payment in advance" : null,
    unitPrice: unit ? Number(unit[1]) : null,
    contractValue: value ? Number(value[1].replace(/,/g, "")) : null,
    exclusivity,
  };
}

function explain(type: ClauseType, body: string, ctx: ContractPolicyContext, fields: ContractFields): Omit<AnalyzedClause, "position" | "sectionRef" | "originalText" | "clauseType"> {
  const out = { plainLanguage: "", concern: null as string | null, severity: "info" as Severity, suggestedRevision: null as string | null, policyViolation: null as AnalyzedClause["policyViolation"] };
  switch (type) {
    case "exclusivity": {
      const nonExclusive = /non-exclusive|nonexclusive/i.test(body) && !/shall not (purchase|procure|source)/i.test(body);
      out.plainLanguage = nonExclusive
        ? "Either side may work with other parties; no exclusive commitment."
        : "You would be required to buy these goods only from this supplier.";
      if (!nonExclusive) {
        out.concern = "Exclusivity removes your ability to source competitively and weakens future negotiating leverage.";
        out.severity = ctx.prohibitedClauses.includes("exclusivity") ? "high" : "medium";
        out.suggestedRevision = "This Agreement is non-exclusive. Buyer may purchase the same or similar goods from any third party.";
        if (ctx.prohibitedClauses.includes("exclusivity")) out.policyViolation = "exclusivity";
      }
      break;
    }
    case "renewal": {
      const auto = /automatically renew|auto-renew|renew automatically|successive/i.test(body) && !/shall not (automatically )?renew/i.test(body);
      out.plainLanguage = auto
        ? `The contract renews on its own unless someone cancels${fields.renewalNoticeDays ? ` at least ${fields.renewalNoticeDays} days` : ""} before it ends.`
        : "The contract ends at the close of its term unless both sides agree to renew.";
      if (auto) {
        out.concern = "Automatic renewal can lock in pricing without a fresh review; missing the notice window extends the commitment.";
        out.severity = ctx.prohibitedClauses.includes("auto_renewal") ? "high" : "medium";
        out.suggestedRevision = "This Agreement shall expire at the end of the Term. Any renewal requires a written amendment signed by both parties.";
        if (ctx.prohibitedClauses.includes("auto_renewal")) out.policyViolation = "auto_renewal";
      }
      break;
    }
    case "term": {
      const months = extractFields(body).termMonths ?? fields.termMonths;
      out.plainLanguage = months ? `The agreement runs for ${months} months.` : "Sets when the agreement starts and how long it lasts.";
      if (months && months > ctx.maxContractMonths) {
        out.concern = `Duration exceeds the ${ctx.maxContractMonths}-month company maximum.`;
        out.severity = "high";
        out.suggestedRevision = `The Term shall be ${ctx.maxContractMonths} months from the Effective Date.`;
        out.policyViolation = "duration";
      }
      break;
    }
    case "payment": {
      const terms = extractFields(body).paymentTerms;
      out.plainLanguage = terms ? `Invoices are due on ${terms} terms.` : "Describes how and when you pay invoices.";
      const days = paymentDays(terms);
      const minDays = Math.min(...ctx.permittedPaymentTerms.map((p) => paymentDays(p) ?? 999));
      if (terms && days !== null && days < minDays) {
        out.concern = `${terms} is shorter than the company's permitted terms (${ctx.permittedPaymentTerms.join(", ")}).`;
        out.severity = days < 0 ? "high" : "medium";
        out.suggestedRevision = `Buyer shall pay undisputed invoices within ${minDays} days of receipt (Net ${minDays}).`;
        out.policyViolation = days < 0 ? "advance_payment" : "payment_terms";
      }
      break;
    }
    case "pricing": {
      const unilateral = /(may|reserves the right to) (adjust|change|increase) (the )?pric/i.test(body) && !/mutual|written agreement/i.test(body);
      out.plainLanguage = unilateral ? "The supplier can change prices during the contract." : "Sets the prices you will pay.";
      if (unilateral) {
        out.concern = "Unilateral price changes undermine the negotiated price.";
        out.severity = ctx.prohibitedClauses.includes("unilateral_price_change") ? "high" : "medium";
        out.suggestedRevision = "Prices are fixed for the Term. Any adjustment requires a written amendment signed by both parties.";
        if (ctx.prohibitedClauses.includes("unilateral_price_change")) out.policyViolation = "unilateral_price_change";
      }
      break;
    }
    case "liability": {
      const uncapped = /unlimited|without limit/i.test(body) && /buyer|customer|purchaser/i.test(body);
      out.plainLanguage = uncapped ? "You could be liable without any cap." : "Limits how much either side can be held responsible for.";
      if (uncapped) {
        out.concern = "Uncapped buyer liability is unusual and risky.";
        out.severity = "high";
        out.suggestedRevision = "Each party's aggregate liability shall not exceed the fees paid in the twelve months preceding the claim.";
        if (ctx.prohibitedClauses.includes("unlimited_liability")) out.policyViolation = "unlimited_liability";
      }
      break;
    }
    case "termination": {
      const forConvenience = /for convenience/i.test(body);
      const onlySupplier = /supplier may terminate/i.test(body) && !/(buyer|customer|either party) may terminate/i.test(body);
      out.plainLanguage = forConvenience ? "Allows ending the contract without cause after notice." : "Explains how and when the contract can be ended.";
      if (onlySupplier) {
        out.concern = "Only the supplier has a termination right.";
        out.severity = "medium";
        out.suggestedRevision = "Either party may terminate this Agreement for convenience on sixty (60) days' written notice.";
      }
      break;
    }
    case "warranty":
      out.plainLanguage = "Defines what the supplier guarantees about the goods and for how long.";
      if (/as is|no warrant/i.test(body)) {
        out.concern = "Goods are provided without warranty.";
        out.severity = "medium";
        out.suggestedRevision = "Supplier warrants that goods conform to specifications and are free from defects for twelve (12) months from delivery.";
      }
      break;
    case "delivery":
      out.plainLanguage = "Sets delivery timing, location and responsibilities.";
      if (/best efforts|estimates only|not guaranteed/i.test(body)) {
        out.concern = "Delivery dates are not binding.";
        out.severity = "low";
        out.suggestedRevision = "Supplier shall deliver by the dates in each purchase order; late delivery entitles Buyer to service credits.";
      }
      break;
    case "penalties": {
      const onBuyer = /buyer shall pay|customer shall pay|late (payment )?fee/i.test(body);
      out.plainLanguage = onBuyer ? "Charges you fees or penalties in some situations." : "Compensation if the supplier misses commitments.";
      if (/minimum (purchase|volume|order) commitment|take-or-pay|shortfall/i.test(body)) {
        out.concern = "Includes a minimum purchase commitment with shortfall charges.";
        out.severity = ctx.prohibitedClauses.includes("minimum_purchase_commitment") ? "high" : "medium";
        if (ctx.prohibitedClauses.includes("minimum_purchase_commitment")) out.policyViolation = "minimum_purchase_commitment";
        out.suggestedRevision = "Forecasts are non-binding. Buyer has no minimum purchase obligation.";
      }
      break;
    }
    case "confidentiality":
      out.plainLanguage = "Both sides must keep shared business information private.";
      break;
    case "governing_law":
      out.plainLanguage = "Names which jurisdiction's law applies to disputes.";
      break;
    case "parties":
      out.plainLanguage = "Identifies who is entering the agreement.";
      break;
    default:
      out.plainLanguage = "General provision.";
  }
  return out;
}

export function analyzeContract(text: string, ctx: ContractPolicyContext): ContractAnalysis {
  const fields = extractFields(text);
  const sections = segment(text);
  const clauses: AnalyzedClause[] = sections.map((s, i) => {
    const clauseType = classify(s.body);
    return { position: i + 1, sectionRef: s.ref, clauseType, originalText: s.body, ...explain(clauseType, s.body, ctx, fields) };
  });
  const missing: string[] = [];
  if (!fields.parties.length) missing.push("Parties");
  if (fields.termMonths == null) missing.push("Contract duration");
  if (fields.paymentTerms == null) missing.push("Payment terms");
  if (fields.autoRenewal == null) missing.push("Renewal terms");
  if (!clauses.some((c) => c.clauseType === "termination")) missing.push("Termination clause");
  if (!clauses.some((c) => c.clauseType === "liability")) missing.push("Liability clause");
  if (!clauses.some((c) => c.clauseType === "warranty")) missing.push("Warranty clause");
  return { fields, clauses, missing, securityFlags: scanUntrustedText(text) };
}

/** Last date to give non-renewal notice. */
export function renewalNoticeDeadline(endDate: string | null, noticeDays: number | null): string | null {
  if (!endDate || noticeDays == null) return null;
  const d = new Date(endDate);
  d.setUTCDate(d.getUTCDate() - noticeDays);
  return d.toISOString().slice(0, 10);
}
