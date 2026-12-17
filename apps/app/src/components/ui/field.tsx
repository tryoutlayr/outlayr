import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps, ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

function FieldSet({ className, ...props }: ComponentProps<"fieldset">) {
    return (
        <fieldset
            data-slot="field-set"
            className={cn(
                "flex flex-col gap-4 has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3",
                className
            )}
            {...props}
        />
    );
}

function FieldLegend({
    className,
    variant = "legend",
    ...props
}: ComponentProps<"legend"> & { variant?: "legend" | "label" }) {
    return (
        <legend
            data-slot="field-legend"
            data-variant={variant}
            className={cn(
                "text-app-ink data-[variant=label]:text-app-label data-[variant=legend]:text-app-body mb-1.5 font-medium",
                className
            )}
            {...props}
        />
    );
}

function FieldGroup({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="field-group"
            className={cn(
                "group/field-group @container/field-group flex w-full flex-col gap-5 data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-4",
                className
            )}
            {...props}
        />
    );
}

const fieldVariants = cva("group/field data-[invalid=true]:text-app-warn flex w-full gap-2", {
    variants: {
        orientation: {
            vertical: "flex-col *:w-full [&>.sr-only]:w-auto",
            horizontal:
                "flex-row items-center has-[>[data-slot=field-content]]:items-start *:data-[slot=field-label]:flex-auto has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
            responsive:
                "flex-col *:w-full @md/field-group:flex-row @md/field-group:items-center @md/field-group:*:w-auto @md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:*:data-[slot=field-label]:flex-auto [&>.sr-only]:w-auto @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
        },
    },
    defaultVariants: {
        orientation: "vertical",
    },
});

function Field({
    className,
    orientation = "vertical",
    ...props
}: ComponentProps<"div"> & VariantProps<typeof fieldVariants>) {
    return (
        <div
            data-slot="field"
            data-orientation={orientation}
            className={cn(fieldVariants({ orientation }), className)}
            {...props}
        />
    );
}

function FieldContent({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="field-content"
            className={cn("group/field-content flex flex-1 flex-col gap-0.5 leading-snug", className)}
            {...props}
        />
    );
}

function FieldLabel({ className, ...props }: ComponentProps<typeof Label>) {
    return (
        <Label
            data-slot="field-label"
            className={cn(
                "group/field-label peer/field-label text-app-body text-app-ink has-data-checked:border-app-tint/30 has-data-checked:bg-app-selected has-[>[data-slot=field]]:rounded-app-sm has-[>[data-slot=field]]:border-app-rule has-[>[data-slot=field]]:not-has-[:disabled,[data-disabled]]:hover:bg-app-hover has-[>[data-slot=field]]:has-[:focus-visible]:border-app-tint has-[>[data-slot=field]]:has-[:focus-visible]:ring-app-tint/22 flex w-fit gap-2 leading-snug group-data-[disabled=true]/field:opacity-50 has-[>[data-slot=field]]:border has-[>[data-slot=field]]:has-[:focus-visible]:ring-3 *:data-[slot=field]:p-2.5",
                "has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col",
                className
            )}
            {...props}
        />
    );
}

function FieldTitle({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="field-label"
            className={cn(
                "text-app-body text-app-ink flex w-fit items-center gap-2 font-medium group-data-[disabled=true]/field:opacity-50",
                className
            )}
            {...props}
        />
    );
}

function FieldDescription({ className, ...props }: ComponentProps<"p">) {
    return (
        <p
            data-slot="field-description"
            className={cn(
                "text-app-caption text-app-muted text-left leading-normal font-normal group-has-data-[slot=field-error]/field:hidden last:mt-0 nth-last-2:-mt-1 [[data-variant=legend]+&]:-mt-1.5",
                "[&>a]:text-app-tint [&>a]:underline [&>a]:underline-offset-4",
                className
            )}
            {...props}
        />
    );
}

function FieldSeparator({
    children,
    className,
    ...props
}: ComponentProps<"div"> & {
    children?: ReactNode;
}) {
    return (
        <div
            data-slot="field-separator"
            data-content={!!children}
            className={cn(
                "text-app-label relative -my-2 h-5 group-data-[variant=outline]/field-group:-mb-2",
                className
            )}
            {...props}
        >
            <Separator className="absolute inset-0 top-1/2" />
            {children && (
                <span
                    className="bg-app-bg text-app-muted relative mx-auto block w-fit px-2"
                    data-slot="field-separator-content"
                >
                    {children}
                </span>
            )}
        </div>
    );
}

function errorContent(children: ReactNode, errors: ({ message?: string } | undefined)[] | undefined) {
    if (children) {
        return children;
    }
    if (!errors?.length) {
        return null;
    }
    const unique = new Map<string | undefined, { message?: string } | undefined>();
    for (const error of errors) {
        if (!unique.has(error?.message)) {
            unique.set(error?.message, error);
        }
    }
    const list = [...unique.values()];
    if (list.length === 1) {
        return list[0]?.message;
    }
    return (
        <ul className="ms-4 flex list-disc flex-col gap-1">
            {list.map((error) => (error?.message ? <li key={error.message}>{error.message}</li> : null))}
        </ul>
    );
}

function FieldError({
    className,
    children,
    errors,
    ...props
}: ComponentProps<"div"> & {
    errors?: ({ message?: string } | undefined)[];
}) {
    const content = errorContent(children, errors);
    if (!content) {
        return null;
    }
    return (
        <div
            data-slot="field-error"
            className={cn("text-app-caption text-app-warn font-normal", className)}
            role="alert"
            {...props}
        >
            {content}
        </div>
    );
}

export {
    Field,
    FieldContent,
    FieldDescription,
    FieldError,
    FieldGroup,
    FieldLabel,
    FieldLegend,
    FieldSeparator,
    FieldSet,
    FieldTitle,
};
