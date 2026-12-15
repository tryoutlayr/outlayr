// Run once against a disposable local instance with an empty synthetic account.
import { ConvexHttpClient } from "convex/browser";

import { fixtureRows, seedLedger } from "./fixture-ledger";

const token = process.env.BENCH_TOKEN;
if (!token) {
    throw new Error("Set BENCH_TOKEN to the local test account's JWT.");
}
await seedLedger(new ConvexHttpClient("http://127.0.0.1:47310", { auth: token }), fixtureRows());
