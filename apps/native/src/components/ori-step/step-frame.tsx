import { oriProgress } from "@/domain/onboarding-steps";
import type { OriStepName } from "@/domain/onboarding-steps";
import { useOriOnboarding } from "@/hooks/use-onboarding-arm";

import { FirstRun } from "../first-run";
import type { FirstRunProps } from "../first-run-parts";
import { OriStep } from "./ori-step";

interface StepFrameProps extends FirstRunProps {
    /** The same question with its marked phrase. */
    oriTitle?: string;
    step: OriStepName;
}

/** The steps whose body both flows share keep one screen: only the frame around it follows the arm. */
export function StepFrame({ aside, coverLine, layout, ori, oriTitle, step, ...shared }: StepFrameProps) {
    if (useOriOnboarding()) {
        return <OriStep {...shared} progress={oriProgress(step)} title={oriTitle ?? shared.title} />;
    }
    return <FirstRun {...shared} aside={aside} coverLine={coverLine} layout={layout} ori={ori} />;
}
