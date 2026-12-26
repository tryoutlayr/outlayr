import type { FileRouteTypes } from "./routeTree.gen";

// A param route needs an id the fixture ledger may not have, so features start on routes without one.
type Path = Exclude<FileRouteTypes["to"], `${string}$${string}`>;

type Selector = `label="${string}"` | `text="${string}"`;

export type Step = { readonly press: Selector } | { readonly see: string } | { readonly type: string };

export interface Feature {
    readonly says: readonly string[];
    readonly link: Path;
    readonly steps: readonly Step[];
    readonly proves: string;
}

export const features = {
    debts: {
        link: "/debts",
        proves: "Debts opens on the deadline book with its next 30 days rail, a row opens its schedule in the inspector, and the full page runs the person's balance.",
        says: ["debts", "who owes me", "what do I owe"],
        steps: [
            { see: "Camila Pérez" },
            { see: "Next 30 days" },
            { press: 'text="Sofía Rojas"' },
            { see: "Payoff plan" },
            { see: "$320 of $800 paid" },
            { press: 'text="Open full page"' },
            { see: "Running balance" },
            { see: "$320 of $800 paid" },
        ],
    },
    budgets: {
        link: "/budgets",
        proves: "Budgets opens on the month's limits with spending against each, and Annual plan opens the plan for the year.",
        says: ["budgets", "my limits", "how much I have left this month"],
        steps: [{ see: "Category 1" }, { press: 'label="Annual plan"' }, { see: "Left by month" }],
    },
    palette: {
        link: "/",
        proves: "Search previews a parsed expense and waits for confirmation.",
        says: ["command palette", "quick add from search", "jump to a page"],
        steps: [{ press: 'text="Search"' }, { type: "Coffee 4.50" }, { see: "Amount · USD" }],
    },
    transactions: {
        link: "/transactions",
        proves: "Transactions reviews a typed expense, shows it in the ledger after Save, and opens a previous month’s entry beside the list.",
        says: ["transactions", "my ledger", "what I spent last month", "add an expense", "what I spent this week"],
        steps: [
            { see: "Corner coffee" },
            { see: "spent this week" },
            { press: 'label="Quick expense"' },
            { type: "Lunch 12" },
            { press: 'label="Review"' },
            { see: "Amount · USD" },
            { press: 'label="Save"' },
            { see: "$12.00" },
            { press: 'label="Period"' },
            { press: 'label="Previous period"' },
            { see: "Month-end rent" },
            { press: 'label="Period"' },
            { press: 'text="Month-end rent"' },
            { see: "Add a file" },
        ],
    },
    accounts: {
        link: "/accounts",
        proves: "Accounts lists each account with its balance and opens net worth.",
        says: ["accounts", "my balances", "what I have in each account"],
        steps: [{ see: "Checking" }, { press: 'text="Net worth"' }, { see: "Monthly change" }],
    },
    insights: {
        link: "/insights",
        proves: "Insights opens on the overview, Breakdown shows where spending goes, and a category opens its evidence in the inspector.",
        says: ["insights", "where my money goes", "spending by category"],
        steps: [
            { see: "Overview" },
            { press: 'text="Breakdown"' },
            { see: "Subcategory" },
            { press: 'text="Category 1"' },
            { see: "Inside Category 1" },
            { see: "Open in Transactions" },
        ],
    },
    installments: {
        link: "/installments",
        proves: "Installments opens on the Plans list with a payment track per plan, a plan opens its schedule beside the list in the Sheet, and the full plan page keeps the same figures.",
        says: ["installments", "my purchases in installments", "what payments are due"],
        steps: [{ see: "MacBook Air" }, { press: 'text="MacBook Air"' }, { see: "Open plan" }],
    },
    goals: {
        link: "/goals",
        proves: "Goals lists each goal against its account balance, and a row opens its finish date and history beside the list.",
        says: ["goals", "my savings goals", "how much to put away each month"],
        steps: [{ see: "Emergency fund" }, { press: 'text="Emergency fund"' }, { see: "Full page" }],
    },
    recurring: {
        link: "/recurring",
        proves: "Recurring opens on the agenda with a due charge and an upcoming charge, a row expands inline, and Details opens the detail sheet.",
        says: ["recurring", "my repeating payments", "what bills are coming up"],
        steps: [
            { see: "Streaming plan" },
            { press: 'text="Streaming plan"' },
            { see: "Payment details" },
            { press: 'text="Details"' },
            { see: "Category" },
        ],
    },
    import: {
        link: "/import",
        proves: "Import offers files and other apps, and opening Bluecoins asks for its backup.",
        says: ["import", "bring my data from another app", "upload a file"],
        steps: [{ see: "From another app" }, { press: 'text="Bluecoins"' }, { see: "Drop the backup here" }],
    },
    settings: {
        link: "/settings",
        proves: 'Settings opens on the Overview hub, the search finds Month from "month", and picking it opens the Time page.',
        says: ["settings", "change a setting", "where do I set the start of the month"],
        steps: [
            { see: "Appearance" },
            { press: 'text="Find a setting"' },
            { type: "month" },
            { see: "Month" },
            { press: 'text="Month"' },
            { see: "Starts on" },
        ],
    },
    emailSettings: {
        link: "/settings/email",
        proves: "Email settings opens on the address and the messages always sent, with product news hidden when the server has no messaging keys.",
        says: ["email settings", "which emails do I get", "product news emails"],
        steps: [{ see: "Address" }, { see: "Always sent" }, { see: "Sign-in codes" }],
    },
} as const satisfies Record<string, Feature>;

export type FeatureId = keyof typeof features;
