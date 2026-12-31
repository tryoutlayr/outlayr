import type { FileRouteTypes } from "./routeTree.gen";

// A param route needs an id the fixture ledger may not have, so features start on routes without one.
type Path = Exclude<FileRouteTypes["to"], `${string}$${string}`>;

type Selector = `label="${string}"` | `text="${string}"`;

export type Layout = "desktop" | "phone";

/** `on` keeps a step for the one layout that shows it, so the other layout says in its own step what it shows. */
export type Step = ({ readonly press: Selector } | { readonly see: string } | { readonly type: string }) & {
    readonly on?: Layout;
};

export interface Feature {
    readonly says: readonly string[];
    readonly link: Path;
    readonly steps: readonly Step[];
    readonly proves: string;
    /** What the local Convex must have set for this screen to exist. A failed run prints it. */
    readonly needs?: string;
}

// The date picker names days by date, so a feature that picks one derives it from the run day (drive runs in UTC).
const dayAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const utcDay = (days: number) =>
    dayAgo(days).toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
        year: days === 0 ? undefined : "numeric",
    });
// The fixture's MacBook installments fall on the 15th, the fourth in the run's own month.
const fourthMacBookDay = new Date(Date.UTC(dayAgo(0).getUTCFullYear(), dayAgo(0).getUTCMonth(), 15)).toLocaleDateString(
    "en-US",
    { day: "numeric", month: "short", timeZone: "UTC", year: "numeric" }
);
const monthsAgo = (days: number) => {
    const [now, then] = [dayAgo(0), dayAgo(days)];
    return (now.getUTCFullYear() - then.getUTCFullYear()) * 12 + now.getUTCMonth() - then.getUTCMonth();
};

const monthTitle = (back: number) => {
    const now = new Date();
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back));
    return first.toLocaleDateString("en-US", { month: "long", timeZone: "UTC", year: "numeric" });
};

export const features = {
    navigation: {
        link: "/",
        proves: "Transactions opens the signed-in ledger from Home through the primary navigation.",
        says: ["tab bar", "top bar", "navigation"],
        steps: [{ press: 'label="Transactions"' }, { see: "spent this week" }],
    },
    period: {
        link: "/",
        proves: "The period picker lists quarters without leaving the month, and picking last month moves the dashboard to it.",
        says: ["change the month", "see last month", "quarter or year totals"],
        steps: [
            { press: `text="${monthTitle(0)}"` },
            { press: 'text="Quarter"' },
            { press: 'text="Month"' },
            { press: `text="${monthTitle(1)}"` },
            { see: monthTitle(1) },
        ],
    },
    // The bar is wider than a phone, which has these places under More.
    navigationPanel: {
        link: "/",
        proves: "Tools in the top bar opens its panel, and a row in it leads to its page and closes it.",
        says: ["top bar", "menu", "navigation panel"],
        steps: [{ press: 'text="Tools"' }, { press: 'text="Rules"' }, { see: "Create rule" }],
    },
    debts: {
        link: "/debts",
        proves: "Debts opens on the deadline book with its next 30 days rail, a row opens its schedule in the inspector, and the full page runs the person's balance.",
        says: ["debts", "who owes me", "what do I owe"],
        steps: [
            { see: "Camila Pérez" },
            { on: "desktop", see: "Next 30 days" },
            { on: "phone", see: "30d" },
            { see: "You get" },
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
        steps: [
            { press: 'text="Search"' },
            { see: "Transfer money" },
            { type: "Coffee 4.50" },
            { see: "Amount · USD" },
        ],
    },
    // Replay with --phone: a wide screen has no More.
    palettePhone: {
        link: "/",
        proves: "The phone's way in: More, then Search opens the palette, which previews a parsed expense and waits for confirmation.",
        says: ["search on my phone", "quick add from search on a phone"],
        steps: [
            { press: 'text="More"' },
            { press: 'text="Search"' },
            { see: "Transfer money" },
            // On touch the field waits for a tap, so the keyboard stays down until then.
            { press: 'label="Search Outlayr"' },
            { type: "Coffee 4.50" },
            { see: "Amount · USD" },
        ],
    },
    paletteEntry: {
        link: "/transactions",
        proves: "An entry found in search takes a new category from its own page, without leaving the screen, and search then shows it.",
        says: ["change a category from search", "act on an entry I searched for"],
        // By way of a checked row's Actions, the one way into search that is the same on a phone and a wide screen.
        steps: [
            { press: 'label="Select Corner shop"' },
            { press: 'label="Actions"' },
            { press: 'label="Back"' },
            { see: "Transfer money" },
            { type: "Month-end rent" },
            { press: 'text="Month-end rent"' },
            { press: 'text="Set category"' },
            { press: 'text="Category 5"' },
            { press: 'label="Actions"' },
            { press: 'label="Back"' },
            { see: "Transfer money" },
            { type: "Month-end rent" },
            { see: "Category 5 · Amex Gold" },
        ],
    },
    paletteDraft: {
        link: "/transactions",
        proves: "Opening an entry from search while a new one is half typed asks first, and Discard then opens it.",
        says: ["search while adding an entry", "lost what I was typing"],
        steps: [
            { press: 'text="Add entry"' },
            { see: "New draft" },
            { type: "12" },
            { press: 'text="Search"' },
            { see: "Transfer money" },
            { type: "Month-end rent" },
            { press: 'text="Month-end rent"' },
            { press: 'text="Open"' },
            { see: "Your edits to this entry will be lost." },
            { press: 'text="Discard"' },
            { see: "Actions" },
        ],
    },
    paletteMerchant: {
        link: "/goals",
        proves: "A merchant found in search opens its own page, and Create rule there starts a rule filled in for it.",
        says: ["rule for a merchant from search", "find a store"],
        steps: [
            { press: 'text="Search"' },
            { see: "Transfer money" },
            { type: "Corner coffee" },
            { see: "2 results" },
            { press: 'text="1 entry"' },
            { see: "See entries" },
            { press: 'text="Create rule"' },
            { see: "From 1 selected entry." },
        ],
    },
    paletteAccount: {
        link: "/goals",
        proves: "An account found in search offers its actions, and Transfer money starts from that account.",
        says: ["open an account from search", "transfer from an account"],
        steps: [
            { press: 'text="Search"' },
            { see: "Transfer money" },
            { type: "Mercantil" },
            { press: 'text="Mercantil"' },
            { see: "Add entry here" },
        ],
    },
    paletteTheme: {
        link: "/goals",
        proves: "Search leads to the settings, and Theme there turns the app dark without opening the settings screen.",
        says: ["dark mode from search", "settings from search"],
        steps: [
            { press: 'text="Search"' },
            { see: "Transfer money" },
            { type: "settings" },
            { press: 'text="Settings"' },
            { press: 'text="Theme"' },
            { press: 'text="Dark"' },
        ],
    },
    paletteExport: {
        link: "/goals",
        proves: "Export archive runs from search, says so on its row, and ends with the file saved.",
        says: ["export from search", "download my data from search"],
        steps: [
            { press: 'text="Search"' },
            { see: "Transfer money" },
            { type: "export archive" },
            { press: 'text="Export archive"' },
            { see: "Exported" },
        ],
    },
    paletteBank: {
        link: "/goals",
        proves: "Connect a bank opens from search. Bank links are off in local runs, so its page says why.",
        says: ["connect a bank from search", "link my bank"],
        steps: [
            { press: 'text="Search"' },
            { see: "Transfer money" },
            { type: "connect a bank" },
            { press: 'text="Connect a bank"' },
            { see: "Manual accounts and imports still work." },
        ],
    },
    paletteSelection: {
        link: "/transactions",
        proves: "The selection's actions open in search, and Set account there moves every checked entry and clears the selection.",
        says: ["change several entries at once", "bulk edit", "move entries to another account"],
        steps: [
            { press: 'label="Select Corner shop"' },
            { press: 'label="Select Pharmacy"' },
            { see: "2 selected" },
            { press: 'label="Actions"' },
            { press: 'text="Set account"' },
            { press: 'text="Mercantil"' },
            { see: "Undo" },
        ],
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
    statementDue: {
        link: "/accounts",
        proves: "Editing a card shows when its last statement is due, and the bank's own date can be set there.",
        says: ["this statement's due date", "the bank moved my due date", "card payment date for one month"],
        steps: [{ press: 'text="Visa Platinum"' }, { press: 'text="Edit account"' }, { see: "This statement due" }],
    },
    "card-days": {
        link: "/accounts",
        proves: "A statement day no month has is refused with the days the field takes.",
        says: ["statement closing day", "payment due day", "when my card closes"],
        steps: [
            { press: 'text="Add account"' },
            { press: 'text="Card or loan"' },
            { press: 'text="Statement closes"' },
            { type: "45" },
            { see: "Enter a day from 1 to 31." },
        ],
    },
    currency: {
        link: "/settings/currency",
        proves: "Currency opens on the hydrated account list, including accounts with the same sort order.",
        says: ["accounts by currency", "currency settings"],
        steps: [{ see: "Casa Norte" }, { see: "Cashea" }],
    },
    cashFlow: {
        link: "/insights/cash-flow",
        proves: "Cash flow shows spending since the latest deposit, opens deposit-day evidence and switches to the category waterfall.",
        says: ["cash flow", "running net", "deposits", "since my last deposit"],
        steps: [
            { see: "since your last deposit" },
            { see: "Deposits" },
            { press: 'text="Merchant 96"' },
            { see: "Spent through" },
            { press: 'label="Close"' },
            { press: 'label="Cash flow view"' },
            { press: 'text="By category"' },
            { see: "View entries" },
            { press: 'label="Cash flow view"' },
            { press: 'text="Running net"' },
            { see: "Deposits" },
        ],
    },
    insights: {
        link: "/insights",
        proves: "Insights opens on the overview, Breakdown shows where spending goes, and a category opens its evidence in the inspector.",
        says: ["insights", "where my money goes", "spending by category"],
        steps: [
            { see: "Overview" },
            // The phone keeps the views in a menu named by the open one.
            { on: "phone", press: 'text="Overview"' },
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
    "installment-edit": {
        link: "/installments",
        proves: "Edit purchase changes the price, the number of installments and the tags together: what is paid stays, a price below it is refused, and the plan adds up to the new price.",
        says: ["edit a purchase in installments", "change the number of installments", "change the price of my plan"],
        steps: [
            { see: "MacBook Air" },
            { press: 'label="More for MacBook Air"' },
            { press: 'text="Edit purchase"' },
            { see: "Next due" },
            { see: "$520.00" },
            { press: 'text="Tags"' },
            { type: "work" },
            { press: 'text="Add "work""' },
            { see: "#work" },
            { press: 'text="4"' },
            // The dialog is still shrinking to four rows, and this press waits that out before Save.
            { press: 'text="Next due"' },
            { press: 'text="Save"' },
            { press: 'text="MacBook Air"' },
            { see: "Final payment" },
            { see: fourthMacBookDay },
        ],
    },
    "installment-backdated": {
        link: "/installments",
        proves: "A purchase dated in the past counts nothing as paid until Already paid says so, and then takes the payment already recorded on the card instead of writing a second one.",
        says: ["add an old purchase in installments", "backdated installment purchase", "payments already recorded"],
        steps: [
            { see: "MacBook Air" },
            { press: 'text="New purchase"' },
            { see: "Purchase date" },
            // The total takes focus when the dialog opens.
            { type: "300" },
            { press: 'text="For"' },
            { type: "Sneakers" },
            { press: 'label="Account"' },
            { press: 'label="Cashea USD"' },
            { press: 'label="3"' },
            { press: 'label="14 days"' },
            { press: 'label="Month"' },
            // An untouched purchase date is named by today. Typing would append to it, so the day is picked below.
            { press: `label="${utcDay(0)}"` },
            ...Array.from({ length: monthsAgo(50) }, () => ({ press: 'label="Previous month"' }) as const),
            { press: `label="${utcDay(50)}"` },
            { press: 'label="None"' },
            { press: 'label="1"' },
            { see: "Payments already recorded" },
            { press: 'text="Save"' },
            { press: 'text="Sneakers"' },
            { see: "$100.00 paid" },
        ],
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
            { on: "desktop", see: "Payment details" },
            { on: "phone", see: "Next charge" },
            { press: 'text="Details"' },
            { see: "All entries" },
        ],
    },
    "recurring-custom": {
        link: "/recurring",
        proves: "A custom repeat takes a typed number of months and shows it back in the form.",
        says: ["every two months", "custom repeat", "a bill every few weeks"],
        steps: [
            // Its list has no monthly row, so the form's own "Monthly" is the only one on screen.
            { press: 'text="Paused"' },
            { press: 'text="Add recurring"' },
            { press: 'text="Monthly"' },
            { press: 'text="Custom"' },
            { press: 'text="Every"' },
            // The tap on the label selects the 1 on a phone and leaves it on a desktop, so this is 5 or 15.
            { type: "5" },
            { press: 'text="Done"' },
            { see: "5 months" },
        ],
    },
    import: {
        link: "/import",
        proves: "Import offers files and other apps, and opening Bluecoins asks for its backup.",
        says: ["import", "bring my data from another app", "upload a file"],
        steps: [{ see: "From another app" }, { press: 'text="Bluecoins"' }, { see: "Drop the backup here" }],
    },
    "import-churupitos": {
        link: "/import",
        proves: "Churupitos is an import source and its screen asks for the exported file.",
        says: ["import from Churupitos", "bring my Churupitos data", "move from Churupitos"],
        steps: [{ press: 'text="Churupitos"' }, { see: "Export your data first" }, { see: "Drop the file here" }],
    },
    settings: {
        link: "/settings",
        proves: 'Settings opens on the Overview hub, the search finds Month from "month", and picking it opens the Time page.',
        says: ["settings", "change a setting", "where do I set the start of the month"],
        steps: [
            // A phone opens on the list of sections, with no section open beside it.
            { on: "desktop", see: "Appearance" },
            { on: "phone", see: "Preferences" },
            { press: 'text="Find a setting"' },
            { type: "month" },
            { see: "Month" },
            { press: 'text="Month"' },
            { see: "Starts on" },
        ],
    },
    installmentsByMonth: {
        link: "/settings/preferences",
        proves: "Switched on in Preferences, a purchase from an older month counts its installment in this one.",
        says: ["count installments by month", "installments by month", "use due dates"],
        steps: [
            { see: "Count installments by month" },
            { see: "Use due dates in budgets and insights." },
            { press: 'label="Count installments by month"' },
            { press: 'label="Insights"' },
            { on: "phone", press: 'text="Overview"' },
            { press: 'text="Breakdown"' },
            { press: 'text="Electronics"' },
            { see: "Installment 4 of 6" },
            { press: 'label="iPhone 16"' },
            { see: "Installments paid" },
        ],
    },
    emailSettings: {
        link: "/settings/email",
        proves: "Email settings opens on the address and the messages always sent, with product news hidden when the server has no messaging keys.",
        says: ["email settings", "which emails do I get", "product news emails"],
        steps: [{ see: "Address" }, { see: "Always sent" }, { see: "Sign-in codes" }],
    },
    // Needs BANK_EMAIL_DOMAIN and BANK_EMAIL_ACCOUNTS on the local Convex, or the page goes back to Connections.
    bankEmails: {
        link: "/settings/connections/bank-emails",
        needs: "BANK_EMAIL_ACCOUNTS=all, BANK_EMAIL_DOMAIN, BANK_EMAIL_WORKER_URL, BANK_EMAIL_SECRET and PRO_ACCOUNTS=all; made-up values will do.",
        proves: "Bank emails asks for permission to read forwarded emails with AI, then asks the server for a private address.",
        says: ["bank emails", "forward bank emails", "connect Gmail", "connect Outlook", "private email address"],
        steps: [
            { see: "Try one email" },
            { press: 'text="Allow AI to read forwarded bank emails and create entries."' },
            { press: 'label="Show my address"' },
            { see: "Your private address" },
        ],
    },
    usage: {
        link: "/settings/usage",
        needs: "An account without Pro. The fixture ledger is over the free limits, so its seed needs PRO_ACCOUNTS=all and this one cannot pass on it.",
        proves: "Usage leads with one monthly allowance for automatic entries, shows ledger counts and opens hourly refill details.",
        says: ["usage", "captures left", "my limits", "automatic entries"],
        steps: [
            { see: "You have 10 automatic entries left." },
            { see: "Resets" },
            { see: "Accounts and people" },
            { see: "Hourly refills" },
            { press: 'text="View details"' },
            { see: "Full in" },
        ],
    },
    plan: {
        link: "/settings/plan",
        needs: "REVENUECAT_SECRET_KEY, and PRO_ACCOUNTS unset. A server without RevenueCat sells no Pro.",
        proves: "Plan shows real free caps against Pro and Pro + Banking, selects the tier and billing period, and shows the runtime web price and renewal line.",
        says: ["plan", "upgrade", "choose a plan", "pricing"],
        steps: [
            { see: "Choose a plan" },
            { see: "Automatic entries / month" },
            { see: "Personal sync and web access" },
            { see: "Bank sync" },
            { press: 'label="Pro + Banking"' },
            { see: "Continue with Pro + Banking" },
            { press: 'label="Yearly"' },
            { see: "Renews yearly at" },
        ],
    },
    eraseEverything: {
        link: "/settings/data",
        proves: "From Personal, Erase offers everything the person has, and its dialog says what goes, what stays and asks for the word.",
        says: ["erase everything", "delete all my data", "start over"],
        steps: [
            { press: 'label="Erase"' },
            { press: `text="Everything"` },
            { press: 'label="Erase everything"' },
            { see: "Erase everything?" },
            { see: "your other profiles and your chats with Ori" },
            { see: "shared profiles are kept" },
        ],
    },
    paywall: {
        link: "/pro",
        proves: "The paywall chooses a plan with real comparisons, runtime web prices, monthly and yearly options and no trial timeline.",
        says: ["paywall", "pro", "subscribe", "pro and banking"],
        steps: [
            { see: "Choose a plan" },
            { see: "Automatic entries / month" },
            { see: "Personal sync and web access" },
            { see: "Bank sync" },
            { see: "Typing is free. Short waits still apply to voice and scans on every plan." },
            { press: 'label="Pro + Banking"' },
            { see: "Continue with Pro + Banking" },
            { press: 'label="Monthly"' },
            { see: "Renews monthly at" },
        ],
    },
} as const satisfies Record<string, Feature>;

export type FeatureId = keyof typeof features;
