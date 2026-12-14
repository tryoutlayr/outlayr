import { useIntlayer } from "react-intlayer";
import { Skeleton } from "skullet/react";

import { ImportTabs } from "./home";
import { ImportBar, ImportPage } from "./parts";

const noop = () => undefined;
const FILE_ROWS = [0, 1, 2] as const;
const APP_ROWS = [0, 1, 2, 3] as const;
const RECENT = [0, 1, 2, 3] as const;

function Group({ rows }: { rows: readonly number[] }) {
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <span className="bg-app-fill h-4 w-32 rounded-full" />
            <div className="bg-card rounded-app-xl min-w-0 overflow-clip border">
                {rows.map((row) => (
                    <div className="flex items-center gap-3 border-t px-4 py-3 first:border-t-0" key={row}>
                        <span className="bg-app-fill rounded-app-md size-10 flex-none" />
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="bg-app-fill h-2 w-32 rounded-full" />
                            <span className="bg-app-fill h-2 w-20 rounded-full opacity-60" />
                        </span>
                        <span className="bg-app-fill h-2 w-10 rounded-full" />
                    </div>
                ))}
            </div>
        </div>
    );
}

export function ImportPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    return (
        <Skeleton label={loadingLabel.value} loading>
            <ImportPage>
                <ImportBar />
                <ImportTabs count={0} onTab={noop} tab="new" />
                <div className="mt-5 grid min-w-0 items-start gap-x-6 gap-y-7 md:grid-cols-2">
                    <Group rows={FILE_ROWS} />
                    <Group rows={APP_ROWS} />
                </div>
                <div className="bg-card rounded-app-xl mt-6 min-w-0 overflow-clip border">
                    <div className="flex min-h-11 items-center gap-3 border-b px-4">
                        <span className="bg-app-fill h-2.5 w-28 rounded-full" />
                        <span className="bg-app-fill ms-auto h-2 w-16 rounded-full" />
                    </div>
                    {RECENT.map((row) => (
                        <div className="flex items-center gap-3 border-t px-4 py-3 first:border-t-0" key={row}>
                            <span className="bg-app-fill h-2 w-14 rounded-full" />
                            <span className="bg-app-fill h-2 w-16 rounded-full opacity-60" />
                            <span className="bg-app-fill h-2 w-24 rounded-full opacity-60" />
                            <span className="bg-app-fill ms-auto h-2 w-8 rounded-full" />
                            <span className="bg-app-fill h-2 w-12 rounded-full" />
                        </div>
                    ))}
                </div>
            </ImportPage>
        </Skeleton>
    );
}
