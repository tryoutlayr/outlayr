import { Refs, Spec } from "@confect/core";

import type projectSpec from "../_generated/spec";

type Groups = ReturnType<typeof Spec.groups<typeof projectSpec>>;

// Convex evaluates a function's whole module graph on every call, and `_generated/refs` holds every group's spec and
// table schemas. Naming only the groups a file calls keeps the rest out.
export const refsTo = <const Name extends keyof Groups>(groups: {
    readonly [Key in Name]: Omit<Groups[Key], "name"> & { readonly name: string };
}) =>
    // SAFETY: fromGroups names each group after its key, as `_generated/spec` asserts for the full tree.
    Refs.make(Spec.fromGroups(groups) as Spec.Spec<Pick<Groups, Name>>);
