const SECTIONS = [
    "accounts",
    "budgets",
    "debts",
    "goals",
    "import",
    "insights",
    "installments",
    "recurring",
    "rules",
    "settings",
    "transactions",
] as const;

export type Section = (typeof SECTIONS)[number];

/** The section a path belongs to, or null for the dashboard and anything outside the list. */
export function sectionOf(pathname: string): Section | null {
    const [, segment] = pathname.split("/");
    return SECTIONS.find((section) => section === segment) ?? null;
}
