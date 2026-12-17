import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const alignClass = (align: "start" | "center" | "end") => {
    if (align === "end") {
        return "text-right";
    }
    if (align === "center") {
        return "text-center";
    }
    return "text-left";
};

function Table({ className, ...props }: ComponentProps<"table">) {
    return (
        <div data-slot="table-container" className="relative w-full min-w-0 overflow-x-auto">
            <table
                data-slot="table"
                className={cn("text-app-body w-full caption-bottom border-collapse", className)}
                {...props}
            />
        </div>
    );
}

function TableHeader({ className, ...props }: ComponentProps<"thead">) {
    return <thead data-slot="table-header" className={cn("text-app-muted text-app-label", className)} {...props} />;
}

function TableBody({ className, ...props }: ComponentProps<"tbody">) {
    return <tbody data-slot="table-body" className={cn("[&_tr:last-child]:border-b-0", className)} {...props} />;
}

function TableFooter({ className, ...props }: ComponentProps<"tfoot">) {
    return (
        <tfoot
            data-slot="table-footer"
            className={cn("border-app-rule bg-app-fill text-app-label border-t font-medium", className)}
            {...props}
        />
    );
}

function TableRow({ className, ...props }: ComponentProps<"tr">) {
    return (
        <tr
            data-slot="table-row"
            className={cn("border-app-rule hover:bg-app-hover border-b transition-colors", className)}
            {...props}
        />
    );
}

function TableHead({
    align = "start",
    className,
    numeric = false,
    ...props
}: Omit<ComponentProps<"th">, "align"> & { align?: "start" | "center" | "end"; numeric?: boolean }) {
    return (
        <th
            data-slot="table-head"
            data-align={align}
            className={cn(
                "text-app-muted text-app-label h-10 px-2 align-middle font-medium whitespace-nowrap",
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
                "text-app-body px-2 py-2.5 align-middle",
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

export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow };
