import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";

export default {
    bank: "Linking a bank is optional, comes with Pro + Banking, for banks in the US and Canada, and Outlayr never sees your bank login.",
    cancel: "Cancel anytime from your app store, or from the web app if you bought Pro on the web.",
    capture:
        "Payment notifications, voice entries, receipt scans and installment plan imports share 10 a month on the free plan, and need an account or Pro. Typing a sentence never uses one. Pro has no monthly limit.",
    country: "These are US prices. Your app store shows the final price in your country before you buy.",
    lead: "Outlayr is the expense tracker that works with or without your bank: log by sentence, voice, receipt or Apple Pay, in any of 165 currencies.",
    localCountry: "These are the prices for {{country}}, the same as in your app store.",
    meta: {
        description:
            "Outlayr is free with no ads. Pro costs {{monthly}} a month or {{yearly}} a year in the US. Here is what each plan includes.",
        title: "Outlayr expense tracker pricing: free plan and Pro",
    },
    more: "See full pricing",
    plans: {
        above: "Everything above, plus",
        label: "Plans",
        lead: "An account is optional. Without one, your ledger stays on your phone. Each plan adds to the one before it.",
        month: "a month",
        tiers: {
            account: {
                features: [
                    "Sync across your devices",
                    "The web app at app.tryoutlayr.com",
                    `${FREE_CAPTURES} captures a month: payment notifications, voice entries, receipt scans and installment plan imports`,
                    "500 MB of receipt photo backup",
                    "An AI assistant can read your ledger",
                ],
                name: "Free account",
            },
            banking: {
                features: [
                    "Linked bank accounts in the US and Canada log themselves",
                    "Through Stripe or Plaid. Outlayr never sees your bank login",
                ],
            },
            guest: {
                features: [
                    "Unlimited typed entries, like “coffee 3.50”",
                    "Budgets, subscriptions, debts and insights",
                    "4 accounts and people, 2 category budgets and 2 account currencies",
                    "No ads",
                ],
                name: "No account",
                note: "Captures need a free account or Pro.",
            },
            pro: {
                features: [
                    "No monthly capture limit, and no caps on accounts, budgets or currencies",
                    "2 GB of receipt photo backup",
                    "Bank statement PDF import and AI matching on CSV import",
                    "Notion connection and webhooks",
                    "Profiles besides Personal, shared with up to 5 people",
                    "Web merchant lookup",
                    "An AI assistant can change your ledger",
                    "5 app icons",
                ],
                note: "Pro works on one phone without an account. Sync, the web app, receipt photo backup and Notion need one.",
            },
        },
        title: "Free to start. Pro when you want more",
        yearly: "or {{yearly}} a year",
    },
    prices: "Outlayr is free, with no ads on any plan. Outlayr Pro costs {{monthly}} a month or {{yearly}} a year.",
    regions: {
        country: "Country",
        monthly: "Monthly",
        plan: "Plan",
        title: "Prices by country",
        yearly: "Yearly",
    },
    title: "Outlayr pricing",
    web: "Or buy Pro on the web: {{yearly}} a year",
    webNote: "Card through Stripe. Sign in to the app with the same account.",
} as const;
