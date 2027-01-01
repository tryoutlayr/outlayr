import type { Catalog } from "./translate";

/** A `<key>.<suffix>` twin replaces the text of its base key, so no call site has to ask which device it is on. */
export function withTwins(catalog: Catalog, suffix: ".android" | ".tablet"): Catalog {
    return {
        ...catalog,
        ...Object.fromEntries(
            Object.entries(catalog)
                .filter(([key]) => key.endsWith(suffix))
                .map(([key, text]) => [key.slice(0, -suffix.length), text])
        ),
    };
}
