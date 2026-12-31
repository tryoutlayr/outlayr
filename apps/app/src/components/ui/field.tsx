import {
    Field as FieldPrimitive,
    FieldDescription as FieldDescriptionPrimitive,
    FieldError as FieldErrorPrimitive,
    FieldGroup as FieldGroupPrimitive,
    FieldLabel as FieldLabelPrimitive,
} from "@ui-sdk/react/field";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { createContext, useContext } from "react";
import type { ComponentProps } from "react";

import { LABEL } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

const InsideField = createContext(false);

function FieldGroup({ className, ...props }: Styled<ComponentProps<typeof FieldGroupPrimitive>>) {
    return (
        <FieldGroupPrimitive
            className={cn(
                "group/field-group @container/field-group flex w-full flex-col gap-5 data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-4",
                className
            )}
            {...props}
        />
    );
}

const fieldVariants = cva("group/field flex w-full min-w-0 gap-2", {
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
}: Styled<ComponentProps<typeof FieldPrimitive>> & VariantProps<typeof fieldVariants>) {
    return (
        <InsideField value>
            <FieldPrimitive
                data-orientation={orientation}
                className={cn(fieldVariants({ orientation }), className)}
                {...props}
            />
        </InsideField>
    );
}

function FieldLabel({ className, ...props }: Styled<ComponentProps<typeof FieldLabelPrimitive>>) {
    return (
        <FieldLabelPrimitive
            className={cn(
                LABEL,
                "group/field-label peer/field-label has-data-checked:border-app-tint/30 has-data-checked:bg-app-selected has-[>[data-slot=field]]:rounded-app-sm has-[>[data-slot=field]]:border-app-rule has-[>[data-slot=field]]:not-has-[:disabled,[data-disabled]]:hover:bg-app-hover has-[>[data-slot=field]]:has-[:focus-visible]:outline-app-focus flex w-fit gap-2 has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col has-[>[data-slot=field]]:border has-[>[data-slot=field]]:has-[:focus-visible]:outline-2 has-[>[data-slot=field]]:has-[:focus-visible]:outline-offset-1 *:data-[slot=field]:p-2.5",
                className
            )}
            {...props}
        />
    );
}

function FieldDescription({ className, ...props }: Styled<ComponentProps<typeof FieldDescriptionPrimitive>>) {
    return (
        <FieldDescriptionPrimitive
            className={cn(
                "text-app-caption text-app-muted [&>a]:text-app-tint text-left leading-4 font-normal group-has-data-[slot=field-error]/field:hidden last:mt-0 nth-last-2:-mt-1 [&>a]:underline [&>a]:underline-offset-4 [[data-variant=legend]+&]:-mt-1.5",
                className
            )}
            {...props}
        />
    );
}

/** Shows whenever it has something to say, whatever the field's own validity: the screen decides. */
function FieldError({
    children,
    className,
    match = true,
    ...props
}: Styled<ComponentProps<typeof FieldErrorPrimitive>>) {
    const inside = useContext(InsideField);
    if (!children) {
        return null;
    }
    return (
        <FieldErrorPrimitive
            className={cn(
                "text-destructive text-app-caption leading-4 font-medium transition-[opacity,translate] duration-200 motion-reduce:transition-none starting:-translate-y-1 starting:opacity-0",
                className
            )}
            match={match}
            // The kit announces an error only inside a field. A form's own error has to announce itself.
            role={inside ? undefined : "alert"}
            {...props}
        >
            {children}
        </FieldErrorPrimitive>
    );
}

export { Field, FieldDescription, FieldError, FieldGroup, FieldLabel };
