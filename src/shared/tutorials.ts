/**
 * Margin's guided tutorials: the full first-run tour and one guide per area.
 *
 * Steps point at real elements on real pages through `data-tour` attributes.
 * The tour only navigates and explains: it never submits a form, sends a message,
 * approves anything or signs a contract. Examples shown in a step are labelled
 * as examples and are never written to the workspace.
 */

export type TutorialId = "tour" | "requests" | "suppliers" | "negotiations" | "contracts" | "approvals";
export type ExampleKind = "corridor" | "clause" | "routing" | "flow";

export interface TutorialStep {
  /** Page the step lives on. Omit for a step that can show on any page (the welcome). */
  route?: string;
  /** Value of the data-tour attribute to spotlight. Omit for a centred card. */
  target?: string;
  title: string;
  /** What this is and what it does. */
  body: string;
  /** Why it matters to procurement. */
  why?: string;
  /** What to do now. */
  action?: string;
  /** The step finishes when the person clicks the spotlighted control (a link to the next step's page). */
  clickToAdvance?: boolean;
  /** Skip the step when its element isn't on screen (a hidden sidebar on phones, a control the person's role doesn't have). */
  optional?: boolean;
  example?: ExampleKind;
}

export interface Chapter {
  id: Exclude<TutorialId, "tour">;
  label: string;
  steps: TutorialStep[];
}

const WELCOME: TutorialStep = {
  title: "Welcome to Margin",
  body: "Margin runs procurement from the first request to a signed contract, with AI that works inside the limits your people set.",
  why: "This tour uses your real pages and takes about three minutes. Nothing is sent, bought or signed while it runs.",
  example: "flow",
};

export const CHAPTERS: Chapter[] = [
  {
    id: "requests",
    label: "Requests",
    steps: [
      {
        route: "/app/requests",
        target: "new-request",
        title: "Every purchase starts as a request",
        body: "A request records what your team needs, how many, by when and roughly what it costs.",
        why: "Structured requests replace email threads, so spend is visible and routed by your rules before anyone commits money.",
        action: "Click New request to open the form.",
        clickToAdvance: true,
        optional: true,
      },
      {
        route: "/app/requests/new",
        target: "request-need",
        title: "Describe the need in plain terms",
        body: "Title, category, quantity and specifications. Margin checks for a similar open request and uses these details to draft the RFQ suppliers receive.",
        why: "Clear specifications are what make quotes comparable later.",
        action: "Look through the fields. Nothing is submitted during the tour.",
      },
      {
        route: "/app/requests/new",
        target: "request-requirements",
        title: "Price and deadline decide the route",
        body: "Quantity times the estimated unit price is checked against your approval threshold. Above it, the request waits for someone with a high enough limit.",
        why: "The budget stays internal and is never shared with suppliers, so it can't anchor their price.",
      },
      {
        route: "/app/requests",
        target: "requests-table",
        title: "See where every request stands",
        body: "Status tabs, needed-by countdowns, the requester and the supplier in negotiation, all in one list. Open a request to follow it from approval to award.",
        why: "Late or stuck requests show up here before they become rush orders.",
      },
    ],
  },
  {
    id: "suppliers",
    label: "Suppliers",
    steps: [
      {
        route: "/app/suppliers",
        target: "suppliers-table",
        title: "One record for every supplier",
        body: "Status from prospect to preferred, risk, twelve months of spend and a score built only from facts you can trace: delivery records, quotes, certificates.",
        why: "Decisions rest on evidence rather than memory, and a missing fact lowers confidence instead of being guessed.",
      },
      {
        route: "/app/suppliers",
        target: "add-supplier",
        title: "Add the companies you buy from",
        body: "Give each supplier a contact email. RFQs and negotiation messages go to that address, and replies come back into Margin.",
        optional: true,
      },
      {
        route: "/app/comparisons",
        target: "comparisons",
        title: "Compare proposals on landed cost",
        body: "Every quote is normalized to the full quantity, including freight and terms, and scored on the same weights. Missing information is called out, not filled in.",
        why: "The cheapest unit price is often not the cheapest supplier.",
      },
    ],
  },
  {
    id: "negotiations",
    label: "Negotiations",
    steps: [
      {
        route: "/app/negotiations",
        target: "negotiations-table",
        title: "AI negotiation inside a corridor",
        body: "Each negotiation runs inside a price corridor a person signed off: a target, a hard maximum, required terms and a round limit. Margin reads each supplier quote and counters only inside it.",
        why: "You get the persistence of an agent without handing over the decision. An offer outside the corridor stops and waits for a person.",
        example: "corridor",
      },
      {
        route: "/app/negotiations",
        target: "new-negotiation",
        title: "You choose how much Margin does",
        body: "Copilot drafts and a person sends. Assisted sends each counteroffer after a person approves it. Delegated counters inside the corridor on its own. Accepting an offer always needs a person.",
        optional: true,
      },
      {
        route: "/app/activity",
        target: "activity",
        title: "Every agent step is on the record",
        body: "AI Activity shows each task, which agent worked on it, what it produced and under whose authority. The audit log is append-only.",
        why: "When a supplier or auditor asks why, the answer is already written down.",
      },
    ],
  },
  {
    id: "contracts",
    label: "Contracts",
    steps: [
      {
        route: "/app/contracts",
        target: "contracts-table",
        title: "Contract Intelligence reads every clause",
        body: "Clauses are classified and checked against your policy. Renewal and notice deadlines are tracked, and terms you prohibit are flagged before anyone signs.",
        why: "Automatic renewals and missed notice periods are some of the most expensive mistakes in procurement.",
        example: "clause",
      },
      {
        route: "/app/contracts",
        target: "upload-contract",
        title: "Bring in an agreement",
        body: "Upload a PDF, DOCX or text file. Margin extracts the key terms, lists anything it could not find in the document, and a person reviews each clause.",
        optional: true,
      },
    ],
  },
  {
    id: "approvals",
    label: "Approvals",
    steps: [
      {
        route: "/app/approvals",
        target: "approvals-list",
        title: "A person decides what AI can't",
        body: "Spending above the threshold, prohibited terms and contract execution all wait here. Each item shows the amount, the reason and the permission it needs.",
        why: "You can approve only up to your own limit. Anything larger is routed to someone whose limit covers it.",
        example: "routing",
      },
      {
        route: "/app/policies",
        target: "policy-limits",
        title: "Your rules, enforced on every action",
        body: "Approval threshold, spending ceilings, contract length and how much authority the AI has. Every change creates a new policy version.",
        why: "Agents read these limits before every step. A supplier's message can never change them.",
      },
      {
        route: "/app/policies",
        target: "you",
        title: "Your limit travels with you",
        body: "Your role and approval limit are shown under your name. Administrators set them on the People page.",
        optional: true,
      },
    ],
  },
];

const FINISH: Pick<Chapter, "label" | "steps"> = {
  label: "Putting it together",
  steps: [
    {
      route: "/app",
      target: "home-decisions",
      title: "Everything meets in the Command Center",
      body: "Request, suppliers, comparison, negotiation, approval, contract. Whenever the workflow needs a person, it lands here as a decision.",
      why: "Start each day here: what needs you, what is in negotiation, and what renews soon.",
      example: "flow",
    },
    {
      route: "/app",
      target: "help",
      title: "Help is always one click away",
      body: "Open Help to replay this tour, continue where you stopped, or take the guide for the page you are on.",
      action: "That's the tour. Finish to start working.",
    },
  ],
};

export interface TourChapterInfo {
  label: string;
  start: number;
  length: number;
}

export interface Tutorial {
  id: TutorialId;
  title: string;
  summary: string;
  steps: TutorialStep[];
  /** For the full tour: its parts, for the progress indicator. */
  parts: TourChapterInfo[];
}

function build(): Record<TutorialId, Tutorial> {
  const parts: TourChapterInfo[] = [];
  const steps: TutorialStep[] = [WELCOME];
  for (const c of [...CHAPTERS, FINISH]) {
    parts.push({ label: c.label, start: steps.length, length: c.steps.length });
    steps.push(...c.steps);
  }
  // The welcome belongs to the first part.
  parts[0].start = 0;
  parts[0].length += 1;
  const out = {
    tour: { id: "tour", title: "The Margin tour", summary: "The whole workflow, from request to signed contract.", steps, parts },
  } as Record<TutorialId, Tutorial>;
  const summaries: Record<Chapter["id"], string> = {
    requests: "Create a request and follow it to an approved supplier.",
    suppliers: "Supplier records, evidence-based scores and proposal comparison.",
    negotiations: "How Margin negotiates inside limits a person set.",
    contracts: "Clause review, renewals and notice deadlines.",
    approvals: "Approval limits, permissions and policy.",
  };
  for (const c of CHAPTERS) {
    out[c.id] = { id: c.id, title: c.label, summary: summaries[c.id], steps: c.steps, parts: [{ label: c.label, start: 0, length: c.steps.length }] };
  }
  return out;
}

export const TUTORIALS = build();
export const TUTORIAL_IDS = Object.keys(TUTORIALS) as TutorialId[];
export const GUIDE_IDS = CHAPTERS.map((c) => c.id);

export function isTutorialId(v: string): v is TutorialId {
  return (TUTORIAL_IDS as string[]).includes(v);
}

/** The guide for a page, from its path: /app/requests/new → requests. */
export function guideForPath(pathname: string): Exclude<TutorialId, "tour"> | null {
  const map: [string, Exclude<TutorialId, "tour">][] = [
    ["/app/requests", "requests"],
    ["/app/suppliers", "suppliers"],
    ["/app/comparisons", "suppliers"],
    ["/app/discovery", "suppliers"],
    ["/app/negotiations", "negotiations"],
    ["/app/contracts", "contracts"],
    ["/app/approvals", "approvals"],
    ["/app/policies", "approvals"],
  ];
  return map.find(([p]) => pathname === p || pathname.startsWith(p + "/"))?.[1] ?? null;
}

export type TutorialStatus = "in_progress" | "completed" | "skipped";
export interface TutorialProgress {
  status: TutorialStatus;
  step: number;
}
