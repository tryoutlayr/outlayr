import { useEventListener, useOnMount } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useRef } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { flowMotionFrom } from "@/components/ui/flow-motion";

import { useHandler } from "./use-handler";

export const INTERACTIVE =
    "button, a, input, textarea, select, [contenteditable='true'], [role='button'], [role='combobox'], [role='menuitem'], [role='option']";

let paneFocusUntil = 0;
const paneMotion = flowMotionFrom("entry-pane");

/** Asks the next pane to take focus when it mounts: after a step the pane can remount more than once. */
export function handPaneFocus() {
    paneFocusUntil = performance.now() + 1000;
}

export function PaneShell({ children, foot, tabIndex }: { children: ReactNode; foot?: ReactNode; tabIndex?: number }) {
    const pane = useRef<HTMLDivElement>(null);
    useOnMount(() => {
        const active = document.activeElement;
        const lost = active === null || active === document.body || !active.isConnected;
        if (lost && tabIndex !== undefined && performance.now() < paneFocusUntil) {
            pane.current?.focus({ preventScroll: true });
        }
    });
    useEventListener(
        (listener: (event: PointerEvent) => void) => {
            const node = pane.current;
            node?.addEventListener("pointerdown", listener);
            return () => node?.removeEventListener("pointerdown", listener);
        },
        (event: PointerEvent) => {
            const { target } = event;
            if (!(target instanceof HTMLElement) || target.closest(INTERACTIVE) !== null) {
                return;
            }
            if (pane.current?.hasAttribute("tabindex") === true) {
                pane.current.focus({ preventScroll: true });
            }
        }
    );
    return (
        <div className="app-tx-pane flex min-h-0 flex-1 flex-col" data-entry-pane ref={pane} tabIndex={tabIndex}>
            <div className="relative min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto px-5 py-4 [&::-webkit-scrollbar]:hidden">
                <div ref={paneMotion}>{children}</div>
            </div>
            {foot ? (
                <div className="border-border flex shrink-0 items-center gap-3 border-t px-5 py-3 pointer-coarse:pb-[max(1rem,env(safe-area-inset-bottom))] pointer-fine:pb-3">
                    {foot}
                </div>
            ) : null}
        </div>
    );
}

export function PaneDone({ children, onClick }: { children: ReactNode; onClick: () => void }) {
    return (
        <Button look="panel" onClick={onClick} type="button">
            {children}
        </Button>
    );
}

export function usePaneKeys({
    active,
    mode,
    onCategory,
    onClose,
    onDelete,
    onStep,
}: {
    active: boolean;
    mode: "inline" | "sheet";
    onCategory: (() => void) | undefined;
    onClose: () => void;
    onDelete: () => void;
    onStep: (by: 1 | -1) => void;
}) {
    const sheet = mode === "sheet";
    const close = useHandler(onClose);
    const remove = useHandler(onDelete);
    const next = useHandler(() => onStep(1));
    const previous = useHandler(() => onStep(-1));
    const category = useHandler(() => onCategory?.());
    useHotkeys(
        [
            ...(sheet
                ? [
                      { callback: close, hotkey: "Escape" as const },
                      { callback: next, hotkey: "J" as const },
                      { callback: previous, hotkey: "K" as const },
                  ]
                : []),
            { callback: remove, hotkey: "Delete" as const },
            { callback: remove, hotkey: "Backspace" as const },
            { callback: category, hotkey: "C" as const, options: { enabled: active && onCategory !== undefined } },
        ],
        { enabled: active, ignoreDefaultPrevented: true }
    );
}
