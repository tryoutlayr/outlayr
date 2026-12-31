import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Meter as MeterRoot, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { SteadyLabel } from "../steady-label";
import { Glyph } from "./glyph";
import type { AccountSort } from "./model";

export function SectionHead({ count, right, title }: { count?: number; right?: ReactNode; title: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-3 border-b">
            <h2 className="text-app-label min-w-0 font-semibold wrap-anywhere">{title}</h2>
            {right ??
                (count === undefined ? null : (
                    <span className="text-muted-foreground text-app-caption font-mono font-normal tabular-nums">
                        {count}
                    </span>
                ))}
        </div>
    );
}

export function Section({
    children,
    className,
    flow,
    right,
    title,
}: {
    children: ReactNode;
    className?: string;
    /** Names the section to `reflow`, so it glides when one above it grows or goes. */
    flow?: string;
    right?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className={cn("min-w-0", className)} data-flow={flow}>
            <SectionHead right={right} title={title} />
            {children}
        </section>
    );
}

/** A bar in the ink colour: how far along, with no good or bad reading of it. */
export function Meter({
    className,
    label,
    max,
    value,
    valueText,
}: {
    className?: string;
    label: string;
    max: number;
    value: number;
    valueText: string;
}) {
    return (
        <MeterRoot aria-label={label} className={className} getValueLabel={() => valueText} max={max} value={value}>
            <MeterTrack>
                <MeterIndicator />
            </MeterTrack>
        </MeterRoot>
    );
}

export function SortMenu({
    hidden = false,
    onSort,
    sort,
}: {
    /** Keeps the room, so the row it sits in never changes. */
    hidden?: boolean;
    onSort: (sort: AccountSort) => void;
    sort: AccountSort;
}) {
    const { actions } = useIntlayer("dashboard-accounts");
    const navigate = useNavigate();
    const phone = useViewport({ below: 40 });
    const choice = (value: AccountSort, label: ReactNode) => (
        <DropdownMenuItem onClick={() => onSort(value)}>
            {label}
            {sort === value ? <Glyph icon={Tick02Icon} className="text-app-tint ms-auto" size={16} /> : null}
        </DropdownMenuItem>
    );
    const labels = phone
        ? { balance: actions.byBalance.value, order: actions.yourOrder.value }
        : { balance: actions.sortByBalance.value, order: actions.sortByOrder.value };
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button className={cn(hidden && "invisible")} variant="ghost" />}>
                <SteadyLabel options={Object.values(labels)}>{labels[sort]}</SteadyLabel>
                <Glyph icon={ChevronDownIcon} className="text-muted-foreground" size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-50" sideOffset={4}>
                {choice("order", actions.yourOrder)}
                {choice("balance", actions.byBalance)}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    onClick={() => navigate({ to: "/accounts/reorder", viewTransition: viewTransition("push-left") })}
                >
                    {actions.reorder}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function Segments<Value extends string>({
    onPick,
    options,
    value,
}: {
    onPick: (value: Value) => void;
    options: readonly { label: ReactNode; value: Value }[];
    value: Value;
}) {
    return (
        <Tabs
            onValueChange={(next) => {
                const picked = options.find((option) => option.value === next);
                if (picked) {
                    onPick(picked.value);
                }
            }}
            value={value}
        >
            <TabsList className="bg-app-rail gap-0.5 group-data-horizontal/tabs:h-auto">
                {options.map((option) => (
                    <TabsTrigger
                        className="text-app-label h-7 flex-none px-2.5"
                        key={option.value}
                        value={option.value}
                    >
                        {option.label}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}
