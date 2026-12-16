import { lazy, Suspense, useState } from "react";
import type { ComponentProps } from "react";

const LazyMerchantDialog = lazy(() =>
    import("./merchant-dialog").then((module) => ({ default: module.MerchantDialog }))
);

/** Loads the merchant form the first time an entry asks for it. */
export function MerchantDialog(props: ComponentProps<(typeof import("./merchant-dialog"))["MerchantDialog"]>) {
    const active = props.entryId !== null;
    const [started, setStarted] = useState(active);
    if (active && !started) {
        setStarted(true);
    }
    if (!started) {
        return null;
    }
    return (
        <Suspense fallback={null}>
            <LazyMerchantDialog {...props} />
        </Suspense>
    );
}
