import { lazy, Suspense, useState } from "react";
import type { ComponentProps } from "react";

type Pane = (typeof import("./question-pane"))["QuestionPane"];

let loaded: Pane | null = null;

const LazyQuestionPane = lazy(() => import("./question-pane").then((module) => ({ default: module.QuestionPane })));

/** Few ledgers have a question, so the pane loads once there is one, before anyone opens it. */
export async function preloadQuestionPane() {
    const { QuestionPane: pane } = await import("./question-pane");
    loaded = pane;
}

/** React holds a lazy component's empty fallback for 300 ms even when its code is here, so a loaded pane skips it. */
export function QuestionPane(props: ComponentProps<Pane>) {
    const [Ready] = useState(() => loaded);
    return Ready ? (
        <Ready {...props} />
    ) : (
        <Suspense fallback={null}>
            <LazyQuestionPane {...props} />
        </Suspense>
    );
}
