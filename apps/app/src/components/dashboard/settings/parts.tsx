import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { Link, useRouteContext } from "@tanstack/react-router";
import { ChoiceCards } from "panelui-web/choice-cards";
import { Frame } from "panelui-web/frame";
import { Label } from "panelui-web/label";
import { Tabs } from "panelui-web/tabs";
import { useToast } from "panelui-web/toast";
import { createContext, useContext, useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { IconButton } from "@/components/ui/icon-button";
import { Radio } from "@/components/ui/radio";
import { Switch } from "@/components/ui/switch";
import { writeSettings } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { StatusBars } from "../shell/status-bars";

export function SectionHead({
    action,
    backTo = "/settings",
    title,
}: {
    action?: ReactNode;
    backTo?: "/settings" | "/settings/connections";
    title: ReactNode;
}) {
    const { sections, title: settings } = useIntlayer("dashboard-settings");
    return (
        <div>
            <div className="flex min-h-14 flex-wrap items-center gap-2 pb-4">
                <IconButton
                    className={cn("-ml-2.5", backTo === "/settings" && "lg:hidden")}
                    icon={ArrowLeft01Icon}
                    label={backTo === "/settings/connections" ? sections.connections.value : settings.value}
                    render={<Link to={backTo} viewTransition={viewTransition("push-left", { back: true })} />}
                />
                <h1 className="text-app-heading max-sm:text-app-compact mr-auto min-w-0 font-semibold wrap-anywhere">
                    {title}
                </h1>
                {action ? (
                    <div className="flex max-w-full flex-wrap items-center justify-end gap-2 max-sm:w-full">
                        {action}
                    </div>
                ) : null}
            </div>
            <StatusBars />
        </div>
    );
}

export function Tray({ children }: { children: ReactNode }) {
    return <div className="app-tray flex min-w-0 flex-col gap-4.5 pb-8 max-sm:gap-4">{children}</div>;
}

// Onboarding and the standalone paywall keep the default Frame presentation.
export const InSettings = createContext(false);

export function SettingsCard({
    action,
    children,
    footer,
    footerClassName,
    title,
}: {
    action?: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
    footerClassName?: string;
    title: ReactNode;
}) {
    if (useContext(InSettings)) {
        return (
            <section className="app-panel app-row-in min-w-0 p-4 sm:p-5">
                <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2">
                    <h2 className="text-app-title min-w-0 font-semibold tracking-[-0.035em] wrap-anywhere">{title}</h2>
                    {action ? <div className="text-app-muted text-app-label min-w-0">{action}</div> : null}
                </header>
                <div className="flex min-w-0 flex-col">{children}</div>
                {footer ? (
                    <div
                        className={cn(
                            "border-app-rule text-app-muted text-app-label mt-1 flex flex-wrap items-center gap-2 border-t pt-3",
                            footerClassName
                        )}
                    >
                        {footer}
                    </div>
                ) : null}
            </section>
        );
    }
    return (
        <Frame className="app-row-in min-w-0">
            <Frame.Header>
                <Frame.Title as="h2">{title}</Frame.Title>
                {action ? <Frame.Action>{action}</Frame.Action> : null}
            </Frame.Header>
            <Frame.Panel>{children}</Frame.Panel>
            {footer ? (
                <Frame.Footer className={cn("bg-app-group text-sm", footerClassName)}>{footer}</Frame.Footer>
            ) : null}
        </Frame>
    );
}

export function Row({
    children,
    hint,
    label,
    labelFor,
    leading,
}: {
    children?: ReactNode;
    hint?: ReactNode;
    label: ReactNode;
    leading?: ReactNode;
    labelFor?: string;
}) {
    const settings = useContext(InSettings);
    const hintClass = settings ? "text-app-caption" : "text-app-body";
    return (
        <div
            className={cn(
                "border-app-rule min-h-app-row flex items-center gap-3 border-t first:border-t-0 max-sm:gap-y-2",
                settings ? "min-w-0 flex-wrap py-3.5 wrap-anywhere" : "px-4 py-2 max-sm:flex-wrap"
            )}
        >
            {leading}
            {labelFor ? (
                <Label
                    className={cn(
                        "block min-w-0 flex-1 cursor-pointer self-stretch",
                        settings ? "-my-3.5 basis-28 py-3.5" : "-my-2 py-2"
                    )}
                    htmlFor={labelFor}
                >
                    <span className="block">{label}</span>
                    {hint ? <span className={cn("text-app-muted block font-normal", hintClass)}>{hint}</span> : null}
                </Label>
            ) : (
                <div className={cn("min-w-0 flex-1", settings && "basis-28")}>
                    <Label className="block">{label}</Label>
                    {hint ? <p className={cn("text-app-muted", hintClass)}>{hint}</p> : null}
                </div>
            )}
            {settings && children ? (
                <div className="flex max-w-full flex-wrap items-center justify-end gap-2">{children}</div>
            ) : (
                children
            )}
        </div>
    );
}

/** The label points at the radio, so the whole row picks the option while arrows still move the group. */
export function ChoiceRow({
    children,
    hint,
    label,
    value,
}: {
    children?: ReactNode;
    hint: ReactNode;
    label: ReactNode;
    value: string;
}) {
    const id = useId();
    return (
        <Row hint={hint} label={label} labelFor={id} leading={<Radio id={id} value={value} />}>
            {children}
        </Row>
    );
}

export function ToggleRow({
    checked,
    disabled,
    hint,
    label,
    onChange,
}: {
    checked: boolean;
    disabled?: boolean;
    hint?: ReactNode;
    label: string;
    onChange: (next: boolean) => void;
}) {
    const id = useId();
    return (
        <Row hint={hint} label={label} labelFor={id}>
            <Switch checked={checked} disabled={disabled} id={id} onCheckedChange={onChange} />
        </Row>
    );
}

export function Choice<Value extends string | number>({
    label,
    onChange,
    options,
    value,
}: {
    label: string;
    onChange: (next: Value) => void;
    options: readonly { label: ReactNode; value: Value }[];
    value: Value;
}) {
    return (
        <Tabs
            onValueChange={(next) => {
                const picked = options.find((option) => option.value === next);
                if (picked) {
                    onChange(picked.value);
                }
            }}
            value={value}
        >
            <Tabs.List aria-label={label}>
                {options.map((option) => (
                    <Tabs.Trigger key={option.value} value={option.value}>
                        {option.label}
                    </Tabs.Trigger>
                ))}
            </Tabs.List>
        </Tabs>
    );
}

export function useSaveSettings() {
    const { dbClient } = useRouteContext({ from: "__root__" });
    const toast = useToast();
    const { saveFailed } = useIntlayer("dashboard-settings");
    return (changes: Readonly<Record<string, string>>) => {
        writeSettings(dbClient, changes).catch(() => {
            toast.add({ title: saveFailed.value, type: "destructive" });
        });
    };
}

const SWATCH =
    "size-7 rounded-full p-0 data-checked:outline-current hover:not-data-checked:outline-2 hover:not-data-checked:outline-solid hover:not-data-checked:outline-current/35 [&>[data-slot=choice-cards-check]]:hidden";

export function Swatches<Value extends string>({
    className,
    label,
    onChange,
    options,
    value,
}: {
    className?: string;
    label: string;
    onChange: (next: Value) => void;
    options: readonly { color: string; label: string; value: Value }[];
    value: Value;
}) {
    return (
        <ChoiceCards
            aria-label={label}
            className={className}
            onValueChange={(next) => {
                const picked = options.find((option) => option.value === next);
                if (picked) {
                    onChange(picked.value);
                }
            }}
            value={value}
        >
            {options.map((option) => (
                <ChoiceCards.Item
                    aria-label={option.label}
                    className={SWATCH}
                    key={option.value}
                    style={{ background: option.color, color: option.color }}
                    value={option.value}
                />
            ))}
        </ChoiceCards>
    );
}
