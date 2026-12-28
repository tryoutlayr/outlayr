import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useTimers } from "@outlayr/shared/lifecycle";
import { SUPPORT_EMAIL } from "@outlayr/shared/urls";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { timeOfDay, unbroken } from "@/components/dashboard/home/format";
import { useEntryDay } from "@/components/dashboard/import/file-parts";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { MerchantTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { flowMotion } from "@/components/ui/flow-motion";
import { Skeleton } from "@/components/ui/skeleton";
import { SwapText } from "@/components/ui/swap-text";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { logoUrl } from "@/lib/photo-src";
import { cn } from "@/lib/utils";

import type { BankEmailView } from "./views";

const COPIED_MS = 1600;

export const PAGE = "/settings/connections/bank-emails";

/** Every step has the same frame, so moving between them carries what stays and swaps only what changed. */
export function Split({ children, side }: { children: ReactNode; side?: ReactNode }) {
    return (
        <div className="@container min-w-0 pt-4">
            <div
                className={cn(
                    "grid min-w-0 gap-x-9 gap-y-7",
                    side ? "@2xl:grid-cols-[minmax(0,1fr)_242px]" : "max-w-[720px]"
                )}
            >
                <div className="flex min-w-0 flex-col gap-5.5" ref={flowMotion}>
                    {children}
                </div>
                {side ? (
                    <aside
                        className="border-app-rule flex min-w-0 flex-col gap-4 leading-[1.45] @max-2xl:border-t @max-2xl:pt-5 @2xl:border-l @2xl:ps-6"
                        ref={flowMotion}
                    >
                        {side}
                    </aside>
                ) : null}
            </div>
        </div>
    );
}

export const SideTitle = ({ children }: { children: ReactNode }) => (
    <h3 className="text-app-title font-semibold">{children}</h3>
);

export function Lead({ children, title }: { children?: ReactNode; title: ReactNode }) {
    return (
        <div className="min-w-0">
            <h2 className="text-app-figure font-semibold tracking-[-0.035em] wrap-anywhere">{title}</h2>
            {children ? <p className="mt-2 max-w-[62ch] leading-[1.45]">{children}</p> : null}
        </div>
    );
}

export const Waiting = () => (
    <Split>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-12" />
        <Skeleton className="h-40" />
    </Split>
);

export const Say = ({ children }: { children: ReactNode }) => (
    <p className="max-w-[62ch] leading-[1.45] wrap-anywhere">{children}</p>
);

export function Part({ action, children, title }: { action?: ReactNode; children: ReactNode; title: ReactNode }) {
    return (
        <section className="min-w-0">
            <header className="flex min-h-9 min-w-0 items-center gap-2.5">
                <h3 className="text-app-title min-w-0 flex-1 font-semibold wrap-anywhere">{title}</h3>
                {action}
            </header>
            <div className="flex min-w-0 flex-col gap-2" ref={flowMotion}>
                {children}
            </div>
        </section>
    );
}

export function Foot({ children, start }: { children?: ReactNode; start?: ReactNode }) {
    return (
        <footer className="border-app-rule flex min-w-0 flex-wrap items-center justify-between gap-2 border-t pt-4 max-sm:[&_[data-slot=button]]:h-11">
            <div className="-ms-3 flex flex-wrap items-center gap-1">{start}</div>
            <div className="ms-auto flex flex-wrap items-center justify-end gap-2">{children}</div>
        </footer>
    );
}

export function Numbered({ items }: { items: readonly { key: string; text: ReactNode }[] }) {
    return (
        <ol className="flex min-w-0 flex-col">
            {items.map(({ key, text }, index) => (
                <li
                    className="border-app-rule flex min-w-0 items-baseline gap-3 border-b py-3 leading-[1.45] last:border-b-0"
                    key={key}
                >
                    <span className="font-app-mono text-app-tint tabular-nums">{index + 1}</span>
                    <span className="min-w-0 wrap-anywhere">{text}</span>
                </li>
            ))}
        </ol>
    );
}

export function CopyBox({ label, value }: { label: string; value: string }) {
    const { common } = useIntlayer("dashboard-bank-emails");
    const [copied, setCopied] = useState(false);
    const timers = useTimers();
    const write = async () => {
        try {
            await navigator.clipboard.writeText(value);
        } catch {
            toast.error(common.copyFailed.value);
            return;
        }
        setCopied(true);
        timers.clear();
        timers.after(COPIED_MS, () => setCopied(false));
    };
    return (
        <div className="border-app-rule bg-app-input rounded-app-sm flex min-w-0 items-center gap-3 border px-3 py-2">
            <span className="font-app-mono text-app-label ph-no-capture min-w-0 flex-1 wrap-anywhere select-all">
                {value}
            </span>
            <Button
                aria-label={`${common.copy.value}: ${label}`}
                className="max-sm:h-11"
                onClick={() => {
                    void write();
                }}
                size="sm"
                type="button"
                variant="outline"
            >
                <HugeiconsIcon icon={Copy01Icon} size={14} />
                <SwapText swapKey={copied}>{copied ? common.copied : common.copy}</SwapText>
            </Button>
            <span aria-live="polite" className="sr-only">
                {copied ? common.copied : null}
            </span>
        </div>
    );
}

export function AddressPart({ action, address }: { action?: ReactNode; address: string }) {
    const { common } = useIntlayer("dashboard-bank-emails");
    return (
        <Part action={action} title={common.address}>
            <CopyBox label={common.address.value} value={address} />
        </Part>
    );
}

export function GetHelp({ className, variant = "ghost" }: { className?: string; variant?: "ghost" | "outline" }) {
    const { common } = useIntlayer("dashboard-bank-emails");
    return (
        <Button
            className={className}
            nativeButton={false}
            render={
                <a
                    aria-label={common.getHelp.value}
                    href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(common.helpSubject.value)}`}
                />
            }
            variant={variant}
        >
            {common.getHelp}
        </Button>
    );
}

/** A button that opens another of this page's views. */
export function ViewButton({
    back = false,
    children,
    className,
    id,
    size,
    variant = "ghost",
    view,
}: {
    back?: boolean;
    children: ReactNode;
    className?: string;
    id?: string;
    size?: "sm";
    variant?: "default" | "ghost" | "outline";
    view?: BankEmailView;
}) {
    return (
        <Button
            className={className}
            nativeButton={false}
            render={<Link search={{ id, view }} to={PAGE} viewTransition={viewTransition("push-left", { back })} />}
            size={size}
            variant={variant}
        >
            {children}
        </Button>
    );
}

export const Logo = ({ domain, name, size = "md" }: { domain: string; name: string; size?: "sm" | "md" | "logo" }) => (
    <MerchantTile imageUrl={logoUrl(domain)} name={name} size={size} />
);

export function ListRow({
    children,
    detail,
    leading,
    title,
}: {
    children?: ReactNode;
    detail?: ReactNode;
    leading?: ReactNode;
    title: ReactNode;
}) {
    return (
        <div className="border-app-rule flex min-h-13 min-w-0 items-center gap-3 border-b py-2.5" data-list-row>
            {leading}
            <span className="min-w-0 flex-1">
                <span className="text-app-body ph-no-capture block font-medium wrap-anywhere">{title}</span>
                {detail ? <span className="text-app-muted text-app-label block leading-[1.45]">{detail}</span> : null}
            </span>
            {children}
        </div>
    );
}

export function useWhen() {
    const { ledger } = useDashboard();
    const day = useEntryDay();
    const { clockTime } = useDisplayFormat();
    return (at: number) => `${day(at)}, ${unbroken(clockTime(timeOfDay(at, ledger.offsetAt(at))))}`;
}
