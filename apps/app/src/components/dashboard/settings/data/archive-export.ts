import { createJob } from "@/lib/job";
import { isLeavingSession } from "@/lib/leave-session";
import { whileConnected } from "@/lib/sync-status";

/** The palette starts it too, so the archive's code loads with the first run. */
export const archiveExport = createJob(async () => {
    const now = new Date();
    const [{ archiveFileName, buildArchive, serializeArchive }, { download, pullRows }] = await Promise.all([
        import("./model"),
        import("./write"),
    ]);
    // The file goes out only from here, so a run that gave up on the connection cannot deliver it later.
    const waited = new AbortController();
    const rows = await whileConnected(pullRows(undefined, waited.signal)).finally(() => waited.abort());
    if (isLeavingSession()) {
        throw new Error("The person signed out before the archive was ready");
    }
    download(archiveFileName(now), serializeArchive(buildArchive(rows, now.getTime())), "application/json");
});
