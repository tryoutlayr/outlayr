import { lazy, Suspense } from "react";

import type { FileViewerProps } from "./file-viewer";

const LazyFileViewer = lazy(() => import("./file-viewer").then((module) => ({ default: module.FileViewer })));

/** The attachment viewer loads the first time a file opens. */
export function FileViewer(props: FileViewerProps) {
    return (
        <Suspense fallback={null}>
            <LazyFileViewer {...props} />
        </Suspense>
    );
}
