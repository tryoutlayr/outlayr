import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactElement, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { NavigationMenuContent, NavigationMenuLink } from "@/components/ui/navigation-menu";
import { cn } from "@/lib/utils";

export const PANEL_ROW =
    "hover:bg-app-hover focus-visible:ring-app-tint/40 rounded-app-sm flex min-h-9 w-full items-center gap-2.5 px-2.5 py-1.5 text-start outline-none focus-visible:ring-2";

export function Panel({ children, label }: { children: ReactNode; label: string }) {
    return (
        <NavigationMenuContent aria-label={label} className="flex min-w-60 flex-col p-2">
            {children}
        </NavigationMenuContent>
    );
}

export function PanelRule() {
    return <span aria-hidden="true" className="bg-app-rule mx-2.5 my-1.5 h-px shrink-0" />;
}

/** `link` is the router's own `<Link>`, so its route and params stay typed. */
export function PanelLink({
    aside,
    children,
    heading = false,
    lead,
    link,
    title,
}: {
    aside?: ReactNode;
    children: ReactNode;
    heading?: boolean;
    lead?: ReactNode;
    link: ReactElement;
    title?: string;
}) {
    return (
        <NavigationMenuLink className={PANEL_ROW} render={link} title={title}>
            {lead}
            <span className={cn("max-w-56 min-w-0 flex-1 truncate", heading ? "font-semibold" : "font-medium")}>
                {children}
            </span>
            {aside ? <span className="dash-figure text-app-label ms-6 shrink-0">{aside}</span> : null}
            {heading ? (
                <HugeiconsIcon
                    className="text-app-muted shrink-0"
                    icon={ArrowRight01Icon}
                    size={15}
                    strokeWidth={1.8}
                />
            ) : null}
        </NavigationMenuLink>
    );
}

/** Something waiting for an answer: a number in the bar, the words in the panel. */
export function Waiting({ children }: { children: ReactNode }) {
    return (
        <span className="rounded-app-xs bg-app-tint/15 font-app-mono text-app-micro text-app-tint flex h-5 min-w-5 items-center justify-center px-1 tabular-nums">
            {children}
        </span>
    );
}

export function PanelMore({ count, link }: { count: number; link: ReactElement }) {
    const { more } = useIntlayer("dashboard-shell").sidebarAccounts;
    return count > 0 ? (
        <PanelLink lead={<span aria-hidden="true" className="w-5 shrink-0" />} link={link}>
            <span className="text-app-muted">{more({ count: String(count) })}</span>
        </PanelLink>
    ) : null;
}
