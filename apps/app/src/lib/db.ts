import type { DbClient, DehydratedDbState } from "@tanstack/react-db";
import type { ConvexReactClient } from "convex/react";

import { CONVEX, PROFILE, PUSHER, SERVER } from "./db-keys";
import type { LedgerPusher } from "./ledger-write";

export type LedgerConvex = Pick<ConvexReactClient, "watchQuery"> & LedgerPusher;

export const ledgerDependencies = (convex: LedgerConvex, profileId: string | null = null) => ({
    [CONVEX]: convex,
    [PROFILE]: profileId,
    [PUSHER]: convex,
});

export { CONVEX, PROFILE, PUSHER, SERVER } from "./db-keys";

// The server renders the immutable seed and passes those exact chunks to the browser, cursor included.
export const serverSeeds = new WeakMap<DbClient, DehydratedDbState["collections"]>();
export const serverDependencies = () => ({ [SERVER]: true });
