import { extractQuote } from "@/server/domain/quotes";
import type { DraftInput, Intent, IntentResult, LlmProvider } from "./types";

const CATEGORY_WORDS: [RegExp, string][] = [
  [/sensor|proximity|control/i, "Sensors & controls"],
  [/bearing/i, "Bearings"],
  [/seal|o-?ring|gasket/i, "Seals & gaskets"],
  [/carton|packag|box/i, "Packaging"],
  [/steel|bar stock|stainless|raw material/i, "Raw materials"],
  [/casting/i, "Castings"],
  [/component|housing|machin|valve/i, "Machined components"],
  [/fastener|bolt|screw/i, "Fasteners"],
  [/motor|electric|wiring/i, "Electrical"],
  [/coating|finish/i, "Finishing services"],
];

export function classifyDeterministic(command: string): IntentResult {
  const c = command.toLowerCase();
  let intent: Intent = "unknown";
  if (/contract|renewal|expir/.test(c)) intent = "review_expiring_contracts";
  else if (/opportunit|saving|inefficien/.test(c)) intent = "identify_opportunities";
  else if (/negotiat|better price|counter|lower (the )?price/.test(c)) intent = "negotiate";
  else if (/compare|proposal|quotes?\b|bids?/.test(c)) intent = "compare_proposals";
  else if (/reliab|on[- ]time|deliver(y|ies) (performance|reliability)/.test(c) && /supplier/.test(c)) intent = "find_reliable_suppliers";
  else if (/find|discover|source|qualified|suppliers? for/.test(c)) intent = "find_suppliers";
  const supplierMatch = command.match(/with ([A-Z][\w&.]*(?: [A-Z][\w&.]*)*)/) ?? command.match(/supplier ([A-Z0-9][\w]*)/i);
  // A supplier's name can contain a category word ("Apex Components"), so look for the category in the rest of the command.
  const rest = supplierMatch ? command.replace(supplierMatch[1], " ") : command;
  const category = CATEGORY_WORDS.find(([re]) => re.test(rest))?.[1] ?? null;
  const qty = command.match(/\b(\d{1,3}(?:,\d{3})*|\d+)\s+(?:qualified\s+)?(?:suppliers?|units?)/i);
  const days = command.match(/(\d{1,3})\s*days/i);
  const labels: Record<Intent, string> = {
    find_suppliers: "Find qualified suppliers",
    find_reliable_suppliers: "Find suppliers with better delivery reliability",
    compare_proposals: "Compare supplier proposals",
    negotiate: "Prepare a negotiation",
    review_expiring_contracts: "Review contracts nearing expiry",
    identify_opportunities: "Identify purchasing opportunities",
    unknown: "Not recognised",
  };
  return {
    intent,
    category,
    supplierName: supplierMatch ? supplierMatch[1].trim() : null,
    quantity: qty ? Number(qty[1].replace(/,/g, "")) : null,
    days: days ? Number(days[1]) : null,
    interpretation: `${labels[intent]}${category ? ` · ${category}` : ""}`,
  };
}

export function draftDeterministic(d: DraftInput): string {
  const money = `$${d.price.toFixed(2)}`;
  const lines: string[] = [];
  if (d.tone === "opening") lines.push(`Thank you for your proposal for ${d.item}.`);
  else lines.push(`Thank you for your revised position on ${d.item}.`);
  lines.push(
    `For ${d.quantity.toLocaleString("en-US")} units per ${d.period} over ${d.contractMonths} months, we can proceed at ${money} per unit on ${d.paymentTerms} terms.`,
  );
  if (d.rejectTerms.length) {
    lines.push(`We are not able to accept ${d.rejectTerms.join(" or ")}; the agreement would need to be non-exclusive and expire at the end of the term unless both parties agree in writing to renew.`);
  } else {
    lines.push("The agreement would be non-exclusive, with no automatic renewal.");
  }
  if (d.evidence.length && d.tone !== "final") lines.push("This reflects our current purchasing history and competing proposals we have received.");
  lines.push("We would be glad to share a rolling forecast to support your planning.");
  return lines.join(" ");
}

export const deterministicProvider: LlmProvider = {
  name: "deterministic",
  async classifyIntent(command) {
    return classifyDeterministic(command);
  },
  async extractQuote(text) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { flags, ...rest } = extractQuote(text);
    return rest;
  },
  async draftMessage(input) {
    return draftDeterministic(input);
  },
};
