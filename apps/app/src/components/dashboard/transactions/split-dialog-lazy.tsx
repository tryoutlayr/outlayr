import { lazy, Suspense } from "react";

import type { SplitDialogProps } from "./split-dialog";

const LazySplitDialog = lazy(() => import("./split-dialog").then((module) => ({ default: module.SplitDialog })));

/** The split editor loads the first time a split opens. */
export function SplitDialog(props: SplitDialogProps) {
    return (
        <Suspense fallback={null}>
            <LazySplitDialog {...props} />
        </Suspense>
    );
}
