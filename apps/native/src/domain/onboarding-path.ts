import * as Schema from "effect/Schema";

/** The first-run steps open above the welcome screen, bottom first, as the root stack names them. */
export const OnboardingPath = Schema.Array(
    Schema.Struct({ name: Schema.String, params: Schema.Record(Schema.String, Schema.String) })
);

export type OnboardingPath = typeof OnboardingPath.Type;

// Left out on purpose: the camera, the recording, the guide sheet, sign-in, the offer and an import under way each
// need what led to them, so a relaunch opens on the step below. The bank step stays in: it replaces the offer once
// Pro is bought, and it is where a link held across a sign-in carries on.
const RESUMABLE = new Set([
    "onboarding/goal",
    "onboarding/priorities",
    "onboarding/subscriptions",
    "onboarding/money",
    "onboarding/ai",
    "onboarding/first-entry",
    "onboarding/auto-log",
    "onboarding/spend",
    "onboarding/reminder",
    "onboarding/analytics",
    "onboarding/plan",
    "onboarding/bank",
]);

interface StackRoute {
    readonly name: string;
    readonly params?: object | undefined;
}

/** What a relaunch can rebuild of the stack: the steps above its first screen, cut at the first that can't reopen. */
export function resumablePath(routes: readonly StackRoute[]): OnboardingPath {
    const steps = routes.slice(1);
    const end = steps.findIndex((route) => !RESUMABLE.has(route.name));
    return steps.slice(0, end === -1 ? steps.length : end).map((route) => ({
        name: route.name,
        // The router holds a repeated param as a list; no step here reads one.
        params: Object.fromEntries(
            Object.entries(route.params ?? {}).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string"
            )
        ),
    }));
}
