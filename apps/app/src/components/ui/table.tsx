import { createContext, useContext } from "react";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

type TableVariant = "default" | "flush";

/**
 * `flush` has no gutter of its own, for a table in a panel or on the page itself: its end cells meet its edges,
 * and the line under its head is a shadow, so it stays when a head row drops its border.
 */
const LOOK = {
    default: {
        body: "[&_tr:last-child]:border-b-0",
        cell: "text-app-body px-2 py-2.5 align-middle",
        container: "relative w-full min-w-0 overflow-x-auto",
        head: "text-app-muted text-app-label h-10 px-2 align-middle font-medium whitespace-nowrap",
        header: "text-app-muted text-app-label",
        row: "border-app-rule hover:bg-app-hover border-b transition-colors",
        table: "text-app-body w-full caption-bottom border-collapse",
    },
    flush: {
        body: "[&_tr:last-child]:border-0",
        cell: "px-3 py-3 align-middle first:ps-0 last:pe-0",
        container: "relative w-full overflow-auto",
        head: "text-muted-foreground h-10 px-3 align-middle text-xs font-medium whitespace-nowrap first:ps-0 last:pe-0",
        header: "[&_tr]:shadow-[inset_0_-1px_0_var(--border)] [&_tr]:hover:bg-transparent",
        row: "border-border hover:bg-muted/40 border-b transition-colors",
        table: "w-full caption-bottom border-collapse text-sm",
    },
} as const;

const Variant = createContext<TableVariant>("default");

const alignClass = (align: "start" | "center" | "end") => {
    if (align === "end") {
        return "text-right";
    }
    if (align === "center") {
        return "text-center";
    }
    return "text-left";
};

function Table({
    className,
    containerClassName,
    variant = "default",
    ...props
}: ComponentProps<"table"> & { containerClassName?: string; variant?: TableVariant }) {
    return (
        <Variant value={variant}>
            <div data-slot="table-container" className={cn(LOOK[variant].container, containerClassName)}>
                <table data-slot="table" className={cn(LOOK[variant].table, className)} {...props} />
            </div>
        </Variant>
    );
}

function TableHeader({ className, ...props }: ComponentProps<"thead">) {
    return <thead data-slot="table-header" className={cn(LOOK[useContext(Variant)].header, className)} {...props} />;
}

function TableBody({ className, ...props }: ComponentProps<"tbody">) {
    return <tbody data-slot="table-body" className={cn(LOOK[useContext(Variant)].body, className)} {...props} />;
}

function TableRow({ className, ...props }: ComponentProps<"tr">) {
    return <tr data-slot="table-row" className={cn(LOOK[useContext(Variant)].row, className)} {...props} />;
}

function TableHead({
    align = "start",
    className,
    numeric = false,
    ...props
}: Omit<ComponentProps<"th">, "align"> & { align?: "start" | "center" | "end"; numeric?: boolean }) {
    return (
        <th
            scope="col"
            data-slot="table-head"
            data-align={align}
            className={cn(
                LOOK[useContext(Variant)].head,
                alignClass(align),
                numeric && "font-app-mono tabular-nums",
                className
            )}
            {...props}
        />
    );
}

function TableCell({
    align = "start",
    className,
    numeric = false,
    ...props
}: Omit<ComponentProps<"td">, "align"> & { align?: "start" | "center" | "end"; numeric?: boolean }) {
    return (
        <td
            data-slot="table-cell"
            data-align={align}
            className={cn(
                LOOK[useContext(Variant)].cell,
                alignClass(align),
                numeric && "font-app-mono tabular-nums",
                className
            )}
            {...props}
        />
    );
}

function TableCaption({ className, ...props }: ComponentProps<"caption">) {
    return (
        <caption data-slot="table-caption" className={cn("text-app-muted text-app-label mt-3", className)} {...props} />
    );
}

export { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow };
