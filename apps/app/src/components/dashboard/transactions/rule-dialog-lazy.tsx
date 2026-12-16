import { lazy, Suspense } from "react";

import type { RuleDialogProps } from "./rule-dialog";

const LazyRuleDialog = lazy(() => import("./rule-dialog").then((module) => ({ default: module.RuleDialog })));

/** The rule form is the heaviest dialog the pane opens, so its code loads the first time it opens. */
export function RuleDialog(props: RuleDialogProps) {
    return (
        <Suspense fallback={null}>
            <LazyRuleDialog {...props} />
        </Suspense>
    );
}
