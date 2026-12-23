import * as Atom from "effect/reactivity/Atom";

/** The address already shown the question this session, even if saving its answer failed, so other asks can go on. */
export const productNewsShownForAtom = Atom.make<string | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel("product-news:shown-for")
);
