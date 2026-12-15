import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { Button } from "panelui-web/button";
import { Sheet } from "panelui-web/sheet";
import { useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "../accounts/glyph";

export { PanelAside } from "../panel-aside";

/** A panel opened after the first paint slides in; one open on the first paint must not. */
export function useDockOpening(id: string | null) {
    const [dock, setDock] = useState({ animate: false, id });
    if (dock.id !== id) {
        setDock({ animate: true, id });
    }
    return dock.animate;
}

/** The panel is no dialog, so it only takes keys while focus is inside it, on a row that opens it, or on the body. */
export function useDockedKeys({
    active,
    onClose,
    onStep,
    surface,
}: {
    active: boolean;
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    surface: RefObject<HTMLElement | null>;
}) {
    const ours = ({ target }: KeyboardEvent) =>
        target === document.body ||
        target === document.documentElement ||
        (target instanceof Node && surface.current?.contains(target) === true) ||
        (target instanceof Element &&
            (target.closest("[data-recurring-opener]") !== null ||
                target === surface.current?.closest("[role=dialog]")));
    const when = (run: () => void) => (event: KeyboardEvent) => {
        if (ours(event)) {
            run();
        }
    };
    useHotkeys(
        [
            { callback: when(onClose), hotkey: "Escape" },
            { callback: when(() => onStep?.(1)), hotkey: "J", options: { enabled: onStep !== null } },
            { callback: when(() => onStep?.(-1)), hotkey: "K", options: { enabled: onStep !== null } },
        ],
        { enabled: active, ignoreDefaultPrevented: true }
    );
}

export function PanelBar({
    docked,
    heading,
    more,
    onClose,
    onStep,
    position,
    title,
}: {
    docked: boolean;
    heading?: ReactNode;
    more?: ReactNode;
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReactNode;
    title: ReactNode;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const line = "border-border flex h-12 shrink-0 flex-row items-center gap-1 border-b px-4";
    const body = (
        <>
            <span className="text-muted-foreground text-app-caption min-w-0 truncate tabular-nums">{position}</span>
            <span className="ms-auto flex items-center gap-1">
                {onStep ? (
                    <>
                        <Button
                            aria-label={copy.drawer.previousItem.value}
                            onClick={() => onStep(-1)}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowUp01Icon} size={17} />
                        </Button>
                        <Button
                            aria-label={copy.drawer.nextItem.value}
                            onClick={() => onStep(1)}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowDown01Icon} size={17} />
                        </Button>
                    </>
                ) : null}
                {more}
                {heading ? <i aria-hidden className="bg-border mx-1 block h-5 w-px" /> : null}
                <Button aria-label={copy.close.value} onClick={onClose} size="icon-sm" variant="ghost">
                    <Glyph icon={Cancel01Icon} size={17} />
                </Button>
            </span>
        </>
    );
    if (docked) {
        return <div className={line}>{body}</div>;
    }
    return (
        <Sheet.Header
            className={
                heading
                    ? "border-border flex min-h-14 shrink-0 flex-row items-center gap-2 border-b px-3 py-0 sm:px-6"
                    : line
            }
        >
            <Sheet.Title className={heading ? "text-app-title min-w-0 font-semibold max-sm:sr-only" : "sr-only"}>
                {heading ?? title}
            </Sheet.Title>
            {body}
        </Sheet.Header>
    );
}
