import { Suspense, lazy } from "react";
import type { ComponentProps } from "react";

import { warmChunk } from "@/lib/chunk-reload";

const loadPeriodPicker = () => import("./period-picker");
const Picker = lazy(async () => {
    const { PeriodPicker } = await loadPeriodPicker();
    return { default: PeriodPicker };
});

/** Hover and focus on a picker's trigger start its chunk, so opening the menu rarely waits. */
export const warmPeriodPicker = () => warmChunk(loadPeriodPicker);

export function LazyPeriodPicker(props: ComponentProps<typeof Picker>) {
    return (
        <Suspense fallback={null}>
            <Picker {...props} />
        </Suspense>
    );
}
