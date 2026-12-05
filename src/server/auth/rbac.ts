/**
 * Role-based access control. Roles and their permissions are defined in code,
 * so changes are reviewed in pull requests. Checks always run on the server;
 * the interface only hides what a role cannot do.
 */
export const PERMISSIONS = {
  "suppliers.read": "View suppliers and supplier intelligence",
  "suppliers.manage": "Create and edit suppliers",
  "suppliers.payment_details": "Change supplier payment details",
  "requests.create": "Create purchase requests",
  "sourcing.manage": "Run sourcing events and RFQs",
  "negotiations.manage": "Create and run negotiations",
  "negotiations.delegate": "Authorize Delegated negotiation mode",
  "communications.send": "Send or approve supplier communications",
  "commitments.approve": "Approve prices, awards and purchase orders",
  "contracts.manage": "Upload and review contracts",
  "contracts.execute": "Authorize contract execution",
  "policies.manage": "Change policies, authority and emergency stop",
  "integrations.manage": "Connect mailboxes and other integrations",
  "members.manage": "Invite people, change roles and approval limits, suspend and remove members",
  "agents.run": "Give tasks to AI agents",
  "audit.read": "View audit log",
} as const;
export type Permission = keyof typeof PERMISSIONS;

export const ROLES: Record<string, { name: string; description: string; permissions: Permission[] }> = {
  admin: {
    name: "Administrator",
    description: "Full access, including people, policies and integrations.",
    permissions: Object.keys(PERMISSIONS) as Permission[],
  },
  procurement_manager: {
    name: "Procurement manager",
    description: "Runs sourcing and negotiations; approves commitments within their limit.",
    permissions: [
      "suppliers.read", "suppliers.manage", "requests.create", "sourcing.manage", "negotiations.manage",
      "negotiations.delegate", "communications.send", "commitments.approve", "contracts.manage", "agents.run", "audit.read",
    ],
  },
  buyer: {
    name: "Buyer",
    description: "Creates requests, runs sourcing and drafts negotiations. Cannot approve commitments.",
    permissions: ["suppliers.read", "suppliers.manage", "requests.create", "sourcing.manage", "negotiations.manage", "contracts.manage", "agents.run"],
  },
  finance_approver: {
    name: "Finance approver",
    description: "Approves high-value commitments and contract execution.",
    permissions: ["suppliers.read", "suppliers.payment_details", "commitments.approve", "contracts.execute", "communications.send", "audit.read"],
  },
  viewer: {
    name: "Viewer",
    description: "Read-only access.",
    permissions: ["suppliers.read"],
  },
};

export function permissionsFor(role: string): Permission[] {
  return ROLES[role]?.permissions ?? [];
}

export const ROLE_KEYS = ["admin", "procurement_manager", "buyer", "finance_approver", "viewer"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export function isRole(role: string): role is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(role);
}

export function hasPermission(role: string, permission: Permission): boolean {
  return permissionsFor(role).includes(permission);
}
