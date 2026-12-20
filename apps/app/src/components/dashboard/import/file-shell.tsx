import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { createContext, useContext, useRef } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ImportOriginContext } from "./parts";
import { Rail } from "./rail";
import type { RailProps, RailStep, RailStepState } from "./rail";

type FileStep = "done" | "match" | "resolve" | "review" | "undone" | "upload";
type FileStepDirection = "next" | "prev";

export const FileStepDirectionContext = createContext<FileStepDirection | undefined>(undefined);

export function fileSteps(kind: "csv" | "pdf", source?: string): readonly FileStep[] {
    const pdf = kind === "pdf" || source === "pdf";
    return pdf ? ["upload", "resolve", "review", "done"] : ["upload", "match", "resolve", "review", "done"];
}

export function useFileStepLabels() {
    const { steps } = useIntlayer("dashboard-import");
    const { steps: reviewSteps } = useIntlayer("dashboard-import-review");
    return {
        done: steps.done.value,
        match: steps.match.value,
        resolve: steps.categories.value,
        review: steps.review.value,
        undone: reviewSteps.undone.value,
        upload: steps.upload.value,
    } as const;
}

const activeIndex = (order: readonly FileStep[], current: FileStep) =>
    current === "undone" ? order.length - 1 : order.indexOf(current);

export function railSteps(order: readonly FileStep[], current: FileStep, labels: Record<FileStep, string>): RailStep[] {
    const active = activeIndex(order, current);
    return order.map((step, index) => {
        let state: RailStepState = "upcoming";
        if (index < active) {
            state = "done";
        } else if (index === active) {
            state = "current";
        }
        const undone = current === "undone" && step === "done";
        return { label: undone ? labels.undone : labels[step], state };
    });
}

export function stepPosition(order: readonly FileStep[], current: FileStep) {
    return { n: Math.max(1, activeIndex(order, current) + 1), total: order.length };
}

export function FileShell({
    actions,
    backDisabled,
    balance,
    cancelDisabled,
    children,
    details,
    facts,
    file,
    footer,
    onBack,
    onCancel,
    phoneTitle,
    step,
    steps,
    summary,
}: {
    actions?: ReactNode;
    backDisabled?: boolean;
    balance?: RailProps["balance"];
    cancelDisabled?: boolean;
    children: ReactNode;
    details?: RailProps["details"];
    facts?: RailProps["facts"];
    file: RailProps["file"];
    footer?: RailProps["footer"];
    onBack?: () => void;
    onCancel?: () => void;
    phoneTitle: ReactNode;
    step: FileStep;
    steps: readonly RailStep[];
    summary?: RailProps["summary"];
}) {
    const copy = useIntlayer("dashboard-import");
    const fromData = useContext(ImportOriginContext);
    const direction = useContext(FileStepDirectionContext);
    const heading = useRef<HTMLHeadingElement | null>(null);
    useOnMount(() => {
        heading.current?.closest<HTMLElement>('[data-scroll-restoration-id="dashboard-content"]')?.scrollTo(0, 0);
        heading.current?.focus({ preventScroll: true });
    });
    let trailing: ReactNode = null;
    if (actions) {
        trailing = (
            <div className="ms-auto flex min-w-0 flex-wrap items-center gap-2 [&_button]:max-sm:min-h-11">
                {actions}
            </div>
        );
    } else if (onCancel) {
        trailing = (
            <Button
                className="text-app-label ms-auto max-sm:min-h-11"
                disabled={cancelDisabled}
                onClick={onCancel}
                type="button"
                variant="ghost"
            >
                {copy.cancel}
            </Button>
        );
    }
    return (
        <main className="@container flex min-h-full min-w-0 flex-col px-4 pb-5 sm:px-6">
            <div>
                {fromData ? (
                    <div className="border-app-rule flex min-h-12 min-w-0 items-center gap-2 border-b">
                        <Link
                            className="text-app-body text-app-muted hover:text-app-ink focus-visible:ring-app-tint/25 rounded-app-sm flex min-h-11 items-center gap-1.5 outline-none focus-visible:ring-2"
                            to="/settings/data"
                        >
                            <Glyph icon={ArrowLeft01Icon} size={16} />
                            {copy.backToData}
                        </Link>
                    </div>
                ) : null}
                <div className="border-app-rule flex min-h-16 items-center gap-2 border-b py-2">
                    {onBack ? (
                        <Button
                            aria-label={copy.back.value}
                            className="-ms-2 max-sm:size-11"
                            disabled={backDisabled}
                            onClick={onBack}
                            size="icon"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowLeft01Icon} size={18} />
                        </Button>
                    ) : null}
                    <h1
                        className="text-app-heading min-w-0 leading-6 font-semibold tracking-[-0.02em] wrap-anywhere outline-none"
                        ref={heading}
                        tabIndex={-1}
                    >
                        <span className="hidden @min-[56rem]:inline">{copy.title}</span>
                        <span className="@min-[56rem]:hidden">{phoneTitle}</span>
                    </h1>
                    {trailing}
                </div>
                <StatusBars />
            </div>
            <div
                className="flex flex-1 flex-col gap-4 pt-4 @min-[56rem]:flex-row @min-[56rem]:items-start @min-[56rem]:gap-6 @min-[56rem]:pt-6"
                data-step={step}
            >
                <Rail
                    balance={balance}
                    details={details}
                    facts={facts}
                    file={file}
                    footer={footer}
                    steps={steps}
                    summary={summary}
                />
                <div className={cn("flex min-w-0 flex-1 flex-col", direction && "app-step-in")} data-step={direction}>
                    {children}
                </div>
            </div>
        </main>
    );
}

export function StepTitle({ children }: { children: ReactNode }) {
    return (
        <h2 className="text-app-heading text-app-ink mb-4 hidden leading-6 font-semibold tracking-[-0.02em] wrap-anywhere @min-[56rem]:block">
            {children}
        </h2>
    );
}

export function SectionTitle({ children }: { children: ReactNode }) {
    return <h3 className="text-app-title text-app-ink mb-2 leading-6 font-semibold">{children}</h3>;
}

export function StepFooter({ actions, meta }: { actions?: ReactNode; meta?: ReactNode }) {
    return (
        <div className="border-app-rule mt-4 flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-t py-4">
            <div className="text-muted-foreground text-app-label min-w-0 flex-1">{meta}</div>
            {actions ? (
                <div className="flex flex-wrap items-center gap-2 [&_button]:max-sm:min-h-11">{actions}</div>
            ) : null}
        </div>
    );
}
