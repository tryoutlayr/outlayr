import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import type { ComponentProps, ReactNode } from "react";

import { NavigationMenuItem, NavigationMenuLink, NavigationMenuTrigger } from "@/components/ui/navigation-menu";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";

export type BarSection = "accounts" | "home" | "insights" | "plan" | "tools" | "transactions";

const ITEM =
    "group/item focus-visible:ring-app-tint/40 rounded-app-md relative flex h-10 cursor-pointer items-center gap-1 px-(--bar-gap) outline-none focus-visible:ring-2 xl:gap-1.5";

/** Takes the width of its bold self at all times, so becoming the current one moves nothing beside it. */
function Label({ children, strong }: { children: string; strong: boolean }) {
    return (
        <span
            className={cn(
                "block whitespace-nowrap transition-colors after:invisible after:block after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-label)]",
                strong ? "text-app-ink font-semibold" : "text-app-ink/80 group-hover/item:text-app-ink font-medium"
            )}
            data-label={children}
        >
            {children}
        </span>
    );
}

interface ItemProps {
    /** Follows the label: a count, or a link of its own. */
    aside?: ReactNode;
    children?: ReactNode;
    current: boolean;
    label: string;
    section: BarSection;
}

export function BarLink({
    aside,
    current,
    label,
    lead,
    section,
    to,
}: Omit<ItemProps, "children"> & { lead?: ReactNode; to: ComponentProps<typeof Link>["to"] }) {
    return (
        <NavigationMenuItem
            className="relative flex h-full items-center"
            data-bar-item={section}
            data-here={current || undefined}
        >
            <NavigationMenuLink className={ITEM} current={current} render={<Link to={to} />}>
                {lead}
                <Label strong={current}>{label}</Label>
            </NavigationMenuLink>
            {aside}
        </NavigationMenuItem>
    );
}

/** `children` is the panel. The label stands apart from the trigger's arrow, so it can become a link of its own. */
export function BarPanel({ aside, children, current, label, open, section }: ItemProps & { open: boolean }) {
    return (
        <NavigationMenuItem
            className="relative flex h-full items-center"
            data-bar-item={section}
            data-here={current || undefined}
            value={section}
        >
            <NavigationMenuTrigger aria-current={current ? "true" : undefined} className={ITEM}>
                <Label strong={current || open}>{label}</Label>
                {aside}
                <HugeiconsIcon
                    className={cn(
                        "text-app-muted size-3.5 transition-transform duration-(--duration-app-press) motion-reduce:transition-none",
                        open && "rotate-180"
                    )}
                    icon={ArrowDown01Icon}
                    strokeWidth={1.8}
                />
            </NavigationMenuTrigger>
            {children}
        </NavigationMenuItem>
    );
}

/**
 * The line under the open item, or under the page's own. The kit's indicator rests only on links, and most sections
 * here are triggers. Until this one is measured, the server's page draws the line with `data-here`.
 */
export function BarMarker({ active }: { active: BarSection | null }) {
    const marker = useRef<HTMLLIElement>(null);
    const spring = useRef<ReturnType<typeof createSpring<"width" | "x">>>(null);
    useLayoutMirror([active], () => {
        const node = marker.current;
        const list = node?.parentElement;
        if (!node || !list) {
            return;
        }
        let known: { width: number; x: number } | undefined;
        const align = () => {
            const item = active === null ? null : list.querySelector<HTMLElement>(`[data-bar-item="${active}"]`);
            if (!item?.offsetWidth) {
                node.hidden = true;
                spring.current?.stop();
                spring.current = null;
                return;
            }
            const next = { width: item.offsetWidth, x: item.offsetLeft };
            node.hidden = false;
            if (!spring.current) {
                const draw = ({ width, x }: Readonly<typeof next>) => {
                    node.style.width = `${width}px`;
                    node.style.translate = `${x}px 0`;
                };
                draw(next);
                spring.current = createSpring(next, "settle", draw);
            } else if (known) {
                // The bar itself changed size: the line belongs to its item and does not trail behind it.
                spring.current.jump(next);
            } else {
                spring.current.to(next);
            }
            known = next;
            list.dataset.measured = "";
        };
        align();
        const sized = new ResizeObserver(() => {
            const item = list.querySelector<HTMLElement>(`[data-bar-item="${active}"]`);
            if (!known || !item || item.offsetLeft !== known.x || item.offsetWidth !== known.width) {
                align();
            }
        });
        sized.observe(list);
        for (const item of list.children) {
            sized.observe(item);
        }
        return () => sized.disconnect();
    });
    useOnUnmount(() => spring.current?.stop());
    return <li aria-hidden="true" data-bar-marker hidden ref={marker} />;
}
