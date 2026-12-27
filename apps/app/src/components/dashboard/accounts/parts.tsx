import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { useNavigate } from "@tanstack/react-router";
import { Kpi } from "panelui-web/kpi";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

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
    right,
    title,
}: {
    children: ReactNode;
    className?: string;
    right?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className={cn("min-w-0", className)}>
            <SectionHead right={right} title={title} />
            {children}
        </section>
    );
}

/** A bar in the ink colour: how far along, with no good or bad reading of it. */
export function Meter({ className = "", max, value }: { className?: string; max: number; value: number }) {
    return (
        <Kpi.Progress
            className={`[&_[role=progressbar]]:bg-muted [--pu-color:var(--foreground)] ${className}`}
            maxValue={max}
            value={value}
        />
    );
}

export function SortMenu({ onSort, sort }: { onSort: (sort: AccountSort) => void; sort: AccountSort }) {
    const { actions } = useIntlayer("dashboard-accounts");
    const navigate = useNavigate();
    const phone = useViewport({ below: 40 });
    const choice = (value: AccountSort, label: ReactNode) => (
        <DropdownMenuItem onClick={() => onSort(value)}>
            {label}
            {sort === value ? <Glyph icon={Tick02Icon} className="text-app-tint ms-auto" size={16} /> : null}
        </DropdownMenuItem>
    );
    let label: ReactNode = sort === "order" ? actions.sortByOrder : actions.sortByBalance;
    if (phone) {
        label = sort === "order" ? actions.yourOrder : actions.byBalance;
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" />}>
                {label}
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
