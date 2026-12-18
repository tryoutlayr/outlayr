import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { viewTransition } from "@/lib/motion";

const LEFT_ROWS = [0, 1, 2, 3];
const RIGHT_ROWS = [0, 1, 2, 3];
const SCENARIO_ROWS = [0, 1, 2, 3];
const CELLS = [0, 1, 2, 3];

export function GoalDetailSkeleton() {
    const copy = useIntlayer("dashboard-goals");
    return (
        <main className="@container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
            <div className="border-b">
                <PageBar
                    leading={
                        <Button
                            aria-label={copy.back.value}
                            className="text-muted-foreground -ms-2"
                            nativeButton={false}
                            render={<Link to="/goals" viewTransition={viewTransition("push-left", { back: true })} />}
                            size="icon"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowLeft01Icon} size={18} />
                        </Button>
                    }
                    title={copy.detail.detailsTitle}
                />
            </div>
            <div className="grid grid-cols-2 gap-x-8 gap-y-5 border-b py-6 @min-[40rem]:grid-cols-4">
                {CELLS.map((cell) => (
                    <div className="min-w-0" key={cell}>
                        <Skeleton className="h-3.5 w-[90px]" />
                        <Skeleton className="mt-2.5 h-7 w-[156px] max-w-full" />
                    </div>
                ))}
            </div>
            <div className="grid min-w-0 gap-8 pt-6 pb-8 @min-[52rem]:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] @min-[52rem]:gap-x-[30px] @min-[52rem]:gap-y-0">
                <div className="min-w-0">
                    <h3 className="text-app-compact font-semibold">{copy.chart.title}</h3>
                    <Skeleton className="rounded-app-md mt-4 h-[244px] w-full" />
                    <h3 className="text-app-compact mt-6 font-semibold">{copy.contributions.title}</h3>
                    {LEFT_ROWS.map((row) => (
                        <div className="grid grid-cols-[1fr_2fr_1fr_1fr] gap-7 border-t py-5" key={row}>
                            {CELLS.map((cell) => (
                                <Skeleton className="h-3.5 w-[76%]" key={cell} />
                            ))}
                        </div>
                    ))}
                </div>
                <div className="@min-[52rem]:border-app-rule min-w-0 border-t pt-6 @min-[52rem]:border-t-0 @min-[52rem]:border-l @min-[52rem]:pl-[30px]">
                    <h3 className="text-app-compact font-semibold">{copy.detail.detailsTitle}</h3>
                    {RIGHT_ROWS.map((row) => (
                        <div className="grid grid-cols-2 gap-7 border-t py-5" key={row}>
                            <Skeleton className="h-3.5 w-[76%]" />
                            <Skeleton className="h-3.5 w-[76%]" />
                        </div>
                    ))}
                    <h3 className="text-app-compact mt-6 font-semibold">{copy.finish.scenariosTitle}</h3>
                    {SCENARIO_ROWS.map((row) => (
                        <div className="grid grid-cols-3 gap-7 border-t py-5" key={row}>
                            <Skeleton className="h-3.5 w-[76%]" />
                            <Skeleton className="h-3.5 w-[76%]" />
                            <Skeleton className="h-3.5 w-[76%]" />
                        </div>
                    ))}
                </div>
            </div>
        </main>
    );
}
