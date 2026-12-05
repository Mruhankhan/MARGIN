/** Catalogue of integration adapters. Status shown in the UI comes from the database and environment, never assumed. */
export interface IntegrationDef {
  provider: string;
  name: string;
  category: "email" | "erp" | "accounting" | "esignature" | "documents" | "discovery" | "ai";
  description: string;
  implemented: boolean;
  setup: string;
}

export const INTEGRATIONS: IntegrationDef[] = [
  { provider: "gmail", name: "Gmail", category: "email", description: "Send RFQs and approved negotiation messages from a Google Workspace or Gmail mailbox, and bring supplier replies back into Margin.", implemented: true, setup: "Needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY on the server, with the Gmail API enabled. An administrator then connects a mailbox here." },
  { provider: "outlook", name: "Microsoft Outlook", category: "email", description: "Send and receive supplier email through Microsoft 365 using Microsoft Graph.", implemented: true, setup: "Needs MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY on the server. An administrator then connects a mailbox here." },
  { provider: "anthropic", name: "Claude (Anthropic)", category: "ai", description: "Language understanding for commands, quote extraction and message drafting.", implemented: true, setup: "Set ANTHROPIC_API_KEY and MARGIN_MODEL on the server. Without it Margin uses deterministic rules." },
  { provider: "opencorporates", name: "OpenCorporates", category: "discovery", description: "Look up registered companies by name when adding a supplier. Results are registry records, not verified supplier capabilities.", implemented: true, setup: "Set OPENCORPORATES_API_TOKEN on the server." },
  { provider: "sap", name: "SAP S/4HANA", category: "erp", description: "Import purchase orders, goods receipts and vendor master.", implemented: false, setup: "Not available yet." },
  { provider: "oracle", name: "Oracle Fusion", category: "erp", description: "Import purchase orders and suppliers.", implemented: false, setup: "Not available yet." },
  { provider: "netsuite", name: "NetSuite", category: "erp", description: "Sync vendors, purchase orders and item receipts.", implemented: false, setup: "Not available yet." },
  { provider: "quickbooks", name: "QuickBooks", category: "accounting", description: "Bills and vendor payments for spend analysis.", implemented: false, setup: "Not available yet." },
  { provider: "xero", name: "Xero", category: "accounting", description: "Bills and vendor payments for spend analysis.", implemented: false, setup: "Not available yet." },
  { provider: "docusign", name: "DocuSign", category: "esignature", description: "Send authorized contracts for signature.", implemented: false, setup: "Not available yet. Contracts stop at 'authorized for signature'." },
];
