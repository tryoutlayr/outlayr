import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "panelui-web/button";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { PeriodPickerTitle } from "@/components/dashboard/shell/top-bar";

import { AccountMenu, CategoryMenu } from "./filter-bar";
import { usePeriodHeading } from "./format";
import type { SetupState } from "./model";

export function HomeHeader({ quiet, setup }: { quiet: boolean; setup: SetupState | null }) {
    const { add } = useIntlayer("dashboard");
    const { open } = useAccountFlows();
    const title = usePeriodHeading();
    return (
        <div className="min-w-0">
            <div className="flex min-h-[38px] flex-wrap items-center gap-x-2.5 gap-y-2">
                <h1 className="sr-only">{title}</h1>
                <div className="me-auto min-w-0 flex-1">
                    <PeriodPickerTitle />
                </div>
                {setup ? null : (
                    <>
                        <div className="order-last flex w-full flex-wrap items-center gap-2 @4xl:order-0 @4xl:w-auto">
                            <AccountMenu home quiet={quiet} />
                            <CategoryMenu home />
                        </div>
                        <span aria-hidden className="bg-app-rule mx-1 hidden h-[22px] w-px @4xl:block" />
                    </>
                )}
                <div className="shrink-0">
                    <Button
                        aria-label={add.entry.value}
                        className="@max-[28rem]:size-9 @max-[28rem]:p-0"
                        onClick={() => open({ kind: "entry" })}
                    >
                        <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />
                        <span className="@max-[28rem]:hidden">{add.entry}</span>
                    </Button>
                </div>
            </div>
            <StatusBars />
        </div>
    );
}
