import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useMirror } from "@outlayr/shared/lifecycle";
import { useContext, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { LedgerSettingsContext, useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { FIGURE, stepStyle } from "../parts";
import { useDocked } from "../use-wide";

export interface KpiFigure {
    detail?: ReactNode;
    id?: "entries" | "income" | "kept" | "spent";
    label: ReactNode;
    value: ReactNode;
}

/** The four headline figures under the page header, two by two on phones and four lanes above. */
export function KpiBand({ className = "", figures }: { className?: string; figures: readonly KpiFigure[] }) {
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const shown = figures.filter((figure) => incomeTracking || (figure.id !== "income" && figure.id !== "kept"));
    return (
        <div className={cn("grid grid-cols-2 gap-x-4 gap-y-5 @3xl:grid-cols-4", className)}>
            {shown.map((figure, index) => (
                <div className="app-rise-in min-w-0" key={index} style={stepStyle(index)}>
                    <div className="text-muted-foreground text-app-label font-medium">{figure.label}</div>
                    <div
                        className={`${FIGURE} text-app-ink text-app-compact @3xl:text-app-figure mt-1 min-w-0 font-medium whitespace-nowrap`}
                    >
                        {figure.value}
                    </div>
                    {figure.detail === undefined ? null : (
                        <div className="text-muted-foreground text-app-caption mt-1 leading-4">{figure.detail}</div>
                    )}
                </div>
            ))}
        </div>
    );
}

/** A panel or section heading with an optional action aligned to its end. */
export function SectionHeader({
    action,
    className = "",
    title,
}: {
    action?: ReactNode;
    className?: string;
    title: ReactNode;
}) {
    return (
        <div className={cn("flex min-h-12 min-w-0 items-center gap-3", className)}>
            <h2 className="text-app-title min-w-0 font-semibold">{title}</h2>
            {action === undefined ? null : <div className="ml-auto shrink-0">{action}</div>}
        </div>
    );
}

/** A signed money change. Spending up reads as spend, down as income, with the sign kept in the text. */
export function Delta({ className = "", currency, value }: { className?: string; currency: string; value: number }) {
    const { money } = useDisplayFormat();
    let tone = "text-muted-foreground";
    if (value > 0) {
        tone = "text-app-spend";
    } else if (value < 0) {
        tone = "text-app-income";
    }
    return (
        <span className={cn(`${FIGURE} whitespace-nowrap`, tone, className)}>{money(value, currency, "always")}</span>
    );
}

/** A category's colour mark beside its name. */
export function CategoryDot({ color }: { color: string }) {
    return <span aria-hidden className="inline-block size-2 shrink-0 rounded-xs" style={{ background: color }} />;
}

interface InspectorContentProps {
    actions?: ReactNode;
    children?: ReactNode;
    onClose: () => void;
    title: ReactNode;
}

function CloseButton({ closeRef, onClose }: { closeRef?: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
    const { close } = useIntlayer("dashboard-shell");
    return (
        <Button
            aria-label={close.value}
            className="text-muted-foreground hover:text-app-ink -me-1.5 shrink-0"
            onClick={onClose}
            ref={closeRef}
            size="icon-sm"
            type="button"
            variant="ghost"
        >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
        </Button>
    );
}

function InspectorHeader({
    actions,
    children,
    closeRef,
    onClose,
}: {
    actions?: ReactNode;
    children: ReactNode;
    closeRef?: RefObject<HTMLButtonElement | null>;
    onClose: () => void;
}) {
    return (
        <div className="flex min-h-10 shrink-0 items-center gap-2 px-5 pt-4 pb-1">
            {children}
            {actions === undefined ? null : <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
            <CloseButton closeRef={closeRef} onClose={onClose} />
        </div>
    );
}

function DockedInspector({ actions, children, onClose, title }: InspectorContentProps) {
    const closeRef = useRef<HTMLButtonElement | null>(null);
    useMirror([], () => {
        closeRef.current?.focus({ preventScroll: true });
    });
    return (
        <aside className="bg-app-bg border-app-rule app-dock-in sticky top-0 ms-2 -me-6 -mb-6 flex h-dvh w-[392px] shrink-0 flex-col self-start overflow-hidden border-s max-xl:hidden">
            {/* 391 is the content box: 392 less the left border, fixed so the opening width tween never reflows it. */}
            <div className="flex h-full w-[391px] shrink-0 flex-col">
                <InspectorHeader actions={actions} closeRef={closeRef} onClose={onClose}>
                    <h2 className="text-app-title min-w-0 flex-1 truncate font-semibold">{title}</h2>
                </InspectorHeader>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
            </div>
        </aside>
    );
}

function SheetInspector({
    actions,
    children,
    finalFocus,
    onClose,
    open,
    title,
}: InspectorContentProps & { finalFocus: () => HTMLElement | undefined; open: boolean }) {
    return (
        <Sheet onOpenChange={(next) => (next ? undefined : onClose())} open={open}>
            <SheetContent
                className="rounded-app-lg bg-app-bg inset-y-3 right-3 h-[calc(100dvh-1.5rem)] w-[min(24rem,calc(100vw-1.5rem))] max-w-none gap-0 border-0 border-l-0 p-0 shadow-(--shadow-app-sheet)"
                finalFocus={finalFocus}
                side="right"
            >
                <InspectorHeader actions={actions} onClose={onClose}>
                    <SheetTitle className="text-app-title min-w-0 flex-1 truncate font-semibold">{title}</SheetTitle>
                </InspectorHeader>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
            </SheetContent>
        </Sheet>
    );
}

function DrawerInspector({
    actions,
    children,
    finalFocus,
    onClose,
    open,
    title,
}: InspectorContentProps & { finalFocus: () => HTMLElement | undefined; open: boolean }) {
    return (
        <Drawer
            onOpenChange={(next) => (next ? undefined : onClose())}
            open={open}
            showSwipeHandle
            swipeDirection="down"
        >
            <DrawerContent
                className="app-shell ph-no-capture bg-app-bg text-app-ink rounded-t-app-2xl data-[swipe-direction=down]:rounded-t-app-2xl max-h-[85dvh] data-[swipe-direction=down]:border-t-0"
                finalFocus={finalFocus}
            >
                <InspectorHeader actions={actions} onClose={onClose}>
                    <DrawerTitle className="text-app-title min-w-0 flex-1 truncate font-semibold">{title}</DrawerTitle>
                </InspectorHeader>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
            </DrawerContent>
        </Drawer>
    );
}

/** The inspector: docked at xl, a right Sheet below that, and a bottom Drawer on phones. */
export function InspectorPane({
    actions,
    children,
    onClose,
    open,
    title,
}: {
    actions?: ReactNode;
    children?: ReactNode;
    onClose: () => void;
    open: boolean;
    title: ReactNode;
}) {
    const docked = useDocked();
    const phone = useViewport({ below: 48 });
    const opener = useRef<HTMLElement | null>(null);
    const inspected = useRef<HTMLElement | null>(null);
    const finalFocus = () => (inspected.current?.isConnected === true ? inspected.current : undefined);
    useLayoutMirror([open], () => {
        if (!open) {
            return undefined;
        }
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const remember = () => {
            const next = document.querySelector<HTMLElement>("[data-inspected]");
            if (next !== null) {
                inspected.current = next;
            }
        };
        remember();
        const observer = new MutationObserver(remember);
        observer.observe(document.documentElement, {
            attributeFilter: ["data-inspected"],
            attributes: true,
            childList: true,
            subtree: true,
        });
        return () => {
            observer.disconnect();
            const target = inspected.current?.isConnected === true ? inspected.current : opener.current;
            if (target?.isConnected === true) {
                target.focus({ preventScroll: true });
            }
        };
    });
    if (docked) {
        return open ? (
            <DockedInspector actions={actions} onClose={onClose} title={title}>
                {children}
            </DockedInspector>
        ) : null;
    }
    if (phone) {
        return (
            <DrawerInspector actions={actions} finalFocus={finalFocus} onClose={onClose} open={open} title={title}>
                {children}
            </DrawerInspector>
        );
    }
    return (
        <SheetInspector actions={actions} finalFocus={finalFocus} onClose={onClose} open={open} title={title}>
            {children}
        </SheetInspector>
    );
}
