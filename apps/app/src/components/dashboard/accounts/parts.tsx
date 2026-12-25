import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { useNavigate } from "@tanstack/react-router";
import { Kpi } from "panelui-web/kpi";
import { Tabs } from "panelui-web/tabs";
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
import { viewTransition } from "@/lib/motion";
import { useViewport } from "@/lib/viewport";

import { Glyph } from "./glyph";
import type { AccountSort } from "./model";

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
            <Tabs.List>
                {options.map((option) => (
                    <Tabs.Trigger key={option.value} value={option.value}>
                        {option.label}
                    </Tabs.Trigger>
                ))}
            </Tabs.List>
        </Tabs>
    );
}
