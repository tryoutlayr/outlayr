import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Brand } from "@/components/logo-mark";
import { flowMotionFrom } from "@/components/ui/flow-motion";
import { ONBOARDING_STEPS } from "@/lib/onboarding";
import type { OnboardingScreen } from "@/lib/onboarding";

export const HEADLINE = "text-app-heading lg:text-app-figure font-semibold tracking-tight";
export const QUIET = "text-muted-foreground text-app-label";

export type StepMotion = "next" | "prev";

/** The direction the last step change took, or null on the first screen. Every step mounts its own frame. */
export const StepMotionContext = createContext<StepMotion | null>(null);

const questionMotion = flowMotionFrom("onboarding-question");
const footerMotion = flowMotionFrom("onboarding-footer");

const STEPS: readonly OnboardingScreen[] = ["welcome", ...ONBOARDING_STEPS, "done"];

function TopBar({ step }: { step: number }) {
    const { stepOf } = useIntlayer("dashboard-onboarding");
    return (
        <header className="flex shrink-0 items-center gap-3 pt-6 pb-2 lg:pt-9">
            <Brand className="mr-auto" />
            {step === 0 ? null : (
                <span className="dash-figure text-app-label text-muted-foreground">
                    {stepOf({ step, total: STEPS.length })}
                </span>
            )}
        </header>
    );
}

function Progress({ motion, step }: { motion: StepMotion | null; step: number }) {
    const changed = motion === "prev" ? step : step - 1;
    return (
        <div aria-hidden className="mb-6 flex gap-1.5" data-flow-key="progress">
            {STEPS.map((screen, index) => (
                <span className="bg-app-rule h-0.5 flex-1 overflow-hidden rounded-full" key={screen}>
                    <span
                        className="bg-app-tint block h-full"
                        data-fill={motion !== null && index === changed ? motion : undefined}
                        style={{ scale: index < step ? undefined : "0 1" }}
                    />
                </span>
            ))}
        </div>
    );
}

/**
 * The step shell: one column for the question and one framed preview beside it.
 * The band is the same preview's phone shape, drawn under the question instead of beside it.
 */
export function Frame({
    band,
    children,
    current,
    footer,
    panel,
}: {
    band?: ReactNode;
    children: ReactNode;
    current: OnboardingScreen;
    footer?: ReactNode;
    panel?: ReactNode;
}) {
    const motion = useContext(StepMotionContext);
    const step = STEPS.indexOf(current) + 1;
    return (
        <div className="bg-app-bg max-lg:[&_input]:text-app-field! grid min-h-dvh lg:grid-cols-2">
            <div className="flex min-h-dvh min-w-0 flex-col px-4 sm:px-5 lg:min-h-0 lg:px-11">
                <TopBar step={step} />
                <main className="flex flex-1 items-center">
                    <div
                        className="m-auto w-full max-w-100 min-w-0 py-8 wrap-anywhere"
                        key={current}
                        ref={questionMotion}
                    >
                        {step > 0 ? <Progress motion={motion} step={step} /> : null}
                        <div className="app-step-in" data-flow-group data-step={motion ?? "next"}>
                            {children}
                        </div>
                    </div>
                </main>
                {band ? (
                    <div className="border-app-rule bg-app-rail -mx-4 border-t px-4 pt-4 pb-2 sm:-mx-5 sm:px-5 lg:hidden">
                        {band}
                    </div>
                ) : null}
                <div className="shrink-0 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom))] lg:min-h-18 lg:pb-6">
                    <div className="mx-auto w-full max-w-100" ref={footerMotion}>
                        {footer}
                    </div>
                </div>
            </div>
            {panel ? (
                <aside className="border-app-rule bg-app-rail hidden min-h-0 border-l px-11 py-12 lg:flex lg:flex-col lg:justify-center xl:px-16">
                    <div className="mx-auto w-full max-w-130">{panel}</div>
                </aside>
            ) : null}
        </div>
    );
}

export function Tile({ children }: { children: ReactNode }) {
    return (
        <span className="bg-app-fill text-muted-foreground rounded-app-sm flex size-6.5 shrink-0 items-center justify-center">
            {children}
        </span>
    );
}

/** A ref callback: React skips autoFocus on a client-side screen change here. */
export const focusOnMount = (node: HTMLElement | null) => node?.focus();

const SLOT = /(\{\w+\})/u;

/** A translated sentence with a control set into it: "Spent {amount} on {category} today." */
export function slotted(text: string, slots: Readonly<Record<string, ReactNode>>) {
    return text
        .split(SLOT)
        .filter((part) => part !== "")
        .map((part) => ({ key: part, node: part.startsWith("{") ? (slots[part.slice(1, -1)] ?? part) : part }));
}
