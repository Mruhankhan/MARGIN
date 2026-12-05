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
  { provider: "sandbox_email", name: "Sandbox outbox", category: "email", description: "Stores outbound supplier messages for review. Never delivers.", implemented: true, setup: "Active by default in every workspace." },
  { provider: "gmail", name: "Gmail", category: "email", description: "Read supplier threads and send approved messages.", implemented: false, setup: "Requires Google OAuth client (GMAIL_OAUTH_CLIENT_ID) and a connected mailbox." },
  { provider: "outlook", name: "Microsoft Outlook", category: "email", description: "Read supplier threads and send approved messages via Microsoft Graph.", implemented: false, setup: "Requires an Entra app registration (MS_GRAPH_CLIENT_ID)." },
  { provider: "anthropic", name: "Claude (Anthropic)", category: "ai", description: "Language understanding for commands, quote extraction and message drafting.", implemented: true, setup: "Set ANTHROPIC_API_KEY and MERIDIAN_MODEL on the server. Without it Meridian uses deterministic rules." },
  { provider: "sap", name: "SAP S/4HANA", category: "erp", description: "Import purchase orders, goods receipts and vendor master.", implemented: false, setup: "Adapter interface defined; connector not built." },
  { provider: "oracle", name: "Oracle Fusion", category: "erp", description: "Import purchase orders and suppliers.", implemented: false, setup: "Adapter interface defined; connector not built." },
  { provider: "netsuite", name: "NetSuite", category: "erp", description: "Sync vendors, POs and item receipts.", implemented: false, setup: "Adapter interface defined; connector not built." },
  { provider: "quickbooks", name: "QuickBooks", category: "accounting", description: "Bills and vendor payments for spend analysis.", implemented: false, setup: "Adapter interface defined; connector not built." },
  { provider: "xero", name: "Xero", category: "accounting", description: "Bills and vendor payments for spend analysis.", implemented: false, setup: "Adapter interface defined; connector not built." },
  { provider: "docusign", name: "DocuSign", category: "esignature", description: "Send authorized contracts for signature.", implemented: false, setup: "Adapter interface defined; connector not built. Contracts stop at 'authorized for signature'." },
  { provider: "sharepoint", name: "SharePoint / OneDrive", category: "documents", description: "Import contracts from document libraries.", implemented: false, setup: "Adapter interface defined; connector not built." },
  { provider: "supplier_directory", name: "External supplier directory", category: "discovery", description: "Search third-party supplier databases with source references.", implemented: false, setup: "No provider selected. Discovery uses your own supplier records until one is connected." },
];
