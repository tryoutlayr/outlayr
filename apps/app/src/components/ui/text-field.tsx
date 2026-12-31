import type { ComponentProps, ReactNode } from "react";

import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { InputProps } from "@/components/ui/input";

export interface TextFieldProps extends Omit<Extract<InputProps, { look: "panel" }>, "children" | "look"> {
    description?: ReactNode;
    error?: ReactNode;
    invalid?: ComponentProps<typeof Field>["invalid"];
    label: ReactNode;
}

export function TextField({ description, error, invalid, label, ...input }: TextFieldProps) {
    return (
        // Left undefined, the field still shows what the browser's own validation finds on submit.
        <Field invalid={invalid ?? (error ? true : undefined)} look="panel">
            <FieldLabel>{label}</FieldLabel>
            <Input look="panel" {...input} />
            {description && !error ? <FieldDescription>{description}</FieldDescription> : null}
            <FieldError>{error}</FieldError>
        </Field>
    );
}
