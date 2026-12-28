import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import FilterHorizontalIcon from "@hugeicons/core-free-icons/FilterHorizontalIcon";
import HelpCircleIcon from "@hugeicons/core-free-icons/HelpCircleIcon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Settings01Icon from "@hugeicons/core-free-icons/Settings01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { cn } from "@/lib/utils";

/** The control the step is about. */
const RING = "outline-app-tint rounded-[3px] outline-[2.5px] outline-offset-2 outline-solid";
const LINE = "border-app-strong";
const FONTS = { gmail: "font-[Arial,Helvetica,sans-serif]", outlook: "font-['Segoe_UI',Arial,sans-serif]" } as const;

const Icon = ({ className, icon, size = 15 }: { className?: string; icon: IconSvgElement; size?: number }) => (
    <HugeiconsIcon className={cn("shrink-0", className)} icon={icon} size={size} />
);

/** Each picture repeats what the step's text says, so a screen reader hears only its name. */
function Picture({ children, label, service }: { children: ReactNode; label: string; service: keyof typeof FONTS }) {
    return (
        <figure
            aria-label={label}
            className={cn(
                "bg-app-input text-app-ink text-app-label overflow-hidden rounded-lg border leading-tight select-none [--drawn-blue:var(--color-app-info)] dark:[--drawn-blue:color-mix(in_oklab,var(--color-app-info)_55%,white)]",
                LINE,
                FONTS[service]
            )}
            data-drawn={service}
        >
            <div aria-hidden>{children}</div>
        </figure>
    );
}

const Bar = ({ className }: { className?: string }) => (
    <span className={cn("bg-app-strong/70 block h-1.5 rounded-full", className)} />
);

const Blue = ({ children, className }: { children: ReactNode; className?: string }) => (
    <span
        className={cn(
            "dark:text-app-bg rounded-full bg-(--drawn-blue) px-4 py-1.5 font-semibold text-white",
            className
        )}
    >
        {children}
    </span>
);

function Dot({ on = false }: { on?: boolean }) {
    return (
        <span
            className={cn(
                "grid size-3.5 shrink-0 place-items-center rounded-full border",
                on ? "border-(--drawn-blue)" : LINE
            )}
        >
            {on ? <span className="size-1.5 rounded-full bg-(--drawn-blue)" /> : null}
        </span>
    );
}

function Box({ on = false }: { on?: boolean }) {
    return (
        <span
            className={cn(
                "grid size-3.5 shrink-0 place-items-center rounded-[2px] border",
                on ? "dark:text-app-bg border-(--drawn-blue) bg-(--drawn-blue) text-white" : LINE
            )}
        >
            {on ? <Icon icon={Tick02Icon} size={12} /> : null}
        </span>
    );
}

const INBOX = ["w-3/5", "w-4/5", "w-1/2", "w-2/3", "w-3/4"] as const;

export function GmailSettingsPicture({ label }: { label: string }) {
    const { gmail } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <Picture label={label} service="gmail">
            <div className={cn("flex items-center gap-3 border-b px-3 py-2.5", LINE)}>
                <span className="bg-app-fill text-app-muted flex min-w-0 flex-1 items-center gap-2 rounded-full px-3 py-2">
                    <Icon icon={Search01Icon} />
                    <span className="truncate">{gmail.search}</span>
                </span>
                <Icon className="text-(--drawn-blue)" icon={Settings01Icon} size={18} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(180px,46%)]">
                <div className="min-w-0">
                    {INBOX.map((width) => (
                        <div
                            className={cn("flex items-center gap-3 border-b px-3 py-3 last:border-b-0", LINE)}
                            key={width}
                        >
                            <Box />
                            <Bar className="w-12 shrink-0" />
                            <span className="min-w-0 flex-1">
                                <Bar className={width} />
                            </span>
                        </div>
                    ))}
                </div>
                <div className={cn("flex flex-col gap-3 border-l p-3.5", LINE)}>
                    <span className="flex items-center justify-between gap-2 text-[15px]">
                        {gmail.quick}
                        <Icon className="text-app-muted" icon={Cancel01Icon} />
                    </span>
                    <span
                        className={cn(
                            "self-stretch border border-(--drawn-blue) px-2 py-2 text-center font-semibold text-(--drawn-blue)",
                            RING,
                            "rounded-full"
                        )}
                    >
                        {gmail.seeAll}
                    </span>
                    <span className="text-app-muted font-semibold">{gmail.density}</span>
                    <span className="flex items-center gap-2">
                        <Dot on />
                        {gmail.standard}
                    </span>
                    <span className="flex items-center gap-2">
                        <Dot />
                        {gmail.compact}
                    </span>
                </div>
            </div>
        </Picture>
    );
}

function GmailForwarding({ children, label }: { children: ReactNode; label: string }) {
    const { gmail } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <Picture label={label} service="gmail">
            <span className="block px-4 pt-3.5 text-[17px]">{gmail.settings}</span>
            <div className={cn("flex flex-wrap gap-x-5 border-b px-4 pt-2.5", LINE)}>
                <span className="text-app-muted pb-2 max-sm:hidden">{gmail.accounts}</span>
                <span className="text-app-muted pb-2 max-sm:hidden">{gmail.filters}</span>
                <span className="border-b-[3px] border-(--drawn-blue) pb-2 font-bold text-(--drawn-blue)">
                    {gmail.forwardingTab}
                </span>
            </div>
            <div className="grid gap-x-4 gap-y-3 p-4 sm:grid-cols-[123px_minmax(0,1fr)]">
                <span className="flex flex-col gap-1">
                    <strong>{gmail.forwarding}</strong>
                    <span className="text-(--drawn-blue)">{gmail.learn}</span>
                </span>
                <span className="flex min-w-0 flex-col items-start gap-3">{children}</span>
            </div>
        </Picture>
    );
}

export function GmailAddPicture({ label }: { label: string }) {
    const { gmail } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <GmailForwarding label={label}>
            <span className="flex items-center gap-2">
                <Dot on />
                {gmail.disable}
            </span>
            <span className="text-app-muted flex items-center gap-2">
                <Dot />
                {gmail.copyOf}
            </span>
            <span className={cn("bg-app-group border px-2.5 py-1.5", LINE, RING)}>{gmail.addAddress}</span>
        </GmailForwarding>
    );
}

export function GmailVerifyPicture({ address, label }: { address: string; label: string }) {
    const { gmail } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <GmailForwarding label={label}>
            <span className="flex items-center gap-2">
                <Dot on />
                {gmail.disable}
            </span>
            <span className="font-semibold wrap-anywhere">{gmail.verifyAddress({ address })}</span>
            <span className="flex flex-wrap items-center gap-2">
                <span className={cn("bg-app-group text-app-muted min-w-32 border px-2 py-1.5", LINE)}>
                    {gmail.code}
                </span>
                <span className={cn("bg-app-group border px-2.5 py-1.5", LINE, RING)}>{gmail.verify}</span>
            </span>
            <span className="flex flex-wrap gap-x-4 gap-y-1 text-(--drawn-blue)">
                <span>{gmail.resend}</span>
                <span>{gmail.remove}</span>
            </span>
        </GmailForwarding>
    );
}

function GmailField({ children, label, ringed = false }: { children?: ReactNode; label: ReactNode; ringed?: boolean }) {
    return (
        <span className={cn("flex items-end gap-3", ringed && RING)}>
            <span className="text-app-muted min-w-24">{label}</span>
            <span
                className={cn(
                    "min-h-5 min-w-0 flex-1 truncate border-b pb-1",
                    ringed ? "border-b-2 border-(--drawn-blue)" : LINE
                )}
            >
                {children}
            </span>
        </span>
    );
}

export function GmailFilterPicture({ filter, label }: { filter: string; label: string }) {
    const { gmail } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <Picture label={label} service="gmail">
            <div className="p-3">
                <span className="bg-app-fill text-app-muted flex items-center gap-2 rounded-full px-3 py-2">
                    <Icon icon={Search01Icon} />
                    <span className="min-w-0 flex-1 truncate">{gmail.search}</span>
                    <Icon className="text-(--drawn-blue)" icon={FilterHorizontalIcon} />
                </span>
            </div>
            <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
                <GmailField label={gmail.from} ringed>
                    {filter}
                </GmailField>
                <GmailField label={gmail.to} />
                <GmailField label={gmail.subject} />
                <GmailField label={gmail.words} />
                <span className="flex items-center justify-end gap-4 pt-1">
                    <strong className="font-semibold">{gmail.create}</strong>
                    <Blue>{gmail.searchButton}</Blue>
                </span>
            </div>
        </Picture>
    );
}

export function GmailActionPicture({ address, filter, label }: { address: string; filter: string; label: string }) {
    const { gmail } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <Picture label={label} service="gmail">
            <div className="p-3">
                <span className="bg-app-fill flex items-center gap-2 rounded-full px-3 py-2">
                    <Icon className="text-app-muted" icon={Search01Icon} />
                    <span className="min-w-0 flex-1 truncate">from:({filter})</span>
                    <Icon className="text-(--drawn-blue)" icon={FilterHorizontalIcon} />
                </span>
            </div>
            <div className="flex flex-col items-start gap-3 px-4 pt-1 pb-4">
                <span className="flex items-center gap-2">
                    <Box />
                    {gmail.star}
                </span>
                <span className="flex items-center gap-2">
                    <Box />
                    {gmail.label}
                </span>
                <span className={cn("flex max-w-full items-center gap-2 font-semibold", RING)}>
                    <Box on />
                    <span className="shrink-0">{gmail.forwardTo}</span>
                    <span className="min-w-0 truncate">{address}</span>
                    <Icon icon={ArrowDown01Icon} size={12} />
                </span>
                <span className="flex items-center gap-2">
                    <Box />
                    {gmail.trash}
                </span>
                <span className="flex items-center gap-2">
                    <Box />
                    {gmail.spam}
                </span>
                <span className="flex items-center gap-3 self-end">
                    <span className="flex items-center gap-1.5 text-(--drawn-blue) max-sm:hidden">
                        <Icon icon={HelpCircleIcon} />
                        {gmail.learn}
                    </span>
                    <Blue>{gmail.create}</Blue>
                </span>
            </div>
        </Picture>
    );
}

export function OutlookRulesPicture({ label }: { label: string }) {
    const { outlook } = useIntlayer("dashboard-bank-email-pictures");
    const active = "bg-(--drawn-blue)/12 text-(--drawn-blue) rounded-[3px] font-semibold";
    return (
        <Picture label={label} service="outlook">
            <div className="dark:text-app-bg flex items-center justify-between bg-(--drawn-blue) px-3 py-2 font-semibold text-white">
                Outlook
                <Icon icon={Settings01Icon} />
            </div>
            <div className="grid min-h-[147px] grid-cols-[23%_32%_minmax(0,1fr)]">
                <div className={cn("flex flex-col gap-0.5 border-r p-1.5 [&>span]:px-2 [&>span]:py-1.5", LINE)}>
                    <span>{outlook.account}</span>
                    <span>{outlook.general}</span>
                    <span className={active}>{outlook.mail}</span>
                    <span>{outlook.calendar}</span>
                </div>
                <div className={cn("flex flex-col gap-0.5 border-r p-1.5 [&>span]:px-2 [&>span]:py-1.5", LINE)}>
                    <span>{outlook.attachments}</span>
                    <span className={active}>{outlook.rules}</span>
                    <span>{outlook.sweep}</span>
                    <span>{outlook.junk}</span>
                </div>
                <div className="flex min-w-0 flex-col items-start gap-4 p-3">
                    <span className="flex w-full items-center justify-between text-[15px] font-semibold">
                        {outlook.rules}
                        <Icon className="text-app-muted" icon={Cancel01Icon} />
                    </span>
                    <span
                        className={cn(
                            "dark:text-app-bg flex items-center gap-1.5 bg-(--drawn-blue) px-2.5 py-1.5 font-semibold text-white",
                            RING
                        )}
                    >
                        <Icon icon={PlusSignIcon} size={13} />
                        {outlook.addRule}
                    </span>
                </div>
            </div>
        </Picture>
    );
}

function OutlookPart({ children, number, title }: { children?: ReactNode; number: number; title?: ReactNode }) {
    return (
        <div className="flex min-w-0 gap-2.5">
            <span className="text-app-micro grid size-5 shrink-0 place-items-center rounded-full border border-(--drawn-blue) font-semibold text-(--drawn-blue)">
                {number}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
                {title ? <span className="pt-0.5 font-semibold">{title}</span> : null}
                {children}
            </div>
        </div>
    );
}

const OutlookSelect = ({ children, className }: { children: ReactNode; className?: string }) => (
    <span className={cn("bg-app-group flex items-center justify-between gap-2 border px-2 py-1.5", LINE, className)}>
        <span className="min-w-0">{children}</span>
        <Icon icon={ArrowDown01Icon} size={12} />
    </span>
);

function OutlookCondition({ ringed = false, sender }: { ringed?: boolean; sender: string }) {
    const { outlook } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <div className="flex min-w-0 flex-wrap gap-2.5">
            <OutlookSelect className={cn(ringed && RING)}>{outlook.includes}</OutlookSelect>
            <span className={cn("bg-app-group min-w-28 flex-1 truncate border px-2 py-1.5", LINE)}>{sender}</span>
        </div>
    );
}

const OutlookHead = () => {
    const { outlook } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <span className="flex items-center justify-between text-[15px] font-semibold">
            {outlook.rules}
            <Icon className="text-app-muted" icon={Cancel01Icon} />
        </span>
    );
};

export function OutlookConditionPicture({
    label,
    ruleName,
    sender,
}: {
    label: string;
    ruleName: string;
    sender: string;
}) {
    const { outlook } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <Picture label={label} service="outlook">
            <div className="flex flex-col gap-3.5 p-4">
                <OutlookHead />
                <OutlookPart number={1}>
                    <span className={cn("bg-app-group truncate border px-2 py-1.5", LINE)}>{ruleName}</span>
                </OutlookPart>
                <OutlookPart number={2} title={outlook.condition}>
                    <OutlookCondition ringed sender={sender} />
                </OutlookPart>
                <OutlookPart number={3} title={outlook.action} />
            </div>
        </Picture>
    );
}

export function OutlookRedirectPicture({ label, sender }: { label: string; sender: string }) {
    const { outlook } = useIntlayer("dashboard-bank-email-pictures");
    return (
        <Picture label={label} service="outlook">
            <div className="flex flex-col gap-3.5 p-4">
                <OutlookPart number={2}>
                    <OutlookCondition sender={sender} />
                </OutlookPart>
                <OutlookPart number={3} title={outlook.action}>
                    <OutlookSelect className="w-52 max-w-full">{outlook.select}</OutlookSelect>
                    <div
                        className={cn(
                            "bg-app-group flex w-52 max-w-full flex-col border p-1 [&>span]:px-2 [&>span]:py-1.5",
                            LINE
                        )}
                    >
                        <span className="font-semibold text-(--drawn-blue)">{outlook.route}</span>
                        <span>{outlook.forward}</span>
                        <span>{outlook.attachment}</span>
                        <span className={cn("bg-app-tint/10 my-0.5 font-semibold", RING)}>{outlook.redirect}</span>
                    </div>
                </OutlookPart>
            </div>
        </Picture>
    );
}
