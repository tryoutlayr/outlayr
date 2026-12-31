import { productNewsOnByDefault } from "@outlayr/shared/consent";
import { useLoaderData } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { ProductNewsChoice } from "@/lib/product-news";

import { AuthHead, AuthSplit } from "./auth";

export function ProductNewsRow({
    checked,
    hint,
    label,
    onChange,
}: {
    checked: boolean;
    hint: ReactNode;
    label: ReactNode;
    onChange: (checked: boolean) => void;
}) {
    const inputId = useId();
    const labelId = useId();
    const hintId = useId();
    return (
        <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
                <label
                    className="text-app-label text-app-ink block cursor-pointer font-medium"
                    htmlFor={inputId}
                    id={labelId}
                >
                    {label}
                </label>
                <p className="text-muted-foreground text-app-label mt-0.5" id={hintId}>
                    {hint}
                </p>
            </div>
            <Switch
                aria-describedby={hintId}
                aria-labelledby={labelId}
                checked={checked}
                id={inputId}
                onCheckedChange={onChange}
            />
        </div>
    );
}

export function ProductNewsReady({ email, onOpen }: { email: string; onOpen: (choice: ProductNewsChoice) => void }) {
    const copy = useIntlayer("sign-in");
    const { country } = useLoaderData({ from: "__root__" });
    const [on, setOn] = useState(() => productNewsOnByDefault(country));
    const submit = (event: FormEvent) => {
        event.preventDefault();
        onOpen(on ? "yes" : "no");
    };
    return (
        <AuthSplit anchored step="ready">
            <AuthHead body={<span className="ph-no-capture">{email}</span>} title={copy.readyTitle} />
            <form className="flex flex-col gap-4" onSubmit={submit}>
                <ProductNewsRow
                    checked={on}
                    hint={copy.productNewsHint}
                    label={copy.productNewsLabel}
                    onChange={setOn}
                />
                <Button look="panel" size="lg" type="submit">
                    {copy.openLedger}
                </Button>
            </form>
        </AuthSplit>
    );
}
