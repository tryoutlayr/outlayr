export const SECTIONS = [
    { id: "overview", path: "", to: "/insights" },
    { id: "breakdown", path: "breakdown", to: "/insights/breakdown" },
    { id: "cashFlow", path: "cash-flow", to: "/insights/cash-flow" },
    { id: "year", path: "year", to: "/insights/year" },
    { id: "reports", path: "reports", to: "/insights/reports" },
    { id: "recap", path: "recap", to: "/insights/recap" },
] as const;

export type SectionId = (typeof SECTIONS)[number]["id"];

export const sectionOf = (tab: string): SectionId => SECTIONS.find((section) => section.path === tab)?.id ?? "overview";
