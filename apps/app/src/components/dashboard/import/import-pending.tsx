import { useIntlayer } from "react-intlayer";
import { Skeleton } from "skullet/react";

import { ImportTabs } from "./home";
import { ImportBar, ImportPage } from "./parts";

const noop = () => undefined;
const FILE_ROWS = [0, 1, 2] as const;
const APP_ROWS = [0, 1, 2, 3] as const;
const RECENT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function SourceSkeleton({ rows }: { rows: readonly number[] }) {
    return (
        <div className="divide-app-rule border-app-rule flex min-w-0 flex-col divide-y border-b">
            {rows.map((row) => (
                <div className="flex min-h-[68px] items-center gap-3 px-1 py-3" key={row}>
                    <span className="bg-app-fill rounded-app-xs size-6 flex-none" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <span className="bg-app-fill h-3.5 w-40 max-w-full rounded-full" />
                        <span className="bg-app-fill h-3 w-56 max-w-full rounded-full opacity-60" />
                    </span>
                </div>
            ))}
        </div>
    );
}

function RecentSkeleton() {
    return (
        <div className="divide-app-rule border-app-rule flex min-w-0 flex-col divide-y border-b">
            {RECENT.map((row) => (
                <div className="flex min-h-14 items-center gap-3 px-1 py-2.5 sm:px-2" key={row}>
                    <span className="bg-app-fill h-2.5 w-40 max-w-[45%] min-w-0 rounded-full" />
                    <span className="bg-app-fill ms-auto h-2.5 w-16 flex-none rounded-full" />
                    <span className="bg-app-fill h-2 w-10 flex-none rounded-full opacity-60" />
                </div>
            ))}
        </div>
    );
}

export function ImportPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const { home, sources } = useIntlayer("dashboard-import");
    return (
        <Skeleton label={loadingLabel.value} loading>
            <ImportPage>
                <ImportBar />
                <ImportTabs count={0} onTab={noop} tab="new" />
                <div className="border-app-strong rounded-app-lg mt-4 flex items-center gap-4 border border-dashed px-4 py-4 sm:px-6 sm:py-5">
                    <span className="bg-app-fill rounded-app-sm hidden size-7 flex-none sm:block" />
                    <span className="flex min-w-0 flex-1 flex-col gap-2">
                        <span className="bg-app-fill h-2.5 w-44 max-w-full rounded-full" />
                        <span className="bg-app-fill h-2 w-72 max-w-full rounded-full opacity-60" />
                    </span>
                    <span className="bg-app-fill rounded-app-sm hidden h-9 w-28 flex-none sm:block" />
                </div>
                <div className="mt-5 grid min-w-0 items-start gap-x-8 gap-y-7 @5xl:grid-cols-[456px_minmax(0,1fr)]">
                    <div className="@5xl:border-app-rule flex min-w-0 flex-col gap-7 @5xl:border-e @5xl:pe-8">
                        <section className="flex min-w-0 flex-col">
                            <h2 className="text-app-title h-9 leading-6 font-semibold">{home.statements}</h2>
                            <SourceSkeleton rows={FILE_ROWS} />
                        </section>
                        <section className="flex min-w-0 flex-col">
                            <h2 className="text-app-title h-9 leading-6 font-semibold">{sources.fromApp}</h2>
                            <SourceSkeleton rows={APP_ROWS} />
                        </section>
                    </div>
                    <section className="flex min-w-0 flex-col">
                        <h2 className="text-app-title h-9 leading-6 font-semibold">{home.recent}</h2>
                        <RecentSkeleton />
                    </section>
                </div>
            </ImportPage>
        </Skeleton>
    );
}
