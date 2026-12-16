import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";

const module = () => import("./entry-draft");
const LazyPane = lazy(() => module().then((part) => ({ default: part.EntryDraftPane })));
const LazySheet = lazy(() => module().then((part) => ({ default: part.EntryDraftSheet })));

export function EntryDraftPane(props: ComponentProps<(typeof import("./entry-draft"))["EntryDraftPane"]>) {
    return (
        <Suspense fallback={null}>
            <LazyPane {...props} />
        </Suspense>
    );
}

export function EntryDraftSheet(props: ComponentProps<(typeof import("./entry-draft"))["EntryDraftSheet"]>) {
    return (
        <Suspense fallback={null}>
            <LazySheet {...props} />
        </Suspense>
    );
}
