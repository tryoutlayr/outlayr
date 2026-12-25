import { useRef } from "react";

import { applyNumpadKey } from "@/domain/numpad";
import type { NumpadKey, NumpadMode, NumpadTileKey } from "@/domain/numpad";
import { useHaptics } from "@/lib/use-haptics";

export const ROWS: NumpadTileKey[][] = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    [".", "0", "back"],
];

export function useNumpadPress(
    value: string,
    minorUnits: number,
    mode: NumpadMode,
    onChange: (next: string, key: NumpadKey) => void
) {
    const haptics = useHaptics();
    // `value` is a render-time prop, so two presses inside one commit would build on the same string and drop a digit
    // (a tenfold error under `preDotted`). Keyed on the base, so it stops applying once a render catches up. Callers
    // store what they are handed verbatim; one that declined a keystroke would need to say so.
    const chained = useRef<{ base: string; next: string } | null>(null);

    return (key: NumpadKey) => {
        // `keyTap` is silent below the excessive haptics level, and a long press has no other tell.
        haptics(key === "clear" ? "medium" : "keyTap");
        const current = chained.current?.base === value ? chained.current.next : value;
        const next = applyNumpadKey(current, key, minorUnits, mode);
        chained.current = { base: value, next };
        onChange(next, key);
    };
}
