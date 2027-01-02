import { Dimensions } from "react-native";

import { withTwins } from "./copy-twins";
import type { platformCopy as iosPlatformCopy } from "./platform-copy";

/** Android's own line between a phone and a tablet. */
const TABLET_DP = 600;

/**
 * A string that names iOS has a `<key>.android` twin in the same dictionary. The tablet twins go first, so a twin that
 * says "phone" can have its own `<key>.android.tablet`.
 */
export const platformCopy: typeof iosPlatformCopy = (catalog) => {
    const { height, width } = Dimensions.get("screen");
    const sized = Math.min(height, width) < TABLET_DP ? catalog : withTwins(catalog, ".tablet");
    return withTwins(sized, ".android");
};
