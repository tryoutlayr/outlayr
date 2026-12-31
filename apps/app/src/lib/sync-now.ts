import { createJob } from "./job";
import type { LedgerCommitter } from "./ledger-committer";
import { caughtUp, whileConnected } from "./sync-status";

/** Ends when what was left behind has reached the server and nothing else is on its way. */
export const syncNow = createJob(async ({ resume }: Pick<LedgerCommitter, "resume">) => {
    const outcomes = await whileConnected(resume());
    await whileConnected(caughtUp());
    for (const outcome of outcomes) {
        if (outcome.status !== "saved") {
            throw outcome.status === "failed" ? outcome.error : new Error("A stored change was not sent");
        }
    }
});
