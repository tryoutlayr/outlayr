import { useLocalData } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { activeProfileId, ledgerKey } from "@/lib/active-profile";
import { reportAnalyticsChoiceCommand } from "@/lib/analytics-choice";
import { useCloudAccount } from "@/lib/convex";
import { useLayoutMirror, useMirror } from "@/lib/lifecycle";
import { crashReporter, flushLaunchLink, posthog, startPostHog } from "@/lib/posthog";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { fireAtomCommand } from "@/state/use-atom-action";

export function useAnalyticsConsent() {
    const { db } = useLocalData();
    const share = useMeta(db, "shareAnalytics");
    const crash = useMeta(db, "shareCrashReports");
    const account = useCloudAccount();
    useLayoutMirror([db, share, crash], () => {
        if (db !== null) {
            startPostHog(share, crash);
        }
    });
    useMirror([db, share], () => {
        if (posthog === null || db === null) {
            return;
        }
        void (share ? posthog.optIn().then(flushLaunchLink) : posthog.optOut());
    });
    useMirror([db, crash], () => {
        if (crashReporter === null || db === null) {
            return;
        }
        void (crash ? crashReporter.optIn() : crashReporter.optOut());
    });
    useMirror([db, share, crash, account], () => {
        if (db !== null && account) {
            fireAtomCommand(
                appAtomRegistry,
                reportAnalyticsChoiceCommand,
                { crash, profileId: ledgerKey(activeProfileId()), share },
                {},
                SILENT
            );
        }
    });
    return db !== null;
}
