import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";

const LazyBulkActions = lazy(() => import("./bulk-actions").then((module) => ({ default: module.BulkActions })));

/** The actions menu brings the command list and its category and account lists, so it loads the first time it opens. */
export function BulkActions(props: ComponentProps<(typeof import("./bulk-actions"))["BulkActions"]>) {
    return (
        <Suspense fallback={null}>
            <LazyBulkActions {...props} />
        </Suspense>
    );
}
