import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { Link, useRouteContext } from "@tanstack/react-router";
import { Frame } from "panelui-web/frame";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIntlayer } from "react-intlayer";

import { flowMotion } from "@/components/ui/flow-motion";
import { IconButton } from "@/components/ui/icon-button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { SwapText } from "@/components/ui/swap-text";
import { toast } from "@/components/ui/toast";
import { writeSettings } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { StatusBars } from "../shell/status-bars";
import type { SettingsPath } from "./directory";
import { useSettingsFrame } from "./frame-context";

export function PageHeader({ action, className, title }: { action?: ReactNode; className?: string; title: ReactNode }) {
    return (
        <div
            className={cn(
                "flex min-h-[58px] min-w-0 flex-wrap items-center gap-x-3 gap-y-2 pb-2 sm:flex-nowrap",
                className
            )}
        >
            <h1
                className="text-app-heading mr-auto min-w-0 font-semibold wrap-anywhere"
                data-settings-heading
                tabIndex={-1}
            >
                {title}
            </h1>
            {action ? <div className="flex max-w-full flex-wrap items-center justify-end gap-2">{action}</div> : null}
        </div>
    );
}

export function SettingsSection({
    action,
    children,
    className,
    field,
    title,
}: {
    action?: ReactNode;
    children?: ReactNode;
    className?: string;
    field?: string;
    title: ReactNode;
}) {
    return (
        <section className={cn("min-w-0", className)} data-setting-field={field}>
            <header className="border-app-rule flex min-h-11 min-w-0 items-center gap-2.5 border-b">
                <h2 className="text-app-title min-w-0 flex-1 font-semibold wrap-anywhere">{title}</h2>
                {action ? <div className="text-app-label ms-auto shrink-0 font-medium">{action}</div> : null}
            </header>
            {children ? (
                <div className="flex min-w-0 flex-col" ref={flowMotion}>
                    {children}
                </div>
            ) : null}
        </section>
    );
}

export function SettingRow({
    children,
    className,
    field,
    hint,
    label,
    labelFor,
    leading,
    restoring,
    status,
}: {
    children?: ReactNode;
    className?: string;
    field?: string;
    hint?: ReactNode;
    label: ReactNode;
    labelFor?: string;
    leading?: ReactNode;
    restoring?: boolean;
    status?: string | null;
}) {
    // Without a hint the reserved status line would push the label above the control, so it sits beside the control.
    const beside = status !== undefined && !hint;
    const statusText = (
        <SwapText className="align-top" swapKey={status ?? ""}>
            {status}
        </SwapText>
    );
    const statusLine = (
        <span
            aria-atomic="true"
            aria-live="polite"
            className="text-app-caption text-app-muted min-h-4 min-w-14 text-end"
        >
            {statusText}
        </span>
    );
    const body = (
        <>
            <span className="text-app-body text-app-ink block font-medium wrap-anywhere">{label}</span>
            {hint ? (
                <span className="text-app-muted text-app-label mt-0.5 block leading-[1.45] font-normal">{hint}</span>
            ) : null}
            {status === undefined || beside ? null : (
                <span
                    aria-atomic="true"
                    aria-live="polite"
                    className="text-app-caption text-app-muted mt-0.5 block min-h-4"
                >
                    {statusText}
                </span>
            )}
        </>
    );
    return (
        <div
            className={cn(
                "border-app-rule flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b py-2 last:border-b-0",
                className
            )}
            data-restoring={restoring || undefined}
            data-setting-field={field}
        >
            {leading}
            {labelFor ? (
                <label className="min-w-0 flex-1 basis-28 cursor-pointer" htmlFor={labelFor}>
                    {body}
                </label>
            ) : (
                <div className="min-w-0 flex-1 basis-28">{body}</div>
            )}
            {children ? (
                <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                    {beside ? statusLine : null}
                    {children}
                </div>
            ) : null}
        </div>
    );
}

export interface StatItem {
    caption?: ReactNode;
    field?: string;
    label: ReactNode;
    to?: SettingsPath;
    value: ReactNode;
}

export function StatStrip({ className, items }: { className?: string; items: readonly StatItem[] }) {
    return (
        <div className={cn("border-app-rule grid grid-cols-2 border-b sm:grid-cols-4", className)}>
            {items.map((item, index) => {
                const content = (
                    <>
                        <span className="text-app-label text-app-muted block">{item.label}</span>
                        <span className="text-app-figure block font-semibold tracking-[-0.03em] wrap-anywhere">
                            {item.value}
                        </span>
                        <span className="text-app-label text-app-muted block min-h-4 wrap-anywhere">
                            {item.caption}
                        </span>
                    </>
                );
                const cellClass = cn(
                    "flex min-h-[92px] min-w-0 flex-col gap-0.5 px-4 py-3 first:pl-0",
                    index > 0 && "border-app-rule border-l",
                    index === 2 && "max-sm:border-l-0 max-sm:pl-0",
                    index === 3 && "max-sm:border-l",
                    index >= 2 && "max-sm:border-t max-sm:pt-3"
                );
                return item.to ? (
                    <Link
                        className={cn(
                            cellClass,
                            "hover:bg-app-hover focus-visible:outline-app-tint -outline-offset-2 focus-visible:outline-2"
                        )}
                        data-setting-field={item.field}
                        key={index}
                        to={item.to}
                        viewTransition={viewTransition("dissolve")}
                    >
                        {content}
                    </Link>
                ) : (
                    <div className={cellClass} data-setting-field={item.field} key={index}>
                        {content}
                    </div>
                );
            })}
        </div>
    );
}

export function ParentRow({
    action,
    backLabel,
    backTo,
    title,
}: {
    action?: ReactNode;
    backLabel?: string;
    backTo: "/settings" | "/settings/connections" | "/settings/categories";
    title: ReactNode;
}) {
    const { frame } = useIntlayer("dashboard-settings");
    return (
        <div className="border-app-rule flex min-h-12 min-w-0 items-center gap-2 border-b">
            <IconButton
                className="-ms-2"
                icon={ArrowLeft01Icon}
                label={backLabel ?? frame.back.value}
                render={<Link to={backTo} viewTransition={viewTransition("push-left", { back: true })} />}
            />
            <span className="text-app-title min-w-0 flex-1 font-semibold wrap-anywhere">{title}</span>
            {action ? <div className="ms-auto flex items-center gap-2">{action}</div> : null}
        </div>
    );
}

export function SectionHead({
    action,
    backTo = "/settings",
    title,
}: {
    action?: ReactNode;
    backTo?: "/settings" | "/settings/connections";
    title: ReactNode;
}) {
    const { sections } = useIntlayer("dashboard-settings");
    const { actionSlot } = useSettingsFrame();
    const nested = backTo !== "/settings";
    return (
        <>
            <div className="max-lg:hidden">
                <PageHeader action={action} title={title} />
            </div>
            {nested ? (
                <div className="lg:hidden">
                    <ParentRow
                        action={action}
                        backLabel={backTo === "/settings/connections" ? sections.connections.value : undefined}
                        backTo={backTo}
                        title={title}
                    />
                </div>
            ) : null}
            {!nested && action !== undefined && actionSlot !== null ? createPortal(action, actionSlot) : null}
            <StatusBars />
        </>
    );
}

export function Tray({ children }: { children: ReactNode }) {
    return (
        <div className="app-tray flex min-w-0 flex-col gap-4.5 pb-8 max-sm:gap-4" ref={flowMotion}>
            {children}
        </div>
    );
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
                <div className="flex min-w-0 flex-col" ref={flowMotion}>
                    {children}
                </div>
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
    field,
    hint,
    label,
    labelFor,
    leading,
}: {
    children?: ReactNode;
    field?: string;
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
            data-setting-field={field}
        >
            {leading}
            {labelFor ? (
                <Label
                    className={cn(
                        "block min-w-0 flex-1 cursor-pointer self-stretch",
                        settings ? "-my-3.5 basis-28 py-3.5" : "-my-2 py-2"
                    )}
                    htmlFor={labelFor}
                    look="panel"
                >
                    <span className="block">{label}</span>
                    {hint ? <span className={cn("text-app-muted block font-normal", hintClass)}>{hint}</span> : null}
                </Label>
            ) : (
                <div className={cn("min-w-0 flex-1", settings && "basis-28")}>
                    <Label className="block" look="panel">
                        {label}
                    </Label>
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
    const picked = String(value);
    return (
        <SegmentedControl
            aria-label={label}
            onValueChange={(key) => {
                const option = options.find((each) => String(each.value) === key);
                if (option) {
                    onChange(option.value);
                }
            }}
            value={picked}
        >
            {options.map((option) => (
                <SegmentedControlItem key={String(option.value)} value={String(option.value)}>
                    {option.label}
                </SegmentedControlItem>
            ))}
        </SegmentedControl>
    );
}

export function useSaveSettings() {
    const { dbClient } = useRouteContext({ from: "__root__" });
    const { saveFailed } = useIntlayer("dashboard-settings");
    return (changes: Readonly<Record<string, string | null>>) => {
        writeSettings(dbClient, changes).catch(() => {
            toast.error(saveFailed.value);
        });
    };
}

const SWATCH =
    "size-7 rounded-full border-0 outline-offset-2 focus-visible:ring-2 focus-visible:ring-ring data-checked:outline-2 data-checked:outline-solid data-checked:outline-current hover:not-data-checked:outline-2 hover:not-data-checked:outline-solid hover:not-data-checked:outline-current/35 [&>[data-slot=radio-indicator]]:hidden";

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
        <RadioGroup
            aria-label={label}
            className={cn("flex-row", className)}
            onValueChange={(next) => {
                const picked = options.find((option) => option.value === next);
                if (picked) {
                    onChange(picked.value);
                }
            }}
            value={value}
        >
            {options.map((option) => (
                <RadioGroupItem
                    aria-label={option.label}
                    className={SWATCH}
                    key={option.value}
                    style={{ background: option.color, color: option.color }}
                    value={option.value}
                />
            ))}
        </RadioGroup>
    );
}
