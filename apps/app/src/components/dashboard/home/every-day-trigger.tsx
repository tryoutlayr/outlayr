import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useToast } from "panelui-web/toast";
import { useState, useTransition } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { warmChunk } from "@/lib/chunk-reload";
import { cn } from "@/lib/utils";

import { everyDayKind } from "./model";

type CalendarModule = typeof import("./every-day");
let calendarRequest: Promise<CalendarModule> | undefined;

function prepareCalendar() {
    if (!calendarRequest) {
        // A failed optional view must not reload the dashboard underneath the visitor.
        const request = import("./every-day").catch((error: Error) => {
            calendarRequest = undefined;
            throw error;
        });
        calendarRequest = request;
        warmChunk(() => request);
    }
    return calendarRequest;
}

function warmCalendar() {
    void prepareCalendar();
}

export function EveryDayTrigger({ className }: { className?: string }) {
    const { filters } = useDashboard();
    const copy = useIntlayer("dashboard-home");
    const { crash } = useIntlayer("dashboard-shell");
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const [panel, setPanel] = useState<CalendarModule | null>(null);
    const [pending, startTransition] = useTransition();
    const label = everyDayKind(filters.range) === "year" ? copy.everyDay.monthTitle : copy.everyDay.title;

    const load = () => {
        if (panel !== null) {
            return;
        }
        startTransition(async () => {
            try {
                setPanel(await prepareCalendar());
            } catch {
                toast.add({
                    actionProps: { children: crash.reload.value, onClick: () => window.location.reload() },
                    title: crash.title.value,
                    type: "destructive",
                });
            }
        });
    };

    return (
        <Popover
            onOpenChange={(next) => {
                setOpen(next);
                if (next) {
                    load();
                }
            }}
            open={open}
        >
            <PopoverTrigger
                aria-busy={pending}
                className={cn(
                    "text-app-muted hover:text-app-ink text-app-label focus-visible:rounded-app-xs focus-visible:outline-app-tint inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 outline-none focus-visible:outline-2 focus-visible:outline-offset-2",
                    className
                )}
                onFocus={warmCalendar}
                onPointerDown={warmCalendar}
                onPointerEnter={warmCalendar}
                type="button"
            >
                <HugeiconsIcon icon={Calendar03Icon} size={16} strokeWidth={2} />
                <span>{label}</span>
            </PopoverTrigger>
            {panel === null ? null : (
                <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-4" sideOffset={8}>
                    <panel.EveryDayPanel />
                </PopoverContent>
            )}
        </Popover>
    );
}
