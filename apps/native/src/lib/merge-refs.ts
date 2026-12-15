import type { Ref, RefObject } from "react";

export function mergeRefs<T>(localRef: RefObject<T | null>, forwardedRef: Ref<T> | undefined) {
    return (node: T | null) => {
        localRef.current = node;
        if (!forwardedRef) {
            return;
        }
        if ("current" in forwardedRef) {
            forwardedRef.current = node;
        } else {
            forwardedRef(node);
        }
    };
}
