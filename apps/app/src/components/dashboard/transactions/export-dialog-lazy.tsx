import { lazy, Suspense, useState } from "react";
import type { ComponentProps } from "react";

const LazyExportDialog = lazy(() => import("./export-dialog").then((module) => ({ default: module.ExportDialog })));

/** Loads the export form the first time it opens, then keeps it mounted so closing can fade it. */
export function ExportDialog(props: ComponentProps<(typeof import("./export-dialog"))["ExportDialog"]>) {
    const [started, setStarted] = useState(props.open);
    if (props.open && !started) {
        setStarted(true);
    }
    if (!started) {
        return null;
    }
    return (
        <Suspense fallback={null}>
            <LazyExportDialog {...props} />
        </Suspense>
    );
}
