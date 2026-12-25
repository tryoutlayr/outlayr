import { useHotkeys } from "@tanstack/react-hotkeys";
import { useState } from "react";
import type { RefObject } from "react";

/** A panel opened after the first paint slides in; one open on the first paint must not. */
export function useDockOpening(id: string | null) {
    const [dock, setDock] = useState({ animate: false, id });
    if (dock.id !== id) {
        setDock({ animate: true, id });
    }
    return dock.animate;
}

interface DockedKeysProps {
    active: boolean;
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    surface: RefObject<HTMLElement | null>;
}

/** The panel is no dialog, so it only takes keys while focus is inside it, on a row that opens it, or on the body. */
export function useDockedKeys({ active, onClose, onStep, surface }: DockedKeysProps) {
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
            { callback: when(() => onStep?.(1)), hotkey: "J", options: { enabled: active && onStep !== null } },
            { callback: when(() => onStep?.(-1)), hotkey: "K", options: { enabled: active && onStep !== null } },
        ],
        { enabled: active, ignoreDefaultPrevented: true }
    );
}

/** For a panel that is always a sheet: mounted inside its content, the keys join the sheet's hotkey scope. */
export function DockedKeys(props: DockedKeysProps) {
    useDockedKeys(props);
    return null;
}
