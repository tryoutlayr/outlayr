import { isPad } from "@/lib/is-pad";

import { withTwins } from "./copy-twins";
import type { Catalog } from "./translate";

/** A string that says "phone" has a `<key>.tablet` twin in the same dictionary. */
export function platformCopy(catalog: Catalog): Catalog {
    return isPad ? withTwins(catalog, ".tablet") : catalog;
}
