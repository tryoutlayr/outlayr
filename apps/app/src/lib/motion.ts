import type { NavigateOptions } from "@tanstack/react-router";
import * as Schema from "effect/Schema";

export const Transition = Schema.Literals(["push-left", "dissolve", "instant"]);
export type Transition = typeof Transition.Type;

export function viewTransition(
    transition: Transition,
    { back = false }: { back?: boolean } = {}
): NavigateOptions["viewTransition"] {
    if (transition === "instant") {
        return false;
    }
    const types = back ? [transition, "back"] : [transition];
    // Links can outlive a preference change. Let the router decide at navigation time.
    return { types: () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? false : types) };
}
