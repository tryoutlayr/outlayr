import { lazy, Suspense, useState } from "react";
import type { ComponentProps } from "react";

const LazyViewDialogs = lazy(() => import("./view-dialogs").then((module) => ({ default: module.ViewDialogs })));

/** Loads the saved-view dialogs the first time one opens, then keeps them mounted so closing can fade them. */
export function ViewDialogs(props: ComponentProps<(typeof import("./view-dialogs"))["ViewDialogs"]>) {
    const active = props.dialog !== null;
    const [started, setStarted] = useState(active);
    if (active && !started) {
        setStarted(true);
    }
    if (!started) {
        return null;
    }
    return (
        <Suspense fallback={null}>
            <LazyViewDialogs {...props} />
        </Suspense>
    );
}
