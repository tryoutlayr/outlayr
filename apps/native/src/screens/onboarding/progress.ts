import { useShortOnboarding } from "@/hooks/use-onboarding-arm";

export const STEP_PROGRESS = {
    goal: 0.2,
    money: 0.4,
    "first-entry": 0.6,
    "auto-log": 0.6,
    scan: 0.6,
    analytics: 0.9,
    spend: 0.8,
    plan: 1,
} as const;

export const SHORT_STEP_PROGRESS = {
    money: 0.25,
    "first-entry": 0.5,
    "auto-log": 0.5,
    scan: 0.5,
    voice: 0.5,
    spend: 0.75,
    plan: 1,
} as const;

export function useEntryProgress(step: "auto-log" | "scan") {
    return useShortOnboarding() ? SHORT_STEP_PROGRESS[step] : STEP_PROGRESS[step];
}
