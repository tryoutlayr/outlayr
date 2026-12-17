// Kept apart from model.ts: the route's search schema imports these, and route schemas ship in the entry bundle.
export const MEASURES = ["kept", "spent", "income"] as const;
export type Measure = (typeof MEASURES)[number];
