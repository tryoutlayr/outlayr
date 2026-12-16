import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";

const LazyEntryEditor = lazy(() => import("./entry-form").then((module) => ({ default: module.EntryEditor })));

/** The full entry form loads the first time it opens rather than with the ledger list. */
export function EntryEditor(props: ComponentProps<(typeof import("./entry-form"))["EntryEditor"]>) {
    return (
        <Suspense fallback={null}>
            <LazyEntryEditor {...props} />
        </Suspense>
    );
}
