import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import bluecoinsLogo from "@/assets/import-sources/bluecoins-72.webp?no-inline";
import bluecoinsLogoLarge from "@/assets/import-sources/bluecoins-144.webp?no-inline";
import moneyManagerLogo from "@/assets/import-sources/money-manager-72.webp?no-inline";
import moneyManagerLogoLarge from "@/assets/import-sources/money-manager-144.webp?no-inline";
import moneyProLogo from "@/assets/import-sources/money-pro-72.webp?no-inline";
import moneyProLogoLarge from "@/assets/import-sources/money-pro-144.webp?no-inline";
import tuCajaLogo from "@/assets/import-sources/tu-caja-72.webp?no-inline";
import tuCajaLogoLarge from "@/assets/import-sources/tu-caja-144.webp?no-inline";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat } from "@/components/dashboard/home/format";
import { ROW_HEAD, ROW_WRAP } from "@/components/dashboard/recurring/row-style";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { Button } from "@/components/ui/button";
import { Radio, RadioGroup } from "@/components/ui/radio";
import { cn } from "@/lib/utils";

import { Rail } from "../rail";
import type { RailFact } from "../rail";
import { fill, IMPORT_APP_NAMES } from "./model";
import type { Draft, WebImportApp } from "./model";

const SOURCE_LOGO: Record<WebImportApp, [string, string]> = {
    bluecoins: [bluecoinsLogo, bluecoinsLogoLarge],
    moneyManager: [moneyManagerLogo, moneyManagerLogoLarge],
    moneyPro: [moneyProLogo, moneyProLogoLarge],
    tuCaja: [tuCajaLogo, tuCajaLogoLarge],
};

export function AppSourceMark({ app, size = 26 }: { app: WebImportApp; size?: number }) {
    const [small, large] = SOURCE_LOGO[app];
    return (
        <img
            alt=""
            className="rounded-app-xs flex-none object-cover"
            height={size}
            loading="lazy"
            sizes={`${size}px`}
            src={small}
            srcSet={`${small} 72w, ${large} 144w`}
            width={size}
        />
    );
}

interface AppBarProps {
    actions?: ReactNode;
    backDisabled?: boolean;
    onBack: () => void;
    /** The title shown in the phone bar when it differs from the desktop one. */
    phoneTitle?: ReactNode;
    title: ReactNode;
}

function AppBar({ actions, backDisabled = false, onBack, phoneTitle, title }: AppBarProps) {
    const { back } = useIntlayer("dashboard-import-app").bar;
    return (
        <div>
            <div className="border-app-rule flex min-h-16 items-center gap-2 border-b py-2">
                <Button
                    aria-label={back.value}
                    className="-ms-2 max-sm:size-11"
                    disabled={backDisabled}
                    onClick={onBack}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowLeft01Icon} size={17} />
                </Button>
                <h1
                    tabIndex={-1}
                    className="min-w-0 text-[18px] leading-6 font-semibold tracking-[-0.02em] wrap-anywhere outline-none"
                >
                    {phoneTitle === undefined ? (
                        title
                    ) : (
                        <>
                            <span className="hidden @min-[56rem]:inline">{title}</span>
                            <span className="@min-[56rem]:hidden">{phoneTitle}</span>
                        </>
                    )}
                </h1>
                {actions ? (
                    <div className="ms-auto flex min-h-11 min-w-0 flex-wrap items-center justify-end gap-2 [&_button]:max-sm:min-h-11">
                        {actions}
                    </div>
                ) : null}
            </div>
            <StatusBars />
        </div>
    );
}

export function AppScreen({ bar, children, rail }: { bar: AppBarProps; children: ReactNode; rail?: ReactNode }) {
    return (
        <main className="@container flex min-h-full min-w-0 flex-col px-4 pb-5 sm:px-6">
            <AppBar {...bar} />
            <div className="flex flex-1 flex-col gap-4 pt-4 @min-[56rem]:flex-row @min-[56rem]:items-stretch @min-[56rem]:gap-6 @min-[56rem]:pt-6">
                {rail}
                <div className="app-step-in flex min-w-0 flex-1 flex-col" data-step="next">
                    {children}
                </div>
            </div>
        </main>
    );
}

export function ScreenTitle({ children, className = "" }: { children: ReactNode; className?: string }) {
    return (
        <h2
            data-step-title
            tabIndex={-1}
            className={cn(
                "outline-none",
                "mt-3 mb-6 text-[17px] leading-6 font-semibold tracking-[-0.025em] wrap-anywhere",
                className
            )}
        >
            {children}
        </h2>
    );
}

export function SectionHead({
    actions,
    className = "",
    title,
}: {
    actions?: ReactNode;
    className?: string;
    title: ReactNode;
}) {
    return (
        <div className={cn("flex min-h-[52px] items-center justify-between gap-3", className)}>
            <h3 className="text-app-title min-w-0 font-semibold wrap-anywhere">{title}</h3>
            {actions ? (
                <div className="text-muted-foreground text-app-label flex flex-none items-center gap-3">{actions}</div>
            ) : null}
        </div>
    );
}

export function LineRow({
    className = "",
    dense = false,
    detail,
    leading,
    onClick,
    title,
    trailing,
}: {
    className?: string;
    dense?: boolean;
    detail?: ReactNode;
    leading?: ReactNode;
    onClick?: () => void;
    title: ReactNode;
    trailing?: ReactNode;
}) {
    const body = (
        <>
            {leading ? <span className="flex-none">{leading}</span> : null}
            <span className="min-w-0 flex-1">
                <b className="text-app-body block leading-5 font-medium wrap-anywhere">{title}</b>
                {detail ? (
                    <small className="text-muted-foreground text-app-caption mt-0.5 block leading-4 wrap-anywhere">
                        {detail}
                    </small>
                ) : null}
            </span>
            {trailing ? <span className="dash-figure text-app-body flex-none text-end">{trailing}</span> : null}
            {onClick ? <Glyph className="text-muted-foreground flex-none" icon={ArrowRight01Icon} size={16} /> : null}
        </>
    );
    const base = cn(
        "border-app-rule text-app-body flex w-full min-w-0 items-center gap-3 border-b px-3 text-start",
        dense ? "min-h-[46px] py-1.5" : "min-h-[56px] py-2",
        className
    );
    if (onClick) {
        return (
            <button
                className={cn(
                    base,
                    "hover:bg-app-hover focus-visible:ring-app-tint/30 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
                )}
                data-edit={String(title)}
                onClick={onClick}
                type="button"
            >
                {body}
            </button>
        );
    }
    return <div className={base}>{body}</div>;
}

export function Notice({
    action,
    className = "",
    detail,
    title,
}: {
    action?: ReactNode;
    className?: string;
    detail?: ReactNode;
    title: ReactNode;
}) {
    return (
        <div
            className={cn(
                "border-app-rule my-4 flex flex-col gap-3 border-y py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
                className
            )}
        >
            <div className="min-w-0">
                <b className="text-app-body block leading-5 font-medium wrap-anywhere">{title}</b>
                {detail ? (
                    <small className="text-muted-foreground text-app-label mt-0.5 block leading-4 wrap-anywhere">
                        {detail}
                    </small>
                ) : null}
            </div>
            {action ? (
                <div className="flex flex-none flex-wrap items-center gap-2 max-sm:w-full [&>button]:max-sm:min-h-11">
                    {action}
                </div>
            ) : null}
        </div>
    );
}

export function StepNote({ children, className = "" }: { children: ReactNode; className?: string }) {
    return (
        <p
            className={cn(
                "border-app-rule text-muted-foreground text-app-label mt-6 border-t pt-4 leading-6",
                className
            )}
        >
            {children}
        </p>
    );
}

export function ActionBar({
    actions,
    className = "",
    meta,
}: {
    actions?: ReactNode;
    className?: string;
    meta?: ReactNode;
}) {
    return (
        <div
            className={cn(
                "border-app-rule mt-[18px] flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-t py-4",
                className
            )}
        >
            <div className="text-muted-foreground text-app-label min-w-0 flex-1">{meta}</div>
            {actions ? (
                <div className="flex flex-wrap items-center gap-2 [&_button]:max-sm:min-h-11">{actions}</div>
            ) : null}
        </div>
    );
}

export function BarButton({
    children,
    className = "",
    onClick,
    variant = "ghost",
}: {
    children: ReactNode;
    className?: string;
    onClick?: () => void;
    variant?: "ghost" | "outline" | "default";
}) {
    return (
        <Button className={className} onClick={onClick} size="sm" type="button" variant={variant}>
            {children}
        </Button>
    );
}

export const TH = "text-app-muted text-app-label h-10 px-3 font-medium";
export const TD = "px-3 py-2.5";
export const TABLE_BODY = "[&_tr:last-child]:border-b";

export function RadioRows({
    children,
    name,
    onValue,
    value,
}: {
    children: ReactNode;
    name: string;
    onValue: (value: string) => void;
    value: string;
}) {
    return (
        <RadioGroup className="block gap-0" name={name} onValueChange={onValue} value={value}>
            {children}
        </RadioGroup>
    );
}

export function RadioRow({ children, hint, value }: { children: ReactNode; hint?: ReactNode; value: string }) {
    return (
        <div className={ROW_WRAP}>
            <label
                className={cn(
                    ROW_HEAD,
                    "has-data-checked:bg-app-fill flex min-h-[60px] w-full cursor-pointer items-start gap-3 px-3 py-3 text-start select-none has-data-checked:after:shadow-[inset_0_0_0_1px_var(--color-app-tint)]"
                )}
            >
                <Radio className="z-10 mt-0.5 flex-none" value={value} />
                <span className="min-w-0 flex-1">
                    <b className="text-app-body block leading-5 font-medium wrap-anywhere">{children}</b>
                    {hint ? (
                        <small className="text-muted-foreground text-app-label block leading-5 wrap-anywhere">
                            {hint}
                        </small>
                    ) : null}
                </span>
            </label>
        </div>
    );
}

export function RailChecklist({ items }: { items: readonly ReactNode[] }) {
    const { comesOver } = useIntlayer("dashboard-import-app").intro;
    return (
        <div className="min-w-0">
            <SectionHead title={comesOver} />
            <ul>
                {items.map((item, index) => (
                    <li
                        className="border-app-rule text-app-body flex min-h-[46px] items-center gap-3 border-b px-3"
                        key={index}
                    >
                        <Glyph className="flex-none" icon={Tick02Icon} size={15} strokeWidth={2} />
                        <span className="min-w-0 wrap-anywhere">{item}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function GetFileSteps({ steps, title }: { steps: readonly ReactNode[]; title: ReactNode }) {
    return (
        <div className="min-w-0">
            <SectionHead title={title} />
            <ol>
                {steps.map((step, index) => (
                    <li
                        className="border-app-rule text-app-body flex min-h-[56px] items-center gap-3 border-b px-3"
                        key={index}
                    >
                        <code className="text-muted-foreground text-app-caption w-[18px] flex-none font-mono">
                            {String(index + 1).padStart(2, "0")}
                        </code>
                        <span className="min-w-0 wrap-anywhere">{step}</span>
                    </li>
                ))}
            </ol>
        </div>
    );
}

/** Draft-backed rail shared by Overview and every Overview sub-page. */
export function DraftRail({
    draft,
    facts = true,
    footer,
    pageTitle,
}: {
    draft: Draft;
    facts?: boolean;
    footer?: ReactNode;
    pageTitle?: string;
}) {
    const { steps, rail, overview } = useIntlayer("dashboard-import-app");
    const date = useDateFormat();
    const { analysis } = draft;
    const range =
        analysis.firstDay !== null && analysis.lastDay !== null
            ? fill(overview.range.value, { from: date.day(analysis.firstDay), to: date.full(analysis.lastDay) })
            : null;
    const sourceCount = analysis.entryCount + analysis.unreadRowCount;
    const overviewStep =
        pageTitle === undefined
            ? steps.overview.value
            : fill(rail.stepPath.value, { step: steps.overview.value, page: pageTitle });
    const list: RailFact[] = facts
        ? [
              {
                  label: rail.entries,
                  value: sourceCount.toLocaleString(),
              },
              { label: rail.accounts, value: analysis.accounts.length.toLocaleString() },
              { label: rail.categories, value: analysis.categories.length.toLocaleString() },
          ]
        : [];
    return (
        <Rail
            facts={list}
            file={{
                mark: <AppSourceMark app={draft.app} size={26} />,
                meta: range ?? "",
                name: draft.name,
            }}
            footer={footer}
            steps={[
                { label: steps.upload.value, state: "done" },
                { label: overviewStep, state: "current" },
                { label: steps.done.value, state: "upcoming" },
            ]}
            summary={{ meta: fill(overview.entries.value, { n: sourceCount }), name: IMPORT_APP_NAMES[draft.app] }}
        />
    );
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

/** Counts enter and leave, since dragging across a child fires a leave on the parent. */
export function useFileDrop(onFile: (file: File, target: EventTarget) => void) {
    const depth = useRef(0);
    const [over, setOver] = useState(false);
    return {
        over,
        props: {
            onDragEnter: (event: DragEvent) => {
                if (hasFiles(event)) {
                    event.preventDefault();
                    depth.current += 1;
                    setOver(true);
                }
            },
            onDragLeave: () => {
                depth.current = Math.max(0, depth.current - 1);
                if (depth.current === 0) {
                    setOver(false);
                }
            },
            onDragOver: (event: DragEvent) => {
                if (hasFiles(event)) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }
            },
            onDrop: (event: DragEvent) => {
                event.preventDefault();
                depth.current = 0;
                setOver(false);
                const [file] = event.dataTransfer.files;
                if (file) {
                    onFile(file, event.target);
                }
            },
        },
    };
}

export function FilePicker({
    accept,
    children,
    onFile,
}: {
    accept: string;
    children: (open: () => void) => ReactNode;
    onFile: (file: File) => void;
}) {
    const [input, setInput] = useState<HTMLInputElement | null>(null);
    return (
        <>
            {children(() => input?.click())}
            <input
                accept={accept}
                className="sr-only"
                onChange={(event) => {
                    const [file] = event.target.files ?? [];
                    event.target.value = "";
                    if (file) {
                        onFile(file);
                    }
                }}
                ref={setInput}
                tabIndex={-1}
                type="file"
            />
        </>
    );
}

const KILO = 1024;

export function fileSize(bytes: number) {
    return bytes < KILO * KILO
        ? `${bytes === 0 ? 0 : Math.max(1, Math.round(bytes / KILO))} KB`
        : `${(bytes / KILO / KILO).toFixed(1)} MB`;
}
