import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";

const LazyTransferEditor = lazy(() =>
    import("./transfer-editor").then((module) => ({ default: module.TransferEditor }))
);

/** The full transfer form loads the first time it opens rather than with the ledger list. */
export function TransferEditor(props: ComponentProps<(typeof import("./transfer-editor"))["TransferEditor"]>) {
    return (
        <Suspense fallback={null}>
            <LazyTransferEditor {...props} />
        </Suspense>
    );
}
