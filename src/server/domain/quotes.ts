/**
 * Deterministic quotation extraction from untrusted supplier text.
 * The LLM path (when configured) produces the same shape and is validated
 * with the same schema; anything not found stays null rather than guessed.
 */
import { scanUntrustedText, type SecurityFlag } from "./security";

export interface ExtractedQuote {
  unitPrice: number | null;
  quantity: number | null;
  shipping: number | null;
  taxesFees: number | null;
  moq: number | null;
  paymentTerms: string | null;
  deliveryDays: number | null;
  warrantyMonths: number | null;
  certifications: string[];
  conditions: string;
  flags: SecurityFlag[];
}

const num = (s: string | undefined) => (s ? Number(s.replace(/,/g, "")) : null);
const KNOWN_CERTS = ["ISO 9001", "IATF 16949", "ISO 14001", "AS9100", "ISO 13485", "RoHS", "REACH", "UL"];

export function extractQuote(text: string): ExtractedQuote {
  const t = text.replace(/\s+/g, " ");
  const unit = t.match(/\$\s?([\d,]+(?:\.\d{1,4})?)\s*(?:usd\s*)?(?:per|\/|each|ea\b|a)\s*(?:unit|piece|pc|each)?/i) ?? t.match(/unit price[^$\d]{0,20}\$?\s?([\d,]+(?:\.\d{1,4})?)/i);
  const qty = t.match(/(?:quantity|qty|for)\s*(?:of)?\s*:?\s*([\d,]{3,})\s*(?:units|pcs|pieces)/i);
  const ship = t.match(/(?:shipping|freight|delivery charge)[^$\d]{0,25}\$?\s?([\d,]+(?:\.\d{2})?)/i);
  const freeShip = /free (shipping|freight)|shipping included|freight included|delivered duty paid/i.test(t);
  const tax = t.match(/(?:tax(?:es)?|fees|duties)[^$\d]{0,25}\$?\s?([\d,]+(?:\.\d{2})?)/i);
  const moq = t.match(/(?:moq|minimum order(?: quantity)?)\s*(?:of|is|:)?\s*([\d,]+)/i);
  const net = t.match(/net\s*(\d{1,3})/i);
  const lead = t.match(/(?:lead time|delivery|ship(?:s|ping)? within|deliver(?:ed)? in)\D{0,15}(\d{1,3})\s*(business |working |calendar )?(days|weeks)/i);
  const warranty = t.match(/(\d{1,2})[- ]?(month|year)s?\s*warranty|warranty (?:of|period:?)\s*(\d{1,2})\s*(month|year)s?/i);
  const certs = KNOWN_CERTS.filter((c) => t.toLowerCase().includes(c.toLowerCase()));
  const conditions: string[] = [];
  if (/exclusiv/i.test(t)) conditions.push("Requests exclusivity.");
  if (/auto(matic)?[- ]?renew/i.test(t)) conditions.push("Automatic renewal.");
  if (/valid (for|until)/i.test(t)) conditions.push(t.match(/valid (for|until)[^.]{0,40}/i)![0] + ".");

  let deliveryDays: number | null = null;
  if (lead) deliveryDays = Number(lead[1]) * (lead[3].toLowerCase().startsWith("week") ? 7 : 1);
  let warrantyMonths: number | null = null;
  if (warranty) {
    const n = Number(warranty[1] ?? warranty[3]);
    warrantyMonths = (warranty[2] ?? warranty[4]).toLowerCase().startsWith("year") ? n * 12 : n;
  }
  return {
    unitPrice: unit ? num(unit[1]) : null,
    quantity: qty ? num(qty[1]) : null,
    shipping: freeShip ? 0 : ship ? num(ship[1]) : null,
    taxesFees: tax ? num(tax[1]) : null,
    moq: moq ? num(moq[1]) : null,
    paymentTerms: net ? `Net ${net[1]}` : /in advance|prepay/i.test(t) ? "Payment in advance" : null,
    deliveryDays,
    warrantyMonths,
    certifications: certs,
    conditions: conditions.join(" "),
    flags: scanUntrustedText(text),
  };
}
